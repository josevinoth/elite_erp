import logging
from decimal import Decimal
from io import BytesIO

from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, transaction
from django.http import HttpResponse, JsonResponse
from django.views.decorators.csrf import csrf_protect
from rest_framework import status
from rest_framework.decorators import api_view
from rest_framework.exceptions import ValidationError as DRFValidationError
from rest_framework.response import Response

from ..project_quotation_items_serializer import ProjectQuotationItemSerializer
from ..project_quotation_summary_serializer import ProjectQuotationSummarySerializer
from ..sub_models.CostType_mod import CostTypeInfo
from ..sub_models.lab_furniture_item import LabFurnitureItem
from ..sub_models.project_quotation_items_mod import ProjectQuotationItemInfo, validate_project_quotation_hierarchy
from ..sub_models.project_quotation_summary_mod import ProjectQuotationSummaryInfo
from ..sub_models.quotation_status_mod import QuotationStatusInfo
from ..sub_models.room_data_mod import RoomDataInfo
from ..utils import normalize_text
from .project_quotation_view import ProjectQuotationItemView, ProjectQuotationSummaryView


BOM_HIERARCHY_ERROR = "Invalid BOM hierarchy: children must be linked to immediate parent level."
logger = logging.getLogger(__name__)


def _ensure_authenticated(request):
    if not request.user.is_authenticated:
        return JsonResponse({"status": "error", "message": "Authentication required."}, status=401)
    return None


def _serializer_error_response(serializer):
    errors = serializer.errors
    message = "Validation failed."
    response_status = "error"
    non_field_errors = errors.get("non_field_errors") if isinstance(errors, dict) else None
    if non_field_errors:
        message = str(non_field_errors[0])
    else:
        for value in errors.values() if isinstance(errors, dict) else []:
            if isinstance(value, (list, tuple)) and value:
                message = str(value[0])
                break
            if isinstance(value, dict):
                nested_values = list(value.values())
                if nested_values:
                    nested = nested_values[0]
                    if isinstance(nested, (list, tuple)) and nested:
                        message = str(nested[0])
                        break
    lowered = message.lower()
    if "requested qty is greater" in lowered or "requested qty cannot be greater" in lowered:
        response_status = "warning"
    response_payload = {"status": response_status, "message": message, "errors": errors}
    if response_status == "warning":
        response_payload["requires_confirmation"] = True
    return Response(response_payload, status=status.HTTP_400_BAD_REQUEST)


def _as_bool(value):
    if isinstance(value, bool):
        return value
    return str(value or "").strip().lower() in {"1", "true", "yes", "y", "on"}


def _item_serializer_context(request):
    return {
        "request": request,
        "allow_requested_qty_override": _as_bool(
            request.data.get("confirm_requested_qty_override")
        )
        if hasattr(request, "data")
        else False,
    }


def _is_admin_user(request):
    user = getattr(request, "user", None)
    if not user or not user.is_authenticated:
        return False
    role_name = str(getattr(user, "role", "") or "").strip().lower()
    group_names = {
        str(getattr(group, "name", "") or "").strip().lower()
        for group in user.groups.all()
    }
    normalized_group_names = {
        group_name.replace("_", " ").replace("-", " ").strip()
        for group_name in group_names
    }
    return bool(
        getattr(user, "is_admin", False)
        or
        getattr(user, "is_superuser", False)
        or getattr(user, "is_staff", False)
        or role_name in {"admin", "super admin", "superadmin", "staff"}
        or normalized_group_names.intersection({"admin", "super admin", "superadmin", "staff"})
    )


def _extract_summary_error_message(exc, fallback_message):
    if hasattr(exc, "message_dict") and isinstance(exc.message_dict, dict):
        if "status" in exc.message_dict and exc.message_dict["status"]:
            return str(exc.message_dict["status"][0])
        for messages in exc.message_dict.values():
            if messages:
                return str(messages[0])
    if hasattr(exc, "messages") and exc.messages:
        return str(exc.messages[0])
    return str(exc) or fallback_message


def _summary_status_name(summary):
    if summary is None:
        return ProjectQuotationSummaryInfo.STATUS_WORK_IN_PROGRESS

    # Support FK-backed status objects and legacy direct status strings.
    fk_status_name = normalize_text(getattr(getattr(summary, "status", None), "status_name", ""))
    if fk_status_name:
        return fk_status_name

    status_id_name = normalize_text(getattr(summary, "status_id", ""))
    if status_id_name:
        return status_id_name

    direct_status_name = normalize_text(getattr(summary, "status", ""))
    if direct_status_name:
        return direct_status_name

    return ProjectQuotationSummaryInfo.STATUS_WORK_IN_PROGRESS


def _quotation_create_payload(raw_payload):
    payload = raw_payload if isinstance(raw_payload, dict) else {}
    nested = payload.get("quotation_data")
    merged = dict(nested) if isinstance(nested, dict) else {}
    if not merged:
        merged = dict(payload)
    project_id = payload.get("project_id", merged.get("project_id"))
    if project_id not in (None, ""):
        merged["project_id"] = project_id
    return merged


def _create_or_reuse_quotation_summary(request):
    create_payload = _quotation_create_payload(request.data)
    project_id = create_payload.get("project_id")
    if project_id in (None, ""):
        return Response(
            {"status": "error", "message": "project_id is required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    latest_summary = (
        ProjectQuotationSummaryInfo.objects.select_related("project", "status")
        .filter(project_id=project_id)
        .order_by("-revision_number", "-id")
        .first()
    )
    latest_status = _summary_status_name(latest_summary)
    confirm_new_revision = _as_bool(request.data.get("confirm_new_revision"))

    if latest_summary and latest_status != ProjectQuotationSummaryInfo.STATUS_COMPLETED:
        payload = ProjectQuotationSummaryView(request).detail_payload(latest_summary)
        return Response(
            {
                "success": True,
                "created": False,
                "status": "success",
                "message": "An active quotation already exists for this project.",
                **payload,
            },
            status=status.HTTP_200_OK,
        )

    if latest_summary and latest_status == ProjectQuotationSummaryInfo.STATUS_COMPLETED and not confirm_new_revision:
        next_revision = int(getattr(latest_summary, "revision_number", 1) or 1) + 1
        return Response(
            {
                "success": False,
                "status": "warning",
                "requires_confirmation": True,
                "message": (
                    "Quotation for this project is complete. "
                    f"Do you want to create a new revision (R{next_revision})?"
                ),
                "next_revision_number": next_revision,
                "next_revision_code": f"R{next_revision}",
                "latest_quotation_id": latest_summary.pk,
            },
            status=status.HTTP_200_OK,
        )

    if latest_summary and latest_status == ProjectQuotationSummaryInfo.STATUS_COMPLETED:
        create_payload["revision_number"] = int(getattr(latest_summary, "revision_number", 1) or 1) + 1

    serializer = ProjectQuotationSummarySerializer(data=create_payload)
    if not serializer.is_valid():
        return _serializer_error_response(serializer)

    summary, error_response = _safe_serializer_save(serializer, "Failed to save quotation summary.")
    if error_response:
        return error_response
    payload = ProjectQuotationSummaryView(request).detail_payload(summary)
    return Response(
        {
            "success": True,
            "created": True,
            "status": "success",
            "message": "Quotation created successfully.",
            **payload,
        },
        status=status.HTTP_201_CREATED,
    )


def _to_decimal_or_none(value):
    if value in (None, ""):
        return None
    try:
        return Decimal(str(value).strip())
    except Exception:
        return None


def _as_excel_text(value):
    if value is None:
        return ""
    return str(value).strip()


def _resolve_import_column_map(first_row_values):
    headers = [normalize_text(value).lower().replace("_", " ") for value in first_row_values]
    header_map = {header: idx for idx, header in enumerate(headers) if header}

    if "item code" in header_map:
        return {
            "has_header": True,
            "item_category": header_map.get("item category"),
            "item_name": header_map.get("item name"),
            "item_code": header_map.get("item code"),
            "requested_qty": header_map.get("requested qty"),
            "room_name": header_map.get("room name"),
            "actual_cost": header_map.get("actual cost"),
        }

    # Fallback to the on-screen table order:
    # Room Name, Item Category, Item Name, Item Code, Item Type, Purchase Qty, Requested Qty, ...
    return {
        "has_header": False,
        "item_category": 1,
        "item_name": 2,
        "item_code": 3,
        "requested_qty": 6,
        "room_name": 0,
        "actual_cost": None,
    }


def _quotation_items_import_template_bytes():
    try:
        import openpyxl
    except ImportError:
        return None

    workbook = openpyxl.Workbook()
    worksheet = workbook.active
    worksheet.title = "Quotation Items Import"
    worksheet.append(["Room Name", "Item Category", "Item Name", "Item Code", "Requested Qty"])
    worksheet.append(["Laboratory", "Category A", "Sample Item", "ITEM-001", "1"])

    output = BytesIO()
    workbook.save(output)
    output.seek(0)
    return output


def _safe_serializer_save(serializer, fallback_message):
    try:
        return serializer.save(), None
    except (DRFValidationError, DjangoValidationError) as exc:
        if hasattr(exc, "detail"):
            errors = exc.detail
        elif hasattr(exc, "message_dict"):
            errors = exc.message_dict
        else:
            errors = {"non_field_errors": exc.messages if hasattr(exc, "messages") else [str(exc)]}

        message = "Validation failed."
        if isinstance(errors, dict):
            for value in errors.values():
                if isinstance(value, (list, tuple)) and value:
                    message = str(value[0])
                    break
                if isinstance(value, dict):
                    nested_values = list(value.values())
                    if nested_values and isinstance(nested_values[0], (list, tuple)) and nested_values[0]:
                        message = str(nested_values[0][0])
                        break
        lowered = message.lower()
        is_qty_warning = "requested qty is greater" in lowered or "requested qty cannot be greater" in lowered
        response_status = "warning" if is_qty_warning else "error"
        payload = {
            "status": response_status,
            "message": message,
            "errors": errors,
        }
        if response_status == "warning":
            payload["requires_confirmation"] = True
        return None, Response(
            payload,
            status=status.HTTP_400_BAD_REQUEST,
        )
    except Exception as exc:
        if isinstance(exc, IntegrityError):
            message = str(exc)
            lowered = message.lower()
            if "quotation_number" in lowered and "item_code" in lowered:
                return None, Response(
                    {
                        "status": "error",
                        "message": "Duplicate item code is not allowed for this quotation.",
                    },
                    status=status.HTTP_400_BAD_REQUEST,
                )
        logger.exception("%s", fallback_message)
        return None, Response(
            {
                "status": "error",
                "message": str(exc) or fallback_message,
            },
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )


@api_view(["GET", "POST"])
@csrf_protect
def quotations_api_view(request):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    if request.method == "GET":
        project_id = request.GET.get("project_id")
        payload = ProjectQuotationSummaryView(request).list_payload(project_id=project_id)
        return Response(payload, status=status.HTTP_200_OK)

    return _create_or_reuse_quotation_summary(request)


@api_view(["POST"])
@csrf_protect
def quotation_create_api_view(request):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    return _create_or_reuse_quotation_summary(request)


@api_view(["GET"])
def quotations_list_api_view(request):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    project_id = request.GET.get("project_id")
    payload = ProjectQuotationSummaryView(request).list_payload(project_id=project_id)
    return Response(payload, status=status.HTTP_200_OK)


@api_view(["POST"])
@csrf_protect
def initiate_quotation_item_retrieval_api_view(request, pk):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    summary = ProjectQuotationSummaryInfo.objects.select_related("project", "status").filter(pk=pk).first()
    if not summary:
        return Response({"status": "error", "message": "Quotation not found."}, status=status.HTTP_404_NOT_FOUND)

    current_status = _summary_status_name(summary)
    if current_status != ProjectQuotationSummaryInfo.STATUS_COMPLETED:
        return Response(
            {
                "status": "error",
                "message": "Only a Completed (customer-approved) quotation can initiate item retrieval.",
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    if not summary.quotation_items.exists():
        return Response(
            {
                "status": "error",
                "message": "No quotation items found to initiate item retrieval.",
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    newer_completed = (
        ProjectQuotationSummaryInfo.objects.filter(
            project=summary.project,
            status__status_name__iexact=ProjectQuotationSummaryInfo.STATUS_COMPLETED,
            revision_number__gt=summary.revision_number,
        )
        .order_by("-revision_number", "-id")
        .first()
    )
    if newer_completed:
        return Response(
            {
                "status": "error",
                "message": (
                    f"A newer Completed quotation revision ({newer_completed.quotation_number} R{newer_completed.revision_number}) "
                    "exists for this project. Please use the latest approved revision."
                ),
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    from ..sub_models import ProjectCostingSummaryInfo
    from ..sub_models.project_costing_items_mod import ProjectCostingItemInfo
    from ..sub_models.retrieval_status_mod import RetrievalStatusInfo
    from .project_costing_view import ProjectCostingSummaryView

    raw_item_ids = request.data.get("item_ids") if isinstance(request.data, dict) else None
    item_ids = [int(i) for i in (raw_item_ids or []) if str(i).isdigit()]
    selected_id_set = set(item_ids) if item_ids else None

    existing_costing = ProjectCostingSummaryInfo.objects.filter(quotation_number=summary).first()
    if existing_costing:
        ProjectCostingSummaryView.ensure_retrieval_statuses_seeded()
        requested_status = RetrievalStatusInfo.objects.filter(
            status_name__iexact=RetrievalStatusInfo.STATUS_ITEM_REQUESTED
        ).first()
        costing_items = list(
            ProjectCostingItemInfo.objects.filter(costing_id=existing_costing)
            .select_related("retrieval_status")
            .order_by("id")
        )
        q_items_qs = ProjectQuotationItemInfo.objects.filter(quotation_number=summary).select_related(
            "cost_type", "item_category", "item_code__item_type", "stock_status", "room_name"
        ).order_by("id")
        if selected_id_set is not None:
            q_items_qs = q_items_qs.filter(id__in=selected_id_set)

        updated_count = 0
        used_costing_ids = set()
        for q_row in q_items_qs:
            matched = None
            for c_row in costing_items:
                if c_row.id in used_costing_ids:
                    continue
                if (
                    str(c_row.item_code_id or "") == str(q_row.item_code_id or "")
                    and str(c_row.room_name_id or "") == str(q_row.room_name_id or "")
                ):
                    matched = c_row
                    break
            if not matched:
                for c_row in costing_items:
                    if c_row.id in used_costing_ids:
                        continue
                    if str(c_row.item_code_id or "") == str(q_row.item_code_id or ""):
                        matched = c_row
                        break
            if matched:
                used_costing_ids.add(matched.id)
                st_name = (matched.retrieval_status.status_name if matched.retrieval_status else "No Action").strip().lower()
                if st_name == "no action":
                    matched.retrieval_status = requested_status
                    matched.save(update_fields=["retrieval_status", "updated_at"])
                    updated_count += 1
            else:
                ProjectCostingItemInfo.objects.create(
                    costing_id=existing_costing,
                    cost_type=q_row.cost_type,
                    item_category=q_row.item_category,
                    item_name=q_row.item_name,
                    item_code=q_row.item_code,
                    item_type=q_row.item_type,
                    room_name=q_row.room_name,
                    purchase_qty=q_row.purchase_qty,
                    requested_qty=q_row.requested_qty,
                    cost_per_qty=q_row.cost_per_qty,
                    max_cost=q_row.max_cost,
                    min_cost=q_row.min_cost,
                    actual_cost=q_row.actual_cost,
                    total_cost=q_row.total_cost,
                    length=q_row.length,
                    width=q_row.width,
                    height=q_row.height,
                    volume=q_row.volume,
                    stock_status=q_row.stock_status,
                    retrieval_status=requested_status,
                )
                updated_count += 1

        if not updated_count:
            return Response(
                {
                    "status": "error",
                    "message": "No 'No Action' items found among the selected items to initiate retrieval.",
                },
                status=status.HTTP_400_BAD_REQUEST,
            )
        costing = existing_costing
        msg = f"Initiated item retrieval for {updated_count} item(s). Status set to Item Requested."
    else:
        costing = ProjectCostingSummaryView(request).clone_from_quotation(
            summary, selected_item_ids=selected_id_set
        )
        count = len(selected_id_set) if selected_id_set is not None else summary.quotation_items.count()
        msg = f"Item retrieval initiated for {count} item(s). Status set to Item Requested."

    payload = ProjectQuotationSummaryView(request).detail_payload(summary)
    return Response(
        {
            **payload,
            "success": True,
            "status": "success",
            "costing_id": costing.id,
            "message": msg,
        },
        status=status.HTTP_201_CREATED,
    )


@api_view(["POST"])
@csrf_protect
def bulk_update_quotation_items_api_view(request, pk):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    summary = ProjectQuotationSummaryInfo.objects.select_related("project", "status").filter(pk=pk).first()
    if not summary:
        return Response({"status": "error", "message": "Quotation not found."}, status=status.HTTP_404_NOT_FOUND)

    is_admin = _is_admin_user(request)
    if _summary_status_name(summary) == ProjectQuotationSummaryInfo.STATUS_COMPLETED and not is_admin:
        return Response(
            {"status": "error", "message": "Completed quotation is read-only for non-admin users."},
            status=status.HTTP_403_FORBIDDEN,
        )

    data = request.data if isinstance(request.data, dict) else {}
    item_ids = [int(i) for i in (data.get("item_ids") or []) if str(i).isdigit()]
    if not item_ids:
        return Response({"status": "error", "message": "Select at least one item to bulk update."}, status=status.HTTP_400_BAD_REQUEST)

    room_id = data.get("room_name_id")
    cost_type_id = data.get("cost_type_id")
    requested_qty = data.get("requested_qty")
    has_room = room_id not in (None, "")
    has_cost_type = cost_type_id not in (None, "")
    has_qty = requested_qty not in (None, "")

    if not (has_room or has_cost_type or has_qty):
        return Response(
            {"status": "error", "message": "Provide at least one field (Room, Cost Type, or Requested Qty) to update."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    room_obj = RoomDataInfo.objects.filter(pk=room_id).first() if has_room else None
    if has_room and not room_obj:
        return Response({"status": "error", "message": "Invalid room selected."}, status=status.HTTP_400_BAD_REQUEST)

    cost_type_obj = CostTypeInfo.objects.filter(pk=cost_type_id).first() if has_cost_type else None
    if has_cost_type and not cost_type_obj:
        return Response({"status": "error", "message": "Invalid cost type selected."}, status=status.HTTP_400_BAD_REQUEST)

    qty_val = None
    if has_qty:
        try:
            qty_val = Decimal(str(requested_qty))
            if qty_val <= 0:
                raise ValueError()
        except Exception:
            return Response({"status": "error", "message": "Requested Qty must be greater than 0."}, status=status.HTTP_400_BAD_REQUEST)

    with transaction.atomic():
        rows = list(ProjectQuotationItemInfo.objects.filter(quotation_number=summary, pk__in=item_ids))
        for row in rows:
            if has_room:
                row.room_name = room_obj
            if has_cost_type:
                row.cost_type = cost_type_obj
            if has_qty:
                row.requested_qty = qty_val
            row.save()
        summary.full_recalculate()
        summary.save()

    payload = ProjectQuotationSummaryView(request).detail_payload(summary)
    return Response(
        {
            **payload,
            "success": True,
            "status": "success",
            "message": f"Bulk updated {len(rows)} quotation item(s).",
        },
        status=status.HTTP_200_OK,
    )


@api_view(["GET", "PATCH", "DELETE"])
@csrf_protect
def quotation_detail_api_view(request, pk):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    try:
        summary = ProjectQuotationSummaryInfo.objects.select_related("project").get(pk=pk)
    except ProjectQuotationSummaryInfo.DoesNotExist:
        return JsonResponse({"status": "error", "message": "Quotation summary not found."}, status=404)

    if request.method == "GET":
        payload = ProjectQuotationSummaryView(request).detail_payload(summary)
        return Response(payload, status=status.HTTP_200_OK)

    if request.method == "DELETE":
        summary.delete()
        payload = ProjectQuotationSummaryView(request).list_payload()
        return Response({"success": True, "message": "Quotation deleted.", **payload}, status=status.HTTP_200_OK)

    is_admin = _is_admin_user(request)
    current_status = _summary_status_name(summary)
    if current_status == ProjectQuotationSummaryInfo.STATUS_COMPLETED and not is_admin:
        return Response(
            {
                "status": "error",
                "message": "Completed quotation is read-only for non-admin users.",
                "is_admin": is_admin,
                "can_edit": False,
            },
            status=status.HTTP_403_FORBIDDEN,
        )

    serializer = ProjectQuotationSummarySerializer(summary, data=request.data, partial=True)
    if not serializer.is_valid():
        return _serializer_error_response(serializer)

    updated, error_response = _safe_serializer_save(serializer, "Failed to update quotation summary.")
    if error_response:
        return error_response
    payload = ProjectQuotationSummaryView(request).detail_payload(updated)
    return Response({"success": True, **payload}, status=status.HTTP_200_OK)


@api_view(["PATCH"])
@csrf_protect
def quotation_status_api_view(request, pk):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    try:
        summary = ProjectQuotationSummaryInfo.objects.select_related("project").get(pk=pk)
    except ProjectQuotationSummaryInfo.DoesNotExist:
        return JsonResponse({"status": "error", "message": "Quotation summary not found."}, status=404)

    requested_status = normalize_text(request.data.get("quotation_status") or request.data.get("status"))
    if not requested_status:
        return Response(
            {"status": "error", "message": "Quotation status is required."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    allowed_status_map = {
        str(choice_value).strip().lower(): choice_value
        for choice_value, _choice_label in ProjectQuotationSummaryInfo.STATUS_CHOICES
    }
    resolved_status = allowed_status_map.get(requested_status.lower())
    if not resolved_status:
        return Response(
            {"status": "error", "message": "Invalid quotation status."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    is_admin = _is_admin_user(request)
    current_status = _summary_status_name(summary)
    if not is_admin and resolved_status != current_status:
        is_allowed_non_admin_transition = (
            current_status == ProjectQuotationSummaryInfo.STATUS_WORK_IN_PROGRESS
            and resolved_status == ProjectQuotationSummaryInfo.STATUS_COMPLETED
        )
        if not is_allowed_non_admin_transition:
            return Response(
                {
                    "status": "error",
                    "message": "Non-admin users can only change status from Work In Progress to Completed.",
                    "quotation": ProjectQuotationSummarySerializer(summary, context={"request": request}).data,
                    "is_admin": is_admin,
                        "can_edit": current_status != ProjectQuotationSummaryInfo.STATUS_COMPLETED,
                },
                status=status.HTTP_403_FORBIDDEN,
            )

    allow_without_items = _as_bool(request.data.get("confirm_completed_without_items"))
    requested_completed = resolved_status == ProjectQuotationSummaryInfo.STATUS_COMPLETED
    has_items = summary.quotation_items.exists()

    if requested_completed and not has_items and not allow_without_items:
        payload = ProjectQuotationSummaryView(request).detail_payload(summary)
        return Response(
            {
                **payload,
                "success": False,
                "status": "warning",
                "message": "No quotation items added. Do you still want to save as Completed?",
                "warning": "No items added",
                "requires_confirmation": True,
                "is_admin": is_admin,
                "can_edit": True,
            },
            status=status.HTTP_200_OK,
        )

    # Fetch the QuotationStatusInfo object to ensure proper object relationships
    try:
        resolved_status_obj = QuotationStatusInfo.objects.get(status_name=resolved_status)
        summary.status = resolved_status_obj
    except QuotationStatusInfo.DoesNotExist:
        return Response(
            {
                "status": "error",
                "message": f"Status '{resolved_status}' is not configured in the system.",
                "is_admin": is_admin,
                "can_edit": True,
            },
            status=status.HTTP_400_BAD_REQUEST,
        )
    
    summary._allow_completed_without_items = allow_without_items
    try:
        summary.save()
    except (DjangoValidationError, DRFValidationError) as exc:
        message = _extract_summary_error_message(exc, "Failed to update quotation status.")
        return Response(
            {
                "status": "error",
                "message": message or "Failed to update quotation status.",
                "is_admin": is_admin,
                "can_edit": current_status != ProjectQuotationSummaryInfo.STATUS_COMPLETED or is_admin,
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    payload = ProjectQuotationSummaryView(request).detail_payload(summary)
    can_edit = current_status != ProjectQuotationSummaryInfo.STATUS_COMPLETED or is_admin
    warning_message = "No items added" if (requested_completed and not has_items) else ""
    return Response(
        {
            **payload,
            "success": True,
            "status": resolved_status,
            "result_status": "success",
            "quotation_status": resolved_status,
            "message": "Quotation status updated successfully.",
            "warning": warning_message,
            "is_admin": is_admin,
            "can_edit": can_edit,
        },
        status=status.HTTP_200_OK,
    )


@api_view(["PATCH"])
@csrf_protect
def quotation_summary_save_api_view(request, pk):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    try:
        summary = ProjectQuotationSummaryInfo.objects.select_related("project").get(pk=pk)
    except ProjectQuotationSummaryInfo.DoesNotExist:
        return JsonResponse({"status": "error", "message": "Quotation summary not found."}, status=404)

    is_admin = _is_admin_user(request)
    current_status = _summary_status_name(summary)
    if current_status == ProjectQuotationSummaryInfo.STATUS_COMPLETED and not is_admin:
        return Response(
            {
                "status": "error",
                "message": "Completed quotation is read-only for non-admin users.",
                "is_admin": is_admin,
                "can_edit": False,
            },
            status=status.HTTP_403_FORBIDDEN,
        )

    requested_status = normalize_text(request.data.get("quotation_status") or request.data.get("status") or current_status)
    allowed_status_map = {
        str(choice_value).strip().lower(): choice_value
        for choice_value, _choice_label in ProjectQuotationSummaryInfo.STATUS_CHOICES
    }
    resolved_status = allowed_status_map.get(requested_status.lower(), current_status)

    allow_without_items = _as_bool(request.data.get("confirm_completed_without_items"))
    requested_completed = resolved_status == ProjectQuotationSummaryInfo.STATUS_COMPLETED
    has_items = summary.quotation_items.exists()

    if requested_completed and not has_items and not allow_without_items:
        payload = ProjectQuotationSummaryView(request).detail_payload(summary)
        return Response(
            {
                **payload,
                "success": False,
                "status": "warning",
                "message": "No quotation items added. Do you still want to save as Completed?",
                "warning": "No items added",
                "requires_confirmation": True,
                "is_admin": is_admin,
                "can_edit": True,
            },
            status=status.HTTP_200_OK,
        )

    # Fetch the QuotationStatusInfo object to ensure proper object relationships
    try:
        resolved_status_obj = QuotationStatusInfo.objects.get(status_name=resolved_status)
        summary.status = resolved_status_obj
    except QuotationStatusInfo.DoesNotExist:
        return Response(
            {
                "status": "error",
                "message": f"Status '{resolved_status}' is not configured in the system.",
                "is_admin": is_admin,
                "can_edit": True,
            },
            status=status.HTTP_400_BAD_REQUEST,
        )
    
    summary._allow_completed_without_items = allow_without_items
    payload_data = dict(request.data)
    payload_data.pop("quotation_status", None)
    payload_data.pop("status", None)

    serializer = ProjectQuotationSummarySerializer(
        summary,
        data=payload_data,
        partial=True,
        context={"request": request, "allow_completed_without_items": allow_without_items},
    )
    if not serializer.is_valid():
        return _serializer_error_response(serializer)

    updated, error_response = _safe_serializer_save(serializer, "Failed to update quotation summary.")
    if error_response:
        return error_response

    payload = ProjectQuotationSummaryView(request).detail_payload(updated)
    can_edit = resolved_status != ProjectQuotationSummaryInfo.STATUS_COMPLETED or is_admin
    return Response(
        {
            **payload,
            "success": True,
            "status": "success",
            "message": "Quotation summary updated successfully.",
            "warning": "No items added" if (requested_completed and not has_items) else "",
            "is_admin": is_admin,
            "can_edit": can_edit,
        },
        status=status.HTTP_200_OK,
    )


@api_view(["GET", "POST"])
@csrf_protect
def quotation_items_api_view(request, pk):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    try:
        summary = ProjectQuotationSummaryInfo.objects.select_related("project").get(pk=pk)
    except ProjectQuotationSummaryInfo.DoesNotExist:
        return JsonResponse({"status": "error", "message": "Quotation summary not found."}, status=404)

    if request.method == "GET":
        # Quotation payload intentionally excludes retrieval workflow fields.
        # retrieval_status belongs only to Project Costing module.
        payload = ProjectQuotationItemView(request).list_payload(summary)
        return Response(payload, status=status.HTTP_200_OK)

    payload_data = {**request.data, "quotation_number": summary.quotation_number}
    serializer = ProjectQuotationItemSerializer(data=payload_data, context=_item_serializer_context(request))
    if not serializer.is_valid():
        return _serializer_error_response(serializer)

    saved_row, error_response = _safe_serializer_save(serializer, "Failed to save quotation item.")
    if error_response:
        return error_response
    payload = ProjectQuotationSummaryView(request).detail_payload(summary)
    return Response({"success": True, "item_id": saved_row.pk, **payload}, status=status.HTTP_201_CREATED)


@api_view(["PATCH", "DELETE"])
@csrf_protect
def quotation_item_detail_api_view(request, quotation_pk, item_pk):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    try:
        summary = ProjectQuotationSummaryInfo.objects.select_related("project").get(pk=quotation_pk)
    except ProjectQuotationSummaryInfo.DoesNotExist:
        return JsonResponse({"status": "error", "message": "Quotation summary not found."}, status=404)

    try:
        row = ProjectQuotationItemInfo.objects.select_related(
            "quotation_number",
            "cost_type",
            "item_category",
            "item_code__item_type",
            "room_name",
        ).defer(
            "item_type",
        ).get(pk=item_pk, quotation_number=summary)
    except ProjectQuotationItemInfo.DoesNotExist:
        return JsonResponse({"status": "error", "message": "Quotation item not found."}, status=404)

    if request.method == "DELETE":
        delete_pk = row.pk
        row.delete()
        validate_project_quotation_hierarchy(summary, delete_pk=delete_pk)
        summary.save()
        payload = ProjectQuotationSummaryView(request).detail_payload(summary)
        return Response({"success": True, "message": "Quotation item deleted.", **payload}, status=status.HTTP_200_OK)

    serializer = ProjectQuotationItemSerializer(row, data=request.data, partial=True, context=_item_serializer_context(request))
    if not serializer.is_valid():
        return _serializer_error_response(serializer)

    updated_row, error_response = _safe_serializer_save(serializer, "Failed to update quotation item.")
    if error_response:
        return error_response
    payload = ProjectQuotationSummaryView(request).detail_payload(summary)
    return Response({"success": True, "item_id": updated_row.pk, **payload}, status=status.HTTP_200_OK)


@api_view(["GET"])
@csrf_protect
def project_quotation_summary_api_view(request, pk):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    try:
        summary = ProjectQuotationSummaryInfo.objects.select_related("project").get(pk=pk)
    except ProjectQuotationSummaryInfo.DoesNotExist:
        return JsonResponse({"status": "error", "message": "Quotation summary not found."}, status=404)

    payload = ProjectQuotationSummaryView(request).detail_payload(summary)
    return Response(payload, status=status.HTTP_200_OK)


@api_view(["GET"])
@csrf_protect
def project_quotation_items_api_view(request, pk):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    try:
        summary = ProjectQuotationSummaryInfo.objects.select_related("project").get(pk=pk)
    except ProjectQuotationSummaryInfo.DoesNotExist:
        return JsonResponse({"status": "error", "message": "Quotation summary not found."}, status=404)

    # Retrieval workflow remains exclusive to Project Costing; do not expose it here.
    payload = ProjectQuotationItemView(request).list_payload(summary)
    return Response(payload, status=status.HTTP_200_OK)


@api_view(["GET"])
def list_project_quotations_api_view(request):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    project_id = request.GET.get("project_id")
    payload = ProjectQuotationSummaryView(request).list_payload(project_id=project_id)
    return Response(payload, status=status.HTTP_200_OK)


@api_view(["POST"])
@csrf_protect
def create_project_quotation_item_api_view(request):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    serializer = ProjectQuotationItemSerializer(data=request.data, context=_item_serializer_context(request))
    if not serializer.is_valid():
        return _serializer_error_response(serializer)

    row, error_response = _safe_serializer_save(serializer, "Failed to save project quotation item.")
    if error_response:
        return error_response
    payload = ProjectQuotationSummaryView(request).detail_payload(row.quotation_number)
    return Response({"success": True, **payload}, status=status.HTTP_201_CREATED)


@api_view(["GET", "PATCH", "DELETE"])
@csrf_protect
def project_quotation_item_detail_api_view(request, pk):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    try:
        row = ProjectQuotationItemInfo.objects.select_related(
            "quotation_number",
            "cost_type",
            "item_category",
            "item_code__item_type",
            "room_name",
        ).defer(
            "item_type",
        ).get(pk=pk)
    except ProjectQuotationItemInfo.DoesNotExist:
        return JsonResponse({"status": "error", "message": "Project quotation item not found."}, status=404)

    if request.method == "GET":
        return Response(ProjectQuotationSummaryView(request).detail_payload(row.quotation_number), status=status.HTTP_200_OK)

    if request.method == "DELETE":
        summary = row.quotation_number
        delete_pk = row.pk
        row.delete()
        validate_project_quotation_hierarchy(summary, delete_pk=delete_pk)
        summary.save()
        payload = ProjectQuotationSummaryView(request).list_payload()
        return Response({"success": True, "message": "Project quotation item deleted.", **payload}, status=status.HTTP_200_OK)

    serializer = ProjectQuotationItemSerializer(row, data=request.data, partial=True, context=_item_serializer_context(request))
    if not serializer.is_valid():
        return _serializer_error_response(serializer)

    updated_row, error_response = _safe_serializer_save(serializer, "Failed to update project quotation item.")
    if error_response:
        return error_response
    payload = ProjectQuotationSummaryView(request).detail_payload(updated_row.quotation_number)
    return Response({"success": True, **payload}, status=status.HTTP_200_OK)


@api_view(["GET"])
def stock_planning_api_view(request):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    project_id = request.GET.get("project_id")
    payload = ProjectQuotationSummaryView(request).list_payload(project_id=project_id)
    return Response(payload, status=status.HTTP_200_OK)


@api_view(["GET"])
def download_quotation_items_import_template_api_view(request):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    template_bytes = _quotation_items_import_template_bytes()
    if template_bytes is None:
        return Response(
            {"status": "error", "message": "Excel template dependency not installed."},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    response = HttpResponse(
        template_bytes.getvalue(),
        content_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    )
    response["Content-Disposition"] = "attachment; filename=quotation_items_import_template.xlsx"
    return response


@api_view(["POST"])
@csrf_protect
def import_quotation_items_excel_api_view(request, pk):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    try:
        summary = ProjectQuotationSummaryInfo.objects.select_related("project").get(pk=pk)
    except ProjectQuotationSummaryInfo.DoesNotExist:
        return JsonResponse({"status": "error", "message": "Quotation summary not found."}, status=404)

    excel_file = request.FILES.get("file")
    if not excel_file:
        return Response(
            {"status": "error", "message": "Excel file is required (form field: file)."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    try:
        import openpyxl
    except ImportError:
        return Response(
            {"status": "error", "message": "Excel import dependency not installed."},
            status=status.HTTP_500_INTERNAL_SERVER_ERROR,
        )

    try:
        workbook = openpyxl.load_workbook(excel_file, data_only=True)
        worksheet = workbook.active
    except Exception:
        return Response(
            {"status": "error", "message": "Invalid or unreadable Excel file."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    rows = list(worksheet.iter_rows(values_only=True))
    if not rows:
        return Response(
            {"status": "error", "message": "Excel file is empty."},
            status=status.HTTP_400_BAD_REQUEST,
        )

    column_map = _resolve_import_column_map(rows[0])
    if column_map.get("item_code") is None or column_map.get("requested_qty") is None:
        return Response(
            {
                "status": "error",
                "message": "Excel must include Item Code and Requested Qty columns.",
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    material_cost_type = CostTypeInfo.objects.filter(name__iexact="MATERIAL").order_by("id").first()
    if not material_cost_type:
        return Response(
            {
                "status": "error",
                "message": "MATERIAL cost type is not configured.",
            },
            status=status.HTTP_400_BAD_REQUEST,
        )

    data_rows = rows[1:] if column_map["has_header"] else rows
    created_count = 0
    updated_count = 0
    failed_count = 0
    blank_count = 0
    row_reports = []

    base_row_number = 2 if column_map["has_header"] else 1
    for index, row_values in enumerate(data_rows, start=base_row_number):
        values = list(row_values or [])

        max_idx = max(i for i in [
            column_map.get("item_category"),
            column_map.get("item_name"),
            column_map.get("item_code"),
            column_map.get("requested_qty"),
            column_map.get("room_name"),
            column_map.get("actual_cost"),
        ] if i is not None)
        if len(values) <= max_idx:
            values.extend([None] * (max_idx + 1 - len(values)))

        item_category_input = _as_excel_text(values[column_map["item_category"]]) if column_map.get("item_category") is not None else ""
        item_name_input = _as_excel_text(values[column_map["item_name"]]) if column_map.get("item_name") is not None else ""
        item_code_input = _as_excel_text(values[column_map["item_code"]])
        requested_qty_input = _as_excel_text(values[column_map["requested_qty"]])
        room_name_input = _as_excel_text(values[column_map["room_name"]]) if column_map.get("room_name") is not None else ""
        actual_cost_input = _as_excel_text(values[column_map["actual_cost"]]) if column_map.get("actual_cost") is not None else ""

        report_payload = {
            "row": index,
            "item_category_input": item_category_input,
            "item_name_input": item_name_input,
            "item_code_input": item_code_input,
            "requested_qty_input": requested_qty_input,
            "room_name_input": room_name_input,
            "actual_cost_input": actual_cost_input,
        }

        if not any(values):
            blank_count += 1
            continue

        if not item_code_input:
            failed_count += 1
            row_reports.append({**report_payload, "status": "failed", "message": "Item Code is required."})
            continue

        if not item_category_input:
            failed_count += 1
            row_reports.append({**report_payload, "status": "failed", "message": "Item Category is required."})
            continue

        if not item_name_input:
            failed_count += 1
            row_reports.append({**report_payload, "status": "failed", "message": "Item Name is required."})
            continue

        warning_notes = []
        requested_qty_value = _to_decimal_or_none(values[column_map["requested_qty"]])
        if requested_qty_value is None:
            requested_qty_value = Decimal("0")
            warning_notes.append("Requested Qty was invalid and defaulted to 0.")
        if requested_qty_value < 0:
            requested_qty_value = Decimal("0")
            warning_notes.append("Requested Qty was negative and defaulted to 0.")

        item_master = (
            LabFurnitureItem.objects.select_related("item_category")
            .filter(item_code__iexact=item_code_input)
            .order_by("id")
            .first()
        )
        if not item_master:
            failed_count += 1
            row_reports.append(
                {
                    **report_payload,
                    "status": "failed",
                    "message": f"Invalid Item Code '{item_code_input}'.",
                }
            )
            continue

        resolved_category_name = _as_excel_text(getattr(getattr(item_master, "item_category", None), "name", ""))
        if item_category_input and item_category_input.lower() != resolved_category_name.lower():
            failed_count += 1
            row_reports.append(
                {
                    **report_payload,
                    "status": "failed",
                    "message": (
                        f"Item Category '{item_category_input}' does not match Item Master "
                        f"('{resolved_category_name or '-'}')."
                    ),
                }
            )
            continue

        resolved_item_name = _as_excel_text(getattr(item_master, "item_name", ""))
        if item_name_input and item_name_input.lower() != resolved_item_name.lower():
            failed_count += 1
            row_reports.append(
                {
                    **report_payload,
                    "status": "failed",
                    "message": (
                        f"Item Name '{item_name_input}' does not match Item Master "
                        f"('{resolved_item_name or '-'}')."
                    ),
                }
            )
            continue

        room_obj = None
        if room_name_input:
            room_obj = RoomDataInfo.objects.filter(room_name__iexact=room_name_input).order_by("id").first()
            if not room_obj:
                warning_notes.append(f"Room '{room_name_input}' not found; room was left blank.")

        existing_row = (
            ProjectQuotationItemInfo.objects.filter(quotation_number=summary, item_code=item_master)
            .order_by("id")
            .first()
        )

        actual_cost_value = _to_decimal_or_none(values[column_map["actual_cost"]]) if column_map.get("actual_cost") is not None else None
        if actual_cost_value is None and existing_row is not None:
            actual_cost_value = existing_row.actual_cost
        if actual_cost_value is None:
            actual_cost_value = Decimal("0")

        payload = {
            "cost_type_id": material_cost_type.pk,
            "item_category_id": item_master.item_category_id,
            "item_name": item_master.item_name,
            "item_code_id": item_master.pk,
            "room_name_id": room_obj.pk if room_obj else None,
            "requested_qty": str(requested_qty_value),
            "actual_cost": str(actual_cost_value),
        }

        context = {"request": request, "allow_requested_qty_override": True}
        if existing_row:
            serializer = ProjectQuotationItemSerializer(existing_row, data=payload, partial=True, context=context)
        else:
            serializer = ProjectQuotationItemSerializer(
                data={**payload, "quotation_number": summary.quotation_number},
                context=context,
            )

        if not serializer.is_valid():
            failed_count += 1
            message = "Validation failed."
            errors = serializer.errors if isinstance(serializer.errors, dict) else {}
            for value in errors.values():
                if isinstance(value, (list, tuple)) and value:
                    message = str(value[0])
                    break
                if isinstance(value, dict):
                    nested_values = list(value.values())
                    if nested_values and isinstance(nested_values[0], (list, tuple)) and nested_values[0]:
                        message = str(nested_values[0][0])
                        break
            row_reports.append({**report_payload, "status": "failed", "message": message})
            continue

        saved_row, error_response = _safe_serializer_save(serializer, "Failed to import quotation item.")
        if error_response:
            failed_count += 1
            payload_data = getattr(error_response, "data", {}) if error_response is not None else {}
            row_reports.append(
                {
                    **report_payload,
                    "status": "failed",
                    "message": str(payload_data.get("message") or "Failed to import row."),
                }
            )
            continue

        if existing_row:
            updated_count += 1
            note_suffix = f" Warnings: {' '.join(warning_notes)}" if warning_notes else ""
            row_reports.append(
                {
                    **report_payload,
                    "status": "updated",
                    "message": f"Updated item {getattr(saved_row.item_code, 'item_code', item_code_input)}.{note_suffix}",
                }
            )
        else:
            created_count += 1
            note_suffix = f" Warnings: {' '.join(warning_notes)}" if warning_notes else ""
            row_reports.append(
                {
                    **report_payload,
                    "status": "created",
                    "message": f"Created item {getattr(saved_row.item_code, 'item_code', item_code_input)}.{note_suffix}",
                }
            )

    payload = ProjectQuotationSummaryView(request).detail_payload(summary)
    return Response(
        {
            "success": True,
            "status": "success",
            "message": "Quotation item import completed.",
            "summary": {
                "created": created_count,
                "updated": updated_count,
                "blank_rows": blank_count,
                "failed": failed_count,
                "total_processed": created_count + updated_count + failed_count,
            },
            "row_reports": row_reports,
            **payload,
        },
        status=status.HTTP_200_OK,
    )


@api_view(["GET"])
def check_project_quotation_lce_updates_api_view(request, pk):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    try:
        summary = ProjectQuotationSummaryInfo.objects.select_related("status").get(pk=pk)
    except ProjectQuotationSummaryInfo.DoesNotExist:
        return JsonResponse({"status": "error", "message": "Quotation summary not found."}, status=404)

    if _summary_status_name(summary) == ProjectQuotationSummaryInfo.STATUS_COMPLETED:
        return Response({"discrepancies": []}, status=status.HTTP_200_OK)

    from ..utils.project_quotation_costs import resolve_lce_cost_for_item

    discrepancies = []
    items = ProjectQuotationItemInfo.objects.select_related("item_code").filter(quotation_number=summary)
    for item in items:
        code_str = getattr(item.item_code, "item_code", "") if item.item_code else ""
        if not code_str:
            continue
        latest_lce = resolve_lce_cost_for_item(code_str)
        if latest_lce <= Decimal("0"):
            continue
        saved_cost = Decimal(str(item.actual_cost or 0)).quantize(Decimal("0.001"))
        if latest_lce != saved_cost:
            discrepancies.append({
                "item_id": item.pk,
                "item_code": code_str,
                "item_name": getattr(item.item_code, "item_name", "") or item.item_name or "",
                "old_cost": f"{saved_cost:.3f}",
                "new_lce_cost": f"{latest_lce:.3f}",
            })
    return Response({"discrepancies": discrepancies}, status=status.HTTP_200_OK)


@api_view(["POST"])
@csrf_protect
def apply_project_quotation_lce_updates_api_view(request, pk):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    try:
        summary = ProjectQuotationSummaryInfo.objects.select_related("status").get(pk=pk)
    except ProjectQuotationSummaryInfo.DoesNotExist:
        return JsonResponse({"status": "error", "message": "Quotation summary not found."}, status=404)

    from ..utils.project_quotation_costs import resolve_lce_cost_for_item

    updated_count = 0
    with transaction.atomic():
        items = list(
            ProjectQuotationItemInfo.objects.select_related("item_code").filter(quotation_number=summary)
        )
        for item in items:
            code_str = getattr(item.item_code, "item_code", "") if item.item_code else ""
            if not code_str:
                continue
            latest_lce = resolve_lce_cost_for_item(code_str)
            if latest_lce <= Decimal("0"):
                continue
            saved_cost = Decimal(str(item.actual_cost or 0)).quantize(Decimal("0.001"))
            if latest_lce != saved_cost:
                qty = Decimal(str(item.requested_qty or 0))
                item.actual_cost = latest_lce
                item.cost_per_qty = latest_lce
                item.total_cost = (qty * latest_lce).quantize(Decimal("0.001"))
                item.save()
                updated_count += 1

        if updated_count > 0:
            summary.save()

    payload = ProjectQuotationSummaryView(request).detail_payload(summary)
    return Response({"success": True, "updated_count": updated_count, **payload}, status=status.HTTP_200_OK)



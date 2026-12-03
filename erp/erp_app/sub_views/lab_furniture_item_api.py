from collections import defaultdict
import json
from decimal import Decimal, InvalidOperation

from django.db import IntegrityError
from django.db.models import Case, DecimalField, F, Q, Sum, Value, When
from django.db.models.functions import Coalesce
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from ..sub_models import (
    ItemCategory,
    ItemCodeName,
    LabFurnitureItem,
    UOM,
    ItemType_info,
    ProjectCostingItemAllocation,
    ProjectCostingItemInfo,
    ProjectQuotationItemInfo,
    RetrievalStatusInfo,
)
from ..utils import normalize_text


def _ensure_authenticated(request):
    if not request.user.is_authenticated:
        return JsonResponse({"message": "Authentication required."}, status=401)
    return None


def _read_json(request):
    try:
        return json.loads(request.body.decode("utf-8") or "{}")
    except (TypeError, ValueError):
        return {}


def _normalize_code(value):
    return normalize_text(value).upper()[:20]


def _serialize_category(obj):
    return {
        "id": obj.pk,
        "name": obj.name,
    }


def _serialize_item_code_name(obj, lce_options=None):
    updated_by_user = getattr(obj, "updated_by", None)
    updated_by_name = ""
    if updated_by_user:
        updated_by_name = (
            getattr(updated_by_user, "get_full_name", lambda: "")()
            or getattr(updated_by_user, "username", "")
            or str(updated_by_user)
        )
    cat_name = obj.item_category.name if getattr(obj, "item_category_id", None) else ""
    code = (obj.item_code or "").strip()
    name = (obj.item_name or "").strip()
    combined_parts = [p for p in [code, cat_name, name] if p]
    combined_item = " _ ".join(combined_parts) if combined_parts else "—"
    opts = lce_options if lce_options is not None else []
    selected_lce_id = getattr(obj, "selected_lce_estimate_id", None)
    active_cost = getattr(obj, "active_lce_cost", None)
    if active_cost is None and opts:
        active_cost = opts[0].get("lce_cost")
        if selected_lce_id is None:
            selected_lce_id = opts[0].get("lce_id")
    active_cost_str = f"{Decimal(str(active_cost)):.3f}" if active_cost not in (None, "") else ""
    return {
        "id": obj.pk,
        "item_code": obj.item_code,
        "item_name": obj.item_name,
        "item_category_id": getattr(obj, "item_category_id", None),
        "item_category": cat_name,
        "procurement_classification": getattr(obj, "procurement_classification", "") or "",
        "business_criticality": getattr(obj, "business_criticality", "") or "",
        "label": f"{obj.item_code} - {obj.item_name}",
        "combined_item": combined_item,
        "lce_options": opts,
        "selected_lce_estimate_id": selected_lce_id,
        "active_lce_cost": active_cost_str,
        "updated_at": getattr(obj, "updated_at", None).isoformat() if getattr(obj, "updated_at", None) else "",
        "updated_on": getattr(obj, "updated_at", None).strftime("%Y-%m-%d %H:%M:%S") if getattr(obj, "updated_at", None) else "",
        "updated_by": updated_by_name,
    }


def _resolve_existing_category(value):
    if value in (None, ""):
        return None

    if isinstance(value, ItemCategory):
        return value

    if isinstance(value, int) or (isinstance(value, str) and str(value).isdigit()):
        return ItemCategory.objects.filter(pk=int(value)).first()

    raw = normalize_text(value)
    if not raw:
        return None

    return ItemCategory.objects.filter(name__iexact=raw).first()


def _resolve_category(value):
    if value in (None, ""):
        return None

    if isinstance(value, ItemCategory):
        return value

    if isinstance(value, int) or (isinstance(value, str) and str(value).isdigit()):
        return ItemCategory.objects.filter(pk=int(value)).first()

    raw = normalize_text(value)
    if not raw:
        return None

    category = ItemCategory.objects.filter(name__iexact=raw).first()
    if category:
        return category

    return ItemCategory.objects.create(name=raw)


def _category_exists_case_insensitive(name):
    return ItemCategory.objects.filter(name__iexact=normalize_text(name)).exists()


def _resolve_item_code_name(lookup_id=None, code=None, name=None):
    if lookup_id not in (None, ""):
        return ItemCodeName.objects.filter(pk=lookup_id).first()

    normalized_code = _normalize_code(code)
    if normalized_code:
        return ItemCodeName.objects.filter(item_code__iexact=normalized_code).first()

    normalized_name = normalize_text(name)
    if normalized_name:
        return ItemCodeName.objects.filter(item_name__iexact=normalized_name).first()

    return None


def _format_qty_number(val):
    if val in (None, ""):
        return 0
    try:
        d = Decimal(str(val)).quantize(Decimal("0.01"))
        if d == d.to_integral():
            return int(d)
        return float(d)
    except Exception:
        return 0


def _serialize(
    obj,
    calculated_total_reqd=None,
    calculated_ordered_qty=None,
    calculated_physical_qty=None,
    calculated_consumed_qty=None,
    lce_options=None,
):
    item_category_id = getattr(obj, "item_category_id", None)
    uom_id = getattr(obj, "uom_id", None)
    item_type_id = getattr(obj, "item_type_id", None)
    updated_by_id = getattr(obj, "updated_by_id", None)

    if calculated_total_reqd is not None:
        total_reqd_dec = _to_decimal(calculated_total_reqd, "0")
    else:
        total_reqd_dec = _to_decimal(getattr(obj, "total_reqd", 0), "0")

    if calculated_physical_qty is not None:
        physical_qty = _to_decimal(calculated_physical_qty, "0")
    else:
        physical_qty = _to_decimal(getattr(obj, "physical_qty", 0), "0")
    if calculated_ordered_qty is not None:
        ordered_qty = _to_decimal(calculated_ordered_qty, "0")
    else:
        ordered_qty = _to_decimal(getattr(obj, "ordered_qty", 0), "0")
    physical_plus_ordered = physical_qty + ordered_qty
    recommended_free_stock = _to_decimal(getattr(obj, "recommended_free_stock_qty", 0), "0")
    to_order = total_reqd_dec - physical_plus_ordered
    to_order_including_free_stock = total_reqd_dec + recommended_free_stock - physical_plus_ordered

    opts = lce_options if lce_options is not None else []
    code_ref = getattr(obj, "item_code_ref", None)
    selected_lce_id = getattr(code_ref, "selected_lce_estimate_id", None) if code_ref else None
    active_cost = getattr(code_ref, "active_lce_cost", None) if code_ref else None
    if active_cost is None and opts:
        active_cost = opts[0].get("lce_cost")
        if selected_lce_id is None:
            selected_lce_id = opts[0].get("lce_id")
    active_cost_str = f"{Decimal(str(active_cost)):.3f}" if active_cost not in (None, "") else ""

    return {
        "id": obj.pk,
        "item_code_ref_id": getattr(obj, "item_code_ref_id", None),
        "item_name_ref_id": getattr(obj, "item_name_ref_id", None),
        "item_code": obj.item_code,
        "item_name": obj.item_name,
        "lce_options": opts,
        "selected_lce_estimate_id": selected_lce_id,
        "active_lce_cost": active_cost_str,
        "procurement_classification": getattr(obj, "procurement_classification", "") or "",
        "business_criticality": getattr(obj, "business_criticality", "") or "",
        "item_category": obj.item_category.name if item_category_id else "",
        "item_category_id": item_category_id,
        "uom": f"{obj.uom.name} ({obj.uom.symbol})" if uom_id else "",
        "uom_id": uom_id,
        "item_type": obj.item_type.it_name if item_type_id else "",
        "item_type_id": item_type_id,
        "length": str(obj.length),
        "width": str(obj.width),
        "height": str(obj.height),
        "volume": str(obj.volume),
        "recommended_free_stock_qty": _format_qty_number(recommended_free_stock),
        "warning_alert_qty": _format_qty_number(getattr(obj, "warning_alert_qty", 0)),
        "to_order_qty": _format_qty_number(to_order),
        "to_order_qty_including_free_stock": _format_qty_number(to_order_including_free_stock),
        "physical_plus_ordered_qty": _format_qty_number(physical_plus_ordered),
        "physical_qty": _format_qty_number(physical_qty),
        "ordered_qty": _format_qty_number(ordered_qty),
        "consumed_qty": _format_qty_number(calculated_consumed_qty or 0),
        "total_reqd": _format_qty_number(total_reqd_dec),
        "updated_by": obj.updated_by.username if updated_by_id else "",
        "updated_on": obj.updated_at.isoformat() if getattr(obj, "updated_at", None) else "",
        "available_qty": str(physical_qty),
    }


def _to_decimal(value, fallback="0"):
    if value in (None, ""):
        return Decimal(str(fallback))
    try:
        return Decimal(str(value))
    except (InvalidOperation, ValueError, TypeError):
        return Decimal(str(fallback))


def _to_int(value, fallback=0):
    if value in (None, ""):
        return int(fallback)
    try:
        return int(value)
    except (ValueError, TypeError):
        return int(fallback)


def _resolve_uom(value):
    if value in (None, ""):
        return None

    if isinstance(value, int) or (isinstance(value, str) and str(value).isdigit()):
        return UOM.objects.filter(pk=int(value)).first()

    raw = normalize_text(value)
    if not raw:
        return None

    return UOM.objects.filter(name__iexact=raw).first() or UOM.objects.filter(symbol__iexact=raw).first()


def _resolve_item_type(value):
    if value in (None, ""):
        return None

    if isinstance(value, int) or (isinstance(value, str) and str(value).isdigit()):
        return ItemType_info.objects.filter(pk=int(value)).first()

    raw = normalize_text(value)
    if not raw:
        return None

    return ItemType_info.objects.filter(it_name__iexact=raw).first()


def _duplicate_exists(item_code_name, item_category, exclude_id=None):
    qs = LabFurnitureItem.objects.filter(
        item_name_ref=item_code_name,
        item_category=item_category,
    )
    if exclude_id is not None:
        qs = qs.exclude(pk=exclude_id)
    return qs.exists()


@require_GET
def list_lab_furniture_item_categories_api_view(request):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    rows = ItemCategory.objects.order_by("name")
    return JsonResponse({"item_categories": [_serialize_category(row) for row in rows]})


@require_GET
def list_item_code_names_api_view(request):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    from ..sub_models.lce_estimate import LCEEstimateItem

    lce_map = {}
    for li in (
        LCEEstimateItem.objects.select_related("lce_estimate", "item_code__item_code_ref")
        .order_by("-lce_cost", "-id")
    ):
        ref_id = getattr(getattr(li, "item_code", None), "item_code_ref_id", None)
        if not ref_id:
            continue
        cost_dec = Decimal(str(li.lce_cost or 0)).quantize(Decimal("0.001"))
        lce_map.setdefault(ref_id, []).append({
            "lce_id": li.lce_estimate_id,
            "lce_number": f"LCE_{li.lce_estimate_id:03d}",
            "lce_cost": f"{cost_dec:.3f}",
            "label": f"LCE_{li.lce_estimate_id:03d} — {cost_dec:.3f} OMR",
        })

    rows = ItemCodeName.objects.select_related("item_category", "updated_by").order_by("item_code")
    return JsonResponse({
        "item_code_names": [
            _serialize_item_code_name(row, lce_options=lce_map.get(row.pk, []))
            for row in rows
        ]
    })


@require_POST
@csrf_protect
def change_item_code_name_lce_api_view(request, pk):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    obj = ItemCodeName.objects.filter(pk=pk).first()
    if not obj:
        return JsonResponse({"message": "Item code not found."}, status=404)

    payload = _read_json(request)
    lce_id = payload.get("lce_estimate_id")
    raw_cost = payload.get("lce_cost")
    apply_to_wip = payload.get("apply_to_wip")  # None, True, False

    if raw_cost in (None, ""):
        return JsonResponse({"message": "LCE cost is required."}, status=400)
    try:
        new_cost = Decimal(str(raw_cost)).quantize(Decimal("0.001"))
    except Exception:
        return JsonResponse({"message": "Invalid LCE cost."}, status=400)

    from ..sub_models.lce_estimate import LCEEstimateItem
    from ..sub_models.project_costing_items_mod import ProjectCostingItemInfo
    from ..sub_models.project_quotation_items_mod import ProjectQuotationItemInfo

    old_cost_val = obj.active_lce_cost
    old_cost_str = f"{Decimal(str(old_cost_val)):.3f}" if old_cost_val is not None else "0.000"

    # Trace WIP Project Costing items and WIP Project Quotation items
    wip_costing_items = list(
        ProjectCostingItemInfo.objects.select_related(
            "costing_id", "costing_id__project", "costing_id__project__customer", "costing_id__status"
        )
        .filter(item_code__item_code_ref__item_code__iexact=obj.item_code)
        .exclude(costing_id__status__status_name__iexact="Completed")
    )
    wip_quotation_items = list(
        ProjectQuotationItemInfo.objects.select_related(
            "quotation_number", "quotation_number__project", "quotation_number__project__customer", "quotation_number__status"
        )
        .filter(item_code__item_code_ref__item_code__iexact=obj.item_code)
        .exclude(quotation_number__status__status_name__iexact="Completed")
    )

    wip_references = []
    for ci in wip_costing_items:
        c_sum = ci.costing_id
        proj = getattr(c_sum, "project", None)
        cust = getattr(proj, "customer", None) if proj else None
        wip_references.append({
            "type": "Project Costing",
            "ref": getattr(c_sum, "costing_id", f"Costing #{c_sum.pk}"),
            "project": f"{getattr(proj, 'project_id', '')} - {getattr(proj, 'project_name', '')}".strip(" -"),
            "customer": getattr(cust, "name", "") if cust else "",
            "old_cost": f"{Decimal(str(ci.actual_cost or 0)):.3f}",
        })
    for qi in wip_quotation_items:
        q_sum = qi.quotation_number
        proj = getattr(q_sum, "project", None)
        cust = getattr(proj, "customer", None) if proj else None
        wip_references.append({
            "type": "Project Quotation",
            "ref": getattr(q_sum, "quotation_number", f"Quotation #{q_sum.pk}"),
            "project": f"{getattr(proj, 'project_id', '')} - {getattr(proj, 'project_name', '')}".strip(" -"),
            "customer": getattr(cust, "name", "") if cust else "",
            "old_cost": f"{Decimal(str(qi.actual_cost or 0)):.3f}",
        })

    if apply_to_wip is None and wip_references:
        return JsonResponse({
            "requires_confirmation": True,
            "item_code": obj.item_code,
            "item_name": obj.item_name,
            "old_lce_cost": old_cost_str,
            "new_lce_cost": f"{new_cost:.3f}",
            "wip_references": wip_references,
        })

    obj.selected_lce_estimate_id = int(lce_id) if lce_id not in (None, "") else None
    obj.active_lce_cost = new_cost
    obj.updated_by = request.user
    obj.save(update_fields=["selected_lce_estimate_id", "active_lce_cost", "updated_by", "updated_at"])

    updated_wip_count = 0
    if apply_to_wip is True:
        affected_costing_ids = set()
        for ci in wip_costing_items:
            qty = Decimal(str(ci.requested_qty or 0))
            ci.actual_cost = new_cost
            ci.cost_per_qty = new_cost
            ci.total_cost = (qty * new_cost).quantize(Decimal("0.001"))
            ci.save()
            affected_costing_ids.add(ci.costing_id_id)
            updated_wip_count += 1

        if affected_costing_ids:
            from ..sub_models.project_costing_summary_mod import ProjectCostingSummaryInfo
            for c_sum in ProjectCostingSummaryInfo.objects.filter(pk__in=affected_costing_ids):
                mat_total = sum(
                    (Decimal(str(r.total_cost or 0)) for r in c_sum.costing_items.all()),
                    Decimal("0.000"),
                )
                c_sum.total_material_cost = mat_total.quantize(Decimal("0.001"))
                c_sum.save()

        affected_quotation_ids = set()
        for qi in wip_quotation_items:
            qty = Decimal(str(qi.requested_qty or 0))
            qi.actual_cost = new_cost
            qi.cost_per_qty = new_cost
            qi.total_cost = (qty * new_cost).quantize(Decimal("0.001"))
            qi.save()
            affected_quotation_ids.add(qi.quotation_number_id)
            updated_wip_count += 1

        if affected_quotation_ids:
            from ..sub_models.project_quotation_summary_mod import ProjectQuotationSummaryInfo
            for q_sum in ProjectQuotationSummaryInfo.objects.filter(pk__in=affected_quotation_ids):
                q_sum.save()

    lce_opts = [
        {
            "lce_id": li.lce_estimate_id,
            "lce_number": f"LCE_{li.lce_estimate_id:03d}",
            "lce_cost": f"{Decimal(str(li.lce_cost or 0)).quantize(Decimal('0.001')):.3f}",
            "label": f"LCE_{li.lce_estimate_id:03d} — {Decimal(str(li.lce_cost or 0)).quantize(Decimal('0.001')):.3f} OMR",
        }
        for li in LCEEstimateItem.objects.filter(item_code__item_code_ref=obj).order_by("-lce_cost", "-id")
    ]
    return JsonResponse({
        "success": True,
        "updated_wip_count": updated_wip_count,
        "item": _serialize_item_code_name(obj, lce_options=lce_opts),
    })


@require_POST
@csrf_protect
def create_item_code_name_api_view(request):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    payload = _read_json(request)
    item_code = _normalize_code(payload.get("item_code"))
    item_name = normalize_text(payload.get("item_name"))
    item_category = _resolve_category(payload.get("item_category_id", payload.get("item_category")))
    procurement_classification = normalize_text(payload.get("procurement_classification", "")).upper()
    business_criticality = normalize_text(payload.get("business_criticality", "")).upper()

    if not item_code:
        return JsonResponse({"message": "Item code is required."}, status=400)
    if not item_name:
        return JsonResponse({"message": "Item name is required."}, status=400)
    if not item_category:
        return JsonResponse({"message": "Item category is required."}, status=400)

    if ItemCodeName.objects.filter(item_code__iexact=item_code).exists():
        return JsonResponse({"message": "Item code already exists."}, status=400)
    if ItemCodeName.objects.filter(item_name__iexact=item_name).exists():
        return JsonResponse({"message": "Item name already exists."}, status=400)

    obj = ItemCodeName(
        item_code=item_code,
        item_name=item_name,
        item_category=item_category,
        procurement_classification=procurement_classification,
        business_criticality=business_criticality,
        updated_by=request.user if getattr(request, "user", None) and request.user.is_authenticated else None,
    )
    try:
        obj.save()
    except IntegrityError:
        return JsonResponse({"message": "Unable to save item code name."}, status=400)

    return JsonResponse({"success": True, "item_code_name": _serialize_item_code_name(obj)}, status=201)


def _get_item_code_name_downstream_links(obj):
    details = []

    # 1. Stock Item Master (LabFurnitureItem)
    stock_items = list(
        LabFurnitureItem.objects.filter(Q(item_code_ref=obj) | Q(item_name_ref=obj))
        .select_related("item_category", "item_code_ref", "item_name_ref")
    )
    for si in stock_items:
        c_code = si.item_code_ref.item_code if si.item_code_ref else obj.item_code
        c_name = si.item_name_ref.item_name if si.item_name_ref else obj.item_name
        cat_name = si.item_category.name if si.item_category else "Uncategorized"
        details.append(f"Stock Item Master: [{c_code}] {c_name} (Category: {cat_name})")

    stock_item_ids = [si.id for si in stock_items]

    # 2. Project Quotations (ProjectQuotationItemInfo)
    try:
        from ..sub_models.project_quotation_items_mod import ProjectQuotationItemInfo
        q_filter = Q(item_name__iexact=obj.item_name)
        if stock_item_ids:
            q_filter |= Q(item_code_id__in=stock_item_ids)

        q_items = list(
            ProjectQuotationItemInfo.objects.filter(q_filter)
            .select_related("quotation_number")[:20]
        )
        for qi in q_items:
            q_num = getattr(qi.quotation_number, "quotation_number", None) or "Quotation"
            p_id = getattr(qi.quotation_number, "project_id", None) or ""
            proj_str = f"Project {p_id} | Quotation {q_num}" if p_id else f"Quotation {q_num}"
            details.append(f"Project Quotation: {proj_str} (Item: {qi.item_name or obj.item_name})")
    except Exception:
        pass

    # 3. Project Costings (ProjectCostingItemInfo)
    try:
        from ..sub_models.project_costing_items_mod import ProjectCostingItemInfo
        c_filter = Q(item_name__iexact=obj.item_name)
        if stock_item_ids:
            c_filter |= Q(item_code_id__in=stock_item_ids)

        c_items = list(
            ProjectCostingItemInfo.objects.filter(c_filter)
            .select_related("costing_id")[:20]
        )
        for ci in c_items:
            c_num = getattr(ci.costing_id, "quotation_number", None) or getattr(ci.costing_id, "costing_id", None) or "Costing"
            p_id = getattr(ci.costing_id, "project_id", None) or ""
            proj_str = f"Project {p_id} | Costing {c_num}" if p_id else f"Costing {c_num}"
            details.append(f"Project Costing: {proj_str} (Item: {ci.item_name or obj.item_name})")
    except Exception:
        pass

    # 4. Project Templates (ProjectTemplateItem)
    if stock_item_ids:
        try:
            from ..sub_models.project_template import ProjectTemplateItem
            t_items = list(
                ProjectTemplateItem.objects.filter(item_code_id__in=stock_item_ids)
                .select_related("template")[:15]
            )
            for ti in t_items:
                t_name = ti.template.name if ti.template else "Template"
                details.append(f"Project Template (BOM): {t_name}")
        except Exception:
            pass

    # 5. Stock Purchases / Received Goods (StockPurchaseItem)
    try:
        from ..sub_models.stock_purchase import StockPurchaseItem
        sp_filter = Q(item_name__iexact=obj.item_name)
        if stock_item_ids:
            sp_filter |= Q(item_code_id__in=stock_item_ids)

        sp_items = list(
            StockPurchaseItem.objects.filter(sp_filter)
            .select_related("vendor_detail")[:15]
        )
        for spi in sp_items:
            purchase_id = getattr(spi.vendor_detail, "purchase_id", None) or "SP"
            inv_no = getattr(spi.vendor_detail, "invoice_number", None)
            inv_str = f" | Inv: {inv_no}" if inv_no else ""
            grn_str = f" | GRN: {spi.grn_number}" if getattr(spi, "grn_number", None) else ""
            details.append(f"Stock Purchase: {purchase_id}{inv_str}{grn_str} (Item: {spi.item_name})")
    except Exception:
        pass

    # 6. Procurement Orders (PlaceStockOrderItem)
    try:
        from ..sub_models.place_stock_order_mod import PlaceStockOrderItem
        po_filter = Q(item_code__iexact=obj.item_code) | Q(item_name__iexact=obj.item_name)
        if stock_item_ids:
            po_filter |= Q(item_code_ref_id__in=stock_item_ids)

        po_items = list(
            PlaceStockOrderItem.objects.filter(po_filter)
            .select_related("order")[:15]
        )
        for poi in po_items:
            order_code = getattr(poi.order, "order_code", None) or f"PO-{poi.order_id}"
            details.append(f"Procurement Order: {order_code} | Item: {poi.item_name or obj.item_name}")
    except Exception:
        pass

    # 7. Stock Manufacture (StockManufactureItem)
    try:
        from ..sub_models.stock_manufacture import StockManufactureItem
        sm_filter = Q(item_name__iexact=obj.item_name)
        if stock_item_ids:
            sm_filter |= Q(item_code_id__in=stock_item_ids)

        sm_items = list(StockManufactureItem.objects.filter(sm_filter)[:10])
        for smi in sm_items:
            details.append(f"Stock Manufacture: Item {smi.item_name}")
    except Exception:
        pass

    # 8. Item Costing (ItemCostingInfo)
    try:
        from ..sub_models.item_costing_mod import ItemCostingInfo
        ic_items = list(
            ItemCostingInfo.objects.filter(
                Q(ic_item_code__iexact=obj.item_code) | Q(ic_item_description__iexact=obj.item_name)
            ).select_related("ic_project_ref")[:10]
        )
        for ici in ic_items:
            p_id = getattr(ici.ic_project_ref, "project_id", "N/A") if ici.ic_project_ref else "N/A"
            details.append(f"Item Costing: Project {p_id} | Code: {ici.ic_item_code}")
    except Exception:
        pass

    # Deduplicate while preserving order
    seen = set()
    deduped = []
    for d in details:
        if d not in seen:
            seen.add(d)
            deduped.append(d)

    return deduped


@require_GET
def check_item_code_name_downstream_api_view(request, pk):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    obj = ItemCodeName.objects.select_related("item_category").filter(pk=pk).first()
    if not obj:
        return JsonResponse({"message": "Item code name not found."}, status=404)

    downstream_links = _get_item_code_name_downstream_links(obj)
    has_downstream = len(downstream_links) > 0

    return JsonResponse({
        "has_downstream": has_downstream,
        "details": downstream_links,
        "item_code": obj.item_code,
        "item_name": obj.item_name,
        "message": (
            f"Item Code '{obj.item_code}' ({obj.item_name}) cannot be deleted because it is referenced in {len(downstream_links)} downstream record(s)."
            if has_downstream
            else "No downstream dependencies found."
        ),
    })


@require_http_methods(["PATCH", "DELETE"])
@csrf_protect
def item_code_name_detail_api_view(request, pk):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    obj = ItemCodeName.objects.select_related("item_category", "updated_by").filter(pk=pk).first()
    if not obj:
        return JsonResponse({"message": "Item code name not found."}, status=404)

    if request.method == "DELETE":
        downstream_links = _get_item_code_name_downstream_links(obj)
        if downstream_links:
            return JsonResponse({
                "has_downstream": True,
                "message": f"Item Code '{obj.item_code}' ({obj.item_name}) cannot be deleted because it is referenced in {len(downstream_links)} downstream record(s).",
                "details": downstream_links,
            }, status=400)

        item_code_str = obj.item_code
        obj.delete()
        return JsonResponse({"success": True, "message": f"Item Code '{item_code_str}' deleted successfully."})

    payload = _read_json(request)
    item_code = _normalize_code(payload.get("item_code", obj.item_code))
    item_name = normalize_text(payload.get("item_name", obj.item_name))

    category_mode = payload.get("category_mode")
    rename_category = payload.get("rename_category") or category_mode == "rename"

    if rename_category and obj.item_category:
        new_cat_name = normalize_text(payload.get("item_category", payload.get("new_category_name", "")))
        if new_cat_name and new_cat_name.lower() != obj.item_category.name.lower():
            old_cat_name = obj.item_category.name
            cat_obj = obj.item_category
            cat_obj.name = new_cat_name
            cat_obj.save(update_fields=["name"])

            # Propagate to any models storing category as CharField
            from ..sub_models.lce_estimate import LCEEstimateItem
            from ..sub_models.place_stock_order_mod import PlaceStockOrderItem
            try:
                LCEEstimateItem.objects.filter(item_category__iexact=old_cat_name).update(item_category=new_cat_name)
            except Exception:
                pass
            try:
                PlaceStockOrderItem.objects.filter(item_category__iexact=old_cat_name).update(item_category=new_cat_name)
            except Exception:
                pass
            item_category = cat_obj
        else:
            item_category = obj.item_category
    else:
        item_category = _resolve_category(payload.get("item_category_id", payload.get("item_category", obj.item_category_id)))
        if item_category and item_category.pk != obj.item_category_id:
            # Category was changed to another category -> update any linked LabFurnitureItem records too
            LabFurnitureItem.objects.filter(item_code_ref=obj).update(item_category=item_category)

    if not item_code:
        return JsonResponse({"message": "Item code is required."}, status=400)
    if not item_name:
        return JsonResponse({"message": "Item name is required."}, status=400)
    if not item_category:
        return JsonResponse({"message": "Item category is required."}, status=400)

    if ItemCodeName.objects.filter(item_code__iexact=item_code).exclude(pk=obj.pk).exists():
        return JsonResponse({"message": "Item code already exists."}, status=400)
    if ItemCodeName.objects.filter(item_name__iexact=item_name).exclude(pk=obj.pk).exists():
        return JsonResponse({"message": "Item name already exists."}, status=400)

    obj.item_code = item_code
    obj.item_name = item_name
    obj.item_category = item_category
    if getattr(request, "user", None) and request.user.is_authenticated:
        obj.updated_by = request.user
    if "procurement_classification" in payload:
        obj.procurement_classification = normalize_text(payload.get("procurement_classification", "")).upper()
    if "business_criticality" in payload:
        obj.business_criticality = normalize_text(payload.get("business_criticality", "")).upper()
    try:
        obj.save()
    except IntegrityError:
        return JsonResponse({"message": "Unable to save item code name."}, status=400)

    return JsonResponse({"success": True, "item_code_name": _serialize_item_code_name(obj)})


@require_POST
@csrf_protect
def create_lab_furniture_item_category_api_view(request):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    payload = _read_json(request)
    name = normalize_text(payload.get("name", ""))
    if not name:
        return JsonResponse({"message": "Category name is required."}, status=400)
    if _category_exists_case_insensitive(name):
        return JsonResponse({"message": "Category already exists."}, status=400)

    obj, _created = ItemCategory.objects.get_or_create(name=name)
    return JsonResponse({"success": True, "item_category": _serialize_category(obj)}, status=201)

@csrf_protect
def update_lab_furniture_item_category_api_view(request, pk):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    cat = ItemCategory.objects.filter(pk=pk).first()
    if not cat:
        return JsonResponse({"message": "Category not found."}, status=404)

    payload = _read_json(request)
    new_name = normalize_text(payload.get("name") or payload.get("category_name", ""))
    if not new_name:
        return JsonResponse({"message": "Category name is required."}, status=400)

    old_name = cat.name
    if new_name.lower() != old_name.lower():
        existing = ItemCategory.objects.filter(name__iexact=new_name).exclude(pk=cat.pk).first()
        if existing:
            return JsonResponse({"message": f'Category "{new_name}" already exists.'}, status=400)
        cat.name = new_name
        cat.save(update_fields=["name"])

        from ..sub_models.lce_estimate import LCEEstimateItem
        from ..sub_models.place_stock_order_mod import PlaceStockOrderItem
        try:
            LCEEstimateItem.objects.filter(item_category__iexact=old_name).update(item_category=new_name)
        except Exception:
            pass
        try:
            PlaceStockOrderItem.objects.filter(item_category__iexact=old_name).update(item_category=new_name)
        except Exception:
            pass

    return JsonResponse({"success": True, "item_category": _serialize_category(cat)})


def get_item_requested_projects_data(item):
    """
    Returns list of projects requesting this item where status is 'Work In Progress'.
    Precedence: If a project contains both a Quotation and a Costing,
    the items in Costing are considered (Costing is the cloned version of Quotation).
    Costing items require retrieval_status__status_name__iexact='Item Requested'.
    """
    # 1. Costing items
    c_rows = (
        ProjectCostingItemInfo.objects.filter(
            item_code=item,
            costing_id__status__status_name__iexact="Work In Progress",
            retrieval_status__status_name__iexact="Item Requested",
            requested_qty__gt=0,
        )
        .values(
            "costing_id__project_id",
            "costing_id__project__project_id",
            "costing_id__project__project_name",
            "costing_id__costing_id",
        )
        .annotate(total_qty=Sum("requested_qty"))
        .order_by("costing_id__project__project_id")
    )

    projects = []
    for r in c_rows:
        code = r["costing_id__project__project_id"] or ""
        name = r["costing_id__project__project_name"] or ""
        display = f"{code} - {name}".strip(" -") if name else code
        projects.append({
            "project_id": code,
            "project_name": name,
            "project_display": display,
            "requested_qty": _format_qty_number(r["total_qty"]),
            "reference_no": r["costing_id__costing_id"] or "",
        })

    return projects


@require_GET
def item_requested_projects_api_view(request, pk):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    item = None
    pk_str = str(pk).strip()
    if pk_str.isdigit():
        item = (
            LabFurnitureItem.objects.select_related("item_code_ref", "item_name_ref", "item_category")
            .filter(pk=int(pk_str))
            .first()
        )
    if not item:
        clean_code = pk_str.replace("item-", "").strip()
        item = (
            LabFurnitureItem.objects.select_related("item_code_ref", "item_name_ref", "item_category")
            .filter(Q(item_code__iexact=clean_code) | Q(item_code_ref__item_code__iexact=clean_code))
            .first()
        )
    if not item:
        return JsonResponse({"message": "Item not found."}, status=404)

    projects = get_item_requested_projects_data(item)
    total_reqd = sum(Decimal(str(p["requested_qty"])) for p in projects)

    return JsonResponse({
        "success": True,
        "item_id": item.pk,
        "item_code": item.item_code,
        "item_name": item.item_name,
        "item_category": item.item_category.name if item.item_category else "",
        "total_reqd": _format_qty_number(total_reqd),
        "projects": projects,
    })


@require_GET
def item_ordered_pos_api_view(request, pk):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    item = (
        LabFurnitureItem.objects.select_related("item_code_ref", "item_name_ref", "item_category")
        .filter(pk=pk)
        .first()
    )
    if not item:
        return JsonResponse({"message": "Item not found."}, status=404)

    from ..sub_models.place_stock_order_mod import PlaceStockOrderItem
    code = (item.item_code or "").strip().upper()

    po_items = (
        PlaceStockOrderItem.objects.filter(
            Q(item_code_ref=item) | Q(item_code__iexact=code),
            order__status__iexact="Order Placed",
        )
        .select_related("order", "order__vendor")
        .order_by("-order__created_at", "-id")
    )

    pos_list = []
    total_ordered_qty = Decimal("0")
    for poi in po_items:
        order = poi.order
        qty = poi.order_qty or Decimal("0")
        total_ordered_qty += qty
        po_num = order.order_code or f"PO-{order.id}"
        pos_list.append({
            "id": poi.id,
            "po_id": order.id,
            "po_number": po_num,
            "order_code": po_num,
            "vendor_name": order.vendor.vendor_name if order.vendor else "—",
            "vendor_code": order.vendor.vendor_code if order.vendor else "",
            "order_qty": _format_qty_number(qty),
            "status": order.status or "Order Placed",
            "created_at": order.created_at.strftime("%Y-%m-%d %H:%M") if getattr(order, "created_at", None) else "—",
            "created_by": str(order.created_by or "—"),
        })

    return JsonResponse({
        "success": True,
        "item_id": item.pk,
        "item_code": item.item_code,
        "item_name": item.item_name,
        "item_category": item.item_category.name if item.item_category else "",
        "total_ordered_qty": _format_qty_number(total_ordered_qty),
        "pos": pos_list,
    })


def _consumed_retrieval_statuses():
    return [
        RetrievalStatusInfo.STATUS_ITEM_SUPPLIED,
        RetrievalStatusInfo.STATUS_ITEM_ACCEPTED,
        RetrievalStatusInfo.STATUS_ITEM_RETURN,
        RetrievalStatusInfo.STATUS_ITEM_RETURN_ACCEPTED,
    ]


def _allocation_consumption_rows(*, item_id=None, group_by_project=False):
    status_filter = Q(retrieval_status__status_name__in=_consumed_retrieval_statuses()) | Q(
        retrieval_status__isnull=True,
        costing_item__retrieval_status__status_name__in=_consumed_retrieval_statuses(),
    )
    rows = ProjectCostingItemAllocation.objects.filter(
        costing_item__item_code_id__isnull=False,
    ).filter(status_filter)
    if item_id is not None:
        rows = rows.filter(costing_item__item_code_id=item_id)

    group_fields = ["costing_item__item_code_id"]
    if group_by_project:
        group_fields.extend([
            "costing_item__costing_id__project_id",
            "costing_item__costing_id__project__project_id",
            "costing_item__costing_id__project__project_name",
        ])
    return rows.values(*group_fields).annotate(
        allocated_total=Sum("allocated_qty"),
        returned_total=Sum("returned_qty"),
    )


@require_GET
def item_consumed_projects_api_view(request, pk):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    item = (
        LabFurnitureItem.objects.select_related("item_code_ref", "item_name_ref", "item_category")
        .filter(pk=pk)
        .first()
    )
    if not item:
        return JsonResponse({"message": "Item not found."}, status=404)

    projects_by_id = {}
    for row in _allocation_consumption_rows(item_id=item.pk, group_by_project=True):
        project_id = row["costing_item__costing_id__project_id"]
        consumed_qty = (row["allocated_total"] or Decimal("0")) - (row["returned_total"] or Decimal("0"))
        if consumed_qty <= 0:
            continue
        project_code = row["costing_item__costing_id__project__project_id"] or ""
        project_name = row["costing_item__costing_id__project__project_name"] or ""
        project = projects_by_id.setdefault(project_id, {
            "project_id": project_code,
            "project_name": project_name,
            "consumed_qty": Decimal("0"),
        })
        current_consumed = project.get("consumed_qty")
        if not isinstance(current_consumed, Decimal):
            current_consumed = Decimal(str(current_consumed or "0"))
        project["consumed_qty"] = current_consumed + consumed_qty

    legacy_rows = (
        ProjectCostingItemInfo.objects.filter(
            item_code_id=item.pk,
            retrieval_status__status_name__in=_consumed_retrieval_statuses(),
            grn_allocations__isnull=True,
        )
        .values(
            "costing_id__project_id",
            "costing_id__project__project_id",
            "costing_id__project__project_name",
        )
        .annotate(consumed_total=Sum("accepted_qty"))
    )
    for row in legacy_rows:
        consumed_qty = row["consumed_total"] or Decimal("0")
        if consumed_qty <= 0:
            continue
        project_id = row["costing_id__project_id"]
        project = projects_by_id.setdefault(project_id, {
            "project_id": row["costing_id__project__project_id"] or "",
            "project_name": row["costing_id__project__project_name"] or "",
            "consumed_qty": Decimal("0"),
        })
        current_consumed = project.get("consumed_qty")
        if not isinstance(current_consumed, Decimal):
            current_consumed = Decimal(str(current_consumed or "0"))
        project["consumed_qty"] = current_consumed + consumed_qty

    projects = []
    for project in projects_by_id.values():
        project["project_display"] = (
            f'{project["project_id"]} - {project["project_name"]}'.strip(" -")
            if project["project_name"] else project["project_id"]
        )
        project["consumed_qty"] = _format_qty_number(project["consumed_qty"])
        projects.append(project)
    projects.sort(key=lambda project: (project["project_id"] or "").lower())
    total_consumed_qty = sum(
        (Decimal(str(project["consumed_qty"])) for project in projects),
        Decimal("0"),
    )

    return JsonResponse({
        "success": True,
        "item_id": item.pk,
        "item_code": item.item_code,
        "item_name": item.item_name,
        "item_category": item.item_category.name if item.item_category else "",
        "total_consumed_qty": _format_qty_number(total_consumed_qty),
        "projects": projects,
    })


@require_GET
def list_lab_furniture_items_api_view(request):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    # Live total_reqd for all items in 2 fast queries
    c_items = (
        ProjectCostingItemInfo.objects.filter(
            costing_id__status__status_name__iexact="Work In Progress",
            retrieval_status__status_name__iexact="Item Requested",
            requested_qty__gt=0,
        )
        .values("item_code_id", "costing_id__project_id")
        .annotate(tot=Sum("requested_qty"))
    )

    item_totals = defaultdict(Decimal)
    for c in c_items:
        i_id = c["item_code_id"]
        if i_id:
            item_totals[i_id] += c["tot"] or Decimal("0")

    from ..sub_models.place_stock_order_mod import PlaceStockOrderItem
    po_items_placed = (
        PlaceStockOrderItem.objects.filter(order__status__iexact="Order Placed")
        .values("item_code_ref_id", "item_code")
        .annotate(tot=Sum("order_qty"))
    )
    po_totals_by_id = defaultdict(Decimal)
    po_totals_by_code = defaultdict(Decimal)
    for p in po_items_placed:
        tot = p["tot"] or Decimal("0")
        if p["item_code_ref_id"]:
            po_totals_by_id[p["item_code_ref_id"]] += tot
        if p["item_code"]:
            po_totals_by_code[p["item_code"].strip().upper()] += tot

    consumed_totals = defaultdict(Decimal)
    for row in _allocation_consumption_rows():
        item_id = row["costing_item__item_code_id"]
        consumed_totals[item_id] += (
            (row["allocated_total"] or Decimal("0")) - (row["returned_total"] or Decimal("0"))
        )
    legacy_consumed_items = (
        ProjectCostingItemInfo.objects.filter(
            item_code_id__isnull=False,
            retrieval_status__status_name__in=_consumed_retrieval_statuses(),
            grn_allocations__isnull=True,
        )
        .values("item_code_id")
        .annotate(consumed_total=Sum("accepted_qty"))
    )
    for row in legacy_consumed_items:
        consumed_totals[row["item_code_id"]] += row["consumed_total"] or Decimal("0")

    from ..sub_models.lce_estimate import LCEEstimateItem

    lce_map = {}
    for li in LCEEstimateItem.objects.select_related("lce_estimate").order_by("-lce_cost", "-id"):
        if not li.item_code_id:
            continue
        cost_dec = Decimal(str(li.lce_cost or 0)).quantize(Decimal("0.001"))
        lce_map.setdefault(li.item_code_id, []).append({
            "lce_id": li.lce_estimate_id,
            "lce_number": f"LCE_{li.lce_estimate_id:03d}",
            "lce_cost": f"{cost_dec:.3f}",
            "label": f"LCE_{li.lce_estimate_id:03d} — {cost_dec:.3f} OMR",
        })

    rows = (
        LabFurnitureItem.objects.select_related("item_code_ref", "item_name_ref", "item_category", "uom", "item_type", "updated_by")
        .annotate(
            purchased_qty_total=Coalesce(
                Sum(
                    Case(
                        When(stock_purchase_items__purchase_qty__gt=0, then=F("stock_purchase_items__purchase_qty")),
                        default=F("stock_purchase_items__quantity"),
                        output_field=DecimalField(max_digits=12, decimal_places=0),
                    )
                ),
                Value(Decimal("0"), output_field=DecimalField(max_digits=14, decimal_places=2)),
            )
        )
        .order_by("item_code_ref__item_code", "item_category__name", "item_name_ref__item_name")
    )
    return JsonResponse({
        "lab_furniture_items": [
            _serialize(
                row,
                calculated_total_reqd=item_totals.get(row.pk),
                calculated_ordered_qty=(
                    po_totals_by_id.get(row.pk)
                    or po_totals_by_code.get((row.item_code or "").strip().upper(), Decimal("0"))
                ),
                calculated_physical_qty=max(
                    Decimal("0"),
                    _to_decimal(getattr(row, "purchased_qty_total", 0), "0") - consumed_totals.get(row.pk, Decimal("0")),
                ),
                calculated_consumed_qty=consumed_totals.get(row.pk, Decimal("0")),
                lce_options=lce_map.get(row.pk, []),
            )
            for row in rows
        ]
    })


@require_POST
@csrf_protect
def create_lab_furniture_item_api_view(request):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    payload = _read_json(request)
    raw_uom_value = payload.get("uom_id", payload.get("uom"))
    raw_item_type_value = payload.get("item_type_id", payload.get("item_type"))
    item_code_name = _resolve_item_code_name(
        lookup_id=payload.get("item_code_ref_id", payload.get("item_name_ref_id")),
        code=payload.get("item_code"),
        name=payload.get("item_name"),
    )
    item_category = _resolve_category(payload.get("item_category_id", payload.get("item_category", "")))
    if not item_category and item_code_name and getattr(item_code_name, "item_category", None):
        item_category = item_code_name.item_category
    uom = _resolve_uom(payload.get("uom_id", payload.get("uom")))
    item_type = _resolve_item_type(payload.get("item_type_id", payload.get("item_type")))
    length = _to_decimal(payload.get("length"), "0")
    width = _to_decimal(payload.get("width"), "0")
    height = _to_decimal(payload.get("height"), "0")
    recommended_free_stock_qty = _to_decimal(payload.get("recommended_free_stock_qty"), "0")
    warning_alert_qty = _to_decimal(payload.get("warning_alert_qty"), "0")
    physical_qty = _to_decimal(payload.get("physical_qty"), "0")
    ordered_qty = _to_decimal(payload.get("ordered_qty"), "0")
    physical_plus_ordered_qty = physical_qty + ordered_qty
    total_reqd = _to_decimal(payload.get("total_reqd"), "0")
    to_order_qty = total_reqd - physical_plus_ordered_qty
    to_order_qty_including_free_stock = total_reqd + recommended_free_stock_qty - physical_plus_ordered_qty
    procurement_classification = normalize_text(payload.get("procurement_classification", "")).upper()
    business_criticality = normalize_text(payload.get("business_criticality", "")).upper()

    if not item_code_name:
        return JsonResponse({"message": "Valid item code reference is required."}, status=400)
    if not item_category:
        return JsonResponse({"message": "Item category is required."}, status=400)
    if item_code_name.item_category_id and item_code_name.item_category_id != item_category.id:
        return JsonResponse({"message": "Selected item code belongs to a different category."}, status=400)
    if _duplicate_exists(item_code_name, item_category):
        return JsonResponse({"message": "Item already exists in this category."}, status=400)
    if LabFurnitureItem.objects.filter(item_code_ref=item_code_name).exists():
        return JsonResponse({"message": "Item code already exists."}, status=400)
    if raw_uom_value in (None, ""):
        return JsonResponse({"message": "UOM is required."}, status=400)
    if not uom:
        return JsonResponse({"message": "Selected UOM was not found."}, status=400)
    if raw_item_type_value in (None, ""):
        return JsonResponse({"message": "Item Type is required."}, status=400)
    if not item_type:
        return JsonResponse({"message": "Selected Item Type was not found."}, status=400)

    if not procurement_classification and getattr(item_code_name, "procurement_classification", None):
        procurement_classification = item_code_name.procurement_classification
    if not business_criticality and getattr(item_code_name, "business_criticality", None):
        business_criticality = item_code_name.business_criticality

    obj = LabFurnitureItem.objects.create(
        item_code_ref=item_code_name,
        item_name_ref=item_code_name,
        item_category=item_category,
        uom=uom,
        item_type=item_type,
        procurement_classification=procurement_classification,
        business_criticality=business_criticality,
        length=length,
        width=width,
        height=height,
        recommended_free_stock_qty=recommended_free_stock_qty,
        warning_alert_qty=warning_alert_qty,
        to_order_qty=to_order_qty,
        to_order_qty_including_free_stock=to_order_qty_including_free_stock,
        physical_plus_ordered_qty=physical_plus_ordered_qty,
        physical_qty=physical_qty,
        ordered_qty=ordered_qty,
        total_reqd=total_reqd,
        updated_by=request.user,
    )
    if item_code_name.item_category_id != item_category.id:
        item_code_name.item_category = item_category
        item_code_name.save(update_fields=["item_category"])
    return JsonResponse({"success": True, "lab_furniture_item": _serialize(obj)}, status=201)


@require_http_methods(["PATCH", "DELETE"])
@csrf_protect
def lab_furniture_item_detail_api_view(request, pk):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    try:
        obj = LabFurnitureItem.objects.get(pk=pk)
    except LabFurnitureItem.DoesNotExist:
        return JsonResponse({"message": "Record not found."}, status=404)

    if request.method == "DELETE":
        obj.delete()
        return JsonResponse({"success": True, "message": "Deleted."})

    payload = _read_json(request)
    raw_uom_value = payload.get("uom_id", payload.get("uom", getattr(obj, "uom_id", None)))
    raw_item_type_value = payload.get("item_type_id", payload.get("item_type", getattr(obj, "item_type_id", None)))
    item_code_name = _resolve_item_code_name(
        lookup_id=payload.get("item_code_ref_id", payload.get("item_name_ref_id", getattr(obj, "item_code_ref_id", None))),
        code=payload.get("item_code", obj.item_code),
        name=payload.get("item_name", obj.item_name),
    )
    item_category = _resolve_category(
        payload.get("item_category_id", payload.get("item_category", obj.item_category))
    )
    if not item_category and item_code_name and getattr(item_code_name, "item_category", None):
        item_category = item_code_name.item_category
    current_uom_id = getattr(obj, "uom_id", None)
    uom = _resolve_uom(payload.get("uom_id", payload.get("uom", current_uom_id)))
    current_item_type_id = getattr(obj, "item_type_id", None)
    item_type = _resolve_item_type(payload.get("item_type_id", payload.get("item_type", current_item_type_id)))
    length = _to_decimal(payload.get("length", obj.length), "0")
    width = _to_decimal(payload.get("width", obj.width), "0")
    height = _to_decimal(payload.get("height", obj.height), "0")
    recommended_free_stock_qty = _to_decimal(payload.get("recommended_free_stock_qty", obj.recommended_free_stock_qty), "0")
    warning_alert_qty = _to_decimal(payload.get("warning_alert_qty", obj.warning_alert_qty), "0")
    physical_qty = _to_decimal(payload.get("physical_qty", obj.physical_qty), "0")
    ordered_qty = _to_decimal(payload.get("ordered_qty", obj.ordered_qty), "0")
    physical_plus_ordered_qty = physical_qty + ordered_qty
    total_reqd = _to_decimal(payload.get("total_reqd", obj.total_reqd), "0")
    to_order_qty = total_reqd - physical_plus_ordered_qty
    to_order_qty_including_free_stock = total_reqd + recommended_free_stock_qty - physical_plus_ordered_qty

    if not item_code_name:
        return JsonResponse({"message": "Valid item code reference is required."}, status=400)
    if not item_category:
        return JsonResponse({"message": "Item category is required."}, status=400)
    if item_code_name.item_category_id and item_code_name.item_category_id != item_category.id:
        return JsonResponse({"message": "Selected item code belongs to a different category."}, status=400)
    if _duplicate_exists(item_code_name, item_category, exclude_id=obj.pk):
        return JsonResponse({"message": "Item already exists in this category."}, status=400)
    if LabFurnitureItem.objects.filter(item_code_ref=item_code_name).exclude(pk=obj.pk).exists():
        return JsonResponse({"message": "Item code already exists."}, status=400)
    if raw_uom_value in (None, ""):
        return JsonResponse({"message": "UOM is required."}, status=400)
    if not uom:
        return JsonResponse({"message": "Selected UOM was not found."}, status=400)
    if raw_item_type_value in (None, ""):
        return JsonResponse({"message": "Item Type is required."}, status=400)
    if not item_type:
        return JsonResponse({"message": "Selected Item Type was not found."}, status=400)

    obj.item_code_ref = item_code_name
    obj.item_name_ref = item_code_name
    obj.item_category = item_category
    obj.uom = uom
    obj.item_type = item_type
    obj.length = length
    obj.width = width
    obj.height = height
    obj.recommended_free_stock_qty = recommended_free_stock_qty
    obj.warning_alert_qty = warning_alert_qty
    obj.to_order_qty = to_order_qty
    obj.to_order_qty_including_free_stock = to_order_qty_including_free_stock
    obj.physical_plus_ordered_qty = physical_plus_ordered_qty
    obj.physical_qty = physical_qty
    obj.ordered_qty = ordered_qty
    obj.total_reqd = total_reqd
    if "procurement_classification" in payload:
        obj.procurement_classification = normalize_text(payload.get("procurement_classification", "")).upper()
    if "business_criticality" in payload:
        obj.business_criticality = normalize_text(payload.get("business_criticality", "")).upper()
    obj.updated_by = request.user
    obj.save()
    if item_code_name.item_category_id != item_category.id:
        item_code_name.item_category = item_category
        item_code_name.save(update_fields=["item_category"])
    return JsonResponse({"success": True, "lab_furniture_item": _serialize(obj)})

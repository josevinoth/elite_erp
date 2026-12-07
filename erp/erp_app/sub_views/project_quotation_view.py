from decimal import Decimal

from ..project_quotation_items_serializer import ProjectQuotationItemSerializer
from ..project_quotation_summary_serializer import ProjectQuotationSummarySerializer
from ..sub_models.CostType_mod import CostTypeInfo
from ..sub_models.project_costing_items_mod import ProjectCostingItemInfo
from ..sub_models.project_costing_summary_mod import ProjectCostingSummaryInfo
from ..sub_models.project_quotation_items_mod import ProjectQuotationItemInfo
from ..sub_models.project_quotation_summary_mod import ProjectQuotationSummaryInfo


class ProjectQuotationSummaryView:
    def __init__(self, request=None):
        self.request = request

    def get_serializer_context(self):
        return {"request": self.request} if self.request is not None else {}

    def _serialize_cost_types(self):
        return [
            {
                "id": row.pk,
                "name": row.name,
                "description": row.description,
            }
            for row in CostTypeInfo.objects.order_by("name")
        ]

    @staticmethod
    def _item_validation_state(item):
        cost_type_name = str(getattr(getattr(item, "cost_type", None), "name", "") or "").strip().upper()
        item_code = str(getattr(getattr(item, "item_code", None), "item_code", "") or "").strip()

        if cost_type_name != "MATERIAL":
            return {"status": "success", "message": "Quotation item validated successfully."}
        if not getattr(item, "item_code_id", None):
            return {"status": "error", "message": "Invalid item code for quotation item."}

        from ..utils.project_quotation_costs import resolve_lce_cost_for_item

        lce_cost = resolve_lce_cost_for_item(item_code)
        if lce_cost <= Decimal("0"):
            return {
                "status": "warning",
                "message": (
                    f"No LCE found for item code {item_code or 'selected item'}. "
                    "Please link an LCE in Item Master."
                ),
            }
        return {
            "status": "success",
            "message": "",
        }

    def _validation_payload(self, items, default_success_message):
        item_messages = [
            msg for msg in (self._item_validation_state(item) for item in items)
            if msg and msg.get("status") in {"error", "warning"} and msg.get("message")
        ]
        for candidate in item_messages:
            if candidate["status"] == "error":
                return {**candidate, "validation_messages": item_messages}
        for candidate in item_messages:
            if candidate["status"] == "warning":
                return {**candidate, "validation_messages": item_messages}
        return {
            "status": "success",
            "message": default_success_message,
            "validation_messages": item_messages,
        }

    def _serialize_summary(self, summary, items=None):
        summary_items = items
        if summary_items is None:
            summary_items = list(
                ProjectQuotationItemInfo.objects.filter(quotation_number=summary)
                .select_related("quotation_number", "cost_type", "item_category", "item_code__item_type", "room_name")
                .defer("item_type")
                .order_by("id")
            )
        validation = self._validation_payload(summary_items, "Quotation summary validated successfully.")
        updated_by_name = ""
        if getattr(summary, "updated_by", None):
            updated_by_name = getattr(summary.updated_by, "username", str(summary.updated_by))
        elif getattr(summary.project, "updated_by", None):
            updated_by_name = getattr(summary.project.updated_by, "username", str(summary.project.updated_by))
        elif getattr(summary.project, "project_owner", None):
            updated_by_name = getattr(summary.project.project_owner, "username", str(summary.project.project_owner))

        costing = ProjectCostingSummaryInfo.objects.filter(quotation_number=summary).first()
        retrieval_initiated = bool(costing)
        has_no_action_items = False
        if costing:
            has_no_action_items = ProjectCostingItemInfo.objects.filter(
                costing_id=costing,
                retrieval_status__status_name__iexact="No Action",
            ).exists()
        has_newer_completed_revision = ProjectQuotationSummaryInfo.objects.filter(
            project=summary.project,
            status__status_name__iexact=ProjectQuotationSummaryInfo.STATUS_COMPLETED,
            revision_number__gt=summary.revision_number,
        ).exists()

        return {
            **ProjectQuotationSummarySerializer(summary, context=self.get_serializer_context()).data,
            "costing_id": costing.id if costing else None,
            "retrieval_initiated": retrieval_initiated,
            "has_no_action_items": has_no_action_items,
            "has_newer_completed_revision": has_newer_completed_revision,
            "total_quotation_cost": str(summary.total_cost_to_elite or 0),
            "project_code": getattr(summary.project, "project_id", ""),
            "updated_by": updated_by_name or "—",
            "updated_on": summary.updated_at.strftime("%Y-%m-%d %H:%M:%S") if getattr(summary, "updated_at", None) else None,
            "validation_status": validation["status"],
            "validation_message": validation["message"],
        }

    def list_payload(self, project_id=None):
        summaries = ProjectQuotationSummaryInfo.objects.select_related("project").order_by(
            "project__project_id",
            "revision_number",
            "id",
        )
        if project_id not in (None, ""):
            summaries = summaries.filter(project_id=project_id)

        material_cost_type = CostTypeInfo.objects.filter(name__iexact="MATERIAL").first()
        serialized = [self._serialize_summary(summary) for summary in summaries]
        grouped = {}
        for row in serialized:
            key = str(row.get("project_id") or "")
            if key not in grouped:
                grouped[key] = {
                    "project_id": row.get("project_id"),
                    "project_code": row.get("project_code") or row.get("project_id"),
                    "project_name": row.get("project_name") or "",
                    "quotations": [],
                }
            grouped[key]["quotations"].append(row)

        for group in grouped.values():
            group["quotations"].sort(
                key=lambda quotation: (
                    int(quotation.get("revision_number") or 1),
                    int(quotation.get("id") or 0),
                )
            )

        return {
            "quotations": serialized,
            "quotations_by_project": list(grouped.values()),
            "cost_types": self._serialize_cost_types(),
            "material_cost_type_id": material_cost_type.pk if material_cost_type else None,
            "status": "success",
            "message": "Quotation summaries loaded successfully.",
        }

    def _attach_costing_retrieval_fields(self, summary, serialized_items):
        """Attach retrieval status and costing item metadata from the linked ProjectCostingSummaryInfo."""
        costing = ProjectCostingSummaryInfo.objects.filter(quotation_number=summary).first()
        if costing:
            costing_items = list(
                ProjectCostingItemInfo.objects.filter(costing_id=costing)
                .select_related("retrieval_status")
                .order_by("id")
            )
            used_ids = set()
            for q_row in serialized_items:
                matched = None
                for c_row in costing_items:
                    if c_row.id in used_ids:
                        continue
                    if (
                        str(c_row.item_code_id or "") == str(q_row.get("item_code_id") or "")
                        and str(c_row.room_name_id or "") == str(q_row.get("room_name_id") or "")
                    ):
                        matched = c_row
                        break
                if not matched:
                    for c_row in costing_items:
                        if c_row.id in used_ids:
                            continue
                        if str(c_row.item_code_id or "") == str(q_row.get("item_code_id") or ""):
                            matched = c_row
                            break
                if matched:
                    used_ids.add(matched.id)
                    q_row["costing_id"] = costing.id
                    q_row["costing_item_id"] = matched.id
                    q_row["retrieval_status"] = (
                        matched.retrieval_status.status_name if matched.retrieval_status else "No Action"
                    )
                    q_row["rejection_comment"] = matched.rejection_comment or ""
                    q_row["accepted_qty"] = str(matched.accepted_qty or 0)
                else:
                    q_row["costing_id"] = costing.id
                    q_row["costing_item_id"] = None
                    q_row["retrieval_status"] = "No Action"
                    q_row["rejection_comment"] = ""
                    q_row["accepted_qty"] = "0"
        else:
            for q_row in serialized_items:
                q_row["costing_id"] = None
                q_row["costing_item_id"] = None
                q_row["retrieval_status"] = "No Action"
                q_row["rejection_comment"] = ""
                q_row["accepted_qty"] = "0"
        return serialized_items

    def detail_payload(self, summary):
        items = list(
            ProjectQuotationItemInfo.objects.filter(quotation_number=summary)
            .select_related("quotation_number", "cost_type", "item_category", "item_code__item_type", "room_name")
            .defer("item_type")
            .order_by("id")
        )
        serialized_items = self._attach_costing_retrieval_fields(
            summary,
            ProjectQuotationItemSerializer(items, many=True, context=self.get_serializer_context()).data,
        )

        validation = self._validation_payload(items, "Quotation summary validated successfully.")
        return {
            "quotation": self._serialize_summary(summary, items=items),
            "items": serialized_items,
            "bom_hierarchy": ProjectQuotationItemSerializer.build_nested_hierarchy(
                items,
                context=self.get_serializer_context(),
            ),
            "cost_types": self._serialize_cost_types(),
            "status": validation["status"],
            "message": validation["message"],
            "validation_messages": validation["validation_messages"],
        }


class ProjectQuotationItemView:
    def __init__(self, request=None):
        self.request = request

    def get_serializer_context(self):
        return {"request": self.request} if self.request is not None else {}

    def list_payload(self, summary):
        items = list(
            ProjectQuotationItemInfo.objects.filter(quotation_number=summary)
            .select_related("quotation_number", "cost_type", "item_category", "item_code__item_type", "room_name")
            .defer("item_type")
            .order_by("id")
        )
        total_cost = sum((Decimal(str(row.total_cost or 0)) for row in items), Decimal("0"))
        validation = ProjectQuotationSummaryView(request=self.request)._validation_payload(
            items,
            "Quotation items validated successfully.",
        )
        serialized_items = ProjectQuotationSummaryView(request=self.request)._attach_costing_retrieval_fields(
            summary,
            ProjectQuotationItemSerializer(items, many=True, context=self.get_serializer_context()).data,
        )
        return {
            "quotation_number": summary.quotation_number,
            "project_id": summary.project_id,
            "project_name": summary.project_name,
            "total_quotation_cost": str(total_cost),
            "items": serialized_items,
            "bom_hierarchy": ProjectQuotationItemSerializer.build_nested_hierarchy(items, context=self.get_serializer_context()),
            "status": validation["status"],
            "message": validation["message"],
            "validation_messages": validation["validation_messages"],
        }


# Compatibility aliases retained for existing imports.
ProjectQuotationView = ProjectQuotationSummaryView
ProjectQuotationListView = ProjectQuotationSummaryView




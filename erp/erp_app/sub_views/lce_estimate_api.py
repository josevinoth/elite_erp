import json
from datetime import date
from decimal import Decimal, InvalidOperation

from django.core.exceptions import ValidationError
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_GET, require_http_methods, require_POST

from django.db.models import Q

from ..sub_models import (
    CountryCurrency,
    LabFurnitureItem,
    LCEBalanceSettlement,
    LCEChargeTypeOption,
    LCEEstimate,
    LCEEstimateItem,
    StockPurchaseVendorDetail,
)
from ..sub_models.stock_purchase import StockPurchaseItem
from ..utils import normalize_text


EDITABLE_FIELDS = [
    "ex_works_material_cost",
    "packing_charges",
    "documentation",
    "other_charges_1",
    "other_charges_2",
    "other_charges_3",
    "other_charges_4",
    "advance_payment_value",
    "bank_exchange_rate",
    "bank_exchange_rate_balance",
    "bank_muscat_charge_advance_payment",
    "bank_muscat_charge_balance_payment",
    "freight_charge",
    "customs_duty_omr",
    "oman_customs_boe_charge_omr",
    "rop_customs_inspection_charge",
    "unloading_charge_muscat_stores_1",
    "unloading_charge_muscat_stores_2",
    "loading_charge_muscat_stores_delivery",
]

TEXT_FIELDS = [
    "other_charges_1_type",
    "other_charges_2_type",
    "other_charges_3_type",
    "other_charges_4_type",
]


def _link_items_to_estimate(estimate, item_ids):
    """
    Set lce_estimate FK on the given StockPurchaseItem IDs (replacing any
    previous links for this estimate), then compute lce_cost per item.
    Items previously linked to this LCE that are NO longer selected are unlinked.
    """
    lce_total = Decimal(str(estimate.total))
    ex_works_total = Decimal(str(estimate.ex_works_material_cost))
    cost_factor = (lce_total / ex_works_total) if ex_works_total else Decimal("0")

    # Unlink items that were previously linked but are no longer selected.
    StockPurchaseItem.objects.filter(lce_estimate=estimate).exclude(id__in=item_ids).update(
        lce_estimate=None, lce_cost=0
    )

    # Link new items and compute lce_cost.
    items = list(StockPurchaseItem.objects.filter(id__in=item_ids))
    for item in items:
        item.lce_estimate = estimate
        item.lce_cost = item.total_price * cost_factor
    if items:
        StockPurchaseItem.objects.bulk_update(items, ["lce_estimate", "lce_cost"])


def _serialize_purchase_item(item):
    raw_grn = str(item.grn_number or "").strip()
    if raw_grn and not raw_grn.upper().startswith("GRN"):
        raw_grn = f"GRN{item.pk:04d}"
    cat_name = getattr(item.item_category, "name", "") if item.item_category else ""
    code_val = getattr(item.item_code, "item_code", "") if item.item_code else (str(item.item_code or ""))
    sp_num = f"SPV{item.vendor_detail_id:04d}" if item.vendor_detail_id else ""
    vendor_name = ""
    if item.vendor_detail and getattr(item.vendor_detail, "vendor", None):
        vendor_name = getattr(item.vendor_detail.vendor, "name", "") or ""
    elif item.vendor_detail:
        vendor_name = str(item.vendor_detail)
    return {
        "id": item.id,
        "grn_number": raw_grn,
        "purchase_number": sp_num,
        "supplier_name": vendor_name,
        "vendor_name": vendor_name,
        "invoice_number": item.vendor_detail.invoice_number if item.vendor_detail else "",
        "item_category": cat_name,
        "item_name": item.item_name,
        "item_code": code_val,
        "quantity": str(item.quantity),
        "unit_price": str(item.unit_price),
        "total_price": str(item.total_price),
        "lce_cost": str(item.lce_cost),
        "lce_estimate_id": item.lce_estimate_id,
    }


def _sum_item_total_price(item_ids):
    if not item_ids:
        return Decimal("0")
    total = Decimal("0")
    for item in StockPurchaseItem.objects.filter(id__in=item_ids).only("total_price"):
        total += item.total_price
    return total


def _item_lca_unit_cost(item):
    """Return per-unit LCA cost (OMR, 3 decimals) for a StockPurchaseItem linked to LCA."""
    if not getattr(item, "lca_actuals_id", None):
        return Decimal("0.000")
    qty = Decimal(str(item.purchase_qty or item.quantity or 0))
    lca_total = Decimal(str(getattr(item, "lca_cost", 0) or 0))
    if qty > 0 and lca_total > 0:
        return (lca_total / qty).quantize(Decimal("0.001"))
    return Decimal("0.000")


def _calculate_item_purchase_stats(item_master):
    rows = list(
        StockPurchaseItem.objects.filter(
            Q(item_code=item_master) |
            Q(item_code__item_code__iexact=item_master.item_code),
            lca_actuals__isnull=False,
        )
        .select_related("item_category", "vendor_detail", "lca_actuals", "lca_actuals__foreign_currency")
        .order_by("-updated_at", "-id")
    )
    entries = []
    currencies = set()
    for r in rows:
        c = _item_lca_unit_cost(r)
        lca_obj = getattr(r, "lca_actuals", None)
        fc = getattr(lca_obj, "foreign_currency", None) if lca_obj else None
        cur_code = str(getattr(fc, "currency_code", "") or "").strip().upper()
        if cur_code:
            currencies.add(cur_code)
        entries.append({
            "cost": c,
            "lca_id": r.lca_actuals_id,
            "currency_code": cur_code,
        })

    positive_entries = [e for e in entries if e["cost"] > Decimal("0.000")]
    final_entries = positive_entries if positive_entries else entries
    min_entry = min(final_entries, key=lambda e: e["cost"]) if final_entries else None
    max_entry = max(final_entries, key=lambda e: e["cost"]) if final_entries else None

    min_cost = min_entry["cost"] if min_entry else Decimal("0.000")
    max_cost = max_entry["cost"] if max_entry else Decimal("0.000")
    actual_cost = max_cost
    min_lca_id = min_entry["lca_id"] if min_entry and min_cost > Decimal("0.000") else None
    max_lca_id = max_entry["lca_id"] if max_entry and max_cost > Decimal("0.000") else None

    return {
        "id": item_master.id,
        "item_code_id": item_master.id,
        "item_code": item_master.item_code,
        "item_name": item_master.item_name,
        "item_category": getattr(item_master.item_category, "name", "") if item_master.item_category else "",
        "min_cost": str(min_cost),
        "max_cost": str(max_cost),
        "min_lca_actuals_id": min_lca_id,
        "max_lca_actuals_id": max_lca_id,
        "min_lca_code": f"LCA_{min_lca_id:03d}" if min_lca_id else "",
        "max_lca_code": f"LCA_{max_lca_id:03d}" if max_lca_id else "",
        "min_lca_currency": min_entry["currency_code"] if min_entry else "",
        "max_lca_currency": max_entry["currency_code"] if max_entry else "",
        "lca_currencies": sorted(currencies),
        "actual_cost": str(actual_cost),
        "quantity": "1",
        "total_cost": str(actual_cost),
        "purchases_count": len(entries),
    }


def check_lce_item_wip_usage(item_code_input, item_id=None):
    """
    Check if an item's LCE cost is used in any Project Quotation or Project Costing
    whose status is Work In Progress (WIP).
    Returns a list of matching project dictionaries.
    """
    item = None
    if item_id and str(item_id).isdigit():
        item = LabFurnitureItem.objects.filter(pk=int(item_id)).first()
    code_str = str(getattr(item_code_input, "item_code", item_code_input) or "").strip()
    if not item and code_str:
        if code_str.isdigit():
            item = LabFurnitureItem.objects.filter(pk=int(code_str)).first()
        if not item:
            item = LabFurnitureItem.objects.filter(item_code__iexact=code_str).first()

    code_val = item.item_code if item else code_str
    if item:
        item_q = Q(item_code=item) | Q(item_code__item_code__iexact=code_val)
    elif code_val:
        item_q = Q(item_code__item_code__iexact=code_val)
    else:
        return []

    from ..sub_models.project_quotation_items_mod import ProjectQuotationItemInfo
    from ..sub_models.project_costing_items_mod import ProjectCostingItemInfo

    wip_projects = []
    seen = set()

    quotation_items = (
        ProjectQuotationItemInfo.objects.filter(
            item_q,
            quotation_number__status__status_name__iexact="Work In Progress",
        )
        .select_related("quotation_number__project", "quotation_number__status")
        .order_by("quotation_number__project__project_id")
    )
    for qi in quotation_items:
        q_sum = qi.quotation_number
        if not q_sum:
            continue
        proj = q_sum.project
        key = ("quotation", q_sum.quotation_number or q_sum.id)
        if key not in seen:
            seen.add(key)
            wip_projects.append({
                "stage": "Project Quotation",
                "project_code": getattr(proj, "project_id", "") if proj else "",
                "project_name": getattr(proj, "project_name", "") or getattr(q_sum, "project_name", "") or "—",
                "reference": q_sum.quotation_number or f"Q-{q_sum.id}",
                "status": getattr(q_sum.status, "status_name", "Work In Progress"),
            })

    costing_items = (
        ProjectCostingItemInfo.objects.filter(
            item_q,
            costing_id__status__status_name__iexact="Work In Progress",
        )
        .select_related("costing_id__project", "costing_id__status")
        .order_by("costing_id__project__project_id")
    )
    for ci in costing_items:
        c_sum = ci.costing_id
        if not c_sum:
            continue
        proj = c_sum.project
        key = ("costing", c_sum.costing_id or c_sum.id)
        if key not in seen:
            seen.add(key)
            wip_projects.append({
                "stage": "Project Costing",
                "project_code": getattr(proj, "project_id", "") if proj else "",
                "project_name": getattr(proj, "project_name", "") or getattr(c_sum, "project_name", "") or "—",
                "reference": c_sum.costing_id or f"C-{c_sum.id}",
                "status": getattr(c_sum.status, "status_name", "Work In Progress"),
            })

    return wip_projects


def _save_lce_items(estimate, items_payload):
    if items_payload is None:
        return

    # 1. Guard: Check for duplicate items in payload, and ensure no item is linked to another LCE
    seen_item_ids = set()
    validated_items = []
    for row in items_payload:
        if not isinstance(row, dict):
            continue
        item_id = row.get("item_code_id") or row.get("id") or row.get("item_code")
        master_item = None
        if item_id and str(item_id).isdigit():
            master_item = LabFurnitureItem.objects.filter(pk=int(item_id)).first()
        if not master_item and item_id:
            master_item = LabFurnitureItem.objects.filter(item_code__iexact=str(item_id).strip()).first()
        if not master_item:
            continue

        item_code_display = getattr(master_item, "item_code", str(item_id))
        if master_item.pk in seen_item_ids:
            raise ValidationError(f"Duplicate item '{item_code_display}' in items list. Each item code can only be linked once.")
        seen_item_ids.add(master_item.pk)
        validated_items.append((master_item, row))

    # 2. Guard: if this estimate is already saved in the database,
    # prevent removing any item that is used in WIP project quotations or costings.
    if estimate.pk:
        existing_items = list(
            LCEEstimateItem.objects.filter(lce_estimate=estimate).select_related("item_code")
        )
        if existing_items:
            payload_codes = set()
            for r in items_payload:
                if isinstance(r, dict):
                    c = str(r.get("item_code") or "").strip().upper()
                    cid = str(r.get("item_code_id") or "").strip()
                    if c:
                        payload_codes.add(c)
                    if cid:
                        payload_codes.add(cid)
            for ex in existing_items:
                ex_code = ex.item_code.item_code.strip().upper() if ex.item_code else ""
                ex_id = str(ex.item_code_id)
                if ex_code not in payload_codes and ex_id not in payload_codes:
                    wip_projs = check_lce_item_wip_usage(ex.item_code)
                    if wip_projs:
                        proj_list = ", ".join(f"{p['project_code']} ({p['stage']})" for p in wip_projs[:3])
                        raise ValidationError(f"Cannot remove item {ex_code}: LCE cost is used in WIP projects ({proj_list}).")

    LCEEstimateItem.objects.filter(lce_estimate=estimate).delete()
    item_rows = []
    first_item = None
    ex_works = Decimal(str(estimate.ex_works_material_cost or 0))
    total_val = Decimal(str(estimate.total or 0))
    cost_factor = (total_val / ex_works) if ex_works else Decimal("0")

    for master_item, row in validated_items:
        stats = _calculate_item_purchase_stats(master_item)
        auto_min = Decimal(stats["min_cost"])
        auto_max = Decimal(stats["max_cost"])
        min_cost = auto_min if auto_min > Decimal("0") else _to_decimal(row.get("min_cost"), auto_min)
        max_cost = auto_max if auto_max > Decimal("0") else _to_decimal(row.get("max_cost"), auto_max)
        user_actual = row.get("actual_cost")
        actual_cost = _to_decimal(user_actual, max_cost or min_cost)
        if actual_cost == Decimal("0") and (max_cost > Decimal("0") or min_cost > Decimal("0")):
            actual_cost = max_cost or min_cost
        quantity = _to_decimal(row.get("quantity"), Decimal("1"))
        if row.get("quantity") in (None, ""):
            quantity = Decimal("1")
        total_cost = (actual_cost * quantity).quantize(Decimal("0.01"))
        calculated_lce_cost = (actual_cost * cost_factor).quantize(Decimal("0.01")) if cost_factor else Decimal("0.00")
        lce_cost = _to_decimal(row.get("lce_cost"), calculated_lce_cost)
        if lce_cost == Decimal("0") and calculated_lce_cost > Decimal("0"):
            lce_cost = calculated_lce_cost

        raw_vendor_id = row.get("vendor_id")
        vendor_id = int(raw_vendor_id) if str(raw_vendor_id or "").strip().isdigit() else None
        reference_val = normalize_text(row.get("reference", ""))

        item_row = LCEEstimateItem(
            lce_estimate=estimate,
            item_code=master_item,
            vendor_id=vendor_id,
            reference=reference_val,
            item_category=getattr(master_item.item_category, "name", "") if master_item.item_category else "",
            item_name=master_item.item_name,
            min_cost=min_cost,
            max_cost=max_cost,
            min_lca_actuals_id=stats.get("min_lca_actuals_id") if min_cost > Decimal("0") else None,
            max_lca_actuals_id=stats.get("max_lca_actuals_id") if max_cost > Decimal("0") else None,
            actual_cost=actual_cost,
            quantity=quantity,
            total_cost=total_cost,
            lce_cost=lce_cost,
        )
        item_rows.append(item_row)
        if not first_item:
            first_item = item_row

    if item_rows:
        LCEEstimateItem.objects.bulk_create(item_rows)
        estimate.item_code = first_item.item_code
        estimate.item_category = first_item.item_category
        estimate.item_name = first_item.item_name
        estimate.min_cost = first_item.min_cost
        estimate.max_cost = first_item.max_cost
        estimate.actual_cost = first_item.actual_cost
        estimate.quantity = first_item.quantity
        estimate.total_cost = first_item.total_cost
        estimate.lce_cost = first_item.lce_cost
        estimate.save(update_fields=["item_code", "item_category", "item_name", "min_cost", "max_cost", "actual_cost", "quantity", "total_cost", "lce_cost"])
    else:
        estimate.item_code = None
        estimate.item_category = ""
        estimate.item_name = ""
        estimate.min_cost = Decimal("0")
        estimate.max_cost = Decimal("0")
        estimate.actual_cost = Decimal("0")
        estimate.quantity = Decimal("1")
        estimate.total_cost = Decimal("0")
        estimate.lce_cost = Decimal("0")
        estimate.save(update_fields=["item_code", "item_category", "item_name", "min_cost", "max_cost", "actual_cost", "quantity", "total_cost", "lce_cost"])


def _ensure_authenticated(request):
    if not request.user.is_authenticated:
        return JsonResponse({"message": "Authentication required."}, status=401)
    return None


def _read_json(request):
    try:
        return json.loads(request.body.decode("utf-8") or "{}")
    except (TypeError, ValueError):
        return {}


def _to_decimal(value, default=Decimal("0")):
    if value in (None, ""):
        return default
    try:
        return Decimal(str(value).strip())
    except (InvalidOperation, TypeError, ValueError):
        return default


def _to_currency(value):
    if value in (None, ""):
        return None
    try:
        return CountryCurrency.objects.filter(pk=int(value)).first()
    except (TypeError, ValueError):
        return None


def _to_date(value):
    if not value:
        return None
    try:
        return date.fromisoformat(str(value))
    except (TypeError, ValueError):
        return None


def _serialize_currency(obj):
    if not obj:
        return None
    return {
        "id": obj.id,
        "currency_code": obj.currency_code,
        "currency_name": obj.currency_name,
        "country_name": obj.country_name,
        "label": f"{obj.country_name} - {obj.currency_code}",
    }


def _serialize_balance_settlement(obj):
    return {
        "id": obj.id,
        "settlement_date": obj.settlement_date.isoformat() if obj.settlement_date else "",
        "foreign_currency_id": obj.foreign_currency_id,
        "foreign_currency": _serialize_currency(obj.foreign_currency),
        "payment_amount": str(obj.amount),  # changed from 'amount' to 'payment_amount'
        "factor": str(obj.factor),
        "value": str(obj.value),
    }


def _replace_balance_settlements(estimate, settlements_payload):
    if not isinstance(settlements_payload, list):
        return

    settlement_rows = []
    for row in settlements_payload:
        if not isinstance(row, dict):
            continue

        settlement_date = _to_date(row.get("settlement_date"))
        if not settlement_date:
            continue

        # Use payment_amount (EUR) from frontend, not amount or OMR
        amount = _to_decimal(row.get("payment_amount"), Decimal("0"))
        factor = _to_decimal(row.get("factor"), Decimal("0"))
        value = amount * factor
        settlement_rows.append(
            LCEBalanceSettlement(
                lce_estimate=estimate,
                settlement_date=settlement_date,
                foreign_currency=_to_currency(row.get("foreign_currency_id")) or estimate.foreign_currency,
                amount=amount,
                factor=factor,
                value=value,
            )
        )

    LCEBalanceSettlement.objects.filter(lce_estimate=estimate).delete()
    if settlement_rows:
        LCEBalanceSettlement.objects.bulk_create(settlement_rows)


def _calculate_totals(values, is_omr=False):
    if is_omr:
        values["bank_exchange_rate"] = Decimal("1")
        values["bank_exchange_rate_balance"] = Decimal("1")
        values["bank_muscat_charge_advance_payment"] = Decimal("0")
        values["bank_muscat_charge_balance_payment"] = Decimal("0")
        values["customs_duty_omr"] = Decimal("0")
        values["oman_customs_boe_charge_omr"] = Decimal("0")
        values["rop_customs_inspection_charge"] = Decimal("0")
    values["total_supplier_price"] = (
        values["ex_works_material_cost"]
        + values["packing_charges"]
        + values["documentation"]
        + values["other_charges_1"]
        + values["other_charges_2"]
        + values["other_charges_3"]
        + values["other_charges_4"]
    )

    values["advance_payment_value_omr"] = values["advance_payment_value"] * values["bank_exchange_rate"]
    values["balance_payment_value"] = values["total_supplier_price"] - values["advance_payment_value"]
    values["balance_payment_value_omr"] = values["balance_payment_value"] * values.get("bank_exchange_rate_balance", Decimal("0"))
    values["total_supplier_price_omr"] = values["advance_payment_value_omr"] + values["balance_payment_value_omr"]
    values["customs_duty_omr"] = (
        Decimal("0")
        if is_omr
        else (values["total_supplier_price_omr"] + values["freight_charge"]) * Decimal("1.01") * Decimal("0.05")
    )

    values["total"] = (
        values["total_supplier_price_omr"]
        + values["bank_muscat_charge_advance_payment"]
        + values["bank_muscat_charge_balance_payment"]
        + values["freight_charge"]
        + values["customs_duty_omr"]
        + values["oman_customs_boe_charge_omr"]
        + values["rop_customs_inspection_charge"]
        + values["unloading_charge_muscat_stores_1"]
        + values["unloading_charge_muscat_stores_2"]
        + values["loading_charge_muscat_stores_delivery"]
    )
    return values


def _validate_exchange_rates(values, is_omr=False):
    if is_omr:
        return None
    if values.get("advance_payment_value", Decimal("0")) > Decimal("0") and values.get("bank_exchange_rate", Decimal("0")) <= Decimal("0"):
        return "Bank Exchange Rate - Advance Payment is required and must be greater than 0 when Advance Payment Value > 0."
    if values.get("balance_payment_value", Decimal("0")) > Decimal("0") and values.get("bank_exchange_rate_balance", Decimal("0")) <= Decimal("0"):
        return "Bank Exchange Rate - Balance Payment is required and must be greater than 0 when Balance Payment Value > 0."
    return None


def format_lce_number(obj_or_id, created_at=None):
    if obj_or_id is None:
        return ""
    if hasattr(obj_or_id, "pk"):
        lce_id = obj_or_id.pk
        dt = created_at or getattr(obj_or_id, "created_at", None) or getattr(obj_or_id, "updated_at", None)
    else:
        lce_id = obj_or_id
        dt = created_at
    if not lce_id:
        return ""
    from django.utils import timezone
    if dt is not None:
        if timezone.is_aware(dt):
            dt = timezone.localtime(dt)
        date_part = dt.strftime("%y%m%d")
    else:
        date_part = timezone.localdate().strftime("%y%m%d")
    return f"LCE{date_part}_{int(lce_id):02d}"


def _serialize(obj):
    linked_items = list(
        StockPurchaseItem.objects.filter(lce_estimate=obj).select_related(
            "vendor_detail", "item_category", "item_code"
        )
    )
    ex_works_total = Decimal(str(obj.ex_works_material_cost or 0))
    total_value = Decimal(str(obj.total or 0))
    cost_factor = (total_value / ex_works_total) if ex_works_total else Decimal("0")
    settlements = list(obj.balance_settlements.select_related("foreign_currency").all())
    settled_total = sum((Decimal(str(row.value or 0)) for row in settlements), Decimal("0"))
    pending_total = ex_works_total - settled_total
    estimate_items = list(
        obj.items.select_related("item_code", "item_code__item_category", "vendor").all()
    )
    serialized_items = []
    for it in estimate_items:
        serialized_items.append({
            "id": it.id,
            "item_code_id": it.item_code_id,
            "vendor_id": it.vendor_id,
            "vendor_name": it.vendor.name if getattr(it, "vendor", None) else "",
            "reference": getattr(it, "reference", "") or "",
            "item_code": it.item_code.item_code if it.item_code else "",
            "item_name": it.item_name or (it.item_code.item_name if it.item_code else ""),
            "item_category": it.item_category or (getattr(it.item_code.item_category, "name", "") if it.item_code and it.item_code.item_category else ""),
            "min_cost": str(it.min_cost),
            "max_cost": str(it.max_cost),
            "min_lca_actuals_id": it.min_lca_actuals_id,
            "max_lca_actuals_id": it.max_lca_actuals_id,
            "min_lca_code": f"LCA_{it.min_lca_actuals_id:03d}" if it.min_lca_actuals_id else "",
            "max_lca_code": f"LCA_{it.max_lca_actuals_id:03d}" if it.max_lca_actuals_id else "",
            "actual_cost": str(it.actual_cost),
            "quantity": str(it.quantity if it.quantity not in (None, "") else Decimal("1")),
            "total_cost": str(
                it.total_cost
                if it.total_cost not in (None, "") and (it.total_cost > Decimal("0") or it.actual_cost == Decimal("0"))
                else (it.actual_cost * (it.quantity if it.quantity not in (None, "") else Decimal("1"))).quantize(Decimal("0.01"))
            ),
            "lce_cost": str(it.lce_cost or ((it.actual_cost * cost_factor).quantize(Decimal("0.01")) if cost_factor else "0.00")),
        })
    return {
        "id": obj.id,
        "lce_id": format_lce_number(obj),
        "created_at": obj.created_at.isoformat() if obj.created_at else "",
        "items": serialized_items,
        "item_code_id": obj.item_code_id,
        "item_code": obj.item_code.item_code if obj.item_code else "",
        "item_name": obj.item_name or (obj.item_code.item_name if obj.item_code else ""),
        "item_category": obj.item_category or (getattr(obj.item_code.item_category, "name", "") if obj.item_code and obj.item_code.item_category else ""),
        "min_cost": str(obj.min_cost),
        "max_cost": str(obj.max_cost),
        "actual_cost": str(obj.actual_cost),
        "quantity": str(getattr(obj, "quantity", Decimal("1")) or Decimal("1")),
        "total_cost": str(getattr(obj, "total_cost", Decimal("0")) or Decimal("0")),
        "lce_cost": str(obj.lce_cost or ((obj.actual_cost * cost_factor).quantize(Decimal("0.01")) if cost_factor and obj.actual_cost else "0.00")),
        "linked_item_ids": [i.id for i in linked_items],
        "purchase_items": [_serialize_purchase_item(i) for i in linked_items],
        "ex_works_material_cost": str(obj.ex_works_material_cost),
        "packing_charges": str(obj.packing_charges),
        "documentation": str(obj.documentation),
        "other_charges_1": str(obj.other_charges_1),
        "other_charges_1_type": obj.other_charges_1_type,
        "other_charges_2": str(obj.other_charges_2),
        "other_charges_2_type": obj.other_charges_2_type,
        "other_charges_3": str(obj.other_charges_3),
        "other_charges_3_type": obj.other_charges_3_type,
        "other_charges_4": str(obj.other_charges_4),
        "other_charges_4_type": obj.other_charges_4_type,
        "foreign_currency_id": obj.foreign_currency_id,
        "foreign_currency": _serialize_currency(obj.foreign_currency),
        "total_supplier_price": str(obj.total_supplier_price),
        "advance_payment_value": str(obj.advance_payment_value),
        "bank_exchange_rate": str(obj.bank_exchange_rate),
        "advance_payment_value_omr": str(obj.advance_payment_value_omr),
        "balance_payment_value": str(obj.balance_payment_value),
        "bank_exchange_rate_balance": str(getattr(obj, "bank_exchange_rate_balance", 0)),
        "balance_payment_value_omr": str(obj.balance_payment_value_omr),
        "total_supplier_price_omr": str(obj.total_supplier_price_omr),
        "bank_muscat_charge_advance_payment": str(obj.bank_muscat_charge_advance_payment),
        "bank_muscat_charge_balance_payment": str(obj.bank_muscat_charge_balance_payment),
        "freight_charge": str(obj.freight_charge),
        "customs_duty_omr": str(obj.customs_duty_omr),
        "oman_customs_boe_charge_omr": str(obj.oman_customs_boe_charge_omr),
        "rop_customs_inspection_charge": str(obj.rop_customs_inspection_charge),
        "unloading_charge_muscat_stores_1": str(obj.unloading_charge_muscat_stores_1),
        "unloading_charge_muscat_stores_2": str(obj.unloading_charge_muscat_stores_2),
        "loading_charge_muscat_stores_delivery": str(obj.loading_charge_muscat_stores_delivery),
        "total": str(obj.total),
        "cost_factor": str(cost_factor),
        "balance_settlements": [_serialize_balance_settlement(row) for row in settlements],
        "balance_settled_total": str(settled_total),
        "balance_pending": str(pending_total),
        "created_by": obj.created_by,
        "updated_at": obj.updated_at.isoformat() if obj.updated_at else "",
    }


def _clean_user_display(val):
    if not val:
        return ""
    if isinstance(val, dict):
        return val.get("username") or val.get("name") or str(val.get("id") or "")
    val_str = str(val).strip()
    if val_str.startswith("{") and ("'username':" in val_str or '"username":' in val_str):
        import re
        m = re.search(r"['\"]username['\"]\s*:\s*['\"]([^'\"]+)['\"]", val_str)
        if m:
            return m.group(1)
    return val_str


def _serialize_list_row(obj):
    items = list(obj.items.all()) if hasattr(obj, "items") else []
    vendor_names = []
    references = []
    for item in items:
        v_name = (item.vendor.name if getattr(item, "vendor_id", None) and item.vendor else "").strip()
        if v_name and v_name not in vendor_names:
            vendor_names.append(v_name)
        ref = (getattr(item, "reference", "") or "").strip()
        if ref and ref not in references:
            references.append(ref)

    return {
        "id": obj.id,
        "lce_id": format_lce_number(obj),
        "vendor_name": ", ".join(vendor_names) if vendor_names else "-",
        "reference": ", ".join(references) if references else "-",
        "currency_code": obj.foreign_currency.currency_code if obj.foreign_currency_id and obj.foreign_currency else "-",
        "items_count": len(items),
        "total_supplier_price": str(obj.total_supplier_price),
        "total_supplier_price_omr": str(obj.total_supplier_price_omr),
        "total": str(obj.total),
        "updated_by": _clean_user_display(obj.created_by) or obj.created_by or "",
        "updated_at": obj.updated_at.isoformat() if obj.updated_at else "",
        "updated_on": obj.updated_at.strftime("%d-%m-%Y %H:%M") if obj.updated_at else "",
    }


@require_GET
def lce_estimate_meta_api_view(request):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    charge_types = [
        {"id": row.id, "name": row.name}
        for row in LCEChargeTypeOption.objects.order_by("name")
    ]
    currencies = [
        _serialize_currency(row)
        for row in CountryCurrency.objects.filter(is_active=True).order_by("sort_order", "country_name")
    ]
    linked_lce_items = {}
    for item in LCEEstimateItem.objects.select_related("lce_estimate").all():
        if item.item_code_id:
            linked_lce_items[str(item.item_code_id)] = {
                "lce_id": item.lce_estimate_id,
                "lce_title": f"LCE #{item.lce_estimate_id}",
            }

    item_master_options = [
        {
            "id": row.id,
            "item_code": row.item_code,
            "item_name": row.item_name,
            "item_category": row.item_category.name if row.item_category else "",
            "label": f"{row.item_code} - {row.item_name}",
            "linked_lce_id": linked_lce_items.get(str(row.id), {}).get("lce_id"),
        }
        for row in LabFurnitureItem.objects.select_related("item_category").order_by("item_code")
    ]
    stock_purchases = []
    for sp in StockPurchaseVendorDetail.objects.select_related("vendor").prefetch_related("items").order_by("-id"):
        invoice = sp.invoice_number
        sp_num = f"SPV{sp.pk:04d}"
        label = f"{sp_num} | Invoice: {invoice}" if invoice else sp_num
        stock_purchases.append({"id": sp.id, "label": label, "invoice_number": invoice, "purchase_number": sp_num})
    from ..sub_models.vendor import Vendor
    vendors = [
        {"id": v.id, "vendor_name": v.name, "name": v.name}
        for v in Vendor.objects.order_by("name")
    ]
    return JsonResponse({
        "charge_types": charge_types,
        "currencies": currencies,
        "vendors": vendors,
        "item_master_options": item_master_options,
        "linked_lce_items": linked_lce_items,
        "stock_purchases": stock_purchases,
    })


@require_http_methods(["GET", "POST"])
@csrf_protect
def lce_items_api_view(request):
    """
    Accept {item_codes: []} (allow multiple item codes).
    Return item details + min/max cost from StockPurchaseItem.
    """
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    payload = _read_json(request) if request.method == "POST" else {}
    raw_item_codes = payload.get("item_codes")
    if raw_item_codes is None and request.method == "GET":
        raw_code = request.GET.get("item_code")
        raw_item_codes = [raw_code] if raw_code else []
    elif not isinstance(raw_item_codes, list):
        if raw_item_codes is not None:
            raw_item_codes = [raw_item_codes]
        else:
            raw_item_codes = []

    results = []
    seen_ids = set()
    for code_val in raw_item_codes:
        if not code_val:
            continue
        item = None
        if str(code_val).isdigit():
            item = LabFurnitureItem.objects.filter(pk=int(code_val)).first()
        if not item:
            item = LabFurnitureItem.objects.filter(item_code__iexact=str(code_val).strip()).first()
        if not item:
            continue
        if item.id in seen_ids:
            continue
        seen_ids.add(item.id)
        results.append(_calculate_item_purchase_stats(item))

    return JsonResponse({"items": results})


@require_GET
def lce_purchase_history_api_view(request, item_code):
    """
    Return list of historic purchases for given item_code:
    Item Category, Item Name, Item Code, Cost.
    """
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    item = None
    item_str = str(item_code).strip()
    if item_str.isdigit():
        item = LabFurnitureItem.objects.filter(pk=int(item_str)).first()
    if not item:
        item = LabFurnitureItem.objects.filter(item_code__iexact=item_str).first()

    if item:
        query = Q(item_code=item) | Q(item_code__item_code__iexact=item.item_code)
    else:
        query = Q(item_code__item_code__iexact=item_str) | Q(item_name__iexact=item_str)

    rows = (
        StockPurchaseItem.objects.filter(query, lca_actuals__isnull=False)
        .select_related("item_category", "item_code", "vendor_detail__vendor", "lca_actuals")
        .order_by("-updated_at", "-id")
    )

    purchases = []
    for r in rows:
        cat_name = getattr(r.item_category, "name", "") if r.item_category else (getattr(item.item_category, "name", "") if item and item.item_category else "")
        item_name = r.item_name or (item.item_name if item else "")
        code_val = (r.item_code.item_code if r.item_code else "") or (item.item_code if item else item_str)
        supplier_name = ""
        if r.vendor_detail and getattr(r.vendor_detail, "vendor", None):
            supplier_name = getattr(r.vendor_detail.vendor, "name", "") or ""
        elif r.vendor_detail:
            supplier_name = str(r.vendor_detail)

        cost = _item_lca_unit_cost(r)

        sp_num = f"LCA_{r.lca_actuals_id:03d}" if r.lca_actuals_id else (f"SPV{r.vendor_detail_id:04d}" if r.vendor_detail_id else "")
        raw_grn = str(r.grn_number or "").strip()
        if raw_grn and not raw_grn.upper().startswith("GRN"):
            raw_grn = f"GRN{r.pk:04d}"

        purchases.append({
            "item_category": cat_name,
            "item_name": item_name,
            "item_code": code_val,
            "supplier_name": supplier_name,
            "vendor_name": supplier_name,
            "cost": str(cost),
            "purchase_number": sp_num,
            "invoice_number": r.vendor_detail.invoice_number if r.vendor_detail else "",
            "grn_number": raw_grn,
            "quantity": str(r.purchase_qty or r.quantity),
            "consumed_qty": str(r.quantity),
            "unit_price": str(r.unit_price),
            "lce_cost": str(r.lce_cost),
            "date": r.created_at.date().isoformat() if r.created_at else "",
        })

    return JsonResponse({
        "item_code": item.item_code if item else item_str,
        "item_name": item.item_name if item else "",
        "item_category": getattr(item.item_category, "name", "") if item and item.item_category else "",
        "purchases": purchases,
    })


@require_GET
def lce_purchase_items_api_view(request, purchase_id):
    """Return all StockPurchaseItems for a given purchase, with their current LCE linkage."""
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    items = (
        StockPurchaseItem.objects.filter(vendor_detail_id=purchase_id)
        .select_related("vendor_detail", "item_category", "item_code")
        .order_by("id")
    )
    return JsonResponse({"items": [_serialize_purchase_item(i) for i in items]})


@require_POST
@csrf_protect
def create_lce_charge_type_option_api_view(request):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    payload = _read_json(request)
    name = normalize_text(payload.get("name", ""))
    if not name:
        return JsonResponse({"message": "Charge type name is required."}, status=400)
    if LCEChargeTypeOption.objects.filter(name__iexact=name).exists():
        return JsonResponse({"message": "Charge type already exists."}, status=400)

    obj = LCEChargeTypeOption.objects.create(name=name)
    return JsonResponse({"success": True, "charge_type": {"id": obj.id, "name": obj.name}}, status=201)


@require_GET
def list_lce_estimates_api_view(request):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    rows = (
        LCEEstimate.objects.select_related("foreign_currency")
        .prefetch_related("items__vendor")
        .order_by("-updated_at", "-id")
    )
    return JsonResponse({"lce_estimates": [_serialize_list_row(row) for row in rows]})


@require_POST
@csrf_protect
def create_lce_estimate_api_view(request):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    DEFAULT_FIELD_VALUES = {
        "bank_exchange_rate": Decimal("0"),
        "bank_exchange_rate_balance": Decimal("0"),
        "oman_customs_boe_charge_omr": Decimal("15"),
        "rop_customs_inspection_charge": Decimal("20"),
        "unloading_charge_muscat_stores_1": Decimal("20"),
        "unloading_charge_muscat_stores_2": Decimal("20"),
    }
    payload = _read_json(request)
    values = {
        field: _to_decimal(payload.get(field), DEFAULT_FIELD_VALUES.get(field, Decimal("0")))
        for field in EDITABLE_FIELDS
    }
    text_values = {field: normalize_text(payload.get(field, "")) for field in TEXT_FIELDS}
    foreign_currency = _to_currency(payload.get("foreign_currency_id"))

    user_val = payload.get("created_by")
    if isinstance(user_val, dict):
        user_val = user_val.get("username") or request.user.username
    estimate = LCEEstimate(
        created_by=normalize_text(user_val or request.user.username),
        foreign_currency=foreign_currency,
    )
    items_payload = payload.get("items")
    item_ids = [int(i) for i in (payload.get("item_ids") or []) if str(i).isdigit()]
    if items_payload is not None:
        if "ex_works_material_cost" in payload and payload.get("ex_works_material_cost") not in (None, "") and not items_payload:
            values["ex_works_material_cost"] = _to_decimal(payload.get("ex_works_material_cost"))
        elif items_payload:
            values["ex_works_material_cost"] = sum(
                (
                    _to_decimal(r.get("actual_cost"), Decimal("0"))
                    * (_to_decimal(r.get("quantity"), Decimal("1")) if r.get("quantity") not in (None, "") else Decimal("1"))
                    for r in items_payload
                    if isinstance(r, dict)
                ),
                Decimal("0"),
            ).quantize(Decimal("0.01"))
    elif item_ids:
        values["ex_works_material_cost"] = _sum_item_total_price(item_ids)

    target_currency = (
        _to_currency(payload.get("foreign_currency_id"))
        if "foreign_currency_id" in payload
        else foreign_currency
    )
    is_omr = (getattr(target_currency, "currency_code", "") or "").strip().upper() == "OMR"
    values = _calculate_totals(values, is_omr=is_omr)
    rate_err = _validate_exchange_rates(values, is_omr=is_omr)
    if rate_err:
        return JsonResponse({"message": rate_err}, status=400)
    if values["total"] <= Decimal("0") or values.get("total_supplier_price", Decimal("0")) <= Decimal("0"):
        return JsonResponse(
            {"message": "LCE cost cannot be 0. Total LCE (OMR) and Supplier Price must be greater than 0 before saving."},
            status=400,
        )
    if items_payload:
        total_sup = values.get("total_supplier_price") or Decimal("0")
        cost_factor = (values["total"] / total_sup) if total_sup > Decimal("0") else Decimal("0")
        zero_items = [
            str(r.get("item_code") or r.get("item_name") or "Item").strip()
            for r in items_payload
            if isinstance(r, dict) and (_to_decimal(r.get("actual_cost"), Decimal("0")) * cost_factor) <= Decimal("0")
        ]
        if zero_items:
            return JsonResponse(
                {"message": f"LCE cost cannot be 0 for item(s): {', '.join(zero_items[:5])}."},
                status=400,
            )
    for field in EDITABLE_FIELDS:
        setattr(estimate, field, values[field])
    for field in TEXT_FIELDS:
        setattr(estimate, field, text_values[field])
    estimate.total_supplier_price = values["total_supplier_price"]
    estimate.advance_payment_value_omr = values["advance_payment_value_omr"]
    estimate.balance_payment_value = values["balance_payment_value"]
    estimate.balance_payment_value_omr = values["balance_payment_value_omr"]
    estimate.total_supplier_price_omr = values["total_supplier_price_omr"]
    estimate.total = values["total"]
    estimate.save()

    if items_payload is not None:
        try:
            _save_lce_items(estimate, items_payload)
        except ValidationError as exc:
            return JsonResponse({"message": exc.message if hasattr(exc, "message") else str(exc)}, status=400)
    elif item_ids:
        _link_items_to_estimate(estimate, item_ids)
    _replace_balance_settlements(estimate, payload.get("balance_settlements") or [])

    return JsonResponse({"success": True, "lce_estimate": _serialize(estimate)}, status=201)


@require_http_methods(["GET", "PATCH", "DELETE"])
@csrf_protect
def lce_estimate_record_api_view(request, lce_id):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    estimate = LCEEstimate.objects.filter(pk=lce_id).first()
    if not estimate:
        return JsonResponse({"message": "LCE record not found."}, status=404)

    if request.method == "GET":
        return JsonResponse({"lce_estimate": _serialize(estimate)})

    if request.method == "DELETE":
        # Unlink all items before deleting (handled by FK SET_NULL, but clear cost too).
        StockPurchaseItem.objects.filter(lce_estimate=estimate).update(lce_estimate=None, lce_cost=0)
        estimate.delete()
        return JsonResponse({"success": True, "message": "Deleted."})

    payload = _read_json(request)
    values = {field: _to_decimal(payload.get(field, getattr(estimate, field)), Decimal("0")) for field in EDITABLE_FIELDS}
    items_payload = payload.get("items")
    if items_payload is not None:
        if "ex_works_material_cost" in payload and payload.get("ex_works_material_cost") not in (None, "") and not items_payload:
            values["ex_works_material_cost"] = _to_decimal(payload.get("ex_works_material_cost"))
        elif items_payload:
            values["ex_works_material_cost"] = sum(
                (
                    _to_decimal(r.get("actual_cost"), Decimal("0"))
                    * (_to_decimal(r.get("quantity"), Decimal("1")) if r.get("quantity") not in (None, "") else Decimal("1"))
                    for r in items_payload
                    if isinstance(r, dict)
                ),
                Decimal("0"),
            ).quantize(Decimal("0.01"))
    elif "item_ids" in payload:
        item_ids = [int(i) for i in (payload.get("item_ids") or []) if str(i).isdigit()]
        values["ex_works_material_cost"] = _sum_item_total_price(item_ids)
    else:
        item_ids = list(StockPurchaseItem.objects.filter(lce_estimate=estimate).values_list("id", flat=True))
        if item_ids and ("ex_works_material_cost" not in payload or payload.get("ex_works_material_cost") in (None, "")):
            values["ex_works_material_cost"] = _sum_item_total_price(item_ids)

    target_currency = (
        _to_currency(payload.get("foreign_currency_id"))
        if "foreign_currency_id" in payload
        else estimate.foreign_currency
    )
    is_omr = (getattr(target_currency, "currency_code", "") or "").strip().upper() == "OMR"
    values = _calculate_totals(values, is_omr=is_omr)
    rate_err = _validate_exchange_rates(values, is_omr=is_omr)
    if rate_err:
        return JsonResponse({"message": rate_err}, status=400)
    if values["total"] <= Decimal("0") or values.get("total_supplier_price", Decimal("0")) <= Decimal("0"):
        return JsonResponse(
            {"message": "LCE cost cannot be 0. Total LCE (OMR) and Supplier Price must be greater than 0 before saving."},
            status=400,
        )
    if items_payload:
        total_sup = values.get("total_supplier_price") or Decimal("0")
        cost_factor = (values["total"] / total_sup) if total_sup > Decimal("0") else Decimal("0")
        zero_items = [
            str(r.get("item_code") or r.get("item_name") or "Item").strip()
            for r in items_payload
            if isinstance(r, dict) and (_to_decimal(r.get("actual_cost"), Decimal("0")) * cost_factor) <= Decimal("0")
        ]
        if zero_items:
            return JsonResponse(
                {"message": f"LCE cost cannot be 0 for item(s): {', '.join(zero_items[:5])}."},
                status=400,
            )
    text_values = {field: normalize_text(payload.get(field, getattr(estimate, field, ""))) for field in TEXT_FIELDS}
    if "foreign_currency_id" in payload:
        estimate.foreign_currency = _to_currency(payload.get("foreign_currency_id"))

    for field in EDITABLE_FIELDS:
        setattr(estimate, field, values[field])
    for field in TEXT_FIELDS:
        setattr(estimate, field, text_values[field])
    estimate.total_supplier_price = values["total_supplier_price"]
    estimate.advance_payment_value_omr = values["advance_payment_value_omr"]
    estimate.balance_payment_value = values["balance_payment_value"]
    estimate.balance_payment_value_omr = values["balance_payment_value_omr"]
    estimate.total_supplier_price_omr = values["total_supplier_price_omr"]
    estimate.total = values["total"]
    user_val = payload.get("created_by")
    if isinstance(user_val, dict):
        user_val = user_val.get("username") or estimate.created_by or request.user.username
    estimate.created_by = normalize_text(user_val or estimate.created_by or request.user.username)
    estimate.save()

    if items_payload is not None:
        try:
            _save_lce_items(estimate, items_payload)
        except ValidationError as exc:
            return JsonResponse({"message": exc.message if hasattr(exc, "message") else str(exc)}, status=400)
    elif "item_ids" in payload:
        item_ids = [int(i) for i in (payload.get("item_ids") or []) if str(i).isdigit()]
        _link_items_to_estimate(estimate, item_ids)
    if "balance_settlements" in payload:
        _replace_balance_settlements(estimate, payload.get("balance_settlements") or [])

    if payload.get("apply_downstream_updates"):
        from ..sub_models.project_costing_items_mod import ProjectCostingItemInfo
        from ..sub_models.project_quotation_items_mod import ProjectQuotationItemInfo

        for est_item in LCEEstimateItem.objects.filter(lce_estimate=estimate).select_related("item_code"):
            master = est_item.item_code
            if not master:
                continue
            new_lce_cost = Decimal(str(est_item.lce_cost or 0)).quantize(Decimal("0.01"))
            cur_master = getattr(master, "active_lce_cost", None)
            should_update_master = (
                new_lce_cost > Decimal("0")
                and (
                    cur_master is None
                    or Decimal(str(cur_master)) < new_lce_cost
                    or master.selected_lce_estimate_id == estimate.pk
                )
            )
            if should_update_master:
                master.active_lce_cost = new_lce_cost
                master.selected_lce_estimate_id = estimate.pk
                master.save(update_fields=["active_lce_cost", "selected_lce_estimate_id"])

                item_q = Q(item_code=master) | Q(item_code__item_code__iexact=master.item_code)
                for qi in ProjectQuotationItemInfo.objects.filter(
                    item_q,
                    quotation_number__status__status_name__iexact="Work In Progress",
                ):
                    qi.cost_per_qty = new_lce_cost
                    qi.save()
                for ci in ProjectCostingItemInfo.objects.filter(
                    item_q,
                    costing_id__status__status_name__iexact="Work In Progress",
                ):
                    ci.cost_per_qty = new_lce_cost
                    ci.save()

    return JsonResponse({"success": True, "lce_estimate": _serialize(estimate)})


@require_POST
@csrf_protect
def check_lce_downstream_api_view(request, lce_id):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    estimate = LCEEstimate.objects.filter(pk=lce_id).first()
    if not estimate:
        return JsonResponse({"message": "LCE record not found."}, status=404)

    payload = _read_json(request)
    items_payload = payload.get("items") or []
    values = {field: _to_decimal(payload.get(field, getattr(estimate, field)), Decimal("0")) for field in EDITABLE_FIELDS}
    if items_payload:
        values["ex_works_material_cost"] = sum(
            (
                _to_decimal(r.get("actual_cost"), Decimal("0"))
                * (_to_decimal(r.get("quantity"), Decimal("1")) if r.get("quantity") not in (None, "") else Decimal("1"))
                for r in items_payload
                if isinstance(r, dict)
            ),
            Decimal("0"),
        )
    target_currency = (
        _to_currency(payload.get("foreign_currency_id"))
        if "foreign_currency_id" in payload
        else estimate.foreign_currency
    )
    is_omr = (getattr(target_currency, "currency_code", "") or "").strip().upper() == "OMR"
    values = _calculate_totals(values, is_omr=is_omr)
    total_sup = values.get("total_supplier_price") or Decimal("0")
    cost_factor = (values["total"] / total_sup) if total_sup > Decimal("0") else Decimal("0")

    impacts = []
    for row in items_payload:
        if not isinstance(row, dict):
            continue
        master = None
        raw_id = row.get("item_code_id") or row.get("id")
        if str(raw_id or "").isdigit():
            master = LabFurnitureItem.objects.filter(pk=int(raw_id)).first()
        if not master and row.get("item_code"):
            master = LabFurnitureItem.objects.filter(item_code__iexact=str(row.get("item_code")).strip()).first()
        if not master:
            continue

        actual_cost = _to_decimal(row.get("actual_cost"), Decimal("0"))
        new_lce_cost = (actual_cost * cost_factor).quantize(Decimal("0.01")) if cost_factor else Decimal("0.00")
        cur_master = getattr(master, "active_lce_cost", None)
        cur_master_dec = Decimal(str(cur_master)).quantize(Decimal("0.01")) if cur_master is not None else Decimal("0.00")

        will_update_master = (
            new_lce_cost > Decimal("0")
            and (
                cur_master is None
                or cur_master_dec < new_lce_cost
                or (master.selected_lce_estimate_id == estimate.pk and cur_master_dec != new_lce_cost)
            )
        )
        if will_update_master:
            wip_projects = check_lce_item_wip_usage(master)
            impacts.append({
                "item_code": master.item_code,
                "item_name": master.item_name,
                "old_master_lce_cost": str(cur_master_dec),
                "new_lce_cost": str(new_lce_cost),
                "wip_projects": wip_projects,
            })

    return JsonResponse({
        "has_downstream_impact": len(impacts) > 0,
        "lce_updates": impacts,
    })


@require_GET
def check_lce_item_usage_api_view(request):
    """
    Check if an item's LCE cost is used in any Project Quotation or Project Costing
    whose status is Work In Progress (WIP).
    GET /api/lce/check-item-usage/?item_code=...&item_id=...
    """
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    item_code = request.GET.get("item_code", "").strip()
    item_id = request.GET.get("item_id", "").strip()
    wip_projects = check_lce_item_wip_usage(item_code, item_id)

    return JsonResponse({
        "status": "success",
        "can_delete": len(wip_projects) == 0,
        "item_code": item_code,
        "wip_projects": wip_projects,
    })


@require_http_methods(["POST", "DELETE"])
@csrf_protect
def delete_lce_item_api_view(request):
    """
    Delete an item from an LCE estimate.
    Disallows deletion if the item's LCE cost is used in any WIP project quotation or costing.
    POST /api/lce/delete-item/
    Payload: { "lce_id": 15, "item_code": "12052", "item_code_id": "..." }
    """
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    payload = _read_json(request)
    item_code = str(payload.get("item_code") or request.GET.get("item_code") or "").strip()
    item_id = str(payload.get("item_code_id") or payload.get("item_id") or request.GET.get("item_id") or "").strip()
    lce_id = payload.get("lce_id") or request.GET.get("lce_id")

    wip_projects = check_lce_item_wip_usage(item_code, item_id)
    if wip_projects:
        return JsonResponse({
            "status": "error",
            "can_delete": False,
            "message": f"Cannot delete item {item_code}: this LCE cost is used in active WIP project(s).",
            "wip_projects": wip_projects,
        }, status=400)

    if lce_id and str(lce_id).isdigit():
        estimate = LCEEstimate.objects.filter(pk=int(lce_id)).first()
        if estimate:
            item = None
            if item_id and item_id.isdigit():
                item = LabFurnitureItem.objects.filter(pk=int(item_id)).first()
            if not item and item_code:
                item = LabFurnitureItem.objects.filter(item_code__iexact=item_code).first()
            if item:
                LCEEstimateItem.objects.filter(lce_estimate=estimate, item_code=item).delete()
            elif item_code:
                LCEEstimateItem.objects.filter(
                    lce_estimate=estimate,
                    item_code__item_code__iexact=item_code,
                ).delete()

    return JsonResponse({
        "status": "success",
        "can_delete": True,
        "message": f"Item {item_code} deleted from LCE successfully.",
    })

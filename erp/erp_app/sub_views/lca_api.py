import json
from datetime import date
from decimal import Decimal, InvalidOperation

from django.db import transaction
from django.db.models import Q
from django.http import JsonResponse
from django.views.decorators.csrf import csrf_protect
from django.views.decorators.http import require_GET, require_http_methods, require_POST
from rest_framework import serializers

from ..sub_models import (
    CountryCurrency,
    LandingCostActuals,
    LCABalanceSettlement,
    LCAChargeTypeOption,
    StockPurchaseVendorDetail,
)
from ..sub_models.stock_purchase import StockPurchaseItem
from ..utils import normalize_text


class LCAAddSerializer(serializers.ModelSerializer):
    class Meta:
        model = LandingCostActuals
        fields = "__all__"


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


def _link_items_to_actuals(actuals, item_ids):
    """
    Set lca_actuals FK on the given StockPurchaseItem IDs (replacing any
    previous links for this LCA), then compute lca_cost per item.
    Items previously linked to this LCA that are NO longer selected are unlinked.
    """
    lca_total = Decimal(str(actuals.total))
    ex_works_total = Decimal(str(actuals.ex_works_material_cost))
    cost_factor = (lca_total / ex_works_total) if ex_works_total else Decimal("0")

    # Unlink items that were previously linked but are no longer selected.
    StockPurchaseItem.objects.filter(lca_actuals=actuals).exclude(id__in=item_ids).update(
        lca_actuals=None, lca_cost=0
    )

    # Link new items and compute lca_cost.
    items = list(StockPurchaseItem.objects.filter(id__in=item_ids))
    for item in items:
        item.lca_actuals = actuals
        item.lca_cost = item.total_price * cost_factor
    if items:
        StockPurchaseItem.objects.bulk_update(items, ["lca_actuals", "lca_cost"])


def _serialize_purchase_item(item):
    raw_grn = str(item.grn_number or "").strip()
    if raw_grn and not raw_grn.upper().startswith("GRN"):
        raw_grn = f"GRN{item.pk:04d}"
    cat_name = getattr(item.item_category, "name", "") if item.item_category else ""
    code_val = getattr(item.item_code, "item_code", "") if item.item_code else (str(item.item_code or ""))
    sp_num = f"SPV{item.vendor_detail_id:04d}" if item.vendor_detail_id else ""
    p_date = ""
    if item.vendor_detail:
        if getattr(item.vendor_detail, "invoice_date", None):
            p_date = str(item.vendor_detail.invoice_date)
        elif getattr(item.vendor_detail, "created_at", None):
            p_date = item.vendor_detail.created_at.strftime("%d-%m-%Y")

    qty = Decimal(str(item.purchase_qty if getattr(item, "purchase_qty", None) not in (None, "", 0, Decimal("0")) else (item.quantity or 0)))
    unit_price = Decimal(str(item.unit_price or 0))
    tax_val = Decimal(str(getattr(item, "tax", 0) or 0))
    total_price = Decimal(str(item.total_price or 0))

    total_after_tax = getattr(item, "total_after_tax", None)
    if total_after_tax is None or Decimal(str(total_after_tax or 0)) == 0:
        total_after_tax = total_price + (total_price * (tax_val / Decimal("100")))
    else:
        total_after_tax = Decimal(str(total_after_tax))

    price_after_tax_per_unit = (total_after_tax / qty) if qty > 0 else (unit_price * (Decimal("1") + tax_val / Decimal("100")))

    return {
        "id": item.id,
        "grn_number": raw_grn,
        "purchase_number": sp_num,
        "purchase_date": p_date,
        "invoice_number": item.vendor_detail.invoice_number if item.vendor_detail else "",
        "item_category": cat_name,
        "item_name": item.item_name,
        "item_code": code_val,
        "quantity": str(item.quantity),
        "purchase_qty": str(item.purchase_qty if getattr(item, "purchase_qty", None) not in (None, "") else item.quantity),
        "unit_price": str(item.unit_price),
        "total_price": str(item.total_price),
        "tax": str(tax_val),
        "total_after_tax": f"{round(total_after_tax, 3):.3f}",
        "price_after_tax_per_unit": f"{round(price_after_tax_per_unit, 3):.3f}",
        "lca_cost": f"{Decimal(str(getattr(item, 'lca_cost', 0) or 0)):.3f}",
        "lca_actuals_id": getattr(item, "lca_actuals_id", None),
    }


def _sum_item_total_price(item_ids):
    if not item_ids:
        return Decimal("0")
    total = Decimal("0")
    for item in StockPurchaseItem.objects.filter(id__in=item_ids).only("total_price"):
        total += item.total_price
    return total


def _ensure_authenticated(request):
    if not request.user.is_authenticated:
        return JsonResponse({"message": "Authentication required."}, status=401)
    return None


def _ensure_lca_access(request):
    not_auth = _ensure_authenticated(request)
    if not_auth:
        return not_auth
    user = request.user
    role_name = (getattr(getattr(user, "role", None), "role_name", "") or "").strip().lower()
    email = (getattr(user, "email", "") or "").strip().lower()
    if bool(getattr(user, "is_superuser", False)) or role_name == "super admin" or email == "accounts@elitelabfurniture.com":
        return None
    return JsonResponse({"message": "Only Super Admins or accounts@elitelabfurniture.com can access LCA."}, status=403)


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
        "payment_amount": str(obj.amount),
        "factor": str(obj.factor),
        "value": str(obj.value),
    }


def _replace_balance_settlements(actuals, settlements_payload):
    if not isinstance(settlements_payload, list):
        return

    settlement_rows = []
    for row in settlements_payload:
        if not isinstance(row, dict):
            continue

        settlement_date = _to_date(row.get("settlement_date"))
        if not settlement_date:
            continue

        amount = _to_decimal(row.get("payment_amount"), Decimal("0"))
        factor = _to_decimal(row.get("factor"), Decimal("0"))
        value = amount * factor
        settlement_rows.append(
            LCABalanceSettlement(
                lca_actuals=actuals,
                settlement_date=settlement_date,
                foreign_currency=_to_currency(row.get("foreign_currency_id")) or actuals.foreign_currency,
                amount=amount,
                factor=factor,
                value=value,
            )
        )

    LCABalanceSettlement.objects.filter(lca_actuals=actuals).delete()
    if settlement_rows:
        LCABalanceSettlement.objects.bulk_create(settlement_rows)


DEFAULT_FIELD_VALUES = {
    "bank_exchange_rate": Decimal("0"),
    "bank_exchange_rate_balance": Decimal("0"),
    "oman_customs_boe_charge_omr": Decimal("15"),
    "rop_customs_inspection_charge": Decimal("20"),
    "unloading_charge_muscat_stores_1": Decimal("20"),
    "unloading_charge_muscat_stores_2": Decimal("20"),
}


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


def _serialize(obj):
    linked_items = list(
        StockPurchaseItem.objects.filter(lca_actuals=obj).select_related(
            "vendor_detail", "vendor_detail__vendor", "item_category", "item_code"
        )
    )
    vd = getattr(obj, "vendor_detail", None)
    if not vd and linked_items:
        vd = linked_items[0].vendor_detail
    ex_works_total = Decimal(str(obj.ex_works_material_cost or 0))
    total_value = Decimal(str(obj.total or 0))
    cost_factor = (total_value / ex_works_total) if ex_works_total else Decimal("0")
    settlements = list(obj.balance_settlements.select_related("foreign_currency").all())
    settled_total = sum((Decimal(str(row.value or 0)) for row in settlements), Decimal("0"))
    pending_total = ex_works_total - settled_total
    return {
        "id": obj.id,
        "lca_id": f"LCA_{obj.id:03d}",
        "vendor_detail_id": vd.id if vd else None,
        "purchase_number": f"SPV{vd.id:04d}" if vd else "",
        "vendor_id": vd.vendor_id if vd else None,
        "vendor_name": vd.vendor.vendor_name if (vd and vd.vendor) else "",
        "invoice_number": vd.invoice_number if vd else "",
        "invoice_date": vd.invoice_date.isoformat() if (vd and vd.invoice_date) else "",
        "purchase_order_id": vd.purchase_order_id if vd else None,
        "status_id": vd.status_id if vd else None,
        "notes": vd.notes if vd else "",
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
    linked_items = list(obj.linked_items.all())
    vd = getattr(obj, "vendor_detail", None)
    if not vd and linked_items:
        vd = linked_items[0].vendor_detail
    fc = getattr(obj, "foreign_currency", None)
    currency_code = str(getattr(fc, "currency_code", "") or "").strip().upper() if fc else ""
    return {
        "id": obj.id,
        "lca_id": f"LCA_{obj.id:03d}",
        "vendor_detail_id": vd.id if vd else None,
        "purchase_number": f"SPV{vd.id:04d}" if vd else "",
        "vendor_name": vd.vendor.vendor_name if (vd and vd.vendor) else "",
        "invoice_number": vd.invoice_number if vd else "",
        "items_count": len(linked_items),
        "currency_code": currency_code,
        "total_supplier_price": str(obj.total_supplier_price),
        "total_supplier_price_omr": str(obj.total_supplier_price_omr),
        "total": str(obj.total),
        "updated_by": _clean_user_display(obj.created_by),
        "updated_at": obj.updated_at.isoformat() if obj.updated_at else "",
        "updated_on": obj.updated_at.strftime("%d-%m-%Y %H:%M") if obj.updated_at else "",
    }


@require_GET
def lca_actuals_meta_api_view(request):
    not_allowed = _ensure_authenticated(request)
    if not_allowed:
        return not_allowed

    charge_types = [
        {"id": row.id, "name": row.name}
        for row in LCAChargeTypeOption.objects.order_by("name")
    ]
    currencies = [
        _serialize_currency(row)
        for row in CountryCurrency.objects.filter(is_active=True).order_by("sort_order", "country_name")
    ]
    lca_id = str(request.GET.get("lca_id") or "").strip()
    stock_purchases = []
    for sp in StockPurchaseVendorDetail.objects.select_related("vendor").prefetch_related("items").order_by("-id"):
        sp_items = list(sp.items.all())
        if not sp_items:
            continue
        is_linked_to_other_lca = any(
            getattr(it, "lca_actuals_id", None) is not None
            and (not lca_id or str(it.lca_actuals_id) != lca_id)
            for it in sp_items
        )
        if is_linked_to_other_lca:
            continue
        invoice = sp.invoice_number
        sp_num = f"SPV{sp.pk:04d}"
        vendor_name = sp.vendor.vendor_name if getattr(sp, "vendor", None) else ""
        label = f"{sp_num} | Invoice: {invoice}" if invoice else sp_num
        if vendor_name:
            label = f"{label} | {vendor_name}"
        stock_purchases.append({
            "id": sp.id,
            "label": label,
            "invoice_number": invoice,
            "purchase_number": sp_num,
            "vendor_name": vendor_name,
        })
    return JsonResponse({"charge_types": charge_types, "currencies": currencies, "stock_purchases": stock_purchases})


@require_GET
def lca_purchase_items_api_view(request, purchase_id):
    """Return all StockPurchaseItems for a given purchase, with their current LCA linkage."""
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
def create_lca_charge_type_option_api_view(request):
    not_allowed = _ensure_lca_access(request)
    if not_allowed:
        return not_allowed

    payload = _read_json(request)
    name = normalize_text(payload.get("name", ""))
    if not name:
        return JsonResponse({"message": "Charge type name is required."}, status=400)
    if LCAChargeTypeOption.objects.filter(name__iexact=name).exists():
        return JsonResponse({"message": "Charge type already exists."}, status=400)

    obj = LCAChargeTypeOption.objects.create(name=name)
    return JsonResponse({"success": True, "charge_type": {"id": obj.id, "name": obj.name}}, status=201)


@require_GET
def list_lca_actuals_api_view(request):
    not_allowed = _ensure_lca_access(request)
    if not_allowed:
        return not_allowed

    rows = (
        LandingCostActuals.objects.select_related("vendor_detail", "vendor_detail__vendor")
        .prefetch_related("linked_items__vendor_detail__vendor")
        .order_by("-updated_at", "-id")
    )
    return JsonResponse({"lca_actuals": [_serialize_list_row(row) for row in rows]})


def _simulated_stats_for_master(item_master, simulated_by_sp_id):
    from .lce_estimate_api import _item_lca_unit_cost

    rows = list(
        StockPurchaseItem.objects.filter(
            Q(item_code=item_master) | Q(item_code__item_code__iexact=item_master.item_code)
        ).select_related("lca_actuals")
    )
    entries = []
    seen_ids = set()
    for r in rows:
        seen_ids.add(r.id)
        if r.id in simulated_by_sp_id:
            sim = simulated_by_sp_id[r.id]
            entries.append({"cost": sim["cost"], "lca_id": sim["lca_id"]})
        elif getattr(r, "lca_actuals_id", None):
            entries.append({"cost": _item_lca_unit_cost(r), "lca_id": r.lca_actuals_id})
    for sp_id, sim in simulated_by_sp_id.items():
        if sp_id not in seen_ids and sim.get("item_master_id") == item_master.id:
            entries.append({"cost": sim["cost"], "lca_id": sim["lca_id"]})

    positive = [e for e in entries if e["cost"] > Decimal("0.000")]
    final_entries = positive if positive else entries
    if not final_entries:
        return {
            "min_cost": Decimal("0.00"),
            "max_cost": Decimal("0.00"),
            "min_lca_id": None,
            "max_lca_id": None,
        }
    min_e = min(final_entries, key=lambda e: e["cost"])
    max_e = max(final_entries, key=lambda e: e["cost"])
    return {
        "min_cost": min_e["cost"].quantize(Decimal("0.01")),
        "max_cost": max_e["cost"].quantize(Decimal("0.01")),
        "min_lca_id": min_e["lca_id"],
        "max_lca_id": max_e["lca_id"],
    }


def _compute_lca_downstream_impact(item_ids, cost_factor, current_lca_id=None):
    from ..sub_models import LCEEstimateItem
    from .lce_estimate_api import check_lce_item_wip_usage, format_lce_number

    sp_items = list(
        StockPurchaseItem.objects.filter(id__in=item_ids).select_related("item_code")
    )
    simulated_by_sp_id = {}
    masters_by_id = {}
    unit_cost_by_master_id = {}
    for sp in sp_items:
        master = getattr(sp, "item_code", None)
        if not master:
            continue
        masters_by_id[master.id] = master
        qty = Decimal(str(sp.purchase_qty or sp.quantity or 0))
        lca_total = Decimal(str(sp.total_price or 0)) * cost_factor
        unit_cost = (lca_total / qty).quantize(Decimal("0.001")) if qty > 0 else Decimal("0.000")
        if unit_cost > unit_cost_by_master_id.get(master.id, Decimal("0.000")):
            unit_cost_by_master_id[master.id] = unit_cost
        simulated_by_sp_id[sp.id] = {
            "cost": unit_cost,
            "lca_id": current_lca_id,
            "item_master_id": master.id,
        }

    lce_updates = []
    has_blocking_or_cost_impact = False
    for master_id, master in masters_by_id.items():
        stats = _simulated_stats_for_master(master, simulated_by_sp_id)
        min_cost = stats["min_cost"]
        max_cost = stats["max_cost"]
        if max_cost <= Decimal("0.00"):
            continue

        lce_items = list(
            LCEEstimateItem.objects.filter(item_code=master).select_related("lce_estimate")
        )
        if not lce_items:
            continue

        wip_projects = check_lce_item_wip_usage(master)
        current_master_lce = getattr(master, "active_lce_cost", None)
        current_master_lce_dec = (
            Decimal(str(current_master_lce)).quantize(Decimal("0.01"))
            if current_master_lce is not None
            else Decimal("0.00")
        )
        new_lca_unit_cost = unit_cost_by_master_id.get(master_id, Decimal("0.000"))
        new_lca_unit_cost_2 = new_lca_unit_cost.quantize(Decimal("0.01"))
        existing_max_lce_cost = max(
            [Decimal(str(li.lce_cost or 0)).quantize(Decimal("0.01")) for li in lce_items]
            + [current_master_lce_dec]
        )
        unit_lca_exceeds_max_lce = (
            existing_max_lce_cost > Decimal("0.00") and new_lca_unit_cost > existing_max_lce_cost
        )

        for lce_item in lce_items:
            old_actual = Decimal(str(lce_item.actual_cost or 0)).quantize(Decimal("0.01"))
            old_lce = Decimal(str(lce_item.lce_cost or 0)).quantize(Decimal("0.01"))
            est = lce_item.lce_estimate
            est_ex = Decimal(str(getattr(est, "ex_works_material_cost", 0) or 0))
            est_tot = Decimal(str(getattr(est, "total", 0) or 0))
            est_cf = (est_tot / est_ex) if est_ex > Decimal("0") else Decimal("1")

            actual_will_increase = old_actual < max_cost
            new_actual = max_cost if actual_will_increase else old_actual
            recalc_lce = (new_actual * est_cf).quantize(Decimal("0.01")) if actual_will_increase else old_lce
            new_lce = max(recalc_lce, new_lca_unit_cost_2) if unit_lca_exceeds_max_lce else recalc_lce
            lce_will_increase = old_lce < new_lce
            will_update_master = (
                (current_master_lce is None or current_master_lce_dec < new_lce)
                and new_lce > Decimal("0.00")
            )

            if unit_lca_exceeds_max_lce or actual_will_increase or lce_will_increase or will_update_master:
                has_blocking_or_cost_impact = True
                lce_updates.append({
                    "item_code": master.item_code,
                    "item_name": master.item_name,
                    "lce_id": lce_item.lce_estimate_id,
                    "lce_code": format_lce_number(lce_item.lce_estimate) if lce_item.lce_estimate_id else "",
                    "unit_lca_cost_omr": str(new_lca_unit_cost),
                    "existing_max_lce_cost": str(existing_max_lce_cost),
                    "lca_exceeds_lce": unit_lca_exceeds_max_lce,
                    "old_min_cost": str(lce_item.min_cost),
                    "new_min_cost": str(min_cost),
                    "old_max_cost": str(lce_item.max_cost),
                    "new_max_cost": str(max_cost),
                    "old_actual_cost": str(old_actual),
                    "new_actual_cost": str(new_actual),
                    "old_lce_cost": str(old_lce),
                    "new_lce_cost": str(new_lce),
                    "current_master_lce_cost": str(current_master_lce_dec),
                    "will_update_master": will_update_master,
                    "wip_projects": wip_projects,
                })

    return {
        "has_downstream_impact": has_blocking_or_cost_impact,
        "lce_updates": lce_updates,
    }


def _apply_lca_downstream_updates(actuals, item_ids, apply_cost_updates=True):
    from ..sub_models import LCEEstimate, LCEEstimateItem, ProjectCostingItemInfo
    from ..sub_models.project_quotation_items_mod import ProjectQuotationItemInfo
    from .lce_estimate_api import _calculate_item_purchase_stats, check_lce_item_wip_usage, format_lce_number
    from .stock_purchase_api import _recalculate_lce_estimate_from_items

    sp_items = list(
        StockPurchaseItem.objects.filter(id__in=item_ids).select_related("item_code")
    )
    seen_master_ids = set()
    applied_updates = []

    for sp in sp_items:
        master = getattr(sp, "item_code", None)
        if not master or master.pk in seen_master_ids:
            continue
        seen_master_ids.add(master.pk)

        stats = _calculate_item_purchase_stats(master)
        min_cost = Decimal(stats["min_cost"]).quantize(Decimal("0.01"))
        max_cost = Decimal(stats["max_cost"]).quantize(Decimal("0.01"))
        min_lca_id = stats.get("min_lca_actuals_id")
        max_lca_id = stats.get("max_lca_actuals_id")

        lce_items = list(
            LCEEstimateItem.objects.filter(item_code=master).select_related("lce_estimate")
        )
        if not lce_items:
            continue

        sp_qty = Decimal(str(sp.purchase_qty or sp.quantity or 0))
        sp_unit_lca_omr = (
            (Decimal(str(sp.lca_cost or 0)) / sp_qty).quantize(Decimal("0.01"))
            if sp_qty > Decimal("0")
            else Decimal("0.00")
        )

        wip_projects = check_lce_item_wip_usage(master)
        for lce_item in lce_items:
            old_actual = Decimal(str(lce_item.actual_cost or 0)).quantize(Decimal("0.01"))
            old_lce = Decimal(str(lce_item.lce_cost or 0)).quantize(Decimal("0.01"))

            # Always keep min/max cost and LCA references synced
            if apply_cost_updates and ((max_cost > Decimal("0.00") and old_actual < max_cost) or sp_unit_lca_omr > old_lce):
                qty = Decimal(str(lce_item.quantity if lce_item.quantity not in (None, "") else 1))
                next_actual = max(old_actual, max_cost)
                new_total_cost = (next_actual * qty).quantize(Decimal("0.01"))
                LCEEstimateItem.objects.filter(pk=lce_item.pk).update(
                    min_cost=min_cost,
                    max_cost=max_cost,
                    min_lca_actuals_id=min_lca_id,
                    max_lca_actuals_id=max_lca_id,
                    actual_cost=next_actual,
                    total_cost=new_total_cost,
                )
                new_lce_cost = old_lce
                if lce_item.lce_estimate:
                    recalc_map = _recalculate_lce_estimate_from_items(lce_item.lce_estimate)
                    new_lce_cost = max(recalc_map.get(lce_item.pk, old_lce), sp_unit_lca_omr)
                    if new_lce_cost > recalc_map.get(lce_item.pk, old_lce):
                        LCEEstimateItem.objects.filter(pk=lce_item.pk).update(lce_cost=new_lce_cost)
                    if lce_item.lce_estimate.item_code_id == master.pk:
                        LCEEstimate.objects.filter(pk=lce_item.lce_estimate_id).update(
                            min_cost=min_cost,
                            max_cost=max_cost,
                            actual_cost=next_actual,
                            total_cost=new_total_cost,
                            lce_cost=new_lce_cost,
                        )

                current_master_lce = getattr(master, "active_lce_cost", None)
                if current_master_lce is None or Decimal(str(current_master_lce)) < new_lce_cost:
                    master.active_lce_cost = new_lce_cost
                    master.selected_lce_estimate_id = lce_item.lce_estimate_id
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

                applied_updates.append({
                    "item_code": master.item_code,
                    "lce_code": format_lce_number(lce_item.lce_estimate) if lce_item.lce_estimate_id else "",
                    "new_actual_cost": str(max_cost),
                    "new_lce_cost": str(new_lce_cost),
                    "wip_projects": wip_projects,
                })
            else:
                LCEEstimateItem.objects.filter(pk=lce_item.pk).update(
                    min_cost=min_cost,
                    max_cost=max_cost,
                    min_lca_actuals_id=min_lca_id,
                    max_lca_actuals_id=max_lca_id,
                )
                if lce_item.lce_estimate and lce_item.lce_estimate.item_code_id == master.pk:
                    LCEEstimate.objects.filter(pk=lce_item.lce_estimate_id).update(
                        min_cost=min_cost,
                        max_cost=max_cost,
                    )

    return applied_updates


@require_POST
@csrf_protect
def check_lca_downstream_api_view(request):
    not_allowed = _ensure_lca_access(request)
    if not_allowed:
        return not_allowed

    payload = _read_json(request)
    values = {
        field: _to_decimal(payload.get(field), DEFAULT_FIELD_VALUES.get(field, Decimal("0")))
        for field in EDITABLE_FIELDS
    }
    item_ids = [int(i) for i in (payload.get("item_ids") or []) if str(i).isdigit()]
    raw_vd_id = payload.get("vendor_detail_id")
    if not item_ids and str(raw_vd_id or "").isdigit():
        item_ids = list(
            StockPurchaseItem.objects.filter(vendor_detail_id=int(raw_vd_id)).values_list("id", flat=True)
        )
    if item_ids:
        values["ex_works_material_cost"] = _sum_item_total_price(item_ids)
    target_currency = _to_currency(payload.get("foreign_currency_id"))
    is_omr = (getattr(target_currency, "currency_code", "") or "").strip().upper() == "OMR"
    values = _calculate_totals(values, is_omr=is_omr)
    total_sup = values.get("total_supplier_price") or Decimal("0")
    cost_factor = (values["total"] / total_sup) if total_sup > Decimal("0") else Decimal("0")
    raw_lca_id = payload.get("lca_id")
    current_lca_id = int(raw_lca_id) if str(raw_lca_id or "").isdigit() else None

    result = _compute_lca_downstream_impact(item_ids, cost_factor, current_lca_id=current_lca_id)
    return JsonResponse(result)


@require_POST
@csrf_protect
def create_lca_actuals_api_view(request):
    not_allowed = _ensure_lca_access(request)
    if not_allowed:
        return not_allowed

    payload = _read_json(request)
    values = {
        field: _to_decimal(payload.get(field), DEFAULT_FIELD_VALUES.get(field, Decimal("0")))
        for field in EDITABLE_FIELDS
    }
    text_values = {field: normalize_text(payload.get(field, "")) for field in TEXT_FIELDS}
    foreign_currency = _to_currency(payload.get("foreign_currency_id"))

    vendor_detail = None
    raw_vd_id = payload.get("vendor_detail_id")
    if str(raw_vd_id or "").isdigit():
        vendor_detail = StockPurchaseVendorDetail.objects.filter(pk=int(raw_vd_id)).first()

    user_val = payload.get("created_by")
    if isinstance(user_val, dict):
        user_val = user_val.get("username") or request.user.username
    actuals = LandingCostActuals(
        vendor_detail=vendor_detail,
        created_by=normalize_text(user_val or request.user.username),
        foreign_currency=foreign_currency,
    )
    item_ids = [int(i) for i in (payload.get("item_ids") or []) if str(i).isdigit()]
    if not item_ids and vendor_detail:
        item_ids = list(StockPurchaseItem.objects.filter(vendor_detail=vendor_detail).values_list("id", flat=True))
    if item_ids:
        values["ex_works_material_cost"] = _sum_item_total_price(item_ids)
    target_currency = (
        _to_currency(payload.get("foreign_currency_id"))
        if "foreign_currency_id" in payload
        else actuals.foreign_currency
    )
    is_omr = (getattr(target_currency, "currency_code", "") or "").strip().upper() == "OMR"
    values = _calculate_totals(values, is_omr=is_omr)
    rate_err = _validate_exchange_rates(values, is_omr=is_omr)
    if rate_err:
        return JsonResponse({"message": rate_err}, status=400)
    if values["total"] <= Decimal("0") or values.get("total_supplier_price", Decimal("0")) <= Decimal("0"):
        return JsonResponse(
            {"message": "LCA cost cannot be 0. Total LCA (OMR) and Supplier Price must be greater than 0 before saving."},
            status=400,
        )
    if not item_ids:
        return JsonResponse(
            {"message": "Cannot save an empty LCA. Link at least one purchase item before saving."},
            status=400,
        )
    for field in EDITABLE_FIELDS:
        setattr(actuals, field, values[field])
    for field in TEXT_FIELDS:
        setattr(actuals, field, text_values[field])
    actuals.total_supplier_price = values["total_supplier_price"]
    actuals.advance_payment_value_omr = values["advance_payment_value_omr"]
    actuals.balance_payment_value = values["balance_payment_value"]
    actuals.balance_payment_value_omr = values["balance_payment_value_omr"]
    actuals.total_supplier_price_omr = values["total_supplier_price_omr"]
    actuals.total = values["total"]
    actuals.save()

    if item_ids:
        _link_items_to_actuals(actuals, item_ids)
        if not actuals.vendor_detail_id:
            first_item = StockPurchaseItem.objects.filter(id__in=item_ids, vendor_detail__isnull=False).first()
            if first_item:
                actuals.vendor_detail_id = first_item.vendor_detail_id
                actuals.save(update_fields=["vendor_detail"])
    _replace_balance_settlements(actuals, payload.get("balance_settlements") or [])
    downstream_updates = []
    if item_ids:
        downstream_updates = _apply_lca_downstream_updates(
            actuals,
            item_ids,
            apply_cost_updates=bool(payload.get("apply_downstream_updates", True)),
        )

    return JsonResponse({"success": True, "lca_actuals": _serialize(actuals), "downstream_updates": downstream_updates}, status=201)


def _get_lca_delete_context(actuals):
    from ..sub_models import (
        LCEEstimateItem,
        ProjectCostingItemAllocation,
        ProjectCostingItemInfo,
    )

    vendor_detail = actuals.vendor_detail
    other_lca_uses_vd = (
        LandingCostActuals.objects.filter(vendor_detail=vendor_detail)
        .exclude(pk=actuals.pk)
        .exists()
        if vendor_detail
        else False
    )
    item_filter = Q(lca_actuals=actuals)
    if vendor_detail and not other_lca_uses_vd:
        item_filter |= Q(vendor_detail=vendor_detail)

    linked_items = list(
        StockPurchaseItem.objects.filter(item_filter).select_related("item_code")
    )
    linked_item_ids = [sp.id for sp in linked_items]
    linked_master_ids = list({sp.item_code_id for sp in linked_items if sp.item_code_id})

    blocked_grns = []
    if linked_item_ids:
        allocs = list(
            ProjectCostingItemAllocation.objects.filter(purchase_item_id__in=linked_item_ids)
            .select_related("purchase_item")[:10]
        )
        direct_refs = list(
            ProjectCostingItemInfo.objects.filter(purchase_item_id__in=linked_item_ids)
            .select_related("purchase_item")[:10]
        )
        if allocs or direct_refs:
            blocked_grns = sorted(
                {
                    (getattr(a.purchase_item, "grn_number", "") or f"GRN#{a.purchase_item_id}")
                    for a in allocs
                }
                | {
                    (getattr(d.purchase_item, "grn_number", "") or f"GRN#{d.purchase_item_id}")
                    for d in direct_refs
                }
            )

    lce_q = Q(min_lca_actuals=actuals) | Q(max_lca_actuals=actuals)
    if linked_master_ids:
        lce_q |= (
            Q(item_code_id__in=linked_master_ids)
            & Q(min_lca_actuals__isnull=True)
            & Q(max_lca_actuals__isnull=True)
            & (Q(min_cost__gt=0) | Q(max_cost__gt=0))
        )
    lce_refs = list(
        LCEEstimateItem.objects.filter(lce_q)
        .select_related("lce_estimate", "item_code")
        .order_by("lce_estimate_id", "id")
    )
    return {
        "vendor_detail": vendor_detail,
        "other_lca_uses_vd": other_lca_uses_vd,
        "linked_item_ids": linked_item_ids,
        "linked_master_ids": linked_master_ids,
        "blocked_grns": blocked_grns,
        "lce_refs": lce_refs,
    }


@require_GET
def check_lca_delete_api_view(request, lca_id):
    not_allowed = _ensure_lca_access(request)
    if not_allowed:
        return not_allowed

    actuals = LandingCostActuals.objects.filter(pk=lca_id).first()
    if not actuals:
        return JsonResponse({"allowed": False, "message": "LCA record not found."}, status=404)

    ctx = _get_lca_delete_context(actuals)
    if ctx["blocked_grns"]:
        return JsonResponse(
            {
                "allowed": False,
                "title": "Cannot Delete Record",
                "message": (
                    f"LCA_{actuals.pk:03d} cannot be deleted because purchased item(s) "
                    f"({', '.join(ctx['blocked_grns'])}) are already allocated/consumed in projects."
                ),
                "details": ctx["blocked_grns"],
            }
        )

    if ctx["lce_refs"]:
        from .lce_estimate_api import format_lce_number
        details = []
        seen = set()
        for ref in ctx["lce_refs"]:
            lce_label = format_lce_number(ref.lce_estimate)
            item_code = ref.item_code.item_code if ref.item_code else ""
            item_name = ref.item_name or (ref.item_code.item_name if ref.item_code else "")
            line = f"{lce_label} — {item_code} ({item_name})" if item_code else lce_label
            if line not in seen:
                seen.add(line)
                details.append(line)
        return JsonResponse(
            {
                "allowed": True,
                "type": "warning",
                "title": "LCA Referenced in LCE Records",
                "message": (
                    f"Item(s) in LCA_{actuals.pk:03d} are referenced for Min/Max Cost in LCE record(s). "
                    "Deleting this LCA will remove the Min/Max Cost reference in those LCE records while retaining their Actual Cost. Do you want to proceed?"
                ),
                "details": details[:15],
                "confirmLabel": "Delete & Remove Reference",
            }
        )

    return JsonResponse(
        {
            "allowed": True,
            "type": "danger",
            "title": "Confirm Delete",
            "message": f"Are you sure you want to delete LCA_{actuals.pk:03d}?",
            "details": [],
            "confirmLabel": "Delete",
        }
    )


@require_http_methods(["GET", "PATCH", "DELETE"])
@csrf_protect
def lca_actuals_record_api_view(request, lca_id):
    not_allowed = _ensure_lca_access(request)
    if not_allowed:
        return not_allowed

    actuals = LandingCostActuals.objects.filter(pk=lca_id).first()
    if not actuals:
        return JsonResponse({"message": "LCA record not found."}, status=404)

    if request.method == "GET":
        return JsonResponse({"lca_actuals": _serialize(actuals)})

    if request.method == "DELETE":
        from .stock_purchase_api import sync_all_master_item_physical_qty

        ctx = _get_lca_delete_context(actuals)
        vendor_detail = ctx["vendor_detail"]
        other_lca_uses_vd = ctx["other_lca_uses_vd"]
        linked_item_ids = ctx["linked_item_ids"]

        if ctx["blocked_grns"]:
            return JsonResponse(
                {
                    "message": (
                        f"LCA #{actuals.pk} cannot be deleted because purchased item(s) "
                        f"({', '.join(ctx['blocked_grns'])}) are already allocated/consumed in projects."
                    )
                },
                status=400,
            )

        with transaction.atomic():
            # Remove Min/Max cost reference on LCE items while retaining actual_cost, total_cost, lce_cost
            affected_estimates = {}
            for lce_item in ctx["lce_refs"]:
                is_legacy = lce_item.min_lca_actuals_id is None and lce_item.max_lca_actuals_id is None
                update_dict = {}
                if lce_item.min_lca_actuals_id == actuals.pk or is_legacy:
                    lce_item.min_lca_actuals_id = None
                    lce_item.min_cost = Decimal("0.00")
                    update_dict["min_lca_actuals"] = None
                    update_dict["min_cost"] = Decimal("0.00")
                if lce_item.max_lca_actuals_id == actuals.pk or is_legacy:
                    lce_item.max_lca_actuals_id = None
                    lce_item.max_cost = Decimal("0.00")
                    update_dict["max_lca_actuals"] = None
                    update_dict["max_cost"] = Decimal("0.00")
                if update_dict:
                    from ..sub_models import LCEEstimateItem
                    LCEEstimateItem.objects.filter(pk=lce_item.pk).update(**update_dict)
                    affected_estimates[lce_item.lce_estimate_id] = lce_item

            for est_id, lce_item in affected_estimates.items():
                est = lce_item.lce_estimate
                if est and est.item_code_id == lce_item.item_code_id:
                    from ..sub_models import LCEEstimate
                    LCEEstimate.objects.filter(pk=est.pk).update(
                        min_cost=lce_item.min_cost,
                        max_cost=lce_item.max_cost,
                    )

            if linked_item_ids:
                StockPurchaseItem.objects.filter(id__in=linked_item_ids).delete()
            actuals.delete()
            if vendor_detail and not other_lca_uses_vd and not vendor_detail.items.exists():
                po = vendor_detail.purchase_order
                vendor_detail.delete()
                if po:
                    from .place_stock_order_api import update_po_status_from_grn
                    update_po_status_from_grn(po)
            sync_all_master_item_physical_qty()

        return JsonResponse({"success": True, "message": "Deleted."})

    payload = _read_json(request)
    values = {field: _to_decimal(payload.get(field, getattr(actuals, field)), Decimal("0")) for field in EDITABLE_FIELDS}
    if "vendor_detail_id" in payload:
        raw_vd_id = payload.get("vendor_detail_id")
        if str(raw_vd_id or "").isdigit():
            actuals.vendor_detail = StockPurchaseVendorDetail.objects.filter(pk=int(raw_vd_id)).first()
        elif raw_vd_id in (None, ""):
            actuals.vendor_detail = None

    if "item_ids" in payload:
        item_ids = [int(i) for i in (payload.get("item_ids") or []) if str(i).isdigit()]
    else:
        item_ids = list(StockPurchaseItem.objects.filter(lca_actuals=actuals).values_list("id", flat=True))
    if item_ids:
        values["ex_works_material_cost"] = _sum_item_total_price(item_ids)
    target_currency = (
        _to_currency(payload.get("foreign_currency_id"))
        if "foreign_currency_id" in payload
        else actuals.foreign_currency
    )
    is_omr = (getattr(target_currency, "currency_code", "") or "").strip().upper() == "OMR"
    values = _calculate_totals(values, is_omr=is_omr)
    rate_err = _validate_exchange_rates(values, is_omr=is_omr)
    if rate_err:
        return JsonResponse({"message": rate_err}, status=400)
    if values["total"] <= Decimal("0") or values.get("total_supplier_price", Decimal("0")) <= Decimal("0"):
        return JsonResponse(
            {"message": "LCA cost cannot be 0. Total LCA (OMR) and Supplier Price must be greater than 0 before saving."},
            status=400,
        )
    if not item_ids:
        return JsonResponse(
            {"message": "Cannot save an empty LCA. Link at least one purchase item before saving."},
            status=400,
        )
    text_values = {field: normalize_text(payload.get(field, getattr(actuals, field, ""))) for field in TEXT_FIELDS}
    if "foreign_currency_id" in payload:
        actuals.foreign_currency = _to_currency(payload.get("foreign_currency_id"))

    for field in EDITABLE_FIELDS:
        setattr(actuals, field, values[field])
    for field in TEXT_FIELDS:
        setattr(actuals, field, text_values[field])
    actuals.total_supplier_price = values["total_supplier_price"]
    actuals.advance_payment_value_omr = values["advance_payment_value_omr"]
    actuals.balance_payment_value = values["balance_payment_value"]
    actuals.balance_payment_value_omr = values["balance_payment_value_omr"]
    actuals.total_supplier_price_omr = values["total_supplier_price_omr"]
    actuals.total = values["total"]
    user_val = payload.get("created_by")
    if isinstance(user_val, dict):
        user_val = user_val.get("username") or actuals.created_by or request.user.username
    actuals.created_by = normalize_text(user_val or actuals.created_by or request.user.username)
    actuals.save()

    if "item_ids" in payload:
        _link_items_to_actuals(actuals, item_ids)
    if "balance_settlements" in payload:
        _replace_balance_settlements(actuals, payload.get("balance_settlements") or [])
    downstream_updates = []
    if item_ids:
        downstream_updates = _apply_lca_downstream_updates(
            actuals,
            item_ids,
            apply_cost_updates=bool(payload.get("apply_downstream_updates", True)),
        )

    return JsonResponse({"success": True, "lca_actuals": _serialize(actuals), "downstream_updates": downstream_updates})

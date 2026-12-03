from decimal import Decimal, ROUND_HALF_UP

from .text import normalize_text


def _as_decimal(value, default="0"):
    if value in (None, ""):
        return Decimal(str(default))
    try:
        return Decimal(str(value))
    except Exception:
        return Decimal(str(default))


def resolve_lce_cost_for_item(item_code):
    from ..sub_models.item_code_name import ItemCodeName
    from ..sub_models.lce_estimate import LCEEstimate, LCEEstimateItem
    from ..sub_models.stock_purchase import StockPurchaseItem

    normalized_code = normalize_text(getattr(item_code, "item_code", item_code)).upper()
    if not normalized_code:
        return Decimal("0.000")

    # 0. Check explicit active LCE cost selected in Item Master
    master_code_obj = ItemCodeName.objects.filter(item_code__iexact=normalized_code).only("active_lce_cost").first()
    if master_code_obj and master_code_obj.active_lce_cost is not None and master_code_obj.active_lce_cost > 0:
        return _quantize(master_code_obj.active_lce_cost, "0.001")

    # 1. Check StockPurchaseItem with lce_cost
    sp_item = (
        StockPurchaseItem.objects.filter(
            item_code__item_code_ref__item_code__iexact=normalized_code,
            lce_cost__gt=0,
        )
        .order_by("-updated_at", "-id")
        .first()
    )
    if sp_item and sp_item.lce_cost > 0:
        qty = _as_decimal(sp_item.purchase_qty or sp_item.quantity or 1)
        unit_lce = (_as_decimal(sp_item.lce_cost) / qty) if qty > 0 else _as_decimal(sp_item.lce_cost)
        return _quantize(unit_lce, "0.001")

    # 2. Check LCEEstimateItem (highest LCE value on top)
    lce_item = (
        LCEEstimateItem.objects.filter(
            item_code__item_code_ref__item_code__iexact=normalized_code,
            lce_cost__gt=0,
        )
        .order_by("-lce_cost", "-updated_at", "-id")
        .first()
    )
    if lce_item and lce_item.lce_cost > 0:
        return _quantize(lce_item.lce_cost, "0.001")

    # 3. Check LCEEstimate
    est = (
        LCEEstimate.objects.filter(
            item_code__item_code_ref__item_code__iexact=normalized_code,
            lce_cost__gt=0,
        )
        .order_by("-lce_cost", "-updated_at", "-id")
        .first()
    )
    if est and est.lce_cost > 0:
        return _quantize(est.lce_cost, "0.001")

    return Decimal("0.000")


def calculate_costs(item_code, requested_qty, actual_cost=None):
    from ..sub_models.stock_purchase import StockPurchaseItem

    normalized_code = normalize_text(getattr(item_code, "item_code", item_code)).upper()
    requested_qty_decimal = _as_decimal(requested_qty)

    costs = []
    if normalized_code:
        purchase_rows = StockPurchaseItem.objects.filter(item_code__item_code_ref__item_code__iexact=normalized_code).only(
            "lce_cost",
            "unit_price",
            "purchase_qty",
            "quantity",
        )
        for row in purchase_rows:
            if row.lce_cost not in (None, "") and _as_decimal(row.lce_cost) > 0:
                q = _as_decimal(row.purchase_qty or row.quantity or 1)
                costs.append(_as_decimal(row.lce_cost) / q if q > 0 else _as_decimal(row.lce_cost))
            elif row.unit_price not in (None, "") and _as_decimal(row.unit_price) > 0:
                costs.append(_as_decimal(row.unit_price))

    min_cost = min(costs) if costs else Decimal("0")
    max_cost = max(costs) if costs else Decimal("0")

    lce_cost = resolve_lce_cost_for_item(normalized_code)
    effective_actual_cost = lce_cost if lce_cost > Decimal("0") else (
        max_cost if actual_cost in (None, "") else _as_decimal(actual_cost)
    )
    total_cost = requested_qty_decimal * effective_actual_cost

    return {
        "max_cost": _quantize(max_cost, "0.001"),
        "min_cost": _quantize(min_cost, "0.001"),
        "actual_cost": _quantize(effective_actual_cost, "0.001"),
        "total_cost": _quantize(total_cost, "0.001"),
        "cost_per_qty": _quantize(effective_actual_cost, "0.001"),
        "lce_cost": _quantize(lce_cost, "0.001"),
    }


def _as_percent(value):
    decimal_value = _as_decimal(value)
    return decimal_value / Decimal("100") if decimal_value > Decimal("1") else decimal_value


def _quantize(value, precision):
    return _as_decimal(value).quantize(Decimal(precision), rounding=ROUND_HALF_UP)


def calculate_summary_totals(
    total_material_cost,
    contingency,
    transportation,
    food_accomodation,
    loading,
    unloading,
    installation,
    business_development,
    markup,
    petrol_expenses=0,
    transport_installation_team=0,
):
    material_total = _as_decimal(total_material_cost)
    contingency_ratio = _as_percent(contingency)
    markup_ratio = _as_percent(markup)

    final_material_cost = material_total + (material_total * contingency_ratio)
    total_cost_to_elite = (
        final_material_cost
        + _as_decimal(transportation)
        + _as_decimal(food_accomodation)
        + _as_decimal(loading)
        + _as_decimal(unloading)
        + _as_decimal(installation)
        + _as_decimal(business_development)
        + _as_decimal(petrol_expenses)
        + _as_decimal(transport_installation_team)
    )
    total_markup = total_cost_to_elite * markup_ratio
    planned_order_value = total_cost_to_elite + total_markup

    denominator = Decimal("1") - markup_ratio
    if denominator <= 0:
        discount = Decimal("0")
    else:
        discount = planned_order_value * (markup_ratio / denominator)

    undiscounted_quote_value = planned_order_value + discount
    factor = Decimal("0") if material_total == 0 else undiscounted_quote_value / material_total

    return {
        "final_material_cost": _quantize(final_material_cost, "0.01"),
        "total_cost_to_elite": _quantize(total_cost_to_elite, "0.01"),
        "total_markup": _quantize(total_markup, "0.01"),
        "planned_order_value": _quantize(planned_order_value, "0.01"),
        "discount": _quantize(discount, "0.01"),
        "undiscounted_quote_value": _quantize(undiscounted_quote_value, "0.01"),
        "factor": _quantize(factor, "0.0001"),
    }


import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import PageLoader from "../components/PageLoader";
import {
  BsChevronDown,
  BsChevronRight,
  BsPencilSquare,
  BsPlusCircleFill,
} from "react-icons/bs";
import {
  checkLcaDownstreamImpact,
  createLcaChargeTypeOption,
  createLcaActuals,
  getLcaActualsById,
  getLcaPurchaseItems,
  listLcaMeta,
  listStockPurchases,
  updateLcaActualsById,
} from "../services/crudApi";
import { getSessionUser } from "../services/sessionUser";
import { Card, CardHeader, CardBody } from "../components/Card";
import ConfirmPopupModal from "../components/ConfirmPopupModal";
import AddChargeTypeModal from "../components/AddChargeTypeModal";
import SupplierPurchaseSection from "../components/SupplierPurchaseSection";
import "../styles/LCAAddPage.css";

const OTHER_CHARGE_FIELDS = [
  ["other_charges_1", "Other Charges 1", "other_charges_1_type"],
  ["other_charges_2", "Other Charges 2", "other_charges_2_type"],
  ["other_charges_3", "Other Charges 3", "other_charges_3_type"],
  ["other_charges_4", "Other Charges 4", "other_charges_4_type"],
];

const EDITABLE_FIELDS = [
  ["ex_works_material_cost", "Ex Works Material Cost"],
  ["packing_charges", "Packing Charges"],
  ["documentation", "Documentation Charges"],
  ...OTHER_CHARGE_FIELDS.map(([valueKey, label]) => [
    valueKey,
    label
      .split(" ")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase())
      .join(" "),
  ]),
  ["advance_payment_value", "Advance Payment Value"],
  ["bank_exchange_rate", "Bank Exchange Rate - Advance Payment"],
  ["bank_exchange_rate_balance", "Bank Exchange Rate - Balance Payment"],
  ["bank_muscat_charge_advance_payment", "Bank Charge - Advance Payment"],
  ["bank_muscat_charge_balance_payment", "Bank Charge - Balance Payment"],
  ["freight_charge", "Freight Charge"],
  ["oman_customs_boe_charge_omr", "Oman Customs BOE Charge (OMR)"],
  ["rop_customs_inspection_charge", "ROP Customs Inspection Charge"],
  ["unloading_charge_muscat_stores_1", "Unloading Charge @ Muscat Stores 1"],
  ["unloading_charge_muscat_stores_2", "Unloading Charge @ Muscat Stores 2"],
  ["loading_charge_muscat_stores_delivery", "Loading Charge @ Muscat Stores At The Time Of Customer Delivery"],
];

const FORMULA_FIELDS = [
  ["total_supplier_price", "Total Supplier Price"],
  ["advance_payment_value_omr", "Advance Payment Value (OMR)"],
  ["balance_payment_value", "Balance Payment Value"],
  ["balance_payment_value_omr", "Balance Payment Value (OMR)"],
  ["total_supplier_price_omr", "Total Supplier Price (OMR)"],
  ["customs_duty_omr", "Customs Duty (OMR)"],
  ["total", "Total (OMR)"],
  ["cost_factor", "Cost Factor"],
];

const EXTRA_FIELDS = [
  "other_charges_1_type",
  "other_charges_2_type",
  "other_charges_3_type",
  "other_charges_4_type",
  "foreign_currency_id",
];

const DEFAULT_FIELD_VALUES = {
  bank_exchange_rate: "0",
  bank_exchange_rate_balance: "0",
  oman_customs_boe_charge_omr: "15",
  rop_customs_inspection_charge: "20",
  unloading_charge_muscat_stores_1: "20",
  unloading_charge_muscat_stores_2: "20",
};

const DEFAULT_FORM = Object.fromEntries(
  [...EDITABLE_FIELDS, ...FORMULA_FIELDS].map(([k]) => [k, DEFAULT_FIELD_VALUES[k] ?? "0"])
);
EXTRA_FIELDS.forEach((key) => {
  DEFAULT_FORM[key] = "";
});

const FOREIGN_CURRENCY_KEYS = new Set([
  "ex_works_material_cost",
  "packing_charges",
  "documentation",
  "other_charges_1",
  "other_charges_2",
  "other_charges_3",
  "other_charges_4",
  "advance_payment_value",
  "balance_payment_value",
  "total_supplier_price",
]);

const toNumber = (value) => {
  const p = Number(value);
  return Number.isFinite(p) ? p : 0;
};

const toFixed = (value, digits = 3) =>
  (Math.round((toNumber(value) + Number.EPSILON) * 10 ** digits) / 10 ** digits).toFixed(digits);

const calculateLinkedItemsTotalPrice = (items = []) =>
  items.reduce((sum, item) => sum + toNumber(item.total_price), 0);

const calculatePriceAfterTaxPerUnit = (item) => {
  if (item?.price_after_tax_per_unit && !isNaN(Number(item.price_after_tax_per_unit))) {
    return toFixed(Number(item.price_after_tax_per_unit), 2);
  }
  const qty = toNumber(item?.quantity);
  const totalAfterTax = toNumber(item?.total_after_tax);
  if (totalAfterTax > 0 && qty > 0) {
    return toFixed(totalAfterTax / qty, 2);
  }
  const unitPrice = toNumber(item?.unit_price);
  const tax = toNumber(item?.tax);
  if (unitPrice > 0) {
    return toFixed(unitPrice * (1 + tax / 100), 2);
  }
  const totalPrice = toNumber(item?.total_price);
  if (totalPrice > 0 && qty > 0) {
    return toFixed((totalPrice / qty) * (1 + tax / 100), 2);
  }
  return "0.00";
};

const calculateFormulas = (nextForm) => {
  const exWorks = toNumber(nextForm.ex_works_material_cost);
  const packing = toNumber(nextForm.packing_charges);
  const doc = toNumber(nextForm.documentation);
  const other1 = toNumber(nextForm.other_charges_1);
  const other2 = toNumber(nextForm.other_charges_2);
  const other3 = toNumber(nextForm.other_charges_3);
  const other4 = toNumber(nextForm.other_charges_4);

  const totalSupplierPrice =
    exWorks + packing + doc + other1 + other2 + other3 + other4;

  const advancePaymentValue = toNumber(nextForm.advance_payment_value);
  const bankExchangeRate = toNumber(nextForm.bank_exchange_rate);
  const advancePaymentValueOmr = advancePaymentValue * bankExchangeRate;

  const balancePaymentValue = totalSupplierPrice - advancePaymentValue;
  const bankExchangeRateBalance = toNumber(nextForm.bank_exchange_rate_balance);
  const balancePaymentValueOmr = balancePaymentValue * bankExchangeRateBalance;

  const totalSupplierPriceOmr = advancePaymentValueOmr + balancePaymentValueOmr;

  if (advancePaymentValue <= 0) {
    nextForm.bank_muscat_charge_advance_payment = "0";
  }
  if (balancePaymentValue <= 0) {
    nextForm.bank_muscat_charge_balance_payment = "0";
  }
  const bankMuscatAdvance = advancePaymentValue <= 0 ? 0 : toNumber(nextForm.bank_muscat_charge_advance_payment);
  const bankMuscatBalance = balancePaymentValue <= 0 ? 0 : toNumber(nextForm.bank_muscat_charge_balance_payment);
  const freight = toNumber(nextForm.freight_charge);
  const customs = toNumber(nextForm.customs_duty_omr);
  const boe = toNumber(nextForm.oman_customs_boe_charge_omr);
  const rop = toNumber(nextForm.rop_customs_inspection_charge);
  const unload1 = toNumber(nextForm.unloading_charge_muscat_stores_1);
  const unload2 = toNumber(nextForm.unloading_charge_muscat_stores_2);
  const loadingDelivery = toNumber(nextForm.loading_charge_muscat_stores_delivery);

  const total =
    totalSupplierPriceOmr +
    bankMuscatAdvance +
    bankMuscatBalance +
    freight +
    customs +
    boe +
    rop +
    unload1 +
    unload2 +
    loadingDelivery;

  const costFactor = exWorks > 0 ? total / exWorks : 0;

  return {
    ...nextForm,
    total_supplier_price: toFixed(totalSupplierPrice, 3),
    advance_payment_value_omr: toFixed(advancePaymentValueOmr, 3),
    balance_payment_value: toFixed(balancePaymentValue, 3),
    balance_payment_value_omr: toFixed(balancePaymentValueOmr, 3),
    total_supplier_price_omr: toFixed(totalSupplierPriceOmr, 3),
    total: toFixed(total, 3),
    cost_factor: toFixed(costFactor, 4),
  };
};

function PurchaseItemModal({
  items,
  initialSelected,
  currentLcaId,
  selectedForeignCurrencyCode,
  onConfirm,
  onClose,
}) {
  const [selectedIds, setSelectedIds] = useState(() => new Set(initialSelected));

  const toggleItem = (itemId) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) {
        next.delete(itemId);
      } else {
        next.add(itemId);
      }
      return next;
    });
  };

  const handleSelectAll = () => {
    const selectable = items.filter(
      (item) =>
        !item.lca_actuals_id ||
        String(item.lca_actuals_id) === String(currentLcaId)
    );
    setSelectedIds(new Set(selectable.map((i) => i.id)));
  };

  const handleClearAll = () => {
    setSelectedIds(new Set());
  };

  return (
    <ConfirmPopupModal
      open={true}
      title="Select Purchase Items for LCA"
      type="info"
      maxWidth="1120px"
      confirmLabel={`Confirm Selection (${selectedIds.size})`}
      cancelLabel="Cancel"
      onConfirm={() => {
        onConfirm(Array.from(selectedIds));
        onClose();
      }}
      onCancel={onClose}
    >
      <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: "0.5rem",
            flexWrap: "wrap",
            paddingBottom: "0.65rem",
            borderBottom: "1px solid #e2e8f0",
          }}
        >
          <button type="button" className="crud-add-btn" onClick={handleSelectAll}>
            Select All Available
          </button>
          <button type="button" className="crud-add-btn crud-add-btn--neutral" onClick={handleClearAll}>
            Clear Selection
          </button>
          <span style={{ marginLeft: "auto", fontSize: "0.85rem", color: "#64748b" }}>
            {selectedIds.size} of {items.length} items selected
          </span>
        </div>

        <div style={{ maxHeight: "52vh", overflowY: "auto", overflowX: "auto", border: "1px solid #e2e8f0", borderRadius: "6px" }}>
          <table className="users-table">
            <thead>
              <tr>
                <th style={{ width: "40px" }}></th>
                <th>GRN No.</th>
                <th>Purchase No.</th>
                <th>Purchase Date</th>
                <th>Invoice No.</th>
                <th>Item Code</th>
                <th>Unit Price ({selectedForeignCurrencyCode})</th>
                <th>Purchase Qty</th>
                <th>Total Cost ({selectedForeignCurrencyCode})</th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => {
                const isLinkedOther =
                  item.lca_actuals_id &&
                  String(item.lca_actuals_id) !== String(currentLcaId);
                const isChecked = selectedIds.has(item.id);
                return (
                  <tr
                    key={item.id}
                    style={{
                      backgroundColor: isLinkedOther ? "#f1f5f9" : "transparent",
                      opacity: isLinkedOther ? 0.6 : 1,
                    }}
                    title={isLinkedOther ? `Already linked to LCA #${item.lca_actuals_id}` : ""}
                  >
                    <td>
                      <input
                        type="checkbox"
                        checked={isChecked}
                        disabled={Boolean(isLinkedOther)}
                        onChange={() => toggleItem(item.id)}
                      />
                    </td>
                    <td>{item.grn_number}</td>
                    <td>{item.purchase_number || "-"}</td>
                    <td>{item.purchase_date || "-"}</td>
                    <td>{item.invoice_number || "-"}</td>
                    <td>
                      <div style={{ fontWeight: 600, color: "#0f172a" }}>{item.item_code || "—"}</div>
                      <div style={{ fontSize: "0.78rem", color: "#64748b", marginTop: "0.15rem", lineHeight: "1.3" }}>
                        {item.item_name || ""}
                        {item.item_category && item.item_category !== "—" ? ` • ${item.item_category}` : ""}
                      </div>
                    </td>
                    <td>{item.unit_price ?? "0.00"}</td>
                    <td>{item.purchase_qty ?? item.quantity ?? "0"}</td>
                    <td>{item.total_price}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
    </ConfirmPopupModal>
  );
}

function LCAAddPage() {
  const { lcaId } = useParams();
  const navigate = useNavigate();

  const [form, setForm] = useState(DEFAULT_FORM);
  const [currencies, setCurrencies] = useState([]);
  const [chargeTypeOptions, setChargeTypeOptions] = useState([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [backConfirmOpen, setBackConfirmOpen] = useState(false);
  const [downstreamConfirmModal, setDownstreamConfirmModal] = useState({
    open: false,
    updates: [],
    pendingPayload: null,
  });
  const [chargeTypeModal, setChargeTypeModal] = useState({
    open: false,
    fieldKey: null,
    saving: false,
  });
  const supplierSectionRef = useRef(null);

  const [stockPurchaseOptions, setStockPurchaseOptions] = useState([]);
  const [vendorDetailId, setVendorDetailId] = useState(null);
  const [selectedPurchaseIds, setSelectedPurchaseIds] = useState([]);
  const [linkedItems, setLinkedItems] = useState([]);
  const [selectedItemIds, setSelectedItemIds] = useState([]);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalLoading, setModalLoading] = useState(false);
  const [modalItems, setModalItems] = useState([]);

  // Accordion section states
  const [linkedItemsOpen, setLinkedItemsOpen] = useState(true);

  useEffect(() => {
    let alive = true;
    setLoading(true);

    const initMeta = async () => {
      try {
        const meta = await listLcaMeta(lcaId);
        if (!alive) return;
        setCurrencies(Array.isArray(meta?.currencies) ? meta.currencies : []);
        setChargeTypeOptions(Array.isArray(meta?.charge_types) ? meta.charge_types : []);
        if (Array.isArray(meta?.stock_purchases)) {
          const options = meta.stock_purchases.map((sp) => ({
            value: sp.id,
            label: sp.label || `${sp.purchase_number || `SPV${String(sp.id).padStart(4, "0")}`}${sp.invoice_number ? ` | Inv: ${sp.invoice_number}` : ""}`,
          }));
          setStockPurchaseOptions(options);
        }
      } catch {
        if (!alive) return;
        setCurrencies([]);
        setChargeTypeOptions([]);
        await initPurchases();
      }
    };

    const initPurchases = async () => {
      try {
        const spData = await listStockPurchases();
        if (!alive) return;
        const records = Array.isArray(spData?.stock_purchases)
          ? spData.stock_purchases
          : Array.isArray(spData?.vendor_details)
            ? spData.vendor_details
            : [];
        if (records.length) {
          const options = records.map((v) => {
            const inv = v.invoice_number ? ` | Inv: ${v.invoice_number}` : "";
            const spId = v.purchase_number || `SPV${String(v.id).padStart(4, "0")}`;
            return { value: v.id, label: `${spId}${inv}` };
          });
          setStockPurchaseOptions(options);
        }
      } catch {
        if (!alive) return;
      }
    };

    const initRecord = async () => {
      if (!lcaId) return;
      try {
        const data = await getLcaActualsById(lcaId);
        if (!alive) return;
        const actuals = data?.lca_actuals || {};
        const nextForm = { ...DEFAULT_FORM };
        [...EDITABLE_FIELDS, ...FORMULA_FIELDS].forEach(([k]) => {
          if (actuals[k] !== undefined && actuals[k] !== null) {
            nextForm[k] = String(actuals[k]);
          }
        });
        EXTRA_FIELDS.forEach((k) => {
          if (actuals[k] !== undefined && actuals[k] !== null) {
            nextForm[k] = String(actuals[k]);
          }
        });
        setForm(calculateFormulas(nextForm));

        const items = Array.isArray(actuals.purchase_items) ? actuals.purchase_items : [];
        setLinkedItems(items);
        setSelectedItemIds(items.map((i) => i.id));
        setVendorDetailId(actuals.vendor_detail_id || null);
      } catch (err) {
        if (!alive) return;
        setStatus(err.message || "Failed to load LCA record.");
      }
    };

    Promise.all([initMeta(), initRecord()]).finally(() => {
      if (alive) setLoading(false);
    });

    return () => {
      alive = false;
    };
  }, [lcaId]);

  const currencyOptions = useMemo(
    () =>
      currencies.map((c) => ({
        value: c.id,
        label: `${c.country_name} - ${c.currency_code}`,
        currency_code: c.currency_code,
      })),
    [currencies]
  );

  const selectedForeignCurrencyCode = useMemo(() => {
    const selected = currencyOptions.find(
      (c) => String(c.value) === String(form.foreign_currency_id)
    );
    return selected ? selected.currency_code : "FC";
  }, [currencyOptions, form.foreign_currency_id]);

  const isOmrCurrency = String(selectedForeignCurrencyCode || "").toUpperCase() === "OMR";
  const advPaymentVal = toNumber(form.advance_payment_value);
  const balPaymentVal = toNumber(form.balance_payment_value);
  const advExchangeRequired = !isOmrCurrency && advPaymentVal > 0;
  const balExchangeRequired = !isOmrCurrency && balPaymentVal > 0;
  const advExchangeDisabled = isOmrCurrency || advPaymentVal <= 0;
  const balExchangeDisabled = isOmrCurrency || balPaymentVal <= 0;

  useEffect(() => {
    if (!isOmrCurrency) return;
    setForm((prev) => {
      if (
        String(prev.bank_exchange_rate) === "1" &&
        String(prev.bank_exchange_rate_balance) === "1" &&
        String(prev.bank_muscat_charge_advance_payment) === "0" &&
        String(prev.bank_muscat_charge_balance_payment) === "0" &&
        String(prev.customs_duty_omr) === "0" &&
        String(prev.oman_customs_boe_charge_omr) === "0" &&
        String(prev.rop_customs_inspection_charge) === "0"
      ) {
        return prev;
      }
      return calculateFormulas({
        ...prev,
        bank_exchange_rate: "1",
        bank_exchange_rate_balance: "1",
        bank_muscat_charge_advance_payment: "0",
        bank_muscat_charge_balance_payment: "0",
        customs_duty_omr: "0",
        oman_customs_boe_charge_omr: "0",
        rop_customs_inspection_charge: "0",
      });
    });
  }, [isOmrCurrency]);

  const withForeignCurrencyLabel = (fieldKey, baseLabel) =>
    FOREIGN_CURRENCY_KEYS.has(fieldKey)
      ? `${baseLabel} (${selectedForeignCurrencyCode})`
      : baseLabel;

  const handleChange = (key, value) => {
    setForm((prev) => {
      const next = { ...prev, [key]: value };
      if (key === "foreign_currency_id") {
        const selected = currencyOptions.find((c) => String(c.value) === String(value));
        if (String(selected?.currency_code || "").toUpperCase() === "OMR") {
          next.bank_exchange_rate = "1";
          next.bank_exchange_rate_balance = "1";
          next.bank_muscat_charge_advance_payment = "0";
          next.bank_muscat_charge_balance_payment = "0";
          next.customs_duty_omr = "0";
          next.oman_customs_boe_charge_omr = "0";
          next.rop_customs_inspection_charge = "0";
        } else if (String(prev._prev_currency_code || "").toUpperCase() === "OMR") {
          if (String(next.oman_customs_boe_charge_omr) === "0") next.oman_customs_boe_charge_omr = "15";
          if (String(next.rop_customs_inspection_charge) === "0") next.rop_customs_inspection_charge = "20";
        }
        next._prev_currency_code = selected?.currency_code || "";
      }
      return calculateFormulas(next);
    });
  };

  const handleAddChargeType = (fieldKey) => {
    setChargeTypeModal({ open: true, fieldKey, saving: false });
  };

  const handleChargeTypeModalSubmit = async (name) => {
    const fieldKey = chargeTypeModal.fieldKey;
    if (
      chargeTypeOptions.some(
        (o) => String(o?.name || "").trim().toLowerCase() === name.toLowerCase()
      )
    ) {
      return "Charge type already exists.";
    }
    setChargeTypeModal((prev) => ({ ...prev, saving: true }));
    try {
      const res = await createLcaChargeTypeOption(name);
      const newOption = res?.charge_type;
      if (newOption) {
        setChargeTypeOptions((prev) =>
          [...prev, newOption].sort((a, b) => a.name.localeCompare(b.name))
        );
        if (fieldKey) {
          handleChange(fieldKey, newOption.name);
        }
      }
      setChargeTypeModal({ open: false, fieldKey: null, saving: false });
      return null;
    } catch (err) {
      setChargeTypeModal((prev) => ({ ...prev, saving: false }));
      return err.message || "Failed to create charge type.";
    }
  };

  const togglePurchaseId = (val) => {
    setSelectedPurchaseIds((prev) =>
      prev.includes(val) ? prev.filter((v) => v !== val) : [...prev, val]
    );
  };

  const selectedPurchaseLabel = useMemo(() => {
    if (!selectedPurchaseIds.length) return "Select purchases...";
    if (selectedPurchaseIds.length === 1) {
      const opt = stockPurchaseOptions.find((o) => o.value === selectedPurchaseIds[0]);
      return opt ? opt.label : `Selected: ${selectedPurchaseIds[0]}`;
    }
    return `${selectedPurchaseIds.length} purchases selected`;
  }, [selectedPurchaseIds, stockPurchaseOptions]);

  const handleShowItems = async () => {
    if (!selectedPurchaseIds.length) {
      alert("Please select at least one purchase first.");
      return;
    }
    setModalLoading(true);
    try {
      const allResults = await Promise.all(
        selectedPurchaseIds.map((id) => getLcaPurchaseItems(id))
      );
      const combined = [];
      allResults.forEach((res) => {
        if (Array.isArray(res?.items)) {
          combined.push(...res.items);
        }
      });
      setModalItems(combined);
      setModalOpen(true);
    } catch (err) {
      alert(err.message || "Failed to load purchase items.");
    } finally {
      setModalLoading(false);
    }
  };

  const handleModalConfirm = (newSelectedIds) => {
    setSelectedItemIds(newSelectedIds);
    const chosenItems = modalItems.filter((i) => newSelectedIds.includes(i.id));
    setLinkedItems(chosenItems);

    const calculatedExWorks = calculateLinkedItemsTotalPrice(chosenItems);
    setForm((prev) => {
      const next = {
        ...prev,
        ex_works_material_cost: toFixed(calculatedExWorks, 3),
      };
      return calculateFormulas(next);
    });
  };

  const handleSupplierItemsChanged = useCallback((nextItems = []) => {
    const valid = Array.isArray(nextItems)
      ? nextItems.filter((it) => String(it.item_master_id || it.item_code_id || "").trim())
      : [];
    setLinkedItems(valid);
    const ids = valid.map((i) => i.id).filter(Boolean);
    setSelectedItemIds(ids);
    const calculatedExWorks = calculateLinkedItemsTotalPrice(valid);
    setForm((prev) =>
      calculateFormulas({
        ...prev,
        ex_works_material_cost: toFixed(calculatedExWorks, 3),
      })
    );
  }, []);

  const executeLcaSave = async (payload) => {
    setSaving(true);
    try {
      const res = lcaId
        ? await updateLcaActualsById(lcaId, payload)
        : await createLcaActuals(payload);

      const savedId = res?.lca_actuals?.id || lcaId;
      setHasUnsavedChanges(false);
      setStatus("Saved successfully!");
      if (!lcaId && savedId) {
        navigate(`/projects/lca/record/${savedId}`, { replace: true });
      }
      return true;
    } catch (err) {
      setStatus(err.message || "Failed to save LCA record.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const handleSave = async (skipDownstreamCheck = false) => {
    if (saving) return false;
    setStatus("");
    if (supplierSectionRef.current?.validateFields) {
      const spCheck = supplierSectionRef.current.validateFields();
      if (!spCheck?.ok) {
        setStatus(spCheck?.message || "Please complete all mandatory Supplier & Purchase fields.");
        return false;
      }
    }

    const totalLca = toNumber(form.total);
    const costFactor = toNumber(form.cost_factor);
    if (advExchangeRequired && toNumber(form.bank_exchange_rate) <= 0) {
      setStatus("Bank Exchange Rate - Advance Payment is required and must be greater than 0 when Advance Payment Value > 0.");
      return false;
    }
    if (balExchangeRequired && toNumber(form.bank_exchange_rate_balance) <= 0) {
      setStatus("Bank Exchange Rate - Balance Payment is required and must be greater than 0 when Balance Payment Value > 0.");
      return false;
    }
    if (linkedItems.length === 0) {
      setStatus("Cannot save an empty LCA. Please add at least one purchase item first.");
      return false;
    }
    if (totalLca <= 0 || costFactor <= 0) {
      setStatus("LCA cost cannot be 0. Please ensure Total LCA (OMR) and Cost Factor are greater than 0 before saving.");
      return false;
    }
    const zeroLcaItems = linkedItems.filter((it) => toNumber(it.unit_price) * costFactor <= 0);
    if (zeroLcaItems.length > 0) {
      setStatus("LCA cost cannot be 0 for linked items. Please ensure every item's Unit Price and Cost Factor are greater than 0.");
      return false;
    }

    setSaving(true);

    try {
      let resolvedVendorDetailId = vendorDetailId;
      let resolvedItemIds = selectedItemIds;
      let resolvedExWorks = form.ex_works_material_cost;

      if (supplierSectionRef.current?.persistAll) {
        const spRes = await supplierSectionRef.current.persistAll();
        if (!spRes?.ok) {
          setStatus(spRes?.message || "Failed to save purchase details and items.");
          return false;
        }
        resolvedVendorDetailId = spRes.vendorDetailId || resolvedVendorDetailId;
        resolvedItemIds = Array.isArray(spRes.itemIds) ? spRes.itemIds : resolvedItemIds;
        if (resolvedVendorDetailId) setVendorDetailId(resolvedVendorDetailId);
        if (Array.isArray(spRes.items)) {
          setLinkedItems(spRes.items);
          setSelectedItemIds(resolvedItemIds);
          resolvedExWorks = toFixed(calculateLinkedItemsTotalPrice(spRes.items), 3);
        }
      }

      const nextForm = calculateFormulas({
        ...form,
        ex_works_material_cost: resolvedExWorks,
      });
      setForm(nextForm);

      const payload = {
        ...nextForm,
        vendor_detail_id: resolvedVendorDetailId,
        item_ids: resolvedItemIds,
        created_by: getSessionUser()?.username || "System",
        apply_downstream_updates: true,
      };

      if (skipDownstreamCheck !== true) {
        try {
          const checkRes = await checkLcaDownstreamImpact({
            ...payload,
            lca_id: lcaId || null,
          });
          if (checkRes?.has_downstream_impact && Array.isArray(checkRes.lce_updates) && checkRes.lce_updates.length > 0) {
            setSaving(false);
            setDownstreamConfirmModal({
              open: true,
              updates: checkRes.lce_updates,
              pendingPayload: payload,
            });
            return false;
          }
        } catch (_chkErr) {
          // Non-blocking check fallback
        }
      }

      return await executeLcaSave(payload);
    } catch (err) {
      setStatus(err.message || "Failed to save LCA record.");
      setSaving(false);
      return false;
    }
  };

  const handleBackToList = () => {
    if (!hasUnsavedChanges) {
      navigate("/projects/lca");
      return;
    }
    setBackConfirmOpen(true);
  };

  const formatLcaId = (id) => `LCA_${String(id).padStart(3, "0")}`;

  return (
    <section className="lca-page-container" onChangeCapture={() => setHasUnsavedChanges(true)}>
      {loading ? (
        <PageLoader label="Loading..." />
      ) : (
        <div
          style={{ width: "100%", display: "flex", flexDirection: "column", alignItems: "center" }}
        >
          <div
            style={{
              width: "91%",
              maxWidth: "1260px",
              minWidth: "720px",
              margin: "0 auto 0.75rem",
              display: "flex",
              justifyContent: "flex-start",
            }}
          >
            <button
              type="button"
              className="crud-add-btn"
              onClick={handleBackToList}
              disabled={saving}
            >
              Back to List
            </button>
          </div>
          {/* ========== CARD 3: Supplier Purchase & Items ========== */}
          <Card className="lca-card lca-card--items mb-3 lca-accordion-card">
            <CardHeader
              className="lca-accordion-header"
              onClick={() => setLinkedItemsOpen((prev) => !prev)}
            >
              <div className="lca-accordion-title">
                <span className="lca-accordion-icon">
                  {linkedItemsOpen ? <BsChevronDown /> : <BsChevronRight />}
                </span>
                <h3>Supplier Purchase Details & Items (Received Goods)</h3>
                {linkedItems.length > 0 && (
                  <span className="vendor-card__badge" style={{ fontSize: "0.75rem", padding: "0.15rem 0.5rem" }}>
                    {linkedItems.length} item{linkedItems.length === 1 ? "" : "s"}
                  </span>
                )}
              </div>
            </CardHeader>
            {linkedItemsOpen && (
              <CardBody>
                <SupplierPurchaseSection
                  ref={supplierSectionRef}
                  initialVendorDetailId={vendorDetailId}
                  stockPurchaseOptions={stockPurchaseOptions}
                  costFactor={form.cost_factor}
                  selectedForeignCurrencyCode={selectedForeignCurrencyCode}
                  currencyOptions={currencyOptions}
                  foreignCurrencyId={form.foreign_currency_id}
                  onForeignCurrencyChange={(val) => handleChange("foreign_currency_id", val)}
                  onItemsChanged={handleSupplierItemsChanged}
                  onPurchaseSynced={({ vendorDetailId: vdId, items, itemIds }) => {
                    if (vdId) setVendorDetailId(vdId);
                    if (Array.isArray(items)) {
                      setLinkedItems(items);
                      const idsToLink = Array.isArray(itemIds) ? itemIds : items.map((i) => i.id).filter(Boolean);
                      setSelectedItemIds(idsToLink);
                      const calculatedExWorks = calculateLinkedItemsTotalPrice(items);
                      setForm((prev) =>
                        calculateFormulas({
                          ...prev,
                          ex_works_material_cost: toFixed(calculatedExWorks, 3),
                        })
                      );
                    }
                  }}
                />
              </CardBody>
            )}
          </Card>

          {/* ========= CARD 1: Add/Edit LCA (Main Form) ========= */}
          {linkedItems.length > 0 && (
          <Card className="lca-card mb-3">
            <CardHeader>
              <h2>Add/Edit LCA</h2>
              {lcaId ? (
                <span className="vendor-card__badge">
                  <BsPencilSquare aria-hidden="true" /> Editing #{lcaId}
                </span>
              ) : null}
            </CardHeader>
            <CardBody>
              <div className="lca-fields-grid">

                {/* Header: LCA Number */}
                <div className="lca-field-pair">
                  <label className="lca-label">LCA Number</label>
                  <div className="lca-input">
                    <input
                      type="text"
                      className="form-control"
                      value={lcaId ? formatLcaId(lcaId) : "Auto-generated"}
                      disabled
                      readOnly
                    />
                  </div>
                </div>

                {/* 1. EX WORKS MATERIAL COST */}
                <div className="lca-field-pair">
                  <label className="lca-label">
                    {withForeignCurrencyLabel("ex_works_material_cost", "EX WORKS MATERIAL COST")}
                  </label>
                  <div className="lca-input">
                    <input
                      type="number"
                      step="any"
                      className="form-control"
                      value={form["ex_works_material_cost"]}
                      disabled={linkedItems.length > 0}
                      readOnly={linkedItems.length > 0}
                      onChange={(e) => handleChange("ex_works_material_cost", e.target.value)}
                    />
                  </div>
                </div>

                {/* 2. PACKING CHARGES */}
                <div className="lca-field-pair">
                  <label className="lca-label">
                    {withForeignCurrencyLabel("packing_charges", "PACKING CHARGES")}
                  </label>
                  <div className="lca-input">
                    <input
                      type="number"
                      step="any"
                      className="form-control"
                      value={form["packing_charges"]}
                      onChange={(e) => handleChange("packing_charges", e.target.value)}
                    />
                  </div>
                </div>

                {/* 3. DOCUMENTATION CHARGES */}
                <div className="lca-field-pair">
                  <label className="lca-label">
                    {withForeignCurrencyLabel("documentation", "DOCUMENTATION CHARGES")}
                  </label>
                  <div className="lca-input">
                    <input
                      type="number"
                      step="any"
                      className="form-control"
                      value={form["documentation"]}
                      onChange={(e) => handleChange("documentation", e.target.value)}
                    />
                  </div>
                </div>

                {/* 4. OTHER CHARGES 1 */}
                <div className="lca-field-pair">
                  <label className="lca-label">
                    {withForeignCurrencyLabel("other_charges_1", "OTHER CHARGES 1")}
                  </label>
                  <div className="lca-input">
                    <div className="lca-charge-control-row">
                      <select
                        className="form-control"
                        value={form["other_charges_1_type"] || ""}
                        onChange={(e) => handleChange("other_charges_1_type", e.target.value)}
                      >
                        <option value="">Select charge type</option>
                        {chargeTypeOptions.map((o) => (
                          <option key={o.id} value={o.name}>
                            {o.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="crud-add-btn lca-btn-add-type"
                        title="Add charge type"
                        onClick={() => handleAddChargeType("other_charges_1_type")}
                      >
                        +
                      </button>
                      <input
                        type="number"
                        step="any"
                        className="form-control"
                        placeholder="Value"
                        value={form["other_charges_1"]}
                        onChange={(e) => handleChange("other_charges_1", e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                {/* 5. OTHER CHARGES 2 */}
                <div className="lca-field-pair">
                  <label className="lca-label">
                    {withForeignCurrencyLabel("other_charges_2", "OTHER CHARGES 2")}
                  </label>
                  <div className="lca-input">
                    <div className="lca-charge-control-row">
                      <select
                        className="form-control"
                        value={form["other_charges_2_type"] || ""}
                        onChange={(e) => handleChange("other_charges_2_type", e.target.value)}
                      >
                        <option value="">Select charge type</option>
                        {chargeTypeOptions.map((o) => (
                          <option key={o.id} value={o.name}>
                            {o.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="crud-add-btn lca-btn-add-type"
                        title="Add charge type"
                        onClick={() => handleAddChargeType("other_charges_2_type")}
                      >
                        +
                      </button>
                      <input
                        type="number"
                        step="any"
                        className="form-control"
                        placeholder="Value"
                        value={form["other_charges_2"]}
                        onChange={(e) => handleChange("other_charges_2", e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                {/* 6. OTHER CHARGES 3 */}
                <div className="lca-field-pair">
                  <label className="lca-label">
                    {withForeignCurrencyLabel("other_charges_3", "OTHER CHARGES 3")}
                  </label>
                  <div className="lca-input">
                    <div className="lca-charge-control-row">
                      <select
                        className="form-control"
                        value={form["other_charges_3_type"] || ""}
                        onChange={(e) => handleChange("other_charges_3_type", e.target.value)}
                      >
                        <option value="">Select charge type</option>
                        {chargeTypeOptions.map((o) => (
                          <option key={o.id} value={o.name}>
                            {o.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="crud-add-btn lca-btn-add-type"
                        title="Add charge type"
                        onClick={() => handleAddChargeType("other_charges_3_type")}
                      >
                        +
                      </button>
                      <input
                        type="number"
                        step="any"
                        className="form-control"
                        placeholder="Value"
                        value={form["other_charges_3"]}
                        onChange={(e) => handleChange("other_charges_3", e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                {/* 7. OTHER CHARGES 4 */}
                <div className="lca-field-pair">
                  <label className="lca-label">
                    {withForeignCurrencyLabel("other_charges_4", "OTHER CHARGES 4")}
                  </label>
                  <div className="lca-input">
                    <div className="lca-charge-control-row">
                      <select
                        className="form-control"
                        value={form["other_charges_4_type"] || ""}
                        onChange={(e) => handleChange("other_charges_4_type", e.target.value)}
                      >
                        <option value="">Select charge type</option>
                        {chargeTypeOptions.map((o) => (
                          <option key={o.id} value={o.name}>
                            {o.name}
                          </option>
                        ))}
                      </select>
                      <button
                        type="button"
                        className="crud-add-btn lca-btn-add-type"
                        title="Add charge type"
                        onClick={() => handleAddChargeType("other_charges_4_type")}
                      >
                        +
                      </button>
                      <input
                        type="number"
                        step="any"
                        className="form-control"
                        placeholder="Value"
                        value={form["other_charges_4"]}
                        onChange={(e) => handleChange("other_charges_4", e.target.value)}
                      />
                    </div>
                  </div>
                </div>

                {/* 8. ADVANCE PAYMENT VALUE (FOREIGN CURRENCY) */}
                <div className="lca-field-pair">
                  <label className="lca-label">
                    {withForeignCurrencyLabel("advance_payment_value", "ADVANCE PAYMENT VALUE")}
                  </label>
                  <div className="lca-input">
                    <input
                      type="number"
                      step="any"
                      className="form-control"
                      value={form["advance_payment_value"]}
                      onChange={(e) => handleChange("advance_payment_value", e.target.value)}
                    />
                  </div>
                </div>

                {/* 9. BANK EXCHANGE RATE - ADVANCE PAYMENT */}
                <div className="lca-field-pair">
                  <label className="lca-label">
                    BANK EXCHANGE RATE - ADVANCE PAYMENT{advExchangeRequired ? <span style={{ color: "#ef4444" }}> *</span> : null}
                  </label>
                  <div className="lca-input">
                    <input
                      type="number"
                      step="any"
                      className={`form-control lca-input--green${advExchangeDisabled ? " lca-input--readonly" : ""}`}
                      value={advExchangeDisabled && !isOmrCurrency ? "0" : form["bank_exchange_rate"]}
                      disabled={advExchangeDisabled}
                      readOnly={advExchangeDisabled}
                      required={advExchangeRequired}
                      onChange={(e) => handleChange("bank_exchange_rate", e.target.value)}
                    />
                  </div>
                </div>

                {/* 10. ADVANCE PAYMENT VALUE (OMR) */}
                <div className="lca-field-pair lca-field-pair--blue">
                  <label className="lca-label">ADVANCE PAYMENT VALUE (OMR)</label>
                  <div className="lca-input">
                    <input
                      type="number"
                      className="form-control"
                      value={form["advance_payment_value_omr"]}
                      disabled
                      readOnly
                    />
                  </div>
                </div>

                {/* 11. BALANCE PAYMENT VALUE (FOREIGN CURRENCY) */}
                <div className="lca-field-pair">
                  <label className="lca-label">
                    {withForeignCurrencyLabel("balance_payment_value", "BALANCE PAYMENT VALUE")}
                  </label>
                  <div className="lca-input">
                    <input
                      type="number"
                      step="any"
                      className="form-control"
                      value={form["balance_payment_value"]}
                      disabled
                      readOnly
                    />
                  </div>
                </div>

                {/* 12. BANK EXCHANGE RATE - BALANCE PAYMENT */}
                <div className="lca-field-pair">
                  <label className="lca-label">
                    BANK EXCHANGE RATE - BALANCE PAYMENT{balExchangeRequired ? <span style={{ color: "#ef4444" }}> *</span> : null}
                  </label>
                  <div className="lca-input">
                    <input
                      type="number"
                      step="any"
                      className={`form-control lca-input--green${balExchangeDisabled ? " lca-input--readonly" : ""}`}
                      value={balExchangeDisabled && !isOmrCurrency ? "0" : form["bank_exchange_rate_balance"]}
                      disabled={balExchangeDisabled}
                      readOnly={balExchangeDisabled}
                      required={balExchangeRequired}
                      onChange={(e) => handleChange("bank_exchange_rate_balance", e.target.value)}
                    />
                  </div>
                </div>

                {/* 13. BALANCE PAYMENT VALUE (OMR) */}
                <div className="lca-field-pair lca-field-pair--blue">
                  <label className="lca-label">BALANCE PAYMENT VALUE (OMR)</label>
                  <div className="lca-input">
                    <input
                      type="number"
                      className="form-control"
                      value={form["balance_payment_value_omr"]}
                      disabled
                      readOnly
                    />
                  </div>
                </div>

                {/* 14. TOTAL SUPPLIER PRICE (OMR) */}
                <div className="lca-field-pair lca-field-pair--dark">
                  <label className="lca-label">TOTAL SUPPLIER PRICE (OMR)</label>
                  <div className="lca-input">
                    <input
                      type="number"
                      className="form-control"
                      value={form["total_supplier_price_omr"]}
                      disabled
                      readOnly
                    />
                  </div>
                </div>

                {/* 15. BANK CHARGE - ADVANCE PAYMENT */}
                <div className="lca-field-pair">
                  <label className="lca-label">BANK CHARGE - ADVANCE PAYMENT</label>
                  <div className="lca-input">
                    <input
                      type="number"
                      step="0.001"
                      className={`form-control${advExchangeDisabled ? " lca-input--readonly" : ""}`}
                      value={advExchangeDisabled ? "0" : form["bank_muscat_charge_advance_payment"]}
                      disabled={advExchangeDisabled}
                      readOnly={advExchangeDisabled}
                      onChange={(e) => handleChange("bank_muscat_charge_advance_payment", e.target.value)}
                    />
                  </div>
                </div>

                {/* 16. BANK CHARGE - BALANCE PAYMENT */}
                <div className="lca-field-pair">
                  <label className="lca-label">BANK CHARGE - BALANCE PAYMENT</label>
                  <div className="lca-input">
                    <input
                      type="number"
                      step="0.001"
                      className={`form-control${balExchangeDisabled ? " lca-input--readonly" : ""}`}
                      value={balExchangeDisabled ? "0" : form["bank_muscat_charge_balance_payment"]}
                      disabled={balExchangeDisabled}
                      readOnly={balExchangeDisabled}
                      onChange={(e) => handleChange("bank_muscat_charge_balance_payment", e.target.value)}
                    />
                  </div>
                </div>

                {/* 17. FREIGHT CHARGE */}
                <div className="lca-field-pair">
                  <label className="lca-label">FREIGHT CHARGE</label>
                  <div className="lca-input">
                    <input
                      type="number"
                      step="0.001"
                      className="form-control lca-input--red"
                      value={form["freight_charge"]}
                      onChange={(e) => handleChange("freight_charge", e.target.value)}
                    />
                  </div>
                </div>

                {/* 18. CUSTOMS DUTY (OMR) */}
                <div className="lca-field-pair">
                  <label className="lca-label">CUSTOMS DUTY (OMR)</label>
                  <div className="lca-input">
                    <input
                      type="number"
                      step="0.001"
                      className={`form-control lca-input--red${isOmrCurrency ? " lca-input--readonly" : ""}`}
                      value={form["customs_duty_omr"]}
                      disabled={isOmrCurrency}
                      readOnly={isOmrCurrency}
                      onChange={(e) => handleChange("customs_duty_omr", e.target.value)}
                    />
                  </div>
                </div>

                {/* 19. OMAN CUSTOMS BOE CHARGE (OMR) */}
                <div className="lca-field-pair">
                  <label className="lca-label">OMAN CUSTOMS BOE CHARGE (OMR)</label>
                  <div className="lca-input">
                    <input
                      type="number"
                      step="0.001"
                      className={`form-control${isOmrCurrency ? " lca-input--readonly" : ""}`}
                      value={form["oman_customs_boe_charge_omr"]}
                      disabled={isOmrCurrency}
                      readOnly={isOmrCurrency}
                      onChange={(e) => handleChange("oman_customs_boe_charge_omr", e.target.value)}
                    />
                  </div>
                </div>

                {/* 20. ROP CUSTOMS INSPECTION CHARGE */}
                <div className="lca-field-pair">
                  <label className="lca-label">ROP CUSTOMS INSPECTION CHARGE</label>
                  <div className="lca-input">
                    <input
                      type="number"
                      step="0.001"
                      className={`form-control lca-input--green${isOmrCurrency ? " lca-input--readonly" : ""}`}
                      value={form["rop_customs_inspection_charge"]}
                      disabled={isOmrCurrency}
                      readOnly={isOmrCurrency}
                      onChange={(e) => handleChange("rop_customs_inspection_charge", e.target.value)}
                    />
                  </div>
                </div>

                {/* 21. UNLOADING CHARGE @ MUSCAT STORES (1) */}
                <div className="lca-field-pair">
                  <label className="lca-label">UNLOADING CHARGE @ MUSCAT STORES (1)</label>
                  <div className="lca-input">
                    <input
                      type="number"
                      step="0.001"
                      className="form-control"
                      value={form["unloading_charge_muscat_stores_1"]}
                      onChange={(e) => handleChange("unloading_charge_muscat_stores_1", e.target.value)}
                    />
                  </div>
                </div>

                {/* 22. UNLOADING CHARGE @ MUSCAT STORES (2) */}
                <div className="lca-field-pair">
                  <label className="lca-label">UNLOADING CHARGE @ MUSCAT STORES (2)</label>
                  <div className="lca-input">
                    <input
                      type="number"
                      step="0.001"
                      className="form-control"
                      value={form["unloading_charge_muscat_stores_2"]}
                      onChange={(e) => handleChange("unloading_charge_muscat_stores_2", e.target.value)}
                    />
                  </div>
                </div>

                {/* 23. LOADING CHARGE @ MUSCAT STORES AT THE TIME OF CUSTOMER DELIVERY */}
                <div className="lca-field-pair">
                  <label className="lca-label">
                    LOADING CHARGE @ MUSCAT STORES AT THE TIME OF CUSTOMER DELIVERY
                  </label>
                  <div className="lca-input">
                    <input
                      type="number"
                      step="0.001"
                      className="form-control"
                      value={form["loading_charge_muscat_stores_delivery"]}
                      onChange={(e) => handleChange("loading_charge_muscat_stores_delivery", e.target.value)}
                    />
                  </div>
                </div>

                {/* Summary Totals */}
                <div className="lca-field-pair lca-field-pair--dark mt-3">
                  <label className="lca-label">TOTAL (OMR)</label>
                  <div className="lca-input">
                    <input
                      type="number"
                      className="form-control"
                      value={form["total"]}
                      disabled
                      readOnly
                    />
                  </div>
                </div>

                <div className="lca-field-pair lca-field-pair--dark">
                  <label className="lca-label">COST FACTOR</label>
                  <div className="lca-input">
                    <input
                      type="number"
                      className="form-control"
                      value={form["cost_factor"]}
                      disabled
                      readOnly
                    />
                  </div>
                </div>

              </div>{/* /lca-fields-grid */}
            </CardBody>
          </Card>
          )}

          {/* ========== Bottom Page Actions ========== */}
          <div className="lca-page-actions" style={{ alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
            {status ? (
              <span
                className={`users-status ${status.includes("success")
                  ? "users-status--success"
                  : "users-status--error"
                  }`}
                style={{ margin: 0, flex: "1 1 260px" }}
              >
                {status}
              </span>
            ) : null}
            {linkedItems.length > 0 && (
              <button
                type="button"
                className="crud-add-btn"
                onClick={handleSave}
                disabled={saving || loading}
              >
                <BsPlusCircleFill aria-hidden="true" />
                <span>{saving ? "Saving..." : "Save LCA Details"}</span>
              </button>
            )}
            <button
              type="button"
              className="modal-btn modal-btn--cancel"
              onClick={handleBackToList}
            >
              Back to List
            </button>
          </div>
        </div>
      )}

      {/* ------------------- Selection Modal ------------------- */}
      {modalOpen ? (
        <PurchaseItemModal
          items={modalItems}
          initialSelected={selectedItemIds}
          currentLcaId={lcaId}
          selectedForeignCurrencyCode={selectedForeignCurrencyCode}
          onConfirm={handleModalConfirm}
          onClose={() => setModalOpen(false)}
        />
      ) : null}

      <ConfirmPopupModal
        open={downstreamConfirmModal.open}
        title="Downstream LCE, Item Master & WIP Project Impact"
        type="warning"
        maxWidth="760px"
        confirmLabel={saving ? "Saving..." : "Confirm & Save LCA"}
        cancelLabel="Cancel"
        confirmDisabled={saving}
        cancelDisabled={saving}
        onConfirm={async () => {
          const pending = downstreamConfirmModal.pendingPayload;
          setDownstreamConfirmModal({ open: false, updates: [], pendingPayload: null });
          if (pending) {
            await executeLcaSave(pending);
          }
        }}
        onCancel={() => {
          setDownstreamConfirmModal({ open: false, updates: [], pendingPayload: null });
        }}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          <p style={{ margin: 0, fontSize: "0.9rem", color: "#334155", lineHeight: 1.5 }}>
            The new unit LCA cost in OMR is higher than the existing unit max LCE cost in OMR. Saving this LCA will revise the{" "}
            <strong>LCE cost</strong> and impact downstream activities up to{" "}
            <strong>Open / Work In Progress (WIP) Project Quotations</strong>:
          </p>
          <ul
            style={{
              margin: 0,
              paddingLeft: "1.25rem",
              fontSize: "0.84rem",
              color: "#9a3412",
              lineHeight: 1.6,
              maxHeight: "40vh",
              overflowY: "auto",
            }}
          >
            {(downstreamConfirmModal.updates || []).map((u, idx) => (
              <li key={`${u.item_code}-${u.lce_id}-${idx}`} style={{ marginBottom: "0.45rem" }}>
                <strong>{u.item_code}</strong> ({u.item_name}) in <strong>{u.lce_code}</strong>:
                {u.unit_lca_cost_omr ? (
                  <div>
                    Unit LCA Cost (OMR): <strong>{u.unit_lca_cost_omr}</strong> vs Existing Max LCE Cost (OMR):{" "}
                    <strong>{u.existing_max_lce_cost}</strong>
                  </div>
                ) : null}
                <div>
                  Actual Cost: {u.old_actual_cost} &rarr; <strong>{u.new_actual_cost}</strong> | LCE Cost:{" "}
                  {u.old_lce_cost} &rarr; <strong>{u.new_lce_cost}</strong>
                  {u.will_update_master ? (
                    <span>
                      {" "}
                      | Item Master LCE: {u.current_master_lce_cost} &rarr; <strong>{u.new_lce_cost}</strong>
                    </span>
                  ) : null}
                </div>
                {Array.isArray(u.wip_projects) && u.wip_projects.length > 0 ? (
                  <div style={{ color: "#b91c1c", fontSize: "0.8rem" }}>
                    WIP Projects Affected:{" "}
                    {u.wip_projects.map((p) => `${p.project_code} (${p.stage})`).join(", ")}
                  </div>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      </ConfirmPopupModal>

      <AddChargeTypeModal
        open={chargeTypeModal.open}
        saving={chargeTypeModal.saving}
        onClose={() => setChargeTypeModal({ open: false, fieldKey: null, saving: false })}
        onSubmit={handleChargeTypeModalSubmit}
      />

      <ConfirmPopupModal
        open={backConfirmOpen}
        title="Unsaved Changes"
        type="warning"
        message="You have unsaved changes. Do you want to save this LCA record before going back to the list?"
        confirmLabel={saving ? "Saving..." : "Yes"}
        cancelLabel="No"
        confirmDisabled={saving}
        cancelDisabled={saving}
        onConfirm={async () => {
          const ok = await handleSave();
          setBackConfirmOpen(false);
          if (ok) {
            navigate("/projects/lca");
          }
        }}
        onCancel={() => {
          setBackConfirmOpen(false);
          navigate("/projects/lca");
        }}
      />
    </section>
  );
}

export default LCAAddPage;

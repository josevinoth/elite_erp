import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import Select from "react-select";
import {
  BsChevronDown,
  BsChevronRight,
  BsEyeFill,
  BsInfoCircle,
  BsPencilSquare,
  BsPlusCircleFill,
  BsTrashFill,
} from "react-icons/bs";
import {
  checkLceItemUsage,
  createLceChargeTypeOption,
  createLceEstimate,
  deleteLceItem,
  getLceEstimateById,
  getLceItemsCostDetails,
  getLcePurchaseHistory,
  listLabFurnitureItems,
  listLceEstimateMeta,
  updateLceEstimateById,
} from "../services/crudApi";
import { getSessionUser } from "../services/sessionUser";
import { Card, CardHeader, CardBody } from "../components/Card";
import ConfirmPopupModal from "../components/ConfirmPopupModal";
import AlertMessage from "../components/AlertMessage";
import "../styles/LCEAddPage.css";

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
  ["bank_muscat_charge_advance_payment", "Bank Muscat Charge - Advance Payment"],
  ["bank_muscat_charge_balance_payment", "Bank Muscat Charge - Balance Payment"],
  ["freight_charge", "Freight Charge"],
  ["customs_duty_omr", "Customs Duty (OMR)"],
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

const DEFAULT_FORM = Object.fromEntries(
  [...EDITABLE_FIELDS, ...FORMULA_FIELDS].map(([k]) => [k, "0"])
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

const toFixed = (value, digits = 2) =>
  String(Math.round((value + Number.EPSILON) * 10 ** digits) / 10 ** digits);

const getRowActualCost = (item) =>
  toNumber(item?.actual_cost) ||
  toNumber(item?.max_cost) ||
  toNumber(item?.min_cost);

const getRowQuantity = (item) => {
  const q = item?.quantity;
  if (q === "" || q === null || q === undefined) return 1;
  return toNumber(q);
};

const getRowTotalCost = (item) =>
  getRowActualCost(item) * getRowQuantity(item);

const calculateItemsTotalPrice = (items = []) =>
  toFixed(
    items.reduce((sum, item) => sum + getRowTotalCost(item), 0),
    2
  );

const applyItemsToForm = (values, items = [], settlements = []) => {
  const nextValues =
    Array.isArray(items) && items.length > 0
      ? { ...values, ex_works_material_cost: calculateItemsTotalPrice(items) }
      : values;
  return applyFormulas(nextValues, settlements);
};

const calculateLinkedItemsTotalPrice = calculateItemsTotalPrice;
const applyLinkedItemsToForm = applyItemsToForm;

const emptySettlementRow = (rowId, foreignCurrencyId = "") => ({
  rowId,
  settlement_date: "",
  foreign_currency_id: foreignCurrencyId,
  payment_amount: "0",
  factor: "0",
  amount: "0",
});

const mapSettlementRows = (rows, fallbackCurrencyId = "", prevSettlements = []) => {
  const mapped = (Array.isArray(rows) ? rows : []).map((row, index) => {
    const rowId = Number(row?.id) || index + 1;
    const prev = prevSettlements.find(
      (p) => Number(p?.rowId) === rowId || Number(p?.id) === rowId
    );
    let paymentAmount = row?.payment_amount;
    if (paymentAmount === undefined || paymentAmount === null) {
      paymentAmount = prev ? prev.payment_amount : "0";
    }
    let factor = row?.factor;
    if (factor === undefined || factor === null) {
      factor = prev ? prev.factor : "0";
    }
    return {
      rowId,
      settlement_date: String(row?.settlement_date || prev?.settlement_date || ""),
      foreign_currency_id: String(
        row?.foreign_currency_id || fallbackCurrencyId || prev?.foreign_currency_id || ""
      ),
      payment_amount: String(paymentAmount),
      factor: String(factor),
      amount: String(toNumber(paymentAmount) * toNumber(factor)),
    };
  });
  return mapped.length ? mapped : [emptySettlementRow(1, fallbackCurrencyId)];
};

function applyFormulas(values, settlementRowsWithValue = []) {
  const next = { ...values };

  const totalSupplierPrice =
    toNumber(next.ex_works_material_cost) +
    toNumber(next.packing_charges) +
    toNumber(next.documentation) +
    toNumber(next.other_charges_1) +
    toNumber(next.other_charges_2) +
    toNumber(next.other_charges_3) +
    toNumber(next.other_charges_4);

  let advancePayment = toNumber(next.advance_payment_value);
  let advExchangeRate = toNumber(next.bank_exchange_rate);

  // If settlement rows exist with values, allow syncing
  if (
    settlementRowsWithValue &&
    settlementRowsWithValue.some(
      (r) => toNumber(r.payment_amount) > 0 || toNumber(r.factor) > 0
    )
  ) {
    const sumAmt = settlementRowsWithValue.reduce(
      (sum, row) => sum + toNumber(row.payment_amount || 0),
      0
    );
    if (sumAmt > 0 && (!next.advance_payment_value || next.advance_payment_value === "0")) {
      advancePayment = sumAmt;
      next.advance_payment_value = toFixed(advancePayment, 2);
    }
    const firstFactorRow = settlementRowsWithValue.find((r) => toNumber(r.factor) > 0);
    if (firstFactorRow && (!next.bank_exchange_rate || next.bank_exchange_rate === "0")) {
      advExchangeRate = toNumber(firstFactorRow.factor);
      next.bank_exchange_rate = String(firstFactorRow.factor);
    }
  }

  const advancePaymentOMR = advancePayment * advExchangeRate;
  const balancePayment = Math.max(0, totalSupplierPrice - advancePayment);
  const balExchangeRate = toNumber(next.bank_exchange_rate_balance);
  const balancePaymentOMR = balancePayment * balExchangeRate;
  const totalSupplierPriceOMR = advancePaymentOMR + balancePaymentOMR;

  next.total_supplier_price = toFixed(totalSupplierPrice, 2);
  next.advance_payment_value = toFixed(advancePayment, 2);
  next.advance_payment_value_omr = toFixed(advancePaymentOMR, 3);
  next.balance_payment_value = toFixed(balancePayment, 2);
  next.balance_payment_value_omr = toFixed(balancePaymentOMR, 3);
  next.total_supplier_price_omr = toFixed(totalSupplierPriceOMR, 3);

  next.total = toFixed(
    totalSupplierPriceOMR +
      toNumber(next.bank_muscat_charge_advance_payment) +
      toNumber(next.bank_muscat_charge_balance_payment) +
      toNumber(next.freight_charge) +
      toNumber(next.customs_duty_omr) +
      toNumber(next.oman_customs_boe_charge_omr) +
      toNumber(next.rop_customs_inspection_charge) +
      toNumber(next.unloading_charge_muscat_stores_1) +
      toNumber(next.unloading_charge_muscat_stores_2) +
      toNumber(next.loading_charge_muscat_stores_delivery),
    3
  );

  const exWorks = toNumber(next.ex_works_material_cost);
  next.cost_factor = toFixed(
    exWorks > 0 ? toNumber(next.total) / exWorks : 0,
    4
  );

  return next;
}

function PurchaseHistoryModal({ itemCode, itemName, itemCategory, onClose }) {
  const [loading, setLoading] = useState(true);
  const [purchases, setPurchases] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;
    const fetchHistory = async () => {
      setLoading(true);
      setError("");
      try {
        const data = await getLcePurchaseHistory(itemCode);
        if (alive) {
          setPurchases(Array.isArray(data?.purchases) ? data.purchases : []);
        }
      } catch (err) {
        if (alive) {
          setError(err.message || "Failed to load purchase history.");
        }
      } finally {
        if (alive) setLoading(false);
      }
    };
    if (itemCode) {
      fetchHistory();
    }
    return () => {
      alive = false;
    };
  }, [itemCode]);

  return (
    <div className="modal-overlay" onClick={onClose}>
      <div
        className="costing-modal-card"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: "1000px", width: "95%" }}
      >
        <div className="costing-modal-card__header">
          <div>
            <h3 className="costing-modal-card__title" style={{ margin: 0 }}>
              Purchase History &mdash; {itemCode}
            </h3>
            <span style={{ fontSize: "0.85rem", color: "#64748b" }}>
              {itemName} {itemCategory ? `| Category: ${itemCategory}` : ""}
            </span>
          </div>
          <button
            type="button"
            className="costing-modal-card__close"
            onClick={onClose}
            aria-label="Close"
            style={{
              fontSize: "1.5rem",
              background: "none",
              border: "none",
              cursor: "pointer",
              color: "#64748b",
            }}
          >
            &times;
          </button>
        </div>

        <div style={{ padding: "1rem" }}>
          {loading ? (
            <div style={{ textAlign: "center", padding: "2rem", color: "#64748b" }}>
              Loading purchase history...
            </div>
          ) : error ? (
            <div className="costing-status-text costing-status-text--error" style={{ color: "#dc2626" }}>
              {error}
            </div>
          ) : purchases.length === 0 ? (
            <div style={{ textAlign: "center", padding: "2rem", color: "#64748b" }}>
              No historic purchases found for item code <strong>{itemCode}</strong>.
            </div>
          ) : (
            <div className="card-table-wrap">
              <table className="users-table">
                <thead>
                  <tr>
                    <th>Item Category</th>
                    <th>Item Name</th>
                    <th>Item Code</th>
                    <th>Supplier Name</th>
                    <th>Cost</th>
                    <th>Purchase No.</th>
                    <th>Invoice No.</th>
                    <th>GRN No.</th>
                    <th>Date</th>
                  </tr>
                </thead>
                <tbody>
                  {purchases.map((p, idx) => (
                    <tr key={idx}>
                      <td>{p.item_category || itemCategory || "-"}</td>
                      <td>{p.item_name || itemName || "-"}</td>
                      <td><strong>{p.item_code || itemCode}</strong></td>
                      <td>{p.supplier_name || p.vendor_name || "-"}</td>
                      <td>
                        <strong style={{ color: "#0f766e" }}>{p.cost}</strong>
                      </td>
                      <td>{p.purchase_number || "-"}</td>
                      <td>{p.invoice_number || "-"}</td>
                      <td>{p.grn_number || "-"}</td>
                      <td>{p.date || "-"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div
          className="costing-modal-card__footer"
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            padding: "0.75rem 1rem",
            borderTop: "1px solid #e2e8f0",
          }}
        >
          <span style={{ fontSize: "0.85rem", color: "#64748b" }}>
            Total purchases: <strong>{purchases.length}</strong>
          </span>
          <button
            type="button"
            className="crud-add-btn crud-add-btn--neutral"
            onClick={onClose}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

/* ------------------- Main LCE Add / Edit Page ------------------- */
function LCEAddPage() {
  const { lceId } = useParams();
  const navigate = useNavigate();
  const currentUser = useMemo(() => getSessionUser(), []);
  const isAddMode = !lceId;

  const [form, setForm] = useState(DEFAULT_FORM);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const [chargeTypeOptions, setChargeTypeOptions] = useState([]);
  const [currencyOptions, setCurrencyOptions] = useState([]);
  const [itemMasterOptions, setItemMasterOptions] = useState([]);

  const [items, setItems] = useState([]);
  const [nextItemRowId, setNextItemRowId] = useState(1);
  const [selectedItemCodeKeys, setSelectedItemCodeKeys] = useState([]);
  const [historyModalItem, setHistoryModalItem] = useState(null);
  const [itemSearchText, setItemSearchText] = useState("");

  const [deleteModal, setDeleteModal] = useState({
    open: false,
    checking: false,
    deleting: false,
    row: null,
    canDelete: true,
    wipProjects: [],
    errorMessage: "",
  });

  const [settlementDeleteModal, setSettlementDeleteModal] = useState({
    open: false,
    row: null,
  });

  const [addItemModal, setAddItemModal] = useState({
    open: false,
    selectedItemId: "",
    quantity: "1",
    actualCost: "0",
    error: "",
  });

  const [belowMaxCostModal, setBelowMaxCostModal] = useState({
    open: false,
    rows: [],
  });

  const [balanceSettlements, setBalanceSettlements] = useState([emptySettlementRow(1)]);
  const [nextSettlementRowId, setNextSettlementRowId] = useState(2);

  // Accordion section states (default closed)
  const [paymentHistoryOpen, setPaymentHistoryOpen] = useState(false);
  const [itemsAccordionOpen, setItemsAccordionOpen] = useState(false);

  // Column filters & sort for Linked Item Codes table
  const [itemFilters, setItemFilters] = useState({
    item_code: "",
    min_cost: "",
    max_cost: "",
    actual_cost: "",
    quantity: "",
    total_cost: "",
    lce_cost: "",
  });
  const [itemSort, setItemSort] = useState({
    key: "",
    direction: "asc",
  });

  const handleItemSort = (key) => {
    setItemSort((prev) => ({
      key,
      direction: prev.key === key && prev.direction === "asc" ? "desc" : "asc",
    }));
  };

  const handleItemFilterChange = (key, value) => {
    setItemFilters((prev) => ({ ...prev, [key]: value }));
  };

  useEffect(() => {
    let alive = true;
    setLoading(true);
    setStatus("");

    const resolveAndLoad = async () => {
      try {
        const metaData = await listLceEstimateMeta(lceId);
        if (!alive) return;

        const metaChargeTypes = Array.isArray(metaData?.charge_types)
          ? metaData.charge_types
          : [];
        const EXCLUDED = [
          "OTHER CHARGES 1",
          "OTHER CHARGES 2",
          "OTHER CHARGES 3",
          "OTHER CHARGES 4",
        ];
        const defaultChargeTypes = [
          "EMPTY CONTAINER WEIGHING CHARGE",
          "CONTAINER LOADING FEE",
          "LOADED CONTAINER WEIGHING CHARGE",
        ];
        const mergedChargeTypes = [
          ...new Set([
            ...metaChargeTypes.map((r) => r.name),
            ...defaultChargeTypes,
          ]),
        ].filter((name) => !EXCLUDED.includes(name.toUpperCase()));
        setChargeTypeOptions(
          mergedChargeTypes.map((name) => ({ value: name, label: name }))
        );

        const currencies = Array.isArray(metaData?.currencies)
          ? metaData.currencies
          : [];
        setCurrencyOptions(
          currencies.map((row) => ({
            value: String(row.id),
            label: row.label || `${row.country_name} - ${row.currency_code}`,
            currencyCode: String(row.currency_code || "").trim().toUpperCase(),
          }))
        );

        let itemOptions = Array.isArray(metaData?.item_master_options)
          ? metaData.item_master_options
          : [];
        if (itemOptions.length === 0) {
          try {
            const itemsRes = await listLabFurnitureItems();
            const rawList = Array.isArray(itemsRes) ? itemsRes : (itemsRes?.items || []);
            itemOptions = rawList.map((row) => ({
              id: row.id,
              item_code: row.item_code,
              item_name: row.item_name,
              item_category: row.item_category_name || (row.item_category?.name || ""),
              label: `${row.item_code} - ${row.item_name}`,
              linked_lce_id: null,
            }));
          } catch (e) {
            console.error("Failed to load item options fallback:", e);
          }
        }
        setItemMasterOptions(
          itemOptions.map((row) => ({
            value: String(row.id),
            item_code: row.item_code,
            item_name: row.item_name,
            item_category: row.item_category || "",
            label: row.label || `${row.item_code} - ${row.item_name}`,
            linked_lce_id: row.linked_lce_id || null,
          }))
        );
      } catch (metaErr) {
        console.error("Failed to load LCE meta:", metaErr);
      }

      if (!lceId) {
        setForm(applyFormulas({ ...DEFAULT_FORM }));
        setBalanceSettlements([emptySettlementRow(1)]);
        setNextSettlementRowId(2);
        setLoading(false);
        return;
      }

      try {
        const recordData = await getLceEstimateById(lceId);
        if (!alive) return;

        const estimate = recordData?.lce_estimate || {};
        const merged = { ...DEFAULT_FORM };
        [...EDITABLE_FIELDS, ...FORMULA_FIELDS].forEach(([key]) => {
          merged[key] = String(estimate[key] ?? merged[key]);
        });
        EXTRA_FIELDS.forEach((key) => {
          merged[key] = String(estimate[key] ?? merged[key] ?? "");
        });

        let loadedItems = [];
        if (Array.isArray(estimate.items) && estimate.items.length > 0) {
          loadedItems = estimate.items.map((it, idx) => ({
            rowId: Number(it.id) || idx + 1,
            item_code_id: String(it.item_code_id || it.id || ""),
            item_code: it.item_code || "",
            item_name: it.item_name || "",
            item_category: it.item_category || "",
            min_cost: String(it.min_cost ?? "0"),
            max_cost: String(it.max_cost ?? "0"),
            actual_cost: String(it.actual_cost ?? it.max_cost ?? "0"),
            quantity: String(it.quantity ?? "1"),
            total_cost: String(it.total_cost ?? toFixed(getRowTotalCost({ ...it, quantity: it.quantity ?? "1" }), 2)),
            lce_cost: String(it.lce_cost ?? "0"),
          }));
        } else if (estimate.item_code_id || estimate.item_code) {
          loadedItems = [
            {
              rowId: 1,
              item_code_id: String(estimate.item_code_id || ""),
              item_code: estimate.item_code || "",
              item_name: estimate.item_name || "",
              item_category: estimate.item_category || "",
              min_cost: String(estimate.min_cost ?? "0"),
              max_cost: String(estimate.max_cost ?? "0"),
              actual_cost: String(estimate.actual_cost ?? estimate.max_cost ?? "0"),
              quantity: String(estimate.quantity ?? "1"),
              total_cost: String(estimate.total_cost ?? toFixed(getRowTotalCost({ ...estimate, quantity: estimate.quantity ?? "1" }), 2)),
              lce_cost: String(estimate.lce_cost ?? "0"),
            },
          ];
        }
        setItems(loadedItems);
        setNextItemRowId(
          (loadedItems.reduce((max, row) => Math.max(max, Number(row.rowId) || 0), 0) || 0) + 1
        );
        if (loadedItems.length > 0) {
          setItemsAccordionOpen(true);
        }

        const settlementRows = mapSettlementRows(
          estimate.balance_settlements,
          merged.foreign_currency_id || ""
        );
        setBalanceSettlements(settlementRows);
        setForm(() =>
          applyFormulas(
            merged,
            settlementRows
          )
        );
        setNextSettlementRowId(
          (settlementRows.reduce(
            (max, row) => Math.max(max, Number(row.rowId) || 0),
            0
          ) || 0) + 1
        );
      } catch (err) {
        if (!alive) return;
        setStatus(err.message || "Failed to load LCE details.");
      } finally {
        if (alive) setLoading(false);
      }
    };

    resolveAndLoad();

    return () => {
      alive = false;
    };
  }, [lceId]);

  useEffect(() => {
    if (!lceId && items.length === 0) return;
    setForm((prevForm) =>
      applyFormulas(
        applyItemsToForm(prevForm, items),
        balanceSettlements
      )
    );
  }, [lceId, items, balanceSettlements]);

  const handleChange = (key, value) =>
    setForm((prev) =>
      applyItemsToForm({ ...prev, [key]: value }, items, balanceSettlements)
    );

  const handleChargeTypeAdd = async (typeKey) => {
    const raw = window.prompt("Enter new charge type");
    const value = String(raw || "").trim();
    if (!value) return;
    if (
      chargeTypeOptions.some(
        (o) => o.value.toLowerCase() === value.toLowerCase()
      )
    ) {
      window.alert("Charge type already exists.");
      return;
    }
    try {
      const data = await createLceChargeTypeOption(value);
      const created = data?.charge_type?.name || value;
      setChargeTypeOptions((prev) => [...prev, { value: created, label: created }]);
      setForm((prev) => ({ ...prev, [typeKey]: created }));
    } catch (error) {
      setStatus(error?.message || "Failed to add charge type.");
    }
  };

  const handleAddItemRow = () => {
    setAddItemModal({
      open: true,
      selectedItemId: "",
      quantity: "1",
      actualCost: "0",
      error: "",
    });
  };

  const addItemSelectOptions = useMemo(
    () =>
      itemMasterOptions.map((o) => {
        const isLinkedOther = Boolean(
          o.linked_lce_id && String(o.linked_lce_id) !== String(lceId || "")
        );
        const isAlreadyInTable = items.some(
          (it) =>
            (it.item_code_id && String(it.item_code_id) === String(o.value)) ||
            (it.item_code &&
              o.item_code &&
              it.item_code.trim().toUpperCase() === o.item_code.trim().toUpperCase())
        );
        const baseLabel = `${o.item_code || ""}${o.item_category ? ` _ ${o.item_category}` : ""}${o.item_name ? ` _ ${o.item_name}` : ""}`;
        const statusTag = isLinkedOther
          ? ` [Linked in LCE #${o.linked_lce_id}]`
          : isAlreadyInTable
          ? " [Already added]"
          : "";
        return {
          ...o,
          label: `${baseLabel}${statusTag}`,
          isLinkedOther,
          isAlreadyInTable,
        };
      }),
    [itemMasterOptions, items, lceId]
  );

  const validateManualItemSelection = (selectedId) => {
    if (!selectedId) return "Please select an item code.";
    const master = itemMasterOptions.find(
      (o) => String(o.value) === String(selectedId)
    );
    if (!master) return "Selected item code was not found.";

    const isAlreadyInTable = items.some(
      (it) =>
        (it.item_code_id && String(it.item_code_id) === String(master.value)) ||
        (it.item_code &&
          master.item_code &&
          it.item_code.trim().toUpperCase() === master.item_code.trim().toUpperCase())
    );
    if (isAlreadyInTable) {
      return `Duplicate item "${master.item_code}" — this item code is already added in this LCE.`;
    }

    if (
      master.linked_lce_id &&
      String(master.linked_lce_id) !== String(lceId || "")
    ) {
      return `Item "${master.item_code}" is already linked to LCE #${master.linked_lce_id}. An item code can only be linked to one LCE.`;
    }

    return "";
  };

  const handleConfirmAddItemRow = async () => {
    const errMsg = validateManualItemSelection(addItemModal.selectedItemId);
    if (errMsg) {
      setAddItemModal((prev) => ({ ...prev, error: errMsg }));
      return;
    }

    const master = itemMasterOptions.find(
      (o) => String(o.value) === String(addItemModal.selectedItemId)
    );
    const qtyStr =
      String(addItemModal.quantity ?? "").trim() === ""
        ? "1"
        : String(addItemModal.quantity);
    const qtyVal = toNumber(qtyStr);
    const actualVal = toNumber(addItemModal.actualCost);
    const totalCostStr = toFixed(qtyVal * actualVal, 2);

    let minCostStr = "0.00";
    let maxCostStr = "0.00";
    try {
      const data = await getLceItemsCostDetails([master.value]);
      const fetched =
        Array.isArray(data?.items) && data.items.length ? data.items[0] : null;
      if (fetched) {
        minCostStr = String(fetched.min_cost ?? "0.00");
        maxCostStr = String(fetched.max_cost ?? "0.00");
      }
    } catch {
      // Fallback to 0.00 if purchase lookup fails
    }

    setItems((prev) => [
      ...prev,
      {
        rowId: nextItemRowId,
        item_code_id: master.value,
        item_code: master.item_code,
        item_name: master.item_name,
        item_category: master.item_category || "",
        min_cost: minCostStr,
        max_cost: maxCostStr,
        actual_cost: toFixed(actualVal, 2),
        quantity: qtyStr,
        total_cost: totalCostStr,
        lce_cost: toFixed(actualVal * toNumber(form.cost_factor), 2),
      },
    ]);
    setNextItemRowId((prev) => prev + 1);
    setItemsAccordionOpen(true);
    setAddItemModal({
      open: false,
      selectedItemId: "",
      quantity: "1",
      actualCost: "0",
      error: "",
    });
  };

  const handleRequestDeleteItem = async (rowItem) => {
    const itemCode = rowItem.item_code || "";
    const itemCodeId = rowItem.item_code_id || "";

    setDeleteModal({
      open: true,
      checking: true,
      deleting: false,
      row: rowItem,
      canDelete: true,
      wipProjects: [],
      errorMessage: "",
    });

    try {
      const res = await checkLceItemUsage({ item_code: itemCode, item_id: itemCodeId });
      const wipProjects = Array.isArray(res?.wip_projects) ? res.wip_projects : [];
      const canDelete = res?.can_delete !== false && wipProjects.length === 0;
      setDeleteModal((prev) => ({
        ...prev,
        checking: false,
        canDelete,
        wipProjects,
      }));
    } catch (err) {
      setDeleteModal((prev) => ({
        ...prev,
        checking: false,
        errorMessage: err.message || "Failed to verify item usage in projects.",
      }));
    }
  };

  const handleConfirmDeleteItem = async () => {
    if (!deleteModal.row) return;
    setDeleteModal((prev) => ({ ...prev, deleting: true, errorMessage: "" }));
    try {
      if (lceId) {
        await deleteLceItem({
          lce_id: lceId,
          item_code: deleteModal.row.item_code,
          item_code_id: deleteModal.row.item_code_id,
        });
      }
      setItems((prev) => prev.filter((r) => r.rowId !== deleteModal.row.rowId));
      setStatus(`Item "${deleteModal.row.item_code || "selected item"}" removed from LCE table.`);
      setDeleteModal({
        open: false,
        checking: false,
        deleting: false,
        row: null,
        canDelete: true,
        wipProjects: [],
        errorMessage: "",
      });
    } catch (err) {
      setDeleteModal((prev) => ({
        ...prev,
        deleting: false,
        errorMessage: err.message || "Failed to delete item from LCE table.",
      }));
    }
  };

  const handleCloseDeleteModal = () => {
    if (deleteModal.deleting) return;
    setDeleteModal({
      open: false,
      checking: false,
      deleting: false,
      row: null,
      canDelete: true,
      wipProjects: [],
      errorMessage: "",
    });
  };

  const handleMinCostChange = (rowId, value) => {
    setItems((prev) =>
      prev.map((row) => {
        if (row.rowId !== rowId) return row;
        const newMin = value;
        const shouldUpdateActual =
          !row.actual_cost ||
          row.actual_cost === "0" ||
          row.actual_cost === row.min_cost;
        const newActual = shouldUpdateActual ? newMin : row.actual_cost;
        const costVal =
          toNumber(newActual) || toNumber(newMin) || toNumber(row.max_cost);
        const qtyVal = getRowQuantity(row);
        return {
          ...row,
          min_cost: newMin,
          actual_cost: newActual,
          total_cost: toFixed(costVal * qtyVal, 2),
          lce_cost: toFixed(costVal * toNumber(form.cost_factor), 2),
        };
      })
    );
  };

  const handleMaxCostChange = (rowId, value) => {
    setItems((prev) =>
      prev.map((row) => {
        if (row.rowId !== rowId) return row;
        const newMax = value;
        const shouldUpdateActual =
          !row.actual_cost ||
          row.actual_cost === "0" ||
          row.actual_cost === row.max_cost;
        const newActual = shouldUpdateActual ? newMax : row.actual_cost;
        const costVal =
          toNumber(newActual) || toNumber(newMax) || toNumber(row.min_cost);
        const qtyVal = getRowQuantity(row);
        return {
          ...row,
          max_cost: newMax,
          actual_cost: newActual,
          total_cost: toFixed(costVal * qtyVal, 2),
          lce_cost: toFixed(costVal * toNumber(form.cost_factor), 2),
        };
      })
    );
  };

  const handleActualCostChange = (rowId, value) => {
    setItems((prev) =>
      prev.map((row) => {
        if (row.rowId !== rowId) return row;
        const costVal =
          toNumber(value) || toNumber(row.max_cost) || toNumber(row.min_cost);
        const qtyVal = getRowQuantity(row);
        return {
          ...row,
          actual_cost: value,
          total_cost: toFixed(costVal * qtyVal, 2),
          lce_cost: toFixed(costVal * toNumber(form.cost_factor), 2),
        };
      })
    );
  };

  const handleQuantityChange = (rowId, value) => {
    setItems((prev) =>
      prev.map((row) => {
        if (row.rowId !== rowId) return row;
        const costVal = getRowActualCost(row);
        const qtyVal = value === "" ? 0 : toNumber(value);
        return {
          ...row,
          quantity: value,
          total_cost: toFixed(costVal * qtyVal, 2),
        };
      })
    );
  };

  const handleItemCodeChange = async (rowId, selectedId) => {
    const master = itemMasterOptions.find(
      (o) => String(o.value) === String(selectedId)
    );
    if (!master) {
      setItems((prev) =>
        prev.map((row) =>
          row.rowId === rowId
            ? {
                ...row,
                item_code_id: "",
                item_code: "",
                item_name: "",
                item_category: "",
                min_cost: "0",
                max_cost: "0",
                actual_cost: "0",
                quantity: "1",
                total_cost: "0",
                lce_cost: "0",
              }
            : row
        )
      );
      return;
    }

    try {
      const data = await getLceItemsCostDetails([master.value]);
      const fetched =
        Array.isArray(data?.items) && data.items.length ? data.items[0] : null;
      const minCost = fetched ? String(fetched.min_cost ?? "0") : "0";
      const maxCost = fetched ? String(fetched.max_cost ?? "0") : "0";
      const actualCost = fetched ? String(fetched.actual_cost ?? maxCost) : "0";
      const costVal =
        toNumber(actualCost) || toNumber(maxCost) || toNumber(minCost);

      setItems((prev) =>
        prev.map((row) =>
          row.rowId === rowId
            ? {
                ...row,
                item_code_id: master.value,
                item_code: master.item_code,
                item_name: master.item_name,
                item_category: master.item_category,
                min_cost: minCost,
                max_cost: maxCost,
                actual_cost: actualCost,
                quantity: row.quantity || "1",
                total_cost: toFixed(costVal * getRowQuantity({ quantity: row.quantity || "1" }), 2),
                lce_cost: toFixed(costVal * toNumber(form.cost_factor), 2),
              }
            : row
        )
      );
    } catch (err) {
      console.error("Failed to fetch item costs:", err);
      setItems((prev) =>
        prev.map((row) =>
          row.rowId === rowId
            ? {
                ...row,
                item_code_id: master.value,
                item_code: master.item_code,
                item_name: master.item_name,
                item_category: master.item_category,
                min_cost: "0",
                max_cost: "0",
                actual_cost: "0",
                quantity: row.quantity || "1",
                total_cost: "0",
                lce_cost: "0",
              }
            : row
        )
      );
    }
  };

  const toggleItemCodeKey = (codeKey) => {
    const master = itemMasterOptions.find((o) => String(o.value) === String(codeKey));
    if (master?.linked_lce_id && String(master.linked_lce_id) !== String(lceId || "")) {
      return;
    }
    const alreadyInList = items.some(
      (it) =>
        (it.item_code_id && String(it.item_code_id) === String(codeKey)) ||
        (master && it.item_code === master.item_code)
    );
    if (alreadyInList) {
      return;
    }
    setSelectedItemCodeKeys((prev) => {
      if (prev.includes(codeKey)) {
        return prev.filter((id) => id !== codeKey);
      }
      return [...prev, codeKey];
    });
  };

  const selectedItemCodesLabel = useMemo(() => {
    if (!selectedItemCodeKeys.length) return "Select item code(s)...";
    if (selectedItemCodeKeys.length === 1) {
      const row = itemMasterOptions.find(
        (o) => String(o.value) === String(selectedItemCodeKeys[0])
      );
      return row?.label || `Selected: 1 item`;
    }
    return `${selectedItemCodeKeys.length} items selected`;
  }, [selectedItemCodeKeys, itemMasterOptions]);

  const handleAddMultiSelectedItems = async () => {
    if (!selectedItemCodeKeys.length) return;
    try {
      const validCodeKeys = selectedItemCodeKeys.filter((keyVal) => {
        const master = itemMasterOptions.find((o) => String(o.value) === String(keyVal));
        if (master?.linked_lce_id && String(master.linked_lce_id) !== String(lceId || "")) {
          return false;
        }
        const alreadyInList = items.some(
          (it) =>
            (it.item_code_id && String(it.item_code_id) === String(keyVal)) ||
            (master && it.item_code === master.item_code)
        );
        return !alreadyInList;
      });

      if (!validCodeKeys.length) {
        setStatus("Selected item(s) are already added or linked to another LCE.");
        setSelectedItemCodeKeys([]);
        return;
      }

      const data = await getLceItemsCostDetails(validCodeKeys);
      const fetchedItems = Array.isArray(data?.items) ? data.items : [];
      let curId = nextItemRowId;
      const newRows = [];

      validCodeKeys.forEach((keyVal) => {
        const master = itemMasterOptions.find(
          (o) => String(o.value) === String(keyVal)
        );
        const fetched = fetchedItems.find(
          (f) =>
            String(f.id) === String(keyVal) ||
            String(f.item_code_id) === String(keyVal) ||
            (master && f.item_code === master.item_code)
        );
        const minCost = fetched ? String(fetched.min_cost ?? "0") : "0";
        const maxCost = fetched ? String(fetched.max_cost ?? "0") : "0";
        const actualCost = fetched ? String(fetched.actual_cost ?? maxCost) : "0";

        newRows.push({
          rowId: curId++,
          item_code_id: master ? master.value : keyVal,
          item_code: master ? master.item_code : (fetched?.item_code || ""),
          item_name: master ? master.item_name : (fetched?.item_name || ""),
          item_category: master
            ? master.item_category
            : (fetched?.item_category || ""),
          min_cost: minCost,
          max_cost: maxCost,
          actual_cost: actualCost,
          quantity: "1",
          total_cost: toFixed(toNumber(actualCost) * 1, 2),
          lce_cost: toFixed(toNumber(actualCost) * toNumber(form.cost_factor), 2),
        });
      });

      setNextItemRowId(curId);
      setItems((prev) => {
        const filteredPrev = prev.filter((r) => r.item_code_id || r.item_code);
        return [...filteredPrev, ...newRows];
      });
      setSelectedItemCodeKeys([]);
      setItemsAccordionOpen(true);
    } catch (err) {
      setStatus(err.message || "Failed to load selected items.");
    }
  };

  const selectedForeignCurrencyCode = useMemo(() => {
    const selected = currencyOptions.find(
      (opt) => String(opt.value) === String(form.foreign_currency_id)
    );
    return selected?.currencyCode || "EUR";
  }, [currencyOptions, form.foreign_currency_id]);

  const filteredAndSortedItems = useMemo(() => {
    const costFactor = toNumber(form.cost_factor);
    const enriched = items.map((row) => {
      const master = itemMasterOptions.find(
        (o) =>
          (row.item_code_id && String(o.value) === String(row.item_code_id)) ||
          (row.item_code && o.item_code === row.item_code)
      );
      const itemName = row.item_name || master?.item_name || "";
      const itemCategory = row.item_category || master?.item_category || "";
      const itemCode = row.item_code || master?.item_code || "";
      const concatenatedItemCode = itemCode
        ? `${itemCode}${itemName ? ` - ${itemName}` : ""}${itemCategory ? ` (${itemCategory})` : ""}`
        : (itemName || "—");
      const actualVal = getRowActualCost(row);
      const qtyVal = getRowQuantity(row);
      const totalCostVal = actualVal * qtyVal;
      const lceCostVal = actualVal * costFactor;

      return {
        row,
        master,
        itemName,
        itemCategory,
        itemCode,
        concatenatedItemCode,
        minStr: String(row.min_cost || "0"),
        maxStr: String(row.max_cost || "0"),
        actualStr: String(row.actual_cost ?? "0"),
        qtyStr: String(row.quantity ?? "1"),
        totalCostStr: toFixed(totalCostVal, 2),
        lceCostStr: toFixed(lceCostVal, 2),
        minNum: toNumber(row.min_cost),
        maxNum: toNumber(row.max_cost),
        actualNum: actualVal,
        qtyNum: qtyVal,
        totalCostNum: totalCostVal,
        lceCostNum: lceCostVal,
      };
    });

    const filtered = enriched.filter((entry) => {
      const fCode = itemFilters.item_code.trim().toLowerCase();
      if (fCode && !entry.concatenatedItemCode.toLowerCase().includes(fCode)) return false;

      const fMin = itemFilters.min_cost.trim().toLowerCase();
      if (fMin && !entry.minStr.toLowerCase().includes(fMin)) return false;

      const fMax = itemFilters.max_cost.trim().toLowerCase();
      if (fMax && !entry.maxStr.toLowerCase().includes(fMax)) return false;

      const fActual = itemFilters.actual_cost.trim().toLowerCase();
      if (fActual && !entry.actualStr.toLowerCase().includes(fActual)) return false;

      const fQty = itemFilters.quantity.trim().toLowerCase();
      if (fQty && !entry.qtyStr.toLowerCase().includes(fQty)) return false;

      const fTotal = itemFilters.total_cost.trim().toLowerCase();
      if (fTotal && !entry.totalCostStr.toLowerCase().includes(fTotal)) return false;

      const fLce = itemFilters.lce_cost.trim().toLowerCase();
      if (fLce && !entry.lceCostStr.toLowerCase().includes(fLce)) return false;

      return true;
    });

    if (!itemSort.key) return filtered;

    const dir = itemSort.direction === "desc" ? -1 : 1;
    const numericKeyMap = {
      min_cost: "minNum",
      max_cost: "maxNum",
      actual_cost: "actualNum",
      quantity: "qtyNum",
      total_cost: "totalCostNum",
      lce_cost: "lceCostNum",
    };

    return [...filtered].sort((a, b) => {
      if (itemSort.key === "item_code") {
        return a.concatenatedItemCode.localeCompare(b.concatenatedItemCode) * dir;
      }
      const numField = numericKeyMap[itemSort.key];
      if (numField) {
        return (a[numField] - b[numField]) * dir;
      }
      return 0;
    });
  }, [items, itemMasterOptions, form.cost_factor, itemFilters, itemSort]);

  const withForeignCurrencyLabel = (key, label) => {
    if (FOREIGN_CURRENCY_KEYS.has(key)) {
      return `${label} (${selectedForeignCurrencyCode})`;
    }
    return label;
  };

  const addSettlementRow = () => {
    const nextRow = emptySettlementRow(
      nextSettlementRowId,
      form.foreign_currency_id || ""
    );
    setNextSettlementRowId((prev) => prev + 1);
    setBalanceSettlements((prev) => [...prev, nextRow]);
  };

  const handleRequestRemoveSettlement = (row) => {
    setSettlementDeleteModal({
      open: true,
      row,
    });
  };

  const handleConfirmRemoveSettlement = () => {
    if (!settlementDeleteModal.row) return;
    const targetRowId = settlementDeleteModal.row.rowId;
    setBalanceSettlements((prev) => {
      const filtered = prev.filter((r) => r.rowId !== targetRowId);
      return filtered.length ? filtered : [emptySettlementRow(1, form.foreign_currency_id || "")];
    });
    setStatus("Payment settlement record removed.");
    setSettlementDeleteModal({ open: false, row: null });
  };

  const handleCloseSettlementDeleteModal = () => {
    setSettlementDeleteModal({ open: false, row: null });
  };

  const handleSettlementChange = (rowId, key, value) => {
    setBalanceSettlements((prev) =>
      prev.map((row) => {
        if (row.rowId !== rowId) return row;
        const updated = { ...row, [key]: value };
        if (key === "payment_amount" || key === "factor") {
          updated.amount = toFixed(
            toNumber(updated.payment_amount) * toNumber(updated.factor),
            2
          );
        }
        return updated;
      })
    );
  };

  const settlementRowsWithValue = useMemo(
    () =>
      balanceSettlements.map((row) => ({
        ...row,
        foreign_currency_id: form.foreign_currency_id || row.foreign_currency_id || "",
        amount: toFixed(toNumber(row.payment_amount) * toNumber(row.factor), 2),
      })),
    [balanceSettlements, form.foreign_currency_id]
  );

  const handleSave = async (skipBelowMaxCheck = false, itemsOverride = null, formOverride = null) => {
    const activeItems = Array.isArray(itemsOverride) ? itemsOverride : items;
    const activeForm = formOverride || form;

    if (skipBelowMaxCheck !== true) {
      const belowMaxRows = activeItems
        .filter((r) => (r.item_code_id || r.item_code) && toNumber(r.max_cost) > 0 && toNumber(r.actual_cost) < toNumber(r.max_cost))
        .map((r) => ({
          item_code: r.item_code,
          item_name: r.item_name,
          actual_cost: String(r.actual_cost ?? "0"),
          max_cost: String(r.max_cost ?? "0"),
        }));
      if (belowMaxRows.length > 0) {
        setBelowMaxCostModal({ open: true, rows: belowMaxRows });
        return;
      }
    }

    setSaving(true);
    setStatus("");

    // Settlement details are optional
    const settlementPayload = settlementRowsWithValue
      .filter(
        (row) =>
          (String(row.settlement_date || "").trim() && (toNumber(row.payment_amount) !== 0 || toNumber(row.factor) !== 0)) ||
          (toNumber(row.payment_amount) !== 0 && toNumber(row.factor) !== 0)
      )
      .map((row) => ({
        settlement_date: String(row.settlement_date || "").trim() || new Date().toISOString().slice(0, 10),
        foreign_currency_id: String(row.foreign_currency_id || activeForm.foreign_currency_id || "").trim(),
        payment_amount: row.payment_amount,
        factor: row.factor,
        amount: String(toNumber(row.payment_amount) * toNumber(row.factor)),
      }));

    const itemsPayload = activeItems
      .filter((r) => r.item_code_id || r.item_code)
      .map((r) => {
        const costVal =
          toNumber(r.actual_cost) || toNumber(r.max_cost) || toNumber(r.min_cost);
        const qtyVal = getRowQuantity(r);
        return {
          item_code_id: r.item_code_id,
          item_code: r.item_code,
          item_name: r.item_name,
          item_category: r.item_category,
          min_cost: r.min_cost,
          max_cost: r.max_cost,
          actual_cost: r.actual_cost,
          quantity: String(qtyVal),
          total_cost: toFixed(costVal * qtyVal, 2),
          lce_cost: toFixed(costVal * toNumber(activeForm.cost_factor), 2),
        };
      });

    try {
      const payload = {
        ...Object.fromEntries(
          EDITABLE_FIELDS.map(([key]) => [key, activeForm[key]])
        ),
        other_charges_1_type: form.other_charges_1_type || "",
        other_charges_2_type: form.other_charges_2_type || "",
        other_charges_3_type: form.other_charges_3_type || "",
        other_charges_4_type: form.other_charges_4_type || "",
        foreign_currency_id: form.foreign_currency_id || "",
        items: itemsPayload,
        balance_settlements: settlementPayload,
        created_by: currentUser?.username || "",
      };

      const data = isAddMode
        ? await createLceEstimate(payload)
        : await updateLceEstimateById(lceId, payload);
      const estimate = data.lce_estimate || {};
      const merged = { ...form };
      [...EDITABLE_FIELDS, ...FORMULA_FIELDS].forEach(([key]) => {
        if (estimate[key] !== undefined && estimate[key] !== null) {
          merged[key] = String(estimate[key]);
        }
      });
      EXTRA_FIELDS.forEach((key) => {
        if (estimate[key] !== undefined && estimate[key] !== null) {
          merged[key] = String(estimate[key]);
        }
      });

      let loadedItems = [];
      if (Array.isArray(estimate.items) && estimate.items.length > 0) {
        loadedItems = estimate.items.map((it, idx) => ({
          rowId: Number(it.id) || idx + 1,
          item_code_id: String(it.item_code_id || it.id || ""),
          item_code: it.item_code || "",
          item_name: it.item_name || "",
          item_category: it.item_category || "",
          min_cost: String(it.min_cost ?? "0"),
          max_cost: String(it.max_cost ?? "0"),
          actual_cost: String(it.actual_cost ?? it.max_cost ?? "0"),
          quantity: String(it.quantity ?? "1"),
          total_cost: String(it.total_cost ?? toFixed(getRowTotalCost({ ...it, quantity: it.quantity ?? "1" }), 2)),
          lce_cost: String(it.lce_cost ?? toFixed(toNumber(it.actual_cost) * toNumber(form.cost_factor), 2)),
        }));
      } else if (estimate.item_code_id || estimate.item_code) {
        loadedItems = [
          {
            rowId: 1,
            item_code_id: String(estimate.item_code_id || ""),
            item_code: estimate.item_code || "",
            item_name: estimate.item_name || "",
            item_category: estimate.item_category || "",
            min_cost: String(estimate.min_cost ?? "0"),
            max_cost: String(estimate.max_cost ?? "0"),
            actual_cost: String(estimate.actual_cost ?? estimate.max_cost ?? "0"),
            quantity: String(estimate.quantity ?? "1"),
            total_cost: String(estimate.total_cost ?? toFixed(getRowTotalCost({ ...estimate, quantity: estimate.quantity ?? "1" }), 2)),
            lce_cost: String(estimate.lce_cost ?? toFixed(toNumber(estimate.actual_cost) * toNumber(form.cost_factor), 2)),
          },
        ];
      }
      setItems(loadedItems);

      let settlementRows = balanceSettlements;
      if (
        Array.isArray(estimate.balance_settlements) &&
        estimate.balance_settlements.length > 0
      ) {
        settlementRows = mapSettlementRows(
          estimate.balance_settlements,
          merged.foreign_currency_id || "",
          balanceSettlements
        );
        setBalanceSettlements(settlementRows);
        setNextSettlementRowId(
          (settlementRows.reduce(
            (max, row) => Math.max(max, Number(row.rowId) || 0),
            0
          ) || 0) + 1
        );
      }
      setForm(() =>
        applyFormulas(
          applyItemsToForm(merged, loadedItems),
          settlementRows
        )
      );
      setStatus("LCE saved successfully.");
      if (isAddMode && estimate.id) {
        navigate(`/projects/costing/record/${estimate.id}`, { replace: true });
      }
    } catch (err) {
      setStatus(err.message || "Save failed.");
    } finally {
      setSaving(false);
    }
  };

  const formatLceId = (id) => `LCE_${String(id).padStart(3, "0")}`;

  return (
    <section className="lce-page-container">
      {status ? (
        <p
          className={`users-status ${
            status.includes("successfully")
              ? "users-status--success"
              : "users-status--error"
          }`}
          style={{ maxWidth: "580px", width: "100%", margin: "0 auto 1rem" }}
        >
          {status}
        </p>
      ) : null}

      {loading ? (
        <p className="users-status">Loading LCE details...</p>
      ) : (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSave();
          }}
          style={{ width: "100%", display: "flex", flexDirection: "column", alignItems: "center" }}
        >
          {/* ========= CARD 1: Add/Edit LCE ========= */}
          <Card className="lce-card mb-3">
            <CardHeader>
              <h2>Add/Edit LCE</h2>
              {lceId ? (
                <span className="vendor-card__badge">
                  <BsPencilSquare aria-hidden="true" /> Editing #{lceId}
                </span>
              ) : null}
            </CardHeader>
            <CardBody>
              <div className="lce-fields-grid">

                  {/* ── Header: LCE ID + Currency ── */}
                  <div className="lce-field-pair">
                    <label className="lce-label">LCE Number</label>
                    <div className="lce-input">
                      <input
                        type="text"
                        className="form-control"
                        value={lceId ? formatLceId(lceId) : "Auto-generated"}
                        disabled
                        readOnly
                      />
                    </div>
                  </div>

                  <div className="lce-field-pair">
                    <label className="lce-label">Foreign Currency</label>
                    <div className="lce-input">
                      <select
                        className="form-control"
                        value={form["foreign_currency_id"] || ""}
                        onChange={(e) =>
                          handleChange("foreign_currency_id", e.target.value)
                        }
                      >
                        <option value="">Select currency</option>
                        {currencyOptions.map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* 1. EX WORKS MATERIAL COST (FOREIGN CURRENCY) */}
                  <div className="lce-field-pair">
                    <label className="lce-label">
                      {withForeignCurrencyLabel("ex_works_material_cost", "EX WORKS MATERIAL COST")}
                    </label>
                    <div className="lce-input">
                      <input
                        type="number"
                        step="any"
                        className="form-control"
                        value={form["ex_works_material_cost"]}
                        disabled={items.length > 0}
                        readOnly={items.length > 0}
                        onChange={(e) => handleChange("ex_works_material_cost", e.target.value)}
                      />
                    </div>
                  </div>

                  {/* 2. PACKING CHARGES (FOREIGN CURRENCY) */}
                  <div className="lce-field-pair">
                    <label className="lce-label">
                      {withForeignCurrencyLabel("packing_charges", "PACKING CHARGES")}
                    </label>
                    <div className="lce-input">
                      <input
                        type="number"
                        step="any"
                        className="form-control"
                        value={form["packing_charges"]}
                        onChange={(e) => handleChange("packing_charges", e.target.value)}
                      />
                    </div>
                  </div>

                  {/* 3. DOCUMENTATION CHARGES (FOREIGN CURRENCY) */}
                  <div className="lce-field-pair">
                    <label className="lce-label">
                      {withForeignCurrencyLabel("documentation", "DOCUMENTATION CHARGES")}
                    </label>
                    <div className="lce-input">
                      <input
                        type="number"
                        step="any"
                        className="form-control"
                        value={form["documentation"]}
                        onChange={(e) => handleChange("documentation", e.target.value)}
                      />
                    </div>
                  </div>

                  {/* 4–6. ANY OTHER CHARGES (FOREIGN CURRENCY) */}
                  {OTHER_CHARGE_FIELDS.map(([key, label, typeKey], idx) => (
                    <div key={key} className="lce-field-pair">
                      <label className="lce-label">
                        {withForeignCurrencyLabel(key, `ANY OTHER CHARGES (${idx + 1})`)}
                      </label>
                      <div className="lce-input">
                        <div className="lce-charge-control-row">
                          <select
                            className="form-control"
                            value={form[typeKey] || ""}
                            onChange={(e) => handleChange(typeKey, e.target.value)}
                          >
                            <option value="">Select charge type</option>
                            {chargeTypeOptions.map((o) => (
                              <option key={`${typeKey}-${o.value}`} value={o.value}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                          <button
                            type="button"
                            className="crud-add-btn lce-btn-add-type"
                            onClick={() => handleChargeTypeAdd(typeKey)}
                            title="Add charge type"
                          >+</button>
                          <input
                            type="number"
                            step="any"
                            className="form-control"
                            value={form[key]}
                            disabled={!form[typeKey]}
                            onChange={(e) => handleChange(key, e.target.value)}
                          />
                        </div>
                      </div>
                    </div>
                  ))}

                  {/* 7. TOTAL SUPPLIER PRICE (FOREIGN CURRENCY) */}
                  <div className="lce-field-pair lce-field-pair--blue">
                    <label className="lce-label">
                      {withForeignCurrencyLabel("total_supplier_price", "TOTAL SUPPLIER PRICE")}
                    </label>
                    <div className="lce-input">
                      <input
                        type="number"
                        className="form-control"
                        value={form["total_supplier_price"]}
                        disabled
                        readOnly
                      />
                    </div>
                  </div>

                  {/* 8. ADVANCE PAYMENT VALUE (FOREIGN CURRENCY) */}
                  <div className="lce-field-pair">
                    <label className="lce-label">
                      {withForeignCurrencyLabel("advance_payment_value", "ADVANCE PAYMENT VALUE")}
                    </label>
                    <div className="lce-input">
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
                  <div className="lce-field-pair">
                    <label className="lce-label">BANK EXCHANGE RATE - ADVANCE PAYMENT</label>
                    <div className="lce-input">
                      <input
                        type="number"
                        step="any"
                        className="form-control lce-input--red"
                        value={form["bank_exchange_rate"]}
                        onChange={(e) => handleChange("bank_exchange_rate", e.target.value)}
                      />
                    </div>
                  </div>

                  {/* 10. ADVANCE PAYMENT VALUE (OMR) */}
                  <div className="lce-field-pair lce-field-pair--blue">
                    <label className="lce-label">ADVANCE PAYMENT VALUE (OMR)</label>
                    <div className="lce-input">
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
                  <div className="lce-field-pair">
                    <label className="lce-label">
                      {withForeignCurrencyLabel("balance_payment_value", "BALANCE PAYMENT VALUE")}
                    </label>
                    <div className="lce-input">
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
                  <div className="lce-field-pair">
                    <label className="lce-label">BANK EXCHANGE RATE - BALANCE PAYMENT</label>
                    <div className="lce-input">
                      <input
                        type="number"
                        step="any"
                        className="form-control lce-input--green"
                        value={form["bank_exchange_rate_balance"]}
                        onChange={(e) => handleChange("bank_exchange_rate_balance", e.target.value)}
                      />
                    </div>
                  </div>

                  {/* 13. BALANCE PAYMENT VALUE (OMR) */}
                  <div className="lce-field-pair lce-field-pair--blue">
                    <label className="lce-label">BALANCE PAYMENT VALUE (OMR)</label>
                    <div className="lce-input">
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
                  <div className="lce-field-pair lce-field-pair--dark">
                    <label className="lce-label">TOTAL SUPPLIER PRICE (OMR)</label>
                    <div className="lce-input">
                      <input
                        type="number"
                        className="form-control"
                        value={form["total_supplier_price_omr"]}
                        disabled
                        readOnly
                      />
                    </div>
                  </div>

                  {/* 15. BANK MUSCAT CHARGE - ADVANCE PAYMENT */}
                  <div className="lce-field-pair">
                    <label className="lce-label">BANK MUSCAT CHARGE - ADVANCE PAYMENT</label>
                    <div className="lce-input">
                      <input
                        type="number"
                        step="any"
                        className="form-control"
                        value={form["bank_muscat_charge_advance_payment"]}
                        onChange={(e) => handleChange("bank_muscat_charge_advance_payment", e.target.value)}
                      />
                    </div>
                  </div>

                  {/* 16. BANK MUSCAT CHARGE - BALANCE PAYMENT */}
                  <div className="lce-field-pair">
                    <label className="lce-label">BANK MUSCAT CHARGE - BALANCE PAYMENT</label>
                    <div className="lce-input">
                      <input
                        type="number"
                        step="any"
                        className="form-control"
                        value={form["bank_muscat_charge_balance_payment"]}
                        onChange={(e) => handleChange("bank_muscat_charge_balance_payment", e.target.value)}
                      />
                    </div>
                  </div>

                  {/* 17. FREIGHT CHARGE */}
                  <div className="lce-field-pair">
                    <label className="lce-label">FREIGHT CHARGE</label>
                    <div className="lce-input">
                      <input
                        type="number"
                        step="any"
                        className="form-control lce-input--red"
                        value={form["freight_charge"]}
                        onChange={(e) => handleChange("freight_charge", e.target.value)}
                      />
                    </div>
                  </div>

                  {/* 18. CUSTOMS DUTY (OMR) */}
                  <div className="lce-field-pair">
                    <label className="lce-label">CUSTOMS DUTY (OMR)</label>
                    <div className="lce-input">
                      <input
                        type="number"
                        step="any"
                        className="form-control lce-input--red"
                        value={form["customs_duty_omr"]}
                        onChange={(e) => handleChange("customs_duty_omr", e.target.value)}
                      />
                    </div>
                  </div>

                  {/* 19. OMAN CUSTOMS BOE CHARGE (OMR) */}
                  <div className="lce-field-pair">
                    <label className="lce-label">OMAN CUSTOMS BOE CHARGE (OMR)</label>
                    <div className="lce-input">
                      <input
                        type="number"
                        step="any"
                        className="form-control"
                        value={form["oman_customs_boe_charge_omr"]}
                        onChange={(e) => handleChange("oman_customs_boe_charge_omr", e.target.value)}
                      />
                    </div>
                  </div>

                  {/* 20. ROP CUSTOMS INSPECTION CHARGE */}
                  <div className="lce-field-pair">
                    <label className="lce-label">ROP CUSTOMS INSPECTION CHARGE</label>
                    <div className="lce-input">
                      <input
                        type="number"
                        step="any"
                        className="form-control lce-input--green"
                        value={form["rop_customs_inspection_charge"]}
                        onChange={(e) => handleChange("rop_customs_inspection_charge", e.target.value)}
                      />
                    </div>
                  </div>

                  {/* 21. UNLOADING CHARGE @ MUSCAT STORES (1) */}
                  <div className="lce-field-pair">
                    <label className="lce-label">UNLOADING CHARGE @ MUSCAT STORES (1)</label>
                    <div className="lce-input">
                      <input
                        type="number"
                        step="any"
                        className="form-control"
                        value={form["unloading_charge_muscat_stores_1"]}
                        onChange={(e) => handleChange("unloading_charge_muscat_stores_1", e.target.value)}
                      />
                    </div>
                  </div>

                  {/* 22. UNLOADING CHARGE @ MUSCAT STORES (2) */}
                  <div className="lce-field-pair">
                    <label className="lce-label">UNLOADING CHARGE @ MUSCAT STORES (2)</label>
                    <div className="lce-input">
                      <input
                        type="number"
                        step="any"
                        className="form-control"
                        value={form["unloading_charge_muscat_stores_2"]}
                        onChange={(e) => handleChange("unloading_charge_muscat_stores_2", e.target.value)}
                      />
                    </div>
                  </div>

                  {/* 23. LOADING CHARGE @ MUSCAT STORES AT THE TIME OF CUSTOMER DELIVERY */}
                  <div className="lce-field-pair">
                    <label className="lce-label">LOADING CHARGE @ MUSCAT STORES AT THE TIME OF CUSTOMER DELIVERY</label>
                    <div className="lce-input">
                      <input
                        type="number"
                        step="any"
                        className="form-control"
                        value={form["loading_charge_muscat_stores_delivery"]}
                        onChange={(e) => handleChange("loading_charge_muscat_stores_delivery", e.target.value)}
                      />
                    </div>
                  </div>

                  {/* ── Summary Totals ── */}
                  <div className="lce-field-pair lce-field-pair--dark mt-3">
                    <label className="lce-label">TOTAL (OMR)</label>
                    <div className="lce-input">
                      <input
                        type="number"
                        className="form-control"
                        value={form["total"]}
                        disabled
                        readOnly
                      />
                    </div>
                  </div>

                  <div className="lce-field-pair lce-field-pair--dark">
                    <label className="lce-label">COST FACTOR</label>
                    <div className="lce-input">
                      <input
                        type="number"
                        className="form-control"
                        value={form["cost_factor"]}
                        disabled
                        readOnly
                      />
                    </div>
                  </div>

                </div>{/* /lce-fields-grid */}
            </CardBody>
          </Card>

          {/* ========== ACCORDION 1: Payment History (Default Closed) ========== */}
          <Card className="lce-card mb-3 lce-accordion-card">
            <CardHeader
              className="lce-accordion-header"
              onClick={() => setPaymentHistoryOpen((prev) => !prev)}
            >
              <div className="lce-accordion-title">
                <span className="lce-accordion-icon">
                  {paymentHistoryOpen ? <BsChevronDown /> : <BsChevronRight />}
                </span>
                <h3>Payment History</h3>
                {settlementRowsWithValue.length > 0 && (
                  <span className="vendor-card__badge" style={{ fontSize: "0.75rem", padding: "0.15rem 0.5rem" }}>
                    {settlementRowsWithValue.length} record{settlementRowsWithValue.length === 1 ? "" : "s"}
                  </span>
                )}
              </div>
              <div onClick={(e) => e.stopPropagation()}>
                <button
                  type="button"
                  className="crud-add-btn"
                  onClick={() => {
                    setPaymentHistoryOpen(true);
                    addSettlementRow();
                  }}
                >
                  + Add Settlement
                </button>
              </div>
            </CardHeader>
            {paymentHistoryOpen && (
              <CardBody>
                <p
                  style={{
                    marginTop: 0,
                    marginBottom: "0.75rem",
                    fontSize: "0.8rem",
                    color: "#64748b",
                  }}
                >
                  Final Value (OMR) = Factor x Amount.
                </p>
              <div className="card-table-wrap">
                <table className="users-table">
                  <thead>
                    <tr>
                      <th>Payment Date</th>
                      <th>{`Payment Amount (${selectedForeignCurrencyCode})`}</th>
                      <th>BANK EXCHANGE RATE</th>
                      <th>Amount (OMR)</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {settlementRowsWithValue.map((row) => (
                      <tr key={row.rowId}>
                        <td>
                          <input
                            type="date"
                            className="form-control"
                            value={row.settlement_date}
                            onChange={(e) =>
                              handleSettlementChange(
                                row.rowId,
                                "settlement_date",
                                e.target.value
                              )
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            step="any"
                            className="form-control"
                            value={row.payment_amount}
                            onChange={(e) =>
                              handleSettlementChange(
                                row.rowId,
                                "payment_amount",
                                e.target.value
                              )
                            }
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            step="any"
                            className="form-control"
                            value={row.factor}
                            onChange={(e) =>
                              handleSettlementChange(
                                row.rowId,
                                "factor",
                                e.target.value
                              )
                            }
                            aria-label="BANK EXCHANGE RATE"
                          />
                        </td>
                        <td>
                          <input
                            type="number"
                            className="form-control"
                            value={toFixed(
                              toNumber(row.payment_amount) * toNumber(row.factor),
                              2
                            )}
                            readOnly
                            disabled
                          />
                        </td>
                        <td>
                          <button
                            type="button"
                            className="crud-add-btn crud-add-btn--neutral"
                            style={{ padding: "0.25rem 0.65rem", fontSize: "0.78rem" }}
                            onClick={() => handleRequestRemoveSettlement(row)}
                            disabled={settlementRowsWithValue.length <= 1}
                          >
                            Remove
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </CardBody>
          )}
        </Card>

        {/* ========== ACCORDION 2: Linked Item Codes & Purchase Cost History (Default Closed) ========== */}
        <Card className="lce-card lce-card--items mb-3 lce-accordion-card">
          <CardHeader
            className="lce-accordion-header"
            onClick={() => setItemsAccordionOpen((prev) => !prev)}
          >
            <div className="lce-accordion-title">
              <span className="lce-accordion-icon">
                {itemsAccordionOpen ? <BsChevronDown /> : <BsChevronRight />}
              </span>
              <h3>Linked Item Codes & Purchase Cost History</h3>
              {items.length > 0 && (
                <span className="vendor-card__badge" style={{ fontSize: "0.75rem", padding: "0.15rem 0.5rem" }}>
                  {items.length} item{items.length === 1 ? "" : "s"}
                </span>
              )}
            </div>
            <div onClick={(e) => e.stopPropagation()}>
              <button
                type="button"
                className="crud-add-btn"
                onClick={() => {
                  setItemsAccordionOpen(true);
                  handleAddItemRow();
                }}
              >
                + Add Item Row
              </button>
            </div>
          </CardHeader>
          {itemsAccordionOpen && (
            <CardBody>
              {/* Multi-item selector bar */}
              <div className="mb-3">
                <label
                  className="col-form-label"
                  style={{
                    fontWeight: 600,
                    display: "block",
                    marginBottom: "0.25rem",
                  }}
                >
                  Select Item Code(s)
                </label>
                <div className="d-flex gap-2 align-items-center">
                  <div style={{ flex: 1, position: "relative" }}>
                    <details
                      className="costing-selector-details"
                      style={{ width: "100%" }}
                    >
                      <summary
                        className="form-control"
                        style={{
                          cursor: "pointer",
                          display: "flex",
                          alignItems: "center",
                          justifyContent: "space-between",
                        }}
                      >
                        <span
                          style={{
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                            whiteSpace: "nowrap",
                          }}
                        >
                          {selectedItemCodesLabel}
                        </span>
                        <span>▼</span>
                      </summary>
                      <div
                        className="costing-selector-menu"
                        style={{
                          width: "100%",
                          zIndex: 100,
                          maxHeight: "300px",
                          overflowY: "auto",
                        }}
                      >
                        <div
                          className="costing-inline-actions costing-inline-actions--compact"
                          style={{ padding: "0.5rem" }}
                        >
                          <input
                            type="text"
                            className="form-control"
                            placeholder="Search item code or name..."
                            value={itemSearchText}
                            onChange={(e) => setItemSearchText(e.target.value)}
                            onClick={(e) => e.stopPropagation()}
                            style={{ marginBottom: "0.5rem", fontSize: "0.85rem" }}
                          />
                          <div className="d-flex gap-2">
                            <button
                              type="button"
                              className="crud-add-btn"
                              onClick={() =>
                                setSelectedItemCodeKeys(
                                  itemMasterOptions
                                    .filter((o) => {
                                      if (
                                        itemSearchText &&
                                        !o.label.toLowerCase().includes(itemSearchText.toLowerCase())
                                      ) {
                                        return false;
                                      }
                                      const isLinkedOther = Boolean(
                                        o.linked_lce_id && String(o.linked_lce_id) !== String(lceId || "")
                                      );
                                      const isAlreadyInTable = items.some(
                                        (it) =>
                                          (it.item_code_id && String(it.item_code_id) === String(o.value)) ||
                                          (it.item_code && it.item_code === o.item_code)
                                      );
                                      return !isLinkedOther && !isAlreadyInTable;
                                    })
                                    .map((o) => o.value)
                                )
                              }
                            >
                              Select All Filtered
                            </button>
                            <button
                              type="button"
                              className="crud-add-btn crud-add-btn--neutral"
                              onClick={() => setSelectedItemCodeKeys([])}
                            >
                              Clear
                            </button>
                          </div>
                        </div>
                        {itemMasterOptions
                          .filter(
                            (o) =>
                              !itemSearchText ||
                              o.label
                                .toLowerCase()
                                .includes(itemSearchText.toLowerCase())
                          )
                          .map((o) => {
                            const isLinkedOther = Boolean(
                              o.linked_lce_id && String(o.linked_lce_id) !== String(lceId || "")
                            );
                            const isAlreadyInTable = items.some(
                              (it) =>
                                (it.item_code_id && String(it.item_code_id) === String(o.value)) ||
                                (it.item_code && it.item_code === o.item_code)
                            );
                            const isDisabled = isLinkedOther || isAlreadyInTable;

                            return (
                              <label
                                key={o.value}
                                className="costing-selector-option"
                                style={{
                                  display: "flex",
                                  alignItems: "center",
                                  justifyContent: "space-between",
                                  gap: "0.5rem",
                                  padding: "0.4rem 0.6rem",
                                  cursor: isDisabled ? "not-allowed" : "pointer",
                                  backgroundColor: isLinkedOther
                                    ? "#fef2f2"
                                    : isAlreadyInTable
                                    ? "#f8fafc"
                                    : undefined,
                                  opacity: isDisabled ? 0.72 : 1,
                                }}
                                title={
                                  isLinkedOther
                                    ? `Already linked to LCE #${o.linked_lce_id}. An item code can only be linked to one LCE.`
                                    : isAlreadyInTable
                                    ? "Already added to this LCE table."
                                    : ""
                                }
                              >
                                <div style={{ display: "flex", alignItems: "center", gap: "0.5rem", flex: 1, minWidth: 0 }}>
                                  <input
                                    type="checkbox"
                                    checked={selectedItemCodeKeys.includes(o.value)}
                                    disabled={isDisabled}
                                    onChange={() => !isDisabled && toggleItemCodeKey(o.value)}
                                  />
                                  <span
                                    style={{
                                      fontSize: "0.85rem",
                                      color: isLinkedOther ? "#991b1b" : "#1e293b",
                                    }}
                                  >
                                    {o.label}
                                  </span>
                                </div>
                                {isLinkedOther ? (
                                  <span
                                    style={{
                                      fontSize: "0.72rem",
                                      fontWeight: 600,
                                      color: "#b91c1c",
                                      backgroundColor: "#fee2e2",
                                      border: "1px solid #fecaca",
                                      padding: "0.1rem 0.45rem",
                                      borderRadius: "4px",
                                      whiteSpace: "nowrap",
                                    }}
                                  >
                                    Linked in LCE #{o.linked_lce_id}
                                  </span>
                                ) : isAlreadyInTable ? (
                                  <span
                                    style={{
                                      fontSize: "0.72rem",
                                      fontWeight: 600,
                                      color: "#047857",
                                      backgroundColor: "#d1fae5",
                                      border: "1px solid #a7f3d0",
                                      padding: "0.1rem 0.45rem",
                                      borderRadius: "4px",
                                      whiteSpace: "nowrap",
                                    }}
                                  >
                                    Added
                                  </span>
                                ) : null}
                              </label>
                            );
                          })}
                      </div>
                    </details>
                  </div>
                  <button
                    type="button"
                    className="crud-add-btn"
                    onClick={handleAddMultiSelectedItems}
                    disabled={!selectedItemCodeKeys.length}
                    style={{ height: "36px", whiteSpace: "nowrap" }}
                  >
                    Add Selected Items
                  </button>
                </div>
                <small
                  className="costing-inline-note"
                  style={{
                    display: "block",
                    marginTop: "0.35rem",
                    color: "#64748b",
                    fontSize: "0.8rem",
                  }}
                >
                  <strong style={{ color: "#0f172a" }}>Policy:</strong> One item code can be linked to <strong>one LCE only</strong> (items already linked to another LCE cannot be selected). One item code may be linked across multiple LCAs.
                  Select multiple item codes. Auto-fetches min &amp; max cost from purchases.
                </small>
              </div>

              {/* Items Table */}
              <div className="card-table-wrap">
                {items.length === 0 ? (
                  <p
                    className="users-status"
                    style={{
                      textAlign: "center",
                      padding: "1rem",
                      color: "#64748b",
                    }}
                  >
                    No item codes linked yet. Use the selector above to add items.
                  </p>
                ) : (
                  <table className="users-table">
                    <thead>
                      <tr>
                        <th
                          className="users-table__sticky-head"
                          style={{
                            width: "260px",
                            minWidth: "220px",
                            maxWidth: "280px",
                            left: 0,
                            zIndex: 25,
                          }}
                        >
                          <button
                            type="button"
                            className="users-table__sort-btn"
                            onClick={() => handleItemSort("item_code")}
                            style={{ justifyContent: "space-between", width: "100%" }}
                          >
                            <span>Item Code</span>
                            <span className="users-table__sort-icon">
                              {itemSort.key === "item_code" ? (itemSort.direction === "asc" ? "▲" : "▼") : "↕"}
                            </span>
                          </button>
                        </th>
                        <th className="users-table__sticky-head" style={{ minWidth: "95px" }}>
                          <button
                            type="button"
                            className="users-table__sort-btn"
                            onClick={() => handleItemSort("min_cost")}
                            style={{ justifyContent: "space-between", width: "100%" }}
                          >
                            <span>Min Cost</span>
                            <span className="users-table__sort-icon">
                              {itemSort.key === "min_cost" ? (itemSort.direction === "asc" ? "▲" : "▼") : "↕"}
                            </span>
                          </button>
                        </th>
                        <th className="users-table__sticky-head" style={{ minWidth: "95px" }}>
                          <button
                            type="button"
                            className="users-table__sort-btn"
                            onClick={() => handleItemSort("max_cost")}
                            style={{ justifyContent: "space-between", width: "100%" }}
                          >
                            <span>Max Cost</span>
                            <span className="users-table__sort-icon">
                              {itemSort.key === "max_cost" ? (itemSort.direction === "asc" ? "▲" : "▼") : "↕"}
                            </span>
                          </button>
                        </th>
                        <th className="users-table__sticky-head" style={{ minWidth: "110px" }}>
                          <button
                            type="button"
                            className="users-table__sort-btn"
                            onClick={() => handleItemSort("actual_cost")}
                            style={{ justifyContent: "space-between", width: "100%" }}
                          >
                            <span>Actual Cost</span>
                            <span className="users-table__sort-icon">
                              {itemSort.key === "actual_cost" ? (itemSort.direction === "asc" ? "▲" : "▼") : "↕"}
                            </span>
                          </button>
                        </th>
                        <th className="users-table__sticky-head" style={{ minWidth: "95px" }}>
                          <button
                            type="button"
                            className="users-table__sort-btn"
                            onClick={() => handleItemSort("quantity")}
                            style={{ justifyContent: "space-between", width: "100%" }}
                          >
                            <span>Quantity</span>
                            <span className="users-table__sort-icon">
                              {itemSort.key === "quantity" ? (itemSort.direction === "asc" ? "▲" : "▼") : "↕"}
                            </span>
                          </button>
                        </th>
                        <th className="users-table__sticky-head" style={{ minWidth: "110px" }}>
                          <button
                            type="button"
                            className="users-table__sort-btn"
                            onClick={() => handleItemSort("total_cost")}
                            style={{ justifyContent: "space-between", width: "100%" }}
                          >
                            <span>Total Cost</span>
                            <span className="users-table__sort-icon">
                              {itemSort.key === "total_cost" ? (itemSort.direction === "asc" ? "▲" : "▼") : "↕"}
                            </span>
                          </button>
                        </th>
                        <th className="users-table__sticky-head" style={{ minWidth: "120px" }}>
                          <button
                            type="button"
                            className="users-table__sort-btn"
                            onClick={() => handleItemSort("lce_cost")}
                            style={{ justifyContent: "space-between", width: "100%" }}
                          >
                            <span style={{ display: "inline-flex", alignItems: "center", gap: "0.35rem" }}>
                              <span>LCE Cost</span>
                              <span
                                title="Product of Actual Cost and Cost Factor"
                                onClick={(e) => e.stopPropagation()}
                                style={{
                                  cursor: "pointer",
                                  display: "inline-flex",
                                  alignItems: "center",
                                  color: "#94a3b8",
                                  transition: "color 0.15s ease",
                                }}
                                onMouseEnter={(e) => (e.currentTarget.style.color = "#38bdf8")}
                                onMouseLeave={(e) => (e.currentTarget.style.color = "#94a3b8")}
                              >
                                <BsInfoCircle size={13} aria-hidden="true" />
                              </span>
                            </span>
                            <span className="users-table__sort-icon">
                              {itemSort.key === "lce_cost" ? (itemSort.direction === "asc" ? "▲" : "▼") : "↕"}
                            </span>
                          </button>
                        </th>
                        <th className="users-table__sticky-head" style={{ minWidth: "120px", textAlign: "center" }}>
                          Actions
                        </th>
                      </tr>
                      <tr>
                        <th
                          className="users-table__sticky-filter"
                          style={{
                            width: "260px",
                            minWidth: "220px",
                            maxWidth: "280px",
                            left: 0,
                            zIndex: 24,
                          }}
                        >
                          <input
                            type="text"
                            className="users-table__filter-input"
                            placeholder="Filter"
                            value={itemFilters.item_code}
                            onChange={(e) => handleItemFilterChange("item_code", e.target.value)}
                          />
                        </th>
                        <th className="users-table__sticky-filter">
                          <input
                            type="text"
                            className="users-table__filter-input"
                            placeholder="Filter"
                            value={itemFilters.min_cost}
                            onChange={(e) => handleItemFilterChange("min_cost", e.target.value)}
                          />
                        </th>
                        <th className="users-table__sticky-filter">
                          <input
                            type="text"
                            className="users-table__filter-input"
                            placeholder="Filter"
                            value={itemFilters.max_cost}
                            onChange={(e) => handleItemFilterChange("max_cost", e.target.value)}
                          />
                        </th>
                        <th className="users-table__sticky-filter">
                          <input
                            type="text"
                            className="users-table__filter-input"
                            placeholder="Filter"
                            value={itemFilters.actual_cost}
                            onChange={(e) => handleItemFilterChange("actual_cost", e.target.value)}
                          />
                        </th>
                        <th className="users-table__sticky-filter">
                          <input
                            type="text"
                            className="users-table__filter-input"
                            placeholder="Filter"
                            value={itemFilters.quantity}
                            onChange={(e) => handleItemFilterChange("quantity", e.target.value)}
                          />
                        </th>
                        <th className="users-table__sticky-filter">
                          <input
                            type="text"
                            className="users-table__filter-input"
                            placeholder="Filter"
                            value={itemFilters.total_cost}
                            onChange={(e) => handleItemFilterChange("total_cost", e.target.value)}
                          />
                        </th>
                        <th className="users-table__sticky-filter">
                          <input
                            type="text"
                            className="users-table__filter-input"
                            placeholder="Filter"
                            value={itemFilters.lce_cost}
                            onChange={(e) => handleItemFilterChange("lce_cost", e.target.value)}
                          />
                        </th>
                        <th className="users-table__sticky-filter" />
                      </tr>
                    </thead>
                    <tbody>
                      {filteredAndSortedItems.length === 0 ? (
                        <tr>
                          <td colSpan={8} style={{ textAlign: "center", padding: "1.25rem", color: "#64748b" }}>
                            No matching items found.{" "}
                            <button
                              type="button"
                              onClick={() =>
                                setItemFilters({
                                  item_code: "",
                                  min_cost: "",
                                  max_cost: "",
                                  actual_cost: "",
                                  quantity: "",
                                  total_cost: "",
                                  lce_cost: "",
                                })
                              }
                              style={{
                                background: "none",
                                border: "none",
                                color: "#2563eb",
                                textDecoration: "underline",
                                cursor: "pointer",
                                fontWeight: 600,
                              }}
                            >
                              Clear Filters
                            </button>
                          </td>
                        </tr>
                      ) : (
                        filteredAndSortedItems.map(({ row, master, itemName, itemCategory, itemCode, concatenatedItemCode }) => (
                          <tr key={row.rowId}>
                            <td
                              style={{
                                width: "260px",
                                minWidth: "220px",
                                maxWidth: "280px",
                                whiteSpace: "normal",
                                position: "sticky",
                                left: 0,
                                zIndex: 5,
                                backgroundColor: "#ffffff",
                                boxShadow: "2px 0 6px -2px rgba(15, 23, 42, 0.08)",
                              }}
                            >
                              <span
                                style={{
                                  fontWeight: 600,
                                  color: "#1e293b",
                                  fontSize: "0.84rem",
                                  lineHeight: 1.35,
                                  display: "-webkit-box",
                                  WebkitLineClamp: 2,
                                  WebkitBoxOrient: "vertical",
                                  overflow: "hidden",
                                  whiteSpace: "normal",
                                  wordBreak: "break-word",
                                }}
                                title={concatenatedItemCode}
                              >
                                {concatenatedItemCode}
                              </span>
                            </td>
                          <td>
                            <input
                              type="number"
                              step="any"
                              className="form-control"
                              value={row.min_cost || "0"}
                              readOnly
                              disabled
                              title="Min Cost (read-only)"
                            />
                          </td>
                          <td>
                            <input
                              type="number"
                              step="any"
                              className="form-control"
                              value={row.max_cost || "0"}
                              readOnly
                              disabled
                              title="Max Cost (read-only)"
                            />
                          </td>
                          <td>
                            <input
                              type="number"
                              step="any"
                              className="form-control"
                              value={row.actual_cost}
                              onChange={(e) =>
                                handleActualCostChange(row.rowId, e.target.value)
                              }
                              style={
                                toNumber(row.max_cost) > 0 && toNumber(row.actual_cost) < toNumber(row.max_cost)
                                  ? { borderColor: "#d97706", backgroundColor: "#fffbeb" }
                                  : undefined
                              }
                              title={
                                toNumber(row.max_cost) > 0 && toNumber(row.actual_cost) < toNumber(row.max_cost)
                                  ? `Warning: Actual Cost is below Max Purchase Cost (${row.max_cost})`
                                  : "Actual Cost (editable)"
                              }
                            />
                            {toNumber(row.max_cost) > 0 && toNumber(row.actual_cost) < toNumber(row.max_cost) ? (
                              <div style={{ fontSize: "0.7rem", color: "#b45309", fontWeight: 600, marginTop: "2px", whiteSpace: "nowrap" }}>
                                Below Max ({row.max_cost})
                              </div>
                            ) : null}
                          </td>
                          <td>
                            <input
                              type="number"
                              step="any"
                              min="0"
                              className="form-control"
                              value={row.quantity ?? "1"}
                              onChange={(e) =>
                                handleQuantityChange(row.rowId, e.target.value)
                              }
                              title="Quantity (editable)"
                            />
                          </td>
                          <td>
                            <input
                              type="number"
                              className="form-control"
                              value={toFixed(getRowTotalCost(row), 2)}
                              readOnly
                              disabled
                              style={{ fontWeight: 600 }}
                              title="Product of Quantity and Actual Cost"
                            />
                          </td>
                          <td>
                            <input
                              type="number"
                              className="form-control"
                              value={toFixed(
                                (toNumber(row.actual_cost) ||
                                  toNumber(row.max_cost) ||
                                  toNumber(row.min_cost)) *
                                  toNumber(form.cost_factor),
                                2
                              )}
                              readOnly
                              disabled
                              style={{ fontWeight: 600, color: "#0f766e" }}
                              title="Product of Actual Cost and Cost Factor"
                            />
                          </td>
                          <td>
                            <div className="users-actions" style={{ justifyContent: "center" }}>
                              <button
                                type="button"
                                className="users-action"
                                style={{ background: "#1e3a5f", color: "#93c5fd" }}
                                onClick={() =>
                                  setHistoryModalItem({
                                    itemCode: itemCode || row.item_code,
                                    itemName: itemName || row.item_name,
                                    itemCategory: itemCategory || row.item_category,
                                  })
                                }
                                disabled={!row.item_code}
                                title="View Purchase History"
                                aria-label="View Purchase History"
                              >
                                <BsEyeFill aria-hidden="true" size={15} />
                              </button>
                              <button
                                type="button"
                                className="users-action users-action--delete"
                                onClick={() =>
                                  handleRequestDeleteItem({
                                    ...row,
                                    item_code: itemCode,
                                    item_name: itemName,
                                    item_category: itemCategory,
                                    item_code_id: row.item_code_id || master?.value || "",
                                  })
                                }
                                title="Remove item"
                                aria-label="Remove item"
                              >
                                <BsTrashFill aria-hidden="true" size={14} />
                              </button>
                            </div>
                          </td>
                        </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                )}
              </div>
              {items.length > 0 && (
                <div
                  style={{
                    marginTop: "0.75rem",
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    flexWrap: "wrap",
                    gap: "0.5rem",
                    fontSize: "0.85rem",
                    color: "#475569",
                    padding: "0.35rem 0.65rem",
                    backgroundColor: "#f8fafc",
                    borderRadius: "4px",
                    border: "1px solid #e2e8f0",
                  }}
                >
                  <span>
                    Total Linked Items: <strong>{items.length}</strong>
                  </span>
                  <span>
                    Sum Total Cost (Ex Works):{" "}
                    <strong>
                      {calculateItemsTotalPrice(items)} {selectedForeignCurrencyCode}
                    </strong>
                  </span>
                  <span>
                    Sum LCE Cost:{" "}
                    <strong style={{ color: "#0f766e" }}>
                      {toFixed(
                        items.reduce(
                          (sum, it) =>
                            sum +
                            toNumber(it.actual_cost) * toNumber(form.cost_factor),
                          0
                        ),
                        2
                      )}{" "}
                      OMR
                    </strong>
                  </span>
                </div>
              )}
            </CardBody>
          )}
        </Card>

        {/* ========== Bottom Page Actions ========== */}
        <div className="lce-page-actions">
          <button
            type="submit"
            className="crud-add-btn"
            disabled={saving || loading}
          >
            <BsPlusCircleFill aria-hidden="true" />
            <span>{saving ? "Saving..." : "Save LCE Details"}</span>
          </button>
          <button
            type="button"
            className="modal-btn modal-btn--cancel"
            onClick={() => navigate("/projects/costing")}
          >
            Cancel
          </button>
        </div>
      </form>
    )}

      {/* ------------------- Historic Purchases Modal ------------------- */}
      {historyModalItem ? (
        <PurchaseHistoryModal
          itemCode={historyModalItem.itemCode}
          itemName={historyModalItem.itemName}
          itemCategory={historyModalItem.itemCategory}
          onClose={() => setHistoryModalItem(null)}
        />
      ) : null}

      {/* ------------------- Item Deletion Confirmation Modal ------------------- */}
      {deleteModal.open && (
        <ConfirmPopupModal
          open={deleteModal.open}
          type={deleteModal.checking ? "info" : !deleteModal.canDelete ? "danger" : "warning"}
          title={
            deleteModal.checking
              ? "Checking Item Usage..."
              : !deleteModal.canDelete
              ? "Cannot Delete Item from LCE"
              : "Confirm Delete Item"
          }
          maxWidth={!deleteModal.canDelete ? "780px" : "560px"}
          confirmLabel={
            deleteModal.checking || !deleteModal.canDelete
              ? null
              : deleteModal.deleting
              ? "Deleting..."
              : "Delete Item"
          }
          confirmDisabled={deleteModal.deleting}
          cancelLabel={!deleteModal.canDelete ? "Close" : "Cancel"}
          cancelDisabled={deleteModal.deleting}
          onConfirm={handleConfirmDeleteItem}
          onCancel={handleCloseDeleteModal}
        >
          {deleteModal.checking ? (
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                padding: "2rem 1rem",
                gap: "1rem",
                color: "#475569",
              }}
            >
              <div
                style={{
                  width: "36px",
                  height: "36px",
                  border: "3px solid #cbd5e1",
                  borderTopColor: "#2563eb",
                  borderRadius: "50%",
                  animation: "spin 0.8s linear infinite",
                }}
              />
              <p style={{ margin: 0, fontSize: "0.95rem" }}>
                Checking if item <strong>{deleteModal.row?.item_code}</strong> is used in any WIP project quotations or costings...
              </p>
            </div>
          ) : !deleteModal.canDelete ? (
            <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
              <AlertMessage
                type="error"
                message={
                  deleteModal.errorMessage ||
                  "This item cannot be removed from LCE because its LCE cost is currently used in the Work In Progress (WIP) project(s) listed below. You cannot delete this item until those projects are updated or completed."
                }
              />

              <div
                style={{
                  padding: "0.75rem 1rem",
                  backgroundColor: "#f8fafc",
                  borderRadius: "6px",
                  border: "1px solid #e2e8f0",
                  fontSize: "0.9rem",
                  display: "flex",
                  gap: "1.5rem",
                  flexWrap: "wrap",
                }}
              >
                <div>
                  <span style={{ color: "#64748b" }}>Item Code:</span>{" "}
                  <strong style={{ color: "#0f172a" }}>{deleteModal.row?.item_code || "—"}</strong>
                </div>
                {deleteModal.row?.item_name && (
                  <div>
                    <span style={{ color: "#64748b" }}>Item Name:</span>{" "}
                    <strong>{deleteModal.row?.item_name}</strong>
                  </div>
                )}
                {deleteModal.row?.item_category && (
                  <div>
                    <span style={{ color: "#64748b" }}>Category:</span>{" "}
                    <span>{deleteModal.row?.item_category}</span>
                  </div>
                )}
              </div>

              <div>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    marginBottom: "0.5rem",
                  }}
                >
                  <span style={{ fontWeight: 600, fontSize: "0.9rem", color: "#b91c1c" }}>
                    Active WIP Projects ({deleteModal.wipProjects.length})
                  </span>
                  <span style={{ fontSize: "0.8rem", color: "#64748b" }}>
                    Deletion blocked while in Work In Progress
                  </span>
                </div>

                <div
                  style={{
                    maxHeight: "260px",
                    overflowY: "auto",
                    border: "1px solid #e2e8f0",
                    borderRadius: "6px",
                  }}
                >
                  <table className="table table-bordered table-sm mb-0" style={{ fontSize: "0.85rem", width: "100%" }}>
                    <thead style={{ position: "sticky", top: 0, backgroundColor: "#f1f5f9", zIndex: 1 }}>
                      <tr>
                        <th style={{ padding: "0.5rem 0.75rem", color: "#334155" }}>Stage</th>
                        <th style={{ padding: "0.5rem 0.75rem", color: "#334155" }}>Ref. Number</th>
                        <th style={{ padding: "0.5rem 0.75rem", color: "#334155" }}>Project ID</th>
                        <th style={{ padding: "0.5rem 0.75rem", color: "#334155" }}>Project Name</th>
                        <th style={{ padding: "0.5rem 0.75rem", color: "#334155", textAlign: "center" }}>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {deleteModal.wipProjects.map((p, idx) => {
                        const isCosting = p.stage?.toLowerCase().includes("costing");
                        return (
                          <tr key={idx} style={{ backgroundColor: idx % 2 === 0 ? "#ffffff" : "#f8fafc" }}>
                            <td style={{ padding: "0.5rem 0.75rem", whiteSpace: "nowrap" }}>
                              <span
                                style={{
                                  display: "inline-block",
                                  padding: "0.15rem 0.5rem",
                                  borderRadius: "4px",
                                  fontSize: "0.75rem",
                                  fontWeight: 600,
                                  backgroundColor: isCosting ? "#fef3c7" : "#e0e7ff",
                                  color: isCosting ? "#92400e" : "#3730a3",
                                }}
                              >
                                {p.stage}
                              </span>
                            </td>
                            <td style={{ padding: "0.5rem 0.75rem", fontWeight: 600, color: "#1e293b", whiteSpace: "nowrap" }}>
                              {p.reference || "—"}
                            </td>
                            <td style={{ padding: "0.5rem 0.75rem", color: "#475569", whiteSpace: "nowrap" }}>
                              {p.project_code || "—"}
                            </td>
                            <td style={{ padding: "0.5rem 0.75rem", color: "#1e293b" }}>
                              {p.project_name || "—"}
                            </td>
                            <td style={{ padding: "0.5rem 0.75rem", textAlign: "center", whiteSpace: "nowrap" }}>
                              <span
                                style={{
                                  display: "inline-block",
                                  padding: "0.15rem 0.55rem",
                                  borderRadius: "9999px",
                                  fontSize: "0.75rem",
                                  fontWeight: 600,
                                  backgroundColor: "#fed7aa",
                                  color: "#9a3412",
                                }}
                              >
                                {p.status || "Work In Progress"}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
              {deleteModal.errorMessage ? (
                <AlertMessage type="error" message={deleteModal.errorMessage} />
              ) : null}
              <p style={{ margin: 0, fontSize: "0.95rem", color: "#1e293b", lineHeight: 1.5 }}>
                Are you sure you want to remove item <strong>{deleteModal.row?.item_code}</strong>
                {deleteModal.row?.item_name ? ` (${deleteModal.row?.item_name})` : ""} from the LCE table?
              </p>
              <div
                style={{
                  padding: "0.6rem 0.85rem",
                  backgroundColor: "#ecfdf5",
                  borderRadius: "6px",
                  border: "1px solid #a7f3d0",
                  color: "#065f46",
                  fontSize: "0.85rem",
                  display: "flex",
                  alignItems: "center",
                  gap: "0.5rem",
                }}
              >
                <span>✓ Verified: This item is not used in any Work In Progress (WIP) Project Quotations or Costings.</span>
              </div>
            </div>
          )}
        </ConfirmPopupModal>
      )}

      {/* ------------------- Settlement Removal Confirmation Modal ------------------- */}
      {settlementDeleteModal.open && (
        <ConfirmPopupModal
          open={settlementDeleteModal.open}
          type="warning"
          title="Confirm Remove Settlement"
          maxWidth="560px"
          confirmLabel="Remove Settlement"
          cancelLabel="Cancel"
          onConfirm={handleConfirmRemoveSettlement}
          onCancel={handleCloseSettlementDeleteModal}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
            <p style={{ margin: 0, fontSize: "0.95rem", color: "#1e293b", lineHeight: 1.5 }}>
              Are you sure you want to remove this payment settlement record from Payment History?
            </p>

            <div
              style={{
                padding: "0.85rem 1rem",
                backgroundColor: "#f8fafc",
                borderRadius: "8px",
                border: "1px solid #e2e8f0",
                fontSize: "0.88rem",
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: "0.75rem",
              }}
            >
              <div>
                <span style={{ color: "#64748b", display: "block", fontSize: "0.78rem", marginBottom: "2px" }}>
                  Payment Date
                </span>
                <strong style={{ color: "#0f172a" }}>
                  {settlementDeleteModal.row?.settlement_date || "—"}
                </strong>
              </div>
              <div>
                <span style={{ color: "#64748b", display: "block", fontSize: "0.78rem", marginBottom: "2px" }}>
                  Payment Amount ({selectedForeignCurrencyCode})
                </span>
                <strong style={{ color: "#0f172a" }}>
                  {settlementDeleteModal.row?.payment_amount || "0"} {selectedForeignCurrencyCode}
                </strong>
              </div>
              <div>
                <span style={{ color: "#64748b", display: "block", fontSize: "0.78rem", marginBottom: "2px" }}>
                  Bank Exchange Rate
                </span>
                <strong style={{ color: "#0f172a" }}>
                  {settlementDeleteModal.row?.factor || "0"}
                </strong>
              </div>
              <div>
                <span style={{ color: "#64748b", display: "block", fontSize: "0.78rem", marginBottom: "2px" }}>
                  Amount (OMR)
                </span>
                <strong style={{ color: "#0f766e" }}>
                  {toFixed(
                    toNumber(settlementDeleteModal.row?.payment_amount) *
                      toNumber(settlementDeleteModal.row?.factor),
                    2
                  )}{" "}
                  OMR
                </strong>
              </div>
            </div>

            <div
              style={{
                fontSize: "0.82rem",
                color: "#64748b",
                backgroundColor: "#fffbeb",
                border: "1px solid #fef3c7",
                padding: "0.5rem 0.75rem",
                borderRadius: "6px",
              }}
            >
              Note: Removing this settlement will update the balance calculation upon save.
            </div>
          </div>
        </ConfirmPopupModal>
      )}

      {/* Manual Add Item Row Popup */}
      <ConfirmPopupModal
        open={addItemModal.open}
        title="Add Item Row"
        type="info"
        maxWidth="620px"
        confirmLabel="Add Item"
        cancelLabel="Cancel"
        confirmDisabled={!addItemModal.selectedItemId || Boolean(addItemModal.error)}
        onConfirm={handleConfirmAddItemRow}
        onCancel={() =>
          setAddItemModal({
            open: false,
            selectedItemId: "",
            quantity: "1",
            actualCost: "0",
            error: "",
          })
        }
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
          {addItemModal.error ? (
            <AlertMessage type="danger" message={addItemModal.error} />
          ) : null}

          <div>
            <label
              htmlFor="lce-add-item-select"
              style={{
                display: "block",
                fontWeight: 600,
                fontSize: "0.86rem",
                marginBottom: "0.35rem",
                color: "#334155",
              }}
            >
              Item Code _ Item Category _ Item Name *
            </label>
            <Select
              inputId="lce-add-item-select"
              isSearchable
              isClearable
              options={addItemSelectOptions}
              placeholder="Search and select item code _ category _ name..."
              value={
                addItemSelectOptions.find(
                  (o) => String(o.value) === String(addItemModal.selectedItemId)
                ) || null
              }
              isOptionDisabled={(opt) => opt.isLinkedOther || opt.isAlreadyInTable}
              onChange={(opt) => {
                const nextId = opt ? String(opt.value) : "";
                const errMsg = nextId ? validateManualItemSelection(nextId) : "";
                setAddItemModal((prev) => ({
                  ...prev,
                  selectedItemId: nextId,
                  error: errMsg,
                }));
              }}
              menuPortalTarget={typeof document !== "undefined" ? document.body : null}
              menuPosition="fixed"
              styles={{
                control: (base, state) => ({
                  ...base,
                  minHeight: 40,
                  borderColor: state.isFocused ? "#3b82f6" : "#cbd5e1",
                  boxShadow: state.isFocused ? "0 0 0 2px rgba(59,130,246,0.2)" : "none",
                }),
                menuPortal: (base) => ({ ...base, zIndex: 9999 }),
                option: (base, state) => ({
                  ...base,
                  color: state.isDisabled ? "#94a3b8" : state.isSelected ? "#ffffff" : "#1e293b",
                  fontSize: "0.85rem",
                  cursor: state.isDisabled ? "not-allowed" : "pointer",
                }),
              }}
            />
          </div>

          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, minmax(0, 1fr))",
              gap: "0.75rem",
            }}
          >
            <div>
              <label
                htmlFor="lce-add-item-qty"
                style={{
                  display: "block",
                  fontWeight: 600,
                  fontSize: "0.84rem",
                  marginBottom: "0.3rem",
                  color: "#334155",
                }}
              >
                Quantity *
              </label>
              <input
                id="lce-add-item-qty"
                type="number"
                step="any"
                min="0"
                className="form-control"
                value={addItemModal.quantity}
                onChange={(e) =>
                  setAddItemModal((prev) => ({ ...prev, quantity: e.target.value }))
                }
              />
            </div>

            <div>
              <label
                htmlFor="lce-add-item-actual-cost"
                style={{
                  display: "block",
                  fontWeight: 600,
                  fontSize: "0.84rem",
                  marginBottom: "0.3rem",
                  color: "#334155",
                }}
              >
                Actual Cost ({selectedForeignCurrencyCode}) *
              </label>
              <input
                id="lce-add-item-actual-cost"
                type="number"
                step="any"
                min="0"
                className="form-control"
                value={addItemModal.actualCost}
                onChange={(e) =>
                  setAddItemModal((prev) => ({ ...prev, actualCost: e.target.value }))
                }
              />
            </div>

            <div>
              <label
                htmlFor="lce-add-item-total-cost"
                style={{
                  display: "block",
                  fontWeight: 600,
                  fontSize: "0.84rem",
                  marginBottom: "0.3rem",
                  color: "#334155",
                }}
              >
                Total Cost ({selectedForeignCurrencyCode})
              </label>
              <input
                id="lce-add-item-total-cost"
                type="number"
                className="form-control"
                value={toFixed(
                  toNumber(addItemModal.quantity === "" ? "1" : addItemModal.quantity) *
                    toNumber(addItemModal.actualCost),
                  2
                )}
                readOnly
                disabled
                style={{ fontWeight: 700, color: "#0f766e" }}
              />
            </div>
          </div>

          <div
            style={{
              fontSize: "0.8rem",
              color: "#64748b",
              backgroundColor: "#f8fafc",
              border: "1px solid #e2e8f0",
              padding: "0.5rem 0.75rem",
              borderRadius: "6px",
            }}
          >
            Min Cost and Max Cost will be set to <strong>0.00</strong> for manually added items.
          </div>
        </div>
      </ConfirmPopupModal>

      {/* Alert Modal when Actual Cost is below Max Purchase Cost */}
      <ConfirmPopupModal
        open={belowMaxCostModal.open}
        title="Actual Cost Below Max Purchase Cost"
        type="warning"
        maxWidth="680px"
        confirmLabel="Proceed & Save Anyway"
        cancelLabel="Go Back & Adjust"
        extraActions={
          <button
            type="button"
            className="modal-btn"
            style={{ background: "#0f766e", color: "#ffffff" }}
            onClick={() => {
              const updatedItems = items.map((r) => {
                if (
                  (r.item_code_id || r.item_code) &&
                  toNumber(r.max_cost) > 0 &&
                  toNumber(r.actual_cost) < toNumber(r.max_cost)
                ) {
                  const maxVal = toNumber(r.max_cost);
                  const qtyVal = getRowQuantity(r);
                  return {
                    ...r,
                    actual_cost: toFixed(maxVal, 2),
                    total_cost: toFixed(maxVal * qtyVal, 2),
                    lce_cost: toFixed(maxVal * toNumber(form.cost_factor), 2),
                  };
                }
                return r;
              });
              const updatedForm = applyItemsToForm(form, updatedItems, balanceSettlements);
              setItems(updatedItems);
              setForm(updatedForm);
              setBelowMaxCostModal({ open: false, rows: [] });
              handleSave(true, updatedItems, updatedForm);
            }}
          >
            Update to Max Purchase Cost
          </button>
        }
        onConfirm={() => {
          setBelowMaxCostModal({ open: false, rows: [] });
          handleSave(true);
        }}
        onCancel={() => setBelowMaxCostModal({ open: false, rows: [] })}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
          <p style={{ margin: 0, fontSize: "0.9rem", color: "#334155", lineHeight: 1.5 }}>
            The following item(s) have an <strong>Actual Cost</strong> lower than the <strong>Max Purchase Cost</strong> from purchase history. Proceeding will update the LCE cost using this lower value:
          </p>
          <ul
            style={{
              margin: 0,
              paddingLeft: "1.25rem",
              fontSize: "0.85rem",
              color: "#9a3412",
              lineHeight: 1.6,
              maxHeight: "36vh",
              overflowY: "auto",
            }}
          >
            {(belowMaxCostModal.rows || []).map((r, idx) => (
              <li key={`${r.item_code}-${idx}`}>
                <strong>{r.item_code}</strong> {r.item_name ? `(${r.item_name})` : ""}: Actual Cost{" "}
                <strong>{r.actual_cost}</strong> &lt; Max Purchase Cost <strong>{r.max_cost}</strong>
              </li>
            ))}
          </ul>
        </div>
      </ConfirmPopupModal>
    </section>
  );
}

export default LCEAddPage;

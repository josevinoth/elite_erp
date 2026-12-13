import { forwardRef, useEffect, useImperativeHandle, useMemo, useState } from "react";
import {
  BsClockHistory,
  BsExclamationTriangleFill,
  BsPencilSquare,
  BsPlusCircleFill,
  BsTrashFill,
  BsXCircleFill,
} from "react-icons/bs";
import { Card, CardHeader, CardBody } from "./Card";
import ConfirmPopupModal from "./ConfirmPopupModal";
import HistoryModal from "./HistoryModal";
import StockPurchaseItemModal from "../pages/StockPurchaseItemModal";
import {
  checkStockPurchaseItemDelete,
  createStockPurchase,
  createStockPurchaseVendorDetail,
  createVendor,
  createVendorCategory,
  getPlacedStockOrderDetail,
  getStockPurchaseById,
  listItemTypes,
  listLabFurnitureItemCategories,
  listLabFurnitureItems,
  listLcaMeta,
  listPlacedStockOrders,
  listStockPurchaseStatusOptions,
  listUoms,
  listVendorCategories,
  listVendors,
  updateStockPurchase,
  updateStockPurchaseVendorDetail,
} from "../services/crudApi";

const emptyItem = (id) => ({
  rowId: id,
  grn_number: "",
  item_master_id: "",
  item_category_id: "",
  item_category: "",
  item_name: "",
  item_code: "",
  item_code_id: "",
  item_type: "BUY",
  quantity: "",
  unit_price: "",
  total_price: "0.00",
  tax: "5",
  total_after_tax: "0.00",
  uom_id: "",
  po_item_id: null,
  po_order_qty: "",
  combined_label: "",
});

const toNumber = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const toCurrency = (value, digits = 2) =>
  (Math.round((toNumber(value) + Number.EPSILON) * 10 ** digits) / 10 ** digits).toFixed(digits);

const computeRowTotalAfterTax = (total_price, tax, digits = 2) => {
  const tp = toNumber(total_price);
  const t = toNumber(tax);
  return toCurrency(tp + tp * (t / 100), digits);
};

const EMPTY_VENDOR_FORM = {
  vendor_name: "",
  contact_person: "",
  phone_number: "",
  email_id: "",
  address: "",
  category_id: "",
};

function VendorAddModal({ onClose, onVendorCreated, vendorCategoryOptions, onAddCategory }) {
  const [form, setForm] = useState(EMPTY_VENDOR_FORM);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState("");
  const [allVendors, setAllVendors] = useState([]);
  const [addingCategory, setAddingCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState("");
  const [categoryError, setCategoryError] = useState("");

  useEffect(() => {
    listVendors()
      .then((data) => setAllVendors(data.vendors || []))
      .catch(() => setAllVendors([]));
  }, []);

  const duplicateVendorName = useMemo(() => {
    const target = String(form.vendor_name || "").trim().toLowerCase();
    if (!target) return false;
    return allVendors.some(
      (v) => String(v.vendor_name || v.name || "").trim().toLowerCase() === target
    );
  }, [form.vendor_name, allVendors]);

  const onModalChange = (e) => {
    const { name, value } = e.target;
    if (name === "phone_number") {
      setForm((prev) => ({ ...prev, [name]: value.replace(/\D/g, "") }));
      return;
    }
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const handleModalSave = async (e) => {
    e.preventDefault();
    e.stopPropagation();
    setModalError("");
    const vn = String(form.vendor_name || "").trim();
    if (!vn) { setModalError("Vendor name is required."); return; }
    if (!form.category_id) { setModalError("Vendor category is required."); return; }
    if (!String(form.contact_person || "").trim()) { setModalError("Contact person is required."); return; }
    if (!String(form.phone_number || "").trim()) { setModalError("Phone number is required."); return; }
    if (!String(form.email_id || "").trim()) { setModalError("Email is required."); return; }
    if (!String(form.email_id || "").includes("@")) { setModalError("Email must contain '@'."); return; }
    if (!String(form.address || "").trim()) { setModalError("Address is required."); return; }
    if (duplicateVendorName) { setModalError("Vendor name already exists."); return; }
    setSaving(true);
    try {
      const payload = {
        vendor_name: vn,
        contact_person: String(form.contact_person || "").trim(),
        phone_number: String(form.phone_number || "").trim(),
        email_id: String(form.email_id || "").trim(),
        address: String(form.address || "").trim(),
        category_id: form.category_id || null,
      };
      const data = await createVendor(payload);
      onVendorCreated(data.vendor || {});
    } catch (err) {
      setModalError(err?.message || "Failed to create vendor.");
    } finally {
      setSaving(false);
    }
  };

  const handleAddCategory = async () => {
    setCategoryError("");
    const name = String(newCategoryName || "").trim();
    if (!name) { setCategoryError("Category name is required."); return; }
    if (vendorCategoryOptions.some((c) => String(c.name || "").trim().toLowerCase() === name.toLowerCase())) {
      setCategoryError("Category already exists."); return;
    }
    setAddingCategory(true);
    try {
      const data = await createVendorCategory({ name });
      const cat = data.category || {};
      onAddCategory(cat);
      setForm((prev) => ({ ...prev, category_id: String(cat.id || "") }));
      setNewCategoryName("");
    } catch (err) {
      setCategoryError(err?.message || "Failed to add category.");
    } finally {
      setAddingCategory(false);
    }
  };

  return (
    <div className="modal-overlay" onClick={onClose}>
      <Card
        className="modal-card"
        style={{
          maxWidth: 680,
          width: "95%",
          maxHeight: "90vh",
          display: "flex",
          flexDirection: "column",
          padding: 0,
          overflow: "hidden",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <CardHeader style={{ flexShrink: 0 }}>
          <h3 style={{ margin: 0, display: "flex", alignItems: "center", gap: "0.5rem" }}>
            <BsPlusCircleFill />
            Add Vendor
          </h3>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: "none",
              border: "none",
              cursor: "pointer",
              color: "#ffffff",
              fontSize: "1.3rem",
              display: "flex",
              alignItems: "center",
            }}
            aria-label="Close"
          >
            <BsXCircleFill />
          </button>
        </CardHeader>
        <CardBody style={{ padding: "1.25rem 1.5rem", overflowY: "auto", flex: "1 1 auto" }}>
          {modalError ? (
            <p className="users-status users-status--error" style={{ margin: "0 0 1rem", padding: "0.5rem 0.8rem" }}>
              {modalError}
            </p>
          ) : null}
          {duplicateVendorName ? (
            <p className="users-status users-status--warning" style={{ margin: "0 0 1rem", padding: "0.5rem 0.8rem" }}>
              Vendor name already exists.
            </p>
          ) : null}
          <form onSubmit={handleModalSave}>
            <div style={{ display: "flex", flexDirection: "column", gap: "0.85rem" }}>
              <div className="modal-field-row">
                <label className="modal-field-row__label">
                  Vendor Name <span style={{ color: "#ef4444" }}>*</span>
                </label>
                <div className="modal-field-row__control">
                  <input
                    name="vendor_name"
                    className="auth-input"
                    value={form.vendor_name}
                    onChange={onModalChange}
                    placeholder="Enter vendor name"
                    autoFocus
                    required
                  />
                </div>
              </div>

              <div className="modal-field-row modal-field-row--top">
                <label className="modal-field-row__label">
                  Vendor Category <span style={{ color: "#ef4444" }}>*</span>
                </label>
                <div className="modal-field-row__control" style={{ display: "flex", flexDirection: "column", gap: "0.4rem" }}>
                  <select
                    name="category_id"
                    className="auth-input"
                    value={form.category_id}
                    onChange={onModalChange}
                    required
                  >
                    <option value="">Select category</option>
                    {vendorCategoryOptions.map((cat) => (
                      <option key={cat.id} value={cat.id}>{cat.name}</option>
                    ))}
                  </select>
                  <div style={{ display: "flex", gap: "0.4rem", alignItems: "center" }}>
                    <input
                      className="auth-input"
                      placeholder="New category name"
                      value={newCategoryName}
                      onChange={(e) => { setNewCategoryName(e.target.value); setCategoryError(""); }}
                      style={{ flex: 1, minWidth: 0 }}
                    />
                    <button
                      type="button"
                      className="crud-add-btn"
                      style={{ whiteSpace: "nowrap", padding: "0.4rem 0.75rem", fontSize: "0.85rem" }}
                      onClick={handleAddCategory}
                      disabled={addingCategory}
                    >
                      {addingCategory ? "Adding..." : "Add Category"}
                    </button>
                  </div>
                  {categoryError ? (
                    <p style={{ color: "#ef4444", fontSize: "0.8rem", margin: 0 }}>{categoryError}</p>
                  ) : null}
                </div>
              </div>

              <div className="modal-field-row">
                <label className="modal-field-row__label">
                  Contact Person <span style={{ color: "#ef4444" }}>*</span>
                </label>
                <div className="modal-field-row__control">
                  <input
                    name="contact_person"
                    className="auth-input"
                    value={form.contact_person}
                    onChange={onModalChange}
                    placeholder="Contact person name"
                    required
                  />
                </div>
              </div>

              <div className="modal-field-row">
                <label className="modal-field-row__label">
                  Phone Number <span style={{ color: "#ef4444" }}>*</span>
                </label>
                <div className="modal-field-row__control">
                  <input
                    name="phone_number"
                    className="auth-input"
                    type="tel"
                    inputMode="numeric"
                    maxLength={15}
                    value={form.phone_number}
                    onChange={onModalChange}
                    placeholder="Numbers only"
                    required
                  />
                </div>
              </div>

              <div className="modal-field-row">
                <label className="modal-field-row__label">
                  Email <span style={{ color: "#ef4444" }}>*</span>
                </label>
                <div className="modal-field-row__control">
                  <input
                    name="email_id"
                    className="auth-input"
                    type="email"
                    value={form.email_id}
                    onChange={onModalChange}
                    placeholder="vendor@example.com"
                    required
                  />
                </div>
              </div>

              <div className="modal-field-row modal-field-row--top">
                <label className="modal-field-row__label">
                  Address <span style={{ color: "#ef4444" }}>*</span>
                </label>
                <div className="modal-field-row__control">
                  <textarea
                    name="address"
                    className="auth-input modal-form__textarea"
                    rows={2}
                    value={form.address}
                    onChange={onModalChange}
                    placeholder="Vendor address"
                    required
                  />
                </div>
              </div>
            </div>

            <div className="modal-form__actions" style={{ marginTop: "1.25rem", display: "flex", justifyContent: "flex-end", gap: "0.6rem" }}>
              <button type="button" className="modal-btn modal-btn--cancel" onClick={onClose}>
                Cancel
              </button>
              <button type="submit" className="modal-btn modal-btn--save" disabled={saving}>
                {saving ? "Saving..." : "Add Vendor"}
              </button>
            </div>
          </form>
        </CardBody>
      </Card>
    </div>
  );
}

const SupplierPurchaseSection = forwardRef(function SupplierPurchaseSection({
  initialVendorDetailId = null,
  stockPurchaseOptions = [],
  costFactor = 0,
  selectedForeignCurrencyCode = "FC",
  currencyOptions = [],
  foreignCurrencyId = "",
  onForeignCurrencyChange,
  onPurchaseSynced,
  onItemsChanged,
}, ref) {
  const [notes, setNotes] = useState("");
  const [poOptions, setPoOptions] = useState([]);
  const [selectedPoId, setSelectedPoId] = useState("");
  const [selectedPo, setSelectedPo] = useState(null);
  const [loadingPo, setLoadingPo] = useState(false);

  const [vendorFormValues, setVendorFormValues] = useState({
    vendor_id: "",
    invoice_number: "",
    invoice_date: "",
    total_value: "0",
  });
  const [vendorOptions, setVendorOptions] = useState([]);
  const [vendorCategoryOptions, setVendorCategoryOptions] = useState([]);
  const [uomOptions, setUomOptions] = useState([]);
  const [itemTypeOptions, setItemTypeOptions] = useState([]);
  const [categoryOptions, setCategoryOptions] = useState([]);
  const [itemMasterOptions, setItemMasterOptions] = useState([]);
  const [items, setItems] = useState([emptyItem(1)]);
  const [nextItemId, setNextItemId] = useState(2);
  const [savedPurchaseDetailId, setSavedPurchaseDetailId] = useState(null);
  const [spNumber, setSpNumber] = useState("");

  const [statusId, setStatusId] = useState("");
  const [statusOptions, setStatusOptions] = useState([]);
  const [fallbackCurrencies, setFallbackCurrencies] = useState([]);
  const [savingPurchaseDetails, setSavingPurchaseDetails] = useState(false);
  const [savingItems, setSavingItems] = useState(false);
  const [purchaseStatus, setPurchaseStatus] = useState("");
  const [itemsStatus, setItemsStatus] = useState("");
  const [currencyError, setCurrencyError] = useState(false);

  const [showVendorModal, setShowVendorModal] = useState(false);
  const [showItemModal, setShowItemModal] = useState(false);
  const [itemToEdit, setItemToEdit] = useState(null);
  const [checkingDeleteRowId, setCheckingDeleteRowId] = useState(null);
  const [deleteDialog, setDeleteDialog] = useState({
    open: false,
    rowId: null,
    mode: "confirm",
    title: "",
    message: "",
  });
  const [lceCostAlertModal, setLceCostAlertModal] = useState({
    open: false,
    updates: [],
  });
  const [historyModal, setHistoryModal] = useState({
    open: false,
    modelName: "",
    objectId: null,
    recordLabel: "",
  });

  useEffect(() => {
    let alive = true;
    Promise.all([
      listVendors(),
      listLabFurnitureItems(),
      listLabFurnitureItemCategories(),
      listUoms(),
      listItemTypes(),
      listVendorCategories(),
      listPlacedStockOrders(),
      listStockPurchaseStatusOptions(),
      listLcaMeta().catch(() => ({ currencies: [] })),
    ])
      .then(([vendorData, itemData, categoryData, uomData, itemTypeData, vendorCatData, poData, statusData, lcaMeta]) => {
        if (!alive) return;
        setVendorOptions(vendorData.vendors || []);
        setItemMasterOptions(itemData.lab_furniture_items || []);
        setCategoryOptions(categoryData.item_categories || []);
        setUomOptions(Array.isArray(uomData) ? uomData : (uomData.uoms || []));
        setItemTypeOptions(Array.isArray(itemTypeData) ? itemTypeData : (itemTypeData?.item_types || []));
        setVendorCategoryOptions(vendorCatData.categories || []);
        setPoOptions(poData.orders || []);
        const opts = statusData.status_options || [];
        setStatusOptions(opts);
        const pendingOpt = opts.find((o) => String(o.name || "").trim().toLowerCase() === "pending");
        if (pendingOpt) {
          setStatusId((prev) => prev || String(pendingOpt.id));
        }
        const metaCurrencies = Array.isArray(lcaMeta?.currencies)
          ? lcaMeta.currencies.map((c) => ({
              value: c.id,
              label: c.label || `${c.country_name} - ${c.currency_code}`,
              currency_code: c.currency_code,
            }))
          : [];
        setFallbackCurrencies(metaCurrencies);
      })
      .catch(() => { });

    return () => { alive = false; };
  }, []);

  const loadPurchaseById = async (purchaseId) => {
    if (!purchaseId) return;
    try {
      const data = await getStockPurchaseById(purchaseId);
      const record = data.stock_purchase || {};
      const vendorDetail = record.vendor_detail || {};
      const loadedItems = Array.isArray(record.items)
        ? record.items.map((item, index) => {
          const tp = item.total_price || "0";
          const tax = item.tax !== undefined && item.tax !== null && item.tax !== "" ? item.tax : "5";
          return {
            rowId: item.id || index + 1,
            id: item.id,
            grn_number: item.grn_number || "",
            item_master_id: item.item_master_id ? String(item.item_master_id) : (item.item_code_id ? String(item.item_code_id) : ""),
            item_category_id: item.item_category_id ? String(item.item_category_id) : "",
            item_category: item.item_category || "",
            item_name: item.item_name || "",
            item_code: item.item_code || "",
            item_code_id: item.item_code_id ? String(item.item_code_id) : (item.item_master_id ? String(item.item_master_id) : ""),
            item_type: item.item_type || "BUY",
            quantity: item.purchase_qty || item.quantity || "0",
            unit_price: item.unit_price || "0",
            total_price: tp,
            tax: tax,
            total_after_tax: item.total_after_tax || computeRowTotalAfterTax(tp, tax),
            lce_estimate_id: item.lce_estimate_id || null,
            uom_id: item.uom_id ? String(item.uom_id) : "",
            po_item_id: item.po_item_id || null,
            po_order_qty: item.po_order_qty || "",
            combined_label: item.combined_label || "",
          };
        })
        : [];

      const poId = vendorDetail.purchase_order_id || record.purchase_order_id || "";
      setSelectedPoId(poId ? String(poId) : "");
      if (poId) {
        getPlacedStockOrderDetail(poId)
          .then((pData) => setSelectedPo(pData.order || null))
          .catch(() => setSelectedPo(null));
      } else {
        setSelectedPo(null);
      }

      setVendorFormValues({
        vendor_id: vendorDetail.vendor_id ? String(vendorDetail.vendor_id) : "",
        invoice_number: vendorDetail.invoice_number || "",
        invoice_date: vendorDetail.invoice_date || "",
        total_value: vendorDetail.total_value || "",
      });
      setSpNumber(record.purchase_number || `SPV${String(purchaseId).padStart(4, "0")}`);
      setSavedPurchaseDetailId(vendorDetail.id || Number(purchaseId));
      setNotes(record.notes || "");
      setItems(loadedItems.length ? loadedItems : [emptyItem(1)]);
      setNextItemId((loadedItems.reduce((max, row) => Math.max(max, Number(row.rowId) || 0), 0) || 0) + 1);
      setStatusId((prev) => (record.status_id ? String(record.status_id) : prev));

      if (onPurchaseSynced) {
        const persistedItems = loadedItems.filter((r) => r.id);
        onPurchaseSynced({
          vendorDetailId: vendorDetail.id || Number(purchaseId),
          items: persistedItems,
          itemIds: persistedItems.map((r) => r.id),
        });
      }
    } catch (err) {
      setPurchaseStatus(err?.message || "Failed to load purchase details.");
    }
  };

  useEffect(() => {
    if (initialVendorDetailId) {
      loadPurchaseById(initialVendorDetailId);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialVendorDetailId]);

  const isOmr = String(selectedForeignCurrencyCode || "").toUpperCase() === "OMR";
  const currencyDecimals = isOmr ? 3 : 2;

  const computedItemsTotalValue = useMemo(() => {
    const total = items.reduce((sum, row) => sum + toNumber(row.total_price), 0);
    return toCurrency(total, currencyDecimals);
  }, [items, currencyDecimals]);

  const computedTotalAfterTax = useMemo(() => {
    const total = items.reduce((sum, row) => sum + toNumber(row.total_after_tax), 0);
    return toCurrency(total, currencyDecimals);
  }, [items, currencyDecimals]);

  const handleVendorChange = (event) => {
    const { name, value } = event.target;
    setPurchaseStatus("");
    setVendorFormValues((prev) => ({ ...prev, [name]: value }));
  };

  const handlePoChange = async (e) => {
    const poId = e.target.value;
    setSelectedPoId(poId);
    if (!poId) {
      setSelectedPo(null);
      return;
    }
    setLoadingPo(true);
    setItemsStatus("");
    try {
      const data = await getPlacedStockOrderDetail(poId);
      const po = data.order || {};
      setSelectedPo(po);

      if (po.vendor_id) {
        setVendorFormValues((prev) => ({
          ...prev,
          vendor_id: String(po.vendor_id),
          invoice_date: prev.invoice_date || new Date().toISOString().split("T")[0],
        }));
      }

      const poItems = Array.isArray(data.items) ? data.items : (po.items || []);
      if (poItems.length > 0) {
        const mappedItems = poItems.map((pi, idx) => {
          const master = itemMasterOptions.find(
            (m) =>
              String(m.id) === String(pi.item_code_ref_id) ||
              String(m.item_code || "").trim().toLowerCase() === String(pi.item_code || "").trim().toLowerCase()
          );
          const orderQty = toNumber(pi.order_qty);
          const balanceQty = pi.balance_qty !== undefined ? toNumber(pi.balance_qty) : orderQty;
          const defaultQty = balanceQty > 0 ? String(balanceQty) : String(orderQty);

          return {
            rowId: idx + 1,
            grn_number: "",
            po_item_id: pi.id,
            po_order_qty: String(orderQty),
            combined_label: pi.combined_label || `${pi.item_code} _ ${pi.item_category} _ ${pi.item_name}`,
            item_master_id: master ? String(master.id) : (pi.item_code_ref_id ? String(pi.item_code_ref_id) : ""),
            item_code_id: master ? String(master.id) : (pi.item_code_ref_id ? String(pi.item_code_ref_id) : ""),
            item_code: pi.item_code || (master?.item_code || ""),
            item_category_id: master ? String(master.item_category_id || "") : "",
            item_category: pi.item_category || (master?.item_category || ""),
            item_name: pi.item_name || (master?.item_name || ""),
            item_type: master?.item_type || "BUY",
            uom_id: master?.uom_id ? String(master.uom_id) : "",
            quantity: defaultQty,
            unit_price: "",
            tax: "5",
            total_price: "0.00",
            total_after_tax: "0.00",
          };
        });
        setItems(mappedItems);
        setNextItemId(mappedItems.length + 1);
        setItemsStatus(`Loaded ${mappedItems.length} item(s) from Purchase Order ${po.order_code}. Save Purchase Details, then enter Cost & Save Purchase Items.`);
      }
    } catch (err) {
      setItemsStatus(err?.message || "Failed to load Purchase Order details.");
    } finally {
      setLoadingPo(false);
    }
  };

  const handleSavePurchaseDetails = async () => {
    setPurchaseStatus("");
    if (!vendorFormValues.vendor_id) {
      setPurchaseStatus("Select supplier/vendor before saving purchase details.");
      return;
    }
    if (!String(vendorFormValues.invoice_number || "").trim()) {
      setPurchaseStatus("Invoice number is required.");
      return;
    }
    if (!String(vendorFormValues.invoice_date || "").trim()) {
      setPurchaseStatus("Invoice date is required.");
      return;
    }
    if (!statusId) {
      setPurchaseStatus("Status is required.");
      return;
    }

    setSavingPurchaseDetails(true);
    try {
      const payload = {
        vendor_id: vendorFormValues.vendor_id,
        purchase_order_id: selectedPoId || null,
        invoice_number: vendorFormValues.invoice_number,
        invoice_date: vendorFormValues.invoice_date,
        total_value: computedItemsTotalValue,
        total_after_tax: computedTotalAfterTax,
        status_id: statusId || null,
        notes,
      };
      const data = savedPurchaseDetailId
        ? await updateStockPurchaseVendorDetail(savedPurchaseDetailId, payload)
        : await createStockPurchaseVendorDetail(payload);
      const vdId = data.vendor_detail?.id || savedPurchaseDetailId;
      setSavedPurchaseDetailId(vdId);
      setSpNumber(data.vendor_detail?.purchase_id || `SPV${String(vdId).padStart(4, "0")}`);
      setPurchaseStatus(savedPurchaseDetailId ? "Purchase details updated." : "Purchase details saved. You can now add/save purchase items.");
      if (onPurchaseSynced && vdId) {
        onPurchaseSynced({ vendorDetailId: vdId, items: null, itemIds: null });
      }
    } catch (error) {
      const message = error?.message || "Failed to save purchase details.";
      setPurchaseStatus(message);
    } finally {
      setSavingPurchaseDetails(false);
    }
  };

  useEffect(() => {
    if (onItemsChanged) {
      onItemsChanged(items);
    }
  }, [items, onItemsChanged]);

  const validateFields = () => {
    setPurchaseStatus("");
    setItemsStatus("");
    if (!vendorFormValues.vendor_id) {
      const msg = "Supplier / Vendor is mandatory.";
      setPurchaseStatus(msg);
      return { ok: false, message: msg };
    }
    if (!String(vendorFormValues.invoice_number || "").trim()) {
      const msg = "Invoice Number is mandatory.";
      setPurchaseStatus(msg);
      return { ok: false, message: msg };
    }
    if (!String(vendorFormValues.invoice_date || "").trim()) {
      const msg = "Invoice Date is mandatory.";
      setPurchaseStatus(msg);
      return { ok: false, message: msg };
    }
    if (!statusId) {
      const msg = "Status is mandatory.";
      setPurchaseStatus(msg);
      return { ok: false, message: msg };
    }
    const validItems = items.filter((row) => String(row.item_master_id || row.item_code_id || "").trim());
    if (!validItems.length) {
      const msg = "At least one purchase item is required.";
      setItemsStatus(msg);
      return { ok: false, message: msg };
    }
    for (const row of validItems) {
      const label = row.item_code || row.item_name || "Item";
      if (!row.uom_id) {
        const msg = `UOM is mandatory for ${label}.`;
        setItemsStatus(msg);
        return { ok: false, message: msg };
      }
      if (toNumber(row.quantity) <= 0) {
        const msg = `Qty Received must be greater than 0 for ${label}.`;
        setItemsStatus(msg);
        return { ok: false, message: msg };
      }
      if (toNumber(row.unit_price) < 0) {
        const msg = `Unit Price cannot be negative for ${label}.`;
        setItemsStatus(msg);
        return { ok: false, message: msg };
      }
    }
    return { ok: true, validItems };
  };

  const persistAllToBackend = async () => {
    const check = validateFields();
    if (!check.ok) {
      return check;
    }

    const cleanedItems = check.validItems.map((row) => ({
      id: row.rowId,
      grn_number: row.grn_number || "",
      item_category_id: row.item_category_id || null,
      item_category: row.item_category,
      item_name: row.item_name,
      item_code: row.item_code,
      item_code_id: row.item_code_id || row.item_master_id || null,
      item_master_id: row.item_master_id || row.item_code_id || null,
      item_type: row.item_type || "BUY",
      quantity: row.quantity || "0",
      purchase_qty: row.quantity || "0",
      unit_price: row.unit_price || "0",
      total_price: row.total_price || "0",
      tax: "0",
      total_after_tax: row.total_price || "0",
      uom_id: row.uom_id || null,
      po_item_id: row.po_item_id || null,
    }));

    const totalVal = toCurrency(cleanedItems.reduce((acc, r) => acc + (toNumber(r.total_price) || 0), 0));
    const payload = {
      notes,
      vendor_id: vendorFormValues.vendor_id,
      vendor_detail_id: savedPurchaseDetailId || null,
      purchase_order_id: selectedPoId || null,
      invoice_number: vendorFormValues.invoice_number,
      invoice_date: vendorFormValues.invoice_date,
      items: cleanedItems,
      status_id: statusId || null,
      total_value: totalVal,
      total_after_tax: totalVal,
    };

    try {
      setSavingItems(true);
      setItemsStatus("");
      const successData = savedPurchaseDetailId
        ? await updateStockPurchase(savedPurchaseDetailId, payload)
        : await createStockPurchase(payload);

      const savedSP = successData?.stock_purchase || {};
      const savedId = savedSP?.id || savedPurchaseDetailId;
      if (savedId) setSavedPurchaseDetailId(savedId);
      if (savedSP?.purchase_number) setSpNumber(savedSP.purchase_number);

      const serverItems = Array.isArray(savedSP?.items) ? savedSP.items : [];
      const syncedRows = serverItems.map((item, idx) => {
        const tp = item.total_price || "0";
        return {
          rowId: item.id || idx + 1,
          id: item.id,
          grn_number: item.grn_number || "",
          item_master_id: item.item_master_id ? String(item.item_master_id) : (item.item_code_id ? String(item.item_code_id) : ""),
          item_category_id: item.item_category_id ? String(item.item_category_id) : "",
          item_category: item.item_category || "",
          item_name: item.item_name || "",
          item_code: item.item_code || "",
          item_code_id: item.item_code_id ? String(item.item_code_id) : (item.item_master_id ? String(item.item_master_id) : ""),
          item_type: item.item_type || "BUY",
          quantity: item.purchase_qty || item.quantity || "0",
          unit_price: item.unit_price || "0",
          total_price: tp,
          tax: "0",
          total_after_tax: tp,
          lce_estimate_id: item.lce_estimate_id || null,
          uom_id: item.uom_id ? String(item.uom_id) : "",
          po_item_id: item.po_item_id || null,
          po_order_qty: item.po_order_qty || "",
          combined_label: item.combined_label || "",
        };
      });
      if (syncedRows.length) {
        setItems(syncedRows);
        setNextItemId((syncedRows.reduce((max, row) => Math.max(max, Number(row.rowId) || 0), 0) || 0) + 1);
      }

      const lceUpdates = Array.isArray(successData?.lce_cost_updates) ? successData.lce_cost_updates : [];
      if (lceUpdates.length > 0) {
        setLceCostAlertModal({ open: true, updates: lceUpdates });
      }
      setPurchaseStatus("Purchase details saved.");
      setItemsStatus("Purchase items saved.");
      return {
        ok: true,
        vendorDetailId: savedId,
        items: serverItems,
        itemIds: serverItems.map((i) => i.id),
      };
    } catch (error) {
      const msg = error?.message || "Failed to save purchase details and items.";
      setItemsStatus(msg);
      return { ok: false, message: msg };
    } finally {
      setSavingItems(false);
    }
  };

  useImperativeHandle(ref, () => ({
    validateFields,
    persistAll: persistAllToBackend,
  }));

  const persistItemsToBackend = async (newItems) => {
    if (!savedPurchaseDetailId) {
      setItemsStatus("Please save Purchase Details first.");
      return;
    }
    const cleanedItems = newItems
      .filter((row) => String(row.item_master_id || row.item_code_id || "").trim())
      .map((row) => ({
        id: row.rowId,
        grn_number: row.grn_number || "",
        item_category_id: row.item_category_id || null,
        item_category: row.item_category,
        item_name: row.item_name,
        item_code: row.item_code,
        item_code_id: row.item_code_id || row.item_master_id || null,
        item_master_id: row.item_master_id || row.item_code_id || null,
        item_type: row.item_type || "BUY",
        quantity: row.quantity || "0",
        purchase_qty: row.quantity || "0",
        unit_price: row.unit_price || "0",
        total_price: row.total_price || "0",
        tax: row.tax || "0",
        total_after_tax: row.total_after_tax || "0",
        uom_id: row.uom_id || null,
        po_item_id: row.po_item_id || null,
      }));

    if (!cleanedItems.length) {
      setItemsStatus("Add at least one item before saving.");
      return;
    }

    const totalVal = toCurrency(cleanedItems.reduce((acc, r) => acc + (toNumber(r.total_price) || 0), 0));
    const totalAfterTax = toCurrency(cleanedItems.reduce((acc, r) => acc + (toNumber(r.total_after_tax) || 0), 0));

    const payload = {
      notes,
      vendor_id: vendorFormValues.vendor_id,
      vendor_detail_id: savedPurchaseDetailId,
      purchase_order_id: selectedPoId || null,
      invoice_number: vendorFormValues.invoice_number,
      invoice_date: vendorFormValues.invoice_date,
      items: cleanedItems,
      status_id: statusId || null,
      total_value: totalVal,
      total_after_tax: totalAfterTax,
    };

    try {
      setSavingItems(true);
      setItemsStatus("");
      const successData = savedPurchaseDetailId
        ? await updateStockPurchase(savedPurchaseDetailId, payload)
        : await createStockPurchase(payload);

      const savedSP = successData?.stock_purchase || {};
      const savedId = savedSP?.id || savedPurchaseDetailId;
      if (savedSP?.purchase_number) setSpNumber(savedSP.purchase_number);

      const serverItems = Array.isArray(savedSP?.items) ? savedSP.items : [];
      const syncedRows = serverItems.map((item, idx) => {
        const tp = item.total_price || "0";
        const tax = item.tax !== undefined && item.tax !== null && item.tax !== "" ? item.tax : "5";
        return {
          rowId: item.id || idx + 1,
          id: item.id,
          grn_number: item.grn_number || "",
          item_master_id: item.item_master_id ? String(item.item_master_id) : (item.item_code_id ? String(item.item_code_id) : ""),
          item_category_id: item.item_category_id ? String(item.item_category_id) : "",
          item_category: item.item_category || "",
          item_name: item.item_name || "",
          item_code: item.item_code || "",
          item_code_id: item.item_code_id ? String(item.item_code_id) : (item.item_master_id ? String(item.item_master_id) : ""),
          item_type: item.item_type || "BUY",
          quantity: item.purchase_qty || item.quantity || "0",
          unit_price: item.unit_price || "0",
          total_price: tp,
          tax: tax,
          total_after_tax: item.total_after_tax || computeRowTotalAfterTax(tp, tax),
          lce_estimate_id: item.lce_estimate_id || null,
          uom_id: item.uom_id ? String(item.uom_id) : "",
          po_item_id: item.po_item_id || null,
          po_order_qty: item.po_order_qty || "",
          combined_label: item.combined_label || "",
        };
      });
      if (syncedRows.length) {
        setItems(syncedRows);
        setNextItemId((syncedRows.reduce((max, row) => Math.max(max, Number(row.rowId) || 0), 0) || 0) + 1);
      }

      if (onPurchaseSynced) {
        onPurchaseSynced({
          vendorDetailId: savedId,
          items: serverItems,
          itemIds: serverItems.map((i) => i.id),
        });
      }

      const lceUpdates = Array.isArray(successData?.lce_cost_updates) ? successData.lce_cost_updates : [];
      if (lceUpdates.length > 0) {
        setLceCostAlertModal({ open: true, updates: lceUpdates });
      }
      setItemsStatus("Purchase items saved & synced to LCA.");
    } catch (error) {
      setItemsStatus(error?.message || "Failed to save purchase items.");
    } finally {
      setSavingItems(false);
    }
  };

  const handleItemValueChange = (rowId, key, value) => {
    setItems((prev) =>
      prev.map((row) => {
        if (row.rowId !== rowId) return row;
        const next = { ...row, [key]: value };
        if (key === "quantity" || key === "unit_price") {
          next.total_price = toCurrency(toNumber(next.quantity) * toNumber(next.unit_price), currencyDecimals);
        }
        if (key === "quantity" || key === "unit_price" || key === "tax") {
          next.total_after_tax = computeRowTotalAfterTax(next.total_price, next.tax, currencyDecimals);
        }
        return next;
      })
    );
  };

  const handleSaveItemFromModal = async (savedItem) => {
    let updatedItems = [];
    if (savedItem.rowId) {
      updatedItems = items.map((row) => (row.rowId === savedItem.rowId ? { ...row, ...savedItem } : row));
    } else {
      const isSingleEmptyStub =
        items.length === 1 &&
        !items[0].item_code &&
        !items[0].item_master_id &&
        !items[0].item_code_id &&
        !items[0].item_name;

      const newRow = {
        ...savedItem,
        rowId: isSingleEmptyStub ? items[0].rowId : nextItemId,
      };

      if (isSingleEmptyStub) {
        updatedItems = [newRow];
      } else {
        setNextItemId((id) => id + 1);
        updatedItems = [...items, newRow];
      }
    }

    setItems(updatedItems);
    if (updatedItems.length && savedPurchaseDetailId) {
      await persistItemsToBackend(updatedItems);
    }
  };

  const deleteItemRow = async (rowId) => {
    if (!savedPurchaseDetailId) return;
    const row = items.find((r) => r.rowId === rowId);
    if (!row) return;

    if (row?.lce_estimate_id) {
      setDeleteDialog({
        open: true,
        rowId,
        mode: "warning",
        title: "Cannot Delete GRN Row",
        message: "This GRN row is linked to an LCE estimate. Delink it first, then try again.",
      });
      return;
    }

    const isPersistedRow = String(row.rowId || "").trim().length > 0 && String(row.rowId).match(/^\d+$/) && row.id;
    if (isPersistedRow) {
      setCheckingDeleteRowId(rowId);
      try {
        const check = await checkStockPurchaseItemDelete(rowId);
        if (!check?.can_delete) {
          setDeleteDialog({
            open: true,
            rowId,
            mode: "warning",
            title: "Deletion Restricted",
            message: check?.message || "This GRN row is linked downstream and cannot be deleted.",
          });
          return;
        }
      } catch (error) {
        setDeleteDialog({
          open: true,
          rowId,
          mode: "warning",
          title: "Delete Check Failed",
          message: error?.message || "Unable to validate downstream links for this GRN row right now.",
        });
        return;
      } finally {
        setCheckingDeleteRowId(null);
      }
    }

    setDeleteDialog({
      open: true,
      rowId,
      mode: "confirm",
      title: "Delete Purchase Item Row",
      message: `Are you sure you want to delete GRN row ${row.grn_number || `#${rowId}`}?`,
    });
  };

  const confirmDeleteItemRow = async () => {
    const rowId = deleteDialog.rowId;
    setDeleteDialog({ open: false, rowId: null, mode: "confirm", title: "", message: "" });
    if (!rowId) return;
    const updated = items.filter((r) => r.rowId !== rowId);
    setItems(updated.length ? updated : [emptyItem(1)]);
    if (updated.length) {
      await persistItemsToBackend(updated);
    }
  };

  const resolvedCurrencyOptions = currencyOptions.length ? currencyOptions : fallbackCurrencies;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: "1rem" }}>
      {/* Purchase / Supplier Details */}
      <div
        style={{
          border: "1px solid #e2e8f0",
          borderRadius: "8px",
          padding: "1rem",
          background: "#ffffff",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: "0.8rem" }}>
          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem" }}>
            <h4 style={{ margin: 0, color: "#0f172a" }}>Supplier & Purchase Details</h4>
            {spNumber ? (
              <span style={{ color: "#0ea5e9", fontWeight: 700, fontSize: "0.9rem" }}>[{spNumber}]</span>
            ) : null}
          </div>
          {savedPurchaseDetailId ? (
            <button
              type="button"
              className="users-action users-action--history"
              style={{ width: "auto", padding: "0 0.65rem", gap: "0.35rem", fontSize: "0.8rem", fontWeight: 600 }}
              onClick={() =>
                setHistoryModal({
                  open: true,
                  modelName: "StockPurchaseVendorDetail",
                  objectId: savedPurchaseDetailId,
                  recordLabel: spNumber || vendorFormValues.invoice_number || `#${savedPurchaseDetailId}`,
                })
              }
              title="View Purchase Details Change History"
            >
              <BsClockHistory aria-hidden="true" />
              <span>History</span>
            </button>
          ) : null}
        </div>

        <div className="modal-form__row stock-purchase-add-form__purchase-details-row">
          <div className="modal-form__row">
            <label className="modal-form__label" htmlFor="lca-sp-po-id">
              <span>Purchase Order (PO)</span>
              {selectedPo?.status ? (
                <span
                  style={{
                    marginLeft: "0.4rem",
                    padding: "0.1rem 0.45rem",
                    fontSize: "0.72rem",
                    borderRadius: "4px",
                    background: selectedPo.status === "Order Received" ? "#dcfce7" : "#e0f2fe",
                    color: selectedPo.status === "Order Received" ? "#166534" : "#0369a1",
                    fontWeight: 600,
                  }}
                >
                  {selectedPo.status}
                </span>
              ) : null}
            </label>
            <select
              id="lca-sp-po-id"
              className="auth-input"
              value={selectedPoId}
              onChange={handlePoChange}
              disabled={loadingPo}
            >
              <option value="">Select PO (Direct Purchase / Manual)</option>
              {poOptions
                .filter(
                  (po) =>
                    po.status === "Order Placed" ||
                    po.status === "Order Partially Received" ||
                    String(po.id) === String(selectedPoId)
                )
                .map((po) => (
                  <option key={po.id} value={po.id}>
                    {po.order_code || `PO #${po.id}`} — {po.vendor_name || "Vendor"} ({po.status})
                  </option>
                ))}
            </select>
          </div>

          <div className="modal-form__row">
            <label className="modal-form__label" htmlFor="lca-sp-vendor-id">
              <span>Supplier / Vendor <span style={{ color: "#ef4444" }}>*</span></span>
            </label>
            <div className="purchase-details-vendor-row">
              <select
                id="lca-sp-vendor-id"
                name="vendor_id"
                className="auth-input"
                style={{ flex: 1 }}
                value={vendorFormValues.vendor_id}
                onChange={handleVendorChange}
              >
                <option value="">Select supplier / vendor</option>
                {vendorOptions.map((vendor) => (
                  <option key={vendor.id} value={vendor.id}>
                    {vendor.vendor_name || vendor.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="crud-add-btn"
                onClick={() => setShowVendorModal(true)}
                title="Add new vendor"
              >
                <BsPlusCircleFill />
                Add
              </button>
            </div>
          </div>

          <div className="modal-form__row">
            <label className="modal-form__label" htmlFor="lca-sp-invoice-number">
              Invoice Number <span style={{ color: "#ef4444" }}>*</span>
            </label>
            <input
              id="lca-sp-invoice-number"
              name="invoice_number"
              type="text"
              className="auth-input"
              value={vendorFormValues.invoice_number}
              onChange={handleVendorChange}
            />
          </div>

          <div className="modal-form__row">
            <label className="modal-form__label" htmlFor="lca-sp-invoice-date">
              Invoice Date <span style={{ color: "#ef4444" }}>*</span>
            </label>
            <input
              id="lca-sp-invoice-date"
              name="invoice_date"
              type="date"
              className="auth-input"
              value={vendorFormValues.invoice_date}
              onChange={handleVendorChange}
            />
          </div>

          <div className="modal-form__row">
            <label className="modal-form__label" htmlFor="lca-sp-status">
              <span>Status <span style={{ color: "#ef4444" }}>*</span></span>
            </label>
            <select
              id="lca-sp-status"
              className="auth-input"
              value={statusId}
              onChange={(e) => setStatusId(e.target.value)}
              required
            >
              <option value="">Select status</option>
              {statusOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.name}
                </option>
              ))}
            </select>
          </div>

          <div className="modal-form__row">
            <label className="modal-form__label" htmlFor="lca-sp-total-value">
              Total Cost ({selectedForeignCurrencyCode})
            </label>
            <input
              id="lca-sp-total-value"
              type="number"
              className="auth-input auth-input--readonly"
              value={computedItemsTotalValue}
              readOnly
              disabled
            />
          </div>
        </div>

        <div className="modal-form__row" style={{ marginTop: "0.75rem" }}>
          <label className="modal-form__label" htmlFor="lca-sp-notes">Notes</label>
          <textarea
            id="lca-sp-notes"
            className="auth-input modal-form__textarea"
            rows={2}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>

        {purchaseStatus ? (
          <div style={{ display: "flex", justifyContent: "flex-start", alignItems: "center", marginTop: "0.75rem" }}>
            <span style={{ fontSize: "0.85rem", fontWeight: 600, color: purchaseStatus.toLowerCase().includes("saved") || purchaseStatus.toLowerCase().includes("updated") || purchaseStatus.toLowerCase().includes("added") ? "#16a34a" : "#dc2626" }}>
              {purchaseStatus}
            </span>
          </div>
        ) : null}
      </div>

      {/* Purchase Items Table */}
      <div
        style={{
          border: "1px solid #e2e8f0",
          borderRadius: "8px",
          padding: "1rem",
          background: "#ffffff",
        }}
      >
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.75rem", flexWrap: "wrap", marginBottom: "0.6rem" }}>
          <h4 style={{ margin: 0, color: "#0f172a" }}>Purchase Items (GRN)</h4>
          <div style={{ display: "flex", alignItems: "center", gap: "0.6rem", flexWrap: "wrap" }}>
            <div style={{ display: "flex", alignItems: "center", gap: "0.4rem" }}>
              <label
                htmlFor="lca-items-currency"
                style={{ fontSize: "0.85rem", fontWeight: 600, color: "#334155", margin: 0, whiteSpace: "nowrap" }}
              >
                Currency:
              </label>
              <select
                id="lca-items-currency"
                className="auth-input"
                style={{
                  minWidth: "180px",
                  padding: "0.35rem 0.6rem",
                  ...(currencyError
                    ? {
                        border: "2px solid #ef4444",
                        boxShadow: "0 0 0 3px rgba(239, 68, 68, 0.18)",
                        backgroundColor: "#fef2f2",
                      }
                    : {}),
                }}
                value={foreignCurrencyId || ""}
                onChange={(e) => {
                  setItemsStatus("");
                  setCurrencyError(false);
                  onForeignCurrencyChange && onForeignCurrencyChange(e.target.value);
                }}
              >
                <option value="">Select currency</option>
                {resolvedCurrencyOptions.map((o) => (
                  <option key={o.value} value={o.value}>
                    {o.label}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="button"
              className="crud-add-btn"
              onClick={() => {
                if (!foreignCurrencyId) {
                  setCurrencyError(true);
                  setItemsStatus("Please select Currency before adding items.");
                  document.getElementById("lca-items-currency")?.focus();
                  return;
                }
                setCurrencyError(false);
                setItemToEdit(null);
                setShowItemModal(true);
              }}
              disabled={savingItems}
              title="Add Item Row"
            >
              <BsPlusCircleFill aria-hidden="true" /> Add Item
            </button>
          </div>
        </div>

        <div className="users-table-wrap" style={{ overflowX: "auto" }}>
          <table className="users-table" style={{ minWidth: "100%" }}>
            <thead>
              <tr>
                <th style={{ minWidth: "240px" }}>Item (Code _ Category _ Name)</th>
                <th>GRN No.</th>
                <th>UOM</th>
                {selectedPoId ? <th style={{ textAlign: "right" }}>Qty Ordered</th> : null}
                <th style={{ minWidth: "120px", textAlign: "right", whiteSpace: "nowrap" }}>Qty Received *</th>
                <th style={{ minWidth: "155px", textAlign: "right", whiteSpace: "nowrap" }}>Unit Price ({selectedForeignCurrencyCode}) *</th>
                <th style={{ textAlign: "right" }}>Total Cost ({selectedForeignCurrencyCode})</th>
                <th style={{ textAlign: "right" }}>LCA Cost (OMR)/Unit</th>
                <th style={{ textAlign: "center" }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {items.map((row) => {
                const uomObj = uomOptions.find((u) => String(u.id) === String(row.uom_id));
                const uomDisplay = uomObj ? (uomObj.symbol || uomObj.name) : "—";
                const isStubRow = !row.item_code && !row.item_name;
                const itemDisplayName =
                  row.combined_label ||
                  [row.item_code, row.item_category, row.item_name].filter(Boolean).join(" _ ");
                const qtyNum = toNumber(row.quantity);
                const lcaTotalForRow = toNumber(row.total_price) * toNumber(costFactor);
                const perUnitLca = qtyNum > 0 && costFactor > 0 ? toCurrency(lcaTotalForRow / qtyNum, 3) : "0.000";

                return (
                  <tr key={row.rowId}>
                    <td style={{ whiteSpace: "normal", minWidth: "240px" }}>
                      <div style={{ fontWeight: 600, color: "#1e293b", fontSize: "0.86rem" }}>
                        {itemDisplayName || (isStubRow ? <span style={{ color: "#94a3b8", fontStyle: "italic" }}>Not set — click Add Item</span> : "—")}
                      </div>
                    </td>
                    <td>
                      {row.grn_number ? (
                        <span style={{ fontWeight: 600, color: "#0f766e" }}>{row.grn_number}</span>
                      ) : (
                        <span style={{ color: "#94a3b8", fontStyle: "italic", fontSize: "0.8rem" }}>Auto</span>
                      )}
                    </td>
                    <td>{uomDisplay}</td>
                    {selectedPoId ? (
                      <td style={{ textAlign: "right" }}>{row.po_order_qty || "—"}</td>
                    ) : null}
                    <td style={{ textAlign: "right" }}>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        className="auth-input"
                        style={{ width: "90px", textAlign: "right", padding: "0.25rem 0.4rem" }}
                        value={row.quantity}
                        onChange={(e) => handleItemValueChange(row.rowId, "quantity", e.target.value)}
                        disabled={isStubRow}
                      />
                    </td>
                    <td style={{ textAlign: "right" }}>
                      <input
                        type="number"
                        min="0"
                        step="any"
                        className="auth-input"
                        style={{ width: "105px", textAlign: "right", padding: "0.25rem 0.4rem" }}
                        value={row.unit_price}
                        onChange={(e) => handleItemValueChange(row.rowId, "unit_price", e.target.value)}
                        disabled={isStubRow}
                      />
                    </td>
                    <td style={{ textAlign: "right", fontWeight: 700, color: "#0f766e" }}>{toCurrency(row.total_price, currencyDecimals)}</td>
                    <td style={{ textAlign: "right", fontWeight: 600 }}>{perUnitLca}</td>
                    <td style={{ textAlign: "center" }}>
                      <div style={{ display: "inline-flex", gap: "0.3rem", alignItems: "center" }}>
                        {row.id ? (
                          <button
                            type="button"
                            className="users-action users-action--history"
                            onClick={() =>
                              setHistoryModal({
                                open: true,
                                modelName: "StockPurchaseItem",
                                objectId: row.id,
                                recordLabel: row.grn_number || row.item_code || `Item #${row.id}`,
                              })
                            }
                            title="View Item History"
                          >
                            <BsClockHistory aria-hidden="true" />
                          </button>
                        ) : null}
                        {!isStubRow ? (
                          <button
                            type="button"
                            className="users-action users-action--edit"
                            onClick={() => {
                              setItemToEdit(row);
                              setShowItemModal(true);
                            }}
                            title="Edit Item"
                          >
                            <BsPencilSquare aria-hidden="true" />
                          </button>
                        ) : null}
                        <button
                          type="button"
                          className="users-action users-action--delete"
                          onClick={() => deleteItemRow(row.rowId)}
                          disabled={items.length <= 1 || savingItems || checkingDeleteRowId === row.rowId || !!row.lce_estimate_id || isStubRow}
                          title="Delete Item"
                        >
                          <BsTrashFill aria-hidden="true" />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        {itemsStatus ? (
          <div style={{ display: "flex", justifyContent: "flex-start", alignItems: "center", marginTop: "0.75rem" }}>
            <span style={{ fontSize: "0.85rem", fontWeight: 600, color: itemsStatus.toLowerCase().includes("saved") || itemsStatus.toLowerCase().includes("loaded") ? "#16a34a" : "#dc2626" }}>
              {itemsStatus}
            </span>
          </div>
        ) : null}
      </div>

      {deleteDialog.open ? (
        <div className="modal-overlay" onClick={() => setDeleteDialog({ open: false, rowId: null, mode: "confirm", title: "", message: "" })}>
          <div className="modal-card" style={{ maxWidth: 520 }} onClick={(e) => e.stopPropagation()}>
            <div className="modal-card__head">
              <h2 className="modal-card__title" style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
                <BsExclamationTriangleFill aria-hidden="true" style={{ color: "#f59e0b" }} />
                {deleteDialog.title}
              </h2>
            </div>
            <div className="modal-form" style={{ gap: "0.9rem" }}>
              <p className={deleteDialog.mode === "warning" ? "users-status users-status--warning" : "users-status"} style={{ margin: 0 }}>
                {deleteDialog.message}
              </p>
              <div className="modal-form__actions">
                <button
                  type="button"
                  className="modal-btn modal-btn--cancel"
                  onClick={() => setDeleteDialog({ open: false, rowId: null, mode: "confirm", title: "", message: "" })}
                >
                  {deleteDialog.mode === "warning" ? "OK" : "Cancel"}
                </button>
                {deleteDialog.mode === "confirm" ? (
                  <button type="button" className="modal-btn modal-btn--save" onClick={confirmDeleteItemRow}>
                    Delete Row
                  </button>
                ) : null}
              </div>
            </div>
          </div>
        </div>
      ) : null}

      {showVendorModal ? (
        <VendorAddModal
          onClose={() => setShowVendorModal(false)}
          onVendorCreated={(newVendor) => {
            setVendorOptions((prev) => [...prev, newVendor]);
            setVendorFormValues((prev) => ({ ...prev, vendor_id: String(newVendor.id || "") }));
            setShowVendorModal(false);
            setPurchaseStatus(`Vendor "${newVendor.vendor_name || newVendor.name}" added and selected.`);
          }}
          vendorCategoryOptions={vendorCategoryOptions}
          onAddCategory={(newCat) => {
            setVendorCategoryOptions((prev) => {
              if (prev.some((c) => c.id === newCat.id)) return prev;
              return [...prev, newCat].sort((a, b) => a.name.localeCompare(b.name));
            });
          }}
        />
      ) : null}

      <StockPurchaseItemModal
        isOpen={showItemModal}
        onClose={() => {
          setShowItemModal(false);
          setItemToEdit(null);
        }}
        onSaveItem={handleSaveItemFromModal}
        itemToEdit={itemToEdit}
        categoryOptions={categoryOptions}
        itemMasterOptions={itemMasterOptions}
        itemTypeOptions={itemTypeOptions}
        uomOptions={uomOptions}
        existingItems={items}
        currencyDecimals={currencyDecimals}
      />

      <ConfirmPopupModal
        open={lceCostAlertModal.open}
        title="LCE Cost Updated from Purchase"
        type="warning"
        maxWidth="680px"
        confirmLabel="OK"
        cancelLabel={null}
        onConfirm={() => setLceCostAlertModal({ open: false, updates: [] })}
        onCancel={() => setLceCostAlertModal({ open: false, updates: [] })}
      >
        <div style={{ display: "flex", flexDirection: "column", gap: "0.65rem" }}>
          <p style={{ margin: 0, fontSize: "0.9rem", color: "#334155" }}>
            Linked LCE Actual Cost(s) were updated based on the new purchase unit cost:
          </p>
          {(lceCostAlertModal.updates || []).map((upd, idx) => (
            <div key={`${upd.item_code}-${idx}`} style={{ padding: "0.6rem", borderRadius: "6px", background: "#fff7ed", border: "1px solid #fed7aa", fontSize: "0.85rem" }}>
              <strong>{upd.item_code} — {upd.item_name} ({upd.lce_code})</strong>: {upd.old_actual_cost} &rarr; {upd.new_actual_cost}
            </div>
          ))}
        </div>
      </ConfirmPopupModal>

      <HistoryModal
        open={historyModal.open}
        onClose={() => setHistoryModal({ open: false, modelName: "", objectId: null, recordLabel: "" })}
        modelName={historyModal.modelName}
        objectId={historyModal.objectId}
        recordLabel={historyModal.recordLabel}
      />
    </div>
  );
});

export default SupplierPurchaseSection;

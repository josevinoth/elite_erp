import { useEffect, useMemo, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import PageLoader from "../components/PageLoader";
import { BsClockHistory, BsPencilSquare, BsPlusCircleFill } from "react-icons/bs";
import HistoryModal from "../components/HistoryModal";
import { createVendor, getVendor, listVendors, updateVendor } from "../services/crudApi";
import { getSessionUser } from "../services/sessionUser";
import "../styles/Vendor.css";

const EMPTY_FORM = {
  vendor_name: "",
  contact_person: "",
  phone_number: "",
  email_id: "",
  address: "",
};

const normalize = (value) => String(value || "").trim();

function VendorFormPage() {
  const { id } = useParams();
  const isEditMode = Boolean(id);
  const navigate = useNavigate();

  const [form, setForm] = useState(EMPTY_FORM);
  const [vendors, setVendors] = useState([]);
  const [loading, setLoading] = useState(isEditMode);
  const [saving, setSaving] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    let alive = true;

    const loadData = async () => {
      if (isEditMode) setLoading(true);
      setError("");

      try {
        const [listData, singleData] = await Promise.all([
          listVendors().catch(() => ({ vendors: [] })),
          isEditMode ? getVendor(id).catch(() => null) : Promise.resolve(null),
        ]);

        if (!alive) return;

        const allVendors = Array.isArray(listData?.vendors) ? listData.vendors : [];
        setVendors(allVendors);

        if (isEditMode) {
          const vendorRecord =
            singleData?.vendor ||
            allVendors.find((v) => String(v.id) === String(id));

          if (vendorRecord) {
            setForm({
              vendor_name: vendorRecord.vendor_name || "",
              contact_person: vendorRecord.contact_person || "",
              phone_number: vendorRecord.phone_number || "",
              email_id: vendorRecord.email_id || "",
              address: vendorRecord.address || "",
            });
          } else {
            setError("Vendor not found.");
          }
        } else {
          setForm(EMPTY_FORM);
        }
      } catch (err) {
        if (!alive) return;
        setError(err.message || "Failed to load vendor details.");
      } finally {
        if (alive) setLoading(false);
      }
    };

    loadData();

    return () => {
      alive = false;
    };
  }, [id, isEditMode]);

  const duplicateNameExists = useMemo(() => {
    const target = normalize(form.vendor_name).toLowerCase();
    if (!target) return false;
    return vendors.some(
      (row) =>
        String(row.vendor_name || "").trim().toLowerCase() === target &&
        (!isEditMode || String(row.id) !== String(id))
    );
  }, [form.vendor_name, vendors, id, isEditMode]);

  const onChange = (event) => {
    const { name, value } = event.target;
    if (name === "phone_number") {
      const numbersOnly = value.replace(/\D/g, "");
      setForm((prev) => ({ ...prev, [name]: numbersOnly }));
      return;
    }
    setForm((prev) => ({ ...prev, [name]: value }));
  };

  const onPhoneKeyDown = (e) => {
    const allowed = ["Backspace", "Delete", "ArrowLeft", "ArrowRight", "Tab", "Enter", "Home", "End"];
    if (allowed.includes(e.key) || e.ctrlKey || e.metaKey) return;
    if (!/^[0-9]$/.test(e.key)) {
      e.preventDefault();
    }
  };

  const onPhonePaste = (e) => {
    e.preventDefault();
    const pasted = e.clipboardData.getData("text/plain");
    const digitsOnly = pasted.replace(/\D/g, "");
    setForm((prev) => ({
      ...prev,
      phone_number: (prev.phone_number + digitsOnly).slice(0, 15),
    }));
  };

  const handleSave = async (event) => {
    event.preventDefault();
    const currentUser = getSessionUser();
    const payload = {
      vendor_name: normalize(form.vendor_name),
      contact_person: normalize(form.contact_person),
      phone_number: normalize(form.phone_number),
      email_id: normalize(form.email_id),
      address: normalize(form.address),
      updated_by: currentUser?.username || "",
    };

    if (!payload.vendor_name) {
      setError("Vendor name is required.");
      return;
    }
    if (payload.phone_number && !/^\d+$/.test(payload.phone_number)) {
      setError("Phone number must contain numbers only.");
      return;
    }
    if (payload.email_id && !payload.email_id.includes("@")) {
      setError("Email must contain '@'.");
      return;
    }
    if (duplicateNameExists) {
      setError("Vendor name already exists.");
      return;
    }

    setSaving(true);
    setError("");
    try {
      if (isEditMode) {
        await updateVendor(id, payload);
      } else {
        await createVendor(payload);
      }
      navigate("/vendors");
    } catch (err) {
      setError(err.message || `Failed to ${isEditMode ? "update" : "create"} vendor.`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="vendor-form-page">
      <div className="vendor-form-page__center">
        <div className="vendor-card">
          <div className="vendor-card__head">
            <h2 className="vendor-card__title">
              <BsPlusCircleFill className="vendor-card__title-icon" aria-hidden="true" />
              Add/Edit Suppliers
            </h2>
            {isEditMode ? (
              <div style={{ display: "inline-flex", alignItems: "center", gap: "0.5rem" }}>
                <button
                  type="button"
                  className="users-action users-action--history"
                  style={{ width: "auto", padding: "0 0.65rem", gap: "0.35rem", fontSize: "0.8rem", fontWeight: 600 }}
                  onClick={() => setHistoryOpen(true)}
                  title="View Supplier Change History"
                >
                  <BsClockHistory aria-hidden="true" />
                  <span>History</span>
                </button>
                <span className="vendor-card__badge">
                  <BsPencilSquare aria-hidden="true" /> Editing #{id}
                </span>
              </div>
            ) : null}
          </div>

          <div className="vendor-card__body">
            {loading ? <PageLoader label="Loading..." /> : null}
            {duplicateNameExists ? (
              <p className="users-status users-status--warning">Supplier name already exists.</p>
            ) : null}

            {!loading ? (
              <form className="vendor-form" onSubmit={handleSave}>
                <div className="vendor-form__field-row">
                  <label htmlFor="vendor_name" className="vendor-form__label">
                    Supplier Name <span className="vendor-form__required">*</span>
                  </label>
                  <div className="vendor-form__control">
                    <input
                      id="vendor_name"
                      name="vendor_name"
                      className="auth-input"
                      value={form.vendor_name}
                      onChange={onChange}
                      required
                      placeholder="Enter supplier name"
                      autoFocus
                    />
                  </div>
                </div>

                <div className="vendor-form__field-row">
                  <label htmlFor="contact_person" className="vendor-form__label">
                    Contact Person
                  </label>
                  <div className="vendor-form__control">
                    <input
                      id="contact_person"
                      name="contact_person"
                      className="auth-input"
                      value={form.contact_person}
                      onChange={onChange}
                      placeholder="Enter contact person (optional)"
                    />
                  </div>
                </div>

                <div className="vendor-form__field-row">
                  <label htmlFor="phone_number" className="vendor-form__label">
                    Phone Number
                  </label>
                  <div className="vendor-form__control">
                    <input
                      id="phone_number"
                      name="phone_number"
                      type="tel"
                      inputMode="numeric"
                      pattern="[0-9]*"
                      maxLength={15}
                      className="auth-input"
                      value={form.phone_number}
                      onChange={onChange}
                      onKeyDown={onPhoneKeyDown}
                      onPaste={onPhonePaste}
                      placeholder="Enter numbers only (optional)"
                    />
                  </div>
                </div>

                <div className="vendor-form__field-row">
                  <label htmlFor="email_id" className="vendor-form__label">
                    Email
                  </label>
                  <div className="vendor-form__control">
                    <input
                      id="email_id"
                      name="email_id"
                      type="email"
                      className="auth-input"
                      value={form.email_id}
                      onChange={onChange}
                      placeholder="Enter email address (optional)"
                    />
                  </div>
                </div>

                <div className="vendor-form__field-row vendor-form__field-row--textarea">
                  <label htmlFor="address" className="vendor-form__label">
                    Address
                  </label>
                  <div className="vendor-form__control">
                    <textarea
                      id="address"
                      rows={3}
                      name="address"
                      className="auth-input vendor-form__textarea"
                      value={form.address}
                      onChange={onChange}
                      placeholder="Enter address (optional)"
                    />
                  </div>
                </div>

                <div className="vendor-form__actions" style={{ alignItems: "center", flexWrap: "wrap", gap: "0.75rem" }}>
                  <button type="submit" className="crud-add-btn" disabled={saving}>
                    <BsPlusCircleFill aria-hidden="true" />
                    <span>
                      {saving
                        ? "Saving..."
                        : isEditMode
                        ? "Update Supplier"
                        : "Add Supplier"}
                    </span>
                  </button>
                  <button
                    type="button"
                    className="modal-btn modal-btn--cancel"
                    onClick={() => navigate("/vendors")}
                  >
                    Cancel
                  </button>
                  {error ? <span className="users-status users-status--error" style={{ margin: 0, flex: "1 1 220px" }}>{error}</span> : null}
                </div>
              </form>
            ) : null}
          </div>
        </div>
      </div>
      <HistoryModal
        open={historyOpen}
        modelName="Vendor"
        objectId={id}
        recordLabel={name || `#${id}`}
        onClose={() => setHistoryOpen(false)}
      />
    </section>
  );
}

export default VendorFormPage;

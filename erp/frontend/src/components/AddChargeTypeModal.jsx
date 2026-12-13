import { useEffect, useState } from "react";
import { BsPlusCircleFill, BsX } from "react-icons/bs";

/**
 * Modal dialog for adding a new "Other Charges" type in LCA and LCE pages,
 * replacing native browser window.prompt / window.alert dialogs.
 */
function AddChargeTypeModal({ open, onClose, onSubmit, saving = false }) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    if (open) {
      setName("");
      setError("");
    }
  }, [open]);

  if (!open) return null;

  const handleConfirm = async (e) => {
    e?.preventDefault();
    const trimmed = String(name || "").trim();
    if (!trimmed) {
      setError("Please enter a charge type name.");
      return;
    }
    setError("");
    const errMsg = await onSubmit(trimmed);
    if (errMsg) {
      setError(errMsg);
    }
  };

  return (
    <div
      className="costing-modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-labelledby="add-charge-type-title"
      onClick={() => {
        if (!saving) onClose();
      }}
    >
      <div
        className="costing-modal-card"
        style={{ maxWidth: "440px", width: "92%" }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="costing-modal-card__header">
          <h3 id="add-charge-type-title" className="costing-modal-card__title" style={{ display: "inline-flex", alignItems: "center", gap: "0.45rem" }}>
            <BsPlusCircleFill size={15} aria-hidden="true" />
            <span>Add Charge Type</span>
          </h3>
          <button
            type="button"
            className="costing-modal-close"
            onClick={() => {
              if (!saving) onClose();
            }}
            aria-label="Close"
            disabled={saving}
          >
            <BsX size={18} aria-hidden="true" />
          </button>
        </div>

        <form onSubmit={handleConfirm}>
          <div className="costing-modal-card__body" style={{ display: "flex", flexDirection: "column", gap: "0.75rem" }}>
            <div>
              <label
                htmlFor="new-charge-type-input"
                style={{ display: "block", fontSize: "0.85rem", fontWeight: 600, color: "#334155", marginBottom: "0.35rem" }}
              >
                Charge Type Name <span style={{ color: "#ef4444" }}>*</span>
              </label>
              <input
                id="new-charge-type-input"
                type="text"
                className="form-control"
                placeholder="e.g., ROUND OFF, INSURANCE, HANDLING"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (error) setError("");
                }}
                autoFocus
                disabled={saving}
              />
            </div>

            {error ? (
              <div
                role="alert"
                style={{
                  fontSize: "0.82rem",
                  color: "#b91c1c",
                  backgroundColor: "#fef2f2",
                  border: "1px solid #fecaca",
                  borderRadius: "6px",
                  padding: "0.45rem 0.65rem",
                }}
              >
                {error}
              </div>
            ) : null}
          </div>

          <div
            className="costing-modal-card__footer"
            style={{ display: "flex", justifyContent: "flex-end", gap: "0.5rem" }}
          >
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onClose}
              disabled={saving}
            >
              Cancel
            </button>
            <button
              type="submit"
              className="btn btn-primary"
              disabled={saving}
            >
              {saving ? "Adding..." : "Add Charge Type"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export default AddChargeTypeModal;

import { useEffect, useState } from "react";
import ConfirmPopupModal from "./ConfirmPopupModal";
import { getAuditHistory } from "../services/crudApi";

export function inferHistoryModelName(title = "") {
  const t = String(title || "").trim().toLowerCase();
  if (t.includes("item master") || t.includes("lab furniture")) return "LabFurnitureItem";
  if (t.includes("item code")) return "ItemCodeName";
  if (t.includes("item category")) return "ItemCategory";
  if (t.includes("item costing")) return "ItemCostingInfo";
  if (t.includes("project costing")) return "ProjectCostingSummaryInfo";
  if (t.includes("quotation")) return "ProjectQuotationSummaryInfo";
  if (t.includes("project")) return "Project";
  if (t.includes("customer")) return "Customer";
  if (t.includes("vendor")) return "Vendor";
  if (t.includes("lca")) return "LCAActual";
  if (t.includes("lce")) return "LCEEstimate";
  if (t.includes("stock purchase") || t.includes("received good")) return "StockPurchaseVendorDetail";
  if (t.includes("cut optimiser")) return "CutOptimiserRecord";
  if (t.includes("task")) return "Task";
  if (t.includes("timesheet")) return "TimeSheet";
  if (t.includes("user")) return "User";
  if (t.includes("room")) return "RoomDataInfo";
  if (t.includes("uom")) return "UOM";
  return "";
}

function HistoryModal({ open, modelName, objectId, recordLabel = "", onClose }) {
  const [loading, setLoading] = useState(false);
  const [rows, setRows] = useState([]);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!open || !modelName || objectId == null) return;
    let alive = true;
    setLoading(true);
    setError("");
    getAuditHistory(modelName, objectId)
      .then((data) => {
        if (!alive) return;
        setRows(Array.isArray(data?.history) ? data.history : []);
      })
      .catch((err) => {
        if (!alive) return;
        setError(err?.message || "Failed to load change history.");
        setRows([]);
      })
      .finally(() => {
        if (alive) setLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [open, modelName, objectId]);

  if (!open) return null;

  return (
    <ConfirmPopupModal
      open={open}
      title={`Change History${recordLabel ? ` — ${recordLabel}` : ""}`}
      type="info"
      maxWidth="880px"
      cancelLabel="Close"
      onCancel={onClose}
    >
      <div style={{ minHeight: "120px" }}>
        {loading ? (
          <p className="users-status" style={{ margin: "0.5rem 0" }}>Loading change history...</p>
        ) : error ? (
          <p className="users-status users-status--error" style={{ margin: "0.5rem 0" }}>{error}</p>
        ) : rows.length === 0 ? (
          <p className="users-status" style={{ margin: "0.5rem 0", color: "#64748b" }}>
            No field changes recorded yet for this record. Future updates will appear here automatically.
          </p>
        ) : (
          <div style={{ maxHeight: "55vh", overflowY: "auto", overflowX: "auto", border: "1px solid #e2e8f0", borderRadius: "6px" }}>
            <table className="users-table">
              <thead>
                <tr>
                  <th>Field</th>
                  <th>Old Value</th>
                  <th>New Value</th>
                  <th>Updated On</th>
                  <th>Updated By</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td style={{ fontWeight: 600 }}>{r.field_name}</td>
                    <td style={{ color: "#991b1b", whiteSpace: "normal", maxWidth: "200px", wordBreak: "break-word" }}>{r.old_value}</td>
                    <td style={{ color: "#166534", whiteSpace: "normal", maxWidth: "200px", wordBreak: "break-word" }}>{r.new_value}</td>
                    <td style={{ whiteSpace: "nowrap" }}>{r.updated_on || "—"}</td>
                    <td>{r.updated_by || "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </ConfirmPopupModal>
  );
}

export default HistoryModal;

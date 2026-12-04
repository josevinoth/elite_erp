import { useEffect, useMemo, useState } from "react";
import { BsClockHistory, BsTrashFill } from "react-icons/bs";
import { Link, useNavigate } from "react-router-dom";
import HistoryModal from "../components/HistoryModal";
import {
  listCutOptimiserRecords,
  deleteCutOptimiserRecord,
} from "../services/crudApi";
import TableSearchAndDownload from "../components/TableSearchAndDownload";

function formatCutId(cut_optimiser_id) {
  return cut_optimiser_id || "-";
}

function formatDateTime(value) {
  if (!value) return "-";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";
  return date.toLocaleString();
}

function CutOptimiserListPage() {
  const navigate = useNavigate();
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [historyModal, setHistoryModal] = useState({ open: false, objectId: null, label: "" });
  const [searchText, setSearchText] = useState("");
  const [columnFilters, setColumnFilters] = useState({});

  const filteredRows = useMemo(() => {
    // Global search first
    const searchLower = searchText.trim().toLowerCase();
    const globalSearched = searchLower
      ? rows.filter((row) =>
          Object.values(row).some((value) =>
            String(value || "").toLowerCase().includes(searchLower)
          )
        )
      : rows;

    // Then apply per-column filters
    const activeFilters = Object.entries(columnFilters).filter(
      ([, value]) => String(value || "").trim()
    );

    if (!activeFilters.length) return globalSearched;

    return globalSearched.filter((row) =>
      activeFilters.every(([key, filterValue]) =>
        String(row[key] || "")
          .toLowerCase()
          .includes(String(filterValue).trim().toLowerCase())
      )
    );
  }, [rows, searchText, columnFilters]);

  const tableColumns = [
    { key: "cut_optimiser_id", label: "Cut ID" },
    { key: "project_name", label: "Project" },
    { key: "customer_name", label: "Customer" },
    { key: "revision", label: "Revision", exportValue: (row) => `R${row.revision || 1}` },
    { key: "updated_by", label: "Updated By" },
    { key: "updated_at", label: "Updated On", exportValue: (row) => formatDateTime(row.updated_at) },
  ];

  const loadRows = async () => {
    setLoading(true);
    try {
      const data = await listCutOptimiserRecords();
      // Support both paginated and non-paginated responses
      setRows(Array.isArray(data) ? data : data.results || []);
    } catch (err) {
      setRows([]);
    }
    setLoading(false);
  };

  useEffect(() => {
    loadRows();
  }, []);

  const onDelete = async (row) => {
    const projInfo = row.project_name
      ? ` (${row.project_name}${row.customer_name ? ` - ${row.customer_name}` : ""})`
      : "";
    if (!window.confirm(`Delete ${formatCutId(row.cut_optimiser_id)}${projInfo}?`)) return;
    await deleteCutOptimiserRecord(row.id);
    loadRows();
  };

  return (
    <section className="module-page">
      <div className="crud-page__header" style={{ marginBottom: "0.8rem" }}>
        <h1 className="module-page__title module-page__title--cutting" style={{ margin: 0 }}>Cut Optimiser List</h1>
        <Link
          className="crud-add-btn"
          title="Add Cut Optimiser"
          to="/projects/cut-optimiser/add"
          style={{ textDecoration: "none" }}
        >
          Add Cut Optimiser
        </Link>
      </div>

       <p className="module-page__description" style={{ marginBottom: "0.9rem" }}>
         Saved calculations with revision tracking by project.
       </p>

       <TableSearchAndDownload
         rows={filteredRows}
         columns={tableColumns}
         title="Cut Optimiser List"
         onSearchChange={setSearchText}
         showDownloadButton={true}
       />
       <div className="users-table-wrap" style={{ maxHeight: "68vh", overflowY: "auto" }}>
        <table className="users-table">
          <thead>
            <tr>
              <th>Cut ID</th>
              <th>Project</th>
              <th>Customer</th>
              <th style={{ textAlign: "right" }}>Revision</th>
              <th>Updated By</th>
              <th>Updated On</th>
              <th />
            </tr>
            <tr>
              <th><input className="users-table__filter-input" type="text" placeholder="Filter" value={columnFilters.cut_optimiser_id ?? ""} onChange={(e) => setColumnFilters(prev => ({ ...prev, cut_optimiser_id: e.target.value }))} /></th>
              <th><input className="users-table__filter-input" type="text" placeholder="Filter" value={columnFilters.project_name ?? ""} onChange={(e) => setColumnFilters(prev => ({ ...prev, project_name: e.target.value }))} /></th>
              <th><input className="users-table__filter-input" type="text" placeholder="Filter" value={columnFilters.customer_name ?? ""} onChange={(e) => setColumnFilters(prev => ({ ...prev, customer_name: e.target.value }))} /></th>
              <th><input className="users-table__filter-input" type="text" placeholder="Filter" value={columnFilters.revision ?? ""} onChange={(e) => setColumnFilters(prev => ({ ...prev, revision: e.target.value }))} /></th>
              <th><input className="users-table__filter-input" type="text" placeholder="Filter" value={columnFilters.updated_by ?? ""} onChange={(e) => setColumnFilters(prev => ({ ...prev, updated_by: e.target.value }))} /></th>
              <th><input className="users-table__filter-input" type="text" placeholder="Filter" value={columnFilters.updated_at ?? ""} onChange={(e) => setColumnFilters(prev => ({ ...prev, updated_at: e.target.value }))} /></th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={7} style={{ textAlign: "center" }}>Loading...</td></tr>
            ) : rows.length ? (
              rows.map((row) => (
                <tr
                  key={row.id}
                  onClick={() => navigate(`/projects/cut-optimiser/record/${row.id}`)}
                  style={{ cursor: "pointer" }}
                  className="users-table__row--clickable"
                >
                  <td>{formatCutId(row.cut_optimiser_id)}</td>
                  <td>{row.project_name || "-"}</td>
                  <td>{row.customer_name || "-"}</td>
                  <td style={{ textAlign: "right" }}>R{row.revision || 1}</td>
                  <td>{row.updated_by || "—"}</td>
                  <td>{formatDateTime(row.updated_at) || "—"}</td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <div className="users-actions">
                      <button
                        type="button"
                        className="users-action"
                        style={{ background: "#e0f2fe", color: "#0369a1" }}
                        title="View Change History"
                        aria-label="History"
                        onClick={(e) => {
                          e.stopPropagation();
                          setHistoryModal({
                            open: true,
                            objectId: row.id,
                            label: formatCutId(row.cut_optimiser_id),
                          });
                        }}
                      >
                        <BsClockHistory aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        className="users-action users-action--delete"
                        title="Delete"
                        aria-label="Delete"
                        onClick={(e) => {
                          e.stopPropagation();
                          onDelete(row);
                        }}
                      >
                        <BsTrashFill aria-hidden="true" />
                      </button>
                    </div>
                  </td>
                </tr>
              ))
            ) : (
              <tr>
                <td colSpan={5} style={{ textAlign: "center", color: "#8eb1af" }}>
                  No cut optimiser records found.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      <HistoryModal
        open={historyModal.open}
        modelName="CutOptimiserRecord"
        objectId={historyModal.objectId}
        recordLabel={historyModal.label}
        onClose={() => setHistoryModal({ open: false, objectId: null, label: "" })}
      />
    </section>
  );
}

export default CutOptimiserListPage;


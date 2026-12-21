import { ensureCsrfCookie } from "./authApi";

function getCookie(name) {
  const cookieString = `; ${document.cookie}`;
  const parts = cookieString.split(`; ${name}=`);
  if (parts.length === 2) return parts.pop().split(";").shift();
  return "";
}

async function parseJson(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const reason =
      data.message || data.detail || `Request failed (${response.status}).`;
    const error = new Error(reason);
    error.payload = data;
    throw error;
  }
  return data;
}

async function csrfHeaders() {
  await ensureCsrfCookie();
  const token = getCookie("csrftoken");
  return { "Content-Type": "application/json", "X-CSRFToken": token };
}

// ── UOMs ──────────────────────────────────────────────────
export async function listUoms() {
  const res = await fetch("/api/uoms/", { credentials: "include" });
  return parseJson(res);
}

// ── Stock Retrieval ──────────────────────────────
export async function listStockRetrievalItems() {
  const res = await fetch("/api/stock-retrieval/", { credentials: "include" });
  return parseJson(res);
}

export async function updateStockRetrievalItem(id, payload) {
  const headers = await csrfHeaders();
  const normalizedPayload =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? payload
      : {
          retrieval_status_name: payload,
          rejection_comment: arguments[2] ?? "",
          action: arguments[3] ?? "",
          purchase_item_id: arguments[4] ?? null,
        };
  const res = await fetch(`/api/stock-retrieval/${id}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(normalizedPayload),
  });
  return parseJson(res);
}

// ── Stock Acceptance ─────────────────────────────
export async function listStockAcceptanceItems() {
  const res = await fetch("/api/stock-acceptance/", { credentials: "include" });
  return parseJson(res);
}

export async function updateStockAcceptanceItem(id, payload) {
  const headers = await csrfHeaders();
  const normalizedPayload =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? { ...payload, item_id: payload.item_id ?? id }
      : {
          item_id: id,
          stock_status_name: payload,
        };
  const res = await fetch("/api/stock-acceptance/edit/", {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(normalizedPayload),
  });
  return parseJson(res);
}

// ── Stock Return ─────────────────────────────────
export async function listStockReturnItems() {
  const res = await fetch("/api/stock-return/", { credentials: "include" });
  return parseJson(res);
}

export async function createStockReturnRequest(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/stock-return/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateStockReturnItem(id, payload) {
  const headers = await csrfHeaders();
  const normalizedPayload =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? payload
      : {
          retrieval_status_name: payload,
          rejection_comment: arguments[2] ?? "",
          action: arguments[3] ?? "",
        };
  const res = await fetch(`/api/stock-return/${id}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(normalizedPayload),
  });
  return parseJson(res);
}

// ── Item Types ─────────────────────────────────────────────
export async function listItemTypes() {
  const res = await fetch("/api/item-types/", { credentials: "include" });
  return parseJson(res);
}

// ── Vendors ───────────────────────────────────────────────
export async function listVendorCategories() {
  const res = await fetch("/api/vendor-categories/", { credentials: "include" });
  return parseJson(res);
}

export async function createVendorCategory(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/vendor-categories/create/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function listVendors() {
  const res = await fetch("/api/vendors/", { credentials: "include" });
  return parseJson(res);
}

export async function getVendor(id) {
  const res = await fetch(`/api/vendors/${id}/`, { credentials: "include" });
  return parseJson(res);
}

export async function createVendor(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/vendors/create/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateVendor(id, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/vendors/${id}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deleteVendor(id) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/vendors/${id}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

// ── Customers ─────────────────────────────────────────────
export async function listCustomers() {
  const res = await fetch("/api/customers/", { credentials: "include" });
  return parseJson(res);
}

export async function getCustomer(id) {
  const res = await fetch(`/api/customers/${id}/`, { credentials: "include" });
  return parseJson(res);
}

export async function createCustomer(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/customers/create/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateCustomer(id, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/customers/${id}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deleteCustomer(id) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/customers/${id}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

export async function checkCustomerDownstream(id) {
  const res = await fetch(`/api/customers/${id}/downstream-check/`, { credentials: "include" });
  return parseJson(res);
}

// ── Project Templates ─────────────────────────────────────
export async function listProjectTemplates() {
  const res = await fetch("/api/project-templates/", { credentials: "include" });
  return parseJson(res);
}

export async function getProjectTemplate(id) {
  const res = await fetch(`/api/project-templates/${id}/`, { credentials: "include" });
  return parseJson(res);
}

export async function createProjectTemplate(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/project-templates/create/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateProjectTemplate(id, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/project-templates/${id}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deleteProjectTemplate(id) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/project-templates/${id}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

export async function checkProjectTemplateDownstream(id) {
  const res = await fetch(`/api/project-templates/${id}/downstream-check/`, { credentials: "include" });
  return parseJson(res);
}

export async function listQuotationTemplates(quotationNumber) {
  const res = await fetch(`/api/project-quotations/${quotationNumber}/templates/`, { credentials: "include" });
  return parseJson(res);
}

export async function previewQuotationTemplate(quotationNumber, templateId, qty) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/project-quotations/${quotationNumber}/templates/preview/`, {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({ template_id: templateId, qty }),
  });
  return parseJson(res);
}

export async function applyQuotationTemplate(quotationNumber, templateId, qty) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/project-quotations/${quotationNumber}/templates/apply/`, {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({ template_id: templateId, qty }),
  });
  return parseJson(res);
}

export async function deleteQuotationTemplate(quotationNumber, appliedId) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/project-quotations/${quotationNumber}/templates/${appliedId}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

export async function listCostingTemplates(costingId) {
  const res = await fetch(`/api/project-costings/${costingId}/templates/`, { credentials: "include" });
  return parseJson(res);
}

export async function previewCostingTemplate(costingId, templateId, qty) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/project-costings/${costingId}/templates/preview/`, {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({ template_id: templateId, qty }),
  });
  return parseJson(res);
}

export async function applyCostingTemplate(costingId, templateId, qty) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/project-costings/${costingId}/templates/apply/`, {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({ template_id: templateId, qty }),
  });
  return parseJson(res);
}

export async function deleteCostingTemplate(costingId, appliedId) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/project-costings/${costingId}/templates/${appliedId}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

// ── Projects ──────────────────────────────────────────────
export async function listProjects() {
  const res = await fetch("/api/projects/", { credentials: "include" });
  return parseJson(res);
}

export async function createProject(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/projects/create/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateProject(id, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/projects/${id}/edit/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deleteProject(id) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/projects/${id}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

export async function checkProjectDownstream(id) {
  const res = await fetch(`/api/projects/${id}/downstream-check/`, {
    credentials: "include",
  });
  return parseJson(res);
}

export async function listProjectsMeta() {
  const res = await fetch("/api/projects/meta/", { credentials: "include" });
  return parseJson(res);
}

export async function listProjectQuotations(projectId = null) {
  const query = projectId !== null && projectId !== undefined && String(projectId).trim()
    ? `?project_id=${encodeURIComponent(String(projectId).trim())}`
    : "";
  const res = await fetch(`/api/project-quotations/${query}`, { credentials: "include" });
  return parseJson(res);
}

export async function listQuotationSummaries(projectId = null) {
  const query = projectId !== null && projectId !== undefined && String(projectId).trim()
    ? `?project_id=${encodeURIComponent(String(projectId).trim())}`
    : "";
  const res = await fetch(`/api/quotations/list/${query}`, { credentials: "include" });
  return parseJson(res);
}

export async function listCompletedQuotationSummaries(projectId = null) {
  const query = projectId !== null && projectId !== undefined && String(projectId).trim()
    ? `?project_id=${encodeURIComponent(String(projectId).trim())}`
    : "";
  const res = await fetch(`/api/project-costing/quotations/${query}`, { credentials: "include" });
  return parseJson(res);
}

export async function listItemsToOrder(projectId = null, stage = null) {
  const params = new URLSearchParams();
  if (projectId) params.append("project_id", String(projectId).trim());
  if (stage) params.append("stage", String(stage).trim());
  const query = params.toString() ? `?${params.toString()}` : "";
  const res = await fetch(`/api/stocks/items-to-order/${query}`, { credentials: "include" });
  return parseJson(res);
}

export async function createQuotationSummary(payload, options = {}) {
  const normalizedPayload = payload && typeof payload === "object" ? payload : {};
  const body = {
    project_id: normalizedPayload.project_id,
    quotation_data: normalizedPayload,
    confirm_new_revision: Boolean(options.confirmNewRevision),
  };
  const headers = await csrfHeaders();
  const res = await fetch("/api/quotations/create/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(body),
  });
  return parseJson(res);
}

export async function updateQuotationSummary(id, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/quotations/${id}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateQuotationStatus(id, quotationStatus) {
  const headers = await csrfHeaders();
  const payload = typeof quotationStatus === "string"
    ? { quotation_status: quotationStatus }
    : (quotationStatus || {});
  const res = await fetch(`/api/project-quotation/${id}/status/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function saveQuotationSummary(id, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/project-quotation/${id}/save/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload || {}),
  });
  return parseJson(res);
}

export async function initiateQuotationItemRetrieval(quotationId, itemIds = []) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/quotations/${quotationId}/initiate-retrieval/`, {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({ item_ids: Array.isArray(itemIds) ? itemIds : [] }),
  });
  return parseJson(res);
}

export async function bulkUpdateQuotationItems(quotationId, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/quotations/${quotationId}/items/bulk-update/`, {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload || {}),
  });
  return parseJson(res);
}

export async function deleteQuotationSummary(id) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/quotations/${id}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

export async function listQuotationItems(quotationId) {
  const res = await fetch(`/api/quotations/${quotationId}/items/`, { credentials: "include" });
  return parseJson(res);
}

export async function getProjectQuotationSummary(quotationId) {
  const res = await fetch(`/api/project-quotation/${quotationId}/summary/`, { credentials: "include" });
  if (res.status === 404) {
    const fallback = await fetch(`/api/quotations/${quotationId}/`, { credentials: "include" });
    return parseJson(fallback);
  }
  return parseJson(res);
}

export async function listProjectQuotationItems(quotationId) {
  const res = await fetch(`/api/project-quotation/${quotationId}/items/`, { credentials: "include" });
  if (res.status === 404) {
    const fallback = await fetch(`/api/quotations/${quotationId}/items/`, { credentials: "include" });
    return parseJson(fallback);
  }
  return parseJson(res);
}

export async function createQuotationItem(quotationId, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/quotations/${quotationId}/items/`, {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateQuotationItem(quotationId, itemId, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/quotations/${quotationId}/items/${itemId}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deleteQuotationItem(quotationId, itemId) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/quotations/${quotationId}/items/${itemId}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

export async function importQuotationItemsExcel(quotationId, file) {
  await ensureCsrfCookie();
  const token = getCookie("csrftoken");
  const formData = new FormData();
  formData.append("file", file);

  const res = await fetch(`/api/quotations/${quotationId}/items/import/`, {
    method: "POST",
    credentials: "include",
    headers: { "X-CSRFToken": token },
    body: formData,
  });
  return parseJson(res);
}

export async function downloadQuotationItemsImportTemplate() {
  const res = await fetch("/api/quotations/items/import/template/", { credentials: "include" });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.message || `Request failed (${res.status}).`);
  }
  const blob = await res.blob();
  const downloadUrl = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = downloadUrl;
  link.download = "quotation_items_import_template.xlsx";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(downloadUrl);
}

// ── Project Costing ────────────────────────────────────────
export async function listProjectCostings() {
  const res = await fetch("/api/project-costing/", { credentials: "include" });
  return parseJson(res);
}

export async function getProjectCosting(id) {
  const res = await fetch(`/api/project-costing/${id}/`, { credentials: "include" });
  return parseJson(res);
}

export async function createProjectCosting(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/project-costing/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateProjectCosting(id, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/project-costing/${id}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateProjectCostingStatus(id, statusPayload) {
  const headers = await csrfHeaders();
  const payload = typeof statusPayload === "string"
    ? { status: statusPayload }
    : (statusPayload || {});
  const res = await fetch(`/api/project-costing/${id}/status/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deleteProjectCosting(id) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/project-costing/${id}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

export async function checkProjectCostingDownstream(id) {
  const res = await fetch(`/api/project-costing/${id}/downstream-check/`, {
    credentials: "include",
  });
  return parseJson(res);
}

export async function generateProjectCosting(quotationId) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/project-costing/generate/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({ quotation_id: quotationId }),
  });
  return parseJson(res);
}

export async function listProjectCostingItems(costingId) {
  const res = await fetch(`/api/project-costing/${costingId}/items/`, { credentials: "include" });
  return parseJson(res);
}

export async function createProjectCostingItem(costingId, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/project-costing/${costingId}/items/`, {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateProjectCostingItem(costingId, itemId, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/project-costing/${costingId}/items/${itemId}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deleteProjectCostingItem(costingId, itemId) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/project-costing/${costingId}/items/${itemId}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

export async function importCostingItemsExcel(costingId, file) {
  await ensureCsrfCookie();
  const token = getCookie("csrftoken");
  const formData = new FormData();
  formData.append("file", file);

  const res = await fetch(`/api/project-costing/${costingId}/items/import/`, {
    method: "POST",
    credentials: "include",
    headers: { "X-CSRFToken": token },
    body: formData,
  });
  return parseJson(res);
}

export async function downloadCostingItemsImportTemplate() {
  const res = await fetch("/api/project-costing/items/import/template/", { credentials: "include" });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.message || `Request failed (${res.status}).`);
  }
  const blob = await res.blob();
  const downloadUrl = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = downloadUrl;
  link.download = "costing_items_import_template.xlsx";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(downloadUrl);
}


export async function listRooms() {
  const res = await fetch("/api/rooms/", { credentials: "include" });
  return parseJson(res);
}

export async function addRoom(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/rooms/add/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function createProjectQuotationItem(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/project-quotations/create/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateProjectQuotationItem(id, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/project-quotations/${id}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deleteProjectQuotationItem(id) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/project-quotations/${id}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

export async function getItemCostPreview(itemCode, qty = 1) {
  const query = new URLSearchParams({
    item_code: String(itemCode || ""),
    qty: String(qty ?? 1),
  }).toString();
  const res = await fetch(`/api/itemcosting/cost-preview/?${query}`, { credentials: "include" });
  return parseJson(res);
}

export async function addProjectLifecycleStatusOption(name) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/projects/status-options/add/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({ name }),
  });
  return parseJson(res);
}

export async function listProjectLayoutDrawings(projectId) {
  const res = await fetch(`/api/projects/${projectId}/layout-drawings/`, { credentials: "include" });
  return parseJson(res);
}

export async function listLayoutDrawingApprovals() {
  const res = await fetch("/api/projects/layout-drawing-approvals/?awaiting_only=1", { credentials: "include" });
  return parseJson(res);
}

export async function saveProjectLayoutDrawings(projectId, rows = []) {
  await ensureCsrfCookie();
  const token = getCookie("csrftoken");
  const formData = new FormData();

  const payloadRows = (Array.isArray(rows) ? rows : []).map((row, index) => {
    const tempId = String(row?.tempId || row?.id || `row_${index}`);
    const file = row?.newFile instanceof File ? row.newFile : null;

    if (file) {
      formData.append(`files_${tempId}`, file);
    }

    return {
      id: row?.id || null,
      temp_id: tempId,
      drawing_name: row?.drawing_name || "",
      level_one_approver: row?.level_one_approver ? String(row.level_one_approver).trim() : null,
      level_one_status: row?.level_one_status ? String(row.level_one_status).trim() : null,
      level_one_message: row?.level_one_message || "",
      new_file_count: file ? 1 : 0,
      clear_file: !file && Boolean(row?.clear_file),
    };
  });

  formData.append("rows", JSON.stringify(payloadRows));

  const res = await fetch(`/api/projects/${projectId}/layout-drawings/save/`, {
    method: "POST",
    credentials: "include",
    headers: { "X-CSRFToken": token },
    body: formData,
  });
  return parseJson(res);
}

// -- LCE Costing -------------------------------------------
export async function listLceCostDetailsByProject(projectId) {
  const res = await fetch(`/api/lce-costing/by-project/${projectId}/`, { credentials: "include" });
  return parseJson(res);
}

export async function bulkSaveLceCostDetails(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/lce-costing/bulk-save/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function calculateLceCostIndex(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/lce-costing/cost-index/calculate/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function listLceCostingMeta() {
  const res = await fetch("/api/lce-costing/meta/", { credentials: "include" });
  return parseJson(res);
}

export async function listLceCostDetails() {
  const res = await fetch("/api/lce-costing/", { credentials: "include" });
  return parseJson(res);
}

export async function createLceCostDetail(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/lce-costing/create/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateLceCostDetail(id, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/lce-costing/${id}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deleteLceCostDetail(id) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/lce-costing/${id}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

export async function importLceCostingExcel(file) {
  await ensureCsrfCookie();
  const token = getCookie("csrftoken");
  const formData = new FormData();
  formData.append("file", file);

  const res = await fetch("/api/lce-costing/import/", {
    method: "POST",
    credentials: "include",
    headers: { "X-CSRFToken": token },
    body: formData,
  });
  return parseJson(res);
}

export async function downloadLceCostingImportTemplate() {
  const res = await fetch("/api/lce-costing/template/", { credentials: "include" });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.message || `Request failed (${res.status}).`);
  }
  const blob = await res.blob();
  const downloadUrl = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = downloadUrl;
  link.download = "lce_costing_import_template.xlsx";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(downloadUrl);
}

export async function downloadLceCostingExport() {
  const res = await fetch("/api/lce-costing/export/", { credentials: "include" });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.message || `Request failed (${res.status}).`);
  }
  const blob = await res.blob();
  const downloadUrl = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = downloadUrl;
  link.download = "lce_costing_export.xlsx";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(downloadUrl);
}

// -- LCE Estimate (purchase-linked) ------------------------
export async function listLceEstimates() {
  const res = await fetch("/api/lce-estimates/", { credentials: "include" });
  return parseJson(res);
}

export async function listLceEstimateMeta(lceId = null) {
  const query = lceId ? `?lce_id=${encodeURIComponent(lceId)}` : "";
  const res = await fetch(`/api/lce-estimates/meta/${query}`, { credentials: "include" });
  return parseJson(res);
}

export async function createLceChargeTypeOption(name) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/lce-estimates/charge-types/add/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({ name }),
  });
  return parseJson(res);
}

export async function createLceEstimate(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/lce-estimates/create/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function getLceEstimateById(lceId) {
  const res = await fetch(`/api/lce-estimates/record/${lceId}/`, { credentials: "include" });
  return parseJson(res);
}

export async function getLcePurchaseItems(purchaseId) {
  const res = await fetch(`/api/lce-estimates/purchase-items/${purchaseId}/`, { credentials: "include" });
  return parseJson(res);
}

export async function checkLceDownstreamImpact(lceId, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/lce-estimates/record/${lceId}/downstream-check/`, {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateLceEstimateById(lceId, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/lce-estimates/record/${lceId}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deleteLceEstimateById(lceId) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/lce-estimates/record/${lceId}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

export async function getLceItemsCostDetails(itemCodes) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/lce/items/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({ item_codes: itemCodes }),
  });
  return parseJson(res);
}

export async function getLcePurchaseHistory(itemCode) {
  const res = await fetch(`/api/lce/purchase-history/${encodeURIComponent(itemCode)}/`, {
    credentials: "include",
  });
  return parseJson(res);
}

export async function checkLceItemUsage({ item_code = "", item_id = "" } = {}) {
  const params = new URLSearchParams();
  if (item_code) params.set("item_code", item_code);
  if (item_id) params.set("item_id", item_id);
  const res = await fetch(`/api/lce/check-item-usage/?${params.toString()}`, {
    credentials: "include",
  });
  return parseJson(res);
}

export async function deleteLceItem({ lce_id, item_code = "", item_code_id = "" } = {}) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/lce/delete-item/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({ lce_id, item_code, item_code_id }),
  });
  return parseJson(res);
}

// -- LCA Actuals (Landing Cost Actuals) --------------------
export async function listLcaActuals() {
  const res = await fetch("/api/lca/", { credentials: "include" });
  return parseJson(res);
}

export async function listLcaMeta(lcaId = null) {
  const url = lcaId ? `/api/lca/meta/?lca_id=${encodeURIComponent(lcaId)}` : "/api/lca/meta/";
  const res = await fetch(url, { credentials: "include" });
  return parseJson(res);
}

export async function createLcaChargeTypeOption(name) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/lca/charge-types/add/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({ name }),
  });
  return parseJson(res);
}

export async function createLcaActuals(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/lca/create/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function getLcaActualsById(lcaId) {
  const res = await fetch(`/api/lca/record/${lcaId}/`, { credentials: "include" });
  return parseJson(res);
}

export async function getLcaPurchaseItems(purchaseId) {
  const res = await fetch(`/api/lca/purchase-items/${purchaseId}/`, { credentials: "include" });
  return parseJson(res);
}

export async function updateLcaActualsById(lcaId, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/lca/record/${lcaId}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function checkLcaDownstreamImpact(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/lca/downstream-check/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function checkLcaDeleteById(lcaId) {
  const res = await fetch(`/api/lca/record/${lcaId}/delete-check/`, { credentials: "include" });
  return parseJson(res);
}

export async function deleteLcaActualsById(lcaId) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/lca/record/${lcaId}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}



// ── Lab Furniture Items ───────────────────────────────────
export async function checkLabFurnitureItemDownstream(id) {
  const res = await fetch(`/api/lab-furniture-items/${id}/downstream-check/`, { credentials: "include" });
  return parseJson(res);
}

export async function changeItemCodeNameLce(id, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/lab-furniture-items/${id}/change-lce/`, {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload || {}),
  });
  return parseJson(res);
}

export async function checkProjectCostingLceUpdates(id) {
  const res = await fetch(`/api/project-costing/${id}/check-lce-updates/`, { credentials: "include" });
  return parseJson(res);
}

export async function applyProjectCostingLceUpdates(id) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/project-costing/${id}/apply-lce-updates/`, {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({}),
  });
  return parseJson(res);
}

export async function checkProjectQuotationLceUpdates(id) {
  const res = await fetch(`/api/project-quotation/${id}/check-lce-updates/`, { credentials: "include" });
  return parseJson(res);
}

export async function applyProjectQuotationLceUpdates(id) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/project-quotation/${id}/apply-lce-updates/`, {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({}),
  });
  return parseJson(res);
}

export async function getAuditHistory(modelName, objectId) {
  const qs = new URLSearchParams({
    model: String(modelName || ""),
    object_id: String(objectId ?? ""),
  });
  const res = await fetch(`/api/audit-history/?${qs.toString()}`, { credentials: "include" });
  return parseJson(res);
}

export async function listLabFurnitureItems() {
  const res = await fetch("/api/lab-furniture-items/", { credentials: "include" });
  return parseJson(res);
}

export async function createLabFurnitureItem(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/lab-furniture-items/create/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateLabFurnitureItem(id, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/lab-furniture-items/${id}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deleteLabFurnitureItem(id) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/lab-furniture-items/${id}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

export async function getLabFurnitureItemRequestedProjects(id) {
  const res = await fetch(`/api/lab-furniture-items/${id}/requested-projects/`, { credentials: "include" });
  return parseJson(res);
}

export async function getLabFurnitureItemOrderedPos(id) {
  const res = await fetch(`/api/lab-furniture-items/${id}/ordered-pos/`, { credentials: "include" });
  return parseJson(res);
}

export async function getLabFurnitureItemConsumedProjects(id) {
  const res = await fetch(`/api/lab-furniture-items/${id}/consumed-projects/`, { credentials: "include" });
  return parseJson(res);
}


export async function listLabFurnitureItemCategories() {
  const res = await fetch("/api/lab-furniture-item-categories/", { credentials: "include" });
  return parseJson(res);
}

export async function createLabFurnitureItemCategory(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/lab-furniture-item-categories/create/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateLabFurnitureItemCategory(id, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/lab-furniture-item-categories/${id}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deleteLabFurnitureItemCategory(id) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/lab-furniture-item-categories/${id}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

export async function checkLabFurnitureItemCategoryDownstream(id) {
  const res = await fetch(`/api/lab-furniture-item-categories/${id}/downstream-check/`, {
    credentials: "include",
  });
  return parseJson(res);
}

// ── Stock Purchase ────────────────────────────────────────
export async function listStockPurchases() {
  const res = await fetch("/api/stock-purchases/", { credentials: "include" });
  return parseJson(res);
}

export async function getStockPurchaseById(id) {
  const res = await fetch(`/api/stock-purchases/${id}/`, { credentials: "include" });
  return parseJson(res);
}

export async function getStockPurchaseItemGrns(itemCodeOrId) {
  const res = await fetch(`/api/purchase-items/${encodeURIComponent(itemCodeOrId)}/grns/`, { credentials: "include" });
  return parseJson(res);
}

export async function getStockPurchaseItemConsumedProjects(id) {
  const res = await fetch(`/api/stock-purchase-items/${id}/consumed-projects/`, { credentials: "include" });
  return parseJson(res);
}

export async function createStockPurchase(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/stock-purchases/create/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateStockPurchase(id, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/stock-purchases/${id}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function checkStockPurchaseDownstream(id) {
  const res = await fetch(`/api/stock-purchases/${id}/downstream-check/`, { credentials: "include" });
  return parseJson(res);
}

export async function deleteStockPurchase(id) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/stock-purchases/${id}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

export async function listPurchaseItemGRNs(itemCode) {
  const res = await fetch(`/api/purchase-items/${encodeURIComponent(itemCode)}/grns/`, { credentials: "include" });
  return parseJson(res);
}

export async function getStockItemSummary(itemCode) {
  const res = await fetch(`/api/stock/${encodeURIComponent(itemCode)}/summary/`, { credentials: "include" });
  return parseJson(res);
}

export async function getStockPurchaseItemTrace(itemId) {
  const res = await fetch(`/api/stock-purchase-items/${itemId}/trace/`, { credentials: "include" });
  return parseJson(res);
}

export async function checkStockPurchaseItemDelete(itemId) {
  const res = await fetch(`/api/stock-purchase-items/${itemId}/delete-check/`, { credentials: "include" });
  return parseJson(res);
}

export async function createStockPurchaseVendorDetail(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/stock-purchase-vendors/create/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateStockPurchaseVendorDetail(id, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/stock-purchase-vendors/${id}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function listStockPurchaseStatusOptions() {
  const res = await fetch("/api/stock-purchase/status-options/", { credentials: "include" });
  return parseJson(res);
}

export async function listPlaceStockOrderMeta() {
  const res = await fetch("/api/stock-purchase/place-order/meta/", { credentials: "include" });
  return parseJson(res);
}

export async function listPlaceStockOrderVendors() {
  const res = await fetch("/api/stock-purchase/place-order/meta/", { credentials: "include" });
  return parseJson(res);
}

export async function listPlacedStockOrders() {
  const res = await fetch("/api/stock-purchase/place-order/", { credentials: "include" });
  return parseJson(res);
}

export async function getPlacedStockOrderDetail(id) {
  const res = await fetch(`/api/stock-purchase/place-order/${id}/`, { credentials: "include" });
  return parseJson(res);
}

export async function cancelPlacedStockOrder(id) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/stock-purchase/place-order/${id}/cancel/`, {
    method: "POST",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

export async function createPlaceStockOrder(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/stock-purchase/place-order/create/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

// ── Stock Maintenance ─────────────────────────────────────
export async function listStockMaintenance() {
  const res = await fetch("/api/stock-maintenance/", { credentials: "include" });
  return parseJson(res);
}

export async function createStockMaintenance(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/stock-maintenance/create/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateStockMaintenance(id, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/stock-maintenance/${id}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deleteStockMaintenance(id) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/stock-maintenance/${id}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

export async function listStockMaintenanceMeta() {
  const res = await fetch("/api/stock-maintenance/meta/", { credentials: "include" });
  return parseJson(res);
}

export async function addStockMaintenanceTypeOption(name) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/stock-maintenance/type-options/add/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({ name }),
  });
  return parseJson(res);
}

// ── Tasks ─────────────────────────────────────────────────
export async function listTasks() {
  const res = await fetch("/api/tasks/", { credentials: "include" });
  return parseJson(res);
}

export async function getTaskDashboard(userId = "", dateFrom = "", dateTo = "") {
  const params = new URLSearchParams();
  if (userId) params.set("user_id", String(userId));
  if (dateFrom) params.set("date_from", String(dateFrom));
  if (dateTo) params.set("date_to", String(dateTo));
  const qs = params.toString();
  const res = await fetch(`/api/tasks/dashboard/${qs ? `?${qs}` : ""}`, { credentials: "include" });
  return parseJson(res);
}

export async function createTask(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/tasks/create/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateTask(id, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/tasks/${id}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deleteTask(id) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/tasks/${id}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

export async function listTaskMeta() {
  const res = await fetch("/api/tasks/meta/", { credentials: "include" });
  return parseJson(res);
}

export async function listHeaderNotifications() {
  const res = await fetch("/api/notifications/header/", { credentials: "include" });
  return parseJson(res);
}

export async function listUnreadTaskNotifications() {
  const res = await fetch("/api/notifications/tasks/unread/", { credentials: "include" });
  return parseJson(res);
}

export async function listUnreadMessageNotifications() {
  const res = await fetch("/api/notifications/messages/unread/", { credentials: "include" });
  return parseJson(res);
}

export async function markTaskNotificationsRead(taskIds = []) {
  const headers = await csrfHeaders();
  const normalizedIds = Array.isArray(taskIds)
    ? taskIds
    : [taskIds];

  const res = await fetch("/api/notifications/tasks/mark-read/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({ task_ids: normalizedIds }),
  });
  return parseJson(res);
}

export async function markMessageNotificationsReadByTask(taskId) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/notifications/messages/mark-read/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({ task_id: taskId }),
  });
  return parseJson(res);
}

export async function addTaskStatusOption(name) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/tasks/status-options/add/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({ name }),
  });
  return parseJson(res);
}

export async function addProjectStatusOption(name) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/tasks/project-status-options/add/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({ name }),
  });
  return parseJson(res);
}

export async function addActivityOption(name) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/tasks/activity-options/add/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({ name }),
  });
  return parseJson(res);
}

export async function importTasksExcel(file) {
  await ensureCsrfCookie();
  const token = getCookie("csrftoken");
  const formData = new FormData();
  formData.append("file", file);

  const res = await fetch("/api/tasks/import/", {
    method: "POST",
    credentials: "include",
    headers: { "X-CSRFToken": token },
    body: formData,
  });
  return parseJson(res);
}

export async function downloadTaskImportTemplate() {
  const res = await fetch("/api/tasks/template/", { credentials: "include" });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.message || `Request failed (${res.status}).`);
  }
  const blob = await res.blob();
  const downloadUrl = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = downloadUrl;
  link.download = "task_import_template.xlsx";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(downloadUrl);
}

// ── Timesheets ───────────────────────────────────────────
export async function listTimesheets() {
  const res = await fetch("/api/timesheets/", { credentials: "include" });
  return parseJson(res);
}

export async function createTimesheet(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/timesheets/create/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateTimesheet(id, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/timesheets/${id}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deleteTimesheet(id) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/timesheets/${id}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

export async function listTimesheetMeta() {
  const res = await fetch("/api/timesheets/meta/", { credentials: "include" });
  return parseJson(res);
}


export async function importTimesheetsExcel(file) {
  await ensureCsrfCookie();
  const token = getCookie("csrftoken");
  const formData = new FormData();
  formData.append("file", file);

  const res = await fetch("/api/timesheets/import/", {
    method: "POST",
    credentials: "include",
    headers: { "X-CSRFToken": token },
    body: formData,
  });
  return parseJson(res);
}

export async function downloadTimesheetImportTemplate() {
  const res = await fetch("/api/timesheets/template/", { credentials: "include" });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.message || `Request failed (${res.status}).`);
  }
  const blob = await res.blob();
  const downloadUrl = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = downloadUrl;
  link.download = "timesheet_import_template.xlsx";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(downloadUrl);
}

// ── CDC Team Expence ────────────────────────────────────
export async function listCdcTeamExpences() {
  const res = await fetch("/api/cdc-team-expence/", { credentials: "include" });
  return parseJson(res);
}

export async function createCdcTeamExpence(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/cdc-team-expence/create/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateCdcTeamExpence(id, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/cdc-team-expence/${id}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deleteCdcTeamExpence(id) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/cdc-team-expence/${id}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

export async function listCdcTeamExpenceMeta() {
  const res = await fetch("/api/cdc-team-expence/meta/", { credentials: "include" });
  return parseJson(res);
}

export async function bulkUpdateCdcTeamExpences(ids, payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/cdc-team-expence/bulk-update/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({ ids, ...payload }),
  });
  return parseJson(res);
}

export async function addExpenseItemOption(name) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/cdc-team-expence/item-options/add/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({ name }),
  });
  return parseJson(res);
}

export async function addExpenseStatusOption(name) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/cdc-team-expence/status-options/add/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({ name }),
  });
  return parseJson(res);
}

export async function addExpenseSessionOption(name) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/cdc-team-expence/session-options/add/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify({ name }),
  });
  return parseJson(res);
}

export async function importCdcTeamExpencesExcel(file) {
  await ensureCsrfCookie();
  const token = getCookie("csrftoken");
  const formData = new FormData();
  formData.append("file", file);

  const res = await fetch("/api/cdc-team-expence/import/", {
    method: "POST",
    credentials: "include",
    headers: { "X-CSRFToken": token },
    body: formData,
  });
  return parseJson(res);
}

export async function downloadCdcTeamExpenceImportTemplate() {
  const res = await fetch("/api/cdc-team-expence/template/", { credentials: "include" });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.message || `Request failed (${res.status}).`);
  }
  const blob = await res.blob();
  const downloadUrl = window.URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = downloadUrl;
  link.download = "cdc_team_expense_import_template.xlsx";
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(downloadUrl);
}

// ── Reusable Comments ───────────────────────────────────
export async function listComments(moduleName, recordId) {
  const query = new URLSearchParams({
    module_name: String(moduleName || ""),
    record_id: String(recordId || ""),
  }).toString();
  const res = await fetch(`/api/comments/?${query}`, { credentials: "include" });
  return parseJson(res);
}

export async function createComment(payload) {
  await ensureCsrfCookie();
  const token = getCookie("csrftoken");
  const isFormData = typeof FormData !== "undefined" && payload instanceof FormData;
  const headers = isFormData
    ? { "X-CSRFToken": token }
    : { "Content-Type": "application/json", "X-CSRFToken": token };
  const res = await fetch("/api/comments/create/", {
    method: "POST",
    credentials: "include",
    headers,
    body: isFormData ? payload : JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateComment(id, payload) {
  await ensureCsrfCookie();
  const token = getCookie("csrftoken");
  const isFormData = typeof FormData !== "undefined" && payload instanceof FormData;
  const headers = isFormData
    ? { "X-CSRFToken": token }
    : { "Content-Type": "application/json", "X-CSRFToken": token };
  const res = await fetch(`/api/comments/${id}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: isFormData ? payload : JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deleteComment(id) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/comments/${id}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

export async function deleteCommentAttachment(id) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/comment-attachments/${id}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

// ── Cut Optimiser ─────────────────────────────────────────────
export async function listCutOptimiserRecords() {
  const res = await fetch("/api/cut-optimiser/", { credentials: "include" });
  return parseJson(res);
}

export async function getCutOptimiserRecordById(id) {
  const res = await fetch(`/api/cut-optimiser/${id}/`, { credentials: "include" });
  return parseJson(res);
}

export async function createCutOptimiserRecord(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/cut-optimiser/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateCutOptimiserRecord(id, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/cut-optimiser/${id}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deleteCutOptimiserRecord(id) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/cut-optimiser/${id}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  if (!res.ok) throw new Error("Delete failed");
}

// Get the latest Cut Optimiser ID (for sequential ID generation)
export async function getLatestCutOptimiserId() {
  const res = await fetch("/api/cut-optimiser/?ordering=-id&limit=1", { credentials: "include" });
  const data = await parseJson(res);
  if (data && data.results && data.results.length > 0) {
    return data.results[0].cut_optimiser_id;
  }
  // fallback: try direct array
  if (Array.isArray(data) && data.length > 0) {
    return data[0].cut_optimiser_id;
  }
  return null;
}

// Check if a Cut Optimiser ID already exists
export async function checkCutOptimiserIdExists(id) {
  const res = await fetch(`/api/cut-optimiser/?cut_optimiser_id=${encodeURIComponent(id)}`, { credentials: "include" });
  const data = await parseJson(res);
  if (data && data.results && data.results.length > 0) {
    return true;
  }
  if (Array.isArray(data) && data.length > 0) {
    return true;
  }
  return false;
}

// Check if a record exists for the same project and revision
export async function checkProjectRevisionExists(projectId, revision) {
  const res = await fetch(`/api/cut-optimiser/?project=${encodeURIComponent(projectId)}&revision=${encodeURIComponent(revision)}`, { credentials: "include" });
  const data = await parseJson(res);
  if (data && data.results && data.results.length > 0) {
    return true;
  }
  if (Array.isArray(data) && data.length > 0) {
    return true;
  }
  return false;
}

// ── Users ───────────────────────────────────────────────
export async function listUsers() {
  const res = await fetch("/api/users/", { credentials: "include" });
  return parseJson(res);
}

// ── Stock Manufacture ────────────────────────────────────
export async function listStockManufactureItems() {
  const res = await fetch("/api/stock-manufacture/", { credentials: "include" });
  return parseJson(res);
}

export async function createStockManufactureItem(payload) {
  const headers = await csrfHeaders();
  const res = await fetch("/api/stock-manufacture/create/", {
    method: "POST",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function updateStockManufactureItem(id, payload) {
  const headers = await csrfHeaders();
  const res = await fetch(`/api/stock-manufacture/${id}/`, {
    method: "PATCH",
    credentials: "include",
    headers,
    body: JSON.stringify(payload),
  });
  return parseJson(res);
}

export async function deleteStockManufactureItem(id) {
  const headers = await csrfHeaders();
  delete headers["Content-Type"];
  const res = await fetch(`/api/stock-manufacture/${id}/`, {
    method: "DELETE",
    credentials: "include",
    headers,
  });
  return parseJson(res);
}

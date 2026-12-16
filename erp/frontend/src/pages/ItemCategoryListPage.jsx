import { useCallback } from "react";
import CrudPage from "../components/CrudPage";
import {
  checkLabFurnitureItemCategoryDownstream,
  createLabFurnitureItemCategory,
  deleteLabFurnitureItemCategory,
  listLabFurnitureItemCategories,
  updateLabFurnitureItemCategory,
} from "../services/crudApi";

const COLUMNS = [
  { key: "name", label: "Item Category Name", minWidth: "260px" },
];

const FIELDS = [
  { key: "name", label: "Item Category Name", required: true, type: "text" },
];

function ItemCategoryListPage() {
  const fetchFn = useCallback(async () => {
    const data = await listLabFurnitureItemCategories();
    return Array.isArray(data?.item_categories) ? data.item_categories : [];
  }, []);

  const createFn = useCallback(async (payload) => {
    const data = await createLabFurnitureItemCategory({ name: payload.name });
    return data?.item_category;
  }, []);

  const updateFn = useCallback(async (id, payload) => {
    const data = await updateLabFurnitureItemCategory(id, { name: payload.name });
    return data?.item_category;
  }, []);

  const deleteFn = useCallback(async (id) => {
    return await deleteLabFurnitureItemCategory(id);
  }, []);

  const checkDeleteAllowedFn = useCallback(async (row) => {
    try {
      const data = await checkLabFurnitureItemCategoryDownstream(row.id);
      if (data?.has_downstream) {
        return {
          allowed: false,
          title: "Cannot Delete Item Category",
          type: "warning",
          message: `Category "${row.name}" cannot be deleted because it is linked to existing records.`,
          details: data.details || [],
          cancelLabel: "Close",
        };
      }
    } catch {
      // Fall through to confirm
    }
    return {
      allowed: true,
      title: "Confirm Delete Item Category",
      type: "danger",
      message: `Are you sure you want to delete item category "${row.name}"?`,
      confirmLabel: "Delete Category",
      cancelLabel: "Cancel",
    };
  }, []);

  return (
    <CrudPage
      title="Item Category"
      columns={COLUMNS}
      fields={FIELDS}
      fetchFn={fetchFn}
      createFn={createFn}
      updateFn={updateFn}
      deleteFn={deleteFn}
      checkDeleteAllowedFn={checkDeleteAllowedFn}
      includeAuditColumns={true}
      modalCardClassName="modal-card--item-master"
      tableMaxHeight="60vh"
      stickyHeader
      defaultPageSize={20}
    />
  );
}

export default ItemCategoryListPage;

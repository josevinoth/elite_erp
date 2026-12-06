import { useCallback, useMemo, useState } from "react";
import CrudPage from "../components/CrudPage";
import { deleteUser, listUsers, updateUserRole } from "../services/authApi";
import { getSessionUser } from "../services/sessionUser";

const COLUMNS = [
  { key: "username", label: "User Name" },
  { key: "email", label: "Email" },
  { key: "role", label: "Role" },
  { key: "team", label: "Team" },
  { key: "status", label: "Status" },
];

function toOptions(arr) {
  return (arr || []).map((name) => ({ value: name, label: name }));
}

function UsersManagementPage() {
  const currentUser = getSessionUser();
  const isSuperAdmin =
    Boolean(currentUser?.is_superuser) ||
    String(currentUser?.role || "").trim().toLowerCase() === "super admin";

  const [roleOptions, setRoleOptions] = useState([]);
  const [statusOptions, setStatusOptions] = useState([]);
  const [teamOptions, setTeamOptions] = useState([]);

  const fetchFn = useCallback(async () => {
    const data = await listUsers();
    setRoleOptions(Array.isArray(data.role_options) ? data.role_options : []);
    setStatusOptions(Array.isArray(data.status_options) ? data.status_options : []);
    setTeamOptions(Array.isArray(data.team_options) ? data.team_options : []);
    return Array.isArray(data.users) ? data.users : [];
  }, []);

  const fields = useMemo(
    () => [
      {
        key: "role",
        label: "Role",
        required: true,
        options: toOptions(roleOptions),
      },
      {
        key: "team",
        label: "Team",
        required: false,
        options: toOptions(teamOptions),
      },
      {
        key: "status",
        label: "Status",
        required: true,
        options: toOptions(statusOptions),
      },
    ],
    [roleOptions, teamOptions, statusOptions]
  );

  const createFn = useCallback(async () => {
    throw new Error("User creation is not available on this page.");
  }, []);

  const updateFn = useCallback(async (id, payload) => {
    const data = await updateUserRole(id, payload.role || "", payload.status || "", payload.team || "");
    return data.user;
  }, []);

  return (
    <CrudPage
      title="User List"
      columns={COLUMNS}
      fields={fields}
      fetchFn={fetchFn}
      createFn={createFn}
      updateFn={updateFn}
      deleteFn={isSuperAdmin ? deleteUser : null}
      showDeleteButton={isSuperAdmin}
      deleteConfirmFn={(row) => ({
        title: "Confirm Delete User",
        type: "danger",
        message: `Are you sure you want to permanently delete user "${row.username}"? Records linked to this user may lose references. Consider setting Status to "Inactive" instead.`,
        confirmLabel: "Delete User",
        cancelLabel: "Cancel",
      })}
      showAddButton={false}
      stickyHeader
      tableMaxHeight="calc(100vh - 180px)"
    />
  );
}

export default UsersManagementPage;

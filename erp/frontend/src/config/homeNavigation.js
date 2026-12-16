export const homeNavItems = [
  {
    label: "Users Management",
    to: "/users-management",
    icon: "users",
    adminOnly: true,
    children: [
      {
        label: "User Registration",
        to: "/register",
        icon: "userRegistration",
        adminOnly: true,
      },
      {
        label: "Pending Approvals",
        to: "/pending-approvals",
        icon: "pendingApprovals",
        badgeKey: "pendingCount",
        adminOnly: true,
      },
    ],
  },
  {
    label: "Projects",
    to: "/projects",
    icon: "projects",
    disableParentNavigation: true,
    children: [
      {
        label: "Projects List",
        to: "/projects",
        icon: "projectsList",
      },
      {
        label: "Layout Drawing Approval",
        to: "/projects/layout-drawing-approval",
        icon: "layoutDrawingApproval",
      },
      {
        label: "Quotation",
        to: "/projects/quotation",
        icon: "quotation",
      },
      {
        label: "Project Templates",
        to: "/project-templates",
        icon: "projectTemplates",
      },
      {
        label: "Item Retrieval",
        to: "/stock-retrieval",
        icon: "stockRetrieval",
      },
      {
        label: "Item Acceptance",
        to: "/stock-acceptance",
        icon: "stockAcceptance",
      },
      {
        label: "Item Return",
        to: "/stock-return",
        icon: "stockReturn",
      },
    ],
  },
  { label: "LCE", to: "/projects/costing", icon: "lce", superAdminOnly: true },
  { label: "LCA", to: "/projects/lca", icon: "lca", lcaOnly: true },
  { label: "Supplier", to: "/vendors", icon: "vendors" },
  { label: "Customer", to: "/customers", icon: "customerMaster" },
  {
    label: "Stock",
    to: "/stocks",
    icon: "stocks",
    disableParentNavigation: true,
    children: [
      {
        label: "Item Category",
        to: "/item-categories",
        icon: "itemCategory",
      },
      {
        label: "Item Master",
        to: "/stock-items",
        icon: "itemMaster",
      },
      {
        label: "Stocks List",
        to: "/stocks",
        icon: "stocksList",
      },
      {
        label: "Procurement Orders",
        to: "/stock-purchase/place-order",
        icon: "placeStockOrder",
        superAdminOnly: true,
      },
      {
        label: "Items to Order",
        to: "/items-to-order",
        icon: "itemsToOrder",
      },
      {
        label: "Item Retrieval",
        to: "/stock-retrieval",
        icon: "stockRetrieval",
      },
      {
        label: "Item Acceptance",
        to: "/stock-acceptance",
        icon: "stockAcceptance",
      },
      {
        label: "Item Return",
        to: "/stock-return",
        icon: "stockReturn",
      },
    ],
  },
  {
    label: "CDC Team Expence",
    to: "/cdc-team-expence",
    icon: "cdcExpense",
    cdcOnly: true,
  },
  {
    label: "Task",
    to: "/task",
    icon: "task",
    navigateAndExpand: true,
    children: [
      {
        label: "Task List",
        to: "/task/list",
        icon: "task",
      },
    ],
  },
  { label: "Timesheet", to: "/timesheet", icon: "timesheet" },
  { label: "CutSheet Optimiser", to: "/cut-sheet-optimiser", icon: "cutSheet" },
];

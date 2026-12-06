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
        label: "Stock Planning",
        to: "/stock-planning",
        icon: "stockPlanning",
      },
      {
        label: "Project Costing",
        to: "/projects/project-costing",
        icon: "projectCosting",
      },
      {
        label: "Project Templates",
        to: "/project-templates",
        icon: "projectTemplates",
      },
      {
        label: "Stock Retrieval",
        to: "/stock-retrieval",
        icon: "stockRetrieval",
      },
      {
        label: "Stock Acceptance",
        to: "/stock-acceptance",
        icon: "stockAcceptance",
      },
      {
        label: "Stock Return",
        to: "/stock-return",
        icon: "stockReturn",
      },
    ],
  },
  { label: "Landing Cost Estimate (LCE)", to: "/projects/costing", icon: "lce", superAdminOnly: true },
  { label: "Landing Cost Actuals (LCA)", to: "/projects/lca", icon: "lca", superAdminOnly: true },
  { label: "Suppliers", to: "/vendors", icon: "vendors" },
  { label: "Customer Master", to: "/customers", icon: "customerMaster" },
  { label: "Orders", to: "/orders", icon: "orders" },
  {
    label: "Stocks",
    to: "/stocks",
    icon: "stocks",
    disableParentNavigation: true,
    children: [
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
        label: "Stock Retrieval",
        to: "/stock-retrieval",
        icon: "stockRetrieval",
      },
      {
        label: "Stock Acceptance",
        to: "/stock-acceptance",
        icon: "stockAcceptance",
      },
      {
        label: "Stock Return",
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
  { label: "Task", to: "/task", icon: "task" },
  { label: "Timesheet", to: "/timesheet", icon: "timesheet" },
  { label: "CutSheet Optimiser", to: "/cut-sheet-optimiser", icon: "cutSheet" },
];

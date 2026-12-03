import { Fragment, useMemo } from "react";
import { Link, matchPath, useLocation } from "react-router-dom";
import { BsChevronRight, BsHouseDoor } from "react-icons/bs";

const ROUTE_BREADCRUMB_RULES = [
  { pattern: "/home", crumbs: () => [] },

  // Users Management
  { pattern: "/users-management", crumbs: () => [{ label: "Users Management" }] },
  {
    pattern: "/register",
    crumbs: () => [{ label: "Users Management", to: "/users-management" }, { label: "User Registration" }],
  },
  {
    pattern: "/pending-approvals",
    crumbs: () => [{ label: "Users Management", to: "/users-management" }, { label: "Pending Approvals" }],
  },

  // Projects
  { pattern: "/projects", crumbs: () => [{ label: "Projects" }, { label: "Projects List" }] },
  {
    pattern: "/projects/add",
    crumbs: () => [{ label: "Projects" }, { label: "Projects List", to: "/projects" }, { label: "Add Project" }],
  },
  {
    pattern: "/projects/record/:projectId",
    crumbs: ({ projectId }) => [
      { label: "Projects" },
      { label: "Projects List", to: "/projects" },
      { label: `Project #${projectId}` },
    ],
  },
  {
    pattern: "/projects/layout-drawing-approval",
    crumbs: () => [{ label: "Projects" }, { label: "Layout Drawing Approval" }],
  },
  { pattern: "/projects/quotation", crumbs: () => [{ label: "Projects" }, { label: "Quotation" }] },
  { pattern: "/stock-planning", crumbs: () => [{ label: "Projects" }, { label: "Stock Planning" }] },
  { pattern: "/item-costing", crumbs: () => [{ label: "Projects" }, { label: "Item Costing" }] },
  {
    pattern: "/item-costing/add",
    crumbs: () => [{ label: "Projects" }, { label: "Item Costing", to: "/item-costing" }, { label: "Add Item Costing" }],
  },
  {
    pattern: "/item-costing/:id",
    crumbs: ({ id }) => [
      { label: "Projects" },
      { label: "Item Costing", to: "/item-costing" },
      { label: `Item Costing #${id}` },
    ],
  },
  { pattern: "/projects/project-costing", crumbs: () => [{ label: "Projects" }, { label: "Project Costing" }] },
  { pattern: "/project-templates", crumbs: () => [{ label: "Projects" }, { label: "Project Templates" }] },
  { pattern: "/projects/requirements", crumbs: () => [{ label: "Projects" }, { label: "Requirements" }] },
  { pattern: "/projects/customer-po", crumbs: () => [{ label: "Projects" }, { label: "Customer PO" }] },
  { pattern: "/projects/cut-optimiser", crumbs: () => [{ label: "Projects" }, { label: "Cut Optimiser" }] },
  {
    pattern: "/projects/cut-optimiser/add",
    crumbs: () => [
      { label: "Projects" },
      { label: "Cut Optimiser", to: "/projects/cut-optimiser" },
      { label: "Add Cut Optimiser" },
    ],
  },
  {
    pattern: "/projects/cut-optimiser/record/:recordId",
    crumbs: ({ recordId }) => [
      { label: "Projects" },
      { label: "Cut Optimiser", to: "/projects/cut-optimiser" },
      { label: `Record #${recordId}` },
    ],
  },

  // LCE & LCA
  { pattern: "/projects/costing", crumbs: () => [{ label: "Landing Cost Estimate (LCE)" }] },
  {
    pattern: "/projects/costing/add",
    crumbs: () => [{ label: "Landing Cost Estimate (LCE)", to: "/projects/costing" }, { label: "Add LCE" }],
  },
  {
    pattern: "/projects/costing/record/:lceId",
    crumbs: ({ lceId }) => [
      { label: "Landing Cost Estimate (LCE)", to: "/projects/costing" },
      { label: `LCE #${lceId}` },
    ],
  },
  {
    pattern: "/lce/add",
    crumbs: () => [{ label: "Landing Cost Estimate (LCE)", to: "/projects/costing" }, { label: "Add LCE" }],
  },
  {
    pattern: "/lce/record/:lceId",
    crumbs: ({ lceId }) => [
      { label: "Landing Cost Estimate (LCE)", to: "/projects/costing" },
      { label: `LCE #${lceId}` },
    ],
  },
  { pattern: "/projects/lca", crumbs: () => [{ label: "Landing Cost Actuals (LCA)" }] },
  {
    pattern: "/projects/lca/add",
    crumbs: () => [{ label: "Landing Cost Actuals (LCA)", to: "/projects/lca" }, { label: "Add LCA" }],
  },
  {
    pattern: "/projects/lca/record/:lcaId",
    crumbs: ({ lcaId }) => [
      { label: "Landing Cost Actuals (LCA)", to: "/projects/lca" },
      { label: `LCA #${lcaId}` },
    ],
  },
  {
    pattern: "/lca/add",
    crumbs: () => [{ label: "Landing Cost Actuals (LCA)", to: "/projects/lca" }, { label: "Add LCA" }],
  },
  {
    pattern: "/lca/record/:lcaId",
    crumbs: ({ lcaId }) => [
      { label: "Landing Cost Actuals (LCA)", to: "/projects/lca" },
      { label: `LCA #${lcaId}` },
    ],
  },

  // Vendors, Customers, Orders
  { pattern: "/vendors", crumbs: () => [{ label: "Vendors" }] },
  { pattern: "/vendors/add", crumbs: () => [{ label: "Vendors", to: "/vendors" }, { label: "Add Vendor" }] },
  {
    pattern: "/vendors/edit/:id",
    crumbs: ({ id }) => [{ label: "Vendors", to: "/vendors" }, { label: `Edit Vendor #${id}` }],
  },
  { pattern: "/customers", crumbs: () => [{ label: "Customer Master" }] },
  { pattern: "/orders", crumbs: () => [{ label: "Orders" }] },

  // Stocks
  { pattern: "/stock-items", crumbs: () => [{ label: "Stocks" }, { label: "Item Master" }] },
  { pattern: "/stock-item-code-names", crumbs: () => [{ label: "Stocks" }, { label: "Item Code" }] },
  { pattern: "/stocks", crumbs: () => [{ label: "Stocks" }, { label: "Stocks List" }] },
  { pattern: "/stock-maintenance", crumbs: () => [{ label: "Stocks" }, { label: "Stock Maintenance" }] },
  { pattern: "/stock-manufacture", crumbs: () => [{ label: "Stocks" }, { label: "Stock Manufacture" }] },
  { pattern: "/stock-purchase", crumbs: () => [{ label: "Stocks" }, { label: "Received Goods" }] },
  {
    pattern: "/stock-purchase/add",
    crumbs: () => [
      { label: "Stocks" },
      { label: "Received Goods", to: "/stock-purchase" },
      { label: "Add Received Goods" },
    ],
  },
  {
    pattern: "/stock-purchase/record/:purchaseId",
    crumbs: ({ purchaseId }) => [
      { label: "Stocks" },
      { label: "Received Goods", to: "/stock-purchase" },
      { label: `Record #${purchaseId}` },
    ],
  },
  {
    pattern: "/stock-purchase/item-trace/:itemId",
    crumbs: ({ itemId }) => [
      { label: "Stocks" },
      { label: "Received Goods", to: "/stock-purchase" },
      { label: `Item Trace #${itemId}` },
    ],
  },
  { pattern: "/stock-purchase/place-order", crumbs: () => [{ label: "Stocks" }, { label: "Procurement Orders" }] },
  { pattern: "/items-to-order", crumbs: () => [{ label: "Stocks" }, { label: "Items to Order" }] },
  { pattern: "/stock-retrieval", crumbs: () => [{ label: "Stocks" }, { label: "Stock Retrieval" }] },
  { pattern: "/stock-acceptance", crumbs: () => [{ label: "Stocks" }, { label: "Stock Acceptance" }] },
  { pattern: "/stock-return", crumbs: () => [{ label: "Stocks" }, { label: "Stock Return" }] },

  // Other top-level modules
  { pattern: "/cdc-team-expence", crumbs: () => [{ label: "CDC Team Expence" }] },
  { pattern: "/task", crumbs: () => [{ label: "Task" }] },
  { pattern: "/timesheet", crumbs: () => [{ label: "Timesheet" }] },
  { pattern: "/projects/cutsheet-optimiser", crumbs: () => [{ label: "CutSheet Optimiser" }] },
  { pattern: "/cut-sheet-optimiser", crumbs: () => [{ label: "CutSheet Optimiser" }] },
];

function formatFallbackSegment(segment) {
  return decodeURIComponent(segment)
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

function buildBreadcrumbs(pathname) {
  for (const rule of ROUTE_BREADCRUMB_RULES) {
    const matched = matchPath({ path: rule.pattern, end: true }, pathname);
    if (matched) {
      const trail = rule.crumbs(matched.params || {});
      if (trail.length === 0) {
        return [{ label: "Home" }];
      }
      return [{ label: "Home", to: "/home" }, ...trail];
    }
  }

  const segments = pathname.split("/").filter(Boolean);
  if (segments.length === 0) {
    return [{ label: "Home" }];
  }
  return [
    { label: "Home", to: "/home" },
    ...segments.map((seg) => ({ label: formatFallbackSegment(seg) })),
  ];
}

function Breadcrumbs({ isAuthenticated = false }) {
  const { pathname } = useLocation();

  const items = useMemo(() => buildBreadcrumbs(pathname), [pathname]);

  if (!isAuthenticated || pathname === "/" || pathname === "/home" || pathname === "/login" || pathname === "/reset-password") {
    return null;
  }

  return (
    <nav className="app-breadcrumbs" aria-label="Breadcrumb">
      <ol className="app-breadcrumbs__list">
        {items.map((item, idx) => {
          const isLast = idx === items.length - 1;
          const isHome = idx === 0;
          return (
            <Fragment key={`${item.label}-${idx}`}>
              {idx > 0 ? (
                <li className="app-breadcrumbs__separator" aria-hidden="true">
                  <BsChevronRight />
                </li>
              ) : null}
              <li className="app-breadcrumbs__item">
                {!isLast && item.to ? (
                  <Link className="app-breadcrumbs__link" to={item.to}>
                    {isHome ? <BsHouseDoor className="app-breadcrumbs__home-icon" aria-hidden="true" /> : null}
                    <span>{item.label}</span>
                  </Link>
                ) : (
                  <span
                    className={isLast ? "app-breadcrumbs__current" : "app-breadcrumbs__group"}
                    aria-current={isLast ? "page" : undefined}
                  >
                    {isHome ? <BsHouseDoor className="app-breadcrumbs__home-icon" aria-hidden="true" /> : null}
                    <span>{item.label}</span>
                  </span>
                )}
              </li>
            </Fragment>
          );
        })}
      </ol>
    </nav>
  );
}

export default Breadcrumbs;

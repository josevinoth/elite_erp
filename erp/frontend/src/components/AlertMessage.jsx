import "../styles/ProjectCostingSummary.css";

const ICONS_BY_TYPE = {
  default: "ℹ️",
  success: "✔️",
  info: "📘",
  danger: "❌",
  warning: "⚠️",
};

const normalizeType = (type) => {
  const raw = String(type || "").trim().toLowerCase();
  if (raw === "error") return "danger";
  if (raw === "") return "default";
  if (["default", "success", "info", "danger", "warning"].includes(raw)) {
    return raw;
  }
  return "default";
};

function AlertMessage({ type = "default", message = "", items = [] }) {
  const cleanItems = Array.isArray(items)
    ? items.map((item) => String(item || "").trim()).filter(Boolean)
    : [];
  const normalizedMessage = String(message || "").trim();

  if (!normalizedMessage && cleanItems.length === 0) return null;

  const alertType = normalizeType(type);
  const icon = ICONS_BY_TYPE[alertType] || ICONS_BY_TYPE.default;
  const cleanText = (text) =>
    alertType === "warning" ? text.replace(/^([\u26A0]\uFE0F?|⚠️)\s*/u, "") : text;

  const singleText = normalizedMessage || (cleanItems.length === 1 ? cleanItems[0] : "");
  const bulletItems = normalizedMessage ? cleanItems : (cleanItems.length > 1 ? cleanItems : []);

  return (
    <div
      className={`erp-alert alert alert-${alertType} erp-alert-${alertType}`}
      role="status"
      aria-live="polite"
      style={bulletItems.length > 0 ? { alignItems: "flex-start" } : undefined}
    >
      <span className="alert-icon" aria-hidden="true">{icon}</span>
      <div className="erp-alert__text" style={{ flex: 1 }}>
        {singleText ? <div>{cleanText(singleText)}</div> : null}
        {bulletItems.length > 0 ? (
          <ul style={{ margin: singleText ? "0.35rem 0 0 1.2rem" : "0 0 0 1.2rem", padding: 0 }}>
            {bulletItems.map((item, idx) => (
              <li key={`${idx}-${item}`} style={{ marginBottom: idx < bulletItems.length - 1 ? "0.2rem" : 0 }}>
                {cleanText(item)}
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </div>
  );
}

export default AlertMessage;


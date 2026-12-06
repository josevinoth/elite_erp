export const THEME_STORAGE_KEY = "elite_erp_theme";

export const APP_THEMES = [
  { id: "black", name: "Obsidian Black", swatch: "#111827" },
  { id: "indigo", name: "Classic Indigo", swatch: "#556ee6" },
  { id: "emerald", name: "Emerald Slate", swatch: "#0f766e" },
  { id: "ocean", name: "Ocean Blue", swatch: "#0284c7" },
  { id: "plum", name: "Royal Plum", swatch: "#7c3aed" },
  { id: "amber", name: "Warm Amber", swatch: "#d97706" },
  { id: "crimson", name: "Crimson Graphite", swatch: "#dc2626" },
  { id: "grey", name: "Steel Grey", swatch: "#4b5563" },
];

export function getSavedTheme() {
  try {
    const saved = localStorage.getItem(THEME_STORAGE_KEY);
    if (saved && APP_THEMES.some((t) => t.id === saved)) {
      return saved;
    }
  } catch (_e) {
    // Ignore storage access errors
  }
  return "indigo";
}

export function applyAppTheme(themeId) {
  const validId = APP_THEMES.some((t) => t.id === themeId) ? themeId : "indigo";
  if (validId === "indigo") {
    document.documentElement.removeAttribute("data-theme");
  } else {
    document.documentElement.setAttribute("data-theme", validId);
  }
  try {
    localStorage.setItem(THEME_STORAGE_KEY, validId);
  } catch (_e) {
    // Ignore storage access errors
  }
  return validId;
}

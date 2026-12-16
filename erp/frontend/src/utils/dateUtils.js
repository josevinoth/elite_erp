function pad2(val) {
  return String(val).padStart(2, "0");
}

function parseDateParts(value) {
  if (value == null || value === "") return null;
  if (value instanceof Date) {
    if (Number.isNaN(value.getTime())) return null;
    return {
      year: value.getFullYear(),
      month: value.getMonth() + 1,
      day: value.getDate(),
      hours: value.getHours(),
      minutes: value.getMinutes(),
      hasTime: true,
    };
  }

  const text = String(value).trim();
  if (!text || text === "—" || text === "-") return null;

  // Already DD-MM-YYYY or DD-MM-YYYY HH:MM(:SS)
  const dmyMatch = text.match(/^(\d{2})-(\d{2})-(\d{4})(?:[ T](\d{2}):(\d{2})(?::\d{2})?)?$/);
  if (dmyMatch) {
    return {
      day: Number(dmyMatch[1]),
      month: Number(dmyMatch[2]),
      year: Number(dmyMatch[3]),
      hours: dmyMatch[4] != null ? Number(dmyMatch[4]) : 0,
      minutes: dmyMatch[5] != null ? Number(dmyMatch[5]) : 0,
      hasTime: dmyMatch[4] != null,
    };
  }

  // Date-only YYYY-MM-DD
  const ymdOnly = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (ymdOnly) {
    return {
      year: Number(ymdOnly[1]),
      month: Number(ymdOnly[2]),
      day: Number(ymdOnly[3]),
      hours: 0,
      minutes: 0,
      hasTime: false,
    };
  }

  // ISO with timezone (Z or +/-HH:MM) -> convert to local time
  const hasTz = /(Z|[+-]\d{2}:?\d{2})$/i.test(text);
  if (hasTz) {
    const d = new Date(text);
    if (!Number.isNaN(d.getTime())) {
      return {
        year: d.getFullYear(),
        month: d.getMonth() + 1,
        day: d.getDate(),
        hours: d.getHours(),
        minutes: d.getMinutes(),
        hasTime: true,
      };
    }
  }

  // Naive YYYY-MM-DD HH:MM(:SS) or YYYY-MM-DDTHH:MM(:SS)
  const ymdTime = text.match(/^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/);
  if (ymdTime) {
    return {
      year: Number(ymdTime[1]),
      month: Number(ymdTime[2]),
      day: Number(ymdTime[3]),
      hours: Number(ymdTime[4]),
      minutes: Number(ymdTime[5]),
      hasTime: true,
    };
  }

  // Fallback JS Date parser
  const parsed = new Date(text);
  if (!Number.isNaN(parsed.getTime())) {
    return {
      year: parsed.getFullYear(),
      month: parsed.getMonth() + 1,
      day: parsed.getDate(),
      hours: parsed.getHours(),
      minutes: parsed.getMinutes(),
      hasTime: true,
    };
  }

  return null;
}

/**
 * Formats a date/timestamp as DD-MM-YYYY.
 */
export function formatDateDMY(value) {
  if (value == null || value === "") return "";
  const parts = parseDateParts(value);
  if (!parts) return String(value);
  return `${pad2(parts.day)}-${pad2(parts.month)}-${parts.year}`;
}

/**
 * Formats a date/timestamp as DD-MM-YYYY HH:MM (or DD-MM-YYYY if date-only).
 */
export function formatDateTimeDMY(value) {
  if (value == null || value === "") return "";
  const parts = parseDateParts(value);
  if (!parts) return String(value);
  const datePart = `${pad2(parts.day)}-${pad2(parts.month)}-${parts.year}`;
  if (!parts.hasTime) return datePart;
  return `${datePart} ${pad2(parts.hours)}:${pad2(parts.minutes)}`;
}

export function formatUtcDateTime(dateString) {
  return formatDateTimeDMY(dateString);
}

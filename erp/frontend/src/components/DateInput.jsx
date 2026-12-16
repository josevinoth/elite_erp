import { useEffect, useRef, useState } from "react";
import { BsCalendar3 } from "react-icons/bs";

function isoToDmy(iso) {
  if (!iso || typeof iso !== "string") return "";
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return iso;
  return `${m[3]}-${m[2]}-${m[1]}`;
}

function dmyToIso(dmy) {
  if (!dmy || typeof dmy !== "string") return null;
  const m = dmy.trim().match(/^(\d{2})[-/](\d{2})[-/](\d{4})$/);
  if (!m) return null;
  const dd = Number(m[1]);
  const mm = Number(m[2]);
  const yyyy = Number(m[3]);
  if (mm < 1 || mm > 12 || dd < 1 || dd > 31) return null;
  const test = new Date(yyyy, mm - 1, dd);
  if (
    test.getFullYear() !== yyyy ||
    test.getMonth() !== mm - 1 ||
    test.getDate() !== dd
  ) {
    return null;
  }
  return `${yyyy}-${String(mm).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

/**
 * Drop-in replacement for <input type="date"> that always displays DD-MM-YYYY
 * while keeping the underlying value and onChange payload in YYYY-MM-DD.
 */
export default function DateInput({
  id,
  name,
  value = "",
  onChange,
  className = "auth-input",
  style,
  disabled = false,
  readOnly = false,
  required = false,
  min,
  max,
  placeholder = "dd-mm-yyyy",
  title,
  "aria-label": ariaLabel,
}) {
  const [text, setText] = useState(() => isoToDmy(value));
  const pickerRef = useRef(null);

  useEffect(() => {
    setText(isoToDmy(value));
  }, [value]);

  const emitChange = (nextIso) => {
    if (!onChange) return;
    onChange({
      target: {
        name: name || "",
        id: id || "",
        value: nextIso,
        type: "date",
      },
    });
  };

  const handleTextChange = (e) => {
    const raw = e.target.value;
    setText(raw);
    if (raw.trim() === "") {
      emitChange("");
      return;
    }
    const iso = dmyToIso(raw);
    if (iso) {
      emitChange(iso);
    }
  };

  const handleBlur = () => {
    if (text.trim() === "") {
      if (value) emitChange("");
      return;
    }
    const iso = dmyToIso(text);
    if (iso) {
      setText(isoToDmy(iso));
    } else {
      setText(isoToDmy(value));
    }
  };

  const openPicker = () => {
    if (disabled || readOnly || !pickerRef.current) return;
    try {
      if (typeof pickerRef.current.showPicker === "function") {
        pickerRef.current.showPicker();
      } else {
        pickerRef.current.focus();
        pickerRef.current.click();
      }
    } catch {
      pickerRef.current.focus();
      pickerRef.current.click();
    }
  };

  const handlePickerChange = (e) => {
    const nextIso = e.target.value || "";
    setText(isoToDmy(nextIso));
    emitChange(nextIso);
  };

  return (
    <div
      style={{
        position: "relative",
        display: "inline-flex",
        alignItems: "center",
        width: style?.width || "100%",
        minWidth: style?.minWidth,
        maxWidth: style?.maxWidth,
      }}
    >
      <input
        id={id}
        name={name}
        type="text"
        inputMode="numeric"
        className={className}
        style={{
          ...style,
          paddingRight: "2.1rem",
          width: "100%",
        }}
        value={text}
        onChange={handleTextChange}
        onBlur={handleBlur}
        placeholder={placeholder}
        disabled={disabled}
        readOnly={readOnly}
        required={required}
        title={title}
        aria-label={ariaLabel}
        maxLength={10}
      />
      <button
        type="button"
        onClick={openPicker}
        disabled={disabled || readOnly}
        tabIndex={-1}
        aria-label="Open calendar"
        style={{
          position: "absolute",
          right: "0.45rem",
          top: "50%",
          transform: "translateY(-50%)",
          background: "transparent",
          border: "none",
          padding: "0.2rem",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          color: disabled ? "#94a3b8" : "#475569",
          cursor: disabled || readOnly ? "default" : "pointer",
        }}
      >
        <BsCalendar3 size={14} aria-hidden="true" />
      </button>
      <input
        ref={pickerRef}
        type="date"
        tabIndex={-1}
        aria-hidden="true"
        value={value || ""}
        min={min}
        max={max}
        disabled={disabled || readOnly}
        onChange={handlePickerChange}
        style={{
          position: "absolute",
          right: 0,
          bottom: 0,
          width: "1px",
          height: "1px",
          opacity: 0,
          pointerEvents: "none",
          border: 0,
          padding: 0,
        }}
      />
    </div>
  );
}

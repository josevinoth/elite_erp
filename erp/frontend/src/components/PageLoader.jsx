import { useId } from "react";

export default function PageLoader({
  label = "Loading...",
  size = "md",
  compact = false,
}) {
  const gradientId = useId();
  const dimensions = size === "sm" ? 76 : 112;

  return (
    <div
      className={`elite-loader${compact ? " elite-loader--compact" : ""}`}
      role="status"
      aria-live="polite"
      aria-label={label}
    >
      <div
        className="elite-loader__ring-wrap"
        style={{ width: dimensions, height: dimensions }}
      >
        <svg
          className="elite-loader__svg"
          viewBox="0 0 120 120"
          width={dimensions}
          height={dimensions}
          aria-hidden="true"
        >
          <defs>
            <linearGradient id={gradientId} x1="0%" y1="0%" x2="100%" y2="100%">
              <stop offset="0%" stopColor="#38bdf8" />
              <stop offset="50%" stopColor="#4f63d2" />
              <stop offset="100%" stopColor="#6366f1" />
            </linearGradient>
          </defs>
          <circle
            className="elite-loader__track"
            cx="60"
            cy="60"
            r="50"
            fill="none"
            strokeWidth="6"
          />
          <g className="elite-loader__arc-group">
            <circle
              className="elite-loader__arc"
              cx="60"
              cy="60"
              r="50"
              fill="none"
              stroke={`url(#${gradientId})`}
              strokeWidth="6.5"
              strokeLinecap="round"
              strokeDasharray="215 100"
            />
            <circle cx="17" cy="86" r="2.2" fill="#38bdf8" opacity="0.85" />
            <circle cx="12" cy="79" r="1.4" fill="#6366f1" opacity="0.65" />
          </g>
        </svg>
        <span className="elite-loader__text">{label}</span>
      </div>
    </div>
  );
}

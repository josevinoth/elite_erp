import React, { useState, useEffect } from 'react';
import { listProjects } from '../services/crudApi';
import { formatDateTimeDMY } from '../utils/dateUtils';
import { useNavigate, useParams } from 'react-router-dom';
import {
  BsPencilSquare,
  BsTrashFill,
  BsCheckLg,
  BsX,
  BsPlusLg,
  BsArrowRepeat,
  BsLockFill,
  BsZoomIn,
  BsZoomOut,
  BsChevronLeft,
  BsChevronRight,
} from 'react-icons/bs';
import jsPDF from 'jspdf';
import 'jspdf-autotable';
import eliteLogo from '../assets/logos/elite_logo.png';
import { buildPackedSheetsForScenario, CUT_PALETTE } from '../utils/cutPackingEngine';
import '../styles/CutSheetOptimiser.css';
import {
  createCutOptimiserRecord,
  updateCutOptimiserRecord,
  getCutOptimiserRecordById,
  getLatestCutOptimiserId
} from '../services/crudApi';
import { getSessionUser } from '../services/sessionUser';
import ConfirmPopupModal from '../components/ConfirmPopupModal';

function incrementRevision(value) {
  const raw = String(value || '1').trim();
  const normalized = raw.toLowerCase().startsWith('r') ? raw.slice(1) : raw;
  const match = normalized.match(/^(\d+)$/);
  if (!match) return '1';
  const next = String(parseInt(match[1], 10) + 1);
  return next.padStart(match[1].length, '0');
}

function isDuplicateRevisionError(err) {
  const message = String(
      err?.payload?.message
      || err?.message
      || ''
  ).toLowerCase();

  return message.includes('project and revision') && message.includes('already exists');
}

// ─── Shared packing engine + palette ─────────────────────────────────────────

const CUT_COLORS = [
  '#4e79a7','#f28e2b','#e15759','#76b7b2','#59a14f',
  '#edc948','#b07aa1','#ff9da7','#9c755f','#bab0ac',
  '#d4a5a5','#a8d8ea','#aa96da','#fcbad3','#c7f2a4',
];

// ─── SVG visualisation for one sheet ──────────────────────────────────────────
const MAX_SVG_W = 560;
const MAX_SVG_H = 400;

function getVisualSheetTransform(rawW, rawH) {
  const width = parseFloat(rawW) || 0;
  const height = parseFloat(rawH) || 0;
  const rotate = height > width;

  return {
    width: rotate ? height : width,
    height: rotate ? width : height,
    rotate,
  };
}

function mapPlacementForVisual(p, rawW, rawH, rotate) {
  const dW = p.displayW ?? p.placedW;
  const dH = p.displayH ?? p.placedH;

  if (!rotate) {
    return { x: p.x, y: p.y, w: dW, h: dH };
  }

  return {
    x: rawH - (p.y + dH),
    y: p.x,
    w: dH,
    h: dW,
  };
}

function SheetSVG({
  placements,
  rawW,
  rawH,
  sheetNum,
  unitLabel,
  kerfThickness = 0,
  edgeTrim = 0,
  zoom = 1,
  showDimensions = true,
  showWasteHatch = true,
  highlightedCutKey = null,
  onHoverPlacement = null,
}) {
  const visual = getVisualSheetTransform(rawW, rawH);
  const baseScale = Math.min(MAX_SVG_W / visual.width, MAX_SVG_H / visual.height);
  const scale = baseScale * zoom;
  const dispW = visual.width * scale;
  const dispH = visual.height * scale;
  const PAD_LEFT = 46;
  const PAD_TOP = 30;
  const PAD_RIGHT = 16;
  const PAD_BOTTOM = 16;
  const svgW = dispW + PAD_LEFT + PAD_RIGHT;
  const svgH = dispH + PAD_TOP + PAD_BOTTOM;

  const safePlacements = Array.isArray(placements) ? placements : [];
  const usedArea = safePlacements.reduce((s, p) => s + (p.displayW ?? p.placedW) * (p.displayH ?? p.placedH), 0);
  const totalArea = rawW * rawH;
  const eff = totalArea > 0 ? ((usedArea / totalArea) * 100).toFixed(1) : '0.0';
  const wastePct = Math.max(0, 100 - parseFloat(eff)).toFixed(1);
  const bladeGapStroke = Math.max(1.5, (parseFloat(kerfThickness) || 0) * scale * 4);
  const trimPx = Math.max(0, (parseFloat(edgeTrim) || 0) * scale);
  const hatchId = `cso-waste-hatch-${sheetNum}`;

  return (
    <div style={{ marginBottom: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8, marginBottom: 8 }}>
        <div style={{ fontWeight: 700, fontSize: '0.96rem', color: '#0f172a' }}>
          Sheet #{sheetNum}{' '}
          <span style={{ fontWeight: 500, fontSize: '0.84rem', color: '#475569' }}>
            ({formatDimsLongFirst(rawW, rawH)}{unitLabel ? ` ${unitLabel}` : ''})
          </span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: '0.82rem' }}>
          <span style={{ color: '#475569' }}>
            <b>{safePlacements.length}</b> panel{safePlacements.length !== 1 ? 's' : ''}
          </span>
          <span style={{
            padding: '2px 8px',
            borderRadius: 999,
            fontWeight: 700,
            background: parseFloat(eff) >= 75 ? '#dcfce7' : parseFloat(eff) >= 50 ? '#fef3c7' : '#fee2e2',
            color: parseFloat(eff) >= 75 ? '#166534' : parseFloat(eff) >= 50 ? '#92400e' : '#991b1b',
          }}>
            Used {eff}% • Waste {wastePct}%
          </span>
        </div>
      </div>

      <svg
        width={svgW}
        height={svgH}
        viewBox={`0 0 ${svgW} ${svgH}`}
        style={{
          display: 'block',
          userSelect: 'none',
          maxWidth: zoom <= 1 ? '100%' : 'none',
          height: zoom <= 1 ? 'auto' : undefined,
        }}
      >
        <defs>
          <pattern id={hatchId} width="8" height="8" patternTransform="rotate(45 0 0)" patternUnits="userSpaceOnUse">
            <line x1="0" y1="0" x2="0" y2="8" stroke="#cbd5e1" strokeWidth="1.5" />
          </pattern>
          {safePlacements.map((p, i) => {
            const mapped = mapPlacementForVisual(p, rawW, rawH, visual.rotate);
            const px = mapped.x * scale;
            const py = mapped.y * scale;
            const pw = mapped.w * scale;
            const ph = mapped.h * scale;
            return (
              <clipPath key={`clip-${i}`} id={`cso-clip-${sheetNum}-${i}`}>
                <rect x={px + 1.5} y={py + 1.5} width={Math.max(0, pw - 3)} height={Math.max(0, ph - 3)} />
              </clipPath>
            );
          })}
        </defs>

        {/* Top Length Ruler */}
        <line x1={PAD_LEFT} y1={14} x2={PAD_LEFT + dispW} y2={14} stroke="#64748b" strokeWidth={1.2} />
        <line x1={PAD_LEFT} y1={9} x2={PAD_LEFT} y2={19} stroke="#64748b" strokeWidth={1.2} />
        <line x1={PAD_LEFT + dispW} y1={9} x2={PAD_LEFT + dispW} y2={19} stroke="#64748b" strokeWidth={1.2} />
        <rect x={PAD_LEFT + dispW / 2 - 42} y={4} width={84} height={18} rx={3} fill="#ffffff" />
        <text x={PAD_LEFT + dispW / 2} y={14} textAnchor="middle" dominantBaseline="middle" fontSize={11} fontWeight="700" fill="#1e293b">
          {visual.width}{unitLabel ? ` ${unitLabel}` : ''}
        </text>

        {/* Left Width Ruler */}
        <line x1={18} y1={PAD_TOP} x2={18} y2={PAD_TOP + dispH} stroke="#64748b" strokeWidth={1.2} />
        <line x1={13} y1={PAD_TOP} x2={23} y2={PAD_TOP} stroke="#64748b" strokeWidth={1.2} />
        <line x1={13} y1={PAD_TOP + dispH} x2={23} y2={PAD_TOP + dispH} stroke="#64748b" strokeWidth={1.2} />
        <text
          x={14}
          y={PAD_TOP + dispH / 2}
          textAnchor="middle"
          dominantBaseline="middle"
          fontSize={11}
          fontWeight="700"
          fill="#1e293b"
          transform={`rotate(-90 14 ${PAD_TOP + dispH / 2})`}
        >
          {visual.height}{unitLabel ? ` ${unitLabel}` : ''}
        </text>

        {/* Stock Sheet Background + Waste Hatch */}
        <g transform={`translate(${PAD_LEFT}, ${PAD_TOP})`}>
          <rect x={0} y={0} width={dispW} height={dispH} fill="#f1f5f9" stroke="#334155" strokeWidth={2} rx={2} />
          {showWasteHatch && (
            <rect x={0} y={0} width={dispW} height={dispH} fill={`url(#${hatchId})`} opacity={0.85} />
          )}

          {/* Optional Edge Trim Margin Guide */}
          {trimPx > 0 && dispW > trimPx * 2 && dispH > trimPx * 2 && (
            <rect
              x={trimPx}
              y={trimPx}
              width={dispW - trimPx * 2}
              height={dispH - trimPx * 2}
              fill="none"
              stroke="#94a3b8"
              strokeWidth={1}
              strokeDasharray="4 3"
            />
          )}

          {/* Cut Panels */}
          {safePlacements.map((p, i) => {
            const mapped = mapPlacementForVisual(p, rawW, rawH, visual.rotate);
            const px = mapped.x * scale;
            const py = mapped.y * scale;
            const pw = mapped.w * scale;
            const ph = mapped.h * scale;
            const cx = px + pw / 2;
            const cy = py + ph / 2;
            const nameText = `${p.name || ''}${p.rotated ? ' ↻' : ''}`;
            const dimLabel = `${Number((p.w || 0).toFixed(2))} × ${Number((p.h || 0).toFixed(2))}`;
            const rotateLabel = ph > pw * 1.25 && nameText.length * 6.5 > pw - 8;
            const availSpan = (rotateLabel ? ph : pw) - 8;
            const availCross = (rotateLabel ? pw : ph) - 6;
            const showName = availSpan > 16 && availCross > 10;
            const showDimLine = showDimensions && availSpan > 30 && availCross > 22;
            const maxFsByCross = availCross / (showDimLine ? 2.45 : 1.35);
            const maxFsByName = nameText.length > 0 ? availSpan / (nameText.length * 0.62) : 13;
            const fs = Math.max(6.5, Math.min(13, maxFsByCross, maxFsByName));
            const maxDimFsBySpan = dimLabel.length > 0 ? availSpan / (dimLabel.length * 0.58) : 11;
            const dimFs = Math.max(6, Math.min(fs - 1.2, maxDimFsBySpan));
            const isDimmed = highlightedCutKey && String(p.cutKey) !== String(highlightedCutKey);
            const isHighlighted = highlightedCutKey && String(p.cutKey) === String(highlightedCutKey);

            return (
              <g
                key={i}
                style={{ cursor: 'pointer', transition: 'opacity 0.15s ease' }}
                opacity={isDimmed ? 0.32 : 1}
                onMouseEnter={() => onHoverPlacement?.(p)}
                onMouseLeave={() => onHoverPlacement?.(null)}
              >
                <rect
                  x={px}
                  y={py}
                  width={pw}
                  height={ph}
                  fill={p.color}
                  stroke="#f8fafc"
                  strokeWidth={bladeGapStroke}
                  rx={1.5}
                />
                <rect
                  x={px}
                  y={py}
                  width={pw}
                  height={ph}
                  fill="none"
                  stroke={isHighlighted ? '#0f172a' : '#1e293b'}
                  strokeWidth={isHighlighted ? 2.2 : 0.9}
                  opacity={0.92}
                  rx={1.5}
                />
                <g clipPath={`url(#cso-clip-${sheetNum}-${i})`}>
                  <g transform={rotateLabel ? `rotate(-90 ${cx} ${cy})` : undefined}>
                    {showName && (
                      <text
                        x={cx}
                        y={cy - (showDimLine ? fs * 0.55 : 0)}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fontSize={fs}
                        fill="#ffffff"
                        fontWeight="700"
                        style={{ pointerEvents: 'none', textShadow: '0 1px 2px rgba(0,0,0,0.35)' }}
                      >
                        {nameText}
                      </text>
                    )}
                    {showDimLine && (
                      <text
                        x={cx}
                        y={cy + fs * 0.72}
                        textAnchor="middle"
                        dominantBaseline="middle"
                        fontSize={dimFs}
                        fill="#f8fafc"
                        fontWeight="600"
                        style={{ pointerEvents: 'none', textShadow: '0 1px 2px rgba(0,0,0,0.35)' }}
                      >
                        {dimLabel}
                      </text>
                    )}
                  </g>
                </g>
              </g>
            );
          })}
        </g>
      </svg>
    </div>
  );
}

// ──────────────────────────────────────────────────────────────────────────────

// Helper function to convert area based on unit system
function convertAreaToStandard(area, unitSymbol) {
  // area is in unit²
  // Returns [areaInM2, areaInFt2]
  if (!unitSymbol) return [area, area * 10.764];

  const symbol = (unitSymbol || '').toLowerCase().trim();

  if (symbol === 'mm') {
    // mm² to m² = divide by 1,000,000; to ft² = divide by 92,903.04
    return [area / 1000000, area / 92903.04];
  } else if (symbol === 'cm') {
    // cm² to m² = divide by 10,000; to ft² = divide by 929.03
    return [area / 10000, area / 929.03];
  } else if (symbol === 'm') {
    // m² to m² = 1; to ft² = multiply by 10.764
    return [area, area * 10.764];
  } else if (symbol === 'ft' || symbol === 'feet') {
    // ft² to m² = divide by 10.764; to ft² = 1
    return [area / 10.764, area];
  } else if (symbol === 'in' || symbol === 'inch') {
    // in² to m² = divide by 1550; to ft² = divide by 144
    return [area / 1550, area / 144];
  }

  // Default: assume area is in m²
  return [area, area * 10.764];
}

function toNumber(value) {
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : 0;
}

function formatDimsLongFirst(a, b) {
  const av = toNumber(a);
  const bv = toNumber(b);
  const longer = Math.max(av, bv);
  const shorter = Math.min(av, bv);
  return `${longer} x ${shorter}`;
}

function formatDimsLengthWidth(lengthValue, widthValue) {
  return `${toNumber(lengthValue)} x ${toNumber(widthValue)}`;
}

function convertMmToUnit(mmValue, unitSymbol) {
  const mm = parseFloat(mmValue);
  if (!Number.isFinite(mm) || mm <= 0) return 0;

  const symbol = String(unitSymbol || '').toLowerCase().trim();
  if (symbol === 'mm') return mm;
  if (symbol === 'cm') return mm / 10;
  if (symbol === 'm') return mm / 1000;
  if (symbol === 'ft' || symbol === 'feet') return mm / 304.8;
  if (symbol === 'in' || symbol === 'inch') return mm / 25.4;
  return mm;
}

function convertUnitToMm(value, unitSymbol) {
  const n = parseFloat(value);
  if (!Number.isFinite(n) || n <= 0) return 0;

  const symbol = String(unitSymbol || '').toLowerCase().trim();
  if (symbol === 'mm') return n;
  if (symbol === 'cm') return n * 10;
  if (symbol === 'm') return n * 1000;
  if (symbol === 'ft' || symbol === 'feet') return n * 304.8;
  if (symbol === 'in' || symbol === 'inch') return n * 25.4;
  return n;
}

function canFitInRawSheet(cutLength, cutWidth, rawLength, rawWidth) {
  const l = parseFloat(cutLength);
  const w = parseFloat(cutWidth);
  const rl = parseFloat(rawLength);
  const rw = parseFloat(rawWidth);

  if (!Number.isFinite(l) || !Number.isFinite(w) || !Number.isFinite(rl) || !Number.isFinite(rw) || l <= 0 || w <= 0 || rl <= 0 || rw <= 0) {
    return false;
  }

  const fitsNormal = l <= rl && w <= rw;
  const fitsRotated = l <= rw && w <= rl;
  return fitsNormal || fitsRotated;
}

async function imageUrlToDataUrl(url) {
  const response = await fetch(url);
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onloadend = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Failed to read image data.'));
    reader.readAsDataURL(blob);
  });
}

function downloadBlob(blob, fileName) {
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.URL.revokeObjectURL(url);
}

function sanitizeFileName(value, fallback = 'cut_optimiser_report') {
  return String(value || fallback)
    .trim()
    .replace(/[\\/:*?"<>|]+/g, '-')
    .replace(/\s+/g, '_')
    .replace(/_+/g, '_')
    .replace(/^_+|_+$/g, '') || fallback;
}

function buildCutReportRows(cutSizes, bins, rawW, rawH) {
  const byCut = new Map();

  (Array.isArray(bins) ? bins : []).forEach((bin, sheetIdx) => {
    const seenOnSheet = new Set();
    (Array.isArray(bin?.placements) ? bin.placements : []).forEach((p) => {
      const cutKey = String(p.id ?? p.cutKey ?? '');
      if (!cutKey) return;
      if (!byCut.has(cutKey)) {
        byCut.set(cutKey, { placed: 0, sheetSet: new Set(), rotated: 0, normal: 0 });
      }
      const stat = byCut.get(cutKey);
      stat.placed += 1;
      if (p.rotated) stat.rotated += 1;
      else stat.normal += 1;
      if (!seenOnSheet.has(cutKey)) {
        stat.sheetSet.add(sheetIdx);
        seenOnSheet.add(cutKey);
      }
    });
  });

  const rawArea = (parseFloat(rawW) || 0) * (parseFloat(rawH) || 0);

  return cutSizes.map((cs, idx) => {
    const qty = parseInt(cs.quantity, 10) || 1;
    const stat = byCut.get(String(cs.id)) || { placed: 0, sheetSet: new Set(), rotated: 0, normal: 0 };
    const sheetsUsed = Math.max(1, stat.sheetSet.size || 1);
    const perSheet = Math.max(1, Math.ceil((stat.placed || qty) / sheetsUsed));
    const cutArea = (parseFloat(cs.width) || 0) * (parseFloat(cs.length) || 0);
    const theoreticalPerSheet = rawArea > 0 && cutArea > 0 ? Math.max(1, Math.floor(rawArea / cutArea)) : perSheet;
    let bestFit = 'Normal';
    if (stat.rotated > 0 && stat.normal > 0) bestFit = 'Mixed';
    else if (stat.rotated > 0) bestFit = 'Rotated';

    return {
      no: idx + 1,
      name: cs.name || `Cut ${idx + 1}`,
      size: formatDimsLengthWidth(cs.length, cs.width),
      qty,
      perSheet,
      sheets: sheetsUsed,
      bestFit,
      theoreticalPerSheet,
    };
  });
}

const CutSheetOptimiser = () => {
  // Project fields
  const [projectId, setProjectId] = useState('');
  const [projectOptions, setProjectOptions] = useState([]);
  const [revision, setRevision] = useState('1');
  // Cut Optimiser ID: empty on add, filled on edit
  const [cutOptimiserId, setCutOptimiserId] = useState('');
  const [updatedBy, setUpdatedBy] = useState('');
  // Get current user from session
  const currentUser = getSessionUser();
  // Add a loading state for edit mode
  const [loadingRecord, setLoadingRecord] = useState(false);
  // Add a success message
  const [success, setSuccess] = useState('');

  // Sheet fields (support multiple sheets)
  const [sheets, setSheets] = useState([
    { raw_sheet_name: 'Sheet 1', raw_sheet_length: 0, raw_sheet_width: 0, raw_sheet_blade_thk: 0, dimension_unit: '' }
  ]);

  // Units fetched from backend (simulate foreign key table)
  const [unitOptions, setUnitOptions] = useState([]);
  const [loadingUnits, setLoadingUnits] = useState(true);
  const [loadingProjects, setLoadingProjects] = useState(true);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [hasUnsavedChanges, setHasUnsavedChanges] = useState(false);
  const [backConfirmOpen, setBackConfirmOpen] = useState(false);
  const navigate = useNavigate();
  const { recordId } = useParams(); // recordId param for edit mode
  const isEdit = Boolean(recordId);

  // CutSize management state
  const [cutSizes, setCutSizes] = useState([]);
  const [loadingCutSizes, setLoadingCutSizes] = useState(false);
  const [editingCutSizeId, setEditingCutSizeId] = useState(null);
  const [newCutSizeForm, setNewCutSizeForm] = useState({ name: '', width: '', length: '', quantity: '1' });
  const [editCutSizeForm, setEditCutSizeForm] = useState({ name: '', width: '', length: '', quantity: '1' });
  const [isAddingNew, setIsAddingNew] = useState(false);
  const [savingCutSizeId, setSavingCutSizeId] = useState(null);
  const [calcResults, setCalcResults] = useState(null); // { bins, colorMap }

  // CutList Optimizer options & interactive visual controls
  const [cutPriority, setCutPriority] = useState('optimal'); // 'optimal' | 'horizontal' | 'vertical'
  const [considerGrain, setConsiderGrain] = useState(false);
  const [edgeTrim, setEdgeTrim] = useState('0');
  const [activeSheetIndex, setActiveSheetIndex] = useState(0);
  const [viewAllSheets, setViewAllSheets] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [showDimensions, setShowDimensions] = useState(true);
  const [showWasteHatch, setShowWasteHatch] = useState(true);
  const [hoveredPlacement, setHoveredPlacement] = useState(null);
  const [highlightedCutKey, setHighlightedCutKey] = useState(null);
  const [cutRotationMap, setCutRotationMap] = useState({}); // { [cutId]: boolean }

  const getLatestRevisionForProject = async (projectId) => {
    try {
      const res = await fetch(`/api/cut-optimiser/?project=${encodeURIComponent(projectId)}&ordering=-id&limit=1`, {
        credentials: 'include'
      });
      const data = await res.json();
      if (data && data.results && data.results.length > 0) {
        return String(data.results[0].revision || '0');
      }
      return '0';
    } catch {
      return '0';
    }
  };

  useEffect(() => {
    // Fetch project options from backend
    setLoadingProjects(true);
    listProjects()
        .then(data => {
          setProjectOptions((data.projects || []).map(p => ({
            value: p.id, // Use Project PK
            label: `${p.project_id}${p.project_name ? '_' + p.project_name : ''}` // ProjectID_ProjectName
          })));
        })
        .catch(() => setProjectOptions([]))
        .finally(() => setLoadingProjects(false));
  }, []);

  useEffect(() => {
    setLoadingUnits(true);
    fetch('/api/uoms/')
        .then(res => res.json())
        .then(data => {
          const options = (data || []).map(u => ({
            value: u.id, // Use the UOM PK
            label: `${u.name} (${u.symbol})`,
            symbol: u.symbol
          }));
          setUnitOptions(options);
          // Set default unit to 'ft' if available and not in edit mode
          if (!isEdit && options.length > 0) {
            const ftOption = options.find(opt => opt.symbol && opt.symbol.toLowerCase() === 'ft');
            if (ftOption) {
              setSheets(prevSheets => {
                const safeSheets = Array.isArray(prevSheets) ? prevSheets : [{ raw_sheet_name: 'Sheet 1', raw_sheet_length: 0, raw_sheet_width: 0, raw_sheet_blade_thk: 0, dimension_unit: '' }];
                return safeSheets.map((s, i) => i === 0 ? { ...s, dimension_unit: ftOption.value } : s);
              });
            } else {
              setSheets(prevSheets => {
                const safeSheets = Array.isArray(prevSheets) ? prevSheets : [{ raw_sheet_name: 'Sheet 1', raw_sheet_length: 0, raw_sheet_width: 0, raw_sheet_blade_thk: 0, dimension_unit: '' }];
                return safeSheets.map((s, i) => i === 0 ? { ...s, dimension_unit: options[0].value } : s);
              });
            }
          }
        })
        .catch(() => setUnitOptions([]))
        .finally(() => setLoadingUnits(false));
  }, [isEdit]);

  // Fetch record for edit
  useEffect(() => {
    if (isEdit) {
      setLoadingRecord(true);
      getCutOptimiserRecordById(recordId)
          .then(data => {
            setProjectId(data.project);
            setRevision(data.revision || '1');
            setCutOptimiserId(data.cut_optimiser_id || '');
            setUpdatedBy(data.updated_by || '');
             setSheets([{
               raw_sheet_name: data.raw_sheet_name || 'Sheet 1',
               raw_sheet_length: data.raw_sheet_length || '',
               raw_sheet_width: data.raw_sheet_width || '',
               raw_sheet_blade_thk: data.raw_sheet_blade_thk || '',
               dimension_unit: data.dimension_unit || ''
             }]);
          })
          .catch(() => setError('Failed to load record'))
          .finally(() => setLoadingRecord(false));
    }
  }, [isEdit, recordId]);

  // Set updatedBy to current user on mount (add mode only)
  useEffect(() => {
    if (!recordId && currentUser && currentUser.id) {
      setUpdatedBy(currentUser.id);
    }
  }, [recordId, currentUser]);

  // Handle sheet field changes
  const handleSheetChange = (idx, field, value) => {
    const safeSheets = Array.isArray(sheets) ? sheets : [];
    const updated = safeSheets.map((sheet, i) =>
        i === idx ? { ...sheet, [field]: value } : sheet
    );
    setSheets(updated);
  };

  // Remove sheet row
  const removeSheet = (idx) => {
    const safeSheets = Array.isArray(sheets) ? sheets : [];
    setSheets(safeSheets.filter((_, i) => i !== idx));
  };

  const saveRecord = async (revisionToSave = revision, existingId = cutOptimiserId) => {
    let newId = existingId;

    if (!isEdit && !newId) {
      const latestId = await getLatestCutOptimiserId();
      let baseNum = 0;
      if (latestId) {
        const match = latestId.match(/\d+$/);
        if (match) {
          baseNum = parseInt(match[0], 10);
        }
      }
      newId = `CP${String(baseNum + 1).padStart(5, '0')}`;
      setCutOptimiserId(newId);
    }

     const payload = {
       project: projectId,
       revision: revisionToSave,
       cut_optimiser_id: isEdit ? cutOptimiserId : newId,
       updated_by: updatedBy,
       raw_sheet_name: sheets[0]?.raw_sheet_name || '',
       raw_sheet_length: sheets[0]?.raw_sheet_length ?? 0,
       raw_sheet_width: sheets[0]?.raw_sheet_width ?? 0,
       raw_sheet_blade_thk: sheets[0]?.raw_sheet_blade_thk ?? 0,
       dimension_unit: sheets[0]?.dimension_unit || ''
     };

    if (isEdit) {
      await updateCutOptimiserRecord(recordId, payload);
      return { revision: revisionToSave, cutOptimiserId: cutOptimiserId, dbId: recordId };
    }

    const created = await createCutOptimiserRecord(payload);
    return { revision: revisionToSave, cutOptimiserId: newId, dbId: created?.id };
  };

  const loadCutSizes = async (optimiserRecordId) => {
    if (!optimiserRecordId) {
      setCutSizes([]);
      return;
    }

    setLoadingCutSizes(true);
    try {
      const res = await fetch(`/api/cut-optimiser/${optimiserRecordId}/cut-sizes/`, {
        credentials: 'include'
      });
      const data = await res.json();
      setCutSizes(data.results || []);
      // Keep one inline input row ready so users can add the next cut size immediately.
      setIsAddingNew(true);
    } catch (err) {
      console.error('Failed to load cut sizes:', err);
      setCutSizes([]);
    } finally {
      setLoadingCutSizes(false);
    }
  };

  useEffect(() => {
    if (recordId) {
      loadCutSizes(recordId);
    }
  }, [recordId]);

  const handleAddNewRow = () => {
    setIsAddingNew(true);
    setNewCutSizeForm({ name: '', width: '', length: '', quantity: '1' });
  };

  const toggleCutRotation = (cutId) => {
    const key = String(cutId);
    setCutRotationMap((prev) => {
      const current = prev[key] !== undefined ? prev[key] : !considerGrain;
      return { ...prev, [key]: !current };
    });
  };

   const handleCalculate = () => {
     const rawW = parseFloat(sheets[0]?.raw_sheet_width);
     const rawH = parseFloat(sheets[0]?.raw_sheet_length);
     const kerfMm = parseFloat(sheets[0]?.raw_sheet_blade_thk) || 0;
     const unitObj = unitOptions.find(u => u.value === sheets[0]?.dimension_unit);
     const unitSymbol = unitObj?.symbol || '';
     const kerf = convertMmToUnit(kerfMm, unitSymbol);
     const trimVal = Math.max(0, parseFloat(edgeTrim) || 0);
     const trimMm = convertUnitToMm(trimVal, unitSymbol);
     const calculableCutSizes = cutSizes.filter(cs => parseFloat(cs.width) > 0 && parseFloat(cs.length) > 0);
     if (!rawW || !rawH) {
       alert('Please set valid raw sheet dimensions (Length and Width) first.');
       return;
     }
     if (trimVal * 2 >= rawW || trimVal * 2 >= rawH) {
       alert('Edge trim is too large for the selected stock sheet dimensions.');
       return;
     }
     if (calculableCutSizes.length === 0) {
       alert('Please add at least one cut size first.');
       return;
     }
     const oversizeCut = calculableCutSizes.find(cs => {
       const cutKey = String(cs.id ?? '');
       const allowRot = cutRotationMap[cutKey] !== undefined ? cutRotationMap[cutKey] : !considerGrain;
       const usableL = rawH - trimVal * 2;
       const usableW = rawW - trimVal * 2;
       const l = parseFloat(cs.length);
       const w = parseFloat(cs.width);
       const fitsNormal = l <= usableL && w <= usableW;
       const fitsRotated = allowRot && l <= usableW && w <= usableL;
       return !fitsNormal && !fitsRotated;
     });
     if (oversizeCut) {
       alert(`Cut size "${oversizeCut.name || 'unnamed'}" (${oversizeCut.length} x ${oversizeCut.width}) does not fit in usable sheet area${considerGrain ? ' (with grain locked)' : ''}.`);
       return;
     }

      const rawSheetLengthMm = convertUnitToMm(rawH, unitSymbol);
      const rawSheetWidthMm = convertUnitToMm(rawW, unitSymbol);
      const mmPerUnit = convertUnitToMm(1, unitSymbol) || 1;
      const perCut = calculableCutSizes.map((cs, index) => {
        const cutLengthMm = convertUnitToMm(cs.length, unitSymbol);
        const cutWidthMm = convertUnitToMm(cs.width, unitSymbol);
        const cutKey = String(cs.id ?? index + 1);
        const allowRotation = cutRotationMap[cutKey] !== undefined ? cutRotationMap[cutKey] : !considerGrain;
        return {
          cutKey,
          lineNo: index + 1,
          name: cs.name || `Cut ${index + 1}`,
          sizeLabel: `${cs.length} x ${cs.width} ${unitSymbol}`,
          quantity: parseInt(cs.quantity, 10) || 1,
          cutLengthMm,
          cutWidthMm,
          allowRotation,
          rotated: false,
        };
      });

      const packedScenario = {
        sheetLengthMm: rawSheetLengthMm,
        sheetWidthMm: rawSheetWidthMm,
        perCut,
      };

      const packed = buildPackedSheetsForScenario(packedScenario, kerfMm, {
        considerGrain,
        cutPriority,
        edgeTrimMm: trimMm,
      });
      const binsInDisplayUnit = (Array.isArray(packed?.sheets) ? packed.sheets : []).map((sheet) => ({
        ...sheet,
        placements: (Array.isArray(sheet?.items) ? sheet.items : []).map((item) => {
          const w = (item.w || 0) / mmPerUnit;
          const h = (item.h || 0) / mmPerUnit;
          return {
            ...item,
            id: item.cutKey,
            x: (item.x || 0) / mmPerUnit,
            y: (item.y || 0) / mmPerUnit,
            w,
            h,
            placedW: w,
            placedH: h,
            displayW: w,
            displayH: h,
          };
        })
      }));

      const totalSheets = binsInDisplayUnit.length;
      const totalPanelArea = calculableCutSizes.reduce(
        (sum, cs) => sum + (toNumber(cs.length) * toNumber(cs.width) * (parseInt(cs.quantity, 10) || 1)),
        0
      );
      const totalSheetArea = rawW * rawH * totalSheets;
      const result = {
        bins: binsInDisplayUnit,
        colorMap: Object.fromEntries(calculableCutSizes.map((cs, idx) => [cs.id, CUT_PALETTE[idx % CUT_PALETTE.length]])),
        totalSheets,
        totalPanelArea,
        totalSheetArea,
        totalWaste: 0,
        yieldPercent: 0,
        kerf: kerf,
        kerfMm,
        kerfInSheetUnit: kerf,
        edgeTrim: trimVal,
        unplacedCount: packed?.feasible ? 0 : 1,
      };

      result.totalWaste = Math.max(result.totalSheetArea - result.totalPanelArea, 0);
      result.yieldPercent = result.totalSheetArea > 0 ? ((result.totalPanelArea / result.totalSheetArea) * 100) : 0;

      setActiveSheetIndex(0);
      setHoveredPlacement(null);
      setHighlightedCutKey(null);
      setCalcResults(result);
      // Scroll to results
      setTimeout(() => {
        document.getElementById('cut-optimiser-results')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 80);
    };

    const generatePDFReport = async () => {
      if (!calcResults) {
        alert('Please run the calculation first.');
        return;
      }

      const doc = new jsPDF('l', 'mm', 'A4');
      const pageHeight = doc.internal.pageSize.getHeight();
      const pageWidth = doc.internal.pageSize.getWidth();
      const margin = 10;
      let currentY = 12;

      const unitObj = unitOptions.find(u => u.value === sheets[0]?.dimension_unit);
      const unitSymbol = unitObj?.symbol || '';
      const sheetName = sheets[0]?.raw_sheet_name || 'Sheet A';
      // Keep axes consistent with packed placements: x=sheet length, y=sheet width.
      const rawW = parseFloat(sheets[0]?.raw_sheet_length) || 0;
      const rawH = parseFloat(sheets[0]?.raw_sheet_width) || 0;
      const [panelAreaM2, panelAreaFt2] = convertAreaToStandard(calcResults.totalPanelArea, unitSymbol);
      const [sheetAreaM2, sheetAreaFt2] = convertAreaToStandard(calcResults.totalSheetArea, unitSymbol);
      const [wasteAreaM2, wasteAreaFt2] = convertAreaToStandard(calcResults.totalWaste, unitSymbol);
      const safeBins = Array.isArray(calcResults?.bins) ? calcResults.bins : [];
      const cutReportRows = buildCutReportRows(cutSizes, safeBins, rawW, rawH);
      const projectLabel = projectOptions.find(p => p.value === projectId)?.label || projectId;
      const rawSizeDisplay = `${formatDimsLongFirst(rawW, rawH)}${unitSymbol ? ` ${unitSymbol}` : ''}`;

      let logoDataUrl = null;
      try {
        logoDataUrl = await imageUrlToDataUrl(eliteLogo);
      } catch {
        logoDataUrl = null;
      }

      // Header
      if (logoDataUrl) {
        doc.addImage(logoDataUrl, 'PNG', margin, 8, 14, 14);
      }
      doc.setFontSize(15);
      doc.text('Elite ERP - Cut Optimiser Report', logoDataUrl ? 27 : margin, currentY);
      currentY += 6;
      doc.setFontSize(10);
      doc.text(`Project: ${projectLabel}`, logoDataUrl ? 27 : margin, currentY);
      currentY += 5;
      doc.text(`Generated: ${formatDateTimeDMY(new Date())}`, logoDataUrl ? 27 : margin, currentY);
      currentY += 8;

      // Results block
      doc.setFontSize(12);
      doc.text('Results', margin, currentY);
      currentY += 6;
      doc.setFontSize(9.5);
      doc.text(`Best Option: ${sheetName} (${rawSizeDisplay}) - ${calcResults.totalSheets} sheets`, margin, currentY);
      currentY += 5;
      doc.text(`Dimension Unit: ${unitSymbol} | Kerf: ${Number(calcResults.kerfMm || 0).toFixed(3)} mm (${Number(calcResults.kerfInSheetUnit || calcResults.kerf || 0).toFixed(4)} ${unitSymbol})`, margin, currentY);
      currentY += 5;
      doc.text(`Panel Area: ${panelAreaM2.toFixed(3)} m2 (${panelAreaFt2.toFixed(2)} ft2)`, margin, currentY);
      currentY += 5;
      doc.text(`Sheet Area: ${sheetAreaM2.toFixed(3)} m2 (${sheetAreaFt2.toFixed(2)} ft2)`, margin, currentY);
      currentY += 5;
      doc.text(`Waste: ${wasteAreaM2.toFixed(3)} m2 (${wasteAreaFt2.toFixed(2)} ft2) | Yield: ${calcResults.yieldPercent.toFixed(1)}%`, margin, currentY);
      currentY += 7;

      // Cut table similar to reference PDF
      doc.autoTable({
        head: [['Cut #', 'Cut Name', 'Size', 'Qty', 'Per Sheet', 'Sheets', 'Best Fit']],
        body: cutReportRows.map(row => [row.no, row.name, `${row.size} ${unitSymbol}`, row.qty, row.perSheet, row.sheets, row.bestFit]),
        startY: currentY,
        margin: { left: margin, right: margin },
        theme: 'grid',
        headStyles: { fillColor: [28, 207, 201], textColor: [20, 30, 30], fontSize: 8.5 },
        styles: { fontSize: 8.2, cellPadding: 1.7 }
      });
      currentY = doc.lastAutoTable.finalY + 7;

      // Visual section with drawn sheet layouts
      if (currentY > pageHeight - 40) {
        doc.addPage();
        currentY = 12;
      }
      doc.setFontSize(12);
      doc.text(`Visual View (${sheetName})`, margin, currentY);
      currentY += 6;

      safeBins.forEach((bin, idx) => {
        const maxLayoutW = pageWidth - (margin * 2);
        const maxLayoutH = 80;
        const visual = getVisualSheetTransform(rawW, rawH);
        const scale = Math.min(maxLayoutW / visual.width, maxLayoutH / visual.height);
        const layoutW = visual.width * scale;
        const layoutH = Math.max(24, visual.height * scale);

        if (currentY + layoutH + 18 > pageHeight - margin) {
          doc.addPage();
          currentY = 12;
        }

        doc.setFontSize(9);
        doc.setTextColor(15, 23, 42);
        doc.text(`Raw Sheet ${idx + 1} of ${calcResults.bins.length} (${rawSizeDisplay}) - ${bin.placements.length} pieces`, margin, currentY);
        currentY += 1.5;

        const sheetY = currentY + 2;
        // Clean light sheet background so kerf gaps between panels stay clearly visible
        doc.setFillColor(241, 245, 249);
        doc.setDrawColor(100, 116, 139);
        doc.setLineWidth(0.35);
        doc.rect(margin, sheetY, layoutW, layoutH, 'FD');

        (Array.isArray(bin?.placements) ? bin.placements : []).forEach((p) => {
          const mapped = mapPlacementForVisual(p, rawW, rawH, visual.rotate);
          const px = margin + (mapped.x * scale);
          const py = sheetY + (mapped.y * scale);
          const pw = Math.max(0.9, mapped.w * scale);
          const ph = Math.max(0.9, mapped.h * scale);

          const hex = (p.color || '#4e79a7').replace('#', '');
          const rgb = {
            r: parseInt(hex.substring(0, 2), 16) || 78,
            g: parseInt(hex.substring(2, 4), 16) || 121,
            b: parseInt(hex.substring(4, 6), 16) || 167,
          };
          doc.setFillColor(rgb.r, rgb.g, rgb.b);
          doc.setDrawColor(226, 232, 240);
          doc.setLineWidth(0.18);
          doc.rect(px, py, pw, ph, 'FD');

          const nameLabel = String(p.name || 'Cut');
          const dimLabel = `${Number((p.w || 0).toFixed(1))}x${Number((p.h || 0).toFixed(1))}`;
          const isTallStrip = ph > pw * 1.35 && pw < 18 && ph > 18;
          if (isTallStrip) {
            doc.setTextColor(255, 255, 255);
            doc.setFontSize(Math.max(4.8, Math.min(6.8, pw * 0.48)));
            doc.text(nameLabel, px + pw / 2 + 1, py + ph / 2, { align: 'center', angle: 90 });
          } else if (pw > 10 && ph > 6) {
            doc.setTextColor(255, 255, 255);
            const fs = Math.max(5, Math.min(7, pw / Math.max(4, nameLabel.length * 0.55)));
            doc.setFontSize(fs);
            if (pw > 16 && ph > 11) {
              doc.text(nameLabel, px + pw / 2, py + ph / 2 - 0.8, { align: 'center' });
              doc.setFontSize(Math.max(4.5, fs - 1.2));
              doc.text(dimLabel, px + pw / 2, py + ph / 2 + 2.2, { align: 'center' });
            } else {
              doc.text(nameLabel, px + pw / 2, py + ph / 2 + 1, { align: 'center' });
            }
          }
        });

        doc.setTextColor(0, 0, 0);
        currentY = sheetY + layoutH + 8;
      });

      const fileName = sanitizeFileName(`cut_optimiser_${cutOptimiserId}_${new Date().toISOString().split('T')[0]}`);
      doc.save(`${fileName}.pdf`);
    };

    const downloadExcelReport = async () => {
      if (!calcResults) {
        alert('Please run the calculation first.');
        return;
      }

      const { default: ExcelJS } = await import('exceljs');
      const workbook = new ExcelJS.Workbook();
      const sheet = workbook.addWorksheet('Cut Optimiser Table');

      const unitObj = unitOptions.find(u => u.value === sheets[0]?.dimension_unit);
      const unitSymbol = unitObj?.symbol || '';
      const projectLabel = projectOptions.find(p => p.value === projectId)?.label || projectId;
      const safeBins = Array.isArray(calcResults?.bins) ? calcResults.bins : [];
      const rawSheetText = `${sheets[0]?.raw_sheet_name || 'Sheet A'} (${formatDimsLongFirst(sheets[0]?.raw_sheet_width, sheets[0]?.raw_sheet_length)} ${unitSymbol})`;
      const cutReportRows = buildCutReportRows(
        cutSizes,
        safeBins,
        parseFloat(sheets[0]?.raw_sheet_width),
        parseFloat(sheets[0]?.raw_sheet_length),
      );

      sheet.columns = [
        { header: 'Project', key: 'project', width: 42 },
        { header: 'Raw Sheet', key: 'rawSheet', width: 28 },
        { header: 'Cut #', key: 'cutNo', width: 8 },
        { header: 'Cut Name', key: 'cutName', width: 16 },
        { header: 'Size', key: 'size', width: 18 },
        { header: 'Qty', key: 'qty', width: 8 },
        { header: 'Per Sheet', key: 'perSheet', width: 11 },
        { header: 'Sheets', key: 'sheets', width: 9 },
        { header: 'Best Fit', key: 'bestFit', width: 11 },
      ];

      cutReportRows.forEach((row) => {
        sheet.addRow({
          project: projectLabel,
          rawSheet: rawSheetText,
          cutNo: row.no,
          cutName: row.name,
          size: `${row.size} ${unitSymbol}`,
          qty: row.qty,
          perSheet: row.perSheet,
          sheets: row.sheets,
          bestFit: row.bestFit,
        });
      });

      sheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      sheet.getRow(1).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF0D4A51' },
      };

      const visualSheet = workbook.addWorksheet('Visual Summary');
      visualSheet.columns = [
        { header: 'Sheet #', key: 'sheetNo', width: 10 },
        { header: 'Pieces', key: 'pieces', width: 10 },
        { header: 'Raw Size', key: 'raw', width: 20 },
        { header: 'Cuts On Sheet', key: 'cuts', width: 80 },
      ];

      safeBins.forEach((bin, idx) => {
        const grouped = {};
        const safePlacements = Array.isArray(bin?.placements) ? bin.placements : [];
        safePlacements.forEach((p) => {
          const key = `${p.name} (${formatDimsLongFirst(p.placedW, p.placedH)}${unitSymbol ? ` ${unitSymbol}` : ''})`;
          grouped[key] = (grouped[key] || 0) + 1;
        });
        const cutsLine = Object.entries(grouped)
          .map(([label, count]) => `${label} x${count}`)
          .join(' | ');

        visualSheet.addRow({
          sheetNo: idx + 1,
          pieces: safePlacements.length,
          raw: `${formatDimsLongFirst(sheets[0]?.raw_sheet_width, sheets[0]?.raw_sheet_length)} ${unitSymbol}`,
          cuts: cutsLine,
        });
      });

      visualSheet.getRow(1).font = { bold: true, color: { argb: 'FFFFFFFF' } };
      visualSheet.getRow(1).fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF0D4A51' },
      };

      const buffer = await workbook.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      const fileName = sanitizeFileName(`cut_optimiser_table_${cutOptimiserId}_${new Date().toISOString().split('T')[0]}`);
      downloadBlob(blob, `${fileName}.xlsx`);
    };

    const handleSaveNewCutSize = async () => {
     if (!newCutSizeForm.width || !newCutSizeForm.length) {
       alert('Width and Length are required.');
       return;
     }

     // Validate cut size dimensions against raw sheet dimensions
     const rawW = parseFloat(sheets[0]?.raw_sheet_width || 0);
     const rawH = parseFloat(sheets[0]?.raw_sheet_length || 0);
     const cutLength = parseFloat(newCutSizeForm.length);
     const cutWidth = parseFloat(newCutSizeForm.width);

     if (rawW > 0 && rawH > 0 && !canFitInRawSheet(cutLength, cutWidth, rawH, rawW)) {
       alert(`Cut size dimensions (${cutWidth} x ${cutLength}) are bigger than raw sheet size (${rawW} x ${rawH}), even after rotation. Please adjust the cut size or raw sheet dimensions.`);
       return;
     }

     // Duplicate name check (case-insensitive) within this optimiser record
     const newName = (newCutSizeForm.name || '').trim().toLowerCase();
     const isDuplicate = cutSizes.some(cs => (cs.name || '').trim().toLowerCase() === newName);
     if (isDuplicate) {
       alert(`A cut size named "${newCutSizeForm.name.trim() || '(blank)'}" already exists in this record. Please use a unique name.`);
       return;
     }

     if (!recordId) {
       const localItem = {
         id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
         name: newCutSizeForm.name || `Panel ${cutSizes.length + 1}`,
         length: newCutSizeForm.length,
         width: newCutSizeForm.width,
         quantity: parseInt(newCutSizeForm.quantity, 10) || 1,
       };
       setCutSizes((prev) => [...prev, localItem]);
       setIsAddingNew(true);
       setNewCutSizeForm({ name: '', width: '', length: '', quantity: '1' });
       return;
     }

     setSavingCutSizeId('new');
     try {
       const res = await fetch(`/api/cut-optimiser/${recordId}/cut-sizes/`, {
         method: 'POST',
         credentials: 'include',
         headers: { 'Content-Type': 'application/json', 'X-CSRFToken': getCookie('csrftoken') },
         body: JSON.stringify(newCutSizeForm)
       });
       if (!res.ok) {
         alert('Failed to create cut size');
         return;
       }

       await loadCutSizes(recordId);
       // Keep one fresh row available so users can add multiple cuts continuously.
       setIsAddingNew(true);
       setNewCutSizeForm({ name: '', width: '', length: '', quantity: '1' });
     } catch (err) {
       alert('Error saving cut size: ' + err.message);
     } finally {
       setSavingCutSizeId(null);
     }
   };

  const handleEditCutSize = (cutSize) => {
    setEditingCutSizeId(cutSize.id);
    setEditCutSizeForm({
      name: cutSize.name || '',
      width: cutSize.width || '',
      length: cutSize.length || '',
      quantity: String(cutSize.quantity || '1')
    });
  };

  const handleSaveEditCutSize = async (cutSizeId) => {
    if (!editCutSizeForm.width || !editCutSizeForm.length) {
      alert('Width and Length are required.');
      return;
    }

    const rawW = parseFloat(sheets[0]?.raw_sheet_width || 0);
    const rawH = parseFloat(sheets[0]?.raw_sheet_length || 0);
    if (rawW > 0 && rawH > 0 && !canFitInRawSheet(editCutSizeForm.length, editCutSizeForm.width, rawH, rawW)) {
      alert(`Cut size dimensions (${editCutSizeForm.width} x ${editCutSizeForm.length}) are bigger than raw sheet size (${rawW} x ${rawH}), even after rotation. Please adjust the cut size or raw sheet dimensions.`);
      return;
    }

    // Duplicate name check (case-insensitive), excluding the row being edited
    const editName = (editCutSizeForm.name || '').trim().toLowerCase();
    const isDuplicate = cutSizes.some(cs => cs.id !== cutSizeId && (cs.name || '').trim().toLowerCase() === editName);
    if (isDuplicate) {
      alert(`A cut size named "${editCutSizeForm.name.trim() || '(blank)'}" already exists in this record. Please use a unique name.`);
      return;
    }

    if (!recordId || String(cutSizeId).startsWith('local-')) {
      setCutSizes((prev) =>
        prev.map((cs) =>
          cs.id === cutSizeId
            ? {
                ...cs,
                name: editCutSizeForm.name,
                length: editCutSizeForm.length,
                width: editCutSizeForm.width,
                quantity: parseInt(editCutSizeForm.quantity, 10) || 1,
              }
            : cs
        )
      );
      setEditingCutSizeId(null);
      setEditCutSizeForm({ name: '', width: '', length: '', quantity: '1' });
      return;
    }

    setSavingCutSizeId(cutSizeId);
    try {
      const res = await fetch(`/api/cut-optimiser/${recordId}/cut-sizes/${cutSizeId}/`, {
        method: 'PATCH',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json', 'X-CSRFToken': getCookie('csrftoken') },
        body: JSON.stringify(editCutSizeForm)
      });
      if (!res.ok) {
        alert('Failed to update cut size');
        return;
      }

      await loadCutSizes(recordId);
      setEditingCutSizeId(null);
      setEditCutSizeForm({ name: '', width: '', length: '', quantity: '1' });
    } catch (err) {
      alert('Error updating cut size: ' + err.message);
    } finally {
      setSavingCutSizeId(null);
    }
  };

  const handleCancelEdit = () => {
    setEditingCutSizeId(null);
    setEditCutSizeForm({ name: '', width: '', length: '', quantity: '1' });
  };

  const handleDeleteCutSize = async (cutSizeId) => {
    if (!window.confirm('Are you sure you want to delete this cut size?')) return;
    if (!recordId || String(cutSizeId).startsWith('local-')) {
      setCutSizes((prev) => prev.filter((cs) => cs.id !== cutSizeId));
      return;
    }

    try {
      const res = await fetch(`/api/cut-optimiser/${recordId}/cut-sizes/${cutSizeId}/`, {
        method: 'DELETE',
        credentials: 'include',
        headers: { 'X-CSRFToken': getCookie('csrftoken') }
      });
      if (!res.ok) {
        alert('Failed to delete cut size');
        return;
      }
      await loadCutSizes(recordId);
    } catch (err) {
      alert('Error deleting cut size: ' + err.message);
    }
  };

  function getCookie(name) {
    const cookieString = `; ${document.cookie}`;
    const parts = cookieString.split(`; ${name}=`);
    if (parts.length === 2) return parts.pop().split(';').shift();
    return '';
  }

  // Submit handler (save to backend)
  const saveCutSheetRecord = async ({ navigateOnCreate = true } = {}) => {
    setError('');
    setSuccess('');
    setSaving(true);

    let revisionToTry = revision;

    try {
      const saveWithRetry = async () => {
        while (true) {
          try {
            const saved = await saveRecord(revisionToTry, cutOptimiserId);
            setRevision(saved.revision);
            if (!isEdit && saved.cutOptimiserId) {
              setCutOptimiserId(saved.cutOptimiserId);
            }
            setHasUnsavedChanges(false);
            setSuccess(isEdit ? 'Record updated successfully!' : 'Record created successfully!');
            if (navigateOnCreate && !isEdit && saved.dbId) {
              setTimeout(() => {
                navigate(`/projects/cut-optimiser/record/${saved.dbId}`);
              }, 500);
            }
            return true;
          } catch (err) {
            if (isDuplicateRevisionError(err)) {
              const latestRev = await getLatestRevisionForProject(projectId);
              const nextRevision = incrementRevision(latestRev);
              const confirmed = window.confirm(
                  `A record already exists for this project.\n\nDo you want to create a new record with Revision ${nextRevision}?`
              );

              if (!confirmed) {
                return false;
              }

              revisionToTry = nextRevision;
              setRevision(nextRevision);
              continue;
            }

            let msg = 'Failed to save record';
            if (err && err.payload) {
              if (typeof err.payload === 'object') {
                msg += ': ' + JSON.stringify(err.payload);
              } else {
                msg += ': ' + String(err.payload);
              }
            } else if (err && err.message) {
              msg += ': ' + err.message;
            }
            setError(msg);
            // eslint-disable-next-line no-console
            console.error('Backend error:', err);
            return false;
          }
        }
      };

      return await saveWithRetry();
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    await saveCutSheetRecord({ navigateOnCreate: true });
  };

  const handleBackToList = () => {
    if (!hasUnsavedChanges) {
      navigate('/projects/cut-optimiser');
      return;
    }
    setBackConfirmOpen(true);
  };

  const renderResultsSection = () => {
    if (!calcResults) return null;

    const unitObj = unitOptions.find(u => u.value === sheets[0]?.dimension_unit);
    const unitSymbol = unitObj?.symbol || '';
    const [panelAreaM2, panelAreaFt2] = convertAreaToStandard(calcResults.totalPanelArea, unitSymbol);
    const [wasteAreaM2, wasteAreaFt2] = convertAreaToStandard(calcResults.totalWaste, unitSymbol);
    const totalPieces = cutSizes.reduce((s, cs) => s + (parseInt(cs.quantity, 10) || 1), 0);
    const yieldPct = Number(calcResults.yieldPercent || 0);
    const wastePct = Math.max(0, 100 - yieldPct);
    const yieldColor = yieldPct >= 75 ? '#16a34a' : yieldPct >= 50 ? '#d97706' : '#dc2626';
    const totalBins = calcResults.bins.length;
    const safeActiveIdx = Math.min(activeSheetIndex, Math.max(0, totalBins - 1));
    const visibleBins = viewAllSheets
      ? calcResults.bins.map((bin, idx) => ({ bin, idx }))
      : totalBins > 0
        ? [{ bin: calcResults.bins[safeActiveIdx], idx: safeActiveIdx }]
        : [];

    const rows = buildCutReportRows(
      cutSizes,
      calcResults.bins,
      parseFloat(sheets[0]?.raw_sheet_length),
      parseFloat(sheets[0]?.raw_sheet_width),
    );

    return (
      <div id="cut-optimiser-results" style={{ marginTop: 0 }}>
        {/* KPI Summary Strip */}
        <div className="cso-kpi-grid">
          <div className="cso-kpi">
            <div className="cso-kpi__label">Stock Sheets</div>
            <div className="cso-kpi__value">{calcResults.totalSheets}</div>
            <div className="cso-kpi__sub">
              {formatDimsLongFirst(sheets[0]?.raw_sheet_width, sheets[0]?.raw_sheet_length)} {unitSymbol}
            </div>
          </div>
          <div className="cso-kpi">
            <div className="cso-kpi__label">Material Yield</div>
            <div className="cso-kpi__value" style={{ color: yieldColor }}>{yieldPct.toFixed(1)}%</div>
            <div className="cso-progress">
              <div className="cso-progress__fill" style={{ width: `${Math.min(100, yieldPct)}%`, background: yieldColor }} />
            </div>
            <div className="cso-kpi__sub">{panelAreaM2.toFixed(2)} m² ({panelAreaFt2.toFixed(1)} ft²)</div>
          </div>
          <div className="cso-kpi">
            <div className="cso-kpi__label">Total Waste</div>
            <div className="cso-kpi__value">{wastePct.toFixed(1)}%</div>
            <div className="cso-kpi__sub">{wasteAreaM2.toFixed(2)} m² ({wasteAreaFt2.toFixed(1)} ft²)</div>
          </div>
          <div className="cso-kpi">
            <div className="cso-kpi__label">Panels & Kerf</div>
            <div className="cso-kpi__value">{totalPieces} pcs</div>
            <div className="cso-kpi__sub">
              {cutSizes.length} size{cutSizes.length !== 1 ? 's' : ''} • Kerf {Number(calcResults.kerfMm || 0).toFixed(1)} mm
            </div>
          </div>
        </div>

        {/* Visual Cutting Diagram Card */}
        <div className="cso-card">
          <div className="cso-card__header">
            <h3 className="cso-card__title">
              Visual Cutting Diagram
              <span className="cso-card__badge">{sheets[0]?.raw_sheet_name || 'Stock Sheet'}</span>
            </h3>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="cso-tool-btn"
                onClick={generatePDFReport}
                style={{ background: '#0f766e', borderColor: '#0f766e', color: '#fff' }}
              >
                PDF Report
              </button>
              <button
                type="button"
                className="cso-tool-btn"
                onClick={downloadExcelReport}
              >
                Excel
              </button>
              <button
                type="button"
                className="cso-tool-btn"
                onClick={() => setCalcResults(null)}
              >
                ✕ Clear
              </button>
            </div>
          </div>

          <div className="cso-card__body">
            {/* Toolbar: Pager + View Mode + Zoom + Toggles */}
            <div className="cso-viewer-toolbar">
              <div className="cso-pager">
                <button
                  type="button"
                  className="cso-tool-btn"
                  disabled={viewAllSheets || safeActiveIdx <= 0}
                  onClick={() => setActiveSheetIndex((i) => Math.max(0, i - 1))}
                  title="Previous Sheet"
                >
                  <BsChevronLeft />
                </button>
                <span style={{ fontSize: '0.82rem', fontWeight: 700, color: '#0f172a', padding: '0 4px' }}>
                  {viewAllSheets ? `All ${totalBins} Sheets` : `Sheet ${safeActiveIdx + 1} of ${totalBins}`}
                </span>
                <button
                  type="button"
                  className="cso-tool-btn"
                  disabled={viewAllSheets || safeActiveIdx >= totalBins - 1}
                  onClick={() => setActiveSheetIndex((i) => Math.min(totalBins - 1, i + 1))}
                  title="Next Sheet"
                >
                  <BsChevronRight />
                </button>
                {totalBins > 1 && (
                  <button
                    type="button"
                    className={`cso-tool-btn ${viewAllSheets ? 'is-active' : ''}`}
                    onClick={() => setViewAllSheets((v) => !v)}
                  >
                    {viewAllSheets ? 'Single Sheet' : 'Show All'}
                  </button>
                )}
              </div>

              <div className="cso-pager">
                <button
                  type="button"
                  className="cso-tool-btn"
                  onClick={() => setZoom((z) => Math.max(0.6, Number((z - 0.2).toFixed(2))))}
                  title="Zoom Out"
                >
                  <BsZoomOut />
                </button>
                <button
                  type="button"
                  className="cso-tool-btn"
                  onClick={() => setZoom(1)}
                  title="Reset Zoom"
                >
                  {Math.round(zoom * 100)}%
                </button>
                <button
                  type="button"
                  className="cso-tool-btn"
                  onClick={() => setZoom((z) => Math.min(2.2, Number((z + 0.2).toFixed(2))))}
                  title="Zoom In"
                >
                  <BsZoomIn />
                </button>
                <button
                  type="button"
                  className={`cso-tool-btn ${showDimensions ? 'is-active' : ''}`}
                  onClick={() => setShowDimensions((v) => !v)}
                >
                  Dims
                </button>
                <button
                  type="button"
                  className={`cso-tool-btn ${showWasteHatch ? 'is-active' : ''}`}
                  onClick={() => setShowWasteHatch((v) => !v)}
                >
                  Waste Hatch
                </button>
              </div>
            </div>

            {/* Live Panel Inspector Bar */}
            <div className="cso-inspector-bar">
              {hoveredPlacement ? (
                <>
                  <span>
                    <strong style={{ color: '#38bdf8' }}>{hoveredPlacement.name}</strong>
                    {' '}• Cut Size: <b>{Number((hoveredPlacement.w || 0).toFixed(2))} × {Number((hoveredPlacement.h || 0).toFixed(2))} {unitSymbol}</b>
                  </span>
                  <span>
                    Pos: ({Number((hoveredPlacement.x || 0).toFixed(1))}, {Number((hoveredPlacement.y || 0).toFixed(1))})
                    {' '}• {hoveredPlacement.rotated ? '↻ Rotated 90°' : 'Normal orientation'}
                  </span>
                </>
              ) : (
                <span style={{ color: '#cbd5e1' }}>
                  Hover any panel in the diagram or legend below to inspect dimensions, coordinates, and orientation.
                </span>
              )}
            </div>

            {/* SVG Canvas Area */}
            <div className="cso-sheet-canvas-wrap">
              {visibleBins.map(({ bin, idx }) => (
                <SheetSVG
                  key={idx}
                  sheetNum={idx + 1}
                  placements={bin.placements}
                  rawW={parseFloat(sheets[0]?.raw_sheet_length)}
                  rawH={parseFloat(sheets[0]?.raw_sheet_width)}
                  unitLabel={unitSymbol}
                  kerfThickness={calcResults.kerfInSheetUnit || calcResults.kerf || 0}
                  edgeTrim={calcResults.edgeTrim || 0}
                  zoom={zoom}
                  showDimensions={showDimensions}
                  showWasteHatch={showWasteHatch}
                  highlightedCutKey={highlightedCutKey}
                  onHoverPlacement={setHoveredPlacement}
                />
              ))}
            </div>

            {/* Interactive Color Legend */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0.45rem 1rem' }}>
              {cutSizes.map((cs, idx) => {
                const swatchColor = calcResults.colorMap[cs.id] || CUT_PALETTE[idx % CUT_PALETTE.length];
                const isActive = highlightedCutKey && String(highlightedCutKey) === String(cs.id);
                return (
                  <div
                    key={cs.id}
                    onMouseEnter={() => setHighlightedCutKey(String(cs.id))}
                    onMouseLeave={() => setHighlightedCutKey(null)}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      gap: 6,
                      padding: '3px 8px',
                      borderRadius: 6,
                      cursor: 'pointer',
                      background: isActive ? '#e0f2fe' : '#f8fafc',
                      border: isActive ? '1px solid #0284c7' : '1px solid #e2e8f0',
                    }}
                  >
                    <span className="cso-color-dot" style={{ background: swatchColor }} />
                    <span style={{ fontSize: '0.82rem' }}>
                      <b>{cs.name || '—'}</b> ({formatDimsLongFirst(cs.width, cs.length)}) × {cs.quantity || 1}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Cut Breakdown Table */}
        <div className="cso-card">
          <div className="cso-card__header">
            <h3 className="cso-card__title">Cut Breakdown</h3>
            <span className="cso-card__badge">{rows.length} panel type{rows.length !== 1 ? 's' : ''}</span>
          </div>
          <div className="cso-card__body" style={{ padding: 0 }}>
            <div className="users-table-wrap" style={{ boxShadow: 'none', border: 'none', borderRadius: 0 }}>
              <table className="users-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Panel Name</th>
                    <th>Size</th>
                    <th>Qty</th>
                    <th>Per Sheet</th>
                    <th>Sheets</th>
                    <th>Orientation</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row, idx) => {
                    const cs = cutSizes[idx];
                    const swatchColor = cs ? (calcResults.colorMap[cs.id] || CUT_PALETTE[idx % CUT_PALETTE.length]) : CUT_PALETTE[idx % CUT_PALETTE.length];
                    return (
                      <tr
                        key={`report-row-${row.no}-${row.name}`}
                        onMouseEnter={() => cs && setHighlightedCutKey(String(cs.id))}
                        onMouseLeave={() => setHighlightedCutKey(null)}
                        style={{ cursor: 'pointer' }}
                      >
                        <td>{row.no}</td>
                        <td>
                          <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <span className="cso-color-dot" style={{ background: swatchColor }} />
                            <span>{row.name}</span>
                          </span>
                        </td>
                        <td>{row.size} {unitSymbol}</td>
                        <td>{row.qty}</td>
                        <td>{row.perSheet}</td>
                        <td>{row.sheets}</td>
                        <td>{row.bestFit}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>
    );
  };

  return (
      <section className="module-page cut-sheet-optimiser-page" onChangeCapture={() => setHasUnsavedChanges(true)}>
        <div className="crud-page__header" style={{ marginBottom: '0.8rem', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <h1 className="module-page__title module-page__title--cutting" style={{ margin: 0 }}>CutSheet Optimiser</h1>
          <button
              type="button"
              className="crud-add-btn"
              style={{ minWidth: 0, padding: '0.5rem 1.5rem', fontSize: '1rem', fontWeight: 500, background: '#1ccfc9', color: '#fff', border: 'none', borderRadius: '8px', display: 'flex', alignItems: 'center', gap: '0.5rem', boxShadow: 'none', cursor: 'pointer' }}
              onClick={handleBackToList}
              disabled={saving}
          >
            Back to List
          </button>
        </div>
        <p className="module-page__description" style={{ marginBottom: '0.9rem' }}>
        </p>
        {loadingRecord ? (
            <div style={{ textAlign: 'center', padding: '2rem' }}>Loading...</div>
        ) : (
            <form onSubmit={handleSubmit}>
              {/* Project Details Card */}
              <div className="cso-card">
                <div className="cso-card__header">
                  <h2 className="cso-card__title">Project Details</h2>
                  <span className="cso-card__badge">
                    {cutOptimiserId ? cutOptimiserId : 'Unsaved Draft (Quick Calculate Ready)'}
                  </span>
                </div>
                <div className="cso-card__body">
                  <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap' }}>
                    <div style={{ flex: 1.5, minWidth: 220 }}>
                      <label className="cso-option-label">Project Name</label>
                      <select className="auth-input" value={projectId} onChange={e => setProjectId(e.target.value)} required disabled={loadingProjects}>
                        <option value="" disabled>Select Project</option>
                        {projectOptions.map(opt => (
                          <option key={opt.value} value={opt.value}>{opt.label}</option>
                        ))}
                      </select>
                    </div>
                    <div style={{ flex: 0.6, minWidth: 100 }}>
                      <label className="cso-option-label">Revision</label>
                      <input className="auth-input" type="text" value={revision} disabled />
                    </div>
                    <div style={{ flex: 1, minWidth: 160 }}>
                      <label className="cso-option-label">Cut Optimiser ID</label>
                      <input className="auth-input" type="text" value={cutOptimiserId} disabled placeholder="(auto on save)" />
                    </div>
                    <div style={{ flex: 1, minWidth: 150 }}>
                      <label className="cso-option-label">Updated By</label>
                      <input className="auth-input" type="text" value={currentUser?.username || ''} disabled />
                    </div>
                  </div>
                </div>
              </div>

              <div className="cso-workspace">
                {/* LEFT COLUMN: Stock Sheet + Cutting Options + Required Panels */}
                <div>
                  {/* Stock Sheet Card */}
                  <div className="cso-card">
                    <div className="cso-card__header">
                      <h2 className="cso-card__title">Stock Sheet</h2>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.6rem', flexWrap: 'wrap' }}>
                        {success && <span className="users-status users-status--success" style={{ margin: 0, padding: '0.2rem 0.6rem', fontSize: '0.8rem' }}>{success}</span>}
                        {error && <span className="users-status users-status--error" style={{ margin: 0, padding: '0.2rem 0.6rem', fontSize: '0.8rem' }}>{error}</span>}
                        <button type="submit" className="cso-tool-btn" style={{ background: '#0f766e', borderColor: '#0f766e', color: '#fff' }} disabled={saving || loadingUnits}>
                          {saving ? 'Saving...' : (isEdit ? 'Update Record' : 'Save Record')}
                        </button>
                      </div>
                    </div>
                    <div className="cso-card__body" style={{ padding: 0 }}>
                      {loadingUnits ? <p className="users-status" style={{ padding: '0.75rem' }}>Loading units...</p> : null}
                      <div className="users-table-wrap" style={{ boxShadow: 'none', border: 'none', borderRadius: 0 }}>
                        <table className="users-table">
                          <thead>
                            <tr>
                              <th>Name</th>
                              <th>Length</th>
                              <th>Width</th>
                              <th>Unit</th>
                              <th>Kerf (mm)</th>
                              <th></th>
                            </tr>
                          </thead>
                          <tbody>
                            {sheets.map((sheet, idx) => (
                              <tr key={idx}>
                                <td>
                                  <input className="auth-input" type="text" value={sheet.raw_sheet_name} onChange={e => handleSheetChange(idx, 'raw_sheet_name', e.target.value)} required />
                                </td>
                                <td>
                                  <input className="auth-input" type="number" value={sheet.raw_sheet_length} onChange={e => handleSheetChange(idx, 'raw_sheet_length', e.target.value)} required min={0} step="0.01" />
                                </td>
                                <td>
                                  <input className="auth-input" type="number" value={sheet.raw_sheet_width} onChange={e => handleSheetChange(idx, 'raw_sheet_width', e.target.value)} required min={0} step="0.01" />
                                </td>
                                <td>
                                  <select className="auth-input" value={sheet.dimension_unit} onChange={e => handleSheetChange(idx, 'dimension_unit', e.target.value)} required>
                                    <option value="" disabled>Select</option>
                                    {unitOptions.map(opt => (
                                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                                    ))}
                                  </select>
                                </td>
                                <td>
                                  <input className="auth-input" type="number" value={sheet.raw_sheet_blade_thk} onChange={e => handleSheetChange(idx, 'raw_sheet_blade_thk', e.target.value)} min={0} step="0.01" />
                                </td>
                                <td>
                                  {sheets.length > 1 && (
                                    <button type="button" className="users-action users-action--delete" aria-label="Remove Sheet" title="Remove Sheet" onClick={() => removeSheet(idx)}>Remove</button>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </div>

                  {/* Cutting Options Card */}
                  <div className="cso-card">
                    <div className="cso-card__header">
                      <h2 className="cso-card__title">Cutting Options</h2>
                    </div>
                    <div className="cso-card__body">
                      <div className="cso-options-grid">
                        <div>
                          <span className="cso-option-label">Optimization Priority</span>
                          <div className="cso-segmented">
                            <button
                              type="button"
                              className={`cso-segmented__btn ${cutPriority === 'optimal' ? 'is-active' : ''}`}
                              onClick={() => setCutPriority('optimal')}
                            >
                              Least Waste
                            </button>
                            <button
                              type="button"
                              className={`cso-segmented__btn ${cutPriority === 'horizontal' ? 'is-active' : ''}`}
                              onClick={() => setCutPriority('horizontal')}
                            >
                              Lengthwise
                            </button>
                            <button
                              type="button"
                              className={`cso-segmented__btn ${cutPriority === 'vertical' ? 'is-active' : ''}`}
                              onClick={() => setCutPriority('vertical')}
                            >
                              Widthwise
                            </button>
                          </div>
                        </div>

                        <div>
                          <span className="cso-option-label">Grain Direction</span>
                          <label className={`cso-toggle-pill ${considerGrain ? 'is-on' : ''}`}>
                            <span>{considerGrain ? 'Grain Locked (No Rotate)' : 'Allow 90° Rotation'}</span>
                            <input
                              type="checkbox"
                              checked={considerGrain}
                              onChange={(e) => setConsiderGrain(e.target.checked)}
                            />
                          </label>
                        </div>

                        <div>
                          <span className="cso-option-label">Edge Trim ({unitOptions.find(u => u.value === sheets[0]?.dimension_unit)?.symbol || 'unit'})</span>
                          <input
                            className="auth-input"
                            type="number"
                            min={0}
                            step="0.01"
                            value={edgeTrim}
                            onChange={(e) => setEdgeTrim(e.target.value)}
                            placeholder="0"
                          />
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Required Panels / Cut Sizes Card */}
                  <div className="cso-card">
                    <div className="cso-card__header">
                      <h2 className="cso-card__title">
                        Required Panels (Cut List)
                        <span className="cso-card__badge">{cutSizes.length} item{cutSizes.length !== 1 ? 's' : ''}</span>
                      </h2>
                      <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'wrap' }}>
                        <button
                          type="button"
                          className="cso-tool-btn"
                          onClick={handleAddNewRow}
                          disabled={loadingCutSizes || isAddingNew}
                        >
                          <BsPlusLg /> Add Panel
                        </button>
                        <button
                          type="button"
                          className="cso-tool-btn"
                          style={{ background: '#0f766e', borderColor: '#0f766e', color: '#fff' }}
                          onClick={handleCalculate}
                          disabled={loadingCutSizes || cutSizes.length === 0}
                        >
                          Calculate Layout
                        </button>
                      </div>
                    </div>

                    <div className="cso-card__body" style={{ padding: 0 }}>
                      {loadingCutSizes && <p className="users-status" style={{ padding: '0.75rem' }}>Loading cut sizes...</p>}

                      {(cutSizes.length > 0 || isAddingNew) ? (
                        <div className="users-table-wrap" style={{ boxShadow: 'none', border: 'none', borderRadius: 0 }}>
                          <table className="users-table">
                            <thead>
                              <tr>
                                <th>Panel Name</th>
                                <th>Length</th>
                                <th>Width</th>
                                <th>Qty</th>
                                <th>Grain</th>
                                <th>Actions</th>
                              </tr>
                            </thead>
                            <tbody>
                              {isAddingNew && (
                                <tr style={{ backgroundColor: '#f0fdf4' }}>
                                  <td>
                                    <input
                                      className="auth-input"
                                      type="text"
                                      value={newCutSizeForm.name}
                                      onChange={(e) => setNewCutSizeForm({ ...newCutSizeForm, name: e.target.value })}
                                      placeholder="Panel name"
                                    />
                                  </td>
                                  <td>
                                    <input
                                      className="auth-input"
                                      type="number"
                                      value={newCutSizeForm.length}
                                      onChange={(e) => setNewCutSizeForm({ ...newCutSizeForm, length: e.target.value })}
                                      placeholder="0"
                                      min={0}
                                      step="0.01"
                                    />
                                  </td>
                                  <td>
                                    <input
                                      className="auth-input"
                                      type="number"
                                      value={newCutSizeForm.width}
                                      onChange={(e) => setNewCutSizeForm({ ...newCutSizeForm, width: e.target.value })}
                                      placeholder="0"
                                      min={0}
                                      step="0.01"
                                    />
                                  </td>
                                  <td>
                                    <input
                                      className="auth-input"
                                      type="number"
                                      value={newCutSizeForm.quantity}
                                      onChange={(e) => setNewCutSizeForm({ ...newCutSizeForm, quantity: e.target.value })}
                                      placeholder="1"
                                      min={1}
                                      step="1"
                                    />
                                  </td>
                                  <td style={{ color: '#64748b', fontSize: '0.75rem' }}>
                                    {considerGrain ? 'Locked' : 'Auto'}
                                  </td>
                                  <td style={{ whiteSpace: 'nowrap' }}>
                                    <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'nowrap' }}>
                                      <button
                                        type="button"
                                        className="users-action users-action--edit"
                                        onClick={handleSaveNewCutSize}
                                        disabled={savingCutSizeId === 'new'}
                                        title="Save"
                                        aria-label="Save"
                                      >
                                        {savingCutSizeId === 'new' ? 'Saving...' : <BsCheckLg aria-hidden="true" />}
                                      </button>
                                      <button
                                        type="button"
                                        className="users-action users-action--delete"
                                        onClick={() => setIsAddingNew(false)}
                                        disabled={savingCutSizeId === 'new'}
                                        title="Cancel"
                                        aria-label="Cancel"
                                      >
                                        <BsX aria-hidden="true" />
                                      </button>
                                    </div>
                                  </td>
                                </tr>
                              )}

                              {cutSizes.map((cutSize, idx) => {
                                const swatchColor = calcResults?.colorMap?.[cutSize.id] || CUT_PALETTE[idx % CUT_PALETTE.length];
                                const cutKey = String(cutSize.id);
                                const allowRot = cutRotationMap[cutKey] !== undefined ? cutRotationMap[cutKey] : !considerGrain;
                                return (
                                  <tr
                                    key={cutSize.id}
                                    style={editingCutSizeId === cutSize.id ? { backgroundColor: '#f0f0f0' } : {}}
                                    onMouseEnter={() => calcResults && setHighlightedCutKey(cutKey)}
                                    onMouseLeave={() => calcResults && setHighlightedCutKey(null)}
                                  >
                                    <td>
                                      {editingCutSizeId === cutSize.id ? (
                                        <input
                                          className="auth-input"
                                          type="text"
                                          value={editCutSizeForm.name}
                                          onChange={(e) => setEditCutSizeForm({ ...editCutSizeForm, name: e.target.value })}
                                        />
                                      ) : (
                                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                                          <span className="cso-color-dot" style={{ background: swatchColor }} />
                                          <span style={{ fontWeight: 600 }}>{cutSize.name}</span>
                                        </span>
                                      )}
                                    </td>
                                    <td>
                                      {editingCutSizeId === cutSize.id ? (
                                        <input
                                          className="auth-input"
                                          type="number"
                                          value={editCutSizeForm.length}
                                          onChange={(e) => setEditCutSizeForm({ ...editCutSizeForm, length: e.target.value })}
                                          min={0}
                                          step="0.01"
                                        />
                                      ) : (
                                        cutSize.length
                                      )}
                                    </td>
                                    <td>
                                      {editingCutSizeId === cutSize.id ? (
                                        <input
                                          className="auth-input"
                                          type="number"
                                          value={editCutSizeForm.width}
                                          onChange={(e) => setEditCutSizeForm({ ...editCutSizeForm, width: e.target.value })}
                                          min={0}
                                          step="0.01"
                                        />
                                      ) : (
                                        cutSize.width
                                      )}
                                    </td>
                                    <td>
                                      {editingCutSizeId === cutSize.id ? (
                                        <input
                                          className="auth-input"
                                          type="number"
                                          value={editCutSizeForm.quantity}
                                          onChange={(e) => setEditCutSizeForm({ ...editCutSizeForm, quantity: e.target.value })}
                                          min={1}
                                          step="1"
                                        />
                                      ) : (
                                        cutSize.quantity
                                      )}
                                    </td>
                                    <td>
                                      <button
                                        type="button"
                                        className={`cso-grain-btn ${!allowRot ? 'is-locked' : ''}`}
                                        onClick={() => toggleCutRotation(cutSize.id)}
                                        title={allowRot ? '90° rotation allowed (click to lock grain)' : 'Grain locked (click to allow rotation)'}
                                      >
                                        {allowRot ? <><BsArrowRepeat /> Auto</> : <><BsLockFill /> Fixed</>}
                                      </button>
                                    </td>
                                    <td style={{ whiteSpace: 'nowrap' }}>
                                      {editingCutSizeId === cutSize.id ? (
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'nowrap' }}>
                                          <button
                                            type="button"
                                            className="modal-btn modal-btn--save"
                                            onClick={() => handleSaveEditCutSize(cutSize.id)}
                                            disabled={savingCutSizeId === cutSize.id}
                                          >
                                            {savingCutSizeId === cutSize.id ? 'Saving...' : <BsCheckLg aria-hidden="true" />}
                                          </button>
                                          <button
                                            type="button"
                                            className="modal-btn modal-btn--cancel"
                                            onClick={handleCancelEdit}
                                            disabled={savingCutSizeId === cutSize.id}
                                          >
                                            <BsX aria-hidden="true" />
                                          </button>
                                        </div>
                                      ) : (
                                        <div style={{ display: 'flex', alignItems: 'center', gap: '0.45rem', flexWrap: 'nowrap' }}>
                                          <button
                                            type="button"
                                            className="users-action users-action--edit"
                                            title="Edit"
                                            aria-label="Edit"
                                            onClick={() => handleEditCutSize(cutSize)}
                                          >
                                            <BsPencilSquare aria-hidden="true" />
                                          </button>
                                          <button
                                            type="button"
                                            className="users-action users-action--delete"
                                            title="Delete"
                                            aria-label="Delete"
                                            onClick={() => handleDeleteCutSize(cutSize.id)}
                                          >
                                            <BsTrashFill aria-hidden="true" />
                                          </button>
                                        </div>
                                      )}
                                    </td>
                                  </tr>
                                );
                              })}
                            </tbody>
                          </table>
                        </div>
                      ) : (
                        !loadingCutSizes && (
                          <div style={{ padding: '1.25rem', textAlign: 'center', color: '#64748b' }}>
                            No panels added yet. Click <b>+ Add Panel</b> above to add required cut sizes.
                          </div>
                        )
                      )}
                    </div>
                  </div>
                </div>

                {/* RIGHT COLUMN: Visual Results & Analytics */}
                <div>
                  {calcResults ? (
                    renderResultsSection()
                  ) : (
                    <div className="cso-empty-visual">
                      <h3 style={{ margin: '0 0 0.4rem', color: '#0f172a' }}>Visual Cutting Layout</h3>
                      <p style={{ margin: '0 0 0.75rem', fontSize: '0.9rem' }}>
                        Set your <b>Stock Sheet</b> dimensions, add <b>Required Panels</b> on the left, and click <b>Calculate Layout</b> to view optimized cutting sheets, material yield, and interactive diagrams.
                      </p>
                      <div style={{ display: 'inline-flex', gap: '0.6rem', flexWrap: 'wrap', justifyContent: 'center', fontSize: '0.8rem', color: '#475569' }}>
                        <span>• Sheet-by-sheet diagram</span>
                        <span>• Grain / rotation lock</span>
                        <span>• Kerf & edge trim</span>
                        <span>• Yield & waste breakdown</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              {success && <p className="users-status users-status--success">{success}</p>}
              {error && <p className="users-status users-status--error">{error}</p>}
            </form>
          )}
        <ConfirmPopupModal
          open={backConfirmOpen}
          title="Unsaved Changes"
          type="warning"
          message="You have unsaved changes. Do you want to save this CutSheet Optimiser record before going back to the list?"
          confirmLabel={saving ? 'Saving...' : 'Yes'}
          cancelLabel="No"
          confirmDisabled={saving}
          cancelDisabled={saving}
          onConfirm={async () => {
            const ok = await saveCutSheetRecord({ navigateOnCreate: false });
            setBackConfirmOpen(false);
            if (ok) {
              navigate('/projects/cut-optimiser');
            }
          }}
          onCancel={() => {
            setBackConfirmOpen(false);
            navigate('/projects/cut-optimiser');
          }}
        />
      </section>
  );
};

export default CutSheetOptimiser;

import { Check, SlidersHorizontal, X } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { MarketCandle } from '../services/derivMarketFeed';

export type RsiColorPresetId = 'sky' | 'violet' | 'amber' | 'emerald' | 'crimson' | 'slate';

export interface RsiColorPreset {
  id: RsiColorPresetId;
  label: string;
  stroke: string;
}

export const RSI_COLOR_PRESETS: RsiColorPreset[] = [
  { id: 'sky', label: 'Sky Blue', stroke: '#38BDF8' },
  { id: 'violet', label: 'Violet', stroke: '#A855F7' },
  { id: 'amber', label: 'Amber', stroke: '#F59E0B' },
  { id: 'emerald', label: 'Emerald', stroke: '#10B981' },
  { id: 'crimson', label: 'Crimson', stroke: '#EF4444' },
  { id: 'slate', label: 'Slate', stroke: '#94A3B8' },
];

export interface RsiConfig {
  enabled: boolean;
  period: number;
  overbought: number;
  oversold: number;
  lineColor: RsiColorPresetId;
  overboughtColor: RsiColorPresetId;
  oversoldColor: RsiColorPresetId;
}

export const DEFAULT_RSI_CONFIG: RsiConfig = {
  enabled: true,
  period: 14,
  overbought: 70,
  oversold: 30,
  lineColor: 'sky',
  overboughtColor: 'crimson',
  oversoldColor: 'emerald',
};

const RSI_STORAGE_KEY = 'fieldline_rsi_config_v1';

const VALID_PRESET_IDS = new Set<RsiColorPresetId>(RSI_COLOR_PRESETS.map((p) => p.id));

function sanitizeColorPreset(
  val: unknown,
  fallback: RsiColorPresetId
): RsiColorPresetId {
  return typeof val === 'string' && VALID_PRESET_IDS.has(val as RsiColorPresetId)
    ? (val as RsiColorPresetId)
    : fallback;
}

export function sanitizeRsiConfig(raw: Partial<RsiConfig> | null | undefined): RsiConfig {
  if (!raw || typeof raw !== 'object') return DEFAULT_RSI_CONFIG;

  const periodRaw = Number(raw.period);
  const period =
    Number.isFinite(periodRaw) && periodRaw >= 2 && periodRaw <= 50
      ? Math.round(periodRaw)
      : DEFAULT_RSI_CONFIG.period;

  const obRaw = Number(raw.overbought);
  const overbought =
    Number.isFinite(obRaw) && obRaw >= 55 && obRaw <= 95
      ? Math.round(obRaw)
      : DEFAULT_RSI_CONFIG.overbought;

  const osRaw = Number(raw.oversold);
  let oversold =
    Number.isFinite(osRaw) && osRaw >= 5 && osRaw <= 45
      ? Math.round(osRaw)
      : DEFAULT_RSI_CONFIG.oversold;

  if (oversold > overbought - 5) {
    oversold = Math.max(5, overbought - 5);
  }

  return {
    enabled: typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_RSI_CONFIG.enabled,
    period,
    overbought,
    oversold,
    lineColor: sanitizeColorPreset(raw.lineColor, DEFAULT_RSI_CONFIG.lineColor),
    overboughtColor: sanitizeColorPreset(
      raw.overboughtColor,
      DEFAULT_RSI_CONFIG.overboughtColor
    ),
    oversoldColor: sanitizeColorPreset(raw.oversoldColor, DEFAULT_RSI_CONFIG.oversoldColor),
  };
}

export function loadRsiConfig(): RsiConfig {
  if (typeof window === 'undefined') return DEFAULT_RSI_CONFIG;
  try {
    const raw = localStorage.getItem(RSI_STORAGE_KEY);
    if (!raw) return DEFAULT_RSI_CONFIG;
    return sanitizeRsiConfig(JSON.parse(raw) as Partial<RsiConfig>);
  } catch {
    return DEFAULT_RSI_CONFIG;
  }
}

export function saveRsiConfig(config: RsiConfig): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(RSI_STORAGE_KEY, JSON.stringify(sanitizeRsiConfig(config)));
  } catch {
    // ignore storage quota errors
  }
}

export function getRsiColorHex(id: RsiColorPresetId): string {
  return RSI_COLOR_PRESETS.find((p) => p.id === id)?.stroke ?? '#38BDF8';
}

/**
 * Computes Wilder's smoothed Relative Strength Index aligned to each candle index.
 * Indices prior to the warm-up window (`< period`) are returned as `null`.
 */
export function computeWilderRsi(
  candles: MarketCandle[],
  period: number
): Array<number | null> {
  const safePeriod = Math.max(2, Math.min(50, Math.round(period)));
  const result: Array<number | null> = new Array(candles.length).fill(null);

  if (candles.length <= safePeriod) {
    return result;
  }

  let gainSum = 0;
  let lossSum = 0;

  for (let i = 1; i <= safePeriod; i++) {
    const delta = candles[i].close - candles[i - 1].close;
    if (delta >= 0) gainSum += delta;
    else lossSum += Math.abs(delta);
  }

  let avgGain = gainSum / safePeriod;
  let avgLoss = lossSum / safePeriod;

  const calcRsi = (g: number, l: number): number => {
    if (l === 0 && g === 0) return 50;
    if (l === 0) return 100;
    const rs = g / l;
    return Number((100 - 100 / (1 + rs)).toFixed(2));
  };

  result[safePeriod] = calcRsi(avgGain, avgLoss);

  for (let i = safePeriod + 1; i < candles.length; i++) {
    const delta = candles[i].close - candles[i - 1].close;
    const gain = delta > 0 ? delta : 0;
    const loss = delta < 0 ? Math.abs(delta) : 0;

    avgGain = (avgGain * (safePeriod - 1) + gain) / safePeriod;
    avgLoss = (avgLoss * (safePeriod - 1) + loss) / safePeriod;
    result[i] = calcRsi(avgGain, avgLoss);
  }

  return result;
}

interface RsiIndicatorWidgetProps {
  candles: MarketCandle[];
  config: RsiConfig;
  hoverIndex: number | null;
  onHoverIndexChange: (index: number | null) => void;
  onOpenConfig: () => void;
  onToggleEnabled: () => void;
  symbolName: string;
}

export const RsiIndicatorWidget: React.FC<RsiIndicatorWidgetProps> = ({
  candles,
  config,
  hoverIndex,
  onHoverIndexChange,
  onOpenConfig,
  onToggleEnabled,
  symbolName,
}) => {
  const rsiSeries = useMemo(
    () => computeWilderRsi(candles, config.period),
    [candles, config.period]
  );

  const latestValue = useMemo(() => {
    for (let i = rsiSeries.length - 1; i >= 0; i--) {
      if (rsiSeries[i] !== null) return rsiSeries[i];
    }
    return null;
  }, [rsiSeries]);

  const activeIndex =
    hoverIndex !== null && hoverIndex >= 0 && hoverIndex < rsiSeries.length
      ? hoverIndex
      : rsiSeries.length - 1;
  const activeValue = rsiSeries[activeIndex] ?? latestValue;

  const lineHex = getRsiColorHex(config.lineColor);
  const obHex = getRsiColorHex(config.overboughtColor);
  const osHex = getRsiColorHex(config.oversoldColor);

  const regimeState = useMemo(() => {
    if (activeValue === null) return { label: 'Warming up', toneClass: 'text-slate-400' };
    if (activeValue >= config.overbought) {
      return { label: 'Overbought', toneClass: 'text-red-500' };
    }
    if (activeValue <= config.oversold) {
      return { label: 'Oversold', toneClass: 'text-emerald-500' };
    }
    return { label: 'Neutral', toneClass: 'text-slate-500 dark:text-slate-400' };
  }, [activeValue, config.overbought, config.oversold]);

  const padTop = 8;
  const plotHeight = 68;
  const toY = (val: number) => padTop + ((100 - Math.max(0, Math.min(100, val))) / 100) * plotHeight;
  const toX = (idx: number, total: number) => {
    const step = 550 / Math.max(1, total);
    return 6 + idx * step + step * 0.475;
  };

  const polylinePoints = useMemo(() => {
    if (candles.length < 2) return '';
    const pts: string[] = [];
    for (let i = 0; i < rsiSeries.length; i++) {
      const val = rsiSeries[i];
      if (val !== null) {
        pts.push(`${toX(i, candles.length).toFixed(1)},${toY(val).toFixed(1)}`);
      }
    }
    return pts.join(' ');
  }, [candles.length, rsiSeries]);

  if (!config.enabled) {
    return (
      <div className="mt-1.5 pt-1.5 border-t border-slate-200 dark:border-[#2b3543] flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
            RSI({config.period})
          </span>
          <span aria-hidden="true">·</span>
          <span className="truncate">Hidden</span>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onOpenConfig}
            className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 rounded whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>Configure</span>
          </button>
          <button
            type="button"
            onClick={onToggleEnabled}
            className="px-1.5 py-0.5 text-[10px] font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap"
          >
            Show RSI
          </button>
        </div>
      </div>
    );
  }

  const obY = toY(config.overbought);
  const osY = toY(config.oversold);
  const midY = toY(50);
  const hoveredRsiValue =
    hoverIndex !== null && hoverIndex >= 0 && hoverIndex < rsiSeries.length
      ? rsiSeries[hoverIndex]
      : null;

  return (
    <div
      className="mt-1.5 pt-1.5 border-t border-slate-200 dark:border-[#2b3543] flex flex-col shrink-0"
      aria-label={`${symbolName} RSI sub-chart`}
    >
      {/* Sub-chart header bar */}
      <div className="flex items-center justify-between gap-2 pb-1 text-[11px]">
        <div className="flex items-center gap-2 min-w-0">
          <span className="font-mono font-semibold text-slate-800 dark:text-slate-200 whitespace-nowrap">
            RSI({config.period})
          </span>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
            ·
          </span>
          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
            {config.overbought} / {config.oversold}
          </span>
          <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
            ·
          </span>
          <span
            className="font-mono tabular-nums font-semibold whitespace-nowrap"
            style={{ color: activeValue !== null ? lineHex : undefined }}
          >
            {activeValue !== null ? activeValue.toFixed(2) : '—'}
          </span>
          <span className={`text-[10px] font-medium whitespace-nowrap ${regimeState.toneClass}`}>
            {regimeState.label}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={onOpenConfig}
            title="Configure RSI period, thresholds, and colors"
            className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[10px] font-medium bg-white dark:bg-[#202933] border border-slate-200 dark:border-[#2b3543] text-slate-700 dark:text-slate-300 hover:border-blue-500 rounded whitespace-nowrap"
          >
            <SlidersHorizontal className="w-2.5 h-2.5" />
            <span>Configure</span>
          </button>
          <button
            type="button"
            onClick={onToggleEnabled}
            className="px-1.5 py-0.5 text-[10px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 whitespace-nowrap"
          >
            Hide
          </button>
        </div>
      </div>

      {/* Oscillator SVG */}
      {candles.length <= config.period ? (
        <div className="h-[74px] flex items-center justify-center text-[11px] text-slate-500 dark:text-slate-400 bg-white/40 dark:bg-[#0f1720] border border-slate-200/70 dark:border-[#2b3543] rounded">
          Collecting {config.period + 1} candles to compute RSI({config.period})...
        </div>
      ) : (
        <svg
          viewBox="0 0 640 84"
          className="w-full h-[78px]"
          role="img"
          aria-label={`RSI ${config.period} oscillator`}
          onMouseLeave={() => onHoverIndexChange(null)}
        >
          {/* Overbought & Oversold shaded zones */}
          <rect
            x={0}
            y={padTop}
            width={560}
            height={Math.max(0, obY - padTop)}
            fill={`${obHex}14`}
          />
          <rect
            x={0}
            y={osY}
            width={560}
            height={Math.max(0, padTop + plotHeight - osY)}
            fill={`${osHex}14`}
          />

          {/* 50 Midline */}
          <line
            x1={0}
            x2={560}
            y1={midY}
            y2={midY}
            className="stroke-slate-200 dark:stroke-[#2b3543]"
            strokeDasharray="2 3"
            strokeWidth={1}
          />

          {/* Overbought threshold line */}
          <line
            x1={0}
            x2={560}
            y1={obY}
            y2={obY}
            stroke={obHex}
            strokeDasharray="3 3"
            strokeWidth={1}
            strokeOpacity={0.85}
          />
          <text x={566} y={obY + 3} fill={obHex} className="text-[9px] font-mono">
            {config.overbought}
          </text>

          {/* 50 Axis Label */}
          <text
            x={566}
            y={midY + 3}
            className="fill-slate-400 dark:fill-slate-500 text-[9px] font-mono"
          >
            50
          </text>

          {/* Oversold threshold line */}
          <line
            x1={0}
            x2={560}
            y1={osY}
            y2={osY}
            stroke={osHex}
            strokeDasharray="3 3"
            strokeWidth={1}
            strokeOpacity={0.85}
          />
          <text x={566} y={osY + 3} fill={osHex} className="text-[9px] font-mono">
            {config.oversold}
          </text>

          {/* RSI Curve */}
          {polylinePoints && (
            <polyline
              fill="none"
              stroke={lineHex}
              strokeWidth={1.75}
              strokeLinejoin="round"
              strokeLinecap="round"
              points={polylinePoints}
            />
          )}

          {/* Latest value pill tag on right axis */}
          {latestValue !== null && (
            <g>
              <rect
                x={590}
                y={Math.max(2, Math.min(68, toY(latestValue) - 7))}
                width={46}
                height={14}
                rx={2}
                fill={lineHex}
              />
              <text
                x={613}
                y={Math.max(2, Math.min(68, toY(latestValue) - 7)) + 10}
                textAnchor="middle"
                fill="#0B0F17"
                className="text-[9px] font-mono font-bold"
              >
                {latestValue.toFixed(1)}
              </text>
            </g>
          )}

          {/* Synchronized Hover Crosshair */}
          {hoverIndex !== null &&
            hoverIndex >= 0 &&
            hoverIndex < candles.length && (
              <g>
                <line
                  x1={toX(hoverIndex, candles.length)}
                  x2={toX(hoverIndex, candles.length)}
                  y1={padTop}
                  y2={padTop + plotHeight}
                  className="stroke-slate-400/50 dark:stroke-slate-500/50"
                  strokeDasharray="2 2"
                  strokeWidth={1}
                />
                {hoveredRsiValue !== null && (
                  <circle
                    cx={toX(hoverIndex, candles.length)}
                    cy={toY(hoveredRsiValue)}
                    r={3}
                    fill={lineHex}
                    stroke="#0f1720"
                    strokeWidth={1}
                  />
                )}
              </g>
            )}

          {/* Hover Hit Targets aligned per candle */}
          {candles.map((c, idx) => {
            const step = 550 / Math.max(1, candles.length);
            return (
              <rect
                key={c.epoch || idx}
                x={6 + idx * step}
                y={0}
                width={step}
                height={84}
                fill="transparent"
                className="cursor-crosshair"
                onMouseEnter={() => onHoverIndexChange(idx)}
              />
            );
          })}
        </svg>
      )}
    </div>
  );
};

interface RsiConfigModalProps {
  isOpen: boolean;
  config: RsiConfig;
  previewCandles: MarketCandle[];
  onClose: () => void;
  onApply: (nextConfig: RsiConfig) => void;
}

const PERIOD_PRESETS = [7, 9, 14, 21];

export const RsiConfigModal: React.FC<RsiConfigModalProps> = ({
  isOpen,
  config,
  previewCandles,
  onClose,
  onApply,
}) => {
  const [periodInput, setPeriodInput] = useState(String(config.period));
  const [overboughtInput, setOverboughtInput] = useState(String(config.overbought));
  const [oversoldInput, setOversoldInput] = useState(String(config.oversold));
  const [lineColor, setLineColor] = useState<RsiColorPresetId>(config.lineColor);
  const [overboughtColor, setOverboughtColor] = useState<RsiColorPresetId>(
    config.overboughtColor
  );
  const [oversoldColor, setOversoldColor] = useState<RsiColorPresetId>(config.oversoldColor);

  useEffect(() => {
    if (!isOpen) return;
    setPeriodInput(String(config.period));
    setOverboughtInput(String(config.overbought));
    setOversoldInput(String(config.oversold));
    setLineColor(config.lineColor);
    setOverboughtColor(config.overboughtColor);
    setOversoldColor(config.oversoldColor);
  }, [isOpen, config]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const parsedPeriod = Number(periodInput);
  const parsedOb = Number(overboughtInput);
  const parsedOs = Number(oversoldInput);

  const validationError = useMemo(() => {
    if (!Number.isInteger(parsedPeriod) || parsedPeriod < 2 || parsedPeriod > 50) {
      return 'Period length must be a whole number between 2 and 50.';
    }
    if (!Number.isFinite(parsedOb) || parsedOb < 55 || parsedOb > 95) {
      return 'Overbought threshold must be between 55 and 95.';
    }
    if (!Number.isFinite(parsedOs) || parsedOs < 5 || parsedOs > 45) {
      return 'Oversold threshold must be between 5 and 45.';
    }
    if (parsedOs > parsedOb - 5) {
      return 'Oversold threshold must be at least 5 points below Overbought.';
    }
    return null;
  }, [parsedPeriod, parsedOb, parsedOs]);

  const previewPeriod =
    Number.isFinite(parsedPeriod) && parsedPeriod >= 2 && parsedPeriod <= 50
      ? Math.round(parsedPeriod)
      : config.period;
  const previewOb =
    Number.isFinite(parsedOb) && parsedOb >= 55 && parsedOb <= 95
      ? Math.round(parsedOb)
      : config.overbought;
  const previewOs =
    Number.isFinite(parsedOs) && parsedOs >= 5 && parsedOs <= 45
      ? Math.min(previewOb - 5, Math.round(parsedOs))
      : config.oversold;

  const previewRsi = useMemo(
    () => computeWilderRsi(previewCandles, previewPeriod),
    [previewCandles, previewPeriod]
  );

  if (!isOpen) return null;

  const lineHex = getRsiColorHex(lineColor);
  const obHex = getRsiColorHex(overboughtColor);
  const osHex = getRsiColorHex(oversoldColor);

  const previewPoints = (() => {
    const pts: string[] = [];
    const total = previewCandles.length;
    if (total < 2) return '';
    for (let i = 0; i < previewRsi.length; i++) {
      const val = previewRsi[i];
      if (val !== null) {
        const x = 8 + (i / Math.max(1, total - 1)) * 412;
        const y = 6 + ((100 - val) / 100) * 56;
        pts.push(`${x.toFixed(1)},${y.toFixed(1)}`);
      }
    }
    return pts.join(' ');
  })();

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (validationError) return;
    onApply({
      enabled: true,
      period: Math.round(parsedPeriod),
      overbought: Math.round(parsedOb),
      oversold: Math.round(parsedOs),
      lineColor,
      overboughtColor,
      oversoldColor,
    });
    onClose();
  };

  const handleResetDefaults = () => {
    setPeriodInput(String(DEFAULT_RSI_CONFIG.period));
    setOverboughtInput(String(DEFAULT_RSI_CONFIG.overbought));
    setOversoldInput(String(DEFAULT_RSI_CONFIG.oversold));
    setLineColor(DEFAULT_RSI_CONFIG.lineColor);
    setOverboughtColor(DEFAULT_RSI_CONFIG.overboughtColor);
    setOversoldColor(DEFAULT_RSI_CONFIG.oversoldColor);
  };

  const renderColorRow = (
    title: string,
    selected: RsiColorPresetId,
    onSelect: (id: RsiColorPresetId) => void
  ) => (
    <div className="flex items-center justify-between gap-3 py-1.5">
      <span className="text-xs font-medium text-slate-700 dark:text-slate-300 whitespace-nowrap">
        {title}
      </span>
      <div className="flex items-center gap-2">
        {RSI_COLOR_PRESETS.map((preset) => {
          const active = selected === preset.id;
          return (
            <button
              key={`${title}-${preset.id}`}
              type="button"
              onClick={() => onSelect(preset.id)}
              aria-label={`${title}: ${preset.label}`}
              title={preset.label}
              className={`w-6 h-6 rounded-md border flex items-center justify-center transition-transform ${
                active
                  ? 'border-slate-900 dark:border-white scale-105 ring-2 ring-blue-500/40'
                  : 'border-slate-300 dark:border-[#2B3544] hover:scale-105'
              }`}
              style={{ backgroundColor: preset.stroke }}
            >
              {active && <Check className="w-3.5 h-3.5 text-slate-950 stroke-[2.5]" />}
            </button>
          );
        })}
      </div>
    </div>
  );

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-[1px] flex items-center justify-center p-4"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="rsi-modal-title"
        className="w-full max-w-md bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded-md overflow-hidden"
      >
        {/* Modal Header */}
        <div className="px-4 py-3 bg-slate-50 dark:bg-[#202933] border-b border-slate-200 dark:border-[#2b3543] flex items-center justify-between">
          <div>
            <h2
              id="rsi-modal-title"
              className="text-sm font-semibold text-slate-900 dark:text-slate-100"
            >
              RSI Indicator Configuration
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Synced across both terminal panes and saved locally
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close RSI configuration"
            className="p-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 rounded"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-4 space-y-4">
          {/* Period Length */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <label
                htmlFor="rsi-period-input"
                className="text-xs font-medium text-slate-700 dark:text-slate-200"
              >
                Period Length (2–50)
              </label>
              <div className="flex items-center gap-1">
                {PERIOD_PRESETS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setPeriodInput(String(p))}
                    className={`px-2 py-0.5 text-[11px] font-mono tabular-nums rounded border ${
                      Number(periodInput) === p
                        ? 'bg-blue-600 border-blue-600 text-white'
                        : 'bg-slate-50 dark:bg-[#0f1720] border-slate-200 dark:border-[#2b3543] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
            <input
              id="rsi-period-input"
              type="number"
              min={2}
              max={50}
              step={1}
              value={periodInput}
              onChange={(e) => setPeriodInput(e.target.value)}
              className="w-full px-3 py-1.5 text-xs font-mono tabular-nums bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
            />
          </div>

          {/* Overbought & Oversold Thresholds */}
          <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-[#2b3543]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-200">
                Signal Thresholds
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    setOverboughtInput('70');
                    setOversoldInput('30');
                  }}
                  className={`px-2 py-0.5 text-[11px] font-mono tabular-nums rounded border ${
                    overboughtInput === '70' && oversoldInput === '30'
                      ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                      : 'bg-slate-50 dark:bg-[#0f1720] border-slate-200 dark:border-[#2b3543] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  70 / 30
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setOverboughtInput('80');
                    setOversoldInput('20');
                  }}
                  className={`px-2 py-0.5 text-[11px] font-mono tabular-nums rounded border ${
                    overboughtInput === '80' && oversoldInput === '20'
                      ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                      : 'bg-slate-50 dark:bg-[#0f1720] border-slate-200 dark:border-[#2b3543] text-slate-600 dark:text-slate-300'
                  }`}
                >
                  80 / 20
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="rsi-ob-input"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                >
                  Overbought (55–95)
                </label>
                <input
                  id="rsi-ob-input"
                  type="number"
                  min={55}
                  max={95}
                  step={1}
                  value={overboughtInput}
                  onChange={(e) => setOverboughtInput(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                />
              </div>

              <div>
                <label
                  htmlFor="rsi-os-input"
                  className="block text-[11px] font-medium text-slate-600 dark:text-slate-400 mb-1"
                >
                  Oversold (5–45)
                </label>
                <input
                  id="rsi-os-input"
                  type="number"
                  min={5}
                  max={45}
                  step={1}
                  value={oversoldInput}
                  onChange={(e) => setOversoldInput(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                />
              </div>
            </div>
          </div>

          {/* Curated Line Color Swatches */}
          <div className="space-y-1 pt-2 border-t border-slate-200 dark:border-[#2b3543]">
            <div className="text-xs font-medium text-slate-700 dark:text-slate-200 mb-1">
              Line Colors
            </div>
            {renderColorRow('RSI Line', lineColor, setLineColor)}
            {renderColorRow('Overbought Line', overboughtColor, setOverboughtColor)}
            {renderColorRow('Oversold Line', oversoldColor, setOversoldColor)}
          </div>

          {/* Live Preview Strip */}
          <div className="pt-2 border-t border-slate-200 dark:border-[#2b3543]">
            <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              <span>Live Preview</span>
              <span className="font-mono tabular-nums">
                RSI({previewPeriod}) · OB {previewOb} · OS {previewOs}
              </span>
            </div>
            <svg
              viewBox="0 0 460 68"
              className="w-full h-[68px] bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded"
            >
              <rect
                x={0}
                y={6}
                width={424}
                height={((100 - previewOb) / 100) * 56}
                fill={`${obHex}14`}
              />
              <rect
                x={0}
                y={6 + ((100 - previewOs) / 100) * 56}
                width={424}
                height={(previewOs / 100) * 56}
                fill={`${osHex}14`}
              />
              <line
                x1={0}
                x2={424}
                y1={6 + ((100 - previewOb) / 100) * 56}
                y2={6 + ((100 - previewOb) / 100) * 56}
                stroke={obHex}
                strokeDasharray="3 3"
                strokeWidth={1}
              />
              <text
                x={430}
                y={6 + ((100 - previewOb) / 100) * 56 + 3}
                fill={obHex}
                className="text-[9px] font-mono"
              >
                {previewOb}
              </text>
              <line
                x1={0}
                x2={424}
                y1={6 + ((100 - previewOs) / 100) * 56}
                y2={6 + ((100 - previewOs) / 100) * 56}
                stroke={osHex}
                strokeDasharray="3 3"
                strokeWidth={1}
              />
              <text
                x={430}
                y={6 + ((100 - previewOs) / 100) * 56 + 3}
                fill={osHex}
                className="text-[9px] font-mono"
              >
                {previewOs}
              </text>
              {previewPoints && (
                <polyline
                  fill="none"
                  stroke={lineHex}
                  strokeWidth={1.8}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  points={previewPoints}
                />
              )}
            </svg>
          </div>

          {validationError && (
            <p className="text-[11px] text-red-500 font-medium">{validationError}</p>
          )}

          {/* Footer Actions */}
          <div className="pt-2 border-t border-slate-200 dark:border-[#2b3543] flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={handleResetDefaults}
              className="px-2.5 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 rounded"
            >
              Reset Defaults
            </button>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="px-3 py-1.5 text-xs font-medium bg-white dark:bg-[#202933] border border-slate-200 dark:border-[#2b3543] text-slate-700 dark:text-slate-300 rounded hover:bg-slate-50 dark:hover:bg-[#262f3f]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={Boolean(validationError)}
                className="px-3.5 py-1.5 text-xs font-semibold bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded"
              >
                Apply Settings
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};

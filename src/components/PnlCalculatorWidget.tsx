import { Calculator, ChevronDown, ChevronUp, RefreshCw } from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import { MarketInstrument } from '../services/derivMarketFeed';
import { DemoCurrency, DemoTradeSide } from '../types';
import { formatMoney } from './TraderPane';

export interface CalculatorApplyPayload {
  symbol: string;
  stake: number;
  stopLoss?: number;
  takeProfit?: number;
}

export interface CalculatorSeed {
  key: number;
  symbol?: string;
  stake?: number;
  stopLoss?: number;
  takeProfit?: number;
}

interface PnlCalculatorWidgetProps {
  instruments: MarketInstrument[];
  prices: Record<string, number>;
  quotes: Record<string, { bid?: number; ask?: number }>;
  currency: DemoCurrency;
  defaultSymbol?: string;
  seed?: CalculatorSeed | null;
  canApplyLeft?: boolean;
  canApplyRight?: boolean;
  rightTraderLabel?: string;
  onApplyToLeft?: (payload: CalculatorApplyPayload) => void;
  onApplyToRight?: (payload: CalculatorApplyPayload) => void;
  onClose?: () => void;
}

const LEVERAGE_PRESETS = [10, 25, 50, 100];
const STAKE_PRESETS = ['10', '25', '50', '100'];
const MOVE_PCT_PRESETS = [-2, -1, -0.5, 0.5, 1, 2];

export const PnlCalculatorWidget: React.FC<PnlCalculatorWidgetProps> = ({
  instruments,
  prices,
  quotes,
  currency,
  defaultSymbol = 'BOOM_50',
  seed,
  canApplyLeft = true,
  canApplyRight = false,
  rightTraderLabel = 'Friend Ticket',
  onApplyToLeft,
  onApplyToRight,
  onClose,
}) => {
  const [collapsed, setCollapsed] = useState(false);
  const [symbolId, setSymbolId] = useState(defaultSymbol);
  const [side, setSide] = useState<DemoTradeSide>('buy');
  const [stakeInput, setStakeInput] = useState('10');
  const [leverageInput, setLeverageInput] = useState('25');
  const [liveEntryLocked, setLiveEntryLocked] = useState(true);
  const [manualEntryInput, setManualEntryInput] = useState('');
  const [exitInput, setExitInput] = useState('');
  const [movePctInput, setMovePctInput] = useState('1');
  const [slInput, setSlInput] = useState('');
  const [tpInput, setTpInput] = useState('');
  const [applyFeedback, setApplyFeedback] = useState<string | null>(null);

  const activeInstrument =
    instruments.find((i) => i.id === symbolId) ??
    instruments.find((i) => i.id === 'BOOM_50') ??
    instruments[0];

  const decimals = activeInstrument.decimals ?? 2;
  const bid = quotes[activeInstrument.id]?.bid ?? prices[activeInstrument.id] ?? activeInstrument.basePrice;
  const ask = quotes[activeInstrument.id]?.ask ?? bid + activeInstrument.spread;
  const liveEntryPrice = side === 'buy' ? ask : bid;

  // Apply external seed when clicked from a TraderPane "Calc" button
  useEffect(() => {
    if (!seed) return;
    setCollapsed(false);
    if (seed.symbol) setSymbolId(seed.symbol);
    if (seed.stake && seed.stake > 0) setStakeInput(String(seed.stake));
    setSlInput(seed.stopLoss !== undefined ? String(seed.stopLoss) : '');
    setTpInput(seed.takeProfit !== undefined ? String(seed.takeProfit) : '');
    setLiveEntryLocked(true);
    setApplyFeedback(null);
  }, [seed?.key]);

  const effectiveEntry = useMemo(() => {
    if (liveEntryLocked) return liveEntryPrice;
    const parsed = Number(manualEntryInput);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : liveEntryPrice;
  }, [liveEntryLocked, liveEntryPrice, manualEntryInput]);

  // Keep exit price synchronized with move% whenever user hasn't typed an explicit exit price
  const effectiveExit = useMemo(() => {
    const manualExit = Number(exitInput);
    if (exitInput.trim() !== '' && Number.isFinite(manualExit) && manualExit > 0) {
      return manualExit;
    }
    const pct = Number(movePctInput);
    const safePct = Number.isFinite(pct) ? pct / 100 : 0.01;
    const raw =
      side === 'buy' ? effectiveEntry * (1 + safePct) : effectiveEntry * (1 - safePct);
    return Math.max(0.0001, Number(raw.toFixed(decimals)));
  }, [exitInput, movePctInput, side, effectiveEntry, decimals]);

  const stake = useMemo(() => {
    const n = Number(stakeInput);
    return Number.isFinite(n) && n > 0 ? n : 0;
  }, [stakeInput]);

  const leverage = useMemo(() => {
    const n = Number(leverageInput);
    return Number.isFinite(n) && n >= 1 ? Math.min(500, n) : 25;
  }, [leverageInput]);

  const metrics = useMemo(() => {
    const notional = stake * leverage;
    const directionalMoveRatio =
      effectiveEntry > 0
        ? side === 'buy'
          ? (effectiveExit - effectiveEntry) / effectiveEntry
          : (effectiveEntry - effectiveExit) / effectiveEntry
        : 0;
    const netPnl = directionalMoveRatio * notional;
    const roePct = stake > 0 ? (netPnl / stake) * 100 : 0;
    const pointsDelta =
      side === 'buy' ? effectiveExit - effectiveEntry : effectiveEntry - effectiveExit;
    const movePct = directionalMoveRatio * 100;
    const spreadCost =
      effectiveEntry > 0 ? (activeInstrument.spread / effectiveEntry) * notional : 0;
    const liquidationPrice =
      side === 'buy'
        ? Math.max(0.0001, effectiveEntry * (1 - 1 / leverage))
        : effectiveEntry * (1 + 1 / leverage);

    const slNum = slInput.trim() ? Number(slInput) : undefined;
    const tpNum = tpInput.trim() ? Number(tpInput) : undefined;

    const slPnl =
      slNum && Number.isFinite(slNum) && slNum > 0 && effectiveEntry > 0
        ? ((side === 'buy' ? slNum - effectiveEntry : effectiveEntry - slNum) / effectiveEntry) *
          notional
        : undefined;
    const tpPnl =
      tpNum && Number.isFinite(tpNum) && tpNum > 0 && effectiveEntry > 0
        ? ((side === 'buy' ? tpNum - effectiveEntry : effectiveEntry - tpNum) / effectiveEntry) *
          notional
        : undefined;

    const rrRatio =
      slPnl !== undefined && tpPnl !== undefined && slPnl < 0 && tpPnl > 0
        ? tpPnl / Math.abs(slPnl)
        : undefined;

    return {
      notional,
      netPnl,
      roePct,
      pointsDelta,
      movePct,
      spreadCost,
      liquidationPrice,
      slNum,
      tpNum,
      slPnl,
      tpPnl,
      rrRatio,
    };
  }, [stake, leverage, effectiveEntry, effectiveExit, side, activeInstrument.spread, slInput, tpInput]);

  const handleMovePctSelect = (pct: number) => {
    setExitInput('');
    setMovePctInput(String(pct));
  };

  const handleExitChange = (val: string) => {
    setExitInput(val);
    const num = Number(val);
    if (Number.isFinite(num) && num > 0 && effectiveEntry > 0) {
      const pct =
        side === 'buy'
          ? ((num - effectiveEntry) / effectiveEntry) * 100
          : ((effectiveEntry - num) / effectiveEntry) * 100;
      setMovePctInput(pct.toFixed(2));
    }
  };

  const handleFillSlTpFromRisk = (slLoss: number, tpGain: number) => {
    if (stake <= 0 || leverage <= 0 || effectiveEntry <= 0) return;
    const notional = stake * leverage;
    const slRatio = slLoss / notional;
    const tpRatio = tpGain / notional;
    const slPrice =
      side === 'buy' ? effectiveEntry * (1 + slRatio) : effectiveEntry * (1 - slRatio);
    const tpPrice =
      side === 'buy' ? effectiveEntry * (1 + tpRatio) : effectiveEntry * (1 - tpRatio);
    setSlInput(Math.max(0.0001, slPrice).toFixed(decimals));
    setTpInput(Math.max(0.0001, tpPrice).toFixed(decimals));
  };

  const buildApplyPayload = (): CalculatorApplyPayload | null => {
    if (stake <= 0) return null;
    const sl = slInput.trim() ? Number(slInput) : undefined;
    const tp = tpInput.trim() ? Number(tpInput) : undefined;
    return {
      symbol: activeInstrument.id,
      stake: Number(stake.toFixed(2)),
      stopLoss: sl && Number.isFinite(sl) && sl > 0 ? Number(sl.toFixed(decimals)) : undefined,
      takeProfit: tp && Number.isFinite(tp) && tp > 0 ? Number(tp.toFixed(decimals)) : undefined,
    };
  };

  return (
    <section
      aria-label="Leveraged Profit and Loss Calculator"
      className="bg-white dark:bg-[#151e29] border-b border-slate-200 dark:border-[#2b3543] shrink-0"
    >
      {/* Compact Header Bar */}
      <div className="px-3 sm:px-4 py-1.5 bg-slate-50/80 dark:bg-[#202933] border-b border-slate-200 dark:border-[#2b3543] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <Calculator className="w-3.5 h-3.5 text-blue-500 shrink-0" />
          <h2 className="text-xs font-semibold text-slate-900 dark:text-slate-100 whitespace-nowrap">
            Leveraged P&amp;L Calculator
          </h2>
          <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 truncate">
            {activeInstrument.name} · Live {liveEntryPrice.toFixed(decimals)} · {leverage}x
          </span>
          {collapsed && (
            <span
              className={`text-[11px] font-mono tabular-nums font-semibold whitespace-nowrap ${
                metrics.netPnl >= 0 ? 'text-emerald-500' : 'text-red-500'
              }`}
            >
              Est. {metrics.netPnl >= 0 ? '+' : ''}
              {formatMoney(metrics.netPnl, currency)} ({metrics.roePct >= 0 ? '+' : ''}
              {metrics.roePct.toFixed(1)}%)
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          {applyFeedback && (
            <span className="text-[11px] text-emerald-500 font-medium whitespace-nowrap">
              {applyFeedback}
            </span>
          )}
          <button
            type="button"
            onClick={() => setCollapsed((c) => !c)}
            className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100 rounded"
          >
            {collapsed ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronUp className="w-3.5 h-3.5" />}
            <span>{collapsed ? 'Expand' : 'Minimize'}</span>
          </button>
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="text-[11px] text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
            >
              Hide
            </button>
          )}
        </div>
      </div>

      {/* Calculator Body */}
      {!collapsed && (
        <div className="px-3 sm:px-4 py-2.5 grid grid-cols-1 lg:grid-cols-12 gap-3 items-start text-xs">
          {/* Inputs Area (7 cols on desktop) */}
          <div className="lg:col-span-7 grid grid-cols-2 sm:grid-cols-4 gap-2.5">
            {/* Instrument */}
            <div className="col-span-2 sm:col-span-1">
              <label
                htmlFor="calc-symbol"
                className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1"
              >
                Instrument
              </label>
              <select
                id="calc-symbol"
                value={activeInstrument.id}
                onChange={(e) => {
                  setSymbolId(e.target.value);
                  setExitInput('');
                  setLiveEntryLocked(true);
                }}
                className="w-full px-2 py-1 text-[11px] font-semibold bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
              >
                {instruments.map((inst) => (
                  <option key={inst.id} value={inst.id}>
                    {inst.name}
                  </option>
                ))}
              </select>
            </div>

            {/* Side */}
            <div>
              <span className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-1">
                Direction
              </span>
              <div className="grid grid-cols-2 p-0.5 bg-slate-100 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded">
                <button
                  type="button"
                  onClick={() => {
                    setSide('buy');
                    setExitInput('');
                  }}
                  className={`py-0.5 text-[11px] font-semibold rounded-xs ${
                    side === 'buy'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Buy
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSide('sell');
                    setExitInput('');
                  }}
                  className={`py-0.5 text-[11px] font-semibold rounded-xs ${
                    side === 'sell'
                      ? 'bg-red-600 text-white'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Sell
                </button>
              </div>
            </div>

            {/* Stake */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="calc-stake"
                  className="text-[10px] font-medium text-slate-500 dark:text-slate-400"
                >
                  Stake ({currency})
                </label>
                <div className="flex items-center gap-1">
                  {STAKE_PRESETS.map((p) => (
                    <button
                      key={p}
                      type="button"
                      onClick={() => setStakeInput(p)}
                      className={`text-[9px] font-mono px-1 rounded ${
                        stakeInput === p
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-500 hover:text-slate-200'
                      }`}
                    >
                      {p}
                    </button>
                  ))}
                </div>
              </div>
              <input
                id="calc-stake"
                type="number"
                min="1"
                step="1"
                value={stakeInput}
                onChange={(e) => setStakeInput(e.target.value)}
                className="w-full px-2 py-1 text-[11px] font-mono tabular-nums bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
              />
            </div>

            {/* Leverage */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="calc-leverage"
                  className="text-[10px] font-medium text-slate-500 dark:text-slate-400"
                >
                  Leverage (x)
                </label>
                <div className="flex items-center gap-0.5">
                  {LEVERAGE_PRESETS.map((lev) => (
                    <button
                      key={lev}
                      type="button"
                      onClick={() => setLeverageInput(String(lev))}
                      className={`text-[9px] font-mono px-1 rounded ${
                        Number(leverageInput) === lev
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-500 hover:text-slate-200'
                      }`}
                    >
                      {lev}x
                    </button>
                  ))}
                </div>
              </div>
              <input
                id="calc-leverage"
                type="number"
                min="1"
                max="500"
                step="1"
                value={leverageInput}
                onChange={(e) => setLeverageInput(e.target.value)}
                className="w-full px-2 py-1 text-[11px] font-mono tabular-nums bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
              />
            </div>

            {/* Entry Price */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="calc-entry"
                  className="text-[10px] font-medium text-slate-500 dark:text-slate-400"
                >
                  Entry Price
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setLiveEntryLocked(true);
                    setManualEntryInput(liveEntryPrice.toFixed(decimals));
                  }}
                  className={`inline-flex items-center gap-0.5 text-[9px] font-medium ${
                    liveEntryLocked ? 'text-emerald-500' : 'text-blue-400 hover:underline'
                  }`}
                >
                  <RefreshCw className="w-2.5 h-2.5" />
                  <span>{liveEntryLocked ? 'Live' : 'Snap Live'}</span>
                </button>
              </div>
              <input
                id="calc-entry"
                type="number"
                step="0.01"
                value={liveEntryLocked ? liveEntryPrice.toFixed(decimals) : manualEntryInput}
                onChange={(e) => {
                  setLiveEntryLocked(false);
                  setManualEntryInput(e.target.value);
                }}
                className="w-full px-2 py-1 text-[11px] font-mono tabular-nums bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
              />
            </div>

            {/* Target Exit Price */}
            <div>
              <div className="flex items-center justify-between mb-1">
                <label
                  htmlFor="calc-exit"
                  className="text-[10px] font-medium text-slate-500 dark:text-slate-400"
                >
                  Target Exit
                </label>
                <span className="text-[9px] font-mono tabular-nums text-slate-400">
                  {metrics.movePct >= 0 ? '+' : ''}
                  {metrics.movePct.toFixed(2)}%
                </span>
              </div>
              <input
                id="calc-exit"
                type="number"
                step="0.01"
                value={exitInput !== '' ? exitInput : effectiveExit.toFixed(decimals)}
                onChange={(e) => handleExitChange(e.target.value)}
                className="w-full px-2 py-1 text-[11px] font-mono tabular-nums bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
              />
            </div>

            {/* Move % Presets */}
            <div className="col-span-2">
              <div className="flex items-center justify-between mb-1">
                <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400">
                  Simulated Price Move (%)
                </span>
                <div className="flex items-center gap-1">
                  <label htmlFor="calc-sl" className="text-[9px] text-red-500 font-mono">
                    SL
                  </label>
                  <input
                    id="calc-sl"
                    type="number"
                    step="0.01"
                    value={slInput}
                    onChange={(e) => setSlInput(e.target.value)}
                    placeholder="Opt"
                    className="w-16 px-1 py-0.5 text-[10px] font-mono bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                  />
                  <label htmlFor="calc-tp" className="text-[9px] text-emerald-500 font-mono">
                    TP
                  </label>
                  <input
                    id="calc-tp"
                    type="number"
                    step="0.01"
                    value={tpInput}
                    onChange={(e) => setTpInput(e.target.value)}
                    placeholder="Opt"
                    className="w-16 px-1 py-0.5 text-[10px] font-mono bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                  />
                  <button
                    type="button"
                    onClick={() => handleFillSlTpFromRisk(-5, 10)}
                    className="px-1 py-0.5 text-[9px] font-mono border border-slate-200 dark:border-[#2b3543] rounded text-slate-500 hover:text-slate-200"
                  >
                    -5/+10
                  </button>
                </div>
              </div>
              <div className="grid grid-cols-6 gap-1">
                {MOVE_PCT_PRESETS.map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => handleMovePctSelect(pct)}
                    className={`py-1 text-[10px] font-mono rounded border ${
                      exitInput === '' && Number(movePctInput) === pct
                        ? pct >= 0
                          ? 'bg-emerald-600 border-emerald-600 text-white'
                          : 'bg-red-600 border-red-600 text-white'
                        : 'bg-slate-50 dark:bg-[#0f1720] border-slate-200 dark:border-[#2b3543] text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {pct > 0 ? `+${pct}%` : `${pct}%`}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Calculated Outputs & Apply Bar (5 cols on desktop) */}
          <div className="lg:col-span-5 lg:border-l border-slate-200 dark:border-[#2b3543] lg:pl-3 flex flex-col justify-between gap-2">
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-2 gap-x-4 gap-y-1.5 font-mono tabular-nums">
              <div>
                <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">
                  Projected Net P&amp;L
                </div>
                <div
                  className={`text-sm font-bold ${
                    metrics.netPnl >= 0 ? 'text-emerald-500' : 'text-red-500'
                  }`}
                >
                  {metrics.netPnl >= 0 ? '+' : ''}
                  {formatMoney(metrics.netPnl, currency)}{' '}
                  <span className="text-[11px] font-normal">
                    ({metrics.roePct >= 0 ? '+' : ''}
                    {metrics.roePct.toFixed(1)}%)
                  </span>
                </div>
              </div>

              <div>
                <div className="text-[10px] font-sans text-slate-500 dark:text-slate-400">
                  Leveraged Exposure
                </div>
                <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                  {formatMoney(metrics.notional, currency)}{' '}
                  <span className="text-[11px] font-normal text-slate-400">({leverage}x)</span>
                </div>
              </div>

              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                <span className="text-slate-400 font-sans">Stop-Out (-100%): </span>
                <span className="text-amber-500 font-semibold">
                  {metrics.liquidationPrice.toFixed(decimals)}
                </span>
              </div>

              <div className="text-[11px] text-slate-600 dark:text-slate-300">
                <span className="text-slate-400 font-sans">Spread Impact: </span>
                <span>-{formatMoney(metrics.spreadCost, currency)}</span>
              </div>

              {(metrics.slPnl !== undefined || metrics.tpPnl !== undefined) && (
                <div className="col-span-2 text-[11px] flex flex-wrap items-center gap-3 pt-0.5 border-t border-slate-100 dark:border-[#1C2330]">
                  {metrics.slPnl !== undefined && (
                    <span className="text-red-500">
                      SL {metrics.slPnl >= 0 ? '+' : ''}
                      {metrics.slPnl.toFixed(2)} {currency}
                    </span>
                  )}
                  {metrics.tpPnl !== undefined && (
                    <span className="text-emerald-500">
                      TP {metrics.tpPnl >= 0 ? '+' : ''}
                      {metrics.tpPnl.toFixed(2)} {currency}
                    </span>
                  )}
                  {metrics.rrRatio !== undefined && (
                    <span className="text-slate-500 dark:text-slate-300">
                      R:R <strong className="text-slate-900 dark:text-slate-100">1 : {metrics.rrRatio.toFixed(2)}</strong>
                    </span>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {canApplyLeft && onApplyToLeft && (
                <button
                  type="button"
                  disabled={stake <= 0}
                  onClick={() => {
                    const payload = buildApplyPayload();
                    if (!payload) return;
                    onApplyToLeft(payload);
                    setApplyFeedback('Applied to Your Ticket');
                    window.setTimeout(() => setApplyFeedback(null), 2000);
                  }}
                  className="px-2.5 py-1 text-[11px] font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded whitespace-nowrap"
                >
                  Apply to Your Ticket
                </button>
              )}
              {canApplyRight && onApplyToRight && (
                <button
                  type="button"
                  disabled={stake <= 0}
                  onClick={() => {
                    const payload = buildApplyPayload();
                    if (!payload) return;
                    onApplyToRight(payload);
                    setApplyFeedback(`Applied to ${rightTraderLabel}`);
                    window.setTimeout(() => setApplyFeedback(null), 2000);
                  }}
                  className="px-2.5 py-1 text-[11px] font-medium bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50 rounded whitespace-nowrap"
                >
                  Apply to {rightTraderLabel}
                </button>
              )}
              <span className="text-[10px] text-slate-400 ml-auto">
                Live terminal executes at 25x
              </span>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

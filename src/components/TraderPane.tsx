import {
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  Bitcoin,
  Building2,
  Calculator,
  Check,
  ChevronDown,
  ChevronUp,
  Coins,
  CreditCard,
  Lock,
  LogOut,
  Pause,
  Pencil,
  Play,
  RotateCcw,
  Scale,
  Trash2,
  TrendingDown,
  TrendingUp,
  Users,
  X,
} from 'lucide-react';
import React, { useEffect, useMemo, useState } from 'react';
import {
  MarketCandle,
  MarketFeedMode,
  MarketInstrument,
} from '../services/derivMarketFeed';
import {
  DemoCurrency,
  DemoTradeSide,
  PaymentRailMethod,
  PotWithdrawMode,
  RoomActivity,
  RoomMember,
  RoomTrade,
  TradeCloseReason,
} from '../types';
import type { CalculatorSeed } from './PnlCalculatorWidget';
import {
  DEFAULT_RSI_CONFIG,
  RsiConfig,
  RsiIndicatorWidget,
} from './RsiIndicatorWidget';

export interface UnifiedTradeRow {
  id: string;
  userId: string;
  userName: string;
  symbol: string;
  symbolName: string;
  side: DemoTradeSide;
  stake: number;
  currency: DemoCurrency;
  entryPrice: number;
  closePrice?: number;
  pnl?: number;
  stopLoss?: number;
  takeProfit?: number;
  status: 'open' | 'closed';
  closeReason?: TradeCloseReason;
  openedAtMs?: number;
}

export function computeTradeFloatingPnl(
  trade: Pick<UnifiedTradeRow, 'side' | 'entryPrice' | 'stake'>,
  bid: number,
  ask: number
): number {
  const leverageScale = 25;
  if (trade.side === 'buy') {
    return Number(
      (((bid - trade.entryPrice) / trade.entryPrice) * trade.stake * leverageScale).toFixed(2)
    );
  }
  return Number(
    (((trade.entryPrice - ask) / trade.entryPrice) * trade.stake * leverageScale).toFixed(2)
  );
}

export function computePriceForTargetPnl(
  entryPrice: number,
  side: DemoTradeSide,
  stake: number,
  targetPnl: number,
  decimals: number
): number {
  const leverageScale = 25;
  const ratio = targetPnl / Math.max(0.01, stake * leverageScale);
  const raw = side === 'buy' ? entryPrice * (1 + ratio) : entryPrice * (1 - ratio);
  return Math.max(0.0001, Number(raw.toFixed(decimals)));
}

function formatCloseReasonLabel(reason?: TradeCloseReason): string {
  switch (reason) {
    case 'stop_loss':
      return 'Auto SL';
    case 'take_profit':
      return 'Auto TP';
    case 'pot_stop_loss':
      return 'Pot SL';
    case 'pot_take_profit':
      return 'Pot TP';
    default:
      return 'Manual';
  }
}

export function formatMoney(value: number, currency: DemoCurrency): string {
  return `${value.toLocaleString(undefined, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })} ${currency}`;
}

function formatCandleTime(epoch: number, showSeconds = false): string {
  const d = new Date(epoch * 1000);
  return d.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    ...(showSeconds ? { second: '2-digit' } : {}),
    hour12: false,
  });
}

const TIMEFRAMES: Array<{ label: string; granularity: number }> = [
  { label: '1t', granularity: 1 },
  { label: '1m', granularity: 60 },
  { label: '5m', granularity: 300 },
  { label: '15m', granularity: 900 },
  { label: '1h', granularity: 3600 },
];

const PAYMENT_METHODS: Array<{ id: PaymentRailMethod; label: string; short: string }> = [
  { id: 'debit_card', label: 'Debit Card', short: 'Debit' },
  { id: 'credit_card', label: 'Credit Card', short: 'Credit' },
  { id: 'bitcoin', label: 'Bitcoin', short: 'BTC' },
  { id: 'spei', label: 'SPEI', short: 'SPEI' },
];

function getBtcRate(currency: DemoCurrency): number {
  if (currency === 'USD') return 95000;
  if (currency === 'EUR') return 89000;
  return 1850000;
}

function getMethodLabel(method?: string): string {
  switch (method) {
    case 'debit_card':
      return 'Debit Card';
    case 'credit_card':
      return 'Credit Card';
    case 'bitcoin':
      return 'Bitcoin';
    case 'spei':
      return 'SPEI';
    default:
      return 'Wallet';
  }
}

function validateBanxicoClabe(raw: string): { valid: boolean; clean: string; reason?: string } {
  const clean = raw.replace(/\D/g, '');
  if (clean.length !== 18) {
    return { valid: false, clean, reason: 'CLABE must be 18 digits.' };
  }
  const weights = [3, 7, 1];
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    sum += (Number(clean[i]) * weights[i % 3]) % 10;
  }
  const expected = (10 - (sum % 10)) % 10;
  if (Number(clean[17]) !== expected) {
    return { valid: false, clean, reason: `Invalid CLABE check digit (expected ${expected}).` };
  }
  return { valid: true, clean };
}

export interface CashierExecutionMeta {
  railMode: 'demo' | 'live';
  corridor: 'us_mx' | 'mx_us' | 'domestic';
  partyName?: string;
  cardLast4?: string;
  clabe?: string;
  btcAddress?: string;
}

interface TraderPaneProps {
  roleLabel: string;
  traderName: string;
  interactive: boolean;
  isLiveRemoteMirrored?: boolean;
  canSignOutFriend?: boolean;
  onSignOutFriend?: () => void;
  connectActionLabel?: string;
  onConnectAction?: () => void;
  instruments: MarketInstrument[];
  selectedSymbol: string;
  onSelectSymbol: (symbolId: string) => void;
  prices: Record<string, number>;
  prevPrices: Record<string, number>;
  quotes: Record<string, { bid?: number; ask?: number }>;
  candles: Record<string, MarketCandle[]>;
  feedMode: MarketFeedMode;
  feedPaused: boolean;
  onToggleFeedPaused: () => void;
  granularity: number;
  onChangeGranularity: (g: number) => void;
  currency: DemoCurrency;
  balance: number;
  realizedProfit: number;
  totalContributedToPot: number;
  ownTrades: UnifiedTradeRow[];
  partnerTrades: UnifiedTradeRow[];
  partnerMember?: RoomMember | null;
  roomActivity?: RoomActivity[];
  potBalance?: number;
  totalRoomPotAdded?: number;
  currentPaneUserId?: string | null;
  roomMemberCount?: number;
  potWithdrawProposal?: {
    requestedBy: string;
    requestedByName: string;
    amount: number;
    mode: PotWithdrawMode;
    approvals: string[];
  } | null;
  onPlaceTrade?: (params: {
    symbol: string;
    symbolName: string;
    side: DemoTradeSide;
    stake: number;
    stopLoss?: number;
    takeProfit?: number;
  }) => Promise<void>;
  onCloseTrade?: (trade: UnifiedTradeRow, closePrice: number, pnl: number) => Promise<void>;
  onUpdateTradeLimits?: (
    trade: UnifiedTradeRow,
    stopLoss?: number,
    takeProfit?: number
  ) => Promise<void>;
  onDeleteClosedTrade?: (tradeId: string) => Promise<void>;
  onResetBalance?: () => Promise<void>;
  onSendFunds?: (toUid: string, toName: string, amount: number, note?: string) => Promise<void>;
  onContributeToPot?: (amount: number, useProfitsFirst: boolean, note?: string) => Promise<void>;
  onRequestPotWithdraw?: (amount: number, mode: PotWithdrawMode) => Promise<void>;
  onApprovePotWithdraw?: () => Promise<void>;
  onCancelPotWithdraw?: () => Promise<void>;
  onDepositFunds?: (
    amount: number,
    method: PaymentRailMethod,
    reference?: string,
    meta?: CashierExecutionMeta
  ) => Promise<void>;
  onWithdrawFunds?: (
    amount: number,
    method: PaymentRailMethod,
    destination?: string,
    meta?: CashierExecutionMeta
  ) => Promise<void>;
  paymentProviders?: {
    stripeConfigured: boolean;
    bitsoConfigured: boolean;
  };
  externalDraft?: CalculatorSeed | null;
  onOpenCalculator?: (seed: {
    symbol: string;
    stake: number;
    stopLoss?: number;
    takeProfit?: number;
  }) => void;
  rsiConfig?: RsiConfig;
  onOpenRsiConfig?: () => void;
  onToggleRsiEnabled?: () => void;
}

export const TraderPane: React.FC<TraderPaneProps> = ({
  roleLabel,
  traderName,
  interactive,
  isLiveRemoteMirrored = false,
  canSignOutFriend = false,
  onSignOutFriend,
  connectActionLabel,
  onConnectAction,
  instruments,
  selectedSymbol,
  onSelectSymbol,
  prices,
  prevPrices,
  quotes,
  candles,
  feedMode,
  feedPaused,
  onToggleFeedPaused,
  granularity,
  onChangeGranularity,
  currency,
  balance,
  realizedProfit,
  totalContributedToPot,
  ownTrades,
  partnerTrades,
  partnerMember,
  roomActivity = [],
  potBalance = 0,
  totalRoomPotAdded,
  currentPaneUserId = null,
  roomMemberCount = 1,
  potWithdrawProposal = null,
  onPlaceTrade,
  onCloseTrade,
  onUpdateTradeLimits,
  onDeleteClosedTrade,
  onResetBalance,
  onSendFunds,
  onContributeToPot,
  onRequestPotWithdraw,
  onApprovePotWithdraw,
  onCancelPotWithdraw,
  onDepositFunds,
  onWithdrawFunds,
  paymentProviders = { stripeConfigured: false, bitsoConfigured: false },
  externalDraft,
  onOpenCalculator,
  rsiConfig = DEFAULT_RSI_CONFIG,
  onOpenRsiConfig,
  onToggleRsiEnabled,
}) => {
  const [chartType, setChartType] = useState<'candles' | 'both' | 'line'>('candles');
  const [hoverIndex, setHoverIndex] = useState<number | null>(null);
  const [showPartnerOverlay, setShowPartnerOverlay] = useState(true);

  const [stakeInput, setStakeInput] = useState('10');
  const [stopLossInput, setStopLossInput] = useState('');
  const [takeProfitInput, setTakeProfitInput] = useState('');
  const [autoRiskPreset, setAutoRiskPreset] = useState<'off' | '2_4' | '5_10' | '10_25'>('off');
  const [placingSide, setPlacingSide] = useState<DemoTradeSide | null>(null);
  const [closingTradeId, setClosingTradeId] = useState<string | null>(null);
  const [ticketNotice, setTicketNotice] = useState<string | null>(null);
  const [ticketError, setTicketError] = useState<string | null>(null);

  useEffect(() => {
    if (!externalDraft) return;
    if (externalDraft.symbol && externalDraft.symbol !== selectedSymbol) {
      onSelectSymbol(externalDraft.symbol);
    }
    if (typeof externalDraft.stake === 'number' && Number.isFinite(externalDraft.stake)) {
      setStakeInput(String(externalDraft.stake));
    }
    setStopLossInput(
      typeof externalDraft.stopLoss === 'number' && Number.isFinite(externalDraft.stopLoss)
        ? String(externalDraft.stopLoss)
        : ''
    );
    setTakeProfitInput(
      typeof externalDraft.takeProfit === 'number' && Number.isFinite(externalDraft.takeProfit)
        ? String(externalDraft.takeProfit)
        : ''
    );
    setAutoRiskPreset('off');
    setTicketError(null);
    setTicketNotice('Applied calculator stake & SL/TP.');
  }, [externalDraft?.key]);

  const [editingTradeId, setEditingTradeId] = useState<string | null>(null);
  const [editSlInput, setEditSlInput] = useState('');
  const [editTpInput, setEditTpInput] = useState('');
  const [savingTradeLimits, setSavingTradeLimits] = useState(false);
  const [tradeEditError, setTradeEditError] = useState<string | null>(null);

  const [ledgerTab, setLedgerTab] = useState<
    'open' | 'partner' | 'profits' | 'deposit' | 'withdraw' | 'closed' | 'wallet'
  >('open');
  const [ledgerCollapsed, setLedgerCollapsed] = useState(false);

  // Send Funds & Add Profit to Pot + Unanimous Pot Withdrawal states
  const [sendAmount, setSendAmount] = useState('25');
  const [sendNote, setSendNote] = useState('');
  const [sendingFunds, setSendingFunds] = useState(false);

  const [potAmount, setPotAmount] = useState('10');
  const [potFromProfitOnly, setPotFromProfitOnly] = useState(true);
  const [addingPot, setAddingPot] = useState(false);
  const [withdrawAmountInput, setWithdrawAmountInput] = useState('');
  const [withdrawMode, setWithdrawMode] = useState<PotWithdrawMode>('split_even');
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [walletNotice, setWalletNotice] = useState<string | null>(null);
  const [walletError, setWalletError] = useState<string | null>(null);

  // Cashier Deposit & Withdraw states (Debit, Credit, Bitcoin, SPEI)
  const [depositMethod, setDepositMethod] = useState<PaymentRailMethod>('debit_card');
  const [depositAmount, setDepositAmount] = useState('500');
  const [depositCardLast4, setDepositCardLast4] = useState('4242');
  const [depositHolderName, setDepositHolderName] = useState('');
  const [depositRefNote, setDepositRefNote] = useState('');
  const [depositingFunds, setDepositingFunds] = useState(false);

  const [cashierWithdrawMethod, setCashierWithdrawMethod] = useState<PaymentRailMethod>('debit_card');
  const [cashierWithdrawAmount, setCashierWithdrawAmount] = useState('250');
  const [withdrawCardLast4, setWithdrawCardLast4] = useState('4242');
  const [withdrawBtcAddress, setWithdrawBtcAddress] = useState('');
  const [withdrawSpeiClabe, setWithdrawSpeiClabe] = useState('');
  const [withdrawBeneficiary, setWithdrawBeneficiary] = useState('');
  const [withdrawingFunds, setWithdrawingFunds] = useState(false);
  const [cashierCorridor, setCashierCorridor] = useState<'us_mx' | 'mx_us' | 'domestic'>('us_mx');
  const [cashierRailMode, setCashierRailMode] = useState<'demo' | 'live'>('demo');
  const [cashierComplianceAck, setCashierComplianceAck] = useState(true);
  const [cashierNotice, setCashierNotice] = useState<string | null>(null);
  const [cashierError, setCashierError] = useState<string | null>(null);

  const activeInstrument =
    instruments.find((i) => i.id === selectedSymbol) ?? instruments[0];

  const getQuote = (symbolId: string, fallback: number) => {
    const inst = instruments.find((i) => i.id === symbolId);
    const p = prices[symbolId] ?? fallback;
    const q = quotes[symbolId];
    const bid = q?.bid ?? p;
    const ask = q?.ask ?? bid + (inst?.spread ?? 0.35);
    return { bid, ask, decimals: inst?.decimals ?? 2 };
  };

  const { bid: activeBid, ask: activeAsk } = getQuote(
    activeInstrument.id,
    activeInstrument.basePrice
  );
  const prevPrice = prevPrices[activeInstrument.id] ?? activeBid;
  const priceDir = activeBid > prevPrice ? 'up' : activeBid < prevPrice ? 'down' : 'flat';
  const activeSeries = candles[activeInstrument.id] ?? [];
  const hoveredCandle =
    hoverIndex !== null && activeSeries[hoverIndex]
      ? activeSeries[hoverIndex]
      : activeSeries[activeSeries.length - 1] ?? null;

  const ownOpen = useMemo(() => ownTrades.filter((t) => t.status === 'open'), [ownTrades]);
  const ownClosed = useMemo(() => ownTrades.filter((t) => t.status === 'closed'), [ownTrades]);
  const partnerOpen = useMemo(
    () => partnerTrades.filter((t) => t.status === 'open'),
    [partnerTrades]
  );

  const totalFloatingPnl = useMemo(() => {
    return ownOpen.reduce((sum, t) => {
      const { bid, ask } = getQuote(t.symbol, t.entryPrice);
      return sum + computeTradeFloatingPnl(t, bid, ask);
    }, 0);
  }, [ownOpen, prices, quotes, instruments]);

  const partnerFloatingPnl = useMemo(() => {
    return partnerOpen.reduce((sum, t) => {
      const { bid, ask } = getQuote(t.symbol, t.entryPrice);
      return sum + computeTradeFloatingPnl(t, bid, ask);
    }, 0);
  }, [partnerOpen, prices, quotes, instruments]);

  const ownNetClosedPnl = useMemo(
    () => ownClosed.reduce((sum, t) => sum + (t.pnl ?? 0), 0),
    [ownClosed]
  );

  const partnerClosedNetPnl = useMemo(
    () =>
      partnerTrades
        .filter((t) => t.status === 'closed')
        .reduce((sum, t) => sum + (t.pnl ?? 0), 0),
    [partnerTrades]
  );

  const marginUsed = useMemo(() => ownOpen.reduce((sum, t) => sum + t.stake, 0), [ownOpen]);
  const equity = balance + totalFloatingPnl;
  const freeMargin = Math.max(0, equity - marginUsed);

  const riseFallStats = useMemo(() => {
    if (activeSeries.length === 0) {
      return {
        isRise: true,
        delta: 0,
        pct: 0,
        riseCount: 0,
        fallCount: 0,
        risePct: 50,
        baseline: activeBid,
      };
    }
    const last = activeSeries[activeSeries.length - 1];
    const prev = activeSeries.length > 1 ? activeSeries[activeSeries.length - 2] : last;
    const baseline = prev.close;
    const delta = last.close - baseline;
    const pct = baseline > 0 ? (delta / baseline) * 100 : 0;
    const windowCandles = activeSeries.slice(-24);
    let riseCount = 0;
    let fallCount = 0;
    windowCandles.forEach((c) => {
      if (c.close >= c.open) riseCount += 1;
      else fallCount += 1;
    });
    const total = Math.max(1, riseCount + fallCount);
    return {
      isRise: delta >= 0,
      delta,
      pct,
      riseCount,
      fallCount,
      risePct: Math.round((riseCount / total) * 100),
      baseline,
    };
  }, [activeSeries, activeBid]);

  const chartMinMax = useMemo(() => {
    if (activeSeries.length === 0) return { min: activeBid - 5, max: activeBid + 5 };
    let min = Infinity;
    let max = -Infinity;
    activeSeries.forEach((c) => {
      if (c.low < min) min = c.low;
      if (c.high > max) max = c.high;
    });
    if (activeBid < min) min = activeBid;
    if (activeBid > max) max = activeBid;
    ownOpen
      .filter((t) => t.symbol === activeInstrument.id)
      .forEach((t) => {
        if (t.entryPrice < min) min = t.entryPrice;
        if (t.entryPrice > max) max = t.entryPrice;
        if (t.stopLoss !== undefined && Math.abs(t.stopLoss - activeBid) / activeBid < 0.04) {
          if (t.stopLoss < min) min = t.stopLoss;
          if (t.stopLoss > max) max = t.stopLoss;
        }
        if (t.takeProfit !== undefined && Math.abs(t.takeProfit - activeBid) / activeBid < 0.04) {
          if (t.takeProfit < min) min = t.takeProfit;
          if (t.takeProfit > max) max = t.takeProfit;
        }
      });
    if (showPartnerOverlay) {
      partnerOpen
        .filter((t) => t.symbol === activeInstrument.id)
        .forEach((t) => {
          if (t.entryPrice < min) min = t.entryPrice;
          if (t.entryPrice > max) max = t.entryPrice;
        });
    }
    const pad = Math.max(0.2, (max - min) * 0.14);
    return { min: min - pad, max: max + pad };
  }, [activeSeries, activeBid, ownOpen, partnerOpen, showPartnerOverlay, activeInstrument.id]);

  const toY = (price: number) => {
    const range = Math.max(0.0001, chartMinMax.max - chartMinMax.min);
    return 18 + (1 - (price - chartMinMax.min) / range) * 168;
  };

  const handleOrder = async (side: DemoTradeSide) => {
    if (!interactive || !onPlaceTrade) return;
    setTicketError(null);
    setTicketNotice(null);

    const stake = Number(stakeInput);
    if (!Number.isFinite(stake) || stake <= 0) {
      setTicketError('Enter a valid stake greater than 0.');
      return;
    }
    if (stake > freeMargin && marginUsed > 0) {
      setTicketError('Insufficient free margin.');
      return;
    }
    if (stake > balance && ownOpen.length === 0) {
      setTicketError('Stake exceeds your balance.');
      return;
    }

    const entry = side === 'buy' ? activeAsk : activeBid;
    let sl = stopLossInput ? Number(stopLossInput) : undefined;
    let tp = takeProfitInput ? Number(takeProfitInput) : undefined;

    if (sl === undefined && tp === undefined && autoRiskPreset !== 'off') {
      const presetMap = {
        '2_4': { slLoss: -2, tpGain: 4 },
        '5_10': { slLoss: -5, tpGain: 10 },
        '10_25': { slLoss: -10, tpGain: 25 },
      } as const;
      const chosen = presetMap[autoRiskPreset];
      sl = computePriceForTargetPnl(entry, side, stake, chosen.slLoss, activeInstrument.decimals);
      tp = computePriceForTargetPnl(entry, side, stake, chosen.tpGain, activeInstrument.decimals);
    }

    if (sl !== undefined && (!Number.isFinite(sl) || sl <= 0)) {
      setTicketError('Stop loss must be positive.');
      return;
    }
    if (tp !== undefined && (!Number.isFinite(tp) || tp <= 0)) {
      setTicketError('Take profit must be positive.');
      return;
    }
    if (sl !== undefined) {
      if (side === 'buy' && sl >= entry) {
        setTicketError(`For BUY, Stop Loss must be below ${entry.toFixed(activeInstrument.decimals)}.`);
        return;
      }
      if (side === 'sell' && sl <= entry) {
        setTicketError(`For SELL, Stop Loss must be above ${entry.toFixed(activeInstrument.decimals)}.`);
        return;
      }
    }
    if (tp !== undefined) {
      if (side === 'buy' && tp <= entry) {
        setTicketError(`For BUY, Take Profit must be above ${entry.toFixed(activeInstrument.decimals)}.`);
        return;
      }
      if (side === 'sell' && tp >= entry) {
        setTicketError(`For SELL, Take Profit must be below ${entry.toFixed(activeInstrument.decimals)}.`);
        return;
      }
    }

    setPlacingSide(side);
    try {
      await onPlaceTrade({
        symbol: activeInstrument.id,
        symbolName: activeInstrument.name,
        side,
        stake,
        stopLoss: sl,
        takeProfit: tp,
      });
      const limitTag =
        sl !== undefined || tp !== undefined
          ? ` (${sl ? `SL ${sl.toFixed(activeInstrument.decimals)}` : ''}${sl && tp ? ' / ' : ''}${tp ? `TP ${tp.toFixed(activeInstrument.decimals)}` : ''})`
          : '';
      setTicketNotice(
        `${side.toUpperCase()} ${activeInstrument.name} · ${stake} ${currency} @ ${entry.toFixed(activeInstrument.decimals)}${limitTag}`
      );
      setLedgerTab('open');
    } catch (err) {
      setTicketError(err instanceof Error ? err.message : 'Unable to place order.');
    } finally {
      setPlacingSide(null);
    }
  };

  const handleClose = async (trade: UnifiedTradeRow) => {
    if (!interactive || !onCloseTrade) return;
    const { bid, ask, decimals } = getQuote(trade.symbol, trade.entryPrice);
    const closePrice = Number((trade.side === 'buy' ? bid : ask).toFixed(decimals));
    const pnl = computeTradeFloatingPnl(trade, bid, ask);

    setClosingTradeId(trade.id);
    try {
      await onCloseTrade(trade, closePrice, pnl);
    } finally {
      setClosingTradeId(null);
    }
  };

  const openTradeLimitsEditor = (trade: UnifiedTradeRow) => {
    const inst = instruments.find((i) => i.id === trade.symbol);
    const decimals = inst?.decimals ?? 2;
    setEditingTradeId(trade.id);
    setEditSlInput(trade.stopLoss !== undefined ? trade.stopLoss.toFixed(decimals) : '');
    setEditTpInput(trade.takeProfit !== undefined ? trade.takeProfit.toFixed(decimals) : '');
    setTradeEditError(null);
  };

  const handleSaveTradeLimits = async (trade: UnifiedTradeRow) => {
    if (!onUpdateTradeLimits) return;
    setTradeEditError(null);
    const inst = instruments.find((i) => i.id === trade.symbol);
    const decimals = inst?.decimals ?? 2;
    const sl = editSlInput.trim() ? Number(editSlInput) : undefined;
    const tp = editTpInput.trim() ? Number(editTpInput) : undefined;

    if (sl !== undefined && (!Number.isFinite(sl) || sl <= 0)) {
      setTradeEditError('Stop Loss must be greater than 0.');
      return;
    }
    if (tp !== undefined && (!Number.isFinite(tp) || tp <= 0)) {
      setTradeEditError('Take Profit must be greater than 0.');
      return;
    }
    if (sl !== undefined) {
      if (trade.side === 'buy' && sl >= trade.entryPrice) {
        setTradeEditError(`BUY Stop Loss must be below ${trade.entryPrice.toFixed(decimals)}.`);
        return;
      }
      if (trade.side === 'sell' && sl <= trade.entryPrice) {
        setTradeEditError(`SELL Stop Loss must be above ${trade.entryPrice.toFixed(decimals)}.`);
        return;
      }
    }
    if (tp !== undefined) {
      if (trade.side === 'buy' && tp <= trade.entryPrice) {
        setTradeEditError(`BUY Take Profit must be above ${trade.entryPrice.toFixed(decimals)}.`);
        return;
      }
      if (trade.side === 'sell' && tp >= trade.entryPrice) {
        setTradeEditError(`SELL Take Profit must be below ${trade.entryPrice.toFixed(decimals)}.`);
        return;
      }
    }

    setSavingTradeLimits(true);
    try {
      await onUpdateTradeLimits(trade, sl, tp);
      setEditingTradeId(null);
    } catch (err) {
      setTradeEditError(err instanceof Error ? err.message : 'Unable to save SL/TP.');
    } finally {
      setSavingTradeLimits(false);
    }
  };

  const handleSendFundsSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSendFunds || !partnerMember) return;
    setWalletError(null);
    setWalletNotice(null);
    const amt = Number(sendAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setWalletError('Enter a valid amount greater than 0.');
      return;
    }
    setSendingFunds(true);
    try {
      await onSendFunds(partnerMember.userId, partnerMember.displayName, amt, sendNote);
      setWalletNotice(`Sent ${formatMoney(amt, currency)} to ${partnerMember.displayName}.`);
      setSendNote('');
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : 'Unable to send funds.');
    } finally {
      setSendingFunds(false);
    }
  };

  const handleAddToPotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onContributeToPot) return;
    setWalletError(null);
    setWalletNotice(null);
    const amt = Number(potAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setWalletError('Enter a valid pot contribution.');
      return;
    }
    setAddingPot(true);
    try {
      await onContributeToPot(amt, potFromProfitOnly, 'Profit share contribution');
      setWalletNotice(`Added ${formatMoney(amt, currency)} to Shared Pot.`);
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : 'Unable to add to pot.');
    } finally {
      setAddingPot(false);
    }
  };

  const applyProfitPercentage = (pct: number) => {
    const base = realizedProfit > 0 ? realizedProfit : 0;
    const computed = Number(((base * pct) / 100).toFixed(2));
    setPotFromProfitOnly(true);
    setPotAmount(computed > 0 ? String(computed) : '0');
  };

  const handleRequestWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onRequestPotWithdraw) return;
    setWalletError(null);
    setWalletNotice(null);
    const fallbackFull = Number(potBalance.toFixed(2));
    const amt = withdrawAmountInput.trim() ? Number(withdrawAmountInput) : fallbackFull;
    if (!Number.isFinite(amt) || amt <= 0) {
      setWalletError('Enter a valid withdrawal amount greater than 0.');
      return;
    }
    setWithdrawBusy(true);
    try {
      await onRequestPotWithdraw(amt, withdrawMode);
      setWithdrawAmountInput('');
      setWalletNotice(`Proposed withdrawing ${formatMoney(amt, currency)}. Waiting for partner agreement.`);
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : 'Unable to propose withdrawal.');
    } finally {
      setWithdrawBusy(false);
    }
  };

  const handleApproveWithdrawClick = async () => {
    if (!onApprovePotWithdraw) return;
    setWalletError(null);
    setWalletNotice(null);
    setWithdrawBusy(true);
    try {
      await onApprovePotWithdraw();
      setWalletNotice('Agreed & released Shared Pot funds.');
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : 'Unable to approve withdrawal.');
    } finally {
      setWithdrawBusy(false);
    }
  };

  const handleCancelWithdrawClick = async () => {
    if (!onCancelPotWithdraw) return;
    setWalletError(null);
    setWalletNotice(null);
    setWithdrawBusy(true);
    try {
      await onCancelPotWithdraw();
      setWalletNotice('Shared Pot withdrawal proposal cleared.');
    } catch (err) {
      setWalletError(err instanceof Error ? err.message : 'Unable to cancel proposal.');
    } finally {
      setWithdrawBusy(false);
    }
  };

  const handleCashierDepositSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onDepositFunds) return;
    setCashierError(null);
    setCashierNotice(null);

    const amt = Number(depositAmount);
    if (!Number.isFinite(amt) || amt <= 0 || amt > 1000000) {
      setCashierError('Enter a deposit amount between 0.01 and 1,000,000.');
      return;
    }
    if (!cashierComplianceAck) {
      setCashierError('Confirm the US–Mexico demo simulation & AML disclosure first.');
      return;
    }
    const travelRuleThreshold = currency === 'MXN' ? 50000 : 3000;
    if (amt >= travelRuleThreshold && !depositHolderName.trim() && !depositRefNote.trim()) {
      setCashierError(
        `Transfers ≥ ${travelRuleThreshold.toLocaleString()} ${currency} require a full sender name/reference (BSA & CNBV Travel Rule check).`
      );
      return;
    }

    const corridorTag =
      cashierCorridor === 'us_mx'
        ? 'US→MX'
        : cashierCorridor === 'mx_us'
        ? 'MX→US'
        : 'Local';

    let refText = depositRefNote.trim();
    let cleanLast4 = '';
    if (depositMethod === 'debit_card' || depositMethod === 'credit_card') {
      cleanLast4 = depositCardLast4.replace(/\D/g, '').slice(0, 4);
      if (cleanLast4.length !== 4) {
        setCashierError('Enter the last 4 digits of the card.');
        return;
      }
      const holder = depositHolderName.trim() || traderName;
      refText = `${corridorTag} · ••••${cleanLast4} · ${holder}`;
    } else if (depositMethod === 'bitcoin') {
      const btcEst = (amt / getBtcRate(currency)).toFixed(6);
      refText = refText ? `${corridorTag} · ${btcEst} BTC · ${refText}` : `${corridorTag} · ${btcEst} BTC`;
    } else if (depositMethod === 'spei') {
      refText = refText ? `${corridorTag} · CLABE 012180...3648 · ${refText}` : `${corridorTag} · CLABE 012180...3648`;
    }

    setDepositingFunds(true);
    try {
      await onDepositFunds(amt, depositMethod, refText, {
        railMode: cashierRailMode,
        corridor: cashierCorridor,
        partyName: depositHolderName.trim() || depositRefNote.trim() || traderName,
        cardLast4: cleanLast4 || undefined,
      });
      setCashierNotice(
        `${cashierRailMode === 'live' ? 'Live' : 'Demo'} ${corridorTag} deposit recorded: ${formatMoney(amt, currency)} via ${getMethodLabel(depositMethod)}.`
      );
      setDepositRefNote('');
    } catch (err) {
      setCashierError(err instanceof Error ? err.message : 'Unable to complete deposit.');
    } finally {
      setDepositingFunds(false);
    }
  };

  const handleCashierWithdrawSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onWithdrawFunds) return;
    setCashierError(null);
    setCashierNotice(null);

    const amt = Number(cashierWithdrawAmount);
    if (!Number.isFinite(amt) || amt <= 0 || amt > 1000000) {
      setCashierError('Enter a withdrawal amount between 0.01 and 1,000,000.');
      return;
    }
    if (amt > balance) {
      setCashierError('Withdrawal exceeds available wallet balance.');
      return;
    }
    if (!cashierComplianceAck) {
      setCashierError('Confirm the US–Mexico Reg E & AML disclosure first.');
      return;
    }
    const travelRuleThreshold = currency === 'MXN' ? 50000 : 3000;
    if (amt >= travelRuleThreshold && !withdrawBeneficiary.trim()) {
      setCashierError(
        `Withdrawals ≥ ${travelRuleThreshold.toLocaleString()} ${currency} require a beneficiary full name (BSA & LFPIORPI Travel Rule check).`
      );
      return;
    }

    const corridorTag =
      cashierCorridor === 'us_mx'
        ? 'US→MX'
        : cashierCorridor === 'mx_us'
        ? 'MX→US'
        : 'Local';

    let destText = '';
    let cleanLast4 = '';
    let cleanClabe = '';
    let cleanBtc = '';
    if (cashierWithdrawMethod === 'debit_card' || cashierWithdrawMethod === 'credit_card') {
      cleanLast4 = withdrawCardLast4.replace(/\D/g, '').slice(0, 4);
      if (cleanLast4.length !== 4) {
        setCashierError('Enter the 4-digit card ending to withdraw to.');
        return;
      }
      const holder = withdrawBeneficiary.trim() || traderName;
      destText = `${corridorTag} · ••••${cleanLast4} · ${holder}`;
    } else if (cashierWithdrawMethod === 'bitcoin') {
      cleanBtc = withdrawBtcAddress.trim();
      if (!/^(bc1|[13])[a-zA-Z0-9]{12,62}$/.test(cleanBtc)) {
        setCashierError('Enter a valid Bitcoin address (bc1..., 1..., or 3...).');
        return;
      }
      destText = `${corridorTag} · ${cleanBtc.slice(0, 8)}...${cleanBtc.slice(-6)}`;
    } else if (cashierWithdrawMethod === 'spei') {
      const clabeCheck = validateBanxicoClabe(withdrawSpeiClabe);
      if (!clabeCheck.valid) {
        setCashierError(clabeCheck.reason || 'Enter a valid 18-digit Banxico SPEI CLABE.');
        return;
      }
      cleanClabe = clabeCheck.clean;
      const ben = withdrawBeneficiary.trim() || traderName;
      destText = `${corridorTag} · CLABE ${cleanClabe.slice(0, 4)}...${cleanClabe.slice(-4)} · ${ben}`;
    }

    setWithdrawingFunds(true);
    try {
      await onWithdrawFunds(amt, cashierWithdrawMethod, destText, {
        railMode: cashierRailMode,
        corridor: cashierCorridor,
        partyName: withdrawBeneficiary.trim() || traderName,
        cardLast4: cleanLast4 || undefined,
        clabe: cleanClabe || undefined,
        btcAddress: cleanBtc || undefined,
      });
      setCashierNotice(
        `${cashierRailMode === 'live' ? 'Live' : 'Demo'} ${corridorTag} withdrawal recorded: ${formatMoney(amt, currency)} via ${getMethodLabel(cashierWithdrawMethod)}.`
      );
    } catch (err) {
      setCashierError(err instanceof Error ? err.message : 'Unable to complete withdrawal.');
    } finally {
      setWithdrawingFunds(false);
    }
  };

  return (
    <section
      aria-label={`${roleLabel}: ${traderName}`}
      className="flex flex-col min-h-0 bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded-md overflow-hidden"
    >
      {/* Trader Account Header Bar */}
      <div className="px-3 py-2 bg-slate-50/80 dark:bg-[#202933] border-b border-slate-200 dark:border-[#2b3543] flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-600 dark:text-blue-400 whitespace-nowrap">
            {roleLabel}
          </span>
          <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate max-w-[140px]">
            {traderName}
          </span>
          {isLiveRemoteMirrored && (
            <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
              Live Synced
            </span>
          )}
          {canSignOutFriend && onSignOutFriend && (
            <button
              type="button"
              onClick={onSignOutFriend}
              title="Sign out friend from right terminal"
              className="inline-flex items-center gap-1 px-1.5 py-0.5 text-[11px] text-slate-500 hover:text-red-500 rounded"
            >
              <LogOut className="w-3 h-3" />
              <span>Switch Friend</span>
            </button>
          )}
          {onConnectAction && connectActionLabel && (
            <button
              type="button"
              onClick={onConnectAction}
              className="inline-flex items-center gap-1 px-2 py-0.5 text-[11px] font-medium text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-[#192436] border border-blue-200 dark:border-blue-800 hover:bg-blue-100 dark:hover:bg-[#1f2e45] rounded transition-colors whitespace-nowrap"
            >
              <Users className="w-3 h-3" />
              <span>{connectActionLabel}</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
          <span className="whitespace-nowrap">
            Bal <strong className="text-slate-900 dark:text-slate-100">{formatMoney(balance, currency)}</strong>
          </span>
          <span className="whitespace-nowrap">
            Eq <strong className="text-slate-900 dark:text-slate-100">{formatMoney(equity, currency)}</strong>
          </span>
          <span className={`whitespace-nowrap ${totalFloatingPnl >= 0 ? 'text-emerald-500' : 'text-red-500'}`}>
            P&amp;L {totalFloatingPnl >= 0 ? '+' : ''}
            {totalFloatingPnl.toFixed(2)}
          </span>
          <span className="whitespace-nowrap text-amber-600 dark:text-amber-400">
            Profits {realizedProfit.toFixed(2)}
          </span>
          {interactive && onResetBalance && (
            <button
              type="button"
              onClick={onResetBalance}
              title="Reset balance to 10,000 MXN"
              className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100 font-sans"
            >
              <RotateCcw className="w-3 h-3" />
            </button>
          )}
        </div>
      </div>

      {/* Instrument & Chart Controls Toolbar */}
      <div className="px-3 py-1.5 border-b border-slate-200 dark:border-[#2b3543] flex flex-wrap items-center justify-between gap-2 bg-white dark:bg-[#151e29]">
        <div className="flex items-center gap-2 min-w-0">
          <select
            aria-label={`${roleLabel} symbol selector`}
            value={activeInstrument.id}
            onChange={(e) => {
              setHoverIndex(null);
              onSelectSymbol(e.target.value);
            }}
            className="px-2 py-1 text-xs font-semibold bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100 max-w-[175px]"
          >
            {instruments.map((inst) => (
              <option key={inst.id} value={inst.id}>
                {inst.name} ({inst.derivSymbol})
              </option>
            ))}
          </select>

          <span
            className={`text-xs font-mono tabular-nums whitespace-nowrap ${
              priceDir === 'up'
                ? 'text-emerald-500'
                : priceDir === 'down'
                ? 'text-red-500'
                : 'text-slate-700 dark:text-slate-300'
            }`}
          >
            {activeBid.toFixed(activeInstrument.decimals)} /{' '}
            {activeAsk.toFixed(activeInstrument.decimals)}
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded">
            {TIMEFRAMES.map((tf) => (
              <button
                key={tf.granularity}
                type="button"
                onClick={() => onChangeGranularity(tf.granularity)}
                className={`px-1.5 py-0.5 text-[11px] font-mono rounded-xs ${
                  granularity === tf.granularity
                    ? 'bg-white dark:bg-[#262f3f] text-slate-900 dark:text-slate-100'
                    : 'text-slate-500 dark:text-slate-400'
                }`}
              >
                {tf.label}
              </button>
            ))}
          </div>

          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded">
            <button
              type="button"
              onClick={() => setChartType('candles')}
              className={`px-1.5 py-0.5 text-[11px] font-medium rounded-xs ${
                chartType === 'candles'
                  ? 'bg-white dark:bg-[#262f3f] text-slate-900 dark:text-slate-100'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Candles
            </button>
            <button
              type="button"
              onClick={() => setChartType('both')}
              className={`px-1.5 py-0.5 text-[11px] font-medium rounded-xs ${
                chartType === 'both'
                  ? 'bg-white dark:bg-[#262f3f] text-slate-900 dark:text-slate-100'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Both
            </button>
            <button
              type="button"
              onClick={() => setChartType('line')}
              className={`px-1.5 py-0.5 text-[11px] font-medium rounded-xs ${
                chartType === 'line'
                  ? 'bg-white dark:bg-[#262f3f] text-slate-900 dark:text-slate-100'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              Area
            </button>
          </div>

          <button
            type="button"
            onClick={() => setShowPartnerOverlay((p) => !p)}
            title="Show partner's open Buy/Sell entry lines on chart"
            className={`px-2 py-0.5 text-[11px] font-medium border rounded ${
              showPartnerOverlay
                ? 'bg-blue-50 dark:bg-[#192436] border-blue-200 dark:border-blue-800 text-blue-700 dark:text-blue-400'
                : 'bg-white dark:bg-[#202933] border-slate-200 dark:border-[#2b3543] text-slate-500 dark:text-slate-400'
            }`}
          >
            Partner Lines
          </button>

          <button
            type="button"
            onClick={onToggleFeedPaused}
            aria-label={feedPaused ? 'Resume price feed' : 'Pause price feed'}
            className="p-1 bg-white dark:bg-[#202933] border border-slate-200 dark:border-[#2b3543] text-slate-600 dark:text-slate-300 rounded hover:bg-slate-50 dark:hover:bg-[#262f3f]"
          >
            {feedPaused ? <Play className="w-3 h-3" /> : <Pause className="w-3 h-3" />}
          </button>
        </div>
      </div>

      {/* Main Split Interior: Chart + Order Ticket */}
      <div className="flex-1 min-h-0 flex flex-col md:flex-row overflow-hidden">
        {/* Chart Area */}
        <div className="flex-1 min-w-0 min-h-[205px] p-2.5 flex flex-col justify-between bg-slate-50/40 dark:bg-[#0f1720]">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-1 text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              {hoveredCandle ? (
                <div className="flex flex-wrap items-center gap-2.5">
                  <span className="text-slate-700 dark:text-slate-200 font-semibold">
                    {formatCandleTime(hoveredCandle.epoch, granularity < 60)}
                  </span>
                  <span>O {hoveredCandle.open.toFixed(activeInstrument.decimals)}</span>
                  <span>H {hoveredCandle.high.toFixed(activeInstrument.decimals)}</span>
                  <span>L {hoveredCandle.low.toFixed(activeInstrument.decimals)}</span>
                  <span
                    className={
                      hoveredCandle.close >= hoveredCandle.open
                        ? 'text-emerald-500'
                        : 'text-red-500'
                    }
                  >
                    C {hoveredCandle.close.toFixed(activeInstrument.decimals)}
                  </span>
                </div>
              ) : (
                <span className="truncate">{activeInstrument.name}</span>
              )}
              <span
                className={`font-sans text-[11px] whitespace-nowrap ${
                  feedMode === 'live'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {feedMode === 'live'
                  ? 'Deriv Live'
                  : feedMode === 'connecting'
                  ? 'Connecting'
                  : 'Simulated'}
              </span>
              <span
                className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold whitespace-nowrap ${
                  riseFallStats.isRise
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : 'bg-red-500/15 text-red-600 dark:text-red-400'
                }`}
                title={`Last 24 intervals: ${riseFallStats.riseCount} Rise / ${riseFallStats.fallCount} Fall`}
              >
                <span>{riseFallStats.isRise ? 'RISE ▲' : 'FALL ▼'}</span>
                <span>
                  {riseFallStats.delta >= 0 ? '+' : ''}
                  {riseFallStats.delta.toFixed(activeInstrument.decimals)}
                </span>
                <span className="opacity-80 font-sans">
                  ({riseFallStats.risePct}% R)
                </span>
              </span>
            </div>

            {/* One-Click Quick Sell / Buy Bar */}
            <div className="flex items-center gap-1.5 shrink-0 font-sans">
              <button
                type="button"
                disabled={interactive && placingSide !== null}
                onClick={() => {
                  if (interactive) {
                    void handleOrder('sell');
                  } else if (onConnectAction) {
                    onConnectAction();
                  }
                }}
                title={
                  interactive
                    ? `Fall / Sell ${activeInstrument.name} (${stakeInput} ${currency})`
                    : 'Sign in locally on this pane to place Fall / Sell orders'
                }
                className={`px-2 py-0.5 rounded-[3px] text-[11px] font-semibold text-white inline-flex items-center gap-1.5 transition-colors ${
                  interactive
                    ? 'bg-[#ea4c4c] hover:bg-[#f45959] active:bg-[#f54b4b] disabled:opacity-60'
                    : 'bg-[#ea4c4c]/70 hover:bg-[#ea4c4c]'
                }`}
              >
                <TrendingDown className="w-3 h-3" />
                <span>{placingSide === 'sell' ? '...' : 'Sell · Fall'}</span>
                <span className="font-mono tabular-nums text-[10px] opacity-95">
                  {activeBid.toFixed(activeInstrument.decimals)}
                </span>
              </button>

              <button
                type="button"
                disabled={interactive && placingSide !== null}
                onClick={() => {
                  if (interactive) {
                    void handleOrder('buy');
                  } else if (onConnectAction) {
                    onConnectAction();
                  }
                }}
                title={
                  interactive
                    ? `Rise / Buy ${activeInstrument.name} (${stakeInput} ${currency})`
                    : 'Sign in locally on this pane to place Rise / Buy orders'
                }
                className={`px-2 py-0.5 rounded-[3px] text-[11px] font-semibold text-white inline-flex items-center gap-1.5 transition-colors ${
                  interactive
                    ? 'bg-[#3183ff] hover:bg-[#4b93ff] active:bg-[#2e79eb] disabled:opacity-60'
                    : 'bg-[#3183ff]/70 hover:bg-[#3183ff]'
                }`}
              >
                <TrendingUp className="w-3 h-3" />
                <span>{placingSide === 'buy' ? '...' : 'Buy · Rise'}</span>
                <span className="font-mono tabular-nums text-[10px] opacity-95">
                  {activeAsk.toFixed(activeInstrument.decimals)}
                </span>
              </button>
            </div>
          </div>

          <svg
            viewBox="0 0 640 212"
            className="w-full flex-1 min-h-[170px]"
            role="img"
            aria-label={`${traderName} ${activeInstrument.name} chart`}
            onMouseLeave={() => setHoverIndex(null)}
          >
            {[0, 0.25, 0.5, 0.75, 1].map((r) => {
              const y = 18 + r * 168;
              const val = chartMinMax.max - r * (chartMinMax.max - chartMinMax.min);
              return (
                <g key={r}>
                  <line
                    x1={0}
                    x2={560}
                    y1={y}
                    y2={y}
                    className="stroke-slate-200 dark:stroke-[#2b3543]"
                    strokeDasharray="3 3"
                    strokeWidth={1}
                  />
                  <text
                    x={566}
                    y={y + 3}
                    className="fill-slate-500 dark:fill-slate-400 text-[10px] font-mono"
                  >
                    {val.toFixed(activeInstrument.decimals)}
                  </text>
                </g>
              );
            })}

            {/* Own Open Positions + Automatic SL / TP Price Lines */}
            {ownOpen
              .filter((t) => t.symbol === activeInstrument.id)
              .map((t) => {
                const y = toY(t.entryPrice);
                const stroke = t.side === 'buy' ? '#10B981' : '#EF4444';
                return (
                  <g key={t.id}>
                    <line
                      x1={0}
                      x2={560}
                      y1={y}
                      y2={y}
                      stroke={stroke}
                      strokeDasharray="4 2"
                      strokeWidth={1.2}
                    />
                    <text x={6} y={Math.max(12, y - 4)} fill={stroke} className="text-[10px] font-mono">
                      {t.side.toUpperCase()} {t.stake} {t.currency} @ {t.entryPrice.toFixed(activeInstrument.decimals)}
                    </text>
                    {t.stopLoss !== undefined && (
                      <>
                        <line
                          x1={0}
                          x2={560}
                          y1={toY(t.stopLoss)}
                          y2={toY(t.stopLoss)}
                          stroke="#EF4444"
                          strokeDasharray="2 2"
                          strokeWidth={1}
                        />
                        <text
                          x={6}
                          y={Math.min(186, Math.max(12, toY(t.stopLoss) - 3))}
                          fill="#EF4444"
                          className="text-[9px] font-mono"
                        >
                          SL {t.stopLoss.toFixed(activeInstrument.decimals)}
                        </text>
                      </>
                    )}
                    {t.takeProfit !== undefined && (
                      <>
                        <line
                          x1={0}
                          x2={560}
                          y1={toY(t.takeProfit)}
                          y2={toY(t.takeProfit)}
                          stroke="#10B981"
                          strokeDasharray="2 2"
                          strokeWidth={1}
                        />
                        <text
                          x={6}
                          y={Math.min(186, Math.max(12, toY(t.takeProfit) - 3))}
                          fill="#10B981"
                          className="text-[9px] font-mono"
                        >
                          TP {t.takeProfit.toFixed(activeInstrument.decimals)}
                        </text>
                      </>
                    )}
                  </g>
                );
              })}

            {/* Partner Open Positions Overlay */}
            {showPartnerOverlay &&
              partnerOpen
                .filter((t) => t.symbol === activeInstrument.id)
                .map((t) => {
                  const y = toY(t.entryPrice);
                  const stroke = t.side === 'buy' ? '#38BDF8' : '#F59E0B';
                  return (
                    <g key={`p-${t.id}`}>
                      <line
                        x1={0}
                        x2={560}
                        y1={y}
                        y2={y}
                        stroke={stroke}
                        strokeDasharray="2 3"
                        strokeWidth={1.2}
                      />
                      <text
                        x={554}
                        y={Math.max(12, y - 4)}
                        textAnchor="end"
                        fill={stroke}
                        className="text-[10px] font-mono"
                      >
                        {t.userName}: {t.side.toUpperCase()} {t.stake} @ {t.entryPrice.toFixed(activeInstrument.decimals)}
                      </text>
                    </g>
                  );
                })}

            {/* Rise / Fall Barrier Baseline (Previous Close) */}
            {activeSeries.length > 1 && (
              <line
                x1={0}
                x2={560}
                y1={toY(riseFallStats.baseline)}
                y2={toY(riseFallStats.baseline)}
                stroke={riseFallStats.isRise ? '#36b34b' : '#ea4c4c'}
                strokeOpacity={0.45}
                strokeDasharray="2 3"
                strokeWidth={1}
              />
            )}

            {/* Live Bid Price Line */}
            <g>
              <line
                x1={0}
                x2={560}
                y1={toY(activeBid)}
                y2={toY(activeBid)}
                stroke={riseFallStats.isRise ? '#36b34b' : '#ea4c4c'}
                strokeWidth={1}
              />
              <rect
                x={564}
                y={toY(activeBid) - 8}
                width={72}
                height={16}
                rx={2}
                fill={riseFallStats.isRise ? '#16a34a' : '#dc2626'}
              />
              <text
                x={568}
                y={toY(activeBid) + 3.5}
                fill="#FFFFFF"
                className="text-[10px] font-mono font-semibold"
              >
                {activeBid.toFixed(activeInstrument.decimals)}
              </text>
            </g>

            {/* Area / Line Layer (for 'line' or 'both') */}
            {(chartType === 'line' || chartType === 'both') && activeSeries.length > 1 && (() => {
              const pts = activeSeries.map((c, idx) => {
                const step = 550 / Math.max(1, activeSeries.length);
                const x =
                  chartType === 'both'
                    ? 6 + idx * step + step * 0.475
                    : 8 + (idx / (activeSeries.length - 1)) * 544;
                return `${x},${toY(c.close)}`;
              });
              const firstX = chartType === 'both' ? 6 + (550 / Math.max(1, activeSeries.length)) * 0.475 : 8;
              const lastX =
                chartType === 'both'
                  ? 6 + (activeSeries.length - 1) * (550 / Math.max(1, activeSeries.length)) + (550 / Math.max(1, activeSeries.length)) * 0.475
                  : 552;
              const areaPts = `${firstX},186 ${pts.join(' ')} ${lastX},186`;
              return (
                <g>
                  <polygon
                    fill={riseFallStats.isRise ? '#36b34b' : '#3183ff'}
                    fillOpacity={chartType === 'both' ? 0.08 : 0.14}
                    points={areaPts}
                  />
                  <polyline
                    fill="none"
                    stroke={chartType === 'both' ? '#38BDF8' : '#3B82F6'}
                    strokeWidth={chartType === 'both' ? 1.4 : 2}
                    strokeOpacity={chartType === 'both' ? 0.85 : 1}
                    points={pts.join(' ')}
                  />
                </g>
              );
            })()}

            {/* Candlesticks Layer (for 'candles' or 'both') */}
            {chartType === 'candles' || chartType === 'both' ? (
              activeSeries.map((c, idx) => {
                const step = 550 / Math.max(1, activeSeries.length);
                const x = 6 + idx * step + step * 0.15;
                const w = Math.max(2.5, step * 0.65);
                const isUp = c.close >= c.open;
                const color = isUp ? '#36b34b' : '#ea4c4c';
                const topBody = toY(Math.max(c.open, c.close));
                const bottomBody = toY(Math.min(c.open, c.close));
                const bodyH = Math.max(2, bottomBody - topBody);
                const isLast = idx === activeSeries.length - 1;
                return (
                  <g
                    key={`${c.epoch || idx}-${idx}`}
                    onMouseEnter={() => setHoverIndex(idx)}
                    className="cursor-crosshair"
                  >
                    <rect x={6 + idx * step} y={14} width={step} height={176} fill="transparent" />
                    <line
                      x1={x + w / 2}
                      x2={x + w / 2}
                      y1={toY(c.high)}
                      y2={toY(c.low)}
                      stroke={color}
                      strokeWidth={1.1}
                    />
                    <rect x={x} y={topBody} width={w} height={bodyH} fill={color} rx={1} />
                    {isLast && (
                      <circle
                        cx={x + w / 2}
                        cy={toY(c.close)}
                        r={3.2}
                        fill={color}
                        stroke="#FFFFFF"
                        strokeWidth={1}
                      />
                    )}
                  </g>
                );
              })
            ) : (
              activeSeries.map((c, idx) => {
                const step = 550 / Math.max(1, activeSeries.length);
                const isLast = idx === activeSeries.length - 1;
                const x = activeSeries.length > 1 ? 8 + (idx / (activeSeries.length - 1)) * 544 : 8;
                return (
                  <g key={`hover-${c.epoch || idx}-${idx}`}>
                    <rect
                      x={6 + idx * step}
                      y={14}
                      width={step}
                      height={176}
                      fill="transparent"
                      className="cursor-crosshair"
                      onMouseEnter={() => setHoverIndex(idx)}
                    />
                    {isLast && (
                      <circle
                        cx={x}
                        cy={toY(c.close)}
                        r={3.5}
                        fill={riseFallStats.isRise ? '#36b34b' : '#ea4c4c'}
                        stroke="#FFFFFF"
                        strokeWidth={1.2}
                      />
                    )}
                  </g>
                );
              })
            )}

            {hoverIndex !== null &&
              hoverIndex >= 0 &&
              hoverIndex < activeSeries.length && (() => {
                const step = 550 / Math.max(1, activeSeries.length);
                const hx =
                  chartType === 'candles' || chartType === 'both'
                    ? 6 + hoverIndex * step + step * 0.475
                    : activeSeries.length > 1
                    ? 8 + (hoverIndex / (activeSeries.length - 1)) * 544
                    : 8;
                return (
                  <line
                    x1={hx}
                    x2={hx}
                    y1={14}
                    y2={190}
                    className="stroke-slate-400/50 dark:stroke-slate-500/50 pointer-events-none"
                    strokeDasharray="2 2"
                    strokeWidth={1}
                  />
                );
              })()}

            {activeSeries.length > 4 &&
              [0, 0.33, 0.66, 1].map((r) => {
                const idx = Math.min(
                  activeSeries.length - 1,
                  Math.round(r * (activeSeries.length - 1))
                );
                const x = 10 + r * 540;
                return (
                  <text
                    key={r}
                    x={x}
                    y={204}
                    textAnchor={r === 0 ? 'start' : r === 1 ? 'end' : 'middle'}
                    className="fill-slate-400 dark:fill-slate-500 text-[10px] font-mono"
                  >
                    {formatCandleTime(activeSeries[idx].epoch, granularity < 60)}
                  </text>
                );
              })}
          </svg>

          <RsiIndicatorWidget
            candles={activeSeries}
            config={rsiConfig}
            hoverIndex={hoverIndex}
            onHoverIndexChange={setHoverIndex}
            onOpenConfig={onOpenRsiConfig ?? (() => {})}
            onToggleEnabled={onToggleRsiEnabled ?? (() => {})}
            symbolName={activeInstrument.name}
          />
        </div>

        {/* Compact Order Ticket (Right edge of each terminal pane) */}
        <div className="w-full md:w-56 bg-white dark:bg-[#151e29] border-t md:border-t-0 md:border-l border-slate-200 dark:border-[#2b3543] p-3 flex flex-col justify-between gap-3 shrink-0">
          {interactive ? (
            <>
              <div className="space-y-2.5">
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label
                      htmlFor={`stake-${roleLabel}`}
                      className="text-[11px] font-medium text-slate-600 dark:text-slate-300"
                    >
                      Stake ({currency})
                    </label>
                    <span className="text-[10px] font-mono tabular-nums text-slate-400">
                      Free {freeMargin.toFixed(0)}
                    </span>
                  </div>
                  <input
                    id={`stake-${roleLabel}`}
                    type="number"
                    min="1"
                    step="1"
                    value={stakeInput}
                    onChange={(e) => setStakeInput(e.target.value)}
                    className="w-full px-2.5 py-1.5 text-xs font-mono tabular-nums bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                  />
                  <div className="mt-1.5 grid grid-cols-4 gap-1">
                    {['10', '25', '50', '100'].map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setStakeInput(preset)}
                        className={`py-0.5 text-[10px] font-mono rounded border ${
                          stakeInput === preset
                            ? 'bg-blue-600 border-blue-600 text-white'
                            : 'bg-slate-50 dark:bg-[#0f1720] border-slate-200 dark:border-[#2b3543] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5">
                  <div>
                    <label
                      htmlFor={`sl-${roleLabel}`}
                      className="block text-[10px] text-red-500 font-medium mb-0.5"
                    >
                      Auto SL
                    </label>
                    <input
                      id={`sl-${roleLabel}`}
                      type="number"
                      step="0.01"
                      value={stopLossInput}
                      onChange={(e) => {
                        setStopLossInput(e.target.value);
                        if (e.target.value) setAutoRiskPreset('off');
                      }}
                      placeholder="Price"
                      className="w-full px-2 py-1 text-[11px] font-mono bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor={`tp-${roleLabel}`}
                      className="block text-[10px] text-emerald-500 font-medium mb-0.5"
                    >
                      Auto TP
                    </label>
                    <input
                      id={`tp-${roleLabel}`}
                      type="number"
                      step="0.01"
                      value={takeProfitInput}
                      onChange={(e) => {
                        setTakeProfitInput(e.target.value);
                        if (e.target.value) setAutoRiskPreset('off');
                      }}
                      placeholder="Price"
                      className="w-full px-2 py-1 text-[11px] font-mono bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <span className="text-[10px] text-slate-500 dark:text-slate-400">
                      Auto SL/TP ({currency})
                    </span>
                    <div className="flex items-center gap-2">
                      {autoRiskPreset !== 'off' && (
                        <button
                          type="button"
                          onClick={() => setAutoRiskPreset('off')}
                          className="text-[10px] text-slate-400 hover:text-slate-200"
                        >
                          Clear
                        </button>
                      )}
                      {onOpenCalculator && (
                        <button
                          type="button"
                          onClick={() => {
                            const parsedStake = Number(stakeInput);
                            const parsedSl = stopLossInput.trim() ? Number(stopLossInput) : undefined;
                            const parsedTp = takeProfitInput.trim()
                              ? Number(takeProfitInput)
                              : undefined;
                            onOpenCalculator({
                              symbol: activeInstrument.id,
                              stake:
                                Number.isFinite(parsedStake) && parsedStake > 0 ? parsedStake : 10,
                              stopLoss:
                                parsedSl !== undefined && Number.isFinite(parsedSl) && parsedSl > 0
                                  ? parsedSl
                                  : undefined,
                              takeProfit:
                                parsedTp !== undefined && Number.isFinite(parsedTp) && parsedTp > 0
                                  ? parsedTp
                                  : undefined,
                            });
                          }}
                          title="Open in Leveraged P&L Calculator"
                          className="inline-flex items-center gap-1 text-[10px] font-medium text-blue-500 hover:text-blue-400"
                        >
                          <Calculator className="w-2.5 h-2.5" />
                          <span>Calc</span>
                        </button>
                      )}
                    </div>
                  </div>
                  <div className="grid grid-cols-3 gap-1">
                    {(
                      [
                        { id: '2_4', label: '-2 / +4' },
                        { id: '5_10', label: '-5 / +10' },
                        { id: '10_25', label: '-10 / +25' },
                      ] as const
                    ).map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => {
                          setStopLossInput('');
                          setTakeProfitInput('');
                          setAutoRiskPreset((prev) => (prev === preset.id ? 'off' : preset.id));
                        }}
                        className={`py-0.5 text-[10px] font-mono rounded border ${
                          autoRiskPreset === preset.id
                            ? 'bg-slate-900 dark:bg-slate-100 border-slate-900 dark:border-slate-100 text-white dark:text-slate-900'
                            : 'bg-slate-50 dark:bg-[#0f1720] border-slate-200 dark:border-[#2b3543] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                  <button
                    type="button"
                    disabled={placingSide !== null}
                    onClick={() => handleOrder('sell')}
                    className="py-2 px-2 bg-[#ea4c4c] hover:bg-[#f45959] active:bg-[#f54b4b] disabled:opacity-60 text-white rounded-[3px] flex flex-col items-center justify-center transition-colors"
                  >
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold">
                      <TrendingDown className="w-3 h-3" />
                      <span>{placingSide === 'sell' ? '...' : 'Sell · Fall'}</span>
                    </span>
                    <span className="text-[10px] font-mono tabular-nums opacity-90">
                      {activeBid.toFixed(activeInstrument.decimals)}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={placingSide !== null}
                    onClick={() => handleOrder('buy')}
                    className="py-2 px-2 bg-[#3183ff] hover:bg-[#4b93ff] active:bg-[#2e79eb] disabled:opacity-60 text-white rounded-[3px] flex flex-col items-center justify-center transition-colors"
                  >
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold">
                      <TrendingUp className="w-3 h-3" />
                      <span>{placingSide === 'buy' ? '...' : 'Buy · Rise'}</span>
                    </span>
                    <span className="text-[10px] font-mono tabular-nums opacity-90">
                      {activeAsk.toFixed(activeInstrument.decimals)}
                    </span>
                  </button>
                </div>

                {ticketError && (
                  <p className="text-[11px] text-red-500" role="alert">
                    {ticketError}
                  </p>
                )}
                {ticketNotice && (
                  <p className="text-[11px] text-emerald-500" role="status">
                    {ticketNotice}
                  </p>
                )}
              </div>

              <div className="pt-2 border-t border-slate-100 dark:border-[#1C2330] text-[10px] text-slate-500 dark:text-slate-400 flex items-center justify-between">
                <span>Pot Contrib</span>
                <span className="font-mono tabular-nums text-slate-700 dark:text-slate-200">
                  {formatMoney(totalContributedToPot, currency)}
                </span>
              </div>
            </>
          ) : (
            <div className="space-y-3 text-xs">
              <div className="p-2.5 bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded space-y-1">
                <p className="font-semibold text-slate-900 dark:text-slate-100">
                  Remote Live View
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {traderName} is trading live from their browser. Sign in locally on this terminal to execute orders here.
                </p>
              </div>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => onConnectAction?.()}
                  className="py-2 px-2 bg-[#ea4c4c]/75 hover:bg-[#ea4c4c] text-white rounded-[3px] flex flex-col items-center justify-center transition-colors"
                >
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold">
                    <TrendingDown className="w-3 h-3" />
                    <span>Sell</span>
                  </span>
                  <span className="text-[10px] font-mono tabular-nums opacity-90">
                    {activeBid.toFixed(activeInstrument.decimals)}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => onConnectAction?.()}
                  className="py-2 px-2 bg-[#3183ff]/75 hover:bg-[#3183ff] text-white rounded-[3px] flex flex-col items-center justify-center transition-colors"
                >
                  <span className="inline-flex items-center gap-1 text-[11px] font-semibold">
                    <TrendingUp className="w-3 h-3" />
                    <span>Buy</span>
                  </span>
                  <span className="text-[10px] font-mono tabular-nums opacity-90">
                    {activeAsk.toFixed(activeInstrument.decimals)}
                  </span>
                </button>
              </div>
              {onConnectAction && (
                <button
                  type="button"
                  onClick={onConnectAction}
                  className="w-full py-1.5 px-2 text-[11px] font-medium bg-blue-600 hover:bg-blue-700 text-white rounded transition-colors"
                >
                  {connectActionLabel || 'Sign In Friend Here'}
                </button>
              )}
              <div className="space-y-1 text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-300">
                <div className="flex justify-between">
                  <span>Open Trades</span>
                  <span>{ownOpen.length}</span>
                </div>
                <div className="flex justify-between">
                  <span>Profits</span>
                  <span className="text-amber-500">{formatMoney(realizedProfit, currency)}</span>
                </div>
                <div className="flex justify-between">
                  <span>In Shared Pot</span>
                  <span className="text-emerald-500">
                    {formatMoney(totalContributedToPot, currency)}
                  </span>
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Bottom Pane Ledger: My Trades | Partner Trades | History | Send & Pot */}
      <div className="border-t border-slate-200 dark:border-[#2b3543] bg-white dark:bg-[#151515] shrink-0">
        <div className="px-3 h-8 bg-slate-50/70 dark:bg-[#202933] border-b border-slate-200 dark:border-[#2b3543] flex items-center justify-between gap-2 overflow-x-auto">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setLedgerCollapsed((p) => !p)}
              className="p-0.5 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
              aria-label="Toggle trades ledger"
            >
              {ledgerCollapsed ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
            </button>
            {(
              [
                { id: 'open', label: `Open (${ownOpen.length})` },
                { id: 'partner', label: `Partner (${partnerOpen.length})` },
                { id: 'profits', label: 'Profits' },
                { id: 'deposit', label: 'Deposit' },
                { id: 'withdraw', label: 'Withdraw' },
                { id: 'closed', label: `History (${ownClosed.length})` },
                ...(interactive ? [{ id: 'wallet', label: 'Send & Pot' }] : []),
              ] as Array<{
                id: 'open' | 'partner' | 'profits' | 'deposit' | 'withdraw' | 'closed' | 'wallet';
                label: string;
              }>
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  setLedgerTab(tab.id);
                  setLedgerCollapsed(false);
                  setCashierError(null);
                  setCashierNotice(null);
                }}
                className={`px-2 py-0.5 text-[11px] font-medium rounded-xs whitespace-nowrap inline-flex items-center gap-1 ${
                  ledgerTab === tab.id
                    ? 'bg-white dark:bg-[#262f3f] text-slate-900 dark:text-slate-100'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                <span>{tab.label}</span>
                {tab.id === 'profits' && potWithdrawProposal && (
                  <span className="text-[9px] font-mono text-amber-500">
                    ({potWithdrawProposal.approvals.length}/{Math.max(2, roomMemberCount)})
                  </span>
                )}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3 whitespace-nowrap font-mono tabular-nums text-[11px]">
            <span className="text-amber-600 dark:text-amber-400">
              Added: {formatMoney(totalRoomPotAdded ?? Number((totalContributedToPot + (partnerMember?.totalContributedToPot ?? 0)).toFixed(2)), currency)}
            </span>
            <span className="text-slate-500 dark:text-slate-400">
              Pot: {formatMoney(potBalance, currency)}
            </span>
          </div>
        </div>

        {!ledgerCollapsed && (
          <div
            className={`${
              ledgerTab === 'profits'
                ? 'h-64'
                : ledgerTab === 'deposit' || ledgerTab === 'withdraw'
                ? 'h-60'
                : 'h-36'
            } overflow-auto`}
          >
            {ledgerTab === 'open' &&
              (ownOpen.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 px-3 text-center">
                  No open positions on this terminal.
                </div>
              ) : (
                <div>
                  {interactive && editingTradeId && (() => {
                    const target = ownOpen.find((t) => t.id === editingTradeId);
                    if (!target) return null;
                    const inst = instruments.find((i) => i.id === target.symbol);
                    const decimals = inst?.decimals ?? 2;
                    return (
                      <div className="px-3 py-1.5 bg-slate-50 dark:bg-[#202933] border-b border-slate-200 dark:border-[#2b3543] flex flex-wrap items-center gap-2 text-[11px]">
                        <span className="font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
                          {target.side.toUpperCase()} {target.symbolName} @ {target.entryPrice.toFixed(decimals)}
                        </span>
                        <label className="inline-flex items-center gap-1 text-red-500">
                          <span>SL</span>
                          <input
                            type="number"
                            step="0.01"
                            value={editSlInput}
                            onChange={(e) => setEditSlInput(e.target.value)}
                            placeholder="None"
                            aria-label="Edit stop loss"
                            className="w-20 px-1.5 py-0.5 font-mono bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                          />
                        </label>
                        <label className="inline-flex items-center gap-1 text-emerald-500">
                          <span>TP</span>
                          <input
                            type="number"
                            step="0.01"
                            value={editTpInput}
                            onChange={(e) => setEditTpInput(e.target.value)}
                            placeholder="None"
                            aria-label="Edit take profit"
                            className="w-20 px-1.5 py-0.5 font-mono bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                          />
                        </label>
                        <button
                          type="button"
                          onClick={() => {
                            const sl = computePriceForTargetPnl(target.entryPrice, target.side, target.stake, -5, decimals);
                            const tp = computePriceForTargetPnl(target.entryPrice, target.side, target.stake, 10, decimals);
                            setEditSlInput(sl.toFixed(decimals));
                            setEditTpInput(tp.toFixed(decimals));
                          }}
                          className="px-1.5 py-0.5 text-[10px] font-mono bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-slate-600 dark:text-slate-300"
                        >
                          -5/+10 {currency}
                        </button>
                        <button
                          type="button"
                          disabled={savingTradeLimits}
                          onClick={() => handleSaveTradeLimits(target)}
                          className="px-2 py-0.5 text-[10px] font-medium bg-blue-600 hover:bg-blue-700 text-white rounded disabled:opacity-50"
                        >
                          {savingTradeLimits ? 'Saving...' : 'Save'}
                        </button>
                        <button
                          type="button"
                          disabled={savingTradeLimits}
                          onClick={async () => {
                            setEditSlInput('');
                            setEditTpInput('');
                            if (onUpdateTradeLimits) {
                              setSavingTradeLimits(true);
                              try {
                                await onUpdateTradeLimits(target, undefined, undefined);
                                setEditingTradeId(null);
                              } finally {
                                setSavingTradeLimits(false);
                              }
                            }
                          }}
                          className="px-1.5 py-0.5 text-[10px] text-slate-500 hover:text-slate-200"
                        >
                          Clear
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingTradeId(null)}
                          className="text-[10px] text-slate-400 hover:text-slate-200"
                        >
                          Cancel
                        </button>
                        {tradeEditError && <span className="text-[10px] text-red-500">{tradeEditError}</span>}
                      </div>
                    );
                  })()}
                  <table className="w-full text-left border-collapse">
                    <thead className="sticky top-0 bg-slate-50 dark:bg-[#202933]">
                      <tr className="border-b border-slate-200 dark:border-[#2b3543] text-[10px] font-medium text-slate-500 dark:text-slate-400">
                        <th className="py-1.5 px-3">Symbol</th>
                        <th className="py-1.5 px-2">Side</th>
                        <th className="py-1.5 px-2">Stake</th>
                        <th className="py-1.5 px-2">Entry</th>
                        <th className="py-1.5 px-2">Auto SL / TP</th>
                        <th className="py-1.5 px-2">P&amp;L</th>
                        {interactive && <th className="py-1.5 px-3 text-right">Action</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-[#1C2330] text-[11px]">
                      {ownOpen.map((trade) => {
                        const { bid, ask, decimals } = getQuote(trade.symbol, trade.entryPrice);
                        const pnl = computeTradeFloatingPnl(trade, bid, ask);
                        return (
                          <tr
                            key={trade.id}
                            onClick={() => onSelectSymbol(trade.symbol)}
                            className="hover:bg-slate-50 dark:hover:bg-[#161D29] cursor-pointer"
                          >
                            <td className="py-1.5 px-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {trade.symbolName}
                            </td>
                            <td className="py-1.5 px-2 uppercase font-mono whitespace-nowrap">
                              <span className={trade.side === 'buy' ? 'text-emerald-500' : 'text-red-500'}>
                                {trade.side}
                              </span>
                            </td>
                            <td className="py-1.5 px-2 font-mono tabular-nums whitespace-nowrap">
                              {trade.stake.toFixed(0)} {trade.currency}
                            </td>
                            <td className="py-1.5 px-2 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                              {trade.entryPrice.toFixed(decimals)}
                            </td>
                            <td
                              className="py-1.5 px-2 font-mono tabular-nums text-[10px] whitespace-nowrap"
                              onClick={(e) => {
                                if (interactive && onUpdateTradeLimits) {
                                  e.stopPropagation();
                                  openTradeLimitsEditor(trade);
                                }
                              }}
                            >
                              <span className="text-red-500">
                                {trade.stopLoss !== undefined ? trade.stopLoss.toFixed(decimals) : '—'}
                              </span>
                              <span className="text-slate-400 mx-1">/</span>
                              <span className="text-emerald-500">
                                {trade.takeProfit !== undefined ? trade.takeProfit.toFixed(decimals) : '—'}
                              </span>
                            </td>
                            <td
                              className={`py-1.5 px-2 font-mono tabular-nums whitespace-nowrap ${
                                pnl >= 0 ? 'text-emerald-500' : 'text-red-500'
                              }`}
                            >
                              {pnl >= 0 ? '+' : ''}
                              {pnl.toFixed(2)}
                            </td>
                            {interactive && (
                              <td
                                className="py-1.5 px-3 text-right whitespace-nowrap space-x-1"
                                onClick={(e) => e.stopPropagation()}
                              >
                                {onUpdateTradeLimits && (
                                  <button
                                    type="button"
                                    onClick={() => openTradeLimitsEditor(trade)}
                                    title="Edit Auto Stop-Loss & Take-Profit"
                                    aria-label="Edit position stop loss and take profit"
                                    className="p-1 text-slate-400 hover:text-blue-400 rounded align-middle"
                                  >
                                    <Pencil className="w-3 h-3" />
                                  </button>
                                )}
                                <button
                                  type="button"
                                  disabled={closingTradeId === trade.id}
                                  onClick={() => handleClose(trade)}
                                  className="px-2 py-0.5 text-[10px] font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded disabled:opacity-50"
                                >
                                  {closingTradeId === trade.id ? '...' : 'Close'}
                                </button>
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ))}

            {ledgerTab === 'partner' &&
              (partnerTrades.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 px-3 text-center">
                  No partner Buy/Sell trades yet.
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-[#202933]">
                    <tr className="border-b border-slate-200 dark:border-[#2b3543] text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      <th className="py-1.5 px-3">Trader</th>
                      <th className="py-1.5 px-2">Symbol</th>
                      <th className="py-1.5 px-2">Side</th>
                      <th className="py-1.5 px-2">Stake</th>
                      <th className="py-1.5 px-2">Status</th>
                      <th className="py-1.5 px-3 text-right">P&amp;L</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#1C2330] text-[11px]">
                    {partnerTrades.map((trade) => {
                      const { bid, ask } = getQuote(trade.symbol, trade.entryPrice);
                      const pnl =
                        trade.status === 'open'
                          ? computeTradeFloatingPnl(trade, bid, ask)
                          : trade.pnl ?? 0;
                      return (
                        <tr
                          key={trade.id}
                          onClick={() => onSelectSymbol(trade.symbol)}
                          className="hover:bg-slate-50 dark:hover:bg-[#161D29] cursor-pointer"
                        >
                          <td className="py-1.5 px-3 font-medium text-slate-800 dark:text-slate-200 whitespace-nowrap">
                            {trade.userName}
                          </td>
                          <td className="py-1.5 px-2 whitespace-nowrap">{trade.symbolName}</td>
                          <td className="py-1.5 px-2 uppercase font-mono whitespace-nowrap">
                            <span className={trade.side === 'buy' ? 'text-emerald-500' : 'text-red-500'}>
                              {trade.side}
                            </span>
                          </td>
                          <td className="py-1.5 px-2 font-mono tabular-nums whitespace-nowrap">
                            {trade.stake.toFixed(0)} {trade.currency}
                          </td>
                          <td className="py-1.5 px-2 capitalize text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {trade.status}
                          </td>
                          <td
                            className={`py-1.5 px-3 text-right font-mono tabular-nums whitespace-nowrap ${
                              pnl >= 0 ? 'text-emerald-500' : 'text-red-500'
                            }`}
                          >
                            {pnl >= 0 ? '+' : ''}
                            {pnl.toFixed(2)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ))}

            {ledgerTab === 'profits' && (() => {
              const requiredApprovals = Math.max(2, roomMemberCount);
              const traderHasAgreed = Boolean(
                potWithdrawProposal &&
                  currentPaneUserId &&
                  potWithdrawProposal.approvals.includes(currentPaneUserId)
              );
              const partnerContributed = partnerMember?.totalContributedToPot ?? 0;
              const combinedPotAdded =
                totalRoomPotAdded ??
                Number((totalContributedToPot + partnerContributed).toFixed(2));
              const ownPct =
                combinedPotAdded > 0
                  ? Math.round((totalContributedToPot / combinedPotAdded) * 100)
                  : 0;
              const partnerPct =
                combinedPotAdded > 0 ? Math.max(0, 100 - ownPct) : 0;
              const potDeposits = roomActivity.filter((ev) => ev.type === 'pot_deposit');

              return (
                <div className="p-2.5 space-y-2.5 text-xs">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                    {/* Left Card: Both Traders' Profit Breakdown + Optional Add to Pot */}
                    <div className="p-2 bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                          Profits Breakdown
                        </span>
                        <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          Combined Net:{' '}
                          <strong
                            className={
                              ownNetClosedPnl +
                                totalFloatingPnl +
                                partnerClosedNetPnl +
                                partnerFloatingPnl >=
                              0
                                ? 'text-[#36b34b]'
                                : 'text-[#ea4c4c]'
                            }
                          >
                            {ownNetClosedPnl +
                              totalFloatingPnl +
                              partnerClosedNetPnl +
                              partnerFloatingPnl >=
                            0
                              ? '+'
                              : ''}
                            {(
                              ownNetClosedPnl +
                              totalFloatingPnl +
                              partnerClosedNetPnl +
                              partnerFloatingPnl
                            ).toFixed(2)}{' '}
                            {currency}
                          </strong>
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 text-[11px]">
                        <div className="p-1.5 bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded space-y-0.5 font-mono tabular-nums">
                          <div className="font-sans font-semibold text-slate-800 dark:text-slate-100 truncate">
                            {traderName}
                          </div>
                          <div className="flex justify-between text-[10px] text-slate-500 dark:text-slate-400">
                            <span>Avail Profits</span>
                            <span className="text-amber-500">{realizedProfit.toFixed(2)}</span>
                          </div>
                          <div className="flex justify-between text-[10px] text-slate-500 dark:text-slate-400">
                            <span>Live P&amp;L</span>
                            <span className={totalFloatingPnl >= 0 ? 'text-[#36b34b]' : 'text-[#ea4c4c]'}>
                              {totalFloatingPnl >= 0 ? '+' : ''}
                              {totalFloatingPnl.toFixed(2)}
                            </span>
                          </div>
                          <div className="flex justify-between text-[10px] text-slate-500 dark:text-slate-400">
                            <span>Added to Pot</span>
                            <span className="text-slate-700 dark:text-slate-200">
                              {totalContributedToPot.toFixed(2)}
                            </span>
                          </div>
                        </div>

                        <div className="p-1.5 bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded space-y-0.5 font-mono tabular-nums">
                          <div className="font-sans font-semibold text-slate-800 dark:text-slate-100 truncate">
                            {partnerMember ? partnerMember.displayName : 'Partner'}
                          </div>
                          <div className="flex justify-between text-[10px] text-slate-500 dark:text-slate-400">
                            <span>Avail Profits</span>
                            <span className="text-amber-500">
                              {(partnerMember?.realizedProfit ?? 0).toFixed(2)}
                            </span>
                          </div>
                          <div className="flex justify-between text-[10px] text-slate-500 dark:text-slate-400">
                            <span>Live P&amp;L</span>
                            <span className={partnerFloatingPnl >= 0 ? 'text-[#36b34b]' : 'text-[#ea4c4c]'}>
                              {partnerFloatingPnl >= 0 ? '+' : ''}
                              {partnerFloatingPnl.toFixed(2)}
                            </span>
                          </div>
                          <div className="flex justify-between text-[10px] text-slate-500 dark:text-slate-400">
                            <span>Added to Pot</span>
                            <span className="text-slate-700 dark:text-slate-200">
                              {partnerContributed.toFixed(2)}
                            </span>
                          </div>
                        </div>
                      </div>

                      {interactive && onContributeToPot && (
                        <form onSubmit={handleAddToPotSubmit} className="space-y-1 pt-0.5">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[10px] text-slate-500 dark:text-slate-400">
                              Optional: Add to Shared Pot
                            </span>
                            <div className="inline-flex items-center gap-1">
                              {[25, 50, 100].map((pct) => (
                                <button
                                  key={`p-pct-${pct}`}
                                  type="button"
                                  onClick={() => applyProfitPercentage(pct)}
                                  className="px-1.5 py-0.5 text-[10px] font-mono bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-700 dark:text-slate-300 hover:border-amber-500"
                                >
                                  {pct}%
                                </button>
                              ))}
                              <label className="inline-flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400 ml-1">
                                <input
                                  type="checkbox"
                                  checked={potFromProfitOnly}
                                  onChange={(e) => setPotFromProfitOnly(e.target.checked)}
                                />
                                <span>Profits</span>
                              </label>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min="0.01"
                              step="0.01"
                              value={potAmount}
                              onChange={(e) => setPotAmount(e.target.value)}
                              disabled={addingPot}
                              aria-label="Profits tab pot contribution"
                              className="flex-1 min-w-0 px-2 py-1 text-[11px] font-mono bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                            />
                            <button
                              type="submit"
                              disabled={addingPot}
                              className="px-2.5 py-1 text-[11px] font-medium bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded whitespace-nowrap"
                            >
                              {addingPot ? '...' : 'Add to Pot'}
                            </button>
                          </div>
                        </form>
                      )}
                    </div>

                    {/* Right Card: Shared Pot & Unanimous Withdrawal Agreement */}
                    <div className="p-2 bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded space-y-2 flex flex-col justify-between">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-semibold inline-flex items-center gap-1 text-slate-900 dark:text-slate-100">
                          <Lock className="w-3 h-3 text-amber-500" />
                          <span>Shared Pot Vault</span>
                        </span>
                        <span className="text-[11px] font-mono tabular-nums font-semibold text-amber-500">
                          {formatMoney(potBalance, currency)}
                        </span>
                      </div>

                      {potWithdrawProposal ? (
                        <div className="p-2 bg-white dark:bg-[#151e29] border border-amber-500/40 rounded space-y-1.5">
                          <div className="flex items-center justify-between gap-2 text-[11px]">
                            <span className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {potWithdrawProposal.requestedByName} proposed{' '}
                              <span className="font-mono text-amber-500">
                                {formatMoney(potWithdrawProposal.amount, currency)}
                              </span>
                            </span>
                            <span className="text-[10px] font-mono text-amber-500 whitespace-nowrap">
                              {potWithdrawProposal.approvals.length}/{requiredApprovals} Agreed
                            </span>
                          </div>
                          <p className="text-[10px] text-slate-500 dark:text-slate-400">
                            {potWithdrawProposal.mode === 'split_even'
                              ? 'Payout splits 50/50 between both traders once both agree.'
                              : `Payout sends full amount to ${potWithdrawProposal.requestedByName} once both agree.`}
                          </p>

                          {interactive ? (
                            <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                              {traderHasAgreed ? (
                                <>
                                  <span className="text-[10px] text-amber-500 font-medium flex-1">
                                    Agreed — waiting for partner approval
                                  </span>
                                  <button
                                    type="button"
                                    disabled={withdrawBusy || !onCancelPotWithdraw}
                                    onClick={handleCancelWithdrawClick}
                                    className="inline-flex items-center gap-1 px-2 py-1 text-[10px] font-medium bg-slate-200 dark:bg-[#262f3f] text-slate-800 dark:text-slate-100 rounded disabled:opacity-50"
                                  >
                                    <X className="w-3 h-3" />
                                    <span>Cancel</span>
                                  </button>
                                </>
                              ) : (
                                <>
                                  <button
                                    type="button"
                                    disabled={withdrawBusy || !onApprovePotWithdraw}
                                    onClick={handleApproveWithdrawClick}
                                    className="flex-1 inline-flex items-center justify-center gap-1 px-2.5 py-1 text-[11px] font-semibold bg-[#36b34b] hover:bg-[#41be56] text-white rounded disabled:opacity-50"
                                  >
                                    <Check className="w-3 h-3" />
                                    <span>{withdrawBusy ? '...' : 'Agree & Release'}</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={withdrawBusy || !onCancelPotWithdraw}
                                    onClick={handleCancelWithdrawClick}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-[#ea4c4c] hover:bg-[#f45959] text-white rounded disabled:opacity-50"
                                  >
                                    <X className="w-3 h-3" />
                                    <span>Decline</span>
                                  </button>
                                </>
                              )}
                            </div>
                          ) : (
                            <p className="text-[10px] text-amber-500">
                              {traderHasAgreed
                                ? `${traderName} agreed. Approve or decline from your terminal.`
                                : `Waiting for ${traderName} to agree on their device.`}
                            </p>
                          )}
                        </div>
                      ) : roomMemberCount < 2 ? (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                          Withdrawal locked until a partner joins. Both traders can optionally add to the pot, and both must agree before withdrawing.
                        </p>
                      ) : potBalance <= 0 ? (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                          Shared Pot is currently empty. Either trader can choose to add profits or balance at any time.
                        </p>
                      ) : interactive && onRequestPotWithdraw ? (
                        <form onSubmit={handleRequestWithdrawSubmit} className="space-y-1.5">
                          <div className="flex items-center justify-between gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                            <span>Both must agree to withdraw</span>
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => setWithdrawMode('split_even')}
                                className={`px-1.5 py-0.5 rounded border text-[10px] ${
                                  withdrawMode === 'split_even'
                                    ? 'bg-[#3183ff] border-[#3183ff] text-white'
                                    : 'bg-white dark:bg-[#151e29] border-slate-200 dark:border-[#2b3543] text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                Split 50/50
                              </button>
                              <button
                                type="button"
                                onClick={() => setWithdrawMode('to_requester')}
                                className={`px-1.5 py-0.5 rounded border text-[10px] ${
                                  withdrawMode === 'to_requester'
                                    ? 'bg-[#3183ff] border-[#3183ff] text-white'
                                    : 'bg-white dark:bg-[#151e29] border-slate-200 dark:border-[#2b3543] text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                To Me
                              </button>
                            </div>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              min="0.02"
                              max={potBalance}
                              step="0.01"
                              value={withdrawAmountInput}
                              onChange={(e) => setWithdrawAmountInput(e.target.value)}
                              placeholder={`All (${potBalance.toFixed(2)})`}
                              aria-label="Proposed pot withdrawal amount"
                              className="flex-1 min-w-0 px-2 py-1 text-[11px] font-mono bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                            />
                            <button
                              type="button"
                              onClick={() => setWithdrawAmountInput(String(Number((potBalance * 0.5).toFixed(2))))}
                              className="px-1.5 py-1 text-[10px] font-mono bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-600 dark:text-slate-300"
                            >
                              50%
                            </button>
                            <button
                              type="submit"
                              disabled={withdrawBusy}
                              className="px-2.5 py-1 text-[11px] font-medium bg-[#3183ff] hover:bg-[#4b93ff] disabled:opacity-50 text-white rounded whitespace-nowrap"
                            >
                              {withdrawBusy ? '...' : 'Request Withdraw'}
                            </button>
                          </div>
                        </form>
                      ) : (
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                          Withdrawals require unanimous agreement from both traders. Propose a withdrawal from your terminal or wait for {traderName}.
                        </p>
                      )}

                      {(walletError || walletNotice) && (
                        <p className={`text-[10px] ${walletError ? 'text-red-500' : 'text-emerald-500'}`}>
                          {walletError || walletNotice}
                        </p>
                      )}
                    </div>
                  </div>

                  {/* Shared Pot Added Tracker & Contribution History */}
                  <div className="p-2 bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold inline-flex items-center gap-1.5 text-slate-900 dark:text-slate-100">
                        <Coins className="w-3 h-3 text-amber-500" />
                        <span>Total Added to Shared Pot</span>
                      </span>
                      <div className="flex items-center gap-3 text-[11px] font-mono tabular-nums">
                        <span className="text-amber-500 font-semibold">
                          +{formatMoney(combinedPotAdded, currency)}
                        </span>
                        <span className="text-slate-500 dark:text-slate-400 text-[10px]">
                          Current Vault: {formatMoney(potBalance, currency)}
                        </span>
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-[#202933] overflow-hidden flex">
                        {combinedPotAdded > 0 && (
                          <>
                            <div
                              style={{ width: `${ownPct}%` }}
                              className="h-full bg-[#3183ff]"
                            />
                            <div
                              style={{ width: `${partnerPct}%` }}
                              className="h-full bg-[#36b34b]"
                            />
                          </>
                        )}
                      </div>
                      <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono tabular-nums">
                        <span className="text-[#3183ff]">
                          {traderName}: {formatMoney(totalContributedToPot, currency)} ({ownPct}%)
                        </span>
                        <span className="text-[#36b34b]">
                          {partnerMember ? partnerMember.displayName : 'Partner'}:{' '}
                          {formatMoney(partnerContributed, currency)} ({partnerPct}%)
                        </span>
                      </div>
                    </div>

                    {potDeposits.length > 0 ? (
                      <div className="divide-y divide-slate-200 dark:divide-[#2b3543] border-t border-slate-200 dark:border-[#2b3543] pt-1">
                        {potDeposits.slice(0, 5).map((ev) => (
                          <div key={ev.id} className="py-1 flex items-center justify-between gap-2 text-[10px]">
                            <span className="text-slate-700 dark:text-slate-300 truncate">
                              <strong className="font-medium text-slate-900 dark:text-slate-100">
                                {ev.fromUserName}
                              </strong>{' '}
                              added from {ev.source === 'profit' ? 'profits' : 'balance'}
                              {ev.note && ev.note !== 'Profit share contribution' ? ` · ${ev.note}` : ''}
                            </span>
                            <span className="font-mono tabular-nums text-amber-500 whitespace-nowrap">
                              +{formatMoney(ev.amount, ev.currency)}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">
                        No additions to the Shared Pot recorded yet.
                      </p>
                    )}
                  </div>
                </div>
              );
            })()}

            {ledgerTab === 'deposit' && (() => {
              const traderCashierHistory = roomActivity.filter(
                (ev) =>
                  (ev.type === 'deposit' || ev.type === 'withdraw') &&
                  (!currentPaneUserId || ev.fromUserId === currentPaneUserId)
              );
              const parsedAmt = Number(depositAmount);
              const btcRate = getBtcRate(currency);
              const btcEstimate =
                Number.isFinite(parsedAmt) && parsedAmt > 0 ? (parsedAmt / btcRate).toFixed(6) : '0.000000';

              return (
                <div className="p-2.5 grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                  <div className="p-2 bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold inline-flex items-center gap-1 text-slate-900 dark:text-slate-100">
                        <ArrowDownToLine className="w-3 h-3 text-[#36b34b]" />
                        <span>Deposit Demo Funds</span>
                      </span>
                      <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        Bal: {formatMoney(balance, currency)}
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-1">
                      {PAYMENT_METHODS.map((pm) => (
                        <button
                          key={`dep-${pm.id}`}
                          type="button"
                          onClick={() => {
                            setDepositMethod(pm.id);
                            setCashierError(null);
                          }}
                          className={`py-1 px-1.5 text-[10px] font-medium rounded border flex items-center justify-center gap-1 whitespace-nowrap ${
                            depositMethod === pm.id
                              ? 'bg-[#3183ff] border-[#3183ff] text-white'
                              : 'bg-white dark:bg-[#151e29] border-slate-200 dark:border-[#2b3543] text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {pm.id === 'bitcoin' ? (
                            <Bitcoin className="w-2.5 h-2.5 shrink-0" />
                          ) : pm.id === 'spei' ? (
                            <Building2 className="w-2.5 h-2.5 shrink-0" />
                          ) : (
                            <CreditCard className="w-2.5 h-2.5 shrink-0" />
                          )}
                          <span>{pm.short}</span>
                        </button>
                      ))}
                    </div>

                    {interactive && onDepositFunds ? (
                      <form onSubmit={handleCashierDepositSubmit} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-1.5 text-[10px]">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setCashierRailMode('demo')}
                              className={`px-1.5 py-0.5 rounded border ${
                                cashierRailMode === 'demo'
                                  ? 'bg-[#3183ff] border-[#3183ff] text-white'
                                  : 'bg-white dark:bg-[#151e29] border-slate-200 dark:border-[#2b3543] text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              Demo Ledger
                            </button>
                            <button
                              type="button"
                              onClick={() => setCashierRailMode('live')}
                              className={`px-1.5 py-0.5 rounded border ${
                                cashierRailMode === 'live'
                                  ? 'bg-[#36b34b] border-[#36b34b] text-white'
                                  : 'bg-white dark:bg-[#151e29] border-slate-200 dark:border-[#2b3543] text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              Live US–MX Rails
                            </button>
                          </div>
                          <select
                            aria-label="Deposit transfer corridor"
                            value={cashierCorridor}
                            onChange={(e) =>
                              setCashierCorridor(e.target.value as 'us_mx' | 'mx_us' | 'domestic')
                            }
                            className="px-1.5 py-0.5 text-[10px] bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-800 dark:text-slate-200"
                          >
                            <option value="us_mx">US → Mexico</option>
                            <option value="mx_us">Mexico → US</option>
                            <option value="domestic">Domestic</option>
                          </select>
                        </div>

                        {cashierRailMode === 'live' && (
                          <div className="px-2 py-1 rounded bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] text-[10px] flex items-center justify-between gap-2">
                            <span className="text-slate-600 dark:text-slate-300">
                              {depositMethod === 'debit_card' || depositMethod === 'credit_card'
                                ? paymentProviders.stripeConfigured
                                  ? 'Stripe US/MX Cards Ready'
                                  : 'Needs STRIPE_SECRET_KEY in Settings → Secrets'
                                : paymentProviders.bitsoConfigured
                                ? 'Bitso CNBV/Banxico SPEI & BTC Ready'
                                : 'Needs BITSO_API_KEY & SECRET in Settings → Secrets'}
                            </span>
                            <span
                              className={
                                (depositMethod === 'debit_card' || depositMethod === 'credit_card'
                                  ? paymentProviders.stripeConfigured
                                  : paymentProviders.bitsoConfigured)
                                  ? 'text-[#36b34b] font-semibold'
                                  : 'text-amber-500 font-semibold'
                              }
                            >
                              {(depositMethod === 'debit_card' || depositMethod === 'credit_card'
                                ? paymentProviders.stripeConfigured
                                : paymentProviders.bitsoConfigured)
                                ? 'LIVE'
                                : 'SETUP'}
                            </span>
                          </div>
                        )}

                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min="1"
                            max="1000000"
                            step="0.01"
                            value={depositAmount}
                            onChange={(e) => setDepositAmount(e.target.value)}
                            disabled={depositingFunds}
                            aria-label="Deposit amount"
                            placeholder={`Amount (${currency})`}
                            className="w-28 px-2 py-1 text-[11px] font-mono bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                          />
                          <div className="flex items-center gap-1 flex-1 overflow-x-auto">
                            {[250, 500, 1000, 5000].map((preset) => (
                              <button
                                key={`dep-amt-${preset}`}
                                type="button"
                                onClick={() => setDepositAmount(String(preset))}
                                className="px-1.5 py-0.5 text-[10px] font-mono bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-600 dark:text-slate-300 hover:border-[#3183ff]"
                              >
                                +{preset}
                              </button>
                            ))}
                          </div>
                        </div>

                        {(depositMethod === 'debit_card' || depositMethod === 'credit_card') && (
                          <div className="grid grid-cols-3 gap-1.5">
                            <input
                              type="text"
                              value={depositHolderName}
                              onChange={(e) => setDepositHolderName(e.target.value)}
                              placeholder={`Holder (${traderName})`}
                              aria-label="Cardholder name"
                              className="col-span-2 px-2 py-1 text-[11px] bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                            />
                            <input
                              type="text"
                              maxLength={4}
                              value={depositCardLast4}
                              onChange={(e) =>
                                setDepositCardLast4(e.target.value.replace(/\D/g, '').slice(0, 4))
                              }
                              placeholder="Last 4"
                              aria-label="Card last 4 digits"
                              className="px-2 py-1 text-[11px] font-mono bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                            />
                          </div>
                        )}

                        {depositMethod === 'bitcoin' && (
                          <div className="space-y-1">
                            <div className="px-2 py-1 bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded flex items-center justify-between gap-2 text-[10px] font-mono">
                              <span className="text-slate-500 dark:text-slate-400 truncate">
                                BTC: bc1qxy2kgdygjrsqtzq2n0yrf2493p83kkfjhx0wlh
                              </span>
                              <span className="text-amber-500 whitespace-nowrap">≈ {btcEstimate} BTC</span>
                            </div>
                            <input
                              type="text"
                              value={depositRefNote}
                              onChange={(e) => setDepositRefNote(e.target.value)}
                              placeholder="Sender name / TX hash (required ≥ 50k MXN)"
                              aria-label="Bitcoin transaction reference"
                              className="w-full px-2 py-1 text-[11px] font-mono bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                            />
                          </div>
                        )}

                        {depositMethod === 'spei' && (
                          <div className="space-y-1">
                            <div className="px-2 py-1 bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded flex items-center justify-between gap-2 text-[10px] font-mono">
                              <span className="text-slate-600 dark:text-slate-300">
                                CLABE: 012180004928173648
                              </span>
                              <span className="text-slate-400">Banxico SPEI</span>
                            </div>
                            <input
                              type="text"
                              value={depositRefNote}
                              onChange={(e) => setDepositRefNote(e.target.value)}
                              placeholder="Sender name / clave de rastreo"
                              aria-label="SPEI tracking key"
                              className="w-full px-2 py-1 text-[11px] font-mono bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                            />
                          </div>
                        )}

                        <label className="flex items-start gap-1.5 text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
                          <input
                            type="checkbox"
                            checked={cashierComplianceAck}
                            onChange={(e) => setCashierComplianceAck(e.target.checked)}
                            className="mt-0.5"
                          />
                          <span>
                            CFPB Reg E (30m cancel window) &amp; CNBV/LFPIORPI disclosure accepted ({cashierRailMode === 'live' ? 'Live Stripe/Bitso' : 'Demo ledger'}).
                          </span>
                        </label>

                        <button
                          type="submit"
                          disabled={depositingFunds}
                          className="w-full py-1.5 px-3 text-[11px] font-semibold bg-[#36b34b] hover:bg-[#41be56] disabled:opacity-50 text-white rounded"
                        >
                          {depositingFunds
                            ? 'Processing...'
                            : `${cashierRailMode === 'live' ? 'Execute Live' : 'Simulate'} Deposit ${Number.isFinite(parsedAmt) && parsedAmt > 0 ? formatMoney(parsedAmt, currency) : currency} (${getMethodLabel(depositMethod)})`}
                        </button>
                      </form>
                    ) : (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed pt-1">
                        {traderName} manages deposits from their browser, or click Friend Log In on this terminal to deposit directly here.
                      </p>
                    )}

                    {(cashierError || cashierNotice) && (
                      <p className={`text-[10px] ${cashierError ? 'text-[#ea4c4c]' : 'text-[#36b34b]'}`}>
                        {cashierError || cashierNotice}
                      </p>
                    )}
                  </div>

                  {/* Right Card: Recent Cashier History */}
                  <div className="p-2 bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                        {traderName} Cashier Activity
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        Debit · Credit · BTC · SPEI
                      </span>
                    </div>
                    {traderCashierHistory.length === 0 ? (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-2">
                        No deposits or withdrawals recorded yet.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-200 dark:divide-[#2b3543]">
                        {traderCashierHistory.slice(0, 5).map((ev) => (
                          <div key={ev.id} className="py-1 flex items-center justify-between gap-2 text-[11px]">
                            <div className="min-w-0">
                              <span
                                className={`font-medium ${
                                  ev.type === 'deposit' ? 'text-[#36b34b]' : 'text-[#ea4c4c]'
                                }`}
                              >
                                {ev.type === 'deposit' ? 'Deposit' : 'Withdraw'}
                              </span>{' '}
                              <span className="text-slate-600 dark:text-slate-300 truncate">
                                · {getMethodLabel(ev.source)}
                              </span>
                            </div>
                            <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {ev.type === 'deposit' ? '+' : '-'}
                              {formatMoney(ev.amount, ev.currency)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {ledgerTab === 'withdraw' && (() => {
              const traderCashierHistory = roomActivity.filter(
                (ev) =>
                  (ev.type === 'deposit' || ev.type === 'withdraw') &&
                  (!currentPaneUserId || ev.fromUserId === currentPaneUserId)
              );
              const parsedAmt = Number(cashierWithdrawAmount);
              const btcRate = getBtcRate(currency);
              const btcEstimate =
                Number.isFinite(parsedAmt) && parsedAmt > 0 ? (parsedAmt / btcRate).toFixed(6) : '0.000000';

              return (
                <div className="p-2.5 grid grid-cols-1 md:grid-cols-2 gap-2.5 text-xs">
                  <div className="p-2 bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold inline-flex items-center gap-1 text-slate-900 dark:text-slate-100">
                        <ArrowUpFromLine className="w-3 h-3 text-[#ea4c4c]" />
                        <span>Withdraw Demo Funds</span>
                      </span>
                      <span className="text-[10px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                        Avail: {formatMoney(balance, currency)}
                      </span>
                    </div>

                    <div className="grid grid-cols-4 gap-1">
                      {PAYMENT_METHODS.map((pm) => (
                        <button
                          key={`wdr-${pm.id}`}
                          type="button"
                          onClick={() => {
                            setCashierWithdrawMethod(pm.id);
                            setCashierError(null);
                          }}
                          className={`py-1 px-1.5 text-[10px] font-medium rounded border flex items-center justify-center gap-1 whitespace-nowrap ${
                            cashierWithdrawMethod === pm.id
                              ? 'bg-[#3183ff] border-[#3183ff] text-white'
                              : 'bg-white dark:bg-[#151e29] border-slate-200 dark:border-[#2b3543] text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          {pm.id === 'bitcoin' ? (
                            <Bitcoin className="w-2.5 h-2.5 shrink-0" />
                          ) : pm.id === 'spei' ? (
                            <Building2 className="w-2.5 h-2.5 shrink-0" />
                          ) : (
                            <CreditCard className="w-2.5 h-2.5 shrink-0" />
                          )}
                          <span>{pm.short}</span>
                        </button>
                      ))}
                    </div>

                    {interactive && onWithdrawFunds ? (
                      <form onSubmit={handleCashierWithdrawSubmit} className="space-y-1.5">
                        <div className="flex items-center justify-between gap-1.5 text-[10px]">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setCashierRailMode('demo')}
                              className={`px-1.5 py-0.5 rounded border ${
                                cashierRailMode === 'demo'
                                  ? 'bg-[#3183ff] border-[#3183ff] text-white'
                                  : 'bg-white dark:bg-[#151e29] border-slate-200 dark:border-[#2b3543] text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              Demo Ledger
                            </button>
                            <button
                              type="button"
                              onClick={() => setCashierRailMode('live')}
                              className={`px-1.5 py-0.5 rounded border ${
                                cashierRailMode === 'live'
                                  ? 'bg-[#36b34b] border-[#36b34b] text-white'
                                  : 'bg-white dark:bg-[#151e29] border-slate-200 dark:border-[#2b3543] text-slate-600 dark:text-slate-300'
                              }`}
                            >
                              Live US–MX Rails
                            </button>
                          </div>
                          <select
                            aria-label="Withdrawal transfer corridor"
                            value={cashierCorridor}
                            onChange={(e) =>
                              setCashierCorridor(e.target.value as 'us_mx' | 'mx_us' | 'domestic')
                            }
                            className="px-1.5 py-0.5 text-[10px] bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-800 dark:text-slate-200"
                          >
                            <option value="us_mx">US → Mexico</option>
                            <option value="mx_us">Mexico → US</option>
                            <option value="domestic">Domestic</option>
                          </select>
                        </div>

                        {cashierRailMode === 'live' && (
                          <div className="px-2 py-1 rounded bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] text-[10px] flex items-center justify-between gap-2">
                            <span className="text-slate-600 dark:text-slate-300">
                              {cashierWithdrawMethod === 'spei' || cashierWithdrawMethod === 'bitcoin'
                                ? paymentProviders.bitsoConfigured
                                  ? 'Bitso CNBV/Banxico SPEI & BTC Ready'
                                  : 'Needs BITSO_API_KEY & SECRET in Settings → Secrets'
                                : 'Live card payouts require Stripe Connect / Bitso SPEI'}
                            </span>
                            <span
                              className={
                                (cashierWithdrawMethod === 'spei' || cashierWithdrawMethod === 'bitcoin') &&
                                paymentProviders.bitsoConfigured
                                  ? 'text-[#36b34b] font-semibold'
                                  : 'text-amber-500 font-semibold'
                              }
                            >
                              {(cashierWithdrawMethod === 'spei' || cashierWithdrawMethod === 'bitcoin') &&
                              paymentProviders.bitsoConfigured
                                ? 'LIVE'
                                : 'SETUP'}
                            </span>
                          </div>
                        )}

                        <div className="flex items-center gap-1.5">
                          <input
                            type="number"
                            min="1"
                            max={Math.max(1, balance)}
                            step="0.01"
                            value={cashierWithdrawAmount}
                            onChange={(e) => setCashierWithdrawAmount(e.target.value)}
                            disabled={withdrawingFunds}
                            aria-label="Withdraw amount"
                            placeholder={`Amount (${currency})`}
                            className="w-28 px-2 py-1 text-[11px] font-mono bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                          />
                          <div className="flex items-center gap-1 flex-1">
                            {[
                              { label: '25%', val: balance * 0.25 },
                              { label: '50%', val: balance * 0.5 },
                              { label: 'Max', val: balance },
                            ].map((p) => (
                              <button
                                key={`wdr-pct-${p.label}`}
                                type="button"
                                onClick={() =>
                                  setCashierWithdrawAmount(String(Math.max(0, Number(p.val.toFixed(2)))))
                                }
                                className="px-1.5 py-0.5 text-[10px] font-mono bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-600 dark:text-slate-300 hover:border-[#3183ff]"
                              >
                                {p.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {(cashierWithdrawMethod === 'debit_card' ||
                          cashierWithdrawMethod === 'credit_card') && (
                          <div className="grid grid-cols-3 gap-1.5">
                            <input
                              type="text"
                              value={withdrawBeneficiary}
                              onChange={(e) => setWithdrawBeneficiary(e.target.value)}
                              placeholder={`Holder (${traderName})`}
                              aria-label="Withdrawal cardholder name"
                              className="col-span-2 px-2 py-1 text-[11px] bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                            />
                            <input
                              type="text"
                              maxLength={4}
                              value={withdrawCardLast4}
                              onChange={(e) =>
                                setWithdrawCardLast4(e.target.value.replace(/\D/g, '').slice(0, 4))
                              }
                              placeholder="Last 4"
                              aria-label="Withdrawal card last 4 digits"
                              className="px-2 py-1 text-[11px] font-mono bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                            />
                          </div>
                        )}

                        {cashierWithdrawMethod === 'bitcoin' && (
                          <div className="space-y-1">
                            <div className="grid grid-cols-2 gap-1.5">
                              <input
                                type="text"
                                value={withdrawBtcAddress}
                                onChange={(e) => setWithdrawBtcAddress(e.target.value)}
                                placeholder="BTC address (bc1..., 1..., 3...)"
                                aria-label="Bitcoin withdrawal address"
                                className="px-2 py-1 text-[11px] font-mono bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                              />
                              <input
                                type="text"
                                value={withdrawBeneficiary}
                                onChange={(e) => setWithdrawBeneficiary(e.target.value)}
                                placeholder="Recipient legal name"
                                aria-label="Bitcoin recipient name"
                                className="px-2 py-1 text-[11px] bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                              />
                            </div>
                            <div className="text-[10px] font-mono text-amber-500">
                              Estimated payout: ≈ {btcEstimate} BTC
                            </div>
                          </div>
                        )}

                        {cashierWithdrawMethod === 'spei' && (
                          <div className="space-y-1">
                            <div className="grid grid-cols-2 gap-1.5">
                              <input
                                type="text"
                                maxLength={18}
                                value={withdrawSpeiClabe}
                                onChange={(e) =>
                                  setWithdrawSpeiClabe(e.target.value.replace(/\D/g, '').slice(0, 18))
                                }
                                placeholder="18-digit Banxico CLABE"
                                aria-label="SPEI CLABE destination"
                                className="px-2 py-1 text-[11px] font-mono bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                              />
                              <input
                                type="text"
                                value={withdrawBeneficiary}
                                onChange={(e) => setWithdrawBeneficiary(e.target.value)}
                                placeholder={`Beneficiary (${traderName})`}
                                aria-label="SPEI beneficiary name"
                                className="px-2 py-1 text-[11px] bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                              />
                            </div>
                            {withdrawSpeiClabe.length === 18 && (() => {
                              const check = validateBanxicoClabe(withdrawSpeiClabe);
                              return (
                                <div className={`text-[10px] font-mono ${check.valid ? 'text-[#36b34b]' : 'text-[#ea4c4c]'}`}>
                                  {check.valid ? 'Banxico CLABE checksum valid' : check.reason}
                                </div>
                              );
                            })()}
                          </div>
                        )}

                        <label className="flex items-start gap-1.5 text-[10px] text-slate-500 dark:text-slate-400 leading-tight">
                          <input
                            type="checkbox"
                            checked={cashierComplianceAck}
                            onChange={(e) => setCashierComplianceAck(e.target.checked)}
                            className="mt-0.5"
                          />
                          <span>
                            CFPB Reg E (30m cancel window) &amp; CNBV/LFPIORPI disclosure accepted ({cashierRailMode === 'live' ? 'Live Bitso' : 'Demo ledger'}).
                          </span>
                        </label>

                        <button
                          type="submit"
                          disabled={withdrawingFunds || balance <= 0}
                          className="w-full py-1.5 px-3 text-[11px] font-semibold bg-[#ea4c4c] hover:bg-[#f45959] disabled:opacity-50 text-white rounded"
                        >
                          {withdrawingFunds
                            ? 'Processing...'
                            : `${cashierRailMode === 'live' ? 'Execute Live' : 'Simulate'} Withdraw ${Number.isFinite(parsedAmt) && parsedAmt > 0 ? formatMoney(parsedAmt, currency) : currency} (${getMethodLabel(cashierWithdrawMethod)})`}
                        </button>
                      </form>
                    ) : (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed pt-1">
                        {traderName} initiates withdrawals from their browser, or click Friend Log In on this terminal to withdraw directly here.
                      </p>
                    )}

                    {(cashierError || cashierNotice) && (
                      <p className={`text-[10px] ${cashierError ? 'text-[#ea4c4c]' : 'text-[#36b34b]'}`}>
                        {cashierError || cashierNotice}
                      </p>
                    )}
                  </div>

                  {/* Right Card: Recent Cashier History */}
                  <div className="p-2 bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded space-y-1.5">
                    <div className="flex items-center justify-between">
                      <span className="text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                        {traderName} Cashier Activity
                      </span>
                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                        Debit · Credit · BTC · SPEI
                      </span>
                    </div>
                    {traderCashierHistory.length === 0 ? (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-2">
                        No deposits or withdrawals recorded yet.
                      </p>
                    ) : (
                      <div className="divide-y divide-slate-200 dark:divide-[#2b3543]">
                        {traderCashierHistory.slice(0, 5).map((ev) => (
                          <div key={ev.id} className="py-1 flex items-center justify-between gap-2 text-[11px]">
                            <div className="min-w-0">
                              <span
                                className={`font-medium ${
                                  ev.type === 'deposit' ? 'text-[#36b34b]' : 'text-[#ea4c4c]'
                                }`}
                              >
                                {ev.type === 'deposit' ? 'Deposit' : 'Withdraw'}
                              </span>{' '}
                              <span className="text-slate-600 dark:text-slate-300 truncate">
                                · {getMethodLabel(ev.source)}
                              </span>
                            </div>
                            <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100 whitespace-nowrap">
                              {ev.type === 'deposit' ? '+' : '-'}
                              {formatMoney(ev.amount, ev.currency)}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              );
            })()}

            {ledgerTab === 'closed' &&
              (ownClosed.length === 0 ? (
                <div className="h-full flex items-center justify-center text-xs text-slate-500 dark:text-slate-400 px-3 text-center">
                  No closed trades yet.
                </div>
              ) : (
                <table className="w-full text-left border-collapse">
                  <thead className="sticky top-0 bg-slate-50 dark:bg-[#202933]">
                    <tr className="border-b border-slate-200 dark:border-[#2b3543] text-[10px] font-medium text-slate-500 dark:text-slate-400">
                      <th className="py-1.5 px-3">Symbol</th>
                      <th className="py-1.5 px-2">Side</th>
                      <th className="py-1.5 px-2">Stake</th>
                      <th className="py-1.5 px-2">Realized P&amp;L</th>
                      <th className="py-1.5 px-2">Trigger</th>
                      {interactive && <th className="py-1.5 px-3 text-right">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-[#1C2330] text-[11px]">
                    {ownClosed.map((trade) => {
                      const pnl = trade.pnl ?? 0;
                      return (
                        <tr key={trade.id} className="hover:bg-slate-50 dark:hover:bg-[#161D29]">
                          <td className="py-1.5 px-3 font-medium text-slate-900 dark:text-slate-100 whitespace-nowrap">
                            {trade.symbolName}
                          </td>
                          <td className="py-1.5 px-2 uppercase font-mono whitespace-nowrap">
                            <span className={trade.side === 'buy' ? 'text-emerald-500' : 'text-red-500'}>
                              {trade.side}
                            </span>
                          </td>
                          <td className="py-1.5 px-2 font-mono tabular-nums whitespace-nowrap">
                            {trade.stake.toFixed(0)} {trade.currency}
                          </td>
                          <td
                            className={`py-1.5 px-2 font-mono tabular-nums whitespace-nowrap ${
                              pnl >= 0 ? 'text-emerald-500' : 'text-red-500'
                            }`}
                          >
                            {pnl >= 0 ? '+' : ''}
                            {pnl.toFixed(2)} {trade.currency}
                          </td>
                          <td className="py-1.5 px-2 text-[10px] font-mono text-slate-500 dark:text-slate-400 whitespace-nowrap">
                            {formatCloseReasonLabel(trade.closeReason)}
                          </td>
                          {interactive && (
                            <td className="py-1.5 px-3 text-right whitespace-nowrap space-x-1">
                              {pnl > 0 && onContributeToPot && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setPotAmount(String(pnl.toFixed(2)));
                                    setPotFromProfitOnly(true);
                                    setLedgerTab('wallet');
                                  }}
                                  className="px-1.5 py-0.5 text-[10px] font-medium bg-amber-600 hover:bg-amber-700 text-white rounded"
                                >
                                  + Pot
                                </button>
                              )}
                              {onDeleteClosedTrade && (
                                <button
                                  type="button"
                                  onClick={() => onDeleteClosedTrade(trade.id)}
                                  aria-label="Delete closed trade"
                                  className="p-0.5 text-slate-400 hover:text-red-500 rounded align-middle"
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              ))}

            {ledgerTab === 'wallet' && interactive && (
              <div className="p-2.5 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                {/* Send Funds Between Each Other */}
                <form
                  onSubmit={handleSendFundsSubmit}
                  className="p-2 bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[11px] inline-flex items-center gap-1 text-slate-900 dark:text-slate-100">
                      <ArrowLeftRight className="w-3 h-3 text-blue-500" />
                      <span>Send Funds</span>
                    </span>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[110px]">
                      {partnerMember ? `To ${partnerMember.displayName}` : 'No partner yet'}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={sendAmount}
                      onChange={(e) => setSendAmount(e.target.value)}
                      disabled={!partnerMember || sendingFunds}
                      placeholder="Amount"
                      aria-label="Send funds amount"
                      className="w-20 px-2 py-1 text-[11px] font-mono bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                    />
                    <input
                      type="text"
                      value={sendNote}
                      onChange={(e) => setSendNote(e.target.value)}
                      disabled={!partnerMember || sendingFunds}
                      placeholder="Note"
                      aria-label="Send funds note"
                      className="flex-1 min-w-0 px-2 py-1 text-[11px] bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="submit"
                      disabled={!partnerMember || sendingFunds || !onSendFunds}
                      className="px-2.5 py-1 text-[11px] font-medium bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white rounded"
                    >
                      Send
                    </button>
                  </div>
                </form>

                {/* Add from Profits to Shared Pot */}
                <form
                  onSubmit={handleAddToPotSubmit}
                  className="p-2 bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded space-y-1.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-semibold text-[11px] inline-flex items-center gap-1 text-slate-900 dark:text-slate-100">
                      <Coins className="w-3 h-3 text-amber-500" />
                      <span>Add to Shared Pot</span>
                    </span>
                    <span className="text-[10px] font-mono text-amber-600 dark:text-amber-400">
                      Profits: {realizedProfit.toFixed(2)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1">
                    {[10, 25, 50, 100].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => applyProfitPercentage(pct)}
                        className="px-1.5 py-0.5 text-[10px] font-mono bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-700 dark:text-slate-300 hover:border-amber-500"
                      >
                        {pct}%
                      </button>
                    ))}
                    <label className="ml-auto inline-flex items-center gap-1 text-[10px] text-slate-500 dark:text-slate-400">
                      <input
                        type="checkbox"
                        checked={potFromProfitOnly}
                        onChange={(e) => setPotFromProfitOnly(e.target.checked)}
                      />
                      <span>Profits only</span>
                    </label>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={potAmount}
                      onChange={(e) => setPotAmount(e.target.value)}
                      disabled={addingPot}
                      placeholder="Amount"
                      aria-label="Pot deposit amount"
                      className="flex-1 px-2 py-1 text-[11px] font-mono bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                    />
                    <button
                      type="submit"
                      disabled={addingPot || !onContributeToPot}
                      className="px-2.5 py-1 text-[11px] font-medium bg-amber-600 hover:bg-amber-700 disabled:opacity-50 text-white rounded whitespace-nowrap"
                    >
                      {addingPot ? '...' : 'Add to Pot'}
                    </button>
                  </div>
                </form>

                {(walletError || walletNotice) && (
                  <div className="sm:col-span-2 text-[11px]">
                    {walletError && <p className="text-red-500">{walletError}</p>}
                    {walletNotice && <p className="text-emerald-500">{walletNotice}</p>}
                  </div>
                )}

                {roomActivity.length > 0 && (
                  <div className="sm:col-span-2 divide-y divide-slate-100 dark:divide-[#1C2330] border-t border-slate-200 dark:border-[#2b3543] pt-1">
                    {roomActivity.slice(0, 4).map((ev) => (
                      <div key={ev.id} className="py-1 flex items-center justify-between text-[11px]">
                        <span className="text-slate-600 dark:text-slate-300 truncate">
                          {ev.type === 'transfer'
                            ? `${ev.fromUserName} sent ${ev.toUserName ?? 'Partner'}`
                            : ev.type === 'pot_deposit'
                            ? `${ev.fromUserName} added from ${ev.source === 'profit' ? 'profits' : 'balance'} to Pot`
                            : ev.type === 'pot_limit'
                            ? ev.note || `${ev.fromUserName} triggered Pot auto-limit`
                            : ev.type === 'pot_withdraw_request'
                            ? `${ev.fromUserName} proposed Pot withdrawal`
                            : ev.type === 'pot_withdraw_cancel'
                            ? ev.note || `${ev.fromUserName} cancelled Pot withdrawal`
                            : ev.type === 'pot_withdraw'
                            ? ev.note || `${ev.fromUserName} completed agreed Pot withdrawal`
                            : ev.type === 'deposit'
                            ? ev.note || `${ev.fromUserName} deposited via ${getMethodLabel(ev.source)}`
                            : ev.type === 'withdraw'
                            ? ev.note || `${ev.fromUserName} withdrew via ${getMethodLabel(ev.source)}`
                            : `${ev.fromUserName} split Pot`}
                        </span>
                        <span className="font-mono tabular-nums text-slate-900 dark:text-slate-100">
                          {formatMoney(ev.amount, ev.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  );
};

export function mapRoomTradeToRow(t: RoomTrade): UnifiedTradeRow {
  return {
    id: t.id,
    userId: t.userId,
    userName: t.userName,
    symbol: t.symbol,
    symbolName: t.symbolName,
    side: t.side,
    stake: t.stake,
    currency: t.currency,
    entryPrice: t.entryPrice,
    closePrice: t.closePrice,
    pnl: t.pnl,
    stopLoss: t.stopLoss,
    takeProfit: t.takeProfit,
    status: t.status,
    closeReason: t.closeReason,
    openedAtMs: t.openedAt?.toMillis?.(),
  };
}

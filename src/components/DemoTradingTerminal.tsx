import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { doc, onSnapshot, Timestamp } from 'firebase/firestore';
import {
  Activity,
  ArrowLeftRight,
  Calculator,
  Check,
  Coins,
  Copy,
  ExternalLink,
  Link2,
  LogIn,
  Plug,
  Scale,
  Server,
  ShieldCheck,
  SlidersHorizontal,
  SplitSquareHorizontal,
  Square,
  Terminal as TerminalIcon,
  Users,
} from 'lucide-react';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  auth,
  db,
  friendAuth,
  friendDb,
  friendFacebookProvider,
  friendGoogleProvider,
  handleFirestoreError,
  OperationType,
} from '../firebase';
import {
  AuthProviderKind,
  extractFirebaseAuthCode,
  FIREBASE_CONSOLE_PROVIDERS_URL,
  formatFirebaseAuthError,
  registerManualAccount,
  sendManualPasswordReset,
  signInManualAccount,
} from '../services/authService';
import { executeRecaptchaAction, verifyRecaptchaAction } from '../services/recaptchaService';
import {
  buildInitialSimulatedMarket,
  DEFAULT_INSTRUMENTS,
  DerivMarketFeedClient,
  MarketCandle,
  MarketFeedMode,
  MarketInstrument,
  stepSimulatedPrice,
} from '../services/derivMarketFeed';
import {
  collection,
  limit,
  orderBy,
  query,
} from '../services/firestoreService';
import {
  approveSharedPotWithdrawal,
  cancelSharedPotWithdrawal,
  closeRoomTrade,
  contributeToSharedPot,
  createTradingRoom,
  deleteRoomTrade,
  depositMemberFunds,
  ensureDefaultTradingRoom,
  formatPaymentMethodLabel,
  joinTradingRoom,
  openRoomTrade,
  requestSharedPotWithdrawal,
  resetRoomMemberDemoBalance,
  sendFundsToFriend,
  syncUserProfileOnDb,
  triggerSharedPotLimit,
  updateMemberActiveSymbol,
  updateRoomTradeLimits,
  updateTradingRoomPotLimits,
  withdrawMemberFunds,
} from '../services/roomService';
import {
  DemoCurrency,
  DemoTradeSide,
  PaymentRailMethod,
  PotWithdrawMode,
  RoomActivity,
  RoomMember,
  RoomTrade,
  TradeCloseReason,
  TradingRoom,
  UserDirectory,
} from '../types';
import {
  CalculatorApplyPayload,
  CalculatorSeed,
  PnlCalculatorWidget,
} from './PnlCalculatorWidget';
import {
  loadRsiConfig,
  RsiConfig,
  RsiConfigModal,
  saveRsiConfig,
} from './RsiIndicatorWidget';
import {
  CashierExecutionMeta,
  computeTradeFloatingPnl,
  formatMoney,
  mapRoomTradeToRow,
  TraderPane,
  UnifiedTradeRow,
} from './TraderPane';

const GUEST_BAL_KEY = 'fieldline_guest_demo_account_v1';
const GUEST_TRADES_KEY = 'fieldline_guest_demo_trades_v1';
const GUEST_CASHIER_KEY = 'fieldline_guest_cashier_v1';
const RIGHT_GUEST_BAL_KEY = 'fieldline_right_demo_account_v1';
const RIGHT_GUEST_TRADES_KEY = 'fieldline_right_demo_trades_v1';

interface GuestStoredCashierEvent {
  id: string;
  type: 'deposit' | 'withdraw';
  amount: number;
  currency: DemoCurrency;
  source: PaymentRailMethod;
  note: string;
  createdAtMs: number;
}

function loadGuestCashierActivity(): RoomActivity[] {
  try {
    const raw = localStorage.getItem(GUEST_CASHIER_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as GuestStoredCashierEvent[];
    if (!Array.isArray(parsed)) return [];
    return parsed.map((ev) => ({
      id: ev.id,
      roomId: 'guest',
      type: ev.type,
      fromUserId: 'guest',
      fromUserName: 'Guest Trader',
      amount: ev.amount,
      currency: ev.currency || 'MXN',
      source: ev.source,
      note: ev.note,
      createdAt: Timestamp.fromMillis(ev.createdAtMs || Date.now()),
    }));
  } catch {
    return [];
  }
}

function saveGuestCashierActivity(events: RoomActivity[]) {
  try {
    const payload: GuestStoredCashierEvent[] = events.slice(0, 50).map((ev) => ({
      id: ev.id,
      type: ev.type === 'withdraw' ? 'withdraw' : 'deposit',
      amount: ev.amount,
      currency: ev.currency,
      source: (ev.source as PaymentRailMethod) || 'debit_card',
      note: ev.note || '',
      createdAtMs: ev.createdAt?.toMillis?.() ?? Date.now(),
    }));
    localStorage.setItem(GUEST_CASHIER_KEY, JSON.stringify(payload));
  } catch {
    // ignore
  }
}

interface GuestStoredTrade {
  id: string;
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
  openedAtMs: number;
}

function loadGuestBalance(storageKey = GUEST_BAL_KEY): number {
  try {
    const raw = localStorage.getItem(storageKey);
    if (raw) {
      const parsed = JSON.parse(raw) as { balance?: number };
      if (typeof parsed.balance === 'number') return parsed.balance;
    }
  } catch {
    // ignore
  }
  return 10000;
}

function saveGuestBalance(balance: number, storageKey = GUEST_BAL_KEY) {
  try {
    localStorage.setItem(storageKey, JSON.stringify({ currency: 'MXN', balance }));
  } catch {
    // ignore
  }
}

function loadGuestTrades(
  storageKey = GUEST_TRADES_KEY,
  defaultUserId = 'guest',
  defaultUserName = 'You'
): UnifiedTradeRow[] {
  try {
    const raw = localStorage.getItem(storageKey);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as GuestStoredTrade[];
    if (!Array.isArray(parsed)) return [];
    return parsed.map((t) => ({
      id: t.id,
      userId: defaultUserId,
      userName: defaultUserName,
      symbol: t.symbol,
      symbolName: t.symbolName,
      side: t.side,
      stake: t.stake,
      currency: t.currency || 'MXN',
      entryPrice: t.entryPrice,
      closePrice: t.closePrice,
      pnl: t.pnl,
      stopLoss: t.stopLoss,
      takeProfit: t.takeProfit,
      status: t.status,
      closeReason: t.closeReason,
      openedAtMs: t.openedAtMs,
    }));
  } catch {
    return [];
  }
}

function saveGuestTrades(rows: UnifiedTradeRow[], storageKey = GUEST_TRADES_KEY) {
  try {
    const payload: GuestStoredTrade[] = rows.slice(0, 100).map((t) => ({
      id: t.id,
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
      openedAtMs: t.openedAtMs ?? Date.now(),
    }));
    localStorage.setItem(storageKey, JSON.stringify(payload));
  } catch {
    // ignore
  }
}

interface DemoTradingTerminalProps {
  currentUserId: string | null;
  currentUser?: UserDirectory | null;
  onRequestSignIn?: () => void;
}

export const DemoTradingTerminal: React.FC<DemoTradingTerminalProps> = ({
  currentUserId,
  currentUser,
  onRequestSignIn,
}) => {
  // Real-time Deriv WebSocket market data shared by both terminal panes
  const initialRef = useRef(buildInitialSimulatedMarket(1));
  const [instruments, setInstruments] = useState<MarketInstrument[]>(DEFAULT_INSTRUMENTS);
  const [prices, setPrices] = useState<Record<string, number>>(initialRef.current.prices);
  const [prevPrices, setPrevPrices] = useState<Record<string, number>>(initialRef.current.prices);
  const [quotes, setQuotes] = useState<Record<string, { bid?: number; ask?: number }>>({});
  const [candles, setCandles] = useState<Record<string, MarketCandle[]>>(initialRef.current.candles);
  const [feedMode, setFeedMode] = useState<MarketFeedMode>('connecting');
  const [feedPaused, setFeedPaused] = useState(false);
  const [granularity, setGranularity] = useState<number>(1);

  const [leftSymbol, setLeftSymbol] = useState<string>(() => {
    if (typeof window === 'undefined') return '1HZ100V';
    const sym = new URLSearchParams(window.location.search).get('symbol')?.trim().toUpperCase();
    return sym && DEFAULT_INSTRUMENTS.some((i) => i.id === sym || i.derivSymbol === sym) ? sym : '1HZ100V';
  });
  const [rightSymbol, setRightSymbol] = useState<string>(() => {
    if (typeof window === 'undefined') return '1HZ100V';
    const sym = new URLSearchParams(window.location.search).get('symbol')?.trim().toUpperCase();
    return sym && DEFAULT_INSTRUMENTS.some((i) => i.id === sym || i.derivSymbol === sym) ? sym : '1HZ100V';
  });
  const [layoutMode, setLayoutMode] = useState<'split' | 'solo'>('split');

  // Guest / local practice state for Left & Right terminals
  const [guestBalance, setGuestBalance] = useState<number>(() => loadGuestBalance());
  const [guestTrades, setGuestTrades] = useState<UnifiedTradeRow[]>(() => loadGuestTrades());
  const [guestProfit, setGuestProfit] = useState<number>(0);
  const [guestCashierActivity, setGuestCashierActivity] = useState<RoomActivity[]>(() =>
    loadGuestCashierActivity()
  );

  const [rightGuestBalance, setRightGuestBalance] = useState<number>(() =>
    loadGuestBalance(RIGHT_GUEST_BAL_KEY)
  );
  const [rightGuestTrades, setRightGuestTrades] = useState<UnifiedTradeRow[]>(() =>
    loadGuestTrades(RIGHT_GUEST_TRADES_KEY, 'guest-right', 'Practice Partner')
  );
  const [rightGuestProfit, setRightGuestProfit] = useState<number>(0);
  const [showFriendConnectPanel, setShowFriendConnectPanel] = useState(false);

  // Shared Co-Trade Room state (Firestore)
  const [roomId, setRoomId] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    const param = new URLSearchParams(window.location.search).get('room');
    return param && /^[a-zA-Z0-9_-]{4,64}$/.test(param) ? param : null;
  });
  const [room, setRoom] = useState<TradingRoom | null>(null);
  const [members, setMembers] = useState<RoomMember[]>([]);
  const [roomTrades, setRoomTrades] = useState<RoomTrade[]>([]);
  const [roomActivity, setRoomActivity] = useState<RoomActivity[]>([]);
  const [roomLoading, setRoomLoading] = useState(false);
  const [joinCodeInput, setJoinCodeInput] = useState('');
  const [roomError, setRoomError] = useState<string | null>(null);
  const [copiedInvite, setCopiedInvite] = useState(false);

  // Secondary same-screen Friend Firebase Auth session
  const [friendDirUser, setFriendDirUser] = useState<UserDirectory | null>(null);
  const [friendSigningIn, setFriendSigningIn] = useState(false);
  const [friendAuthError, setFriendAuthError] = useState<string | null>(null);
  const [friendDisabledProvider, setFriendDisabledProvider] = useState<AuthProviderKind | null>(null);
  const [friendAuthNotice, setFriendAuthNotice] = useState<string | null>(null);
  const [friendAuthTab, setFriendAuthTab] = useState<'providers' | 'signin' | 'signup'>('providers');
  const [friendIdentifier, setFriendIdentifier] = useState('');
  const [friendPassword, setFriendPassword] = useState('');
  const [friendSignupUsername, setFriendSignupUsername] = useState('');
  const [friendSignupEmail, setFriendSignupEmail] = useState('');

  // Top bar quick Send Funds, Pot, Pot Added, Pot Withdraw, Pot Limits, Compliance, Deriv FIX, Deriv API MCP & cTrader MCP Drawers
  const [activeTopPanel, setActiveTopPanel] = useState<
    | 'none'
    | 'transfer'
    | 'pot'
    | 'pot_added'
    | 'pot_withdraw'
    | 'pot_limits'
    | 'compliance'
    | 'fix'
    | 'deriv_mcp'
    | 'mcp'
  >('none');
  const [topSendAmount, setTopSendAmount] = useState('25');
  const [topSendNote, setTopSendNote] = useState('');
  const [topSending, setTopSending] = useState(false);
  const [topPotAmount, setTopPotAmount] = useState('10');
  const [topPotProfitOnly, setTopPotProfitOnly] = useState(true);
  const [topPotBusy, setTopPotBusy] = useState(false);
  const [topWithdrawAmount, setTopWithdrawAmount] = useState('');
  const [topWithdrawMode, setTopWithdrawMode] = useState<PotWithdrawMode>('split_even');
  const [potSlInput, setPotSlInput] = useState('50');
  const [potTpInput, setPotTpInput] = useState('100');
  const [potAutoDepositPct, setPotAutoDepositPct] = useState<number>(50);
  const [potLimitsArmed, setPotLimitsArmed] = useState(true);
  const [savingPotLimits, setSavingPotLimits] = useState(false);
  const [topBannerMsg, setTopBannerMsg] = useState<string | null>(null);
  const [topBannerErr, setTopBannerErr] = useState<string | null>(null);

  // Leveraged P&L Calculator widget state
  const [showPnlCalculator, setShowPnlCalculator] = useState(true);
  const [calcSeed, setCalcSeed] = useState<CalculatorSeed | null>(null);
  const [leftTicketDraft, setLeftTicketDraft] = useState<CalculatorSeed | null>(null);
  const [rightTicketDraft, setRightTicketDraft] = useState<CalculatorSeed | null>(null);

  // Synced RSI indicator configuration state (persisted locally)
  const [rsiConfig, setRsiConfig] = useState<RsiConfig>(() => loadRsiConfig());
  const [showRsiModal, setShowRsiModal] = useState(false);

  const updateRsiConfig = (next: RsiConfig) => {
    setRsiConfig(next);
    saveRsiConfig(next);
  };

  // cTrader MCP server bridge state
  const [mcpConfigured, setMcpConfigured] = useState<boolean | null>(null);
  const [mcpTools, setMcpTools] = useState<Array<{ name: string; description?: string }>>([]);
  const [mcpSelectedTool, setMcpSelectedTool] = useState('');
  const [mcpArgsJson, setMcpArgsJson] = useState('{}');
  const [mcpLoading, setMcpLoading] = useState(false);
  const [mcpShowCatalog, setMcpShowCatalog] = useState(false);
  const [mcpOutput, setMcpOutput] = useState<string | null>(null);
  const [mcpError, setMcpError] = useState<string | null>(null);

  // Deriv API MCP server state (https://mcp-api.deriv.com/mcp)
  const [derivMcpEndpoint, setDerivMcpEndpoint] = useState<string>('https://mcp-api.deriv.com/mcp');
  const [derivMcpTools, setDerivMcpTools] = useState<
    Array<{ name: string; title?: string; description?: string }>
  >([]);
  const [derivMcpSelectedTool, setDerivMcpSelectedTool] = useState('');
  const [derivMcpArgsJson, setDerivMcpArgsJson] = useState('{"query":"ticks"}');
  const [derivMcpLoading, setDerivMcpLoading] = useState(false);
  const [derivMcpShowCatalog, setDerivMcpShowCatalog] = useState(false);
  const [derivMcpOutput, setDerivMcpOutput] = useState<string | null>(null);
  const [derivMcpError, setDerivMcpError] = useState<string | null>(null);

  // Regulated US-MX live payment rail status (Stripe + Bitso SPEI/BTC)
  const [paymentStatus, setPaymentStatus] = useState<{
    stripeConfigured: boolean;
    bitsoConfigured: boolean;
  }>({
    stripeConfigured: false,
    bitsoConfigured: false,
  });

  // Deriv cTrader FIX 4.4 session bridge state (demo.cfixapi.com:5212 / 5202)
  const [derivFixStatus, setDerivFixStatus] = useState<{
    status: 'disconnected' | 'connecting' | 'connected' | 'logged_on' | 'error';
    useTls: boolean;
    host: string;
    port: number;
    senderCompID: string;
    targetCompID: string;
    senderSubID: string;
    passwordConfigured: boolean;
    seqNum: number;
    lastHeartbeatAt: string | null;
    lastLogonAt: string | null;
    lastError: string | null;
    lastExecReport: string | null;
    recentMessages: Array<{
      at: string;
      direction: 'out' | 'in';
      msgType: string;
      label: string;
      summary: string;
    }>;
  } | null>(null);
  const [derivFixBusy, setDerivFixBusy] = useState(false);
  const [derivFixErr, setDerivFixErr] = useState<string | null>(null);
  const [mirrorTradesToFix, setMirrorTradesToFix] = useState(false);

  const feedClientRef = useRef<DerivMarketFeedClient | null>(null);
  const feedPausedRef = useRef(feedPaused);
  feedPausedRef.current = feedPaused;
  const granularityRef = useRef(granularity);
  granularityRef.current = granularity;
  const inFlightTradeIdsRef = useRef<Set<string>>(new Set());
  const potTriggerInFlightRef = useRef(false);
  const lastHandledPotTriggerMsRef = useRef<number>(0);

  // Start Deriv live market feed
  useEffect(() => {
    const client = new DerivMarketFeedClient({
      onStatus: setFeedMode,
      onInstruments: setInstruments,
      onTick: (instrumentId, price, bid, ask, epoch) => {
        if (feedPausedRef.current) return;
        setPrices((prev) => {
          setPrevPrices((old) => ({ ...old, [instrumentId]: prev[instrumentId] ?? price }));
          return { ...prev, [instrumentId]: price };
        });
        if (bid !== undefined || ask !== undefined) {
          setQuotes((prev) => ({ ...prev, [instrumentId]: { bid, ask } }));
        }
        const tickEpoch = epoch ?? Math.floor(Date.now() / 1000);
        setCandles((prev) => {
          const series = prev[instrumentId] ?? [];
          if (granularityRef.current <= 1) {
            const last = series[series.length - 1];
            if (last && last.epoch === tickEpoch && last.close === price) {
              return prev;
            }
            const open = last ? last.close : price;
            const nextCandle: MarketCandle = {
              epoch: tickEpoch,
              open,
              high: Math.max(open, price),
              low: Math.min(open, price),
              close: price,
            };
            return { ...prev, [instrumentId]: [...series.slice(-59), nextCandle] };
          }
          if (series.length === 0) return prev;
          const last = series[series.length - 1];
          const updated: MarketCandle = {
            ...last,
            high: Math.max(last.high, price),
            low: Math.min(last.low, price),
            close: price,
          };
          return { ...prev, [instrumentId]: [...series.slice(0, -1), updated] };
        });
      },
      onCandlesHistory: (instrumentId, history) => {
        if (feedPausedRef.current) return;
        setCandles((prev) => ({ ...prev, [instrumentId]: history.slice(-60) }));
      },
      onCandleUpdate: (instrumentId, candle) => {
        if (feedPausedRef.current || granularityRef.current <= 1) return;
        setCandles((prev) => {
          const series = prev[instrumentId] ?? [];
          if (series.length === 0) return { ...prev, [instrumentId]: [candle] };
          const last = series[series.length - 1];
          if (last.epoch === candle.epoch) {
            return { ...prev, [instrumentId]: [...series.slice(0, -1), candle] };
          }
          if (candle.epoch > last.epoch) {
            return { ...prev, [instrumentId]: [...series.slice(-59), candle] };
          }
          return prev;
        });
      },
    });

    feedClientRef.current = client;
    client.start(leftSymbol, granularity);
    return () => {
      client.stop();
      feedClientRef.current = null;
    };
  }, []);

  // Sync chart subscriptions for both left & right symbols
  useEffect(() => {
    feedClientRef.current?.setChartSubscriptions([leftSymbol, rightSymbol], granularity);
  }, [leftSymbol, rightSymbol, granularity]);

  // Simulated fallback ticks only when Deriv WebSocket is unreachable
  useEffect(() => {
    if (feedPaused || feedMode !== 'simulated') return;
    const timer = window.setInterval(() => {
      setPrices((prevPricesState) => {
        setPrevPrices(prevPricesState);
        const nextPrices: Record<string, number> = { ...prevPricesState };
        setCandles((prevCandles) => {
          const nextCandles: Record<string, MarketCandle[]> = { ...prevCandles };
          const nowEpoch = Math.floor(Date.now() / 1000);
          const alignedEpoch = nowEpoch - (nowEpoch % granularity);

          instruments.forEach((inst) => {
            const current = prevPricesState[inst.id] ?? inst.basePrice;
            const next = stepSimulatedPrice(inst, current);
            nextPrices[inst.id] = next;

            const series = prevCandles[inst.id] ?? [];
            if (series.length === 0) {
              nextCandles[inst.id] = [
                { epoch: alignedEpoch, open: next, high: next, low: next, close: next },
              ];
            } else {
              const last = series[series.length - 1];
              if (alignedEpoch > last.epoch) {
                nextCandles[inst.id] = [
                  ...series.slice(-59),
                  {
                    epoch: alignedEpoch,
                    open: last.close,
                    high: Math.max(last.close, next),
                    low: Math.min(last.close, next),
                    close: next,
                  },
                ];
              } else {
                nextCandles[inst.id] = [
                  ...series.slice(0, -1),
                  {
                    epoch: last.epoch,
                    open: last.open,
                    high: Math.max(last.high, next),
                    low: Math.min(last.low, next),
                    close: next,
                  },
                ];
              }
            }
          });
          return nextCandles;
        });
        return nextPrices;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [feedPaused, feedMode, instruments, granularity]);

  // Listen for secondary same-screen Friend Firebase Auth
  useEffect(() => {
    const unsub = onAuthStateChanged(friendAuth, async (fUser) => {
      if (!fUser) {
        setFriendDirUser(null);
        return;
      }
      if (currentUserId && fUser.uid === currentUserId) {
        setFriendAuthError(
          'That is the same account open on the left terminal. Choose a second account for your friend, or share the invite link.'
        );
        await signOut(friendAuth);
        setFriendDirUser(null);
        return;
      }
      try {
        const dir = await syncUserProfileOnDb(fUser, friendDb);
        setFriendDirUser(dir);
        setFriendAuthError(null);
        setShowFriendConnectPanel(false);
        if (roomId) {
          await joinTradingRoom(roomId, dir, friendDb);
        }
      } catch (err) {
        setFriendAuthError(err instanceof Error ? err.message : 'Unable to sign in friend.');
      }
    });
    return unsub;
  }, [currentUserId, roomId]);

  // Ensure/load primary user's default TradingRoom when signed in
  useEffect(() => {
    if (!currentUserId) {
      setRoom(null);
      setMembers([]);
      setRoomTrades([]);
      setRoomActivity([]);
      return;
    }

    const userObj: UserDirectory = currentUser ?? {
      uid: currentUserId,
      displayName: auth.currentUser?.displayName || 'Trader',
      avatarUrl: auth.currentUser?.photoURL || undefined,
      role: 'member',
      updatedAt: Timestamp.now(),
    };

    let active = true;
    setRoomLoading(true);
    setRoomError(null);
    const urlRoom = new URLSearchParams(window.location.search).get('room');

    ensureDefaultTradingRoom(userObj, urlRoom || roomId, db)
      .then((resolvedId) => {
        if (active) setRoomId(resolvedId);
      })
      .catch((err) => {
        if (active) setRoomError(err instanceof Error ? err.message : 'Unable to load co-trade room.');
      })
      .finally(() => {
        if (active) setRoomLoading(false);
      });

    return () => {
      active = false;
    };
  }, [currentUserId]);

  // Real-time Firestore listeners for the active TradingRoom, Members, Trades, Activity
  useEffect(() => {
    if (!currentUserId || !roomId) return;

    const unsubRoom = onSnapshot(
      doc(db, 'tradingRooms', roomId),
      (snap) => {
        if (snap.exists()) {
          setRoom(snap.data() as TradingRoom);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `tradingRooms/${roomId}`)
    );

    const unsubMembers = onSnapshot(
      query(collection(db, 'tradingRooms', roomId, 'members'), limit(10)),
      (snap) => {
        setMembers(snap.docs.map((d) => d.data() as RoomMember));
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `tradingRooms/${roomId}/members`)
    );

    const unsubTrades = onSnapshot(
      query(
        collection(db, 'tradingRooms', roomId, 'trades'),
        orderBy('openedAt', 'desc'),
        limit(120)
      ),
      (snap) => {
        setRoomTrades(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<RoomTrade, 'id'>),
          }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `tradingRooms/${roomId}/trades`)
    );

    const unsubActivity = onSnapshot(
      query(
        collection(db, 'tradingRooms', roomId, 'activity'),
        orderBy('createdAt', 'desc'),
        limit(50)
      ),
      (snap) => {
        setRoomActivity(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<RoomActivity, 'id'>),
          }))
        );
      },
      (err) => handleFirestoreError(err, OperationType.LIST, `tradingRooms/${roomId}/activity`)
    );

    return () => {
      unsubRoom();
      unsubMembers();
      unsubTrades();
      unsubActivity();
    };
  }, [currentUserId, roomId]);

  // Check cTrader MCP and live US-MX payment rail status
  useEffect(() => {
    let active = true;
    fetch('/api/ctrader/status')
      .then((r) => (r.ok ? r.json() : { configured: false }))
      .then((d: { configured?: boolean }) => {
        if (active) setMcpConfigured(Boolean(d?.configured));
      })
      .catch(() => {
        if (active) setMcpConfigured(false);
      });

    fetch('/api/payments/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { stripeConfigured?: boolean; bitsoConfigured?: boolean } | null) => {
        if (active && d) {
          setPaymentStatus({
            stripeConfigured: Boolean(d.stripeConfigured),
            bitsoConfigured: Boolean(d.bitsoConfigured),
          });
        }
      })
      .catch(() => undefined);

    fetch('/api/deriv-fix/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && d) setDerivFixStatus(d);
      })
      .catch(() => undefined);

    fetch('/api/deriv-mcp/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { endpoint?: string } | null) => {
        if (active && d?.endpoint) setDerivMcpEndpoint(d.endpoint);
      })
      .catch(() => undefined);

    return () => {
      active = false;
    };
  }, []);

  // Poll Deriv FIX status while panel is open or session is active
  useEffect(() => {
    if (activeTopPanel !== 'fix' && derivFixStatus?.status !== 'logged_on') return;
    let active = true;
    const poll = () => {
      fetch('/api/deriv-fix/status')
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (active && d) setDerivFixStatus(d);
        })
        .catch(() => undefined);
    };
    const timer = window.setInterval(poll, 4000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [activeTopPanel, derivFixStatus?.status]);

  const primaryMember = useMemo(
    () => members.find((m) => m.userId === currentUserId) ?? null,
    [members, currentUserId]
  );

  // Friend member on the right pane: prefer same-screen friendDirUser, else any other member in the room
  const partnerMember = useMemo(() => {
    if (friendDirUser) {
      return members.find((m) => m.userId === friendDirUser.uid) ?? null;
    }
    return members.find((m) => m.userId !== currentUserId) ?? null;
  }, [members, friendDirUser, currentUserId]);

  // Keep remote partner's active symbol synced on right chart if they aren't local
  useEffect(() => {
    if (!friendDirUser && partnerMember?.activeSymbol) {
      setRightSymbol(partnerMember.activeSymbol);
    }
  }, [friendDirUser, partnerMember?.activeSymbol]);

  const primaryTradeRows = useMemo(() => {
    if (!currentUserId) return guestTrades;
    return roomTrades.filter((t) => t.userId === currentUserId).map(mapRoomTradeToRow);
  }, [currentUserId, guestTrades, roomTrades]);

  const partnerTradeRows = useMemo(() => {
    if (!currentUserId || !partnerMember) return rightGuestTrades;
    return roomTrades.filter((t) => t.userId === partnerMember.userId).map(mapRoomTradeToRow);
  }, [currentUserId, partnerMember, roomTrades, rightGuestTrades]);

  const roomOpenTrades = useMemo(
    () => roomTrades.filter((t) => t.status === 'open'),
    [roomTrades]
  );

  // Keep Pot Limit inputs synced when opening or updating room limits
  useEffect(() => {
    if (!room) return;
    if (room.potStopLoss !== undefined) setPotSlInput(String(room.potStopLoss));
    if (room.potTakeProfit !== undefined) setPotTpInput(String(room.potTakeProfit));
    if (room.potAutoDepositPercent !== undefined) setPotAutoDepositPct(room.potAutoDepositPercent);
    if (room.potLimitsEnabled !== undefined) setPotLimitsArmed(room.potLimitsEnabled);
  }, [
    room?.potStopLoss,
    room?.potTakeProfit,
    room?.potAutoDepositPercent,
    room?.potLimitsEnabled,
  ]);

  const getTradeExitSnapshot = (
    trade: Pick<UnifiedTradeRow, 'symbol' | 'side' | 'entryPrice' | 'stake'>
  ) => {
    const inst = instruments.find((i) => i.id === trade.symbol);
    const decimals = inst?.decimals ?? 2;
    const spread = inst?.spread ?? 0.35;
    const base = prices[trade.symbol] ?? trade.entryPrice;
    const q = quotes[trade.symbol];
    const bid = q?.bid ?? base;
    const ask = q?.ask ?? bid + spread;
    const closePrice = Number((trade.side === 'buy' ? bid : ask).toFixed(decimals));
    const pnl = computeTradeFloatingPnl(trade, bid, ask);
    return { closePrice, pnl, decimals };
  };

  const combinedRoomFloatingPnl = useMemo(() => {
    return roomOpenTrades.reduce((sum, trade) => {
      const { pnl } = getTradeExitSnapshot(trade);
      return sum + pnl;
    }, 0);
  }, [roomOpenTrades, prices, quotes, instruments]);

  const flattenLocalTradesForPotLimit = async (
    reason: 'stop_loss' | 'take_profit',
    autoDepositPercent: number,
    triggerMs: number
  ) => {
    if (!roomId) return;
    const closeReason: TradeCloseReason =
      reason === 'stop_loss' ? 'pot_stop_loss' : 'pot_take_profit';

    const localCandidates = roomOpenTrades.filter((t) => {
      const isPrimaryOwned = Boolean(currentUserId && t.userId === currentUserId);
      const isLocalFriendOwned = Boolean(friendDirUser && t.userId === friendDirUser.uid);
      if (!isPrimaryOwned && !isLocalFriendOwned) return false;
      const openedMs = t.openedAt?.toMillis?.() ?? 0;
      return openedMs === 0 || openedMs <= triggerMs + 2500;
    });

    if (localCandidates.length === 0) return;

    let totalAutoDeposited = 0;
    await Promise.all(
      localCandidates.map(async (trade) => {
        if (inFlightTradeIdsRef.current.has(trade.id)) return;
        inFlightTradeIdsRef.current.add(trade.id);
        const targetDb = friendDirUser && trade.userId === friendDirUser.uid ? friendDb : db;
        const { closePrice, pnl } = getTradeExitSnapshot(trade);
        try {
          await closeRoomTrade(
            {
              roomId,
              tradeId: trade.id,
              uid: trade.userId,
              closePrice,
              pnl,
              closeReason,
            },
            targetDb
          );

          if (reason === 'take_profit' && pnl > 0 && autoDepositPercent > 0) {
            const shareAmt = Number(((pnl * autoDepositPercent) / 100).toFixed(2));
            if (shareAmt >= 0.01) {
              await contributeToSharedPot(
                {
                  roomId,
                  uid: trade.userId,
                  userName: trade.userName,
                  amount: shareAmt,
                  useProfitsFirst: true,
                  currency: room?.currency ?? 'MXN',
                  note: `Auto Pot TP (${autoDepositPercent}% of +${pnl.toFixed(2)})`,
                },
                targetDb
              );
              totalAutoDeposited = Number((totalAutoDeposited + shareAmt).toFixed(2));
            }
          }
        } catch {
          // ignore if already closed remotely
        } finally {
          inFlightTradeIdsRef.current.delete(trade.id);
        }
      })
    );

    const curr = room?.currency ?? 'MXN';
    if (reason === 'take_profit') {
      setTopBannerMsg(
        totalAutoDeposited > 0
          ? `Pot Take-Profit triggered: closed positions and swept ${formatMoney(totalAutoDeposited, curr)} into the Shared Pot.`
          : 'Pot Take-Profit triggered: open positions closed automatically.'
      );
    } else {
      setTopBannerErr('Pot Stop-Loss limit reached: open positions closed automatically to protect funds.');
    }
  };

  // Automatic Engine 1: Individual Position SL / TP Monitor (Primary, Local Friend, Left & Right Practice)
  useEffect(() => {
    if (feedPaused) return;

    if (!currentUserId) {
      const openGuest = guestTrades.filter(
        (t) => t.status === 'open' && (t.stopLoss !== undefined || t.takeProfit !== undefined)
      );
      if (openGuest.length > 0) {
        const triggered: Array<{
          trade: UnifiedTradeRow;
          closePrice: number;
          pnl: number;
          reason: 'stop_loss' | 'take_profit';
          decimals: number;
        }> = [];

        openGuest.forEach((trade) => {
          const { closePrice, pnl, decimals } = getTradeExitSnapshot(trade);
          const hitSl =
            trade.stopLoss !== undefined &&
            (trade.side === 'buy' ? closePrice <= trade.stopLoss : closePrice >= trade.stopLoss);
          const hitTp =
            !hitSl &&
            trade.takeProfit !== undefined &&
            (trade.side === 'buy' ? closePrice >= trade.takeProfit : closePrice <= trade.takeProfit);
          if (hitSl || hitTp) {
            triggered.push({
              trade,
              closePrice,
              pnl,
              reason: hitSl ? 'stop_loss' : 'take_profit',
              decimals,
            });
          }
        });

        if (triggered.length > 0) {
          const closeMap = new Map(triggered.map((item) => [item.trade.id, item]));
          let totalPnlDelta = 0;
          let totalProfitGain = 0;
          triggered.forEach((item) => {
            totalPnlDelta += item.pnl;
            if (item.pnl > 0) totalProfitGain += item.pnl;
          });

          const nextBal = Math.max(0, Number((guestBalance + totalPnlDelta).toFixed(2)));
          setGuestBalance(nextBal);
          saveGuestBalance(nextBal);
          if (totalProfitGain > 0) {
            setGuestProfit((p) => Number((p + totalProfitGain).toFixed(2)));
          }
          setGuestTrades((prev) => {
            const next = prev.map((t) => {
              const hit = closeMap.get(t.id);
              if (!hit) return t;
              return {
                ...t,
                status: 'closed' as const,
                closePrice: hit.closePrice,
                pnl: hit.pnl,
                closeReason: hit.reason,
              };
            });
            saveGuestTrades(next);
            return next;
          });
          const first = triggered[0];
          setTopBannerMsg(
            `Auto ${first.reason === 'stop_loss' ? 'Stop-Loss' : 'Take-Profit'} closed ${first.trade.side.toUpperCase()} ${first.trade.symbolName} @ ${first.closePrice.toFixed(first.decimals)} (${first.pnl >= 0 ? '+' : ''}${first.pnl.toFixed(2)} MXN)`
          );
        }
      }
    }

    if (!currentUserId || !partnerMember) {
      const openRight = rightGuestTrades.filter(
        (t) => t.status === 'open' && (t.stopLoss !== undefined || t.takeProfit !== undefined)
      );
      if (openRight.length > 0) {
        const triggeredRight: Array<{
          trade: UnifiedTradeRow;
          closePrice: number;
          pnl: number;
          reason: 'stop_loss' | 'take_profit';
          decimals: number;
        }> = [];

        openRight.forEach((trade) => {
          const { closePrice, pnl, decimals } = getTradeExitSnapshot(trade);
          const hitSl =
            trade.stopLoss !== undefined &&
            (trade.side === 'buy' ? closePrice <= trade.stopLoss : closePrice >= trade.stopLoss);
          const hitTp =
            !hitSl &&
            trade.takeProfit !== undefined &&
            (trade.side === 'buy' ? closePrice >= trade.takeProfit : closePrice <= trade.takeProfit);
          if (hitSl || hitTp) {
            triggeredRight.push({
              trade,
              closePrice,
              pnl,
              reason: hitSl ? 'stop_loss' : 'take_profit',
              decimals,
            });
          }
        });

        if (triggeredRight.length > 0) {
          const closeMap = new Map(triggeredRight.map((item) => [item.trade.id, item]));
          let totalPnlDelta = 0;
          let totalProfitGain = 0;
          triggeredRight.forEach((item) => {
            totalPnlDelta += item.pnl;
            if (item.pnl > 0) totalProfitGain += item.pnl;
          });

          const nextBal = Math.max(0, Number((rightGuestBalance + totalPnlDelta).toFixed(2)));
          setRightGuestBalance(nextBal);
          saveGuestBalance(nextBal, RIGHT_GUEST_BAL_KEY);
          if (totalProfitGain > 0) {
            setRightGuestProfit((p) => Number((p + totalProfitGain).toFixed(2)));
          }
          setRightGuestTrades((prev) => {
            const next = prev.map((t) => {
              const hit = closeMap.get(t.id);
              if (!hit) return t;
              return {
                ...t,
                status: 'closed' as const,
                closePrice: hit.closePrice,
                pnl: hit.pnl,
                closeReason: hit.reason,
              };
            });
            saveGuestTrades(next, RIGHT_GUEST_TRADES_KEY);
            return next;
          });
          const first = triggeredRight[0];
          setTopBannerMsg(
            `Friend Practice: Auto ${first.reason === 'stop_loss' ? 'Stop-Loss' : 'Take-Profit'} closed ${first.trade.side.toUpperCase()} ${first.trade.symbolName} @ ${first.closePrice.toFixed(first.decimals)} (${first.pnl >= 0 ? '+' : ''}${first.pnl.toFixed(2)} MXN)`
          );
        }
      }
    }

    if (!currentUserId || !roomId) return;
    const localWithLimits = roomOpenTrades.filter(
      (t) =>
        (t.userId === currentUserId || (friendDirUser && t.userId === friendDirUser.uid)) &&
        (t.stopLoss !== undefined || t.takeProfit !== undefined)
    );
    if (localWithLimits.length === 0) return;

    localWithLimits.forEach((trade) => {
      if (inFlightTradeIdsRef.current.has(trade.id)) return;
      const { closePrice, pnl, decimals } = getTradeExitSnapshot(trade);
      const hitSl =
        trade.stopLoss !== undefined &&
        (trade.side === 'buy' ? closePrice <= trade.stopLoss : closePrice >= trade.stopLoss);
      const hitTp =
        !hitSl &&
        trade.takeProfit !== undefined &&
        (trade.side === 'buy' ? closePrice >= trade.takeProfit : closePrice <= trade.takeProfit);

      if (!hitSl && !hitTp) return;

      const reason: 'stop_loss' | 'take_profit' = hitSl ? 'stop_loss' : 'take_profit';
      const targetDb = friendDirUser && trade.userId === friendDirUser.uid ? friendDb : db;
      inFlightTradeIdsRef.current.add(trade.id);

      void closeRoomTrade(
        {
          roomId,
          tradeId: trade.id,
          uid: trade.userId,
          closePrice,
          pnl,
          closeReason: reason,
        },
        targetDb
      )
        .then(() => {
          setTopBannerMsg(
            `${trade.userName}: Auto ${reason === 'stop_loss' ? 'Stop-Loss' : 'Take-Profit'} closed ${trade.side.toUpperCase()} ${trade.symbolName} @ ${closePrice.toFixed(decimals)} (${pnl >= 0 ? '+' : ''}${pnl.toFixed(2)} ${trade.currency})`
          );
        })
        .catch(() => {
          // ignore transient/already closed
        })
        .finally(() => {
          inFlightTradeIdsRef.current.delete(trade.id);
        });
    });
  }, [
    prices,
    quotes,
    feedPaused,
    currentUserId,
    roomId,
    friendDirUser,
    partnerMember,
    roomOpenTrades,
    guestTrades,
    rightGuestTrades,
  ]);

  // Automatic Engine 2: Shared Trading Pot SL / TP Monitor & Cross-Device Trigger Sync
  useEffect(() => {
    if (feedPaused || !currentUserId || !roomId || !room) return;

    // 1. Handle recent remote trigger fired by partner on another device
    if (room.potAutoTriggeredReason && room.potAutoTriggeredAt) {
      const trigMs = room.potAutoTriggeredAt.toMillis();
      if (trigMs > lastHandledPotTriggerMsRef.current && Date.now() - trigMs < 20000) {
        lastHandledPotTriggerMsRef.current = trigMs;
        void flattenLocalTradesForPotLimit(
          room.potAutoTriggeredReason,
          room.potAutoDepositPercent ?? 50,
          trigMs
        );
        return;
      }
    }

    // 2. Evaluate active Shared Pot SL / TP against combined live room P&L
    if (!room.potLimitsEnabled || roomOpenTrades.length === 0 || potTriggerInFlightRef.current) {
      return;
    }

    const hitPotSl =
      typeof room.potStopLoss === 'number' &&
      room.potStopLoss > 0 &&
      combinedRoomFloatingPnl <= -room.potStopLoss;
    const hitPotTp =
      !hitPotSl &&
      typeof room.potTakeProfit === 'number' &&
      room.potTakeProfit > 0 &&
      combinedRoomFloatingPnl >= room.potTakeProfit;

    if (!hitPotSl && !hitPotTp) return;

    const reason: 'stop_loss' | 'take_profit' = hitPotSl ? 'stop_loss' : 'take_profit';
    const actorUid = primaryMember?.userId ?? currentUserId;
    const actorName = primaryMember?.displayName || currentUser?.displayName || 'Trader';

    potTriggerInFlightRef.current = true;
    void triggerSharedPotLimit(
      {
        roomId,
        uid: actorUid,
        userName: actorName,
        reason,
        triggerPnl: combinedRoomFloatingPnl,
        currency: room.currency,
      },
      db
    )
      .then(async (res) => {
        if (res.triggered) {
          lastHandledPotTriggerMsRef.current = res.triggeredAtMs;
          await flattenLocalTradesForPotLimit(
            reason,
            room.potAutoDepositPercent ?? 50,
            res.triggeredAtMs
          );
        }
      })
      .finally(() => {
        potTriggerInFlightRef.current = false;
      });
  }, [
    prices,
    quotes,
    feedPaused,
    currentUserId,
    roomId,
    room,
    roomOpenTrades,
    combinedRoomFloatingPnl,
    friendDirUser,
    primaryMember,
  ]);

  const handleFriendSignIn = async () => {
    if (!currentUserId || !roomId) {
      onRequestSignIn?.();
      return;
    }
    setFriendSigningIn(true);
    setFriendAuthError(null);
    setFriendDisabledProvider(null);
    setFriendAuthNotice(null);
    void executeRecaptchaAction('LOGIN');
    try {
      await signInWithPopup(friendAuth, friendGoogleProvider);
    } catch (err) {
      if (extractFirebaseAuthCode(err) === 'auth/operation-not-allowed') {
        setFriendDisabledProvider('google');
      }
      setFriendAuthError(formatFirebaseAuthError(err, 'google'));
    } finally {
      setFriendSigningIn(false);
    }
  };

  const handleFriendFacebookSignIn = async () => {
    if (!currentUserId || !roomId) {
      onRequestSignIn?.();
      return;
    }
    setFriendSigningIn(true);
    setFriendAuthError(null);
    setFriendDisabledProvider(null);
    setFriendAuthNotice(null);
    void executeRecaptchaAction('LOGIN');
    try {
      await signInWithPopup(friendAuth, friendFacebookProvider);
    } catch (err) {
      if (extractFirebaseAuthCode(err) === 'auth/operation-not-allowed') {
        setFriendDisabledProvider('facebook');
      }
      setFriendAuthError(formatFirebaseAuthError(err, 'facebook'));
    } finally {
      setFriendSigningIn(false);
    }
  };

  const handleFriendManualSignIn = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUserId || !roomId) return;
    setFriendSigningIn(true);
    setFriendAuthError(null);
    setFriendDisabledProvider(null);
    setFriendAuthNotice(null);
    try {
      await verifyRecaptchaAction('LOGIN');
      await signInManualAccount({
        identifier: friendIdentifier.trim(),
        password: friendPassword,
        targetAuth: friendAuth,
        targetDb: friendDb,
      });
    } catch (err) {
      if (extractFirebaseAuthCode(err) === 'auth/operation-not-allowed') {
        setFriendDisabledProvider('email_password');
      }
      setFriendAuthError(formatFirebaseAuthError(err, 'email_password'));
    } finally {
      setFriendSigningIn(false);
    }
  };

  const handleFriendManualSignUp = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUserId || !roomId) return;
    setFriendSigningIn(true);
    setFriendAuthError(null);
    setFriendDisabledProvider(null);
    setFriendAuthNotice(null);
    try {
      await verifyRecaptchaAction('SIGNUP');
      await registerManualAccount({
        username: friendSignupUsername.trim(),
        email: friendSignupEmail.trim(),
        password: friendPassword,
        targetAuth: friendAuth,
        targetDb: friendDb,
      });
    } catch (err) {
      if (extractFirebaseAuthCode(err) === 'auth/operation-not-allowed') {
        setFriendDisabledProvider('email_password');
      }
      setFriendAuthError(formatFirebaseAuthError(err, 'email_password'));
    } finally {
      setFriendSigningIn(false);
    }
  };

  const handleFriendResetPassword = async () => {
    if (!friendIdentifier.trim()) {
      setFriendAuthError('Enter your friend username or email first to send a reset email.');
      return;
    }
    setFriendSigningIn(true);
    setFriendAuthError(null);
    setFriendDisabledProvider(null);
    setFriendAuthNotice(null);
    try {
      await verifyRecaptchaAction('PASSWORD_RESET');
      const sentTo = await sendManualPasswordReset({
        identifier: friendIdentifier.trim(),
        targetAuth: friendAuth,
        targetDb: friendDb,
      });
      setFriendAuthNotice(`Reset email sent to ${sentTo}.`);
    } catch (err) {
      if (extractFirebaseAuthCode(err) === 'auth/operation-not-allowed') {
        setFriendDisabledProvider('email_password');
      }
      setFriendAuthError(formatFirebaseAuthError(err, 'email_password'));
    } finally {
      setFriendSigningIn(false);
    }
  };

  const handleJoinByCode = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!currentUserId || !joinCodeInput.trim()) return;
    setRoomError(null);
    setRoomLoading(true);
    try {
      const userObj: UserDirectory = currentUser ?? {
        uid: currentUserId,
        displayName: auth.currentUser?.displayName || 'Trader',
        role: 'member',
        updatedAt: Timestamp.now(),
      };
      const joined = await joinTradingRoom(joinCodeInput.trim(), userObj, db);
      setRoomId(joined);
      if (friendDirUser) {
        await joinTradingRoom(joined, friendDirUser, friendDb);
      }
      setJoinCodeInput('');
      setTopBannerMsg(`Joined room ${joined}.`);
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : 'Could not join room.');
    } finally {
      setRoomLoading(false);
    }
  };

  const handleCreateNewRoom = async () => {
    if (!currentUserId) return;
    setRoomError(null);
    setRoomLoading(true);
    try {
      const userObj: UserDirectory = currentUser ?? {
        uid: currentUserId,
        displayName: auth.currentUser?.displayName || 'Trader',
        role: 'member',
        updatedAt: Timestamp.now(),
      };
      const createdId = await createTradingRoom(userObj, 'Boom 50 Co-Trade Room', db);
      setRoomId(createdId);
      if (friendDirUser) {
        await joinTradingRoom(createdId, friendDirUser, friendDb);
      }
      setTopBannerMsg(`Created new room ${createdId}.`);
    } catch (err) {
      setRoomError(err instanceof Error ? err.message : 'Unable to create room.');
    } finally {
      setRoomLoading(false);
    }
  };

  const handleCopyInvite = () => {
    if (!roomId) return;
    const url = `${window.location.origin}/?room=${encodeURIComponent(roomId)}`;
    void navigator.clipboard.writeText(url);
    setCopiedInvite(true);
    window.setTimeout(() => setCopiedInvite(false), 2000);
  };

  const handleTopSendFunds = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomId || !currentUserId || !primaryMember || !partnerMember) return;
    setTopBannerErr(null);
    setTopBannerMsg(null);
    const amt = Number(topSendAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setTopBannerErr('Enter a valid amount greater than 0.');
      return;
    }
    setTopSending(true);
    try {
      await sendFundsToFriend(
        {
          roomId,
          fromUid: currentUserId,
          fromName: primaryMember.displayName,
          toUid: partnerMember.userId,
          toName: partnerMember.displayName,
          amount: amt,
          currency: room?.currency ?? 'MXN',
          note: topSendNote,
        },
        db
      );
      setTopBannerMsg(`Sent ${formatMoney(amt, room?.currency ?? 'MXN')} to ${partnerMember.displayName}.`);
      setTopSendNote('');
      setActiveTopPanel('none');
    } catch (err) {
      setTopBannerErr(err instanceof Error ? err.message : 'Transfer failed.');
    } finally {
      setTopSending(false);
    }
  };

  const handleTopAddPot = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomId || !currentUserId || !primaryMember) return;
    setTopBannerErr(null);
    setTopBannerMsg(null);
    const amt = Number(topPotAmount);
    if (!Number.isFinite(amt) || amt <= 0) {
      setTopBannerErr('Enter a valid pot amount.');
      return;
    }
    setTopPotBusy(true);
    try {
      await contributeToSharedPot(
        {
          roomId,
          uid: currentUserId,
          userName: primaryMember.displayName,
          amount: amt,
          useProfitsFirst: topPotProfitOnly,
          currency: room?.currency ?? 'MXN',
          note: 'Profit share contribution',
        },
        db
      );
      setTopBannerMsg(`Added ${formatMoney(amt, room?.currency ?? 'MXN')} to Shared Pot.`);
      setActiveTopPanel('none');
    } catch (err) {
      setTopBannerErr(err instanceof Error ? err.message : 'Pot deposit failed.');
    } finally {
      setTopPotBusy(false);
    }
  };

  const handleTopRequestPotWithdraw = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomId || !currentUserId || !primaryMember) return;
    setTopBannerErr(null);
    setTopBannerMsg(null);
    const fallbackFull = Number((room?.potBalance ?? 0).toFixed(2));
    const amt = topWithdrawAmount.trim() ? Number(topWithdrawAmount) : fallbackFull;
    if (!Number.isFinite(amt) || amt <= 0) {
      setTopBannerErr('Enter a valid withdrawal amount greater than 0.');
      return;
    }
    setTopPotBusy(true);
    try {
      await requestSharedPotWithdrawal(
        {
          roomId,
          uid: currentUserId,
          userName: primaryMember.displayName,
          amount: amt,
          mode: topWithdrawMode,
          currency: room?.currency ?? 'MXN',
        },
        db
      );
      setTopBannerMsg(
        `Proposed withdrawing ${formatMoney(amt, room?.currency ?? 'MXN')} from Shared Pot. Waiting for partner agreement.`
      );
      setActiveTopPanel('none');
    } catch (err) {
      setTopBannerErr(err instanceof Error ? err.message : 'Could not propose withdrawal.');
    } finally {
      setTopPotBusy(false);
    }
  };

  const handleTopApprovePotWithdraw = async () => {
    if (!roomId || !currentUserId || !primaryMember) return;
    setTopBannerErr(null);
    setTopBannerMsg(null);
    setTopPotBusy(true);
    try {
      const res = await approveSharedPotWithdrawal(
        {
          roomId,
          uid: currentUserId,
          userName: primaryMember.displayName,
          currency: room?.currency ?? 'MXN',
        },
        db
      );
      setTopBannerMsg(
        res.executed
          ? `Both traders agreed! Released ${formatMoney(res.amount, room?.currency ?? 'MXN')} from Shared Pot.`
          : 'Agreement recorded. Waiting for remaining trader.'
      );
    } catch (err) {
      setTopBannerErr(err instanceof Error ? err.message : 'Could not approve withdrawal.');
    } finally {
      setTopPotBusy(false);
    }
  };

  const handleTopCancelPotWithdraw = async () => {
    if (!roomId || !currentUserId || !primaryMember) return;
    setTopBannerErr(null);
    setTopBannerMsg(null);
    setTopPotBusy(true);
    try {
      await cancelSharedPotWithdrawal(
        {
          roomId,
          uid: currentUserId,
          userName: primaryMember.displayName,
          currency: room?.currency ?? 'MXN',
        },
        db
      );
      setTopBannerMsg('Shared Pot withdrawal proposal cleared.');
    } catch (err) {
      setTopBannerErr(err instanceof Error ? err.message : 'Could not cancel proposal.');
    } finally {
      setTopPotBusy(false);
    }
  };

  const handleSavePotLimits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomId || !currentUserId) return;
    setTopBannerErr(null);
    setTopBannerMsg(null);
    const sl = potSlInput.trim() ? Number(potSlInput) : undefined;
    const tp = potTpInput.trim() ? Number(potTpInput) : undefined;

    if (sl !== undefined && (!Number.isFinite(sl) || sl <= 0)) {
      setTopBannerErr('Pot Stop-Loss limit must be greater than 0.');
      return;
    }
    if (tp !== undefined && (!Number.isFinite(tp) || tp <= 0)) {
      setTopBannerErr('Pot Take-Profit target must be greater than 0.');
      return;
    }
    if (sl === undefined && tp === undefined) {
      setTopBannerErr('Set at least a Pot Stop-Loss or Pot Take-Profit value.');
      return;
    }

    setSavingPotLimits(true);
    try {
      await updateTradingRoomPotLimits(
        {
          roomId,
          potStopLoss: sl,
          potTakeProfit: tp,
          potLimitsEnabled: potLimitsArmed,
          potAutoDepositPercent: potAutoDepositPct,
        },
        db
      );
      setTopBannerMsg(
        potLimitsArmed
          ? `Shared Pot Auto-Guard armed (${sl ? `SL -${sl.toFixed(0)}` : ''}${sl && tp ? ' / ' : ''}${tp ? `TP +${tp.toFixed(0)}` : ''} ${room?.currency ?? 'MXN'}).`
          : 'Shared Pot limits saved (paused).'
      );
      setActiveTopPanel('none');
    } catch (err) {
      setTopBannerErr(err instanceof Error ? err.message : 'Unable to save pot limits.');
    } finally {
      setSavingPotLimits(false);
    }
  };

  const handleClearPotLimits = async () => {
    if (!roomId || !currentUserId) return;
    setTopBannerErr(null);
    setTopBannerMsg(null);
    setSavingPotLimits(true);
    try {
      await updateTradingRoomPotLimits(
        {
          roomId,
          potStopLoss: undefined,
          potTakeProfit: undefined,
          potLimitsEnabled: false,
          potAutoDepositPercent: potAutoDepositPct,
        },
        db
      );
      setPotSlInput('');
      setPotTpInput('');
      setPotLimitsArmed(false);
      setTopBannerMsg('Shared Pot automatic SL/TP limits cleared.');
      setActiveTopPanel('none');
    } catch (err) {
      setTopBannerErr(err instanceof Error ? err.message : 'Unable to clear pot limits.');
    } finally {
      setSavingPotLimits(false);
    }
  };

  const loadMcpTools = async () => {
    if (!currentUserId) return;
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) return;
    setMcpLoading(true);
    setMcpError(null);
    try {
      const res = await fetch('/api/ctrader/tools', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = (await res.json()) as {
        tools?: Array<{ name: string; description?: string }>;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Failed to load MCP tools.');
      const list = Array.isArray(data.tools) ? data.tools : [];
      setMcpTools(list);
      if (list.length > 0 && !mcpSelectedTool) setMcpSelectedTool(list[0].name);
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'Unable to reach cTrader MCP.');
    } finally {
      setMcpLoading(false);
    }
  };

  const handleRunMcpTool = async () => {
    if (!currentUserId || !mcpSelectedTool) return;
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) return;
    let parsedArgs: Record<string, unknown> = {};
    try {
      const candidate = JSON.parse(mcpArgsJson || '{}');
      if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
        throw new Error('Arguments must be a JSON object.');
      }
      parsedArgs = candidate as Record<string, unknown>;
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'Invalid JSON arguments.');
      return;
    }
    setMcpLoading(true);
    setMcpError(null);
    try {
      const res = await fetch('/api/ctrader/call', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ toolName: mcpSelectedTool, args: parsedArgs }),
      });
      const data = (await res.json()) as { result?: unknown; error?: string };
      if (!res.ok) throw new Error(data.error || 'MCP call failed.');
      setMcpOutput(JSON.stringify(data.result ?? data, null, 2));
    } catch (err) {
      setMcpError(err instanceof Error ? err.message : 'MCP call failed.');
    } finally {
      setMcpLoading(false);
    }
  };

  const refreshDerivFixStatus = async () => {
    setDerivFixErr(null);
    try {
      const res = await fetch('/api/deriv-fix/status');
      if (res.ok) {
        setDerivFixStatus(await res.json());
      }
    } catch {
      setDerivFixErr('Unable to fetch Deriv FIX status.');
    }
  };

  const handleConnectDerivFix = async (transport: 'ssl' | 'plaintext') => {
    if (!currentUserId) return;
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) return;
    setDerivFixBusy(true);
    setDerivFixErr(null);
    try {
      const res = await fetch('/api/deriv-fix/connect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ transport }),
      });
      const data = (await res.json()) as { error?: string; state?: typeof derivFixStatus } & Record<string, unknown>;
      if (data.state) {
        setDerivFixStatus(data.state);
      } else if (res.ok && 'status' in data) {
        setDerivFixStatus(data as unknown as typeof derivFixStatus);
      }
      if (!res.ok) {
        throw new Error(data.error || 'Deriv FIX connection failed.');
      }
      setTopBannerMsg(
        `Connected to Deriv FIX 4.4 (${transport === 'ssl' ? 'demo.cfixapi.com:5212 SSL' : 'demo.cfixapi.com:5202 Plain'}).`
      );
    } catch (err) {
      setDerivFixErr(err instanceof Error ? err.message : 'Unable to connect Deriv FIX.');
    } finally {
      setDerivFixBusy(false);
    }
  };

  const handleDisconnectDerivFix = async () => {
    if (!currentUserId) return;
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) return;
    setDerivFixBusy(true);
    setDerivFixErr(null);
    try {
      const res = await fetch('/api/deriv-fix/disconnect', {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      if (res.ok) {
        setDerivFixStatus(await res.json());
      }
      setMirrorTradesToFix(false);
    } catch (err) {
      setDerivFixErr(err instanceof Error ? err.message : 'Disconnect failed.');
    } finally {
      setDerivFixBusy(false);
    }
  };

  const handleHeartbeatDerivFix = async () => {
    if (!currentUserId) return;
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) return;
    setDerivFixBusy(true);
    setDerivFixErr(null);
    try {
      const res = await fetch('/api/deriv-fix/heartbeat', {
        method: 'POST',
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = (await res.json()) as { error?: string } & Record<string, unknown>;
      if (!res.ok) throw new Error(data.error || 'TestRequest failed.');
      setDerivFixStatus(data as unknown as typeof derivFixStatus);
    } catch (err) {
      setDerivFixErr(err instanceof Error ? err.message : 'Heartbeat ping failed.');
    } finally {
      setDerivFixBusy(false);
    }
  };

  const defaultArgsForDerivMcpTool = (toolName: string): string => {
    switch (toolName) {
      case 'search_endpoints':
        return '{"query":"ticks"}';
      case 'get_schema':
        return '{"endpoint_id":"ticks","direction":"request","format":"json"}';
      case 'search_docs':
        return '{"query":"boom"}';
      default:
        return '{}';
    }
  };

  const formatMcpResultText = (result: unknown): string => {
    if (
      typeof result === 'object' &&
      result !== null &&
      'content' in result &&
      Array.isArray((result as { content?: unknown[] }).content)
    ) {
      const textParts = (result as { content: Array<{ type?: string; text?: string }> }).content
        .filter((item) => item?.type === 'text' && typeof item.text === 'string')
        .map((item) => item.text as string);
      if (textParts.length > 0) return textParts.join('\n\n');
    }
    return JSON.stringify(result, null, 2);
  };

  const loadDerivMcpTools = async () => {
    if (!currentUserId) return;
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) return;
    setDerivMcpLoading(true);
    setDerivMcpError(null);
    try {
      const res = await fetch('/api/deriv-mcp/tools', {
        headers: { Authorization: `Bearer ${idToken}` },
      });
      const data = (await res.json()) as {
        tools?: Array<{ name: string; title?: string; description?: string }>;
        error?: string;
      };
      if (!res.ok) throw new Error(data.error || 'Failed to load Deriv API MCP tools.');
      const list = Array.isArray(data.tools) ? data.tools : [];
      setDerivMcpTools(list);
      if (list.length > 0 && !derivMcpSelectedTool) {
        const preferred = list.find((t) => t.name === 'search_endpoints') ?? list[0];
        setDerivMcpSelectedTool(preferred.name);
        setDerivMcpArgsJson(defaultArgsForDerivMcpTool(preferred.name));
      }
    } catch (err) {
      setDerivMcpError(err instanceof Error ? err.message : 'Unable to reach Deriv API MCP.');
    } finally {
      setDerivMcpLoading(false);
    }
  };

  const handleRunDerivMcpTool = async () => {
    if (!currentUserId || !derivMcpSelectedTool) return;
    const idToken = await auth.currentUser?.getIdToken();
    if (!idToken) return;
    let parsedArgs: Record<string, unknown> = {};
    try {
      const candidate = JSON.parse(derivMcpArgsJson || '{}');
      if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate)) {
        throw new Error('Arguments must be a JSON object.');
      }
      parsedArgs = candidate as Record<string, unknown>;
    } catch (err) {
      setDerivMcpError(err instanceof Error ? err.message : 'Invalid JSON arguments.');
      return;
    }
    setDerivMcpLoading(true);
    setDerivMcpError(null);
    try {
      const res = await fetch('/api/deriv-mcp/call', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ toolName: derivMcpSelectedTool, args: parsedArgs }),
      });
      const data = (await res.json()) as { result?: unknown; error?: string };
      if (!res.ok) throw new Error(data.error || 'Deriv API MCP call failed.');
      setDerivMcpOutput(formatMcpResultText(data.result ?? data));
    } catch (err) {
      setDerivMcpError(err instanceof Error ? err.message : 'Deriv API MCP call failed.');
    } finally {
      setDerivMcpLoading(false);
    }
  };

  const currency: DemoCurrency = room?.currency ?? 'MXN';
  const potBalance = room?.potBalance ?? 0;
  const totalRoomPotAdded = useMemo(
    () =>
      Number(
        members.reduce((sum, m) => sum + (m.totalContributedToPot ?? 0), 0).toFixed(2)
      ),
    [members]
  );
  const potWithdrawnTotal = useMemo(
    () => Math.max(0, Number((totalRoomPotAdded - potBalance).toFixed(2))),
    [totalRoomPotAdded, potBalance]
  );
  const potDeposits = useMemo(
    () => roomActivity.filter((ev) => ev.type === 'pot_deposit'),
    [roomActivity]
  );
  const roomMemberCount = room?.memberIds.length ?? 1;
  const potWithdrawProposal =
    room?.potWithdrawRequestedBy && typeof room.potWithdrawAmount === 'number'
      ? {
          requestedBy: room.potWithdrawRequestedBy,
          requestedByName: room.potWithdrawRequestedByName || 'Partner',
          amount: room.potWithdrawAmount,
          mode: room.potWithdrawMode ?? ('split_even' as PotWithdrawMode),
          approvals: room.potWithdrawApprovals ?? [room.potWithdrawRequestedBy],
        }
      : null;
  const primaryHasAgreedWithdraw = Boolean(
    potWithdrawProposal && currentUserId && potWithdrawProposal.approvals.includes(currentUserId)
  );

  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden bg-slate-50 dark:bg-[#0f1720]">
      {/* Shared Co-Trade Room, Pot & Transfer Bar */}
      <div className="px-3 sm:px-4 py-2 bg-white dark:bg-[#151e29] border-b border-slate-200 dark:border-[#2b3543] flex flex-wrap items-center justify-between gap-2.5 shrink-0">
        {/* Left: Room Code, Invite & View Mode */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex items-center p-0.5 bg-slate-100 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded">
            <button
              type="button"
              onClick={() => setLayoutMode('split')}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-xs ${
                layoutMode === 'split'
                  ? 'bg-white dark:bg-[#262f3f] text-slate-900 dark:text-slate-100'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <SplitSquareHorizontal className="w-3 h-3" />
              <span>Split (2P)</span>
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('solo')}
              className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium rounded-xs ${
                layoutMode === 'solo'
                  ? 'bg-white dark:bg-[#262f3f] text-slate-900 dark:text-slate-100'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              <Square className="w-3 h-3" />
              <span>Solo</span>
            </button>
          </div>

          {currentUserId && roomId && (
            <>
              <span className="text-[11px] font-mono px-2 py-1 bg-slate-100 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-slate-700 dark:text-slate-300">
                Room: {roomId}
              </span>
              <button
                type="button"
                onClick={handleCopyInvite}
                className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium bg-slate-100 dark:bg-[#262f3f] text-slate-700 dark:text-slate-200 rounded hover:bg-slate-200 dark:hover:bg-[#273143]"
              >
                {copiedInvite ? <Check className="w-3 h-3 text-emerald-500" /> : <Copy className="w-3 h-3" />}
                <span>{copiedInvite ? 'Copied Link' : 'Invite Friend'}</span>
              </button>

              <form onSubmit={handleJoinByCode} className="hidden md:inline-flex items-center gap-1">
                <input
                  type="text"
                  value={joinCodeInput}
                  onChange={(e) => setJoinCodeInput(e.target.value)}
                  placeholder="Enter room code"
                  aria-label="Join friend's room code"
                  className="w-28 px-2 py-1 text-[11px] font-mono bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                />
                <button
                  type="submit"
                  disabled={!joinCodeInput.trim() || roomLoading}
                  className="px-2 py-1 text-[11px] font-medium bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900 rounded disabled:opacity-50"
                >
                  Join
                </button>
              </form>
            </>
          )}
        </div>

        {/* Center/Right: Shared Profit Pot & Transfer Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex flex-wrap items-center gap-2 px-2.5 py-1 bg-amber-50/70 dark:bg-[#1E1A12] border border-amber-200 dark:border-amber-900/60 rounded">
            <Coins className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 whitespace-nowrap">
              Shared Pot: <span className="font-mono tabular-nums">{formatMoney(potBalance, currency)}</span>
            </span>
            {currentUserId && (
              <button
                type="button"
                onClick={() => setActiveTopPanel((p) => (p === 'pot_added' ? 'none' : 'pot_added'))}
                className={`px-2 py-0.5 text-[10px] font-mono tabular-nums rounded border whitespace-nowrap ${
                  activeTopPanel === 'pot_added'
                    ? 'bg-amber-600 border-amber-600 text-white'
                    : 'bg-white dark:bg-[#0f1720] border-amber-300 dark:border-amber-800 text-amber-700 dark:text-amber-300'
                }`}
              >
                Added: {formatMoney(totalRoomPotAdded, currency)}
              </button>
            )}
            {currentUserId && room?.potLimitsEnabled && (
              <span className="text-[10px] font-mono tabular-nums text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                Guard:{room.potStopLoss ? ` SL -${room.potStopLoss}` : ''}
                {room.potTakeProfit ? ` TP +${room.potTakeProfit}` : ''}
              </span>
            )}
            {currentUserId && primaryMember && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    const avail = primaryMember.realizedProfit;
                    setTopPotAmount(avail > 0 ? String(Number((avail * 0.5).toFixed(2))) : '10');
                    setTopPotProfitOnly(avail > 0);
                    setActiveTopPanel((p) => (p === 'pot' ? 'none' : 'pot'));
                  }}
                  className="px-2 py-0.5 text-[10px] font-medium bg-amber-600 hover:bg-amber-700 text-white rounded whitespace-nowrap"
                >
                  + Add from Profits
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTopPanel((p) => (p === 'pot_limits' ? 'none' : 'pot_limits'))}
                  className={`inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-medium border rounded whitespace-nowrap ${
                    activeTopPanel === 'pot_limits' || room?.potLimitsEnabled
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-white dark:bg-[#202933] border-slate-300 dark:border-[#2b3543] text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <SlidersHorizontal className="w-2.5 h-2.5" />
                  <span>{room?.potLimitsEnabled ? 'SL/TP Armed' : 'Pot SL/TP'}</span>
                </button>
              </>
            )}
            {currentUserId && potWithdrawProposal ? (
              <div className="inline-flex items-center gap-1.5">
                <span className="text-[10px] font-mono text-amber-500 whitespace-nowrap">
                  Withdraw {formatMoney(potWithdrawProposal.amount, currency)} (
                  {potWithdrawProposal.approvals.length}/{Math.max(2, roomMemberCount)})
                </span>
                {primaryHasAgreedWithdraw ? (
                  <button
                    type="button"
                    onClick={handleTopCancelPotWithdraw}
                    disabled={topPotBusy}
                    className="px-2 py-0.5 text-[10px] font-medium bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900 rounded whitespace-nowrap disabled:opacity-50"
                  >
                    Cancel Request
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={handleTopApprovePotWithdraw}
                      disabled={topPotBusy}
                      className="px-2 py-0.5 text-[10px] font-semibold bg-[#36b34b] hover:bg-[#41be56] text-white rounded whitespace-nowrap disabled:opacity-50"
                    >
                      Agree &amp; Release
                    </button>
                    <button
                      type="button"
                      onClick={handleTopCancelPotWithdraw}
                      disabled={topPotBusy}
                      className="px-2 py-0.5 text-[10px] font-medium bg-[#ea4c4c] hover:bg-[#f45959] text-white rounded whitespace-nowrap disabled:opacity-50"
                    >
                      Decline
                    </button>
                  </>
                )}
              </div>
            ) : (
              currentUserId &&
              potBalance > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setTopWithdrawAmount(String(Number(potBalance.toFixed(2))));
                    setActiveTopPanel((p) => (p === 'pot_withdraw' ? 'none' : 'pot_withdraw'));
                  }}
                  disabled={topPotBusy}
                  className="px-2 py-0.5 text-[10px] font-medium bg-slate-800 dark:bg-slate-200 text-white dark:text-slate-900 rounded whitespace-nowrap disabled:opacity-50"
                >
                  Withdraw Pot
                </button>
              )
            )}
          </div>

          {currentUserId && partnerMember && (
            <button
              type="button"
              onClick={() => setActiveTopPanel((p) => (p === 'transfer' ? 'none' : 'transfer'))}
              className="inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-medium bg-blue-600 hover:bg-blue-700 text-white rounded whitespace-nowrap"
            >
              <ArrowLeftRight className="w-3 h-3" />
              <span>Send Funds</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowPnlCalculator((s) => !s)}
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border rounded whitespace-nowrap ${
              showPnlCalculator
                ? 'bg-slate-100 dark:bg-[#262f3f] border-blue-500 text-slate-900 dark:text-slate-100'
                : 'bg-white dark:bg-[#202933] border-slate-200 dark:border-[#2b3543] text-slate-600 dark:text-slate-300'
            }`}
          >
            <Calculator className="w-3 h-3" />
            <span>P&amp;L Calc</span>
          </button>

          <button
            type="button"
            onClick={() => setShowRsiModal(true)}
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border rounded whitespace-nowrap ${
              rsiConfig.enabled
                ? 'bg-slate-100 dark:bg-[#262f3f] border-blue-500 text-slate-900 dark:text-slate-100'
                : 'bg-white dark:bg-[#202933] border-slate-200 dark:border-[#2b3543] text-slate-600 dark:text-slate-300'
            }`}
          >
            <Activity className="w-3 h-3" />
            <span className="font-mono tabular-nums">RSI ({rsiConfig.period})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTopPanel((p) => (p === 'compliance' ? 'none' : 'compliance'))}
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border rounded whitespace-nowrap ${
              activeTopPanel === 'compliance'
                ? 'bg-slate-100 dark:bg-[#262f3f] border-blue-500 text-slate-900 dark:text-slate-100'
                : 'bg-white dark:bg-[#202933] border-slate-200 dark:border-[#2b3543] text-slate-600 dark:text-slate-300'
            }`}
          >
            <Scale className="w-3 h-3 text-blue-500" />
            <span>US–MX Law</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = activeTopPanel === 'fix' ? 'none' : 'fix';
              setActiveTopPanel(next);
              if (next === 'fix') void refreshDerivFixStatus();
            }}
            className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium border rounded whitespace-nowrap ${
              activeTopPanel === 'fix'
                ? 'bg-slate-100 dark:bg-[#262f3f] border-blue-500 text-slate-900 dark:text-slate-100'
                : 'bg-white dark:bg-[#202933] border-slate-200 dark:border-[#2b3543] text-slate-600 dark:text-slate-300'
            }`}
          >
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                derivFixStatus?.status === 'logged_on'
                  ? 'bg-emerald-500'
                  : derivFixStatus?.status === 'connecting'
                  ? 'bg-amber-400'
                  : derivFixStatus?.status === 'error'
                  ? 'bg-red-500'
                  : 'bg-slate-400'
              }`}
            />
            <Server className="w-3 h-3 text-blue-500" />
            <span>Deriv FIX 2608567</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = activeTopPanel === 'deriv_mcp' ? 'none' : 'deriv_mcp';
              setActiveTopPanel(next);
              if (next === 'deriv_mcp' && currentUserId && derivMcpTools.length === 0) {
                void loadDerivMcpTools();
              }
            }}
            className={`inline-flex items-center gap-1.5 px-2 py-1 text-[11px] font-medium border rounded whitespace-nowrap ${
              activeTopPanel === 'deriv_mcp'
                ? 'bg-slate-100 dark:bg-[#262f3f] border-blue-500 text-slate-900 dark:text-slate-100'
                : 'bg-white dark:bg-[#202933] border-slate-200 dark:border-[#2b3543] text-slate-600 dark:text-slate-300'
            }`}
          >
            <Plug className="w-3 h-3 text-emerald-500" />
            <span>Deriv API MCP</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const next = activeTopPanel === 'mcp' ? 'none' : 'mcp';
              setActiveTopPanel(next);
              if (next === 'mcp' && mcpConfigured && currentUserId && mcpTools.length === 0) {
                void loadMcpTools();
              }
            }}
            className={`inline-flex items-center gap-1 px-2 py-1 text-[11px] font-medium border rounded whitespace-nowrap ${
              activeTopPanel === 'mcp'
                ? 'bg-slate-100 dark:bg-[#262f3f] border-blue-500 text-slate-900 dark:text-slate-100'
                : 'bg-white dark:bg-[#202933] border-slate-200 dark:border-[#2b3543] text-slate-600 dark:text-slate-300'
            }`}
          >
            <TerminalIcon className="w-3 h-3" />
            <span>cTrader MCP</span>
          </button>
        </div>
      </div>

      {/* Expandable Shared Pot / Pot Limits / Send Funds / US-MX Compliance / MCP Drawer */}
      {activeTopPanel !== 'none' && (
        <div className="px-4 py-2.5 bg-slate-50 dark:bg-[#202933] border-b border-slate-200 dark:border-[#2b3543] shrink-0">
          {activeTopPanel === 'compliance' && (
            <div className="space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                  <Scale className="w-3.5 h-3.5 text-blue-500" />
                  <span>US ↔ Mexico Cross-Border Transfer Compliance &amp; Regulated Rails</span>
                </span>
                <button
                  type="button"
                  onClick={() => setActiveTopPanel('none')}
                  className="text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
                >
                  Close
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-3 px-2.5 py-1.5 bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-[11px]">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  Live Provider Bridges:
                </span>
                <span
                  className={
                    paymentStatus.stripeConfigured
                      ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                      : 'text-amber-600 dark:text-amber-400'
                  }
                >
                  Stripe Debit/Credit:{' '}
                  {paymentStatus.stripeConfigured ? 'Connected' : 'Needs STRIPE_SECRET_KEY'}
                </span>
                <span
                  className={
                    paymentStatus.bitsoConfigured
                      ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                      : 'text-amber-600 dark:text-amber-400'
                  }
                >
                  Bitso CNBV SPEI &amp; BTC:{' '}
                  {paymentStatus.bitsoConfigured
                    ? 'Connected'
                    : 'Needs BITSO_API_KEY & BITSO_API_SECRET'}
                </span>
                <span className="text-slate-500 dark:text-slate-400">
                  Configure in Settings → Secrets for real-money execution; Demo Ledger works anytime.
                </span>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5 text-[11px]">
                <div className="p-2 bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded space-y-1">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    United States Requirements
                  </div>
                  <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                    FinCEN MSB / state MTL coverage via licensed PSP (Stripe), BSA/AML + OFAC sanctions screening, and CFPB Regulation E Remittance Disclosures (live FX rate, fee, payout amount, 30-min cancel right).
                  </p>
                </div>
                <div className="p-2 bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded space-y-1">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    Mexico Requirements
                  </div>
                  <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                    CNBV &amp; Banxico authorization under Ley Fintech (IFPE / Bitso SPEI participant), Banxico 18-digit modulo-10 CLABE validation, LFPIORPI KYC tiers, and SAT/Banxico BTC ↔ MXN rules.
                  </p>
                </div>
                <div className="p-2 bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded space-y-1">
                  <div className="font-semibold text-slate-900 dark:text-slate-100">
                    Enforced Server Guardrails
                  </div>
                  <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                    Server-verified owner Google token for live payouts, live Bitso FX quote + Travel Rule full-name gate at ≥ $3,000 USD equiv, zero card PAN/CVV capture, and two-party unanimous consent for Shared Pot withdrawals.
                  </p>
                </div>
              </div>
            </div>
          )}
          {activeTopPanel === 'pot_added' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
              <div className="p-2.5 bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-slate-900 dark:text-slate-100 inline-flex items-center gap-1.5">
                    <Coins className="w-3.5 h-3.5 text-amber-500" />
                    <span>Total Added to Shared Pot</span>
                  </span>
                  <button
                    type="button"
                    onClick={() => setActiveTopPanel('none')}
                    className="text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
                  >
                    Close
                  </button>
                </div>

                <div className="grid grid-cols-3 gap-2 font-mono tabular-nums">
                  <div className="p-1.5 bg-slate-50 dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded">
                    <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400">
                      Total Added
                    </div>
                    <div className="text-xs font-semibold text-amber-500">
                      +{formatMoney(totalRoomPotAdded, currency)}
                    </div>
                  </div>
                  <div className="p-1.5 bg-slate-50 dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded">
                    <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400">
                      Current Vault
                    </div>
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {formatMoney(potBalance, currency)}
                    </div>
                  </div>
                  <div className="p-1.5 bg-slate-50 dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded">
                    <div className="font-sans text-[10px] text-slate-500 dark:text-slate-400">
                      Withdrawn
                    </div>
                    <div className="text-xs font-semibold text-slate-600 dark:text-slate-300">
                      {formatMoney(potWithdrawnTotal, currency)}
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-[#202933] overflow-hidden flex">
                    {totalRoomPotAdded > 0 &&
                      members.map((m, idx) => {
                        const pct = (m.totalContributedToPot / totalRoomPotAdded) * 100;
                        return (
                          <div
                            key={`bar-${m.userId}`}
                            style={{ width: `${pct}%` }}
                            className={idx === 0 ? 'h-full bg-[#3183ff]' : 'h-full bg-[#36b34b]'}
                          />
                        );
                      })}
                  </div>
                  <div className="space-y-1">
                    {members.map((m, idx) => {
                      const pct =
                        totalRoomPotAdded > 0
                          ? Math.round((m.totalContributedToPot / totalRoomPotAdded) * 100)
                          : 0;
                      return (
                        <div
                          key={`row-${m.userId}`}
                          className="flex items-center justify-between text-[11px] font-mono tabular-nums"
                        >
                          <span className="font-sans text-slate-700 dark:text-slate-200 inline-flex items-center gap-1.5">
                            <span
                              className={`w-2 h-2 rounded-full ${
                                idx === 0 ? 'bg-[#3183ff]' : 'bg-[#36b34b]'
                              }`}
                            />
                            <span>{m.displayName}</span>
                          </span>
                          <span className="text-slate-900 dark:text-slate-100">
                            {formatMoney(m.totalContributedToPot, currency)}{' '}
                            <span className="text-slate-400">({pct}%)</span>
                          </span>
                        </div>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="p-2.5 bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded space-y-1.5 max-h-40 overflow-y-auto">
                <div className="flex items-center justify-between">
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Pot Additions Log ({potDeposits.length})
                  </span>
                  {primaryMember && (
                    <button
                      type="button"
                      onClick={() => setActiveTopPanel('pot')}
                      className="text-[11px] font-medium text-amber-500 hover:text-amber-400"
                    >
                      + Add to Pot
                    </button>
                  )}
                </div>
                {potDeposits.length === 0 ? (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-2">
                    No contributions added to the Shared Pot yet.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-200 dark:divide-[#2b3543]">
                    {potDeposits.slice(0, 12).map((ev) => (
                      <div key={`top-pot-${ev.id}`} className="py-1.5 flex items-center justify-between gap-2 text-[11px]">
                        <div className="min-w-0 truncate text-slate-700 dark:text-slate-300">
                          <span className="font-medium text-slate-900 dark:text-slate-100">
                            {ev.fromUserName}
                          </span>{' '}
                          added from {ev.source === 'profit' ? 'profits' : 'balance'}
                          {ev.note && ev.note !== 'Profit share contribution' ? ` · ${ev.note}` : ''}
                        </div>
                        <span className="font-mono tabular-nums text-amber-500 whitespace-nowrap">
                          +{formatMoney(ev.amount, ev.currency)}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {activeTopPanel === 'pot' && primaryMember && (
            <form onSubmit={handleTopAddPot} className="flex flex-wrap items-center gap-3 text-xs">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                Add to Shared Pot (Available Profits:{' '}
                <span className="font-mono text-amber-500">
                  {formatMoney(primaryMember.realizedProfit, currency)}
                </span>
                )
              </span>
              <div className="inline-flex items-center gap-1">
                {[10, 25, 50, 100].map((pct) => (
                  <button
                    key={pct}
                    type="button"
                    onClick={() => {
                      setTopPotProfitOnly(true);
                      setTopPotAmount(String(Number(((primaryMember.realizedProfit * pct) / 100).toFixed(2))));
                    }}
                    className="px-2 py-1 text-[11px] font-mono bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded hover:border-amber-500"
                  >
                    {pct}% of profits
                  </button>
                ))}
              </div>
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={topPotAmount}
                onChange={(e) => setTopPotAmount(e.target.value)}
                aria-label="Pot deposit amount"
                className="w-28 px-2.5 py-1 text-xs font-mono bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded"
              />
              <label className="inline-flex items-center gap-1 text-[11px] text-slate-600 dark:text-slate-300">
                <input
                  type="checkbox"
                  checked={topPotProfitOnly}
                  onChange={(e) => setTopPotProfitOnly(e.target.checked)}
                />
                <span>From profits only</span>
              </label>
              <button
                type="submit"
                disabled={topPotBusy}
                className="px-3 py-1 text-xs font-medium bg-amber-600 hover:bg-amber-700 text-white rounded disabled:opacity-50"
              >
                {topPotBusy ? 'Adding...' : 'Contribute to Pot'}
              </button>
              <button
                type="button"
                onClick={() => setActiveTopPanel('none')}
                className="text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
              >
                Close
              </button>
            </form>
          )}

          {activeTopPanel === 'pot_withdraw' && primaryMember && (
            <form onSubmit={handleTopRequestPotWithdraw} className="flex flex-wrap items-center gap-3 text-xs">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                Propose Shared Pot Withdrawal (Both Must Agree)
              </span>
              <input
                type="number"
                min="0.02"
                max={potBalance}
                step="0.01"
                value={topWithdrawAmount}
                onChange={(e) => setTopWithdrawAmount(e.target.value)}
                placeholder={`Max ${potBalance.toFixed(2)}`}
                aria-label="Top pot withdrawal amount"
                className="w-28 px-2.5 py-1 text-xs font-mono bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded"
              />
              <div className="inline-flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => setTopWithdrawMode('split_even')}
                  className={`px-2 py-1 text-[11px] rounded border ${
                    topWithdrawMode === 'split_even'
                      ? 'bg-[#3183ff] border-[#3183ff] text-white'
                      : 'bg-white dark:bg-[#0f1720] border-slate-200 dark:border-[#2b3543] text-slate-700 dark:text-slate-300'
                  }`}
                >
                  Split 50/50
                </button>
                <button
                  type="button"
                  onClick={() => setTopWithdrawMode('to_requester')}
                  className={`px-2 py-1 text-[11px] rounded border ${
                    topWithdrawMode === 'to_requester'
                      ? 'bg-[#3183ff] border-[#3183ff] text-white'
                      : 'bg-white dark:bg-[#0f1720] border-slate-200 dark:border-[#2b3543] text-slate-700 dark:text-slate-300'
                  }`}
                >
                  Send to {primaryMember.displayName}
                </button>
              </div>
              <button
                type="submit"
                disabled={topPotBusy || roomMemberCount < 2}
                className="px-3 py-1 text-xs font-medium bg-[#3183ff] hover:bg-[#4b93ff] text-white rounded disabled:opacity-50"
              >
                {roomMemberCount < 2
                  ? 'Partner Must Join First'
                  : topPotBusy
                  ? 'Requesting...'
                  : 'Request Partner Agreement'}
              </button>
              <button
                type="button"
                onClick={() => setActiveTopPanel('none')}
                className="text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
              >
                Close
              </button>
            </form>
          )}

          {activeTopPanel === 'pot_limits' && room && (
            <form onSubmit={handleSavePotLimits} className="space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-500" />
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Shared Pot Automatic Stop-Loss &amp; Take-Profit Controls
                  </span>
                </div>
                <div className="flex items-center gap-3 font-mono tabular-nums text-[11px]">
                  <span className="text-slate-500 dark:text-slate-400">
                    Room Live P&amp;L:{' '}
                    <strong className={combinedRoomFloatingPnl >= 0 ? 'text-emerald-500' : 'text-red-500'}>
                      {combinedRoomFloatingPnl >= 0 ? '+' : ''}
                      {combinedRoomFloatingPnl.toFixed(2)} {currency}
                    </strong>
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    Projected Pot:{' '}
                    <strong className="text-amber-500">
                      {formatMoney(Math.max(0, potBalance + combinedRoomFloatingPnl), currency)}
                    </strong>
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-3">
                <div className="flex items-center gap-1.5">
                  <label htmlFor="pot-sl-input" className="text-[11px] font-medium text-red-500 whitespace-nowrap">
                    Max Loss (-{currency})
                  </label>
                  <input
                    id="pot-sl-input"
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={potSlInput}
                    onChange={(e) => setPotSlInput(e.target.value)}
                    placeholder="e.g. 50"
                    className="w-24 px-2 py-1 text-xs font-mono bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded"
                  />
                  {[25, 50, 100].map((v) => (
                    <button
                      key={`sl-${v}`}
                      type="button"
                      onClick={() => setPotSlInput(String(v))}
                      className="px-1.5 py-0.5 text-[10px] font-mono bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded hover:border-red-500"
                    >
                      -{v}
                    </button>
                  ))}
                  {potBalance > 0 && (
                    <button
                      type="button"
                      onClick={() => setPotSlInput(String(Number((potBalance * 0.5).toFixed(2))))}
                      className="px-1.5 py-0.5 text-[10px] font-mono bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded hover:border-red-500"
                    >
                      50% Pot
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1.5">
                  <label htmlFor="pot-tp-input" className="text-[11px] font-medium text-emerald-500 whitespace-nowrap">
                    Take Profit (+{currency})
                  </label>
                  <input
                    id="pot-tp-input"
                    type="number"
                    min="0.01"
                    step="0.01"
                    value={potTpInput}
                    onChange={(e) => setPotTpInput(e.target.value)}
                    placeholder="e.g. 100"
                    className="w-24 px-2 py-1 text-xs font-mono bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded"
                  />
                  {[25, 50, 100, 250].map((v) => (
                    <button
                      key={`tp-${v}`}
                      type="button"
                      onClick={() => setPotTpInput(String(v))}
                      className="px-1.5 py-0.5 text-[10px] font-mono bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded hover:border-emerald-500"
                    >
                      +{v}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="text-[11px] text-slate-600 dark:text-slate-300 whitespace-nowrap">
                    Auto-Add TP to Pot:
                  </span>
                  {[0, 25, 50, 100].map((pct) => (
                    <button
                      key={`auto-${pct}`}
                      type="button"
                      onClick={() => setPotAutoDepositPct(pct)}
                      className={`px-1.5 py-0.5 text-[10px] font-mono border rounded ${
                        potAutoDepositPct === pct
                          ? 'bg-amber-600 border-amber-600 text-white'
                          : 'bg-white dark:bg-[#0f1720] border-slate-200 dark:border-[#2b3543] text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {pct === 0 ? 'Off' : `${pct}%`}
                    </button>
                  ))}
                </div>

                <label className="inline-flex items-center gap-1.5 text-[11px] font-medium text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={potLimitsArmed}
                    onChange={(e) => setPotLimitsArmed(e.target.checked)}
                  />
                  <span>Arm Auto-Close</span>
                </label>

                <button
                  type="submit"
                  disabled={savingPotLimits}
                  className="px-3 py-1 text-xs font-medium bg-emerald-600 hover:bg-emerald-700 text-white rounded disabled:opacity-50"
                >
                  {savingPotLimits ? 'Saving...' : 'Save Pot Limits'}
                </button>
                <button
                  type="button"
                  disabled={savingPotLimits}
                  onClick={handleClearPotLimits}
                  className="px-2 py-1 text-[11px] text-slate-500 hover:text-red-500"
                >
                  Clear
                </button>
                <button
                  type="button"
                  onClick={() => setActiveTopPanel('none')}
                  className="text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
                >
                  Close
                </button>
              </div>
            </form>
          )}

          {activeTopPanel === 'transfer' && partnerMember && (
            <form onSubmit={handleTopSendFunds} className="flex flex-wrap items-center gap-3 text-xs">
              <span className="font-semibold text-slate-900 dark:text-slate-100">
                Send Funds to {partnerMember.displayName}
              </span>
              <input
                type="number"
                min="0.01"
                step="0.01"
                value={topSendAmount}
                onChange={(e) => setTopSendAmount(e.target.value)}
                placeholder={`Amount (${currency})`}
                aria-label="Amount to send"
                className="w-28 px-2.5 py-1 text-xs font-mono bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded"
              />
              <input
                type="text"
                value={topSendNote}
                onChange={(e) => setTopSendNote(e.target.value)}
                placeholder="Note (optional)"
                aria-label="Transfer note"
                className="w-48 px-2.5 py-1 text-xs bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded"
              />
              <button
                type="submit"
                disabled={topSending}
                className="px-3 py-1 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded disabled:opacity-50"
              >
                {topSending ? 'Sending...' : `Send ${currency}`}
              </button>
              <button
                type="button"
                onClick={() => setActiveTopPanel('none')}
                className="text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
              >
                Close
              </button>
            </form>
          )}

          {activeTopPanel === 'fix' && (
            <div className="space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Server className="w-3.5 h-3.5 text-blue-500" />
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Deriv cTrader FIX 4.4 Market Connection
                  </span>
                  <span className="font-mono text-[11px] px-1.5 py-0.5 bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-slate-700 dark:text-slate-200">
                    {derivFixStatus?.status === 'logged_on'
                      ? 'LOGGED ON'
                      : derivFixStatus?.status === 'connecting'
                      ? 'CONNECTING'
                      : derivFixStatus?.status === 'error'
                      ? 'ERROR'
                      : 'DISCONNECTED'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTopPanel('none')}
                  className="text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
                >
                  Close
                </button>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2 text-[11px]">
                <div className="p-2 bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded">
                  <div className="text-[10px] text-slate-500">Host</div>
                  <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                    {derivFixStatus?.host || 'demo.cfixapi.com'}
                  </div>
                </div>
                <div className="p-2 bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded">
                  <div className="text-[10px] text-slate-500">Ports (SSL / Plain)</div>
                  <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                    5212 (SSL) · 5202
                  </div>
                </div>
                <div className="p-2 bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded">
                  <div className="text-[10px] text-slate-500">SenderCompID</div>
                  <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                    {derivFixStatus?.senderCompID || 'demo.deriv.2608567'}
                  </div>
                </div>
                <div className="p-2 bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded">
                  <div className="text-[10px] text-slate-500">TargetCompID</div>
                  <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                    {derivFixStatus?.targetCompID || 'cServer'}
                  </div>
                </div>
                <div className="p-2 bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded">
                  <div className="text-[10px] text-slate-500">SenderSubID</div>
                  <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                    {derivFixStatus?.senderSubID || 'TRADE'}
                  </div>
                </div>
                <div className="p-2 bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded">
                  <div className="text-[10px] text-slate-500">Password Secret</div>
                  <div
                    className={`font-mono font-medium ${
                      derivFixStatus?.passwordConfigured
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {derivFixStatus?.passwordConfigured ? 'Configured' : 'Needs CTRADER_FIX_PASSWORD'}
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => void handleConnectDerivFix('ssl')}
                  disabled={derivFixBusy}
                  className="px-3 py-1 text-[11px] font-medium bg-blue-600 hover:bg-blue-700 text-white rounded disabled:opacity-50"
                >
                  {derivFixBusy ? 'Connecting...' : 'Connect SSL (5212)'}
                </button>
                <button
                  type="button"
                  onClick={() => void handleConnectDerivFix('plaintext')}
                  disabled={derivFixBusy}
                  className="px-3 py-1 text-[11px] font-medium bg-white dark:bg-[#0f1720] border border-slate-300 dark:border-[#2b3543] text-slate-800 dark:text-slate-200 rounded hover:border-blue-500 disabled:opacity-50"
                >
                  Connect Plain (5202)
                </button>
                <button
                  type="button"
                  onClick={() => void handleHeartbeatDerivFix()}
                  disabled={derivFixBusy || derivFixStatus?.status !== 'logged_on'}
                  className="px-2.5 py-1 text-[11px] font-medium bg-slate-200 dark:bg-[#262f3f] text-slate-800 dark:text-slate-200 rounded disabled:opacity-50"
                >
                  Ping Heartbeat
                </button>
                <button
                  type="button"
                  onClick={() => void handleDisconnectDerivFix()}
                  disabled={derivFixBusy || derivFixStatus?.status === 'disconnected'}
                  className="px-2.5 py-1 text-[11px] font-medium bg-red-600/90 hover:bg-red-700 text-white rounded disabled:opacity-50"
                >
                  Disconnect
                </button>
                <button
                  type="button"
                  onClick={() => void refreshDerivFixStatus()}
                  className="px-2.5 py-1 text-[11px] bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded"
                >
                  Refresh
                </button>
                <label className="inline-flex items-center gap-1.5 text-[11px] text-slate-700 dark:text-slate-200 ml-1">
                  <input
                    type="checkbox"
                    checked={mirrorTradesToFix}
                    disabled={derivFixStatus?.status !== 'logged_on'}
                    onChange={(e) => setMirrorTradesToFix(e.target.checked)}
                  />
                  <span>Mirror Left Trades to FIX 4.4</span>
                </label>
              </div>

              {!derivFixStatus?.passwordConfigured && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400">
                  Add your Deriv account <span className="font-mono">2608567</span> password as{' '}
                  <span className="font-mono font-semibold">CTRADER_FIX_PASSWORD</span> in AI Studio{' '}
                  <span className="font-medium">Settings → Secrets</span>, then click Connect SSL (5212).
                </p>
              )}

              {(derivFixErr || derivFixStatus?.lastError) && (
                <p className="text-[11px] text-red-500" role="alert">
                  {derivFixErr || derivFixStatus?.lastError}
                </p>
              )}

              {derivFixStatus?.lastExecReport && (
                <p className="text-[11px] font-mono text-emerald-500">
                  Last ExecutionReport: {derivFixStatus.lastExecReport}
                </p>
              )}

              {derivFixStatus && derivFixStatus.recentMessages.length > 0 && (
                <div className="max-h-28 overflow-y-auto bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded divide-y divide-slate-200 dark:divide-[#2b3543] font-mono text-[10px]">
                  {derivFixStatus.recentMessages.slice(0, 10).map((m, idx) => (
                    <div key={`${m.at}-${idx}`} className="px-2.5 py-1 flex items-center justify-between gap-3">
                      <span className="truncate text-slate-700 dark:text-slate-300">
                        <span className={m.direction === 'out' ? 'text-blue-500' : 'text-emerald-500'}>
                          [{m.direction.toUpperCase()}]
                        </span>{' '}
                        {m.label} ({m.msgType}) · {m.summary}
                      </span>
                      <span className="text-slate-400 shrink-0">{m.at.slice(11, 19)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {activeTopPanel === 'deriv_mcp' && (
            <div className="space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Plug className="w-3.5 h-3.5 text-emerald-500" />
                  <span className="font-semibold text-slate-900 dark:text-slate-100">
                    Deriv API MCP Server
                  </span>
                  <span className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                    {derivMcpEndpoint}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setActiveTopPanel('none')}
                  className="text-[11px] text-slate-500 hover:text-slate-900 dark:hover:text-slate-200"
                >
                  Close
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  aria-label="Deriv API MCP tool"
                  value={derivMcpSelectedTool}
                  onChange={(e) => {
                    const nextTool = e.target.value;
                    setDerivMcpSelectedTool(nextTool);
                    setDerivMcpArgsJson(defaultArgsForDerivMcpTool(nextTool));
                  }}
                  className="px-2.5 py-1 text-xs font-mono bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded"
                >
                  {derivMcpTools.length === 0 ? (
                    <option value="">{derivMcpLoading ? 'Loading tools...' : 'Click Refresh to load tools'}</option>
                  ) : (
                    derivMcpTools.map((t) => (
                      <option key={t.name} value={t.name}>
                        {t.name}
                      </option>
                    ))
                  )}
                </select>
                <input
                  type="text"
                  value={derivMcpArgsJson}
                  onChange={(e) => setDerivMcpArgsJson(e.target.value)}
                  placeholder='{"query":"ticks"}'
                  aria-label="Deriv API MCP JSON arguments"
                  className="flex-1 min-w-[200px] px-2.5 py-1 text-xs font-mono bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded"
                />
                <button
                  type="button"
                  onClick={() => void loadDerivMcpTools()}
                  disabled={derivMcpLoading}
                  className="px-2.5 py-1 bg-slate-200 dark:bg-[#262f3f] rounded disabled:opacity-50"
                >
                  Refresh
                </button>
                <button
                  type="button"
                  onClick={() => void handleRunDerivMcpTool()}
                  disabled={derivMcpLoading || !derivMcpSelectedTool}
                  className="px-3 py-1 bg-emerald-600 hover:bg-emerald-700 text-white rounded disabled:opacity-50"
                >
                  {derivMcpLoading ? 'Running...' : 'Run'}
                </button>
                {derivMcpTools.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setDerivMcpShowCatalog((prev) => !prev)}
                    className="px-2.5 py-1 bg-slate-200 dark:bg-[#262f3f] rounded text-[11px]"
                  >
                    {derivMcpShowCatalog ? 'Hide Catalog' : `Catalog (${derivMcpTools.length})`}
                  </button>
                )}
              </div>

              {derivMcpTools.length > 0 && derivMcpSelectedTool && (
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  {derivMcpTools.find((t) => t.name === derivMcpSelectedTool)?.description ||
                    'No description available.'}
                </p>
              )}

              {derivMcpShowCatalog && derivMcpTools.length > 0 && (
                <div className="max-h-40 overflow-y-auto bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded divide-y divide-slate-200 dark:divide-[#232B38]">
                  {derivMcpTools.map((t) => (
                    <button
                      key={t.name}
                      type="button"
                      onClick={() => {
                        setDerivMcpSelectedTool(t.name);
                        setDerivMcpArgsJson(defaultArgsForDerivMcpTool(t.name));
                        setDerivMcpShowCatalog(false);
                      }}
                      className="w-full text-left px-2.5 py-1.5 hover:bg-slate-50 dark:hover:bg-[#151B26]"
                    >
                      <div className="font-mono text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                        {t.name}
                        {t.title ? (
                          <span className="font-sans font-normal text-slate-500 dark:text-slate-400">
                            {' '}
                            · {t.title}
                          </span>
                        ) : null}
                      </div>
                      {t.description && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2">
                          {t.description}
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              )}

              {derivMcpError && (
                <p className="text-red-500 text-[11px]" role="alert">
                  {derivMcpError}
                </p>
              )}
              {derivMcpOutput && (
                <pre className="p-2.5 bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-[11px] font-mono max-h-44 overflow-auto whitespace-pre-wrap">
                  {derivMcpOutput}
                </pre>
              )}
            </div>
          )}

          {activeTopPanel === 'mcp' && (
            <div className="space-y-2 text-xs">
              {mcpConfigured === false ? (
                <p className="text-slate-600 dark:text-slate-400">
                  Server cTrader MCP bridge is ready at <span className="font-mono">/api/ctrader/call</span>. Configure{' '}
                  <span className="font-mono text-slate-900 dark:text-slate-200">CTRADER_MCP_TOKEN</span> in AI Studio{' '}
                  <span className="font-medium">Settings → Secrets</span> to execute live cTrader MCP tools.
                </p>
              ) : !currentUserId ? (
                <p className="text-slate-600 dark:text-slate-400">
                  Sign in with the workspace owner Google account to access server-side cTrader MCP tools.
                </p>
              ) : (
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="cTrader MCP tool"
                    value={mcpSelectedTool}
                    onChange={(e) => setMcpSelectedTool(e.target.value)}
                    className="px-2.5 py-1 text-xs font-mono bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded"
                  >
                    {mcpTools.length === 0 ? (
                      <option value="">No tools loaded</option>
                    ) : (
                      mcpTools.map((t) => (
                        <option key={t.name} value={t.name}>
                          {t.name}
                        </option>
                      ))
                    )}
                  </select>
                  <input
                    type="text"
                    value={mcpArgsJson}
                    onChange={(e) => setMcpArgsJson(e.target.value)}
                    placeholder='{"symbol":"BOOM50"}'
                    className="flex-1 min-w-[180px] px-2.5 py-1 text-xs font-mono bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded"
                  />
                  <button
                    type="button"
                    onClick={loadMcpTools}
                    disabled={mcpLoading}
                    className="px-2.5 py-1 bg-slate-200 dark:bg-[#262f3f] rounded"
                  >
                    Refresh
                  </button>
                  <button
                    type="button"
                    onClick={handleRunMcpTool}
                    disabled={mcpLoading || !mcpSelectedTool}
                    className="px-3 py-1 bg-blue-600 text-white rounded disabled:opacity-50"
                  >
                    {mcpLoading ? 'Running...' : 'Run'}
                  </button>
                  {mcpTools.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setMcpShowCatalog((prev) => !prev)}
                      className="px-2.5 py-1 bg-slate-200 dark:bg-[#262f3f] rounded text-[11px]"
                    >
                      {mcpShowCatalog ? 'Hide Catalog' : `Catalog (${mcpTools.length})`}
                    </button>
                  )}
                </div>
              )}
              {mcpTools.length > 0 && mcpSelectedTool && (
                <p className="text-[11px] text-slate-600 dark:text-slate-400">
                  {mcpTools.find((t) => t.name === mcpSelectedTool)?.description || 'No description available.'}
                </p>
              )}
              {mcpShowCatalog && mcpTools.length > 0 && (
                <div className="max-h-40 overflow-y-auto bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded divide-y divide-slate-200 dark:divide-[#232B38]">
                  {mcpTools.map((t) => (
                    <button
                      key={t.name}
                      type="button"
                      onClick={() => {
                        setMcpSelectedTool(t.name);
                        setMcpShowCatalog(false);
                      }}
                      className="w-full text-left px-2.5 py-1.5 hover:bg-slate-50 dark:hover:bg-[#151B26]"
                    >
                      <div className="font-mono text-[11px] font-semibold text-slate-900 dark:text-slate-100">
                        {t.name}
                      </div>
                      {t.description && (
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {t.description}
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              )}
              {mcpError && <p className="text-red-500 text-[11px]">{mcpError}</p>}
              {mcpOutput && (
                <pre className="p-2 bg-white dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded text-[11px] font-mono max-h-24 overflow-auto">
                  {mcpOutput}
                </pre>
              )}
            </div>
          )}
        </div>
      )}

      {(topBannerErr || topBannerMsg || roomError) && (
        <div className="px-4 py-1.5 bg-slate-50 dark:bg-[#202933] border-b border-slate-200 dark:border-[#2b3543] flex items-center justify-between text-xs shrink-0">
          <span className={topBannerErr || roomError ? 'text-red-500' : 'text-emerald-500'}>
            {topBannerErr || roomError || topBannerMsg}
          </span>
          <button
            type="button"
            onClick={() => {
              setTopBannerErr(null);
              setTopBannerMsg(null);
              setRoomError(null);
            }}
            className="text-[11px] text-slate-400 hover:text-slate-200"
          >
            Dismiss
          </button>
        </div>
      )}

      {showPnlCalculator && (
        <PnlCalculatorWidget
          instruments={instruments}
          prices={prices}
          quotes={quotes}
          currency={currency}
          defaultSymbol={leftSymbol}
          seed={calcSeed}
          canApplyLeft={true}
          canApplyRight={Boolean(friendDirUser && partnerMember) || !partnerMember}
          rightTraderLabel={partnerMember?.displayName || 'Practice Partner'}
          onApplyToLeft={(payload: CalculatorApplyPayload) => {
            setLeftTicketDraft({
              key: Date.now(),
              symbol: payload.symbol,
              stake: payload.stake,
              stopLoss: payload.stopLoss,
              takeProfit: payload.takeProfit,
            });
          }}
          onApplyToRight={
            (friendDirUser && partnerMember) || !partnerMember
              ? (payload: CalculatorApplyPayload) => {
                  setRightTicketDraft({
                    key: Date.now() + 1,
                    symbol: payload.symbol,
                    stake: payload.stake,
                    stopLoss: payload.stopLoss,
                    takeProfit: payload.takeProfit,
                  });
                }
              : undefined
          }
          onClose={() => setShowPnlCalculator(false)}
        />
      )}

      {/* Split Dual-Terminal Body */}
      <div
        className={`flex-1 min-h-0 p-2.5 gap-2.5 overflow-y-auto xl:overflow-hidden grid ${
          layoutMode === 'split' ? 'grid-cols-1 xl:grid-cols-2' : 'grid-cols-1'
        }`}
      >
        {/* LEFT PANE: Primary Trader Terminal */}
        <TraderPane
          roleLabel="Your Terminal"
          traderName={
            currentUserId
              ? primaryMember?.displayName || currentUser?.displayName || 'You'
              : 'Guest Trader'
          }
          interactive={true}
          instruments={instruments}
          selectedSymbol={leftSymbol}
          onSelectSymbol={(sym) => {
            setLeftSymbol(sym);
            if (currentUserId && roomId) {
              void updateMemberActiveSymbol(roomId, currentUserId, sym, db);
            }
          }}
          prices={prices}
          prevPrices={prevPrices}
          quotes={quotes}
          candles={candles}
          feedMode={feedMode}
          feedPaused={feedPaused}
          onToggleFeedPaused={() => setFeedPaused((p) => !p)}
          granularity={granularity}
          onChangeGranularity={setGranularity}
          currency={currency}
          balance={currentUserId ? primaryMember?.balance ?? 10000 : guestBalance}
          realizedProfit={currentUserId ? primaryMember?.realizedProfit ?? 0 : guestProfit}
          totalContributedToPot={primaryMember?.totalContributedToPot ?? 0}
          ownTrades={primaryTradeRows}
          partnerTrades={partnerTradeRows}
          partnerMember={partnerMember}
          roomActivity={currentUserId ? roomActivity : guestCashierActivity}
          potBalance={potBalance}
          totalRoomPotAdded={currentUserId ? totalRoomPotAdded : 0}
          currentPaneUserId={currentUserId}
          roomMemberCount={roomMemberCount}
          potWithdrawProposal={potWithdrawProposal}
          onRequestPotWithdraw={
            currentUserId && roomId && primaryMember
              ? async (amount, mode) => {
                  await requestSharedPotWithdrawal(
                    {
                      roomId,
                      uid: currentUserId,
                      userName: primaryMember.displayName,
                      amount,
                      mode,
                      currency,
                    },
                    db
                  );
                }
              : undefined
          }
          onApprovePotWithdraw={
            currentUserId && roomId && primaryMember
              ? async () => {
                  await approveSharedPotWithdrawal(
                    {
                      roomId,
                      uid: currentUserId,
                      userName: primaryMember.displayName,
                      currency,
                    },
                    db
                  );
                }
              : undefined
          }
          onCancelPotWithdraw={
            currentUserId && roomId && primaryMember
              ? async () => {
                  await cancelSharedPotWithdrawal(
                    {
                      roomId,
                      uid: currentUserId,
                      userName: primaryMember.displayName,
                      currency,
                    },
                    db
                  );
                }
              : undefined
          }
          onPlaceTrade={async (order) => {
            const inst = instruments.find((i) => i.id === order.symbol) ?? instruments[0];
            const bid = quotes[inst.id]?.bid ?? prices[inst.id] ?? inst.basePrice;
            const ask = quotes[inst.id]?.ask ?? bid + inst.spread;
            const entryPrice = order.side === 'buy' ? ask : bid;

            if (currentUserId && roomId) {
              await openRoomTrade(
                {
                  roomId,
                  uid: currentUserId,
                  userName: primaryMember?.displayName || currentUser?.displayName || 'You',
                  symbol: order.symbol,
                  symbolName: order.symbolName,
                  side: order.side,
                  stake: order.stake,
                  currency,
                  entryPrice,
                  stopLoss: order.stopLoss,
                  takeProfit: order.takeProfit,
                },
                db
              );

              if (mirrorTradesToFix && derivFixStatus?.status === 'logged_on') {
                const idToken = await auth.currentUser?.getIdToken();
                if (idToken) {
                  void fetch('/api/deriv-fix/order', {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${idToken}`,
                    },
                    body: JSON.stringify({
                      symbol: order.symbol,
                      side: order.side,
                      volume: Math.max(0.01, Number((order.stake / 100).toFixed(2))),
                    }),
                  })
                    .then((r) => r.json())
                    .then((d: { state?: typeof derivFixStatus; clOrdId?: string; error?: string }) => {
                      if (d.state) setDerivFixStatus(d.state);
                      if (d.clOrdId) {
                        setTopBannerMsg(`Room trade placed & mirrored to Deriv FIX (${d.clOrdId}).`);
                      } else if (d.error) {
                        setTopBannerErr(`Room trade placed, FIX mirror warning: ${d.error}`);
                      }
                    })
                    .catch(() => undefined);
                }
              }
            } else {
              const row: UnifiedTradeRow = {
                id: `guest-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                userId: 'guest',
                userName: 'You',
                symbol: order.symbol,
                symbolName: order.symbolName,
                side: order.side,
                stake: order.stake,
                currency: 'MXN',
                entryPrice,
                stopLoss: order.stopLoss,
                takeProfit: order.takeProfit,
                status: 'open',
                openedAtMs: Date.now(),
              };
              setGuestTrades((prev) => {
                const next = [row, ...prev];
                saveGuestTrades(next);
                return next;
              });
            }
          }}
          onCloseTrade={async (trade, closePrice, pnl) => {
            if (currentUserId && roomId) {
              await closeRoomTrade(
                {
                  roomId,
                  tradeId: trade.id,
                  uid: currentUserId,
                  closePrice,
                  pnl,
                  closeReason: 'manual',
                },
                db
              );
            } else {
              const nextBal = Math.max(0, Number((guestBalance + pnl).toFixed(2)));
              setGuestBalance(nextBal);
              saveGuestBalance(nextBal);
              if (pnl > 0) setGuestProfit((p) => Number((p + pnl).toFixed(2)));
              setGuestTrades((prev) => {
                const next = prev.map((t) =>
                  t.id === trade.id
                    ? { ...t, status: 'closed' as const, closePrice, pnl, closeReason: 'manual' as const }
                    : t
                );
                saveGuestTrades(next);
                return next;
              });
            }
          }}
          onUpdateTradeLimits={async (trade, stopLoss, takeProfit) => {
            if (currentUserId && roomId) {
              await updateRoomTradeLimits(
                {
                  roomId,
                  tradeId: trade.id,
                  stopLoss,
                  takeProfit,
                },
                db
              );
            } else {
              setGuestTrades((prev) => {
                const next = prev.map((t) =>
                  t.id === trade.id ? { ...t, stopLoss, takeProfit } : t
                );
                saveGuestTrades(next);
                return next;
              });
            }
          }}
          onDeleteClosedTrade={async (tradeId) => {
            if (currentUserId && roomId) {
              await deleteRoomTrade(roomId, tradeId, db);
            } else {
              setGuestTrades((prev) => {
                const next = prev.filter((t) => t.id !== tradeId);
                saveGuestTrades(next);
                return next;
              });
            }
          }}
          onResetBalance={async () => {
            if (currentUserId && roomId) {
              await resetRoomMemberDemoBalance(roomId, currentUserId, db);
            } else {
              setGuestBalance(10000);
              setGuestProfit(0);
              saveGuestBalance(10000);
            }
          }}
          onSendFunds={
            currentUserId && roomId && primaryMember
              ? async (toUid, toName, amount, note) => {
                  await sendFundsToFriend(
                    {
                      roomId,
                      fromUid: currentUserId,
                      fromName: primaryMember.displayName,
                      toUid,
                      toName,
                      amount,
                      currency,
                      note,
                    },
                    db
                  );
                }
              : undefined
          }
          onContributeToPot={
            currentUserId && roomId && primaryMember
              ? async (amount, useProfitsFirst, note) => {
                  await contributeToSharedPot(
                    {
                      roomId,
                      uid: currentUserId,
                      userName: primaryMember.displayName,
                      amount,
                      useProfitsFirst,
                      currency,
                      note,
                    },
                    db
                  );
                }
              : undefined
          }
          paymentProviders={paymentStatus}
          onDepositFunds={async (amount, method, reference, meta) => {
            let finalRef = reference;
            if (meta?.railMode === 'live') {
              const idToken = await auth.currentUser?.getIdToken();
              if (!idToken) {
                throw new Error(
                  'Sign in with the verified workspace owner Google account to run Live US–MX Rails.'
                );
              }
              const quoteRes = await fetch('/api/compliance/us-mx-quote', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${idToken}`,
                },
                body: JSON.stringify({
                  amount,
                  currency,
                  corridor: meta.corridor,
                  method,
                  partyName: meta.partyName,
                }),
              });
              const quoteData = (await quoteRes.json()) as {
                error?: string;
                providerFee?: number;
                recipientCurrency?: string;
                recipientReceives?: number;
                btcEstimated?: number;
                rateSource?: string;
              };
              if (!quoteRes.ok) {
                throw new Error(quoteData.error || 'US–MX compliance screening rejected deposit.');
              }

              if (method === 'debit_card' || method === 'credit_card') {
                if (!paymentStatus.stripeConfigured) {
                  throw new Error(
                    'STRIPE_SECRET_KEY is not configured in Settings → Secrets for live card deposits.'
                  );
                }
                const intentRes = await fetch('/api/payments/stripe/deposit-intent', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${idToken}`,
                  },
                  body: JSON.stringify({
                    amount,
                    currency,
                    corridor: meta.corridor,
                    method,
                    holderName: meta.partyName,
                  }),
                });
                const intentData = (await intentRes.json()) as {
                  error?: string;
                  paymentIntentId?: string;
                  status?: string;
                };
                if (!intentRes.ok || !intentData.paymentIntentId) {
                  throw new Error(intentData.error || 'Stripe PaymentIntent failed.');
                }
                finalRef = `${reference} · Stripe ${intentData.paymentIntentId}`;
                setTopBannerMsg(
                  `Live Stripe Intent ${intentData.paymentIntentId} (${intentData.status}) · Reg E est. payout ${quoteData.recipientReceives} ${quoteData.recipientCurrency} (30m cancel window).`
                );
              } else if (method === 'spei') {
                if (!paymentStatus.bitsoConfigured) {
                  throw new Error(
                    'BITSO_API_KEY and BITSO_API_SECRET are not configured in Settings → Secrets for live SPEI.'
                  );
                }
                const speiRes = await fetch('/api/payments/bitso/spei-funding', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    Authorization: `Bearer ${idToken}`,
                  },
                });
                const speiData = (await speiRes.json()) as {
                  error?: string;
                  destination?: { account_identifier?: string; clabe?: string };
                };
                if (!speiRes.ok) {
                  throw new Error(speiData.error || 'Unable to fetch Bitso SPEI CLABE.');
                }
                const bitsoClabe =
                  speiData.destination?.account_identifier ||
                  speiData.destination?.clabe ||
                  'Bitso SPEI';
                finalRef = `${reference} · Bitso CLABE ${bitsoClabe}`;
                setTopBannerMsg(
                  `Live Bitso SPEI CLABE ${bitsoClabe} · Reg E est. ${quoteData.recipientReceives} ${quoteData.recipientCurrency} (${quoteData.rateSource}).`
                );
              } else if (method === 'bitcoin') {
                if (!paymentStatus.bitsoConfigured) {
                  throw new Error(
                    'BITSO_API_KEY and BITSO_API_SECRET are not configured in Settings → Secrets for live BTC.'
                  );
                }
                finalRef = `${reference} · Est ${quoteData.btcEstimated ?? 0} BTC (Bitso ${quoteData.rateSource})`;
                setTopBannerMsg(
                  `Live Bitso BTC quote: ${quoteData.btcEstimated ?? 0} BTC · Reg E fee ${quoteData.providerFee} ${currency}.`
                );
              }
            }

            if (currentUserId && roomId && primaryMember) {
              await depositMemberFunds(
                {
                  roomId,
                  uid: currentUserId,
                  userName: primaryMember.displayName,
                  amount,
                  method,
                  currency,
                  reference: finalRef,
                },
                db
              );
            } else {
              const cleanAmt = Number(amount.toFixed(2));
              const nextBal = Math.min(100000000, Number((guestBalance + cleanAmt).toFixed(2)));
              setGuestBalance(nextBal);
              saveGuestBalance(nextBal);
              const label = formatPaymentMethodLabel(method);
              const guestEv: RoomActivity = {
                id: `guest-act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                roomId: 'guest',
                type: 'deposit',
                fromUserId: 'guest',
                fromUserName: 'Guest Trader',
                amount: cleanAmt,
                currency: 'MXN',
                source: method,
                note: finalRef ? `Deposit via ${label} (${finalRef})` : `Deposit via ${label}`,
                createdAt: Timestamp.now(),
              };
              setGuestCashierActivity((prev) => {
                const next = [guestEv, ...prev];
                saveGuestCashierActivity(next);
                return next;
              });
              setTopBannerMsg(`Deposited ${formatMoney(cleanAmt, 'MXN')} via ${label}.`);
            }
          }}
          onWithdrawFunds={async (amount, method, destination, meta) => {
            let finalDest = destination;
            if (meta?.railMode === 'live') {
              const idToken = await auth.currentUser?.getIdToken();
              if (!idToken) {
                throw new Error(
                  'Sign in with the verified workspace owner Google account to run Live US–MX Rails.'
                );
              }
              const quoteRes = await fetch('/api/compliance/us-mx-quote', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${idToken}`,
                },
                body: JSON.stringify({
                  amount,
                  currency,
                  corridor: meta.corridor,
                  method,
                  partyName: meta.partyName,
                  clabe: meta.clabe,
                }),
              });
              const quoteData = (await quoteRes.json()) as {
                error?: string;
                clabeCheck?: { valid: boolean; reason?: string } | null;
                recipientCurrency?: string;
                recipientReceives?: number;
              };
              if (!quoteRes.ok) {
                throw new Error(quoteData.error || 'US–MX compliance screening rejected withdrawal.');
              }
              if (quoteData.clabeCheck && !quoteData.clabeCheck.valid) {
                throw new Error(quoteData.clabeCheck.reason || 'Invalid Banxico CLABE.');
              }

              if (method === 'debit_card' || method === 'credit_card') {
                throw new Error(
                  'Live cross-border payouts settle via Bitso SPEI (MXN) or Bitcoin. Select SPEI or BTC for Live withdrawal.'
                );
              }
              if (!paymentStatus.bitsoConfigured) {
                throw new Error(
                  'BITSO_API_KEY and BITSO_API_SECRET are not configured in Settings → Secrets for live payouts.'
                );
              }

              const wdRes = await fetch('/api/payments/bitso/withdraw', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${idToken}`,
                },
                body: JSON.stringify({
                  method,
                  amount,
                  clabe: meta.clabe,
                  beneficiaryName: meta.partyName,
                  btcAddress: meta.btcAddress,
                }),
              });
              const wdData = (await wdRes.json()) as {
                error?: string;
                withdrawal?: { wid?: string; id?: string };
                btcAmount?: number;
              };
              if (!wdRes.ok) {
                throw new Error(wdData.error || 'Bitso live withdrawal failed.');
              }
              const wid = wdData.withdrawal?.wid || wdData.withdrawal?.id || 'Bitso-OK';
              finalDest = `${destination} · Bitso ${wid}`;
              setTopBannerMsg(
                `Live Bitso ${method.toUpperCase()} payout submitted (${wid}) · Est. ${quoteData.recipientReceives} ${quoteData.recipientCurrency}.`
              );
            }

            if (currentUserId && roomId && primaryMember) {
              await withdrawMemberFunds(
                {
                  roomId,
                  uid: currentUserId,
                  userName: primaryMember.displayName,
                  amount,
                  method,
                  currency,
                  destination: finalDest,
                },
                db
              );
            } else {
              const cleanAmt = Number(amount.toFixed(2));
              if (cleanAmt > guestBalance) {
                throw new Error('Insufficient wallet balance for withdrawal.');
              }
              const nextBal = Math.max(0, Number((guestBalance - cleanAmt).toFixed(2)));
              setGuestBalance(nextBal);
              saveGuestBalance(nextBal);
              const label = formatPaymentMethodLabel(method);
              const guestEv: RoomActivity = {
                id: `guest-act-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                roomId: 'guest',
                type: 'withdraw',
                fromUserId: 'guest',
                fromUserName: 'Guest Trader',
                amount: cleanAmt,
                currency: 'MXN',
                source: method,
                note: finalDest
                  ? `Withdrawal via ${label} (${finalDest})`
                  : `Withdrawal via ${label}`,
                createdAt: Timestamp.now(),
              };
              setGuestCashierActivity((prev) => {
                const next = [guestEv, ...prev];
                saveGuestCashierActivity(next);
                return next;
              });
              setTopBannerMsg(`Withdrew ${formatMoney(cleanAmt, 'MXN')} via ${label}.`);
            }
          }}
          externalDraft={leftTicketDraft}
          onOpenCalculator={(seed) => {
            setCalcSeed({ key: Date.now(), ...seed });
            setShowPnlCalculator(true);
          }}
          rsiConfig={rsiConfig}
          onOpenRsiConfig={() => setShowRsiModal(true)}
          onToggleRsiEnabled={() =>
            updateRsiConfig({ ...rsiConfig, enabled: !rsiConfig.enabled })
          }
        />

        {/* RIGHT PANE: Friend's Co-Trade Terminal */}
        {layoutMode === 'split' && (
          currentUserId && partnerMember && !showFriendConnectPanel ? (
            <TraderPane
              roleLabel={friendDirUser ? 'Friend Terminal' : 'Friend Live Feed'}
              traderName={partnerMember.displayName}
              interactive={Boolean(friendDirUser)}
              isLiveRemoteMirrored={!friendDirUser}
              canSignOutFriend={Boolean(friendDirUser)}
              onSignOutFriend={() => void signOut(friendAuth)}
              connectActionLabel={!friendDirUser ? 'Sign In Here' : undefined}
              onConnectAction={!friendDirUser ? () => setShowFriendConnectPanel(true) : undefined}
              instruments={instruments}
              selectedSymbol={rightSymbol}
              onSelectSymbol={(sym) => {
                setRightSymbol(sym);
                if (friendDirUser && roomId) {
                  void updateMemberActiveSymbol(roomId, friendDirUser.uid, sym, friendDb);
                }
              }}
              prices={prices}
              prevPrices={prevPrices}
              quotes={quotes}
              candles={candles}
              feedMode={feedMode}
              feedPaused={feedPaused}
              onToggleFeedPaused={() => setFeedPaused((p) => !p)}
              granularity={granularity}
              onChangeGranularity={setGranularity}
              currency={currency}
              balance={partnerMember.balance}
              realizedProfit={partnerMember.realizedProfit}
              totalContributedToPot={partnerMember.totalContributedToPot}
              ownTrades={partnerTradeRows}
              partnerTrades={primaryTradeRows}
              partnerMember={primaryMember}
              roomActivity={roomActivity}
              potBalance={potBalance}
              totalRoomPotAdded={totalRoomPotAdded}
              currentPaneUserId={partnerMember.userId}
              roomMemberCount={roomMemberCount}
              potWithdrawProposal={potWithdrawProposal}
              onRequestPotWithdraw={
                friendDirUser && roomId
                  ? async (amount, mode) => {
                      await requestSharedPotWithdrawal(
                        {
                          roomId,
                          uid: friendDirUser.uid,
                          userName: partnerMember.displayName,
                          amount,
                          mode,
                          currency,
                        },
                        friendDb
                      );
                    }
                  : undefined
              }
              onApprovePotWithdraw={
                friendDirUser && roomId
                  ? async () => {
                      await approveSharedPotWithdrawal(
                        {
                          roomId,
                          uid: friendDirUser.uid,
                          userName: partnerMember.displayName,
                          currency,
                        },
                        friendDb
                      );
                    }
                  : undefined
              }
              onCancelPotWithdraw={
                friendDirUser && roomId
                  ? async () => {
                      await cancelSharedPotWithdrawal(
                        {
                          roomId,
                          uid: friendDirUser.uid,
                          userName: partnerMember.displayName,
                          currency,
                        },
                        friendDb
                      );
                    }
                  : undefined
              }
              onPlaceTrade={
                friendDirUser && roomId
                  ? async (order) => {
                      const inst =
                        instruments.find((i) => i.id === order.symbol) ?? instruments[0];
                      const bid = quotes[inst.id]?.bid ?? prices[inst.id] ?? inst.basePrice;
                      const ask = quotes[inst.id]?.ask ?? bid + inst.spread;
                      const entryPrice = order.side === 'buy' ? ask : bid;

                      await openRoomTrade(
                        {
                          roomId,
                          uid: friendDirUser.uid,
                          userName: partnerMember.displayName,
                          symbol: order.symbol,
                          symbolName: order.symbolName,
                          side: order.side,
                          stake: order.stake,
                          currency,
                          entryPrice,
                          stopLoss: order.stopLoss,
                          takeProfit: order.takeProfit,
                        },
                        friendDb
                      );
                    }
                  : undefined
              }
              onCloseTrade={
                friendDirUser && roomId
                  ? async (trade, closePrice, pnl) => {
                      await closeRoomTrade(
                        {
                          roomId,
                          tradeId: trade.id,
                          uid: friendDirUser.uid,
                          closePrice,
                          pnl,
                          closeReason: 'manual',
                        },
                        friendDb
                      );
                    }
                  : undefined
              }
              onUpdateTradeLimits={
                friendDirUser && roomId
                  ? async (trade, stopLoss, takeProfit) => {
                      await updateRoomTradeLimits(
                        {
                          roomId,
                          tradeId: trade.id,
                          stopLoss,
                          takeProfit,
                        },
                        friendDb
                      );
                    }
                  : undefined
              }
              onDeleteClosedTrade={
                friendDirUser && roomId
                  ? async (tradeId) => {
                      await deleteRoomTrade(roomId, tradeId, friendDb);
                    }
                  : undefined
              }
              onResetBalance={
                friendDirUser && roomId
                  ? async () => {
                      await resetRoomMemberDemoBalance(roomId, friendDirUser.uid, friendDb);
                    }
                  : undefined
              }
              onSendFunds={
                friendDirUser && roomId && primaryMember
                  ? async (toUid, toName, amount, note) => {
                      await sendFundsToFriend(
                        {
                          roomId,
                          fromUid: friendDirUser.uid,
                          fromName: partnerMember.displayName,
                          toUid,
                          toName,
                          amount,
                          currency,
                          note,
                        },
                        friendDb
                      );
                    }
                  : undefined
              }
              onContributeToPot={
                friendDirUser && roomId
                  ? async (amount, useProfitsFirst, note) => {
                      await contributeToSharedPot(
                        {
                          roomId,
                          uid: friendDirUser.uid,
                          userName: partnerMember.displayName,
                          amount,
                          useProfitsFirst,
                          currency,
                          note,
                        },
                        friendDb
                      );
                    }
                  : undefined
              }
              paymentProviders={paymentStatus}
              onDepositFunds={
                friendDirUser && roomId
                  ? async (amount, method, reference, meta) => {
                      if (meta?.railMode === 'live') {
                        throw new Error(
                          'Live Stripe & Bitso US–MX transfers are authorized only from the owner Left terminal session. Use Demo Ledger on this pane or execute Live Rails from the owner terminal.'
                        );
                      }
                      await depositMemberFunds(
                        {
                          roomId,
                          uid: friendDirUser.uid,
                          userName: partnerMember.displayName,
                          amount,
                          method,
                          currency,
                          reference,
                        },
                        friendDb
                      );
                    }
                  : undefined
              }
              onWithdrawFunds={
                friendDirUser && roomId
                  ? async (amount, method, destination, meta) => {
                      if (meta?.railMode === 'live') {
                        throw new Error(
                          'Live Stripe & Bitso US–MX payouts are authorized only from the owner Left terminal session. Use Demo Ledger on this pane or execute Live Rails from the owner terminal.'
                        );
                      }
                      await withdrawMemberFunds(
                        {
                          roomId,
                          uid: friendDirUser.uid,
                          userName: partnerMember.displayName,
                          amount,
                          method,
                          currency,
                          destination,
                        },
                        friendDb
                      );
                    }
                  : undefined
              }
              externalDraft={rightTicketDraft}
              onOpenCalculator={(seed) => {
                setCalcSeed({ key: Date.now(), ...seed });
                setShowPnlCalculator(true);
              }}
              rsiConfig={rsiConfig}
              onOpenRsiConfig={() => setShowRsiModal(true)}
              onToggleRsiEnabled={() =>
                updateRsiConfig({ ...rsiConfig, enabled: !rsiConfig.enabled })
              }
            />
          ) : !showFriendConnectPanel ? (
            <TraderPane
              roleLabel="Friend Terminal"
              traderName="Practice Partner"
              interactive={true}
              connectActionLabel="Connect Friend"
              onConnectAction={() => setShowFriendConnectPanel(true)}
              instruments={instruments}
              selectedSymbol={rightSymbol}
              onSelectSymbol={setRightSymbol}
              prices={prices}
              prevPrices={prevPrices}
              quotes={quotes}
              candles={candles}
              feedMode={feedMode}
              feedPaused={feedPaused}
              onToggleFeedPaused={() => setFeedPaused((p) => !p)}
              granularity={granularity}
              onChangeGranularity={setGranularity}
              currency={currency}
              balance={rightGuestBalance}
              realizedProfit={rightGuestProfit}
              totalContributedToPot={0}
              ownTrades={rightGuestTrades}
              partnerTrades={primaryTradeRows}
              partnerMember={primaryMember}
              roomActivity={currentUserId ? roomActivity : guestCashierActivity}
              potBalance={potBalance}
              totalRoomPotAdded={currentUserId ? totalRoomPotAdded : 0}
              currentPaneUserId="guest-right"
              roomMemberCount={roomMemberCount}
              onPlaceTrade={async (order) => {
                const inst = instruments.find((i) => i.id === order.symbol) ?? instruments[0];
                const bid = quotes[inst.id]?.bid ?? prices[inst.id] ?? inst.basePrice;
                const ask = quotes[inst.id]?.ask ?? bid + inst.spread;
                const entryPrice = order.side === 'buy' ? ask : bid;

                const row: UnifiedTradeRow = {
                  id: `guest-r-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                  userId: 'guest-right',
                  userName: 'Practice Partner',
                  symbol: order.symbol,
                  symbolName: order.symbolName,
                  side: order.side,
                  stake: order.stake,
                  currency,
                  entryPrice,
                  stopLoss: order.stopLoss,
                  takeProfit: order.takeProfit,
                  status: 'open',
                  openedAtMs: Date.now(),
                };
                setRightGuestTrades((prev) => {
                  const next = [row, ...prev];
                  saveGuestTrades(next, RIGHT_GUEST_TRADES_KEY);
                  return next;
                });
              }}
              onCloseTrade={async (trade, closePrice, pnl) => {
                const nextBal = Math.max(0, Number((rightGuestBalance + pnl).toFixed(2)));
                setRightGuestBalance(nextBal);
                saveGuestBalance(nextBal, RIGHT_GUEST_BAL_KEY);
                if (pnl > 0) setRightGuestProfit((p) => Number((p + pnl).toFixed(2)));
                setRightGuestTrades((prev) => {
                  const next = prev.map((t) =>
                    t.id === trade.id
                      ? { ...t, status: 'closed' as const, closePrice, pnl, closeReason: 'manual' as const }
                      : t
                  );
                  saveGuestTrades(next, RIGHT_GUEST_TRADES_KEY);
                  return next;
                });
              }}
              onUpdateTradeLimits={async (trade, stopLoss, takeProfit) => {
                setRightGuestTrades((prev) => {
                  const next = prev.map((t) =>
                    t.id === trade.id ? { ...t, stopLoss, takeProfit } : t
                  );
                  saveGuestTrades(next, RIGHT_GUEST_TRADES_KEY);
                  return next;
                });
              }}
              onDeleteClosedTrade={async (tradeId) => {
                setRightGuestTrades((prev) => {
                  const next = prev.filter((t) => t.id !== tradeId);
                  saveGuestTrades(next, RIGHT_GUEST_TRADES_KEY);
                  return next;
                });
              }}
              onResetBalance={async () => {
                setRightGuestBalance(10000);
                setRightGuestProfit(0);
                saveGuestBalance(10000, RIGHT_GUEST_BAL_KEY);
              }}
              paymentProviders={paymentStatus}
              externalDraft={rightTicketDraft}
              onOpenCalculator={(seed) => {
                setCalcSeed({ key: Date.now(), ...seed });
                setShowPnlCalculator(true);
              }}
              rsiConfig={rsiConfig}
              onOpenRsiConfig={() => setShowRsiModal(true)}
              onToggleRsiEnabled={() =>
                updateRsiConfig({ ...rsiConfig, enabled: !rsiConfig.enabled })
              }
            />
          ) : (
            /* Right Side Onboarding: Friend Log On (Same Screen OR Remote Invite Link) */
            <section
              aria-label="Friend Terminal Connect"
              className="flex flex-col min-h-0 bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded-md overflow-hidden"
            >
              <div className="px-3.5 py-2.5 bg-slate-50/80 dark:bg-[#202933] border-b border-slate-200 dark:border-[#2b3543] flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Users className="w-4 h-4 text-blue-500" />
                  <span className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Friend Terminal
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    Boom 50 Index · MXN
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowFriendConnectPanel(false)}
                    className="px-2 py-0.5 text-[11px] font-medium bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] text-slate-700 dark:text-slate-200 rounded hover:bg-slate-100 dark:hover:bg-[#262f3f]"
                  >
                    Back to Terminal
                  </button>
                </div>
              </div>

              <div className="flex-1 p-6 flex items-center justify-center overflow-y-auto">
                <div className="max-w-md w-full space-y-5">
                  <div className="space-y-1.5">
                    <h2 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                      Co-Trade Live With a Friend
                    </h2>
                    <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                      Log a friend in right here on this terminal or send them your Room Invite Link so you can both trade Boom 50 Index side-by-side, see each other&apos;s Buy and Sell positions, send funds, and grow a shared profit pot.
                    </p>
                  </div>

                  {!currentUserId ? (
                    <div className="p-4 bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded space-y-3">
                      <p className="text-xs text-slate-700 dark:text-slate-300">
                        Sign in with Google first to create your live Co-Trade Room, enable transfers, and unlock the Shared Pot.
                      </p>
                      <button
                        type="button"
                        onClick={onRequestSignIn}
                        className="w-full py-2 px-4 inline-flex items-center justify-center gap-2 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded transition-colors"
                      >
                        <LogIn className="w-3.5 h-3.5" />
                        <span>Sign in with Google to Start Co-Trade Room</span>
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-3">
                      <div className="p-4 bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded space-y-3">
                        <div className="flex items-center justify-between gap-2">
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            Option 1 · Friend Signs In Here (Same Screen)
                          </p>
                          <div className="inline-flex p-0.5 bg-white dark:bg-[#151e29] border border-slate-200 dark:border-[#2b3543] rounded text-[10px]">
                            {(
                              [
                                { id: 'providers', label: 'Google / FB' },
                                { id: 'signin', label: 'Sign In' },
                                { id: 'signup', label: 'Register' },
                              ] as const
                            ).map((t) => (
                              <button
                                key={t.id}
                                type="button"
                                onClick={() => {
                                  setFriendAuthTab(t.id);
                                  setFriendAuthError(null);
                                  setFriendAuthNotice(null);
                                }}
                                className={`px-2 py-0.5 rounded-xs font-medium ${
                                  friendAuthTab === t.id
                                    ? 'bg-blue-600 text-white'
                                    : 'text-slate-600 dark:text-slate-300'
                                }`}
                              >
                                {t.label}
                              </button>
                            ))}
                          </div>
                        </div>

                        {friendAuthTab === 'providers' && (
                          <div className="space-y-2">
                            <p className="text-[11px] text-slate-500 dark:text-slate-400">
                              Opens an isolated session for your friend without signing you out of the left terminal.
                            </p>
                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                              <button
                                type="button"
                                onClick={handleFriendSignIn}
                                disabled={friendSigningIn || !roomId}
                                className="py-2 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-medium bg-white dark:bg-[#151e29] border border-slate-300 dark:border-[#2b3543] hover:border-blue-500 text-slate-900 dark:text-slate-100 rounded transition-colors disabled:opacity-50"
                              >
                                <LogIn className="w-3.5 h-3.5 text-blue-500" />
                                <span>{friendSigningIn ? 'Signing in...' : 'Google'}</span>
                              </button>
                              <button
                                type="button"
                                onClick={handleFriendFacebookSignIn}
                                disabled={friendSigningIn || !roomId}
                                className="py-2 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-medium bg-[#1877F2] hover:bg-[#166FE5] text-white rounded transition-colors disabled:opacity-50"
                              >
                                <LogIn className="w-3.5 h-3.5" />
                                <span>{friendSigningIn ? 'Signing in...' : 'Facebook'}</span>
                              </button>
                            </div>
                          </div>
                        )}

                        {friendAuthTab === 'signin' && (
                          <form onSubmit={handleFriendManualSignIn} className="space-y-2">
                            <input
                              type="text"
                              value={friendIdentifier}
                              onChange={(e) => setFriendIdentifier(e.target.value)}
                              placeholder="Friend username or email"
                              aria-label="Friend username or email"
                              className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#151e29] border border-slate-300 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                            />
                            <input
                              type="password"
                              value={friendPassword}
                              onChange={(e) => setFriendPassword(e.target.value)}
                              placeholder="Password"
                              aria-label="Friend password"
                              className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#151e29] border border-slate-300 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                            />
                            <div className="flex items-center justify-between gap-2">
                              <button
                                type="button"
                                onClick={() => void handleFriendResetPassword()}
                                disabled={friendSigningIn}
                                className="text-[11px] text-blue-600 dark:text-blue-400 hover:underline"
                              >
                                Forgot password?
                              </button>
                              <button
                                type="submit"
                                disabled={friendSigningIn || !roomId}
                                className="px-3 py-1.5 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded disabled:opacity-50"
                              >
                                {friendSigningIn ? 'Signing in...' : 'Sign In Friend'}
                              </button>
                            </div>
                          </form>
                        )}

                        {friendAuthTab === 'signup' && (
                          <form onSubmit={handleFriendManualSignUp} className="space-y-2">
                            <input
                              type="text"
                              value={friendSignupUsername}
                              onChange={(e) => setFriendSignupUsername(e.target.value)}
                              placeholder="Friend username (e.g. partner_mx)"
                              aria-label="Friend new username"
                              className="w-full px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-[#151e29] border border-slate-300 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                            />
                            <input
                              type="email"
                              value={friendSignupEmail}
                              onChange={(e) => setFriendSignupEmail(e.target.value)}
                              placeholder="Friend email address"
                              aria-label="Friend email address"
                              className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#151e29] border border-slate-300 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                            />
                            <input
                              type="password"
                              value={friendPassword}
                              onChange={(e) => setFriendPassword(e.target.value)}
                              placeholder="Password (6+ characters)"
                              aria-label="Friend new password"
                              className="w-full px-2.5 py-1.5 text-xs bg-white dark:bg-[#151e29] border border-slate-300 dark:border-[#2b3543] rounded text-slate-900 dark:text-slate-100"
                            />
                            <button
                              type="submit"
                              disabled={friendSigningIn || !roomId}
                              className="w-full py-1.5 px-3 text-xs font-medium bg-blue-600 hover:bg-blue-700 text-white rounded disabled:opacity-50"
                            >
                              {friendSigningIn ? 'Creating Account...' : 'Create Friend Account'}
                            </button>
                          </form>
                        )}

                        {friendAuthError && (
                          <div className="space-y-1.5" role="alert">
                            <p className="text-[11px] text-red-500">{friendAuthError}</p>
                            {friendDisabledProvider && friendDisabledProvider !== 'google' && (
                              <a
                                href={FIREBASE_CONSOLE_PROVIDERS_URL}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400 hover:underline"
                              >
                                <span>
                                  Enable {friendDisabledProvider === 'facebook' ? 'Facebook' : 'Email/Password'} in Firebase Console
                                </span>
                                <ExternalLink className="w-3 h-3" />
                              </a>
                            )}
                          </div>
                        )}
                        {friendAuthNotice && (
                          <p className="text-[11px] text-emerald-500" role="status">
                            {friendAuthNotice}
                          </p>
                        )}
                      </div>

                      <div className="p-4 bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded space-y-2.5">
                        <div className="flex items-center justify-between">
                          <p className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                            Option 2 · Friend Joins From Their Device
                          </p>
                          {roomId && (
                            <span className="text-[11px] font-mono text-blue-600 dark:text-blue-400">
                              {roomId}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400">
                          Share your invite link. When they open it and sign in, their live trades and balance appear here automatically.
                        </p>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={handleCopyInvite}
                            disabled={!roomId}
                            className="flex-1 py-1.5 px-3 inline-flex items-center justify-center gap-1.5 text-xs font-medium bg-white dark:bg-[#262f3f] border border-slate-200 dark:border-[#2b3543] text-slate-800 dark:text-slate-100 rounded hover:bg-slate-100 dark:hover:bg-[#263042]"
                          >
                            <Link2 className="w-3.5 h-3.5" />
                            <span>{copiedInvite ? 'Invite Link Copied!' : 'Copy Invite Link'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={handleCreateNewRoom}
                            disabled={roomLoading}
                            className="py-1.5 px-3 text-xs font-medium bg-slate-100 dark:bg-[#202933] border border-slate-200 dark:border-[#2b3543] text-slate-700 dark:text-slate-300 rounded hover:bg-slate-200 dark:hover:bg-[#262f3f]"
                          >
                            New Room
                          </button>
                        </div>
                      </div>

                      <form
                        onSubmit={handleJoinByCode}
                        className="p-3 bg-slate-50 dark:bg-[#0f1720] border border-slate-200 dark:border-[#2b3543] rounded flex items-center gap-2"
                      >
                        <input
                          type="text"
                          value={joinCodeInput}
                          onChange={(e) => setJoinCodeInput(e.target.value)}
                          placeholder="Have a friend's room code? e.g. RM_ABC123"
                          aria-label="Enter friend room code"
                          className="flex-1 px-2.5 py-1.5 text-xs font-mono bg-white dark:bg-[#11161F] border border-slate-200 dark:border-[#232B38] rounded text-slate-900 dark:text-slate-100"
                        />
                        <button
                          type="submit"
                          disabled={!joinCodeInput.trim() || roomLoading}
                          className="px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 rounded disabled:opacity-50"
                        >
                          Join
                        </button>
                      </form>
                    </div>
                  )}
                </div>
              </div>
            </section>
          )
        )}
      </div>

      <RsiConfigModal
        isOpen={showRsiModal}
        config={rsiConfig}
        previewCandles={candles[leftSymbol] ?? []}
        onClose={() => setShowRsiModal(false)}
        onApply={updateRsiConfig}
      />
    </div>
  );
};

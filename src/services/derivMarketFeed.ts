export type InstrumentCategory = 'boom' | 'crash' | 'volatility';

export interface MarketInstrument {
  id: string;
  derivSymbol: string;
  name: string;
  category: InstrumentCategory;
  basePrice: number;
  spread: number;
  decimals: number;
  spikeDirection: 1 | -1 | 0;
  spikeProb: number;
}

export interface MarketCandle {
  epoch: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

export type MarketFeedMode = 'connecting' | 'live' | 'simulated';

export const DEFAULT_INSTRUMENTS: MarketInstrument[] = [
  {
    id: '1HZ100V',
    derivSymbol: '1HZ100V',
    name: 'Volatility 100 (1s) Index',
    category: 'volatility',
    basePrice: 1245.5,
    spread: 0.2,
    decimals: 2,
    spikeDirection: 0,
    spikeProb: 0,
  },
  {
    id: 'BOOM_50',
    derivSymbol: 'BOOM50',
    name: 'Boom 50 Index',
    category: 'boom',
    basePrice: 4215.4,
    spread: 0.35,
    decimals: 2,
    spikeDirection: 1,
    spikeProb: 0.08,
  },
  {
    id: 'BOOM_300',
    derivSymbol: 'BOOM300N',
    name: 'Boom 300 Index',
    category: 'boom',
    basePrice: 2840.15,
    spread: 0.4,
    decimals: 2,
    spikeDirection: 1,
    spikeProb: 0.05,
  },
  {
    id: 'BOOM_500',
    derivSymbol: 'BOOM500',
    name: 'Boom 500 Index',
    category: 'boom',
    basePrice: 5124.8,
    spread: 0.45,
    decimals: 2,
    spikeDirection: 1,
    spikeProb: 0.04,
  },
  {
    id: 'BOOM_1000',
    derivSymbol: 'BOOM1000',
    name: 'Boom 1000 Index',
    category: 'boom',
    basePrice: 10892.3,
    spread: 0.6,
    decimals: 2,
    spikeDirection: 1,
    spikeProb: 0.03,
  },
  {
    id: 'CRASH_300',
    derivSymbol: 'CRASH300N',
    name: 'Crash 300 Index',
    category: 'crash',
    basePrice: 3420.6,
    spread: 0.4,
    decimals: 2,
    spikeDirection: -1,
    spikeProb: 0.05,
  },
  {
    id: 'CRASH_500',
    derivSymbol: 'CRASH500',
    name: 'Crash 500 Index',
    category: 'crash',
    basePrice: 4680.9,
    spread: 0.45,
    decimals: 2,
    spikeDirection: -1,
    spikeProb: 0.04,
  },
  {
    id: 'CRASH_1000',
    derivSymbol: 'CRASH1000',
    name: 'Crash 1000 Index',
    category: 'crash',
    basePrice: 6812.4,
    spread: 0.55,
    decimals: 2,
    spikeDirection: -1,
    spikeProb: 0.03,
  },
  {
    id: 'R_50',
    derivSymbol: 'R_50',
    name: 'Volatility 50 Index',
    category: 'volatility',
    basePrice: 214.65,
    spread: 0.08,
    decimals: 4,
    spikeDirection: 0,
    spikeProb: 0,
  },
  {
    id: 'R_100',
    derivSymbol: 'R_100',
    name: 'Volatility 100 Index',
    category: 'volatility',
    basePrice: 1845.2,
    spread: 0.25,
    decimals: 2,
    spikeDirection: 0,
    spikeProb: 0,
  },
];

interface DerivActiveSymbol {
  symbol: string;
  display_name: string;
  pip?: number;
  market?: string;
  submarket?: string;
  exchange_is_open?: number;
}

export function stepSimulatedPrice(inst: MarketInstrument, current: number): number {
  const noise = (Math.random() - 0.5) * inst.basePrice * 0.0005;
  if (inst.spikeDirection === 1) {
    if (Math.random() < inst.spikeProb) {
      const spike = inst.basePrice * (0.003 + Math.random() * 0.004);
      return Math.max(1, Number((current + spike).toFixed(inst.decimals)));
    }
    const drift = -inst.basePrice * 0.00025;
    return Math.max(1, Number((current + drift + noise).toFixed(inst.decimals)));
  }
  if (inst.spikeDirection === -1) {
    if (Math.random() < inst.spikeProb) {
      const drop = inst.basePrice * (0.003 + Math.random() * 0.004);
      return Math.max(1, Number((current - drop).toFixed(inst.decimals)));
    }
    const drift = inst.basePrice * 0.00025;
    return Math.max(1, Number((current + drift + noise).toFixed(inst.decimals)));
  }
  return Math.max(1, Number((current + noise * 1.4).toFixed(inst.decimals)));
}

export function buildInitialSimulatedMarket(granularitySec = 60): {
  prices: Record<string, number>;
  candles: Record<string, MarketCandle[]>;
} {
  const prices: Record<string, number> = {};
  const candles: Record<string, MarketCandle[]> = {};
  const nowEpoch = Math.floor(Date.now() / 1000);
  const alignedNow = nowEpoch - (nowEpoch % granularitySec);

  DEFAULT_INSTRUMENTS.forEach((inst) => {
    let price = inst.basePrice;
    const list: MarketCandle[] = [];
    const count = 48;
    for (let i = 0; i < count; i++) {
      const epoch = alignedNow - (count - 1 - i) * granularitySec;
      const open = price;
      let high = open;
      let low = open;
      let close = open;
      for (let t = 0; t < 4; t++) {
        close = stepSimulatedPrice(inst, close);
        high = Math.max(high, close);
        low = Math.min(low, close);
      }
      list.push({ epoch, open, high, low, close });
      price = close;
    }
    prices[inst.id] = price;
    candles[inst.id] = list;
  });

  return { prices, candles };
}

function pipToDecimals(pip?: number, fallback = 2): number {
  if (!pip || pip <= 0) return fallback;
  const parts = pip.toString().split('.');
  return parts[1] ? Math.min(6, parts[1].length) : 0;
}

function inferCategory(name: string, symbol: string): InstrumentCategory | null {
  const lower = `${name} ${symbol}`.toLowerCase();
  if (lower.includes('boom')) return 'boom';
  if (lower.includes('crash')) return 'crash';
  if (lower.includes('volatility')) return 'volatility';
  return null;
}

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/\s+/g, ' ').trim();
}

export interface DerivFeedCallbacks {
  onStatus: (status: MarketFeedMode) => void;
  onInstruments: (instruments: MarketInstrument[]) => void;
  onTick: (instrumentId: string, price: number, bid?: number, ask?: number, epoch?: number) => void;
  onCandlesHistory: (instrumentId: string, candles: MarketCandle[]) => void;
  onCandleUpdate: (instrumentId: string, candle: MarketCandle) => void;
}

const DERIV_PUBLIC_WS_URL = 'wss://ws.derivws.com/websockets/v3?app_id=1089';

export class DerivMarketFeedClient {
  private ws: WebSocket | null = null;
  private callbacks: DerivFeedCallbacks;
  private instruments: MarketInstrument[] = [...DEFAULT_INSTRUMENTS];
  private derivToId = new Map<string, string>();
  private subscribedInstrumentIds = new Set<string>(['1HZ100V']);
  private activeTickSymbols = new Set<string>();
  private granularity = 1;
  private closed = false;
  private reconnectTimer: number | null = null;
  private connectTimeout: number | null = null;
  private hasReceivedLiveData = false;

  constructor(callbacks: DerivFeedCallbacks) {
    this.callbacks = callbacks;
    this.rebuildMap();
  }

  private rebuildMap() {
    this.derivToId.clear();
    this.instruments.forEach((inst) => {
      this.derivToId.set(inst.derivSymbol, inst.id);
    });
  }

  start(activeInstrumentId: string, granularity: number) {
    this.closed = false;
    this.subscribedInstrumentIds = new Set([activeInstrumentId]);
    this.granularity = granularity;
    this.connect();
  }

  stop() {
    this.closed = true;
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.connectTimeout !== null) {
      window.clearTimeout(this.connectTimeout);
      this.connectTimeout = null;
    }
    if (this.ws) {
      try {
        this.ws.close();
      } catch {
        // ignore
      }
      this.ws = null;
    }
  }

  setChartSubscriptions(instrumentIds: string[], granularity: number) {
    const clean = Array.from(new Set(instrumentIds.filter(Boolean)));
    if (clean.length === 0) return;
    const prevKey = Array.from(this.subscribedInstrumentIds).sort().join(',');
    const nextKey = [...clean].sort().join(',');
    const changed = prevKey !== nextKey || this.granularity !== granularity;
    this.subscribedInstrumentIds = new Set(clean);
    this.granularity = granularity;
    if (!changed) return;
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.subscribeChartCandles();
    }
  }

  setChartSubscription(instrumentId: string, granularity: number) {
    this.setChartSubscriptions([instrumentId], granularity);
  }

  private send(payload: Record<string, unknown>) {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(payload));
    }
  }

  private connect() {
    if (this.closed) return;
    this.callbacks.onStatus('connecting');
    this.hasReceivedLiveData = false;

    try {
      this.ws = new WebSocket(DERIV_PUBLIC_WS_URL);
    } catch {
      this.callbacks.onStatus('simulated');
      this.scheduleReconnect();
      return;
    }

    if (this.connectTimeout !== null) window.clearTimeout(this.connectTimeout);
    this.connectTimeout = window.setTimeout(() => {
      if (!this.hasReceivedLiveData && !this.closed) {
        this.callbacks.onStatus('simulated');
      }
    }, 4500);

    this.ws.onopen = () => {
      if (this.closed) return;
      this.send({ active_symbols: 'brief', product_type: 'basic' });
      // Also optimistically subscribe to active instrument candles right away
      this.subscribeChartCandles();
    };

    this.ws.onmessage = (event) => {
      if (this.closed) return;
      try {
        const msg = JSON.parse(event.data as string);
        this.handleMessage(msg);
      } catch {
        // ignore malformed packet
      }
    };

    this.ws.onerror = () => {
      if (!this.closed && !this.hasReceivedLiveData) {
        this.callbacks.onStatus('simulated');
      }
    };

    this.ws.onclose = () => {
      if (this.closed) return;
      if (!this.hasReceivedLiveData) {
        this.callbacks.onStatus('simulated');
      }
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect() {
    if (this.closed || this.reconnectTimer !== null) return;
    this.reconnectTimer = window.setTimeout(() => {
      this.reconnectTimer = null;
      this.connect();
    }, 8000);
  }

  private subscribeChartCandles() {
    this.send({ forget_all: 'candles' });

    this.subscribedInstrumentIds.forEach((id) => {
      const inst = this.instruments.find((i) => i.id === id) ?? this.instruments[0];
      if (!inst) return;
      if (this.granularity <= 1) {
        this.send({
          ticks_history: inst.derivSymbol,
          style: 'ticks',
          count: 60,
          end: 'latest',
        });
        if (!this.activeTickSymbols.has(inst.derivSymbol)) {
          this.activeTickSymbols.add(inst.derivSymbol);
          this.send({
            ticks: inst.derivSymbol,
            subscribe: 1,
          });
        }
      } else {
        this.send({
          ticks_history: inst.derivSymbol,
          style: 'candles',
          granularity: this.granularity,
          count: 60,
          adjust_start_time: 1,
          end: 'latest',
          subscribe: 1,
        });
      }
    });
  }

  private subscribeWatchlistTicks() {
    this.send({ forget_all: 'ticks' });
    this.activeTickSymbols.clear();
    const priorityIds = new Set<string>([
      '1HZ100V',
      'BOOM_50',
      ...this.subscribedInstrumentIds,
      ...this.instruments.slice(0, 12).map((i) => i.id),
    ]);
    this.instruments
      .filter((i) => priorityIds.has(i.id))
      .forEach((inst) => {
        this.activeTickSymbols.add(inst.derivSymbol);
        this.send({
          ticks: inst.derivSymbol,
          subscribe: 1,
        });
      });
  }

  private handleMessage(msg: Record<string, unknown>) {
    const msgType = msg.msg_type as string | undefined;

    if (msgType === 'active_symbols' && Array.isArray(msg.active_symbols)) {
      this.mergeActiveSymbols(msg.active_symbols as DerivActiveSymbol[]);
      this.subscribeWatchlistTicks();
      this.subscribeChartCandles();
      return;
    }

    if (msgType === 'tick' && msg.tick && typeof msg.tick === 'object') {
      const tick = msg.tick as {
        symbol: string;
        quote: number | string;
        epoch?: number | string;
        bid?: number | string;
        ask?: number | string;
      };
      const id = this.derivToId.get(tick.symbol);
      if (!id) return;
      const quote = Number(tick.quote);
      if (!Number.isFinite(quote)) return;
      const epoch = tick.epoch !== undefined ? Number(tick.epoch) : Math.floor(Date.now() / 1000);
      const bid = tick.bid !== undefined ? Number(tick.bid) : undefined;
      const ask = tick.ask !== undefined ? Number(tick.ask) : undefined;
      this.markLive();
      this.callbacks.onTick(id, quote, bid, ask, Number.isFinite(epoch) ? epoch : undefined);
      return;
    }

    if (msgType === 'history' && msg.history && typeof msg.history === 'object') {
      const echo = msg.echo_req as { ticks_history?: string } | undefined;
      const derivSym = echo?.ticks_history;
      const id = derivSym ? this.derivToId.get(derivSym) : undefined;
      if (!id || !this.subscribedInstrumentIds.has(id) || this.granularity > 1) return;

      const hist = msg.history as {
        prices?: Array<number | string>;
        times?: Array<number | string>;
      };
      const prices = Array.isArray(hist.prices) ? hist.prices.map(Number) : [];
      const times = Array.isArray(hist.times) ? hist.times.map(Number) : [];
      if (prices.length === 0) return;

      const parsed: MarketCandle[] = [];
      for (let i = 0; i < prices.length; i++) {
        const close = prices[i];
        if (!Number.isFinite(close)) continue;
        const open = i > 0 && Number.isFinite(prices[i - 1]) ? prices[i - 1] : close;
        const epoch = Number.isFinite(times[i]) ? times[i] : Math.floor(Date.now() / 1000) - (prices.length - i);
        parsed.push({
          epoch,
          open,
          high: Math.max(open, close),
          low: Math.min(open, close),
          close,
        });
      }

      if (parsed.length > 0) {
        this.markLive();
        this.callbacks.onCandlesHistory(id, parsed);
        const last = parsed[parsed.length - 1];
        this.callbacks.onTick(id, last.close, undefined, undefined, last.epoch);
      }
      return;
    }

    if (msgType === 'candles' && Array.isArray(msg.candles)) {
      const echo = msg.echo_req as { ticks_history?: string; granularity?: number } | undefined;
      const derivSym = echo?.ticks_history;
      const id = derivSym ? this.derivToId.get(derivSym) : undefined;
      if (!id || !this.subscribedInstrumentIds.has(id)) return;
      if (echo?.granularity && echo.granularity !== this.granularity) return;

      const parsed: MarketCandle[] = (
        msg.candles as Array<{
          epoch: number;
          open: number | string;
          high: number | string;
          low: number | string;
          close: number | string;
        }>
      )
        .map((c) => ({
          epoch: Number(c.epoch),
          open: Number(c.open),
          high: Number(c.high),
          low: Number(c.low),
          close: Number(c.close),
        }))
        .filter((c) => Number.isFinite(c.open) && Number.isFinite(c.close));

      if (parsed.length > 0) {
        this.markLive();
        this.callbacks.onCandlesHistory(id, parsed);
        const last = parsed[parsed.length - 1];
        this.callbacks.onTick(id, last.close);
      }
      return;
    }

    if (msgType === 'ohlc' && msg.ohlc && typeof msg.ohlc === 'object') {
      const ohlc = msg.ohlc as {
        symbol: string;
        epoch: number | string;
        open: number | string;
        high: number | string;
        low: number | string;
        close: number | string;
        granularity?: number | string;
      };
      const id = this.derivToId.get(ohlc.symbol);
      if (!id || !this.subscribedInstrumentIds.has(id)) return;
      if (ohlc.granularity && Number(ohlc.granularity) !== this.granularity) return;

      const candle: MarketCandle = {
        epoch: Number(ohlc.epoch),
        open: Number(ohlc.open),
        high: Number(ohlc.high),
        low: Number(ohlc.low),
        close: Number(ohlc.close),
      };
      if (!Number.isFinite(candle.close)) return;

      this.markLive();
      this.callbacks.onCandleUpdate(id, candle);
      this.callbacks.onTick(id, candle.close);
    }
  }

  private markLive() {
    if (!this.hasReceivedLiveData) {
      this.hasReceivedLiveData = true;
      if (this.connectTimeout !== null) {
        window.clearTimeout(this.connectTimeout);
        this.connectTimeout = null;
      }
      this.callbacks.onStatus('live');
    }
  }

  private mergeActiveSymbols(rawList: DerivActiveSymbol[]) {
    const synthetic = rawList.filter((item) => {
      const cat = inferCategory(item.display_name || '', item.symbol || '');
      return cat !== null && (item.exchange_is_open === undefined || item.exchange_is_open === 1);
    });
    if (synthetic.length === 0) return;

    const updatedDefaults = DEFAULT_INSTRUMENTS.map((def) => {
      const targetName = normalizeName(def.name);
      const match =
        synthetic.find((s) => normalizeName(s.display_name) === targetName) ??
        synthetic.find((s) => {
          if (def.id === '1HZ100V') return s.symbol === '1HZ100V' || /volatility\s*100\s*\(1s\)/i.test(s.display_name);
          if (def.id === 'BOOM_50') return /\bboom\s*50\b/i.test(s.display_name);
          if (def.id === 'BOOM_300') return /\bboom\s*300\b/i.test(s.display_name);
          if (def.id === 'BOOM_500') return /\bboom\s*500\b/i.test(s.display_name);
          if (def.id === 'BOOM_1000') return /\bboom\s*1000\b/i.test(s.display_name);
          if (def.id === 'CRASH_300') return /\bcrash\s*300\b/i.test(s.display_name);
          if (def.id === 'CRASH_500') return /\bcrash\s*500\b/i.test(s.display_name);
          if (def.id === 'CRASH_1000') return /\bcrash\s*1000\b/i.test(s.display_name);
          if (def.id === 'R_50') return /^volatility\s*50\s*index$/i.test(s.display_name);
          if (def.id === 'R_100') return /^volatility\s*100\s*index$/i.test(s.display_name);
          return false;
        });

      if (!match) return def;
      return {
        ...def,
        derivSymbol: match.symbol,
        name: match.display_name || def.name,
        decimals: pipToDecimals(match.pip, def.decimals),
      };
    });

    const usedDerivSymbols = new Set(updatedDefaults.map((i) => i.derivSymbol));
    const extras: MarketInstrument[] = [];

    synthetic.forEach((s) => {
      if (usedDerivSymbols.has(s.symbol)) return;
      const cat = inferCategory(s.display_name, s.symbol);
      if (!cat) return;
      // Include key Boom / Crash / Volatility 1s variants cleanly
      if (
        cat === 'boom' ||
        cat === 'crash' ||
        /volatility\s*(10|25|50|75|100)\s*(\(1s\)\s*)?index/i.test(s.display_name)
      ) {
        extras.push({
          id: s.symbol,
          derivSymbol: s.symbol,
          name: s.display_name,
          category: cat,
          basePrice: 1000,
          spread: 0.25,
          decimals: pipToDecimals(s.pip, 2),
          spikeDirection: cat === 'boom' ? 1 : cat === 'crash' ? -1 : 0,
          spikeProb: cat === 'volatility' ? 0 : 0.04,
        });
      }
    });

    // Keep Boom 50 Index strictly at index 0
    this.instruments = [...updatedDefaults, ...extras.slice(0, 8)];
    this.rebuildMap();
    this.callbacks.onInstruments(this.instruments);
  }
}

import dns from 'node:dns/promises';
import net from 'node:net';
import type {
  Candle,
  ExchangeConfig,
  MarketTicker,
  Timeframe,
} from '../src/types.ts';

const FETCH_TIMEOUT_MS = 8500;
const TICKER_CACHE_TTL_MS = 5000;
const KLINE_CACHE_TTL_MS = 15000;

interface CacheEntry<T> {
  value: T;
  expiresAt: number;
}

const tickerCache = new Map<string, CacheEntry<MarketTicker[]>>();
const klineCache = new Map<string, CacheEntry<Candle[]>>();

function isPrivateIp(ip: string): boolean {
  if (net.isIPv4(ip)) {
    const parts = ip.split('.').map(Number);
    const [a, b] = parts;
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
    if (a >= 224) return true;
    return false;
  }
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    if (lower === '::1' || lower === '::') return true;
    if (lower.startsWith('fc') || lower.startsWith('fd')) return true;
    if (lower.startsWith('fe80:')) return true;
    if (lower.startsWith('::ffff:')) {
      const v4 = lower.replace('::ffff:', '');
      if (net.isIPv4(v4)) return isPrivateIp(v4);
    }
    return false;
  }
  return true;
}

export async function assertSafePublicUrl(rawUrl: string): Promise<URL> {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('آدرس URL نامعتبر است.');
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    throw new Error('تنها پروتکل‌های HTTP و HTTPS مجاز هستند.');
  }
  const hostname = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!hostname || hostname === 'localhost' || hostname.endsWith('.local')) {
    throw new Error('آدرس‌های داخلی یا localhost مجاز نیستند.');
  }
  if (net.isIP(hostname)) {
    if (isPrivateIp(hostname)) {
      throw new Error('دسترسی به شبکه‌های خصوصی یا لوکال مسدود است.');
    }
    return parsed;
  }
  try {
    const resolved = await dns.lookup(hostname, { all: true });
    if (resolved.length === 0) {
      throw new Error('دامنه قابل شناسایی نیست.');
    }
    for (const addr of resolved) {
      if (isPrivateIp(addr.address)) {
        throw new Error('آدرس IP مقصد متعلق به شبکه داخلی است و مجاز نیست.');
      }
    }
  } catch (err) {
    if (err instanceof Error && err.message.includes('مجاز')) throw err;
    throw new Error(`خطا در شناسایی دامنه ${hostname}`);
  }
  return parsed;
}

const BLOCKED_HEADERS = new Set([
  'host',
  'content-length',
  'transfer-encoding',
  'connection',
  'cookie',
  'set-cookie',
  'origin',
  'referer',
]);

async function safeFetchJson(
  url: string,
  config?: ExchangeConfig
): Promise<unknown> {
  const safeUrl = await assertSafePublicUrl(url);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), FETCH_TIMEOUT_MS);

  const headers: Record<string, string> = {
    Accept: 'application/json',
    'User-Agent': 'NabdArz-CryptoAlarm/1.0',
  };

  if (
    config?.apiHeaderName &&
    config?.apiHeaderValue &&
    /^[a-zA-Z0-9-]+$/.test(config.apiHeaderName.trim()) &&
    !BLOCKED_HEADERS.has(config.apiHeaderName.trim().toLowerCase())
  ) {
    headers[config.apiHeaderName.trim()] = config.apiHeaderValue.trim();
  }

  try {
    const res = await fetch(safeUrl.toString(), {
      method: 'GET',
      headers,
      redirect: 'error',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`پاسخ ناموفق سرور صرافی (HTTP ${res.status})`);
    }
    const text = await res.text();
    if (text.length > 15 * 1024 * 1024) {
      throw new Error('حجم پاسخ صرافی بیش از حد مجاز است.');
    }
    try {
      return JSON.parse(text);
    } catch {
      throw new Error('پاسخ دریافتی از صرافی در قالب JSON معتبر نیست.');
    }
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new Error('زمان انتظار اتصال به صرافی به پایان رسید (Timeout).');
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function getByPath(obj: unknown, pathStr?: string): unknown {
  if (!pathStr || pathStr.trim() === '') return obj;
  const parts = pathStr.split('.').map((p) => p.trim()).filter(Boolean);
  let cur: unknown = obj;
  for (const part of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = (cur as Record<string, unknown>)[part];
  }
  return cur;
}

function toNum(v: unknown): number | null {
  if (typeof v === 'number' && Number.isFinite(v)) return v;
  if (typeof v === 'string' && v.trim() !== '') {
    const cleaned = v.replace(/,/g, '').trim();
    const n = Number(cleaned);
    if (Number.isFinite(n)) return n;
  }
  return null;
}

function splitSymbol(raw: string): { base: string; quote: string; display: string } {
  const clean = raw.toUpperCase().replace(/-SWAP-/g, '');
  if (clean.includes('_')) {
    const [b, q] = clean.split('_');
    return { base: b || clean, quote: q || '', display: `${b}/${q}` };
  }
  if (clean.includes('-')) {
    const [b, q] = clean.split('-');
    return { base: b || clean, quote: q || '', display: `${b}/${q}` };
  }
  if (clean.includes('/')) {
    const [b, q] = clean.split('/');
    return { base: b || clean, quote: q || '', display: clean };
  }
  const quotes = ['USDT', 'USDC', 'IRT', 'RLS', 'TMN', 'BTC', 'ETH', 'BNB', 'EUR'];
  for (const q of quotes) {
    if (clean.endsWith(q) && clean.length > q.length) {
      const b = clean.slice(0, -q.length);
      return { base: b, quote: q, display: `${b}/${q}` };
    }
  }
  return { base: clean, quote: '', display: clean };
}

function trimBase(url: string): string {
  return url.replace(/\/+$/, '');
}

// ------------------------------------------------------------
// 1. TOOBIT
// ------------------------------------------------------------
async function fetchToobitTickers(config: ExchangeConfig): Promise<MarketTicker[]> {
  const base = trimBase(config.baseUrl || 'https://api.toobit.com');
  const isFutures = config.marketType === 'futures';
  const url = isFutures
    ? `${base}/quote/v1/contract/ticker/24hr`
    : `${base}/quote/v1/ticker/24hr`;
  const data = await safeFetchJson(url, config);
  if (!Array.isArray(data)) throw new Error('ساختار پاسخ Toobit نامعتبر است.');
  const now = Date.now();
  const out: MarketTicker[] = [];
  for (const item of data as Array<Record<string, unknown>>) {
    const symbol = String(item.s ?? item.symbol ?? '').trim();
    const price = toNum(item.c ?? item.lastPrice ?? item.p);
    if (!symbol || price === null || price <= 0) continue;
    const changeRaw = toNum(item.pcp ?? item.priceChangePercent);
    const open = toNum(item.o ?? item.openPrice);
    const change24h =
      changeRaw !== null
        ? Math.abs(changeRaw) < 1 && open && open > 0 && Math.abs((price - open) / open) > 0.0001
          ? changeRaw * 100
          : changeRaw
        : open && open > 0
          ? ((price - open) / open) * 100
          : null;
    const { base: baseAsset, quote: quoteAsset, display } = splitSymbol(symbol);
    out.push({
      exchangeId: config.id,
      symbol,
      displaySymbol: display,
      baseAsset,
      quoteAsset,
      price,
      change24h,
      high24h: toNum(item.h ?? item.highPrice),
      low24h: toNum(item.l ?? item.lowPrice),
      volume24h: toNum(item.v ?? item.volume),
      updatedAt: now,
    });
  }
  return out;
}

async function fetchToobitKlines(
  config: ExchangeConfig,
  symbol: string,
  interval: Timeframe,
  limit = 200
): Promise<Candle[]> {
  const base = trimBase(config.baseUrl || 'https://api.toobit.com');
  const url = `${base}/quote/v1/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`;
  const data = await safeFetchJson(url, config);
  if (!Array.isArray(data)) throw new Error('ساختار کندل Toobit نامعتبر است.');
  const candles: Candle[] = [];
  for (const row of data) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const time = toNum(row[0]);
    const open = toNum(row[1]);
    const high = toNum(row[2]);
    const low = toNum(row[3]);
    const close = toNum(row[4]);
    const volume = toNum(row[5]) ?? 0;
    if (time !== null && open !== null && high !== null && low !== null && close !== null) {
      candles.push({ time, open, high, low, close, volume });
    }
  }
  return candles.sort((a, b) => a.time - b.time);
}

// ------------------------------------------------------------
// 2. BITUNIX
// ------------------------------------------------------------
async function fetchBitunixTickers(config: ExchangeConfig): Promise<MarketTicker[]> {
  const base = trimBase(config.baseUrl || 'https://fapi.bitunix.com');
  const url = `${base}/api/v1/futures/market/tickers`;
  const json = (await safeFetchJson(url, config)) as Record<string, unknown>;
  const list = Array.isArray(json?.data) ? json.data : Array.isArray(json) ? json : null;
  if (!list) throw new Error('ساختار پاسخ Bitunix نامعتبر است.');
  const now = Date.now();
  const out: MarketTicker[] = [];
  for (const item of list as Array<Record<string, unknown>>) {
    const symbol = String(item.symbol ?? '').trim();
    const price = toNum(item.lastPrice ?? item.markPrice ?? item.last);
    if (!symbol || price === null || price <= 0) continue;
    const open = toNum(item.open);
    const change24h =
      toNum(item.priceChangePercent) ??
      (open && open > 0 ? ((price - open) / open) * 100 : null);
    const { base: baseAsset, quote: quoteAsset, display } = splitSymbol(symbol);
    out.push({
      exchangeId: config.id,
      symbol,
      displaySymbol: display,
      baseAsset,
      quoteAsset,
      price,
      change24h,
      high24h: toNum(item.high),
      low24h: toNum(item.low),
      volume24h: toNum(item.baseVol ?? item.quoteVol),
      updatedAt: now,
    });
  }
  return out;
}

async function fetchBitunixKlines(
  config: ExchangeConfig,
  symbol: string,
  interval: Timeframe,
  limit = 200
): Promise<Candle[]> {
  const base = trimBase(config.baseUrl || 'https://fapi.bitunix.com');
  const url = `${base}/api/v1/futures/market/kline?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${Math.min(limit, 200)}`;
  const json = (await safeFetchJson(url, config)) as Record<string, unknown>;
  const list = Array.isArray(json?.data) ? json.data : [];
  const candles: Candle[] = [];
  for (const item of list as Array<Record<string, unknown>>) {
    const rawTime = toNum(item.time);
    const open = toNum(item.open);
    const high = toNum(item.high);
    const low = toNum(item.low);
    const close = toNum(item.close);
    const volume = toNum(item.baseVol ?? item.quoteVol) ?? 0;
    if (rawTime !== null && open !== null && high !== null && low !== null && close !== null) {
      const time = rawTime < 1e12 ? rawTime * 1000 : rawTime;
      candles.push({ time, open, high, low, close, volume });
    }
  }
  return candles.sort((a, b) => a.time - b.time);
}

// ------------------------------------------------------------
// 3. LBANK
// ------------------------------------------------------------
const LBANK_INTERVAL_MAP: Record<Timeframe, string> = {
  '1m': 'minute1',
  '5m': 'minute5',
  '15m': 'minute15',
  '30m': 'minute30',
  '1h': 'hour1',
  '4h': 'hour4',
  '1d': 'day1',
};

const TF_SECONDS: Record<Timeframe, number> = {
  '1m': 60,
  '5m': 300,
  '15m': 900,
  '30m': 1800,
  '1h': 3600,
  '4h': 14400,
  '1d': 86400,
};

async function fetchLBankTickers(config: ExchangeConfig): Promise<MarketTicker[]> {
  const base = trimBase(config.baseUrl || 'https://api.lbank.info');
  const url = `${base}/v2/ticker/24hr.do?symbol=all`;
  const json = (await safeFetchJson(url, config)) as Record<string, unknown>;
  const list = Array.isArray(json?.data) ? json.data : null;
  if (!list) throw new Error('ساختار پاسخ LBank نامعتبر است.');
  const now = Date.now();
  const out: MarketTicker[] = [];
  for (const item of list as Array<Record<string, unknown>>) {
    const symbol = String(item.symbol ?? '').trim();
    const ticker = (item.ticker ?? {}) as Record<string, unknown>;
    const price = toNum(ticker.latest);
    if (!symbol || price === null || price <= 0) continue;
    const { base: baseAsset, quote: quoteAsset, display } = splitSymbol(symbol);
    out.push({
      exchangeId: config.id,
      symbol,
      displaySymbol: display,
      baseAsset,
      quoteAsset,
      price,
      change24h: toNum(ticker.change),
      high24h: toNum(ticker.high),
      low24h: toNum(ticker.low),
      volume24h: toNum(ticker.vol),
      updatedAt: now,
    });
  }
  return out;
}

async function fetchLBankKlines(
  config: ExchangeConfig,
  symbol: string,
  interval: Timeframe,
  limit = 200
): Promise<Candle[]> {
  const base = trimBase(config.baseUrl || 'https://api.lbank.info');
  const lbankType = LBANK_INTERVAL_MAP[interval] ?? 'minute15';
  const startTimeSec = Math.floor(Date.now() / 1000) - limit * (TF_SECONDS[interval] ?? 900);
  const url = `${base}/v2/kline.do?symbol=${encodeURIComponent(symbol.toLowerCase())}&size=${limit}&type=${lbankType}&time=${startTimeSec}`;
  const json = (await safeFetchJson(url, config)) as Record<string, unknown>;
  const list = Array.isArray(json?.data) ? json.data : [];
  const candles: Candle[] = [];
  for (const row of list) {
    if (!Array.isArray(row) || row.length < 5) continue;
    const rawTime = toNum(row[0]);
    const open = toNum(row[1]);
    const high = toNum(row[2]);
    const low = toNum(row[3]);
    const close = toNum(row[4]);
    const volume = toNum(row[5]) ?? 0;
    if (rawTime !== null && open !== null && high !== null && low !== null && close !== null) {
      const time = rawTime < 1e12 ? rawTime * 1000 : rawTime;
      candles.push({ time, open, high, low, close, volume });
    }
  }
  return candles.sort((a, b) => a.time - b.time);
}

// ------------------------------------------------------------
// 4. NOBITEX
// ------------------------------------------------------------
const NOBITEX_RES_MAP: Record<Timeframe, string> = {
  '1m': '1',
  '5m': '5',
  '15m': '15',
  '30m': '30',
  '1h': '60',
  '4h': '240',
  '1d': 'D',
};

async function fetchNobitexTickers(config: ExchangeConfig): Promise<MarketTicker[]> {
  const base = trimBase(config.baseUrl || 'https://apiv2.nobitex.ir');
  const url = `${base}/market/stats`;
  const json = (await safeFetchJson(url, config)) as Record<string, unknown>;
  const stats = json?.stats as Record<string, Record<string, unknown>> | undefined;
  if (!stats || typeof stats !== 'object') {
    throw new Error('ساختار پاسخ نوبیتکس نامعتبر است.');
  }
  const now = Date.now();
  const out: MarketTicker[] = [];
  for (const [key, item] of Object.entries(stats)) {
    if (!item || typeof item !== 'object') continue;
    if (item.isClosed === true) continue;
    const price = toNum(item.latest);
    if (price === null || price <= 0) continue;
    const [rawBase, rawQuote] = key.split('-');
    const baseAsset = (rawBase || key).toUpperCase();
    const quoteAsset = (rawQuote || '').toUpperCase();
    const symbol = `${baseAsset}${quoteAsset}`;
    out.push({
      exchangeId: config.id,
      symbol,
      displaySymbol: quoteAsset === 'RLS' ? `${baseAsset}/IRT` : `${baseAsset}/${quoteAsset}`,
      baseAsset,
      quoteAsset: quoteAsset === 'RLS' ? 'IRT' : quoteAsset,
      // Note: Nobitex RLS prices are in Rials; display IRT (Toman = RLS / 10) for clarity
      price: quoteAsset === 'RLS' ? price / 10 : price,
      change24h: toNum(item.dayChange),
      high24h: toNum(item.dayHigh) !== null ? (quoteAsset === 'RLS' ? (toNum(item.dayHigh) as number) / 10 : toNum(item.dayHigh)) : null,
      low24h: toNum(item.dayLow) !== null ? (quoteAsset === 'RLS' ? (toNum(item.dayLow) as number) / 10 : toNum(item.dayLow)) : null,
      volume24h: toNum(item.volumeSrc),
      updatedAt: now,
    });
  }
  return out;
}

async function fetchNobitexKlines(
  config: ExchangeConfig,
  symbol: string,
  interval: Timeframe,
  limit = 200
): Promise<Candle[]> {
  const base = trimBase(config.baseUrl || 'https://apiv2.nobitex.ir');
  const res = NOBITEX_RES_MAP[interval] ?? '15';
  const toSec = Math.floor(Date.now() / 1000);
  const normSym = symbol.toUpperCase().replace(/[-_/]/g, '');
  const isRls = normSym.endsWith('RLS');
  const udfSym = isRls ? normSym.replace(/RLS$/, 'IRT') : normSym;
  const url = `${base}/market/udf/history?symbol=${encodeURIComponent(udfSym)}&resolution=${res}&to=${toSec}&countback=${limit}`;
  const json = (await safeFetchJson(url, config)) as Record<string, unknown>;
  if (json?.s !== 'ok' || !Array.isArray(json.t)) {
    throw new Error('داده کندل برای این نماد در نوبیتکس در دسترس نیست.');
  }
  const t = json.t as number[];
  const o = (json.o ?? []) as number[];
  const h = (json.h ?? []) as number[];
  const l = (json.l ?? []) as number[];
  const c = (json.c ?? []) as number[];
  const v = (json.v ?? []) as number[];
  const candles: Candle[] = [];
  for (let i = 0; i < t.length; i++) {
    const time = Number(t[i]) * 1000;
    const open = Number(o[i]);
    const high = Number(h[i]);
    const low = Number(l[i]);
    const close = Number(c[i]);
    const volume = Number(v[i] ?? 0);
    if (Number.isFinite(time) && Number.isFinite(close)) {
      candles.push({ time, open, high, low, close, volume });
    }
  }
  return candles.sort((a, b) => a.time - b.time);
}

// ------------------------------------------------------------
// 5. TABDEAL (تبدیل)
// ------------------------------------------------------------
async function fetchTabdealTickers(config: ExchangeConfig): Promise<MarketTicker[]> {
  const base = trimBase(config.baseUrl || 'https://api1.tabdeal.org');
  const urls = [
    `${base}/r/plots/currency_prices/`,
    `https://api-web.tabdeal.org/r/plots/currency_prices/`,
    `${base}/api/v1/ticker/24hr`,
  ];
  let lastErr: unknown;
  for (const url of urls) {
    try {
      const data = await safeFetchJson(url, config);
      const now = Date.now();
      const out: MarketTicker[] = [];
      if (Array.isArray(data)) {
        for (const item of data as Array<Record<string, unknown>>) {
          // Format 1: /r/plots/currency_prices/
          if (item.symbol && Array.isArray(item.markets)) {
            const b = String(item.symbol).toUpperCase();
            for (const m of item.markets as Array<Record<string, unknown>>) {
              const secondObj = m.second_currency as Record<string, unknown> | undefined;
              const q = String(
                secondObj?.symbol ?? m.second_currency_symbol ?? ''
              ).toUpperCase();
              const price = toNum(m.price ?? m.last_trade_price ?? m.market_last_trade_price);
              if (!q || price === null || price <= 0) continue;
              const sym = String(m.symbol ?? `${b}_${q}`).toUpperCase();
              out.push({
                exchangeId: config.id,
                symbol: sym,
                displaySymbol: `${b}/${q}`,
                baseAsset: b,
                quoteAsset: q,
                price,
                change24h: toNum(m.change_percent),
                high24h: toNum(m.high),
                low24h: toNum(m.low),
                volume24h: toNum(m.volume),
                updatedAt: now,
              });
            }
          } else if (item.symbol && (item.lastPrice !== undefined || item.price !== undefined)) {
            // Format 2: Binance-like ticker/24hr
            const symbol = String(item.symbol).trim();
            const price = toNum(item.lastPrice ?? item.price);
            if (!symbol || price === null || price <= 0) continue;
            const { base: b, quote: q, display } = splitSymbol(symbol);
            out.push({
              exchangeId: config.id,
              symbol,
              displaySymbol: display,
              baseAsset: b,
              quoteAsset: q,
              price,
              change24h: toNum(item.priceChangePercent),
              high24h: toNum(item.highPrice),
              low24h: toNum(item.lowPrice),
              volume24h: toNum(item.volume),
              updatedAt: now,
            });
          }
        }
        if (out.length > 0) return out;
      }
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error('اتصال به صرافی تبدیل برقرار نشد.');
}

async function fetchTabdealKlines(
  config: ExchangeConfig,
  symbol: string,
  interval: Timeframe,
  limit = 200
): Promise<Candle[]> {
  const base = trimBase(config.baseUrl || 'https://api1.tabdeal.org');
  const resMap: Record<Timeframe, string> = {
    '1m': '1',
    '5m': '5',
    '15m': '15',
    '30m': '30',
    '1h': '60',
    '4h': '240',
    '1d': '1D',
  };
  const resolution = resMap[interval] ?? '15';
  const toSec = Math.floor(Date.now() / 1000);
  const fromSec = toSec - limit * (TF_SECONDS[interval] ?? 900);
  // Tabdeal expects underscore format e.g. BTC_USDT
  let plotSym = symbol.toUpperCase();
  if (!plotSym.includes('_')) {
    const { base: b, quote: q } = splitSymbol(plotSym);
    plotSym = q ? `${b}_${q}` : plotSym;
  }
  const url = `${base}/r/plots/history/?symbol=${encodeURIComponent(plotSym)}&resolution=${resolution}&from=${fromSec}&to=${toSec}`;
  const json = (await safeFetchJson(url, config)) as Record<string, unknown>;
  const list = Array.isArray(json?.data) ? json.data : Array.isArray(json) ? json : null;
  if (!list) throw new Error('داده کندل تبدیل در دسترس نیست.');
  const candles: Candle[] = [];
  for (const row of list) {
    if (Array.isArray(row) && row.length >= 5) {
      const t = toNum(row[0]);
      const o = toNum(row[1]);
      const h = toNum(row[2]);
      const l = toNum(row[3]);
      const c = toNum(row[4]);
      const v = toNum(row[5]) ?? 0;
      if (t !== null && o !== null && h !== null && l !== null && c !== null) {
        candles.push({ time: t < 1e12 ? t * 1000 : t, open: o, high: h, low: l, close: c, volume: v });
      }
    } else if (row && typeof row === 'object') {
      const obj = row as Record<string, unknown>;
      const t = toNum(obj.time);
      const o = toNum(obj.open);
      const h = toNum(obj.high);
      const l = toNum(obj.low);
      const c = toNum(obj.close);
      const v = toNum(obj.volume) ?? 0;
      if (t !== null && o !== null && h !== null && l !== null && c !== null) {
        candles.push({ time: t < 1e12 ? t * 1000 : t, open: o, high: h, low: l, close: c, volume: v });
      }
    }
  }
  return candles.sort((a, b) => a.time - b.time);
}

// ------------------------------------------------------------
// 6. BIT24 (بیت ۲۴)
// ------------------------------------------------------------
async function fetchBit24Tickers(config: ExchangeConfig): Promise<MarketTicker[]> {
  const base = trimBase(config.baseUrl || 'https://api.bit24.cash');
  const urls = [
    `${base}/api/v3/coins?page=1&per_page=250`,
    `https://api.bit24.cash/api/v3/coins?page=1&per_page=250`,
    `${base}/pro/capi/v2/markets?page=1&per_page=200`,
  ];
  let lastErr: unknown;
  for (const url of urls) {
    try {
      const json = (await safeFetchJson(url, config)) as Record<string, unknown>;
      const rawList =
        getByPath(json, 'data.list') ??
        getByPath(json, 'data.results') ??
        getByPath(json, 'data.data') ??
        getByPath(json, 'data') ??
        json;
      if (!Array.isArray(rawList)) continue;
      const now = Date.now();
      const out: MarketTicker[] = [];
      for (const item of rawList as Array<Record<string, unknown>>) {
        // Format 1: public /api/v3/coins
        if (item.symbol && (item.usd_price !== undefined || item.irt_price !== undefined)) {
          const baseAsset = String(item.symbol).toUpperCase();
          const usd = toNum(item.usd_price);
          const irt = toNum(item.irt_price);
          const chg = toNum(item.change ?? item.change_in_period);
          const vol = toNum(item.volume);
          if (usd !== null && usd > 0) {
            out.push({
              exchangeId: config.id,
              symbol: `${baseAsset}USDT`,
              displaySymbol: `${baseAsset}/USDT`,
              baseAsset,
              quoteAsset: 'USDT',
              price: usd,
              change24h: chg,
              volume24h: vol,
              updatedAt: now,
            });
          }
          if (irt !== null && irt > 0) {
            out.push({
              exchangeId: config.id,
              symbol: `${baseAsset}IRT`,
              displaySymbol: `${baseAsset}/IRT`,
              baseAsset,
              quoteAsset: 'IRT',
              price: irt,
              change24h: chg,
              volume24h: vol,
              updatedAt: now,
            });
          }
          continue;
        }
        // Format 2: pro/capi/v2/markets (requires API key header)
        const baseObj = item.base_coin as Record<string, unknown> | undefined;
        const quoteObj = item.quote_coin as Record<string, unknown> | undefined;
        const baseAsset = String(baseObj?.symbol ?? item.base_coin_symbol ?? item.symbol ?? '').toUpperCase();
        const quoteAsset = String(quoteObj?.symbol ?? item.quote_coin_symbol ?? 'IRT').toUpperCase();
        const price = toNum(item.price ?? item.last_price ?? item.each_price ?? item.buy_price);
        if (!baseAsset || price === null || price <= 0) continue;
        const symbol = String(item.symbol ?? `${baseAsset}${quoteAsset}`).toUpperCase();
        out.push({
          exchangeId: config.id,
          symbol,
          displaySymbol: `${baseAsset}/${quoteAsset}`,
          baseAsset,
          quoteAsset,
          price,
          change24h: toNum(item.change_24h ?? item.change_24hr ?? item.daily_change_percent),
          high24h: toNum(item.high_24h ?? item.high),
          low24h: toNum(item.low_24h ?? item.low),
          volume24h: toNum(item.volume_24h ?? item.volume),
          updatedAt: now,
        });
      }
      if (out.length > 0) return out;
    } catch (err) {
      lastErr = err;
    }
  }
  throw lastErr instanceof Error
    ? lastErr
    : new Error('اتصال به بیت۲۴ برقرار نشد (ممکن است نیاز به کلید API یا آدرس پروکسی باشد).');
}

async function fetchBit24Klines(
  config: ExchangeConfig,
  symbol: string,
  interval: Timeframe,
  limit = 200
): Promise<Candle[]> {
  const base = trimBase(config.baseUrl || 'https://rest.bit24.cash');
  const tfMap: Record<Timeframe, string> = {
    '1m': '1m',
    '5m': '5m',
    '15m': '15m',
    '30m': '30m',
    '1h': '1h',
    '4h': '4h',
    '1d': '1d',
  };
  const url = `${base}/pro/capi/v2/markets/ohclv?symbol=${encodeURIComponent(symbol)}&resolution=${tfMap[interval]}&limit=${limit}`;
  const json = (await safeFetchJson(url, config)) as Record<string, unknown>;
  const list = (getByPath(json, 'data.results') ?? getByPath(json, 'data') ?? json) as unknown;
  if (!Array.isArray(list)) {
    throw new Error('داده کندل برای بیت۲۴ در دسترس نیست.');
  }
  const candles: Candle[] = [];
  for (const row of list) {
    if (Array.isArray(row) && row.length >= 5) {
      const rawTime = toNum(row[0]);
      const open = toNum(row[1]);
      const high = toNum(row[2]);
      const low = toNum(row[3]);
      const close = toNum(row[4]);
      const volume = toNum(row[5]) ?? 0;
      if (rawTime !== null && open !== null && high !== null && low !== null && close !== null) {
        candles.push({ time: rawTime < 1e12 ? rawTime * 1000 : rawTime, open, high, low, close, volume });
      }
    } else if (row && typeof row === 'object') {
      const obj = row as Record<string, unknown>;
      const rawTime = toNum(obj.time ?? obj.timestamp ?? obj.t);
      const open = toNum(obj.open ?? obj.o);
      const high = toNum(obj.high ?? obj.h);
      const low = toNum(obj.low ?? obj.l);
      const close = toNum(obj.close ?? obj.c);
      const volume = toNum(obj.volume ?? obj.v) ?? 0;
      if (rawTime !== null && open !== null && high !== null && low !== null && close !== null) {
        candles.push({ time: rawTime < 1e12 ? rawTime * 1000 : rawTime, open, high, low, close, volume });
      }
    }
  }
  return candles.sort((a, b) => a.time - b.time);
}

// ------------------------------------------------------------
// 7. CUSTOM MANUAL EXCHANGE
// ------------------------------------------------------------
async function fetchCustomTickers(config: ExchangeConfig): Promise<MarketTicker[]> {
  const mapping = config.custom;
  if (!mapping?.tickerUrl) {
    throw new Error('آدرس اندپوینت قیمت (Ticker URL) برای این صرافی تنظیم نشده است.');
  }
  const json = await safeFetchJson(mapping.tickerUrl, config);
  const rawList = getByPath(json, mapping.listPath);
  const now = Date.now();
  const out: MarketTicker[] = [];

  const symKey = mapping.symbolKey || 'symbol';
  const priceKey = mapping.priceKey || 'lastPrice';
  const changeKey = mapping.changeKey || 'priceChangePercent';

  const extractOne = (item: Record<string, unknown>, fallbackSymbol?: string) => {
    const symbol = String(getByPath(item, symKey) ?? fallbackSymbol ?? '').trim();
    const price =
      toNum(getByPath(item, priceKey)) ??
      toNum(item.lastPrice ?? item.price ?? item.last ?? item.close);
    if (!symbol || price === null || price <= 0) return;
    const change24h =
      toNum(getByPath(item, changeKey)) ??
      toNum(item.priceChangePercent ?? item.change24h ?? item.change);
    const baseAsset = mapping.baseAssetKey
      ? String(getByPath(item, mapping.baseAssetKey) ?? '')
      : '';
    const quoteAsset = mapping.quoteAssetKey
      ? String(getByPath(item, mapping.quoteAssetKey) ?? '')
      : '';
    const split = splitSymbol(symbol);
    out.push({
      exchangeId: config.id,
      symbol,
      displaySymbol: baseAsset && quoteAsset ? `${baseAsset}/${quoteAsset}` : split.display,
      baseAsset: (baseAsset || split.base).toUpperCase(),
      quoteAsset: (quoteAsset || split.quote).toUpperCase(),
      price,
      change24h,
      updatedAt: now,
    });
  };

  if (Array.isArray(rawList)) {
    for (const item of rawList) {
      if (item && typeof item === 'object') {
        extractOne(item as Record<string, unknown>);
      }
    }
  } else if (rawList && typeof rawList === 'object') {
    const rec = rawList as Record<string, unknown>;
    if (getByPath(rec, priceKey) !== undefined) {
      extractOne(rec);
    } else {
      for (const [k, v] of Object.entries(rec)) {
        if (v && typeof v === 'object') {
          extractOne(v as Record<string, unknown>, k);
        }
      }
    }
  }

  if (out.length === 0) {
    throw new Error('هیچ جفت‌ارز معتبری با کلیدهای JSON مشخص‌شده پیدا نشد.');
  }
  return out;
}

async function fetchCustomKlines(
  config: ExchangeConfig,
  symbol: string,
  interval: Timeframe,
  limit = 200
): Promise<Candle[]> {
  const tpl = config.custom?.klineUrl;
  if (!tpl) {
    throw new Error('آدرس اندپوینت کندل برای این صرافی دستی تعریف نشده است.');
  }
  const url = tpl
    .replace('{symbol}', encodeURIComponent(symbol))
    .replace('{SYMBOL}', encodeURIComponent(symbol.toUpperCase()))
    .replace('{symbol_lower}', encodeURIComponent(symbol.toLowerCase()))
    .replace('{interval}', encodeURIComponent(interval))
    .replace('{limit}', String(limit));
  const json = await safeFetchJson(url, config);
  const raw = Array.isArray(json)
    ? json
    : (getByPath(json, 'data') ?? getByPath(json, 'result') ?? json);
  if (!Array.isArray(raw)) {
    throw new Error('قالب کندل‌های دریافتی از صرافی دستی پشتیبانی نمی‌شود.');
  }
  const candles: Candle[] = [];
  for (const row of raw) {
    if (Array.isArray(row) && row.length >= 5) {
      const t = toNum(row[0]);
      const o = toNum(row[1]);
      const h = toNum(row[2]);
      const l = toNum(row[3]);
      const c = toNum(row[4]);
      const v = toNum(row[5]) ?? 0;
      if (t !== null && o !== null && h !== null && l !== null && c !== null) {
        candles.push({ time: t < 1e12 ? t * 1000 : t, open: o, high: h, low: l, close: c, volume: v });
      }
    } else if (row && typeof row === 'object') {
      const obj = row as Record<string, unknown>;
      const t = toNum(obj.time ?? obj.t ?? obj.openTime);
      const o = toNum(obj.open ?? obj.o);
      const h = toNum(obj.high ?? obj.h);
      const l = toNum(obj.low ?? obj.l);
      const c = toNum(obj.close ?? obj.c);
      const v = toNum(obj.volume ?? obj.v) ?? 0;
      if (t !== null && o !== null && h !== null && l !== null && c !== null) {
        candles.push({ time: t < 1e12 ? t * 1000 : t, open: o, high: h, low: l, close: c, volume: v });
      }
    }
  }
  return candles.sort((a, b) => a.time - b.time);
}

// ------------------------------------------------------------
// PUBLIC DISPATCHERS WITH TTL CACHE
// ------------------------------------------------------------
export async function getExchangeTickers(
  config: ExchangeConfig,
  bypassCache = false
): Promise<MarketTicker[]> {
  const cacheKey = `${config.id}:${config.baseUrl}:${config.marketType ?? 'spot'}:${config.custom?.tickerUrl ?? ''}`;
  if (!bypassCache) {
    const cached = tickerCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.value;
    }
  }

  let result: MarketTicker[];
  switch (config.kind) {
    case 'toobit':
      result = await fetchToobitTickers(config);
      break;
    case 'bitunix':
      result = await fetchBitunixTickers(config);
      break;
    case 'lbank':
      result = await fetchLBankTickers(config);
      break;
    case 'nobitex':
      result = await fetchNobitexTickers(config);
      break;
    case 'tabdeal':
      result = await fetchTabdealTickers(config);
      break;
    case 'bit24':
      result = await fetchBit24Tickers(config);
      break;
    case 'custom':
    default:
      result = await fetchCustomTickers(config);
      break;
  }

  tickerCache.set(cacheKey, {
    value: result,
    expiresAt: Date.now() + TICKER_CACHE_TTL_MS,
  });
  return result;
}

export async function getExchangeKlines(
  config: ExchangeConfig,
  symbol: string,
  interval: Timeframe,
  limit = 160
): Promise<Candle[]> {
  const cacheKey = `${config.id}:${config.baseUrl}:${symbol}:${interval}:${limit}`;
  const cached = klineCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.value;
  }

  let candles: Candle[];
  switch (config.kind) {
    case 'toobit':
      candles = await fetchToobitKlines(config, symbol, interval, limit);
      break;
    case 'bitunix':
      candles = await fetchBitunixKlines(config, symbol, interval, limit);
      break;
    case 'lbank':
      candles = await fetchLBankKlines(config, symbol, interval, limit);
      break;
    case 'nobitex':
      candles = await fetchNobitexKlines(config, symbol, interval, limit);
      break;
    case 'tabdeal':
      candles = await fetchTabdealKlines(config, symbol, interval, limit);
      break;
    case 'bit24':
      candles = await fetchBit24Klines(config, symbol, interval, limit);
      break;
    case 'custom':
    default:
      candles = await fetchCustomKlines(config, symbol, interval, limit);
      break;
  }

  klineCache.set(cacheKey, {
    value: candles,
    expiresAt: Date.now() + KLINE_CACHE_TTL_MS,
  });
  return candles;
}

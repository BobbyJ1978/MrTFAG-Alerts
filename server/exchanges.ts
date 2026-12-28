import dns from 'node:dns/promises';
import net from 'node:net';
import {
  fetchExchangeKlinesWith,
  fetchExchangeTickersWith,
} from '../src/lib/exchangeCore.ts';
import type {
  Candle,
  ExchangeConfig,
  MarketTicker,
  Timeframe,
} from '../src/types.ts';

const FETCH_TIMEOUT_MS = 8500;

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

export async function safeFetchJson(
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

export async function getExchangeTickers(
  config: ExchangeConfig,
  bypassCache = false
): Promise<MarketTicker[]> {
  return fetchExchangeTickersWith(config, safeFetchJson, bypassCache);
}

export async function getExchangeKlines(
  config: ExchangeConfig,
  symbol: string,
  interval: Timeframe,
  limit = 160
): Promise<Candle[]> {
  return fetchExchangeKlinesWith(config, symbol, interval, limit, safeFetchJson);
}

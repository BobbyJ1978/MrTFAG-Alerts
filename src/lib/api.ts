import { runAlarmEvaluationBatchWith } from './alarmEngine.ts';
import {
  fetchExchangeKlinesWith,
  fetchExchangeTickersWith,
  rankTickerSearchResults,
} from './exchangeCore.ts';
import {
  capacitorFetchJson,
  isCapacitorNative,
  sendBaleNative,
  sendRubikaNative,
  sendTelegramNative,
} from './nativeBridge.ts';
import type {
  Alarm,
  AlarmEvaluationResult,
  AlertEvent,
  Candle,
  ExchangeConfig,
  MarketTicker,
  MessengerBotSettings,
  ServerMonitorStatus,
  TelegramSettings,
  Timeframe,
} from '../types.ts';

export async function testExchangeConnection(exchange: ExchangeConfig): Promise<{
  ok: boolean;
  latencyMs?: number;
  marketCount?: number;
  samples?: Array<{ symbol: string; price: number }>;
  error?: string;
}> {
  if (isCapacitorNative()) {
    const started = Date.now();
    try {
      const tickers = await fetchExchangeTickersWith(exchange, capacitorFetchJson, true);
      return {
        ok: true,
        latencyMs: Date.now() - started,
        marketCount: tickers.length,
        samples: tickers.slice(0, 5).map((t) => ({
          symbol: t.displaySymbol,
          price: t.price,
        })),
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        error: err instanceof Error ? err.message : 'خطا در برقراری ارتباط با صرافی',
      };
    }
  }

  const res = await fetch('/api/exchanges/test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ exchange }),
  });
  return res.json();
}

export async function searchExchangeSymbols(
  exchange: ExchangeConfig,
  query: string,
  limit = 16
): Promise<{
  ok: boolean;
  results?: MarketTicker[];
  totalMarkets?: number;
  error?: string;
}> {
  if (isCapacitorNative()) {
    try {
      const tickers = await fetchExchangeTickersWith(exchange, capacitorFetchJson);
      const ranked = rankTickerSearchResults(tickers, query, limit);
      return { ok: true, results: ranked, totalMarkets: tickers.length };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'خطا در جستجو روی صرافی',
      };
    }
  }

  const res = await fetch('/api/market/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ exchange, query, limit }),
  });
  return res.json();
}

export async function fetchExchangeKlines(
  exchange: ExchangeConfig,
  symbol: string,
  interval: Timeframe,
  limit = 120
): Promise<{
  ok: boolean;
  candles?: Candle[];
  error?: string;
}> {
  if (isCapacitorNative()) {
    try {
      const candles = await fetchExchangeKlinesWith(
        exchange,
        symbol,
        interval,
        limit,
        capacitorFetchJson
      );
      return { ok: true, candles };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'خطا در دریافت کندل‌ها از صرافی',
      };
    }
  }

  const res = await fetch('/api/market/klines', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ exchange, symbol, interval, limit }),
  });
  return res.json();
}

export async function checkAlarmsBatch(
  exchanges: ExchangeConfig[],
  alarms: Alarm[]
): Promise<{
  ok: boolean;
  evaluations?: AlarmEvaluationResult[];
  checkedAt?: number;
  error?: string;
}> {
  if (isCapacitorNative()) {
    try {
      const { evaluations, checkedAt } = await runAlarmEvaluationBatchWith(
        exchanges,
        alarms,
        capacitorFetchJson
      );
      return { ok: true, evaluations, checkedAt };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'خطا در بررسی آلارم‌ها',
      };
    }
  }

  const res = await fetch('/api/market/check-alarms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ exchanges, alarms }),
  });
  return res.json();
}

export async function fetchVapidPublicKey(): Promise<{ ok: boolean; publicKey?: string }> {
  if (isCapacitorNative()) return { ok: false };
  const res = await fetch('/api/push/vapid-public-key');
  return res.json();
}

export async function registerPushSubscription(
  subscription: PushSubscriptionJSON
): Promise<{ ok: boolean; status?: ServerMonitorStatus; error?: string }> {
  if (isCapacitorNative()) {
    return { ok: false, error: 'اپ اندروید از نوتیفیکیشن مستقیم گوشی استفاده می‌کند.' };
  }
  const res = await fetch('/api/push/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ subscription }),
  });
  return res.json();
}

export async function unregisterPushSubscription(
  endpoint: string
): Promise<{ ok: boolean; status?: ServerMonitorStatus }> {
  if (isCapacitorNative()) return { ok: true };
  const res = await fetch('/api/push/unsubscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint }),
  });
  return res.json();
}

export async function testServerWebPush(): Promise<{
  ok: boolean;
  delivered?: number;
  error?: string;
}> {
  if (isCapacitorNative()) {
    return { ok: false, error: 'اپ اندروید بدون سرور کار می‌کند و از اعلان مستقیم اندروید استفاده می‌کند.' };
  }
  const res = await fetch('/api/push/test', { method: 'POST' });
  return res.json();
}

export async function testTelegramAlert(
  botToken: string,
  chatId: string
): Promise<{ ok: boolean; error?: string }> {
  const testMsg =
    'تست اتصال ربات MrTFAG Alerts موفق بود. هشدارهای قیمتی، حجم، ترندلاین و اندیکاتورها به این چت ارسال می‌شوند.';
  if (isCapacitorNative()) {
    return sendTelegramNative(botToken, chatId, testMsg);
  }
  const res = await fetch('/api/notify/telegram-test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ botToken, chatId }),
  });
  return res.json();
}

export async function testBaleAlert(
  botToken: string,
  chatId: string
): Promise<{ ok: boolean; error?: string }> {
  const testMsg =
    'تست اتصال بازوی MrTFAG Alerts در بله موفق بود. هشدارهای قیمتی، حجم، ترندلاین و اندیکاتورها به این چت ارسال می‌شوند.';
  if (isCapacitorNative()) {
    return sendBaleNative(botToken, chatId, testMsg);
  }
  const res = await fetch('/api/notify/bale-test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ botToken, chatId }),
  });
  return res.json();
}

export async function testRubikaAlert(
  botToken: string,
  chatId: string
): Promise<{ ok: boolean; error?: string }> {
  const testMsg =
    'تست اتصال ربات MrTFAG Alerts در روبیکا موفق بود. هشدارهای قیمتی، حجم، ترندلاین و اندیکاتورها به این چت ارسال می‌شوند.';
  if (isCapacitorNative()) {
    return sendRubikaNative(botToken, chatId, testMsg);
  }
  const res = await fetch('/api/notify/rubika-test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ botToken, chatId }),
  });
  return res.json();
}

export async function testTermuxAlert(): Promise<{ ok: boolean; error?: string }> {
  if (isCapacitorNative()) {
    return { ok: false, error: 'نسخه مستقل اندروید نیازی به Termux ندارد.' };
  }
  const res = await fetch('/api/notify/termux-test', { method: 'POST' });
  return res.json();
}

export async function syncServerMonitor(payload: {
  enabled: boolean;
  termuxEnabled?: boolean;
  exchanges: ExchangeConfig[];
  alarms: Alarm[];
  telegram: TelegramSettings;
  bale: MessengerBotSettings;
  rubika: MessengerBotSettings;
}): Promise<{ ok: boolean; status?: ServerMonitorStatus; error?: string }> {
  if (isCapacitorNative()) {
    return { ok: true };
  }
  const res = await fetch('/api/monitor/sync', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return res.json();
}

export async function fetchMonitorStatus(): Promise<{
  ok: boolean;
  status?: ServerMonitorStatus;
}> {
  if (isCapacitorNative()) {
    return { ok: false };
  }
  const res = await fetch('/api/monitor/status');
  return res.json();
}

export async function pullServerEvents(): Promise<{
  ok: boolean;
  events?: AlertEvent[];
  status?: ServerMonitorStatus;
}> {
  if (isCapacitorNative()) {
    return { ok: true, events: [] };
  }
  const res = await fetch('/api/monitor/pull-events', { method: 'POST' });
  return res.json();
}

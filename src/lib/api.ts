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
  const res = await fetch('/api/market/check-alarms', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ exchanges, alarms }),
  });
  return res.json();
}

export async function fetchVapidPublicKey(): Promise<{ ok: boolean; publicKey?: string }> {
  const res = await fetch('/api/push/vapid-public-key');
  return res.json();
}

export async function registerPushSubscription(
  subscription: PushSubscriptionJSON
): Promise<{ ok: boolean; status?: ServerMonitorStatus; error?: string }> {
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
  const res = await fetch('/api/push/test', { method: 'POST' });
  return res.json();
}

export async function testTelegramAlert(
  botToken: string,
  chatId: string
): Promise<{ ok: boolean; error?: string }> {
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
  const res = await fetch('/api/notify/rubika-test', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ botToken, chatId }),
  });
  return res.json();
}

export async function testTermuxAlert(): Promise<{ ok: boolean; error?: string }> {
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
  const res = await fetch('/api/monitor/status');
  return res.json();
}

export async function pullServerEvents(): Promise<{
  ok: boolean;
  events?: AlertEvent[];
  status?: ServerMonitorStatus;
}> {
  const res = await fetch('/api/monitor/pull-events', { method: 'POST' });
  return res.json();
}

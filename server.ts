import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { evaluateAlarm } from './src/lib/indicators.ts';
import type {
  Alarm,
  AlarmEvaluationResult,
  AlertEvent,
  Candle,
  ExchangeConfig,
  MessengerBotSettings,
  TelegramSettings,
  Timeframe,
} from './src/types.ts';
import { getExchangeKlines, getExchangeTickers } from './server/exchanges.ts';
import {
  addPushSubscriber,
  broadcastWebPush,
  drainPendingEvents,
  getMonitorStatus,
  getSyncedState,
  getVapidPublicKey,
  removePushSubscriber,
  sendBaleMessage,
  sendRubikaMessage,
  sendTelegramMessage,
  sendTermuxAlert,
  syncMonitorState,
  enqueuePendingEvents,
  updateSyncedAlarms,
} from './server/notifications.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const ExchangeConfigSchema = z.object({
  id: z.string().min(1).max(64),
  name: z.string().min(1).max(80),
  englishName: z.string().max(80).optional().default(''),
  kind: z.enum(['toobit', 'bitunix', 'lbank', 'tabdeal', 'nobitex', 'bit24', 'custom']),
  isBuiltIn: z.boolean().optional().default(false),
  enabled: z.boolean().optional().default(true),
  baseUrl: z.string().max(400).optional().default(''),
  apiHeaderName: z.string().max(80).optional(),
  apiHeaderValue: z.string().max(400).optional(),
  marketType: z.enum(['spot', 'futures']).optional(),
  custom: z
    .object({
      tickerUrl: z.string().min(1).max(500),
      klineUrl: z.string().max(500).optional(),
      listPath: z.string().max(120).optional(),
      symbolKey: z.string().max(80).optional(),
      priceKey: z.string().max(80).optional(),
      changeKey: z.string().max(80).optional(),
      baseAssetKey: z.string().max(80).optional(),
      quoteAssetKey: z.string().max(80).optional(),
    })
    .optional(),
});

const TimeframeSchema = z.enum(['1m', '5m', '15m', '30m', '1h', '4h', '1d']);

const PushSubscriptionSchema = z.object({
  endpoint: z.string().min(10).max(1000),
  expirationTime: z.number().nullable().optional(),
  keys: z.object({
    p256dh: z.string().min(10).max(300),
    auth: z.string().min(8).max(150),
  }),
});

const TelegramSchema = z.object({
  enabled: z.boolean(),
  botToken: z.string().max(120).optional().default(''),
  chatId: z.string().max(80).optional().default(''),
});

async function runAlarmEvaluationBatch(
  exchanges: ExchangeConfig[],
  alarms: Alarm[]
): Promise<{ evaluations: AlarmEvaluationResult[]; checkedAt: number }> {
  const exchangeMap = new Map<string, ExchangeConfig>();
  for (const ex of exchanges) {
    exchangeMap.set(ex.id, ex);
  }
  const now = Date.now();

  const uniqueExchangeIds = [...new Set(alarms.map((a) => a.exchangeId))];
  const tickerByExchange = new Map<string, Map<string, { price: number; change24h: number | null }>>();
  const exchangeErrors = new Map<string, string>();

  await Promise.all(
    uniqueExchangeIds.map(async (exId) => {
      const cfg = exchangeMap.get(exId);
      if (!cfg) {
        exchangeErrors.set(exId, 'تنظیمات صرافی یافت نشد.');
        return;
      }
      try {
        const list = await getExchangeTickers(cfg);
        const map = new Map<string, { price: number; change24h: number | null }>();
        for (const t of list) {
          map.set(t.symbol.toUpperCase(), { price: t.price, change24h: t.change24h });
          map.set(t.symbol.toUpperCase().replace(/[-_/]/g, ''), { price: t.price, change24h: t.change24h });
        }
        tickerByExchange.set(exId, map);
      } catch (err) {
        exchangeErrors.set(
          exId,
          err instanceof Error ? err.message : 'خطا در دریافت قیمت از صرافی'
        );
      }
    })
  );

  // Deduplicate kline requests needed for candleClose, indicator, volume, combo, or trendline close
  const klineCacheLocal = new Map<string, Candle[]>();
  const klineErrorsLocal = new Map<string, string>();
  const klineTasks: Array<{ key: string; cfg: ExchangeConfig; symbol: string; tf: Timeframe }> = [];
  const seenKeys = new Set<string>();

  for (const alarm of alarms) {
    if (!alarm.enabled) continue;
    const needsKlines =
      alarm.candleClose ||
      alarm.type === 'indicator' ||
      alarm.type === 'volume' ||
      alarm.type === 'combo' ||
      (alarm.type === 'trendline' && alarm.candleClose);
    if (!needsKlines) continue;
    const cfg = exchangeMap.get(alarm.exchangeId);
    if (!cfg || exchangeErrors.has(alarm.exchangeId)) continue;
    const key = `${alarm.exchangeId}|${alarm.symbol}|${alarm.timeframe}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      klineTasks.push({ key, cfg, symbol: alarm.symbol, tf: alarm.timeframe });
    }
  }

  await Promise.all(
    klineTasks.map(async ({ key, cfg, symbol, tf }) => {
      try {
        const candles = await getExchangeKlines(cfg, symbol, tf, 160);
        klineCacheLocal.set(key, candles);
      } catch (err) {
        klineErrorsLocal.set(
          key,
          err instanceof Error ? err.message : 'خطا در دریافت کندل'
        );
      }
    })
  );

  const evaluations: AlarmEvaluationResult[] = alarms.map((alarm) => {
    const exErr = exchangeErrors.get(alarm.exchangeId);
    if (exErr) {
      return {
        alarmId: alarm.id,
        price: null,
        change24h: null,
        targetValue: alarm.lastTargetValue ?? alarm.targetPrice ?? null,
        indicatorValue: null,
        triggered: false,
        message: exErr,
        error: exErr,
        checkedAt: now,
      };
    }

    const exTickers = tickerByExchange.get(alarm.exchangeId);
    const quote =
      exTickers?.get(alarm.symbol.toUpperCase()) ??
      exTickers?.get(alarm.symbol.toUpperCase().replace(/[-_/]/g, ''));

    if (!quote) {
      const msg = `نماد ${alarm.displaySymbol} در لیست لحظه‌ای صرافی یافت نشد.`;
      return {
        alarmId: alarm.id,
        price: null,
        change24h: null,
        targetValue: alarm.lastTargetValue ?? alarm.targetPrice ?? null,
        indicatorValue: null,
        triggered: false,
        message: msg,
        error: msg,
        checkedAt: now,
      };
    }

    const klineKey = `${alarm.exchangeId}|${alarm.symbol}|${alarm.timeframe}`;
    const candles = klineCacheLocal.get(klineKey) ?? [];
    const klineErr = klineErrorsLocal.get(klineKey);

    if (
      (alarm.type === 'indicator' || alarm.type === 'volume' || alarm.type === 'combo' || alarm.candleClose) &&
      candles.length === 0 &&
      klineErr
    ) {
      return {
        alarmId: alarm.id,
        price: quote.price,
        change24h: quote.change24h,
        targetValue: alarm.lastTargetValue ?? alarm.targetPrice ?? null,
        indicatorValue: null,
        triggered: false,
        message: klineErr,
        error: klineErr,
        checkedAt: now,
      };
    }

    const result = evaluateAlarm(alarm, quote.price, quote.change24h, candles, now);
    return {
      alarmId: alarm.id,
      price: quote.price,
      change24h: quote.change24h,
      targetValue: result.targetValue,
      indicatorValue: result.indicatorValue,
      triggered: result.triggered,
      message: result.message,
      checkedAt: now,
    };
  });

  return { evaluations, checkedAt: now };
}

// Background 24/7 server-side monitor loop (fires Web Push & Telegram even when browser is closed)
let monitorBusy = false;
async function runServerMonitorCycle() {
  if (monitorBusy) return;
  const state = getSyncedState();
  if (!state.enabled) return;
  const activeAlarms = state.alarms.filter((a) => a.enabled);
  if (activeAlarms.length === 0) return;

  monitorBusy = true;
  try {
    const { evaluations, checkedAt } = await runAlarmEvaluationBatch(state.exchanges, activeAlarms);
    const evalMap = new Map(evaluations.map((ev) => [ev.alarmId, ev]));
    const newEvents: AlertEvent[] = [];

    const nextAlarms = state.alarms.map((alarm) => {
      const ev = evalMap.get(alarm.id);
      if (!ev) return alarm;

      const isSnoozed = alarm.snoozedUntil && alarm.snoozedUntil > checkedAt;
      const canRepeat =
        alarm.repeat &&
        (!alarm.triggeredAt ||
          checkedAt - alarm.triggeredAt >= (alarm.cooldownMinutes || 5) * 60 * 1000);
      const shouldFire = ev.triggered && !isSnoozed && (!alarm.triggered || canRepeat);

      if (shouldFire) {
        const priceStr = ev.price !== null ? ev.price.toLocaleString('en-US', { maximumFractionDigits: 8 }) : '—';
        const msg = `${ev.message} — قیمت: ${priceStr}`;
        newEvents.push({
          id: `srv_${checkedAt}_${Math.random().toString(36).slice(2, 6)}`,
          alarmId: alarm.id,
          exchangeName: alarm.exchangeName,
          symbol: alarm.symbol,
          displaySymbol: alarm.displaySymbol,
          type: alarm.type,
          price: ev.price ?? 0,
          message: msg,
          note: alarm.note,
          timestamp: checkedAt,
          source: 'server',
        });

        return {
          ...alarm,
          lastCheckedAt: checkedAt,
          lastPrice: ev.price ?? alarm.lastPrice,
          lastTargetValue: ev.targetValue ?? alarm.lastTargetValue,
          lastIndicatorValue: ev.indicatorValue ?? alarm.lastIndicatorValue,
          triggered: true,
          triggeredAt: checkedAt,
          triggeredPrice: ev.price ?? undefined,
          triggeredMessage: ev.message,
          enabled: alarm.repeat ? alarm.enabled : false,
          updatedAt: checkedAt,
        };
      }

      return {
        ...alarm,
        lastCheckedAt: checkedAt,
        lastPrice: ev.price ?? alarm.lastPrice,
        lastTargetValue: ev.targetValue ?? alarm.lastTargetValue,
        lastIndicatorValue: ev.indicatorValue ?? alarm.lastIndicatorValue,
        lastError: ev.error,
      };
    });

    updateSyncedAlarms(nextAlarms, checkedAt);

    if (newEvents.length > 0) {
      enqueuePendingEvents(newEvents);
      for (const ev of newEvents) {
        const title = `هشدار ${ev.displaySymbol} — ${ev.exchangeName}`;
        const body = ev.note ? `${ev.message}\n${ev.note}` : ev.message;

        await broadcastWebPush({
          title,
          body,
          tag: `alarm-${ev.alarmId}`,
          url: '/',
        });

        if (state.termuxNativeEnabled) {
          await sendTermuxAlert({
            title,
            body,
            tag: `alarm-${ev.alarmId}`,
          });
        }

        if (state.telegram.enabled && state.telegram.botToken && state.telegram.chatId) {
          await sendTelegramMessage(
            state.telegram.botToken,
            state.telegram.chatId,
            `${title}\n${body}`
          );
        }

        if (state.bale.enabled && state.bale.botToken && state.bale.chatId) {
          await sendBaleMessage(
            state.bale.botToken,
            state.bale.chatId,
            `${title}\n${body}`
          );
        }

        if (state.rubika.enabled && state.rubika.botToken && state.rubika.chatId) {
          await sendRubikaMessage(
            state.rubika.botToken,
            state.rubika.chatId,
            `${title}\n${body}`
          );
        }
      }
    }
  } catch {
    // Continue polling cleanly on transient network errors
  } finally {
    monitorBusy = false;
  }
}

const app = express();
app.use(express.json({ limit: '1mb' }));

// Health check
app.get('/api/health', (_req, res) => {
  res.json({ ok: true, time: Date.now() });
});

// Test connection to an exchange
app.post('/api/exchanges/test', async (req, res) => {
  const parsed = z.object({ exchange: ExchangeConfigSchema }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'اطلاعات صرافی نامعتبر است.' });
    return;
  }
  const exchange = parsed.data.exchange as ExchangeConfig;
  const started = Date.now();
  try {
    const tickers = await getExchangeTickers(exchange, true);
    res.json({
      ok: true,
      latencyMs: Date.now() - started,
      marketCount: tickers.length,
      samples: tickers.slice(0, 5).map((t) => ({
        symbol: t.displaySymbol,
        price: t.price,
      })),
    });
  } catch (err) {
    res.status(502).json({
      ok: false,
      latencyMs: Date.now() - started,
      error: err instanceof Error ? err.message : 'خطا در برقراری ارتباط با صرافی',
    });
  }
});

// Dynamic symbol search on selected exchange (no local archive)
app.post('/api/market/search', async (req, res) => {
  const parsed = z
    .object({
      exchange: ExchangeConfigSchema,
      query: z.string().max(40).optional().default(''),
      limit: z.number().int().min(1).max(40).optional().default(18),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'درخواست جستجو نامعتبر است.' });
    return;
  }

  const exchange = parsed.data.exchange as ExchangeConfig;
  const q = parsed.data.query.trim().toUpperCase().replace(/[\s/\\-]+/g, '');

  try {
    const tickers = await getExchangeTickers(exchange);
    const ranked = tickers
      .map((t) => {
        const symNorm = t.symbol.toUpperCase().replace(/[\s/_-]+/g, '');
        const baseNorm = t.baseAsset.toUpperCase();
        if (!q) {
          const popular = ['BTC', 'ETH', 'SOL', 'XRP', 'DOGE', 'TON', 'BNB', 'USDT', 'PEPE', 'SUI', 'AVAX', 'ADA'];
          const popIdx = popular.indexOf(baseNorm);
          return { t, score: popIdx === -1 ? 500 : popIdx * 10 + (t.quoteAsset === 'USDT' ? 0 : 3) };
        }
        if (baseNorm === q) return { t, score: t.quoteAsset === 'USDT' ? 0 : 2 };
        if (symNorm === q) return { t, score: 1 };
        if (baseNorm.startsWith(q)) return { t, score: 10 + (t.quoteAsset === 'USDT' ? 0 : 5) };
        if (symNorm.startsWith(q)) return { t, score: 25 };
        if (symNorm.includes(q)) return { t, score: 50 };
        return null;
      })
      .filter((x): x is { t: (typeof tickers)[number]; score: number } => x !== null)
      .sort((a, b) => a.score - b.score || (b.t.volume24h ?? 0) - (a.t.volume24h ?? 0))
      .slice(0, parsed.data.limit)
      .map((x) => x.t);

    res.json({ ok: true, results: ranked, totalMarkets: tickers.length });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'خطا در جستجو روی صرافی',
    });
  }
});

// Single ticker quote
app.post('/api/market/quote', async (req, res) => {
  const parsed = z
    .object({
      exchange: ExchangeConfigSchema,
      symbol: z.string().min(1).max(40),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'درخواست قیمت نامعتبر است.' });
    return;
  }
  try {
    const tickers = await getExchangeTickers(parsed.data.exchange as ExchangeConfig);
    const targetNorm = parsed.data.symbol.toUpperCase().replace(/[-_/]/g, '');
    const found = tickers.find(
      (t) =>
        t.symbol.toUpperCase() === parsed.data.symbol.toUpperCase() ||
        t.symbol.toUpperCase().replace(/[-_/]/g, '') === targetNorm
    );
    if (!found) {
      res.status(404).json({ ok: false, error: 'این جفت‌ارز در صرافی انتخابی پیدا نشد.' });
      return;
    }
    res.json({ ok: true, ticker: found });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'خطا در دریافت قیمت لحظه‌ای',
    });
  }
});

// Candles / Klines for charts, trendlines, volume spikes, candle-close breakout & indicators
app.post('/api/market/klines', async (req, res) => {
  const parsed = z
    .object({
      exchange: ExchangeConfigSchema,
      symbol: z.string().min(1).max(40),
      interval: TimeframeSchema.optional().default('15m'),
      limit: z.number().int().min(10).max(200).optional().default(140),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'درخواست کندل نامعتبر است.' });
    return;
  }
  try {
    const candles = await getExchangeKlines(
      parsed.data.exchange as ExchangeConfig,
      parsed.data.symbol,
      parsed.data.interval as Timeframe,
      parsed.data.limit
    );
    res.json({ ok: true, candles });
  } catch (err) {
    res.status(502).json({
      ok: false,
      error: err instanceof Error ? err.message : 'خطا در دریافت کندل‌ها از صرافی',
    });
  }
});

// Batch alarm evaluation
app.post('/api/market/check-alarms', async (req, res) => {
  const parsed = z
    .object({
      exchanges: z.array(ExchangeConfigSchema).max(30),
      alarms: z.array(z.record(z.string(), z.unknown())).max(100),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'داده ارسالی برای بررسی آلارم‌ها نامعتبر است.' });
    return;
  }

  const { evaluations, checkedAt } = await runAlarmEvaluationBatch(
    parsed.data.exchanges as ExchangeConfig[],
    parsed.data.alarms as unknown as Alarm[]
  );
  res.json({ ok: true, evaluations, checkedAt });
});

// ------------------------------------------------------------
// WEB PUSH (VAPID) ROUTES
// ------------------------------------------------------------
app.get('/api/push/vapid-public-key', (_req, res) => {
  res.json({ ok: true, publicKey: getVapidPublicKey() });
});

app.post('/api/push/subscribe', async (req, res) => {
  const parsed = z.object({ subscription: PushSubscriptionSchema }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'اطلاعات اشتراک Web Push نامعتبر است.' });
    return;
  }
  try {
    await addPushSubscriber(parsed.data.subscription);
    res.json({ ok: true, status: getMonitorStatus() });
  } catch (err) {
    res.status(400).json({
      ok: false,
      error: err instanceof Error ? err.message : 'آدرس سرویس Push مجاز نیست.',
    });
  }
});

app.post('/api/push/unsubscribe', (req, res) => {
  const parsed = z.object({ endpoint: z.string().min(5).max(1000) }).safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'اطلاعات درخواست نامعتبر است.' });
    return;
  }
  removePushSubscriber(parsed.data.endpoint);
  res.json({ ok: true, status: getMonitorStatus() });
});

app.post('/api/push/test', async (_req, res) => {
  const delivered = await broadcastWebPush({
    title: 'تست Web Push — MrTFAG Alerts',
    body: 'ارتباط پوش سرور با گوشی شما برقرار است.',
    tag: 'mrtfag-alerts-push-test',
  });
  res.json({
    ok: delivered > 0,
    delivered,
    error: delivered === 0 ? 'هیچ دستگاه فعالی برای Web Push ثبت نشده است.' : undefined,
  });
});

// ------------------------------------------------------------
// TELEGRAM BOT ALERT TEST
// ------------------------------------------------------------
app.post('/api/notify/telegram-test', async (req, res) => {
  const parsed = z
    .object({
      botToken: z.string().min(10).max(120),
      chatId: z.string().min(2).max(80),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'توکن ربات و شناسه چت تلگرام را کامل وارد کنید.' });
    return;
  }
  const result = await sendTelegramMessage(
    parsed.data.botToken,
    parsed.data.chatId,
    'تست اتصال ربات MrTFAG Alerts موفق بود. هشدارهای قیمتی، حجم، ترندلاین و اندیکاتورها به این چت ارسال می‌شوند.'
  );
  res.status(result.ok ? 200 : 400).json(result);
});

// ------------------------------------------------------------
// BALE & RUBIKA BOT ALERT TESTS
// ------------------------------------------------------------
app.post('/api/notify/bale-test', async (req, res) => {
  const parsed = z
    .object({
      botToken: z.string().min(10).max(140),
      chatId: z.string().min(2).max(80),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'توکن بازو و شناسه چت بله را کامل وارد کنید.' });
    return;
  }
  const result = await sendBaleMessage(
    parsed.data.botToken,
    parsed.data.chatId,
    'تست اتصال بازوی MrTFAG Alerts در بله موفق بود. هشدارهای قیمتی، حجم، ترندلاین و اندیکاتورها به این چت ارسال می‌شوند.'
  );
  res.status(result.ok ? 200 : 400).json(result);
});

app.post('/api/notify/rubika-test', async (req, res) => {
  const parsed = z
    .object({
      botToken: z.string().min(10).max(140),
      chatId: z.string().min(2).max(80),
    })
    .safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'توکن ربات و شناسه چت روبیکا را کامل وارد کنید.' });
    return;
  }
  const result = await sendRubikaMessage(
    parsed.data.botToken,
    parsed.data.chatId,
    'تست اتصال ربات MrTFAG Alerts در روبیکا موفق بود. هشدارهای قیمتی، حجم، ترندلاین و اندیکاتورها به این چت ارسال می‌شوند.'
  );
  res.status(result.ok ? 200 : 400).json(result);
});

// ------------------------------------------------------------
// TERMUX NATIVE ANDROID ALERT TEST
// ------------------------------------------------------------
app.post('/api/notify/termux-test', async (_req, res) => {
  const result = await sendTermuxAlert({
    title: 'تست هشدار Termux — MrTFAG Alerts',
    body: 'هشدار مستقیم اندروید از طریق Termux فعال و آماده است.',
    tag: 'mrtfag-termux-test',
  });
  res.status(result.ok ? 200 : 400).json(result);
});

// ------------------------------------------------------------
// 24/7 SERVER MONITOR SYNC & EVENT PULL
// ------------------------------------------------------------
app.post('/api/monitor/sync', (req, res) => {
  const parsed = z
    .object({
      enabled: z.boolean(),
      termuxEnabled: z.boolean().optional(),
      exchanges: z.array(ExchangeConfigSchema).max(30),
      alarms: z.array(z.record(z.string(), z.unknown())).max(100),
      telegram: TelegramSchema.optional(),
      bale: TelegramSchema.optional(),
      rubika: TelegramSchema.optional(),
    })
    .safeParse(req.body);

  if (!parsed.success) {
    res.status(400).json({ ok: false, error: 'اطلاعات همگام‌سازی پایش سرور نامعتبر است.' });
    return;
  }

  syncMonitorState({
    enabled: parsed.data.enabled,
    termuxEnabled: parsed.data.termuxEnabled,
    exchanges: parsed.data.exchanges as ExchangeConfig[],
    alarms: parsed.data.alarms as unknown as Alarm[],
    telegram: parsed.data.telegram as TelegramSettings | undefined,
    bale: parsed.data.bale as MessengerBotSettings | undefined,
    rubika: parsed.data.rubika as MessengerBotSettings | undefined,
  });

  res.json({ ok: true, status: getMonitorStatus() });
});

app.get('/api/monitor/status', (_req, res) => {
  res.json({ ok: true, status: getMonitorStatus() });
});

app.post('/api/monitor/pull-events', (_req, res) => {
  const events = drainPendingEvents();
  const state = getSyncedState();
  res.json({
    ok: true,
    events,
    alarms: state.alarms,
    status: getMonitorStatus(),
  });
});

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';
  const port = Number(process.env.PORT) || 3000;

  if (!isProd) {
    process.env.DISABLE_HMR = 'true';
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      plugins: [
        {
          name: 'disable-hmr-ws-in-preview',
          apply: 'serve',
          transform(code, id) {
            if (id.includes('/vite/dist/client/client.mjs') || id.endsWith('/@vite/client')) {
              return code
                .replace(
                  'transport.connect(createHMRHandler(handleMessage));',
                  '/* HMR WebSocket disabled in preview */'
                )
                .replace(
                  'else throw new SendBeforeConnectError("send was called before connect");',
                  'else return; /* HMR disabled in preview */'
                )
                .replace(
                  'else throw new SendBeforeConnectError("invoke was called before connect");',
                  'else return; /* HMR disabled in preview */'
                );
            }
            return null;
          },
        },
      ],
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  // Start background 24/7 server alarm monitor
  setInterval(runServerMonitorCycle, 20_000);

  app.listen(port, '0.0.0.0', () => {
    console.log(`MrTFAG Alerts server running on http://localhost:${port}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});

import {
  fetchExchangeKlinesWith,
  fetchExchangeTickersWith,
  type SafeFetchJsonFn,
} from './exchangeCore.ts';
import { evaluateAlarm } from './indicators.ts';
import type {
  Alarm,
  AlarmEvaluationResult,
  Candle,
  ExchangeConfig,
  Timeframe,
} from '../types.ts';

export async function runAlarmEvaluationBatchWith(
  exchanges: ExchangeConfig[],
  alarms: Alarm[],
  fetchJson: SafeFetchJsonFn
): Promise<{ evaluations: AlarmEvaluationResult[]; checkedAt: number }> {
  const exchangeMap = new Map<string, ExchangeConfig>();
  for (const ex of exchanges) {
    exchangeMap.set(ex.id, ex);
  }
  const now = Date.now();

  const uniqueExchangeIds = [...new Set(alarms.map((a) => a.exchangeId))];
  const tickerByExchange = new Map<
    string,
    Map<string, { price: number; change24h: number | null }>
  >();
  const exchangeErrors = new Map<string, string>();

  await Promise.all(
    uniqueExchangeIds.map(async (exId) => {
      const cfg = exchangeMap.get(exId);
      if (!cfg) {
        exchangeErrors.set(exId, 'تنظیمات صرافی یافت نشد.');
        return;
      }
      try {
        const list = await fetchExchangeTickersWith(cfg, fetchJson);
        const map = new Map<string, { price: number; change24h: number | null }>();
        for (const t of list) {
          map.set(t.symbol.toUpperCase(), { price: t.price, change24h: t.change24h });
          map.set(t.symbol.toUpperCase().replace(/[-_/]/g, ''), {
            price: t.price,
            change24h: t.change24h,
          });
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
        const candles = await fetchExchangeKlinesWith(cfg, symbol, tf, 160, fetchJson);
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
      (alarm.type === 'indicator' ||
        alarm.type === 'volume' ||
        alarm.type === 'combo' ||
        alarm.candleClose) &&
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

import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BellPlus,
  Loader2,
  RefreshCw,
  RotateCcw,
  TrendingUp,
} from 'lucide-react';
import { fetchExchangeKlines } from '../lib/api.ts';
import { evalTrendlinePrice } from '../lib/indicators.ts';
import { formatPercent, formatPrice, TIMEFRAME_LABELS } from '../lib/format.ts';
import type {
  Alarm,
  Candle,
  ExchangeConfig,
  MarketTicker,
  Timeframe,
  TrendlinePoint,
} from '../types.ts';
import { SymbolSearch } from './SymbolSearch.tsx';
import { TrendlineChart } from './TrendlineChart.tsx';

interface ChartViewProps {
  exchanges: ExchangeConfig[];
  alarms: Alarm[];
  initialExchangeId?: string;
  initialSymbol?: string;
  initialDisplaySymbol?: string;
  initialQuoteAsset?: string;
  persianDigits: boolean;
  theme: 'dark' | 'light';
  onCreateAlarmFromChart: (draft: {
    exchangeId: string;
    symbol: string;
    displaySymbol: string;
    quoteAsset: string;
    currentPrice: number;
    timeframe: Timeframe;
    type: 'price' | 'trendline';
    p1?: TrendlinePoint;
    p2?: TrendlinePoint;
  }) => void;
}

const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '30m', '1h', '4h', '1d'];

export const ChartView: React.FC<ChartViewProps> = ({
  exchanges,
  alarms,
  initialExchangeId,
  initialSymbol,
  initialDisplaySymbol,
  initialQuoteAsset,
  persianDigits,
  theme,
  onCreateAlarmFromChart,
}) => {
  const enabledExchanges = useMemo(
    () => exchanges.filter((e) => e.enabled),
    [exchanges]
  );

  const [exchangeId, setExchangeId] = useState<string>(
    initialExchangeId || enabledExchanges[0]?.id || exchanges[0]?.id || 'toobit'
  );
  const activeExchange =
    exchanges.find((e) => e.id === exchangeId) ?? exchanges[0];

  const [selectedTicker, setSelectedTicker] = useState<MarketTicker | null>(
    initialSymbol
      ? {
          exchangeId,
          symbol: initialSymbol,
          displaySymbol: initialDisplaySymbol || initialSymbol,
          baseAsset: (initialDisplaySymbol || initialSymbol).split('/')[0] || initialSymbol,
          quoteAsset: initialQuoteAsset || 'USDT',
          price: 0,
          change24h: null,
          updatedAt: Date.now(),
        }
      : null
  );

  const [timeframe, setTimeframe] = useState<Timeframe>('15m');
  const [candles, setCandles] = useState<Candle[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [drawMode, setDrawMode] = useState(true);
  const [p1, setP1] = useState<TrendlinePoint | null>(null);
  const [p2, setP2] = useState<TrendlinePoint | null>(null);

  const [showEma20, setShowEma20] = useState(true);
  const [showSma50, setShowSma50] = useState(false);
  const [showBB, setShowBB] = useState(false);
  const [showRsi, setShowRsi] = useState(false);

  useEffect(() => {
    if (initialExchangeId && initialSymbol) {
      setExchangeId(initialExchangeId);
      setSelectedTicker({
        exchangeId: initialExchangeId,
        symbol: initialSymbol,
        displaySymbol: initialDisplaySymbol || initialSymbol,
        baseAsset: (initialDisplaySymbol || initialSymbol).split('/')[0] || initialSymbol,
        quoteAsset: initialQuoteAsset || 'USDT',
        price: 0,
        change24h: null,
        updatedAt: Date.now(),
      });
      setP1(null);
      setP2(null);
    }
  }, [initialExchangeId, initialSymbol, initialDisplaySymbol, initialQuoteAsset]);

  const loadKlines = async () => {
    if (!activeExchange || !selectedTicker) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetchExchangeKlines(
        activeExchange,
        selectedTicker.symbol,
        timeframe,
        120
      );
      if (res.ok && res.candles && res.candles.length > 0) {
        setCandles(res.candles);
        const last = res.candles[res.candles.length - 1];
        setSelectedTicker((prev) =>
          prev ? { ...prev, price: last.close } : prev
        );
      } else {
        setCandles([]);
        setError(res.error || 'داده کندل برای این جفت‌ارز در صرافی انتخابی در دسترس نیست.');
      }
    } catch {
      setCandles([]);
      setError('خطا در دریافت کندل‌های نمودار از سرور.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (selectedTicker) {
      loadKlines();
    }
  }, [exchangeId, selectedTicker?.symbol, timeframe]);

  const symbolAlarms = useMemo(
    () =>
      selectedTicker
        ? alarms.filter(
            (a) =>
              a.exchangeId === exchangeId &&
              a.symbol.toUpperCase() === selectedTicker.symbol.toUpperCase()
          )
        : [],
    [alarms, exchangeId, selectedTicker]
  );

  const projectedNow =
    p1 && p2 ? evalTrendlinePrice(p1, p2, Date.now()) : null;

  const latestClose =
    candles.length > 0
      ? candles[candles.length - 1].close
      : selectedTicker?.price ?? 0;

  return (
    <div className="space-y-5">
      {/* Header row */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900 dark:text-slate-50">
            نمودار و ترندلاین
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            ارز را مستقیماً در صرافی جستجو کنید و با لمس دو نقطه، آلارم ترندلاین بسازید.
          </p>
        </div>
        {selectedTicker && (
          <button
            type="button"
            onClick={loadKlines}
            disabled={loading}
            className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] px-3.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            بروزرسانی کندل‌ها
          </button>
        )}
      </div>

      {/* Controls: Exchange + Search */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] p-4">
        <div className="md:col-span-4">
          <label className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">
            صرافی
          </label>
          <select
            value={exchangeId}
            onChange={(e) => {
              setExchangeId(e.target.value);
              setSelectedTicker(null);
              setCandles([]);
              setP1(null);
              setP2(null);
            }}
            className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#0B0E14] px-3 text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none"
          >
            {exchanges.map((ex) => (
              <option key={ex.id} value={ex.id}>
                {ex.name} ({ex.englishName})
              </option>
            ))}
          </select>
        </div>

        <div className="md:col-span-8">
          <label className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">
            جستجوی نماد ارز
          </label>
          {activeExchange && (
            <SymbolSearch
              exchange={activeExchange}
              selected={selectedTicker}
              persianDigits={persianDigits}
              onSelect={(t) => {
                setSelectedTicker(t);
                setP1(null);
                setP2(null);
              }}
            />
          )}
        </div>
      </div>

      {/* Empty prompt before selecting a symbol */}
      {!selectedTicker && (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 bg-white/60 dark:bg-[#131823]/60 px-6 py-14 text-center">
          <TrendingUp className="mx-auto h-9 w-9 text-slate-400" />
          <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
            یک ارز دیجیتال را جستجو کنید
          </h2>
          <p className="mx-auto mt-1.5 max-w-md text-sm text-slate-500 dark:text-slate-400">
            هیچ آرشیو ثابتی در برنامه ذخیره نشده است. با تایپ نام ارز (مثل BTC یا ETH یا SOL)، برنامه مستقیماً در صرافی انتخابی جستجو می‌کند.
          </p>
        </div>
      )}

      {selectedTicker && (
        <div className="space-y-4">
          {/* Active Pair Summary & Timeframes */}
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] p-4">
            <div className="flex items-baseline gap-3 flex-wrap">
              <span className="font-mono text-lg font-bold text-slate-900 dark:text-slate-50">
                {selectedTicker.displaySymbol}
              </span>
              <span className="font-mono text-lg font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {formatPrice(latestClose, persianDigits)}
              </span>
              {selectedTicker.change24h !== null && (
                <span
                  className={`font-mono text-xs font-medium tabular-nums ${
                    selectedTicker.change24h >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {formatPercent(selectedTicker.change24h, persianDigits)}
                </span>
              )}
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {activeExchange.name} · {TIMEFRAME_LABELS[timeframe]}
              </span>
            </div>

            <div className="flex items-center gap-1 overflow-x-auto pb-1 lg:pb-0">
              {TIMEFRAMES.map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => {
                    setTimeframe(tf);
                    setP1(null);
                    setP2(null);
                  }}
                  className={`min-h-[36px] rounded-lg px-2.5 text-xs font-mono font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                    timeframe === tf
                      ? 'bg-blue-600 text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>
          </div>

          {/* Indicator & Trendline Toolbar */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setDrawMode((v) => !v)}
                className={`min-h-[38px] rounded-xl px-3 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                  drawMode
                    ? 'bg-blue-600 text-white'
                    : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] text-slate-700 dark:text-slate-300'
                }`}
              >
                {drawMode ? 'حالت رسم ترندلاین: فعال' : 'فعال‌سازی رسم ترندلاین'}
              </button>
              {(p1 || p2) && (
                <button
                  type="button"
                  onClick={() => {
                    setP1(null);
                    setP2(null);
                  }}
                  className="inline-flex min-h-[38px] items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] px-3 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  پاک کردن خط
                </button>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { label: 'EMA 20', active: showEma20, toggle: () => setShowEma20((v) => !v) },
                { label: 'SMA 50', active: showSma50, toggle: () => setShowSma50((v) => !v) },
                { label: 'بولینگر', active: showBB, toggle: () => setShowBB((v) => !v) },
                { label: 'RSI 14', active: showRsi, toggle: () => setShowRsi((v) => !v) },
              ].map((ind) => (
                <button
                  key={ind.label}
                  type="button"
                  onClick={ind.toggle}
                  className={`min-h-[34px] rounded-lg px-2.5 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                    ind.active
                      ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                      : 'border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {ind.label}
                </button>
              ))}
            </div>
          </div>

          {/* Chart Canvas */}
          {loading ? (
            <div className="flex h-[360px] items-center justify-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B0E14]">
              <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
                <Loader2 className="h-4 w-4 animate-spin text-blue-500" />
                در حال دریافت کندل‌ها از {activeExchange.name}...
              </div>
            </div>
          ) : error ? (
            <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-rose-500/20 bg-rose-500/5 px-6 py-12 text-center text-sm text-rose-600 dark:text-rose-400">
              <AlertCircle className="h-6 w-6" />
              <p className="max-w-md">{error}</p>
            </div>
          ) : (
            <TrendlineChart
              candles={candles}
              timeframe={timeframe}
              height={380}
              drawMode={drawMode}
              p1={p1}
              p2={p2}
              onChangeTrendline={(np1, np2) => {
                setP1(np1);
                setP2(np2);
              }}
              existingAlarms={symbolAlarms}
              showEma20={showEma20}
              showSma50={showSma50}
              showBB={showBB}
              showRsi={showRsi}
              persianDigits={persianDigits}
              theme={theme}
            />
          )}

          {/* Action bar to turn trendline or price into an alarm */}
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] p-4">
            <div className="text-sm text-slate-600 dark:text-slate-300">
              {p1 && p2 && projectedNow !== null ? (
                <span>
                  سطح فعلی ترندلاین رسم‌شده:{' '}
                  <strong className="font-mono font-semibold text-blue-600 dark:text-blue-400 tabular-nums">
                    {formatPrice(projectedNow, persianDigits)}
                  </strong>
                </span>
              ) : (
                <span>
                  برای ساخت آلارم ترندلاین، دو نقطه روی نمودار انتخاب کنید یا آلارم قیمتی بسازید.
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() =>
                  onCreateAlarmFromChart({
                    exchangeId,
                    symbol: selectedTicker.symbol,
                    displaySymbol: selectedTicker.displaySymbol,
                    quoteAsset: selectedTicker.quoteAsset,
                    currentPrice: latestClose,
                    timeframe,
                    type: 'price',
                  })
                }
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
              >
                <BellPlus className="h-4 w-4" />
                آلارم قیمتی
              </button>
              <button
                type="button"
                disabled={!p1 || !p2}
                onClick={() => {
                  if (!p1 || !p2) return;
                  onCreateAlarmFromChart({
                    exchangeId,
                    symbol: selectedTicker.symbol,
                    displaySymbol: selectedTicker.displaySymbol,
                    quoteAsset: selectedTicker.quoteAsset,
                    currentPrice: latestClose,
                    timeframe,
                    type: 'trendline',
                    p1,
                    p2,
                  });
                }}
                className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs font-medium text-white hover:bg-blue-500 disabled:opacity-45 disabled:cursor-not-allowed whitespace-nowrap cursor-pointer"
              >
                <TrendingUp className="h-4 w-4" />
                ساخت آلارم از ترندلاین
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

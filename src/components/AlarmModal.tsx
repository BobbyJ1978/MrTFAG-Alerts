import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  BarChart3,
  DollarSign,
  Layers,
  Loader2,
  Percent,
  Plus,
  Trash2,
  TrendingUp,
  X,
} from 'lucide-react';
import { fetchExchangeKlines } from '../lib/api.ts';
import { evalTrendlinePrice } from '../lib/indicators.ts';
import { formatPrice, TIMEFRAME_LABELS } from '../lib/format.ts';
import { ALERT_SOUNDS, playAlertSound } from '../lib/audio.ts';
import type {
  Alarm,
  AlarmDirection,
  AlarmType,
  AlertSoundId,
  Candle,
  ComboLogic,
  ExchangeConfig,
  IndicatorKind,
  IndicatorParams,
  MarketTicker,
  SubCondition,
  Timeframe,
  TrendlinePoint,
  VolumeCandleFilter,
  VolumeSpikeParams,
} from '../types.ts';
import { SymbolSearch } from './SymbolSearch.tsx';
import { TrendlineChart } from './TrendlineChart.tsx';

export interface AlarmDraft {
  exchangeId?: string;
  symbol?: string;
  displaySymbol?: string;
  quoteAsset?: string;
  currentPrice?: number;
  timeframe?: Timeframe;
  type?: AlarmType;
  p1?: TrendlinePoint;
  p2?: TrendlinePoint;
}

interface AlarmModalProps {
  open: boolean;
  onClose: () => void;
  exchanges: ExchangeConfig[];
  editingAlarm?: Alarm | null;
  draft?: AlarmDraft | null;
  defaultSound: AlertSoundId;
  persianDigits: boolean;
  theme: 'dark' | 'light';
  onSave: (alarm: Alarm) => void;
}

const TIMEFRAMES: Timeframe[] = ['1m', '5m', '15m', '30m', '1h', '4h', '1d'];

const INDICATOR_OPTIONS: Array<{ id: IndicatorKind; label: string; desc: string }> = [
  { id: 'ema', label: 'EMA', desc: 'میانگین متحرک نمایی' },
  { id: 'sma', label: 'SMA', desc: 'میانگین متحرک ساده' },
  { id: 'ma_cross', label: 'تقاطع MA', desc: 'کراس دو میانگین متحرک' },
  { id: 'rsi', label: 'RSI', desc: 'شاخص قدرت نسبی' },
  { id: 'macd', label: 'MACD', desc: 'تقاطع مکدی و سیگنال' },
  { id: 'bbands', label: 'بولینگر', desc: 'باندهای بولینگر' },
];

function makeSubCondition(defaultPrice?: number): SubCondition {
  return {
    id: `c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    type: 'indicator',
    direction: 'above',
    candleClose: false,
    targetPrice: defaultPrice && defaultPrice > 0 ? defaultPrice : undefined,
    indicator: 'rsi',
    indicatorParams: { period: 14, level: 55 },
    volumeParams: { lookback: 20, multiplier: 2, candleFilter: 'any' },
  };
}

export const AlarmModal: React.FC<AlarmModalProps> = ({
  open,
  onClose,
  exchanges,
  editingAlarm,
  draft,
  defaultSound,
  persianDigits,
  theme,
  onSave,
}) => {
  const [exchangeId, setExchangeId] = useState(exchanges[0]?.id ?? 'toobit');
  const [selectedTicker, setSelectedTicker] = useState<MarketTicker | null>(null);
  const [type, setType] = useState<AlarmType>('price');
  const [direction, setDirection] = useState<AlarmDirection>('above');
  const [candleClose, setCandleClose] = useState(false);
  const [timeframe, setTimeframe] = useState<Timeframe>('15m');

  // Price
  const [targetPriceStr, setTargetPriceStr] = useState('');

  // Percent
  const [percentMode, setPercentMode] = useState<'from_reference' | 'ticker_24h'>('from_reference');
  const [percentStr, setPercentStr] = useState('3');
  const [referencePriceStr, setReferencePriceStr] = useState('');

  // Trendline
  const [p1, setP1] = useState<TrendlinePoint | null>(null);
  const [p2, setP2] = useState<TrendlinePoint | null>(null);
  const [candles, setCandles] = useState<Candle[]>([]);
  const [loadingCandles, setLoadingCandles] = useState(false);
  const [candleError, setCandleError] = useState<string | null>(null);

  // Indicator
  const [indicator, setIndicator] = useState<IndicatorKind>('ema');
  const [params, setParams] = useState<IndicatorParams>({
    period: 20,
    fastPeriod: 9,
    slowPeriod: 21,
    signalPeriod: 9,
    stdDev: 2,
    level: 70,
    band: 'upper',
    maType: 'ema',
  });

  // Volume Spike
  const [volumeParams, setVolumeParams] = useState<VolumeSpikeParams>({
    lookback: 20,
    multiplier: 2.5,
    candleFilter: 'any',
  });

  // Combo (Multi-Condition)
  const [comboLogic, setComboLogic] = useState<ComboLogic>('AND');
  const [conditions, setConditions] = useState<SubCondition[]>([]);

  // Behavior
  const [repeat, setRepeat] = useState(false);
  const [cooldownMinutes, setCooldownMinutes] = useState(5);
  const [sound, setSound] = useState<AlertSoundId>(defaultSound);
  const [note, setNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const activeExchange = useMemo(
    () => exchanges.find((e) => e.id === exchangeId) ?? exchanges[0],
    [exchanges, exchangeId]
  );

  useEffect(() => {
    if (!open) return;
    setFormError(null);
    setCandleError(null);
    if (editingAlarm) {
      setExchangeId(editingAlarm.exchangeId);
      setSelectedTicker({
        exchangeId: editingAlarm.exchangeId,
        symbol: editingAlarm.symbol,
        displaySymbol: editingAlarm.displaySymbol,
        baseAsset: editingAlarm.displaySymbol.split('/')[0] || editingAlarm.symbol,
        quoteAsset: editingAlarm.quoteAsset,
        price: editingAlarm.lastPrice ?? editingAlarm.referencePrice ?? editingAlarm.targetPrice ?? 0,
        change24h: null,
        updatedAt: Date.now(),
      });
      setType(editingAlarm.type);
      setDirection(editingAlarm.direction);
      setCandleClose(editingAlarm.candleClose);
      setTimeframe(editingAlarm.timeframe);
      setTargetPriceStr(editingAlarm.targetPrice ? String(editingAlarm.targetPrice) : '');
      setPercentMode(editingAlarm.percentMode ?? 'from_reference');
      setPercentStr(editingAlarm.percentChange ? String(editingAlarm.percentChange) : '3');
      setReferencePriceStr(
        editingAlarm.referencePrice
          ? String(editingAlarm.referencePrice)
          : editingAlarm.lastPrice
            ? String(editingAlarm.lastPrice)
            : ''
      );
      setP1(editingAlarm.p1 ?? null);
      setP2(editingAlarm.p2 ?? null);
      setIndicator(editingAlarm.indicator ?? 'ema');
      setParams({
        period: 20,
        fastPeriod: 9,
        slowPeriod: 21,
        signalPeriod: 9,
        stdDev: 2,
        level: 70,
        band: 'upper',
        maType: 'ema',
        ...(editingAlarm.indicatorParams ?? {}),
      });
      setVolumeParams(
        editingAlarm.volumeParams ?? { lookback: 20, multiplier: 2.5, candleFilter: 'any' }
      );
      setComboLogic(editingAlarm.comboLogic ?? 'AND');
      setConditions(
        editingAlarm.conditions && editingAlarm.conditions.length > 0
          ? editingAlarm.conditions
          : [
              {
                id: 'c_init_1',
                type: 'price',
                direction: 'above',
                candleClose: false,
                targetPrice: editingAlarm.lastPrice ?? 0,
              },
              {
                id: 'c_init_2',
                type: 'indicator',
                direction: 'above',
                candleClose: false,
                indicator: 'rsi',
                indicatorParams: { period: 14, level: 55 },
              },
            ]
      );
      setRepeat(editingAlarm.repeat);
      setCooldownMinutes(editingAlarm.cooldownMinutes || 5);
      setSound(editingAlarm.sound ?? defaultSound);
      setNote(editingAlarm.note ?? '');
    } else {
      const defExId = draft?.exchangeId ?? exchanges.find((e) => e.enabled)?.id ?? exchanges[0]?.id ?? 'toobit';
      setExchangeId(defExId);
      const initPrice = draft?.currentPrice ?? 0;
      if (draft?.symbol) {
        setSelectedTicker({
          exchangeId: defExId,
          symbol: draft.symbol,
          displaySymbol: draft.displaySymbol || draft.symbol,
          baseAsset: (draft.displaySymbol || draft.symbol).split('/')[0] || draft.symbol,
          quoteAsset: draft.quoteAsset || 'USDT',
          price: initPrice,
          change24h: null,
          updatedAt: Date.now(),
        });
        setTargetPriceStr(initPrice ? String(initPrice) : '');
        setReferencePriceStr(initPrice ? String(initPrice) : '');
      } else {
        setSelectedTicker(null);
        setTargetPriceStr('');
        setReferencePriceStr('');
      }
      setType(draft?.type ?? 'price');
      setDirection('above');
      setCandleClose(draft?.type === 'trendline' || draft?.type === 'volume');
      setTimeframe(draft?.timeframe ?? '15m');
      setPercentMode('from_reference');
      setPercentStr('3');
      setP1(draft?.p1 ?? null);
      setP2(draft?.p2 ?? null);
      setIndicator('ema');
      setParams({
        period: 20,
        fastPeriod: 9,
        slowPeriod: 21,
        signalPeriod: 9,
        stdDev: 2,
        level: 70,
        band: 'upper',
        maType: 'ema',
      });
      setVolumeParams({ lookback: 20, multiplier: 2.5, candleFilter: 'any' });
      setComboLogic('AND');
      setConditions([
        {
          id: `c_${Date.now()}_1`,
          type: 'indicator',
          direction: 'above',
          candleClose: false,
          indicator: 'rsi',
          indicatorParams: { period: 14, level: 55 },
        },
        {
          id: `c_${Date.now()}_2`,
          type: 'volume',
          direction: 'above',
          candleClose: false,
          volumeParams: { lookback: 20, multiplier: 2, candleFilter: 'bullish' },
        },
      ]);
      setRepeat(false);
      setCooldownMinutes(5);
      setSound(defaultSound);
      setNote('');
    }
  }, [open, editingAlarm, draft, exchanges, defaultSound]);

  // Fetch candles when trendline tab is open inside modal
  useEffect(() => {
    if (!open || type !== 'trendline' || !selectedTicker || !activeExchange) return;
    let cancelled = false;
    setLoadingCandles(true);
    setCandleError(null);
    fetchExchangeKlines(activeExchange, selectedTicker.symbol, timeframe, 90)
      .then((res) => {
        if (cancelled) return;
        if (res.ok && res.candles) {
          setCandles(res.candles);
        } else {
          setCandles([]);
          setCandleError(res.error || 'داده کندل برای رسم ترندلاین دریافت نشد.');
        }
      })
      .catch(() => {
        if (!cancelled) {
          setCandles([]);
          setCandleError('خطا در دریافت کندل‌ها از سرور.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCandles(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, type, selectedTicker?.symbol, activeExchange, timeframe]);

  if (!open) return null;

  const refPrice = Number(referencePriceStr) || selectedTicker?.price || 0;
  const pctNum = Math.abs(Number(percentStr) || 0);
  const upPreview = refPrice > 0 && pctNum > 0 ? refPrice * (1 + pctNum / 100) : null;
  const downPreview = refPrice > 0 && pctNum > 0 ? refPrice * (1 - pctNum / 100) : null;
  const trendlineNow = p1 && p2 ? evalTrendlinePrice(p1, p2, Date.now()) : null;

  const updateCond = (id: string, patch: Partial<SubCondition>) => {
    setConditions((prev) => prev.map((c) => (c.id === id ? { ...c, ...patch } : c)));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!selectedTicker) {
      setFormError('لطفاً ابتدا یک جفت‌ارز از صرافی انتخاب کنید.');
      return;
    }

    const baseAlarm: Alarm = {
      id: editingAlarm?.id ?? `alm_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      exchangeId: activeExchange.id,
      exchangeName: activeExchange.name,
      symbol: selectedTicker.symbol,
      displaySymbol: selectedTicker.displaySymbol,
      quoteAsset: selectedTicker.quoteAsset,
      type,
      direction,
      candleClose: type === 'percent' ? false : candleClose,
      timeframe,
      enabled: editingAlarm ? editingAlarm.enabled : true,
      triggered: false,
      repeat,
      cooldownMinutes: Math.max(1, Number(cooldownMinutes) || 5),
      sound,
      note: note.trim() || undefined,
      createdAt: editingAlarm?.createdAt ?? Date.now(),
      updatedAt: Date.now(),
      lastPrice: selectedTicker.price > 0 ? selectedTicker.price : editingAlarm?.lastPrice,
    };

    if (type === 'price') {
      const target = Number(targetPriceStr.replace(/,/g, ''));
      if (!Number.isFinite(target) || target <= 0) {
        setFormError('لطفاً قیمت هدف معتبری وارد کنید.');
        return;
      }
      baseAlarm.targetPrice = target;
    } else if (type === 'percent') {
      const pct = Math.abs(Number(percentStr));
      if (!Number.isFinite(pct) || pct <= 0 || pct > 1000) {
        setFormError('درصد تغییر باید عددی بین ۰.۰۱ تا ۱۰۰۰ باشد.');
        return;
      }
      baseAlarm.percentMode = percentMode;
      baseAlarm.percentChange = pct;
      if (percentMode === 'from_reference') {
        const ref = Number(referencePriceStr.replace(/,/g, '')) || selectedTicker.price;
        if (!Number.isFinite(ref) || ref <= 0) {
          setFormError('قیمت مبنا برای محاسبه درصد تغییر معتبر نیست.');
          return;
        }
        baseAlarm.referencePrice = ref;
      }
    } else if (type === 'trendline') {
      if (!p1 || !p2) {
        setFormError('لطفاً دو نقطه روی نمودار لمس کنید تا ترندلاین رسم شود.');
        return;
      }
      baseAlarm.p1 = p1;
      baseAlarm.p2 = p2;
      baseAlarm.lastTargetValue = evalTrendlinePrice(p1, p2, Date.now());
    } else if (type === 'indicator') {
      baseAlarm.indicator = indicator;
      baseAlarm.indicatorParams = params;
    } else if (type === 'volume') {
      if (volumeParams.lookback < 3 || volumeParams.multiplier < 1.1) {
        setFormError('تعداد کندل میانگین حداقل ۳ و ضریب اسپایک حداقل ۱.۱ باشد.');
        return;
      }
      baseAlarm.volumeParams = volumeParams;
    } else if (type === 'combo') {
      if (conditions.length < 2) {
        setFormError('برای آلارم ترکیبی حداقل ۲ شرط اضافه کنید.');
        return;
      }
      for (const c of conditions) {
        if (c.type === 'price' && (!c.targetPrice || c.targetPrice <= 0)) {
          setFormError('قیمت هدف در یکی از شروط ترکیبی نامعتبر است.');
          return;
        }
      }
      baseAlarm.comboLogic = comboLogic;
      baseAlarm.conditions = conditions;
      baseAlarm.referencePrice = selectedTicker.price > 0 ? selectedTicker.price : undefined;
    }

    onSave(baseAlarm);
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4">
      <div className="flex max-h-[92dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] shadow-2xl animate-sheet-up">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-4 shrink-0">
          <h2 className="text-base font-bold text-slate-900 dark:text-slate-50">
            {editingAlarm ? 'ویرایش آلارم' : 'ساخت آلارم جدید'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="بستن"
            className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable Body */}
        <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-5">
          {/* Exchange & Live Symbol Search */}
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
            <div className="sm:col-span-4">
              <label className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">
                صرافی
              </label>
              <select
                value={exchangeId}
                onChange={(e) => {
                  setExchangeId(e.target.value);
                  setSelectedTicker(null);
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
            <div className="sm:col-span-8">
              <label className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">
                جستجوی مستقیم ارز در صرافی
              </label>
              <SymbolSearch
                exchange={activeExchange}
                selected={selectedTicker}
                persianDigits={persianDigits}
                onSelect={(ticker) => {
                  setSelectedTicker(ticker);
                  if (!editingAlarm && ticker.price > 0) {
                    setTargetPriceStr(String(ticker.price));
                    setReferencePriceStr(String(ticker.price));
                  }
                  setP1(null);
                  setP2(null);
                }}
              />
            </div>
          </div>

          {selectedTicker && selectedTicker.price > 0 && (
            <div className="flex items-center justify-between rounded-xl bg-slate-50 dark:bg-[#0B0E14] px-4 py-2.5 text-xs">
              <span className="text-slate-500 dark:text-slate-400">
                قیمت لحظه‌ای {selectedTicker.displaySymbol} در {activeExchange.name}
              </span>
              <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {formatPrice(selectedTicker.price, persianDigits)} {selectedTicker.quoteAsset}
              </span>
            </div>
          )}

          {/* Alarm Type Segmented Control (6 modes in clean 3x2 grid) */}
          <div>
            <label className="mb-2 block text-xs font-medium text-slate-500 dark:text-slate-400">
              نوع هشدار
            </label>
            <div className="grid grid-cols-3 sm:grid-cols-6 gap-1 rounded-xl bg-slate-100 dark:bg-[#0B0E14] p-1">
              {[
                { id: 'price' as AlarmType, label: 'قیمت', icon: DollarSign },
                { id: 'percent' as AlarmType, label: 'درصد', icon: Percent },
                { id: 'trendline' as AlarmType, label: 'ترندلاین', icon: TrendingUp },
                { id: 'indicator' as AlarmType, label: 'اندیکاتور', icon: Activity },
                { id: 'volume' as AlarmType, label: 'اسپایک حجم', icon: BarChart3 },
                { id: 'combo' as AlarmType, label: 'ترکیبی', icon: Layers },
              ].map((t) => {
                const Icon = t.icon;
                const active = type === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setType(t.id)}
                    className={`flex min-h-[42px] items-center justify-center gap-1 rounded-lg px-2 text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      active
                        ? 'bg-white dark:bg-[#1E2534] text-slate-900 dark:text-slate-50 shadow-sm'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5 shrink-0" />
                    {t.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Direction Selector (hidden for volume & combo) */}
          {type !== 'volume' && type !== 'combo' && (
            <div>
              <label className="mb-2 block text-xs font-medium text-slate-500 dark:text-slate-400">
                شرط عبور
              </label>
              <div className="grid grid-cols-3 gap-2">
                {[
                  { id: 'above' as AlarmDirection, label: type === 'percent' ? 'رشد (+)' : 'عبور به بالا' },
                  { id: 'below' as AlarmDirection, label: type === 'percent' ? 'افت (-)' : 'عبور به پایین' },
                  { id: 'cross' as AlarmDirection, label: type === 'percent' ? 'هر دو جهت (±)' : 'عبور دوطرفه' },
                ].map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setDirection(d.id)}
                    className={`min-h-[42px] rounded-xl border text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                      direction === d.id
                        ? d.id === 'above'
                          ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                          : d.id === 'below'
                            ? 'border-rose-500 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                            : 'border-blue-500 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                        : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Mode-Specific Controls */}
          {type === 'price' && (
            <div className="space-y-4">
              <div>
                <label className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">
                  قیمت هدف ({selectedTicker?.quoteAsset || 'USDT / IRT'})
                </label>
                <input
                  type="number"
                  step="any"
                  dir="ltr"
                  value={targetPriceStr}
                  onChange={(e) => setTargetPriceStr(e.target.value)}
                  placeholder="مثلاً 95000"
                  className="w-full min-h-[48px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-4 font-mono text-base font-semibold text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none tabular-nums"
                />
                {selectedTicker && selectedTicker.price > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {[-5, -2, -1, 1, 2, 5].map((pct) => (
                      <button
                        key={pct}
                        type="button"
                        onClick={() => {
                          const v = selectedTicker.price * (1 + pct / 100);
                          setTargetPriceStr(String(Number(v.toPrecision(7))));
                          setDirection(pct >= 0 ? 'above' : 'below');
                        }}
                        className="rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-1 font-mono text-[11px] text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                      >
                        {pct > 0 ? `+${pct}%` : `${pct}%`}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {type === 'percent' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setPercentMode('from_reference')}
                  className={`min-h-[40px] rounded-xl border text-xs font-medium cursor-pointer ${
                    percentMode === 'from_reference'
                      ? 'border-blue-500 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  نسبت به قیمت مبنا
                </button>
                <button
                  type="button"
                  onClick={() => setPercentMode('ticker_24h')}
                  className={`min-h-[40px] rounded-xl border text-xs font-medium cursor-pointer ${
                    percentMode === 'ticker_24h'
                      ? 'border-blue-500 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  تغییر ۲۴ ساعته صرافی
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">
                    درصد تغییر (%)
                  </label>
                  <input
                    type="number"
                    step="0.1"
                    min="0.01"
                    dir="ltr"
                    value={percentStr}
                    onChange={(e) => setPercentStr(e.target.value)}
                    className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3.5 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none tabular-nums"
                  />
                </div>
                {percentMode === 'from_reference' && (
                  <div>
                    <label className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">
                      قیمت مبنا
                    </label>
                    <input
                      type="number"
                      step="any"
                      dir="ltr"
                      value={referencePriceStr}
                      onChange={(e) => setReferencePriceStr(e.target.value)}
                      className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3.5 font-mono text-sm text-slate-900 dark:text-slate-100 focus:border-blue-500 focus:outline-none tabular-nums"
                    />
                  </div>
                )}
              </div>

              {percentMode === 'from_reference' && upPreview !== null && downPreview !== null && (
                <div className="flex flex-wrap items-center gap-x-5 gap-y-1 rounded-xl bg-slate-50 dark:bg-[#0B0E14] px-4 py-2.5 text-xs text-slate-600 dark:text-slate-300">
                  {(direction === 'above' || direction === 'cross') && (
                    <span>
                      هدف رشد (+{pctNum}%):{' '}
                      <strong className="font-mono text-emerald-600 dark:text-emerald-400 tabular-nums">
                        {formatPrice(upPreview, persianDigits)}
                      </strong>
                    </span>
                  )}
                  {(direction === 'below' || direction === 'cross') && (
                    <span>
                      هدف افت (-{pctNum}%):{' '}
                      <strong className="font-mono text-rose-600 dark:text-rose-400 tabular-nums">
                        {formatPrice(downPreview, persianDigits)}
                      </strong>
                    </span>
                  )}
                </div>
              )}
            </div>
          )}

          {type === 'trendline' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  دو نقطه روی نمودار لمس کنید تا خط روند رسم و به آینده امتداد یابد.
                </span>
                <select
                  value={timeframe}
                  onChange={(e) => {
                    setTimeframe(e.target.value as Timeframe);
                    setP1(null);
                    setP2(null);
                  }}
                  className="min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-2.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                >
                  {TIMEFRAMES.map((tf) => (
                    <option key={tf} value={tf}>
                      {TIMEFRAME_LABELS[tf]}
                    </option>
                  ))}
                </select>
              </div>

              {!selectedTicker ? (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 py-10 text-center text-xs text-slate-500">
                  ابتدا یک جفت‌ارز در بالا جستجو و انتخاب کنید.
                </div>
              ) : loadingCandles ? (
                <div className="flex h-[240px] items-center justify-center rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0E14]">
                  <Loader2 className="h-5 w-5 animate-spin text-blue-500" />
                </div>
              ) : candleError ? (
                <div className="rounded-xl border border-rose-500/20 bg-rose-500/5 px-4 py-6 text-center text-xs text-rose-600 dark:text-rose-400">
                  {candleError}
                </div>
              ) : (
                <TrendlineChart
                  candles={candles}
                  timeframe={timeframe}
                  height={250}
                  drawMode
                  p1={p1}
                  p2={p2}
                  onChangeTrendline={(np1, np2) => {
                    setP1(np1);
                    setP2(np2);
                  }}
                  persianDigits={persianDigits}
                  theme={theme}
                />
              )}

              {trendlineNow !== null && (
                <div className="flex items-center justify-between rounded-xl bg-blue-500/10 px-4 py-2.5 text-xs text-blue-700 dark:text-blue-300">
                  <span>سطح فعلی ترندلاین در لحظه</span>
                  <strong className="font-mono text-sm tabular-nums">
                    {formatPrice(trendlineNow, persianDigits)}
                  </strong>
                </div>
              )}
            </div>
          )}

          {type === 'indicator' && (
            <div className="space-y-4">
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {INDICATOR_OPTIONS.map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setIndicator(opt.id)}
                    className={`rounded-xl border px-3 py-2.5 text-right transition-colors cursor-pointer ${
                      indicator === opt.id
                        ? 'border-blue-500 bg-blue-500/10'
                        : 'border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <div className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                      {opt.label}
                    </div>
                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                      {opt.desc}
                    </div>
                  </button>
                ))}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 rounded-xl bg-slate-50 dark:bg-[#0B0E14] p-3.5">
                {(indicator === 'ema' || indicator === 'sma' || indicator === 'rsi' || indicator === 'bbands') && (
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                      دوره (Period)
                    </label>
                    <input
                      type="number"
                      min={2}
                      max={150}
                      dir="ltr"
                      value={params.period ?? (indicator === 'rsi' ? 14 : 20)}
                      onChange={(e) => setParams({ ...params, period: Number(e.target.value) })}
                      className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-3 font-mono text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>
                )}

                {indicator === 'rsi' && (
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                      سطح RSI (مثلاً 30 یا 70)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={99}
                      dir="ltr"
                      value={params.level ?? 70}
                      onChange={(e) => setParams({ ...params, level: Number(e.target.value) })}
                      className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-3 font-mono text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>
                )}

                {indicator === 'bbands' && (
                  <>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                        انحراف معیار
                      </label>
                      <input
                        type="number"
                        step="0.5"
                        min={1}
                        max={4}
                        dir="ltr"
                        value={params.stdDev ?? 2}
                        onChange={(e) => setParams({ ...params, stdDev: Number(e.target.value) })}
                        className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-3 font-mono text-sm text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                        باند هدف
                      </label>
                      <select
                        value={params.band ?? 'upper'}
                        onChange={(e) =>
                          setParams({ ...params, band: e.target.value as 'upper' | 'lower' | 'middle' })
                        }
                        className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-2.5 text-xs text-slate-900 dark:text-slate-100"
                      >
                        <option value="upper">باند بالا</option>
                        <option value="middle">خط میانی</option>
                        <option value="lower">باند پایین</option>
                      </select>
                    </div>
                  </>
                )}

                {(indicator === 'ma_cross' || indicator === 'macd') && (
                  <>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                        دوره سریع (Fast)
                      </label>
                      <input
                        type="number"
                        min={2}
                        max={100}
                        dir="ltr"
                        value={params.fastPeriod ?? (indicator === 'macd' ? 12 : 9)}
                        onChange={(e) => setParams({ ...params, fastPeriod: Number(e.target.value) })}
                        className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-3 font-mono text-sm text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                        دوره کند (Slow)
                      </label>
                      <input
                        type="number"
                        min={3}
                        max={150}
                        dir="ltr"
                        value={params.slowPeriod ?? (indicator === 'macd' ? 26 : 21)}
                        onChange={(e) => setParams({ ...params, slowPeriod: Number(e.target.value) })}
                        className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-3 font-mono text-sm text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </>
                )}

                {indicator === 'ma_cross' && (
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                      نوع میانگین
                    </label>
                    <select
                      value={params.maType ?? 'ema'}
                      onChange={(e) => setParams({ ...params, maType: e.target.value as 'ema' | 'sma' })}
                      className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-2.5 text-xs text-slate-900 dark:text-slate-100"
                    >
                      <option value="ema">EMA</option>
                      <option value="sma">SMA</option>
                    </select>
                  </div>
                )}

                {indicator === 'macd' && (
                  <div>
                    <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                      سیگنال
                    </label>
                    <input
                      type="number"
                      min={2}
                      max={50}
                      dir="ltr"
                      value={params.signalPeriod ?? 9}
                      onChange={(e) => setParams({ ...params, signalPeriod: Number(e.target.value) })}
                      className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-3 font-mono text-sm text-slate-900 dark:text-slate-100"
                    />
                  </div>
                )}
              </div>
            </div>
          )}

          {type === 'volume' && (
            <div className="space-y-4 rounded-xl bg-slate-50 dark:bg-[#0B0E14] p-4">
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                وقتی حجم کندل جاری یا کندل بسته‌شده به ضریب مشخصی از میانگین حجم کندل‌های قبل برسد، هشدار صادر می‌شود.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                    تعداد کندل میانگین
                  </label>
                  <input
                    type="number"
                    min={3}
                    max={120}
                    dir="ltr"
                    value={volumeParams.lookback}
                    onChange={(e) =>
                      setVolumeParams({ ...volumeParams, lookback: Number(e.target.value) || 20 })
                    }
                    className="w-full min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-3 font-mono text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                    ضریب اسپایک حجم (×)
                  </label>
                  <input
                    type="number"
                    step="0.25"
                    min={1.1}
                    max={50}
                    dir="ltr"
                    value={volumeParams.multiplier}
                    onChange={(e) =>
                      setVolumeParams({ ...volumeParams, multiplier: Number(e.target.value) || 2.5 })
                    }
                    className="w-full min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-3 font-mono text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] text-slate-500 dark:text-slate-400">
                    جهت کندل
                  </label>
                  <select
                    value={volumeParams.candleFilter}
                    onChange={(e) =>
                      setVolumeParams({
                        ...volumeParams,
                        candleFilter: e.target.value as VolumeCandleFilter,
                      })
                    }
                    className="w-full min-h-[42px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-2.5 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="any">همه کندل‌ها</option>
                    <option value="bullish">فقط کندل صعودی (سبز)</option>
                    <option value="bearish">فقط کندل نزولی (قرمز)</option>
                  </select>
                </div>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[1.5, 2, 2.5, 3, 5].map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setVolumeParams({ ...volumeParams, multiplier: m })}
                    className={`rounded-lg border px-2.5 py-1 font-mono text-[11px] cursor-pointer ${
                      volumeParams.multiplier === m
                        ? 'border-blue-500 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {m}×
                  </button>
                ))}
              </div>
            </div>
          )}

          {type === 'combo' && (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="inline-flex rounded-xl bg-slate-100 dark:bg-[#0B0E14] p-1">
                  <button
                    type="button"
                    onClick={() => setComboLogic('AND')}
                    className={`min-h-[34px] rounded-lg px-3 text-xs font-medium cursor-pointer ${
                      comboLogic === 'AND'
                        ? 'bg-white dark:bg-[#1E2534] text-slate-900 dark:text-slate-50 shadow-sm'
                        : 'text-slate-500'
                    }`}
                  >
                    همه شروط (AND)
                  </button>
                  <button
                    type="button"
                    onClick={() => setComboLogic('OR')}
                    className={`min-h-[34px] rounded-lg px-3 text-xs font-medium cursor-pointer ${
                      comboLogic === 'OR'
                        ? 'bg-white dark:bg-[#1E2534] text-slate-900 dark:text-slate-50 shadow-sm'
                        : 'text-slate-500'
                    }`}
                  >
                    حداقل یکی (OR)
                  </button>
                </div>

                {conditions.length < 4 && (
                  <button
                    type="button"
                    onClick={() =>
                      setConditions((prev) => [...prev, makeSubCondition(selectedTicker?.price)])
                    }
                    className="inline-flex min-h-[36px] items-center gap-1 rounded-xl border border-slate-200 dark:border-slate-700 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    افزودن شرط
                  </button>
                )}
              </div>

              <div className="space-y-2.5">
                {conditions.map((cond, idx) => (
                  <div
                    key={cond.id}
                    className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0E14]/70 p-3 space-y-2.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                        شرط {idx + 1}
                      </span>
                      <div className="flex items-center gap-1.5">
                        <select
                          value={cond.type}
                          onChange={(e) => {
                            const nextType = e.target.value as SubCondition['type'];
                            updateCond(cond.id, {
                              type: nextType,
                              targetPrice: nextType === 'price' ? selectedTicker?.price || 0 : cond.targetPrice,
                              indicator: nextType === 'indicator' ? 'rsi' : cond.indicator,
                              indicatorParams:
                                nextType === 'indicator'
                                  ? { period: 14, level: 55 }
                                  : cond.indicatorParams,
                              volumeParams:
                                nextType === 'volume'
                                  ? { lookback: 20, multiplier: 2, candleFilter: 'any' }
                                  : cond.volumeParams,
                            });
                          }}
                          className="min-h-[34px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-2 text-xs text-slate-900 dark:text-slate-100"
                        >
                          <option value="price">قیمت</option>
                          <option value="indicator">اندیکاتور</option>
                          <option value="volume">اسپایک حجم</option>
                          <option value="percent">درصد تغییر</option>
                        </select>
                        {conditions.length > 2 && (
                          <button
                            type="button"
                            onClick={() =>
                              setConditions((prev) => prev.filter((item) => item.id !== cond.id))
                            }
                            aria-label="حذف شرط"
                            className="flex min-h-[34px] min-w-[34px] items-center justify-center rounded-lg text-slate-400 hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {cond.type === 'price' && (
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={cond.direction}
                          onChange={(e) =>
                            updateCond(cond.id, { direction: e.target.value as AlarmDirection })
                          }
                          className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-2 text-xs"
                        >
                          <option value="above">بزرگ‌تر یا مساوی</option>
                          <option value="below">کوچک‌تر یا مساوی</option>
                        </select>
                        <input
                          type="number"
                          step="any"
                          dir="ltr"
                          value={cond.targetPrice ?? ''}
                          onChange={(e) =>
                            updateCond(cond.id, { targetPrice: Number(e.target.value) })
                          }
                          placeholder="قیمت"
                          className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-2.5 font-mono text-xs"
                        />
                      </div>
                    )}

                    {cond.type === 'percent' && (
                      <div className="grid grid-cols-2 gap-2">
                        <select
                          value={cond.direction}
                          onChange={(e) =>
                            updateCond(cond.id, { direction: e.target.value as AlarmDirection })
                          }
                          className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-2 text-xs"
                        >
                          <option value="above">رشد حداقل (+)</option>
                          <option value="below">افت حداقل (-)</option>
                        </select>
                        <input
                          type="number"
                          step="0.5"
                          min={0.1}
                          dir="ltr"
                          value={cond.percentChange ?? 3}
                          onChange={(e) =>
                            updateCond(cond.id, {
                              percentChange: Number(e.target.value),
                              percentMode: 'ticker_24h',
                            })
                          }
                          placeholder="درصد"
                          className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-2.5 font-mono text-xs"
                        />
                      </div>
                    )}

                    {cond.type === 'volume' && (
                      <div className="grid grid-cols-3 gap-2">
                        <input
                          type="number"
                          step="0.25"
                          min={1.1}
                          dir="ltr"
                          value={cond.volumeParams?.multiplier ?? 2}
                          onChange={(e) =>
                            updateCond(cond.id, {
                              volumeParams: {
                                lookback: cond.volumeParams?.lookback ?? 20,
                                multiplier: Number(e.target.value) || 2,
                                candleFilter: cond.volumeParams?.candleFilter ?? 'any',
                              },
                            })
                          }
                          placeholder="ضریب ×"
                          className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-2 font-mono text-xs"
                        />
                        <input
                          type="number"
                          min={3}
                          max={100}
                          dir="ltr"
                          value={cond.volumeParams?.lookback ?? 20}
                          onChange={(e) =>
                            updateCond(cond.id, {
                              volumeParams: {
                                lookback: Number(e.target.value) || 20,
                                multiplier: cond.volumeParams?.multiplier ?? 2,
                                candleFilter: cond.volumeParams?.candleFilter ?? 'any',
                              },
                            })
                          }
                          placeholder="کندل"
                          className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-2 font-mono text-xs"
                        />
                        <select
                          value={cond.volumeParams?.candleFilter ?? 'any'}
                          onChange={(e) =>
                            updateCond(cond.id, {
                              volumeParams: {
                                lookback: cond.volumeParams?.lookback ?? 20,
                                multiplier: cond.volumeParams?.multiplier ?? 2,
                                candleFilter: e.target.value as VolumeCandleFilter,
                              },
                            })
                          }
                          className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-2 text-xs"
                        >
                          <option value="any">همه</option>
                          <option value="bullish">صعودی</option>
                          <option value="bearish">نزولی</option>
                        </select>
                      </div>
                    )}

                    {cond.type === 'indicator' && (
                      <div className="grid grid-cols-3 gap-2">
                        <select
                          value={cond.indicator ?? 'rsi'}
                          onChange={(e) =>
                            updateCond(cond.id, { indicator: e.target.value as IndicatorKind })
                          }
                          className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-2 text-xs font-mono"
                        >
                          <option value="rsi">RSI</option>
                          <option value="ema">EMA</option>
                          <option value="sma">SMA</option>
                          <option value="macd">MACD</option>
                          <option value="ma_cross">MA Cross</option>
                          <option value="bbands">Bollinger</option>
                        </select>
                        <select
                          value={cond.direction}
                          onChange={(e) =>
                            updateCond(cond.id, { direction: e.target.value as AlarmDirection })
                          }
                          className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-2 text-xs"
                        >
                          <option value="above">بالای / صعودی</option>
                          <option value="below">پایین / نزولی</option>
                        </select>
                        <input
                          type="number"
                          dir="ltr"
                          value={
                            cond.indicator === 'rsi'
                              ? cond.indicatorParams?.level ?? 55
                              : cond.indicatorParams?.period ?? 20
                          }
                          onChange={(e) => {
                            const val = Number(e.target.value);
                            updateCond(cond.id, {
                              indicatorParams:
                                cond.indicator === 'rsi'
                                  ? { ...(cond.indicatorParams ?? {}), period: 14, level: val }
                                  : { ...(cond.indicatorParams ?? {}), period: val },
                            });
                          }}
                          placeholder={cond.indicator === 'rsi' ? 'سطح' : 'دوره'}
                          className="min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-2 font-mono text-xs"
                        />
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Candle Close Breakout & Timeframe */}
          {type !== 'percent' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0E14]/70 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <div className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    هشدار فقط پس از بسته شدن کندل (شکست معتبر)
                  </div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    جلوگیری از هشدارهای کاذب شادو و فیک‌بریک‌اوت
                  </div>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={candleClose}
                  onClick={() => setCandleClose((v) => !v)}
                  className={`relative h-7 w-12 shrink-0 rounded-full transition-colors cursor-pointer ${
                    candleClose ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`absolute top-1 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                      candleClose ? 'left-1' : 'right-1'
                    }`}
                  />
                </button>
              </div>

              {(candleClose ||
                type === 'indicator' ||
                type === 'trendline' ||
                type === 'volume' ||
                type === 'combo') && (
                <div>
                  <label className="mb-1.5 block text-xs text-slate-500 dark:text-slate-400">
                    تایم‌فریم کندل
                  </label>
                  <div className="flex flex-wrap gap-1.5">
                    {TIMEFRAMES.map((tf) => (
                      <button
                        key={tf}
                        type="button"
                        onClick={() => setTimeframe(tf)}
                        className={`min-h-[34px] rounded-lg px-2.5 font-mono text-xs font-medium cursor-pointer ${
                          timeframe === tf
                            ? 'bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900'
                            : 'border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {tf}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* Extra options: Sound, Repeat, Note */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">
                صدای هشدار
              </label>
              <div className="flex gap-2">
                <select
                  value={sound}
                  onChange={(e) => setSound(e.target.value as AlertSoundId)}
                  className="flex-1 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 text-xs text-slate-900 dark:text-slate-100"
                >
                  {ALERT_SOUNDS.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={() => playAlertSound(sound)}
                  className="min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                >
                  پخش تست
                </button>
              </div>
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">
                تکرار هشدار
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setRepeat(false)}
                  className={`min-h-[42px] rounded-xl border text-xs font-medium cursor-pointer ${
                    !repeat
                      ? 'border-blue-500 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  یک‌بار
                </button>
                <button
                  type="button"
                  onClick={() => setRepeat(true)}
                  className={`min-h-[42px] rounded-xl border text-xs font-medium cursor-pointer ${
                    repeat
                      ? 'border-blue-500 bg-blue-500/10 text-blue-700 dark:text-blue-300'
                      : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  تکرارشونده
                </button>
              </div>
            </div>
          </div>

          {repeat && (
            <div>
              <label className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">
                فاصله حداقل بین دو هشدار تکراری (دقیقه)
              </label>
              <input
                type="number"
                min={1}
                max={1440}
                dir="ltr"
                value={cooldownMinutes}
                onChange={(e) => setCooldownMinutes(Number(e.target.value))}
                className="w-full sm:w-40 min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 font-mono text-sm text-slate-900 dark:text-slate-100"
              />
            </div>
          )}

          <div>
            <label className="mb-1.5 block text-xs font-medium text-slate-500 dark:text-slate-400">
              یادداشت اختیاری
            </label>
            <input
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="مثلاً: مقاومت مهم روزانه — بررسی حجم قبل از ورود"
              className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
            />
          </div>

          {formError && (
            <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-2.5 text-xs text-rose-600 dark:text-rose-400">
              {formError}
            </div>
          )}

          {/* Footer Buttons */}
          <div className="flex items-center gap-2.5 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[46px] flex-1 sm:flex-none sm:min-w-[110px] rounded-xl border border-slate-200 dark:border-slate-700 px-5 text-sm font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
            >
              انصراف
            </button>
            <button
              type="submit"
              className="min-h-[46px] flex-1 rounded-xl bg-blue-600 px-6 text-sm font-medium text-white hover:bg-blue-500 active:scale-[0.99] transition-all cursor-pointer"
            >
              {editingAlarm ? 'ذخیره تغییرات' : 'ثبت آلارم'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};

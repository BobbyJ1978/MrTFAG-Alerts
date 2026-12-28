import React, { useMemo, useState } from 'react';
import {
  Bell,
  CandlestickChart,
  Edit3,
  Pause,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
  Trash2,
  AlertCircle,
  Clock,
} from 'lucide-react';
import {
  describeAlarmCondition,
  formatPrice,
  formatTimeAgo,
  toPersianDigits,
} from '../lib/format.ts';
import type { Alarm, AlertEvent } from '../types.ts';

interface AlarmsViewProps {
  alarms: Alarm[];
  history: AlertEvent[];
  checking: boolean;
  lastGlobalCheck: number | null;
  persianDigits: boolean;
  onRefreshNow: () => void;
  onCreateAlarm: () => void;
  onEditAlarm: (alarm: Alarm) => void;
  onDeleteAlarm: (id: string) => void;
  onToggleAlarm: (id: string) => void;
  onResetAlarm: (id: string) => void;
  onSnoozeAlarm: (id: string, minutes: number) => void;
  onOpenChart: (alarm: Alarm) => void;
  onClearHistory: () => void;
}

type FilterId = 'all' | 'active' | 'triggered' | 'paused';

export const AlarmsView: React.FC<AlarmsViewProps> = ({
  alarms,
  history,
  checking,
  lastGlobalCheck,
  persianDigits,
  onRefreshNow,
  onCreateAlarm,
  onEditAlarm,
  onDeleteAlarm,
  onToggleAlarm,
  onResetAlarm,
  onSnoozeAlarm,
  onOpenChart,
  onClearHistory,
}) => {
  const [filter, setFilter] = useState<FilterId>('all');
  const [searchText, setSearchText] = useState('');

  const counts = useMemo(() => {
    const active = alarms.filter((a) => a.enabled && !a.triggered).length;
    const triggered = alarms.filter((a) => a.triggered).length;
    const paused = alarms.filter((a) => !a.enabled).length;
    return { all: alarms.length, active, triggered, paused };
  }, [alarms]);

  const filtered = useMemo(() => {
    const q = searchText.trim().toLowerCase();
    return alarms
      .filter((a) => {
        if (filter === 'active') return a.enabled && !a.triggered;
        if (filter === 'triggered') return a.triggered;
        if (filter === 'paused') return !a.enabled;
        return true;
      })
      .filter((a) => {
        if (!q) return true;
        return (
          a.symbol.toLowerCase().includes(q) ||
          a.displaySymbol.toLowerCase().includes(q) ||
          a.exchangeName.toLowerCase().includes(q) ||
          (a.note ?? '').toLowerCase().includes(q)
        );
      })
      .sort((a, b) => {
        if (a.triggered !== b.triggered) return a.triggered ? -1 : 1;
        return b.updatedAt - a.updatedAt;
      });
  }, [alarms, filter, searchText]);

  const num = (v: number) => (persianDigits ? toPersianDigits(v) : String(v));

  return (
    <div className="space-y-6">
      {/* Top heading & refresh */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900 dark:text-slate-50">
            آلارم‌های من
          </h1>
          <p className="mt-1 text-xs md:text-sm text-slate-500 dark:text-slate-400">
            {lastGlobalCheck
              ? `آخرین بررسی: ${formatTimeAgo(lastGlobalCheck, persianDigits)}`
              : 'پایش زنده قیمت، شکست کندل، ترندلاین و اندیکاتورها'}
          </p>
        </div>

        <button
          type="button"
          onClick={onRefreshNow}
          disabled={checking || alarms.length === 0}
          className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] px-3.5 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} />
          بررسی لحظه‌ای
        </button>
      </div>

      {/* Compact Metric Strip */}
      <div className="grid grid-cols-3 gap-3">
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">فعال</div>
          <div className="mt-1 font-mono text-2xl font-bold text-emerald-600 dark:text-emerald-400 tabular-nums">
            {num(counts.active)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">هشدار داده</div>
          <div className="mt-1 font-mono text-2xl font-bold text-rose-600 dark:text-rose-400 tabular-nums">
            {num(counts.triggered)}
          </div>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] p-4">
          <div className="text-xs text-slate-500 dark:text-slate-400">متوقف</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-700 dark:text-slate-300 tabular-nums">
            {num(counts.paused)}
          </div>
        </div>
      </div>

      {/* Main Split on Desktop: Alarms List + Recent History */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-8 space-y-4">
          {/* Filters & quick search */}
          {alarms.length > 0 && (
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-center gap-1 rounded-xl bg-slate-200/60 dark:bg-[#131823] p-1 overflow-x-auto">
                {(
                  [
                    { id: 'all', label: `همه (${num(counts.all)})` },
                    { id: 'active', label: `فعال (${num(counts.active)})` },
                    { id: 'triggered', label: `هشدار داده (${num(counts.triggered)})` },
                    { id: 'paused', label: `متوقف (${num(counts.paused)})` },
                  ] as Array<{ id: FilterId; label: string }>
                ).map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setFilter(tab.id)}
                    className={`min-h-[34px] rounded-lg px-3 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      filter === tab.id
                        ? 'bg-white dark:bg-[#1E2534] text-slate-900 dark:text-slate-50 shadow-sm'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <input
                type="text"
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                placeholder="فیلتر در لیست آلارم‌ها..."
                className="min-h-[40px] w-full sm:w-52 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] px-3 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none"
              />
            </div>
          )}

          {/* Empty state */}
          {alarms.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-800 bg-white/70 dark:bg-[#131823]/70 px-6 py-14 text-center">
              <Bell className="mx-auto h-9 w-9 text-slate-400" />
              <h2 className="mt-3 text-base font-semibold text-slate-900 dark:text-slate-100">
                هنوز آلارمی ثبت نکرده‌اید
              </h2>
              <p className="mx-auto mt-1.5 max-w-md text-sm leading-relaxed text-slate-500 dark:text-slate-400">
                صرافی مورد نظر (توبیت، بیت‌یونیکس، ال‌بنک، تبدیل، نوبیتکس، بیت۲۴ یا صرافی دلخواه) را انتخاب کنید و اولین هشدار قیمتی، شکست کندل، ترندلاین یا اندیکاتور خود را بسازید.
              </p>
              <button
                type="button"
                onClick={onCreateAlarm}
                className="mt-5 inline-flex min-h-[46px] items-center gap-2 rounded-xl bg-blue-600 px-6 text-sm font-medium text-white hover:bg-blue-500 transition-colors cursor-pointer"
              >
                <Plus className="h-4 w-4" />
                ثبت اولین آلارم
              </button>
            </div>
          ) : filtered.length === 0 ? (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] px-6 py-10 text-center text-sm text-slate-500 dark:text-slate-400">
              آلارمی در این فیلتر پیدا نشد.
            </div>
          ) : (
            <div className="space-y-3">
              {filtered.map((alarm) => {
                const current = alarm.lastPrice ?? null;
                const target = alarm.lastTargetValue ?? alarm.targetPrice ?? null;
                const distPct =
                  current !== null &&
                  target !== null &&
                  current > 0 &&
                  alarm.type !== 'indicator' &&
                  alarm.type !== 'volume' &&
                  alarm.type !== 'combo'
                    ? ((target - current) / current) * 100
                    : null;
                const isSnoozed = alarm.snoozedUntil && alarm.snoozedUntil > Date.now();
                const statusLabel = alarm.triggered
                  ? 'هشدار داده'
                  : isSnoozed
                    ? 'در حالت Snooze'
                    : alarm.enabled
                      ? 'فعال'
                      : 'متوقف';

                return (
                  <article
                    key={alarm.id}
                    className={`rounded-2xl border bg-white dark:bg-[#131823] p-4 transition-colors ${
                      alarm.triggered
                        ? 'border-rose-500/40 dark:border-rose-500/35'
                        : 'border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex items-baseline gap-2.5 flex-wrap">
                          <h3 className="font-mono text-base font-bold text-slate-900 dark:text-slate-50">
                            {alarm.displaySymbol}
                          </h3>
                          <span
                            className={`text-xs font-medium ${
                              alarm.triggered
                                ? 'text-rose-600 dark:text-rose-400'
                                : alarm.enabled
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-slate-500 dark:text-slate-400'
                            }`}
                          >
                            {statusLabel}
                          </span>
                        </div>

                        {/* Unboxed quiet metadata separated by · */}
                        <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-slate-500 dark:text-slate-400">
                          <span>{alarm.exchangeName}</span>
                          <span aria-hidden="true">·</span>
                          <span>{describeAlarmCondition(alarm, persianDigits)}</span>
                          {alarm.repeat && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span>تکرارشونده</span>
                            </>
                          )}
                        </div>
                      </div>

                      {/* Right numeric column */}
                      <div className="text-left shrink-0">
                        <div className="font-mono text-base font-semibold text-slate-900 dark:text-slate-50 tabular-nums">
                          {formatPrice(current, persianDigits)}
                        </div>
                        {distPct !== null && Number.isFinite(distPct) && (
                          <div
                            className={`mt-0.5 font-mono text-xs tabular-nums ${
                              distPct >= 0
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {distPct >= 0 ? '+' : ''}
                            {persianDigits ? toPersianDigits(distPct.toFixed(2)) : distPct.toFixed(2)}% تا هدف
                          </div>
                        )}
                        {alarm.type === 'indicator' && alarm.lastIndicatorValue !== undefined && (
                          <div className="mt-0.5 font-mono text-xs text-blue-600 dark:text-blue-400 tabular-nums">
                            مقدار فعلی: {formatPrice(alarm.lastIndicatorValue, persianDigits)}
                          </div>
                        )}
                        {alarm.type === 'volume' && alarm.lastIndicatorValue !== undefined && (
                          <div className="mt-0.5 font-mono text-xs text-blue-600 dark:text-blue-400 tabular-nums">
                            نسبت حجم: {persianDigits ? toPersianDigits(alarm.lastIndicatorValue.toFixed(2)) : alarm.lastIndicatorValue.toFixed(2)}×
                          </div>
                        )}
                        {alarm.type === 'combo' && alarm.lastIndicatorValue !== undefined && (
                          <div className="mt-0.5 font-mono text-xs text-blue-600 dark:text-blue-400 tabular-nums">
                            شروط برقرار:{' '}
                            {num(Math.round(alarm.lastIndicatorValue))}/
                            {num(Math.round(alarm.lastTargetValue ?? alarm.conditions?.length ?? 0))}
                          </div>
                        )}
                      </div>
                    </div>

                    {alarm.note && (
                      <p className="mt-2.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                        {alarm.note}
                      </p>
                    )}

                    {alarm.triggered && alarm.triggeredMessage && (
                      <div className="mt-2.5 rounded-xl bg-rose-500/10 px-3 py-2 text-xs text-rose-700 dark:text-rose-300">
                        {alarm.triggeredMessage}
                        {alarm.triggeredAt ? ` · ${formatTimeAgo(alarm.triggeredAt, persianDigits)}` : ''}
                      </div>
                    )}

                    {alarm.lastError && !alarm.triggered && (
                      <div className="mt-2.5 flex items-start gap-1.5 rounded-xl bg-amber-500/10 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>{alarm.lastError}</span>
                      </div>
                    )}

                    {/* Actions toolbar */}
                    <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800/70 pt-2.5">
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onToggleAlarm(alarm.id)}
                          className="inline-flex min-h-[38px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          {alarm.enabled ? (
                            <>
                              <Pause className="h-3.5 w-3.5" />
                              توقف
                            </>
                          ) : (
                            <>
                              <Play className="h-3.5 w-3.5" />
                              فعال‌سازی
                            </>
                          )}
                        </button>

                        {alarm.triggered && (
                          <button
                            type="button"
                            onClick={() => onResetAlarm(alarm.id)}
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-500/10 cursor-pointer"
                          >
                            <RotateCcw className="h-3.5 w-3.5" />
                            بازنشانی
                          </button>
                        )}

                        {!alarm.triggered && alarm.enabled && (
                          <button
                            type="button"
                            onClick={() => onSnoozeAlarm(alarm.id, 15)}
                            className="inline-flex min-h-[38px] items-center gap-1 rounded-lg px-2.5 text-xs font-medium text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                          >
                            <Clock className="h-3.5 w-3.5" />
                            ۱۵ دقیقه سکوت
                          </button>
                        )}
                      </div>

                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => onOpenChart(alarm)}
                          aria-label="باز کردن نمودار"
                          className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
                        >
                          <CandlestickChart className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onEditAlarm(alarm)}
                          aria-label="ویرایش آلارم"
                          className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-slate-800 dark:hover:text-slate-100 cursor-pointer"
                        >
                          <Edit3 className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => onDeleteAlarm(alarm.id)}
                          aria-label="حذف آلارم"
                          className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-slate-500 hover:bg-rose-500/10 hover:text-rose-600 dark:hover:text-rose-400 cursor-pointer"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </div>

        {/* Right / Secondary Column: Trigger History */}
        <aside className="lg:col-span-4 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] p-4">
          <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-100 dark:border-slate-800">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              تاریخچه هشدارها
            </h2>
            {history.length > 0 && (
              <button
                type="button"
                onClick={onClearHistory}
                className="text-xs text-slate-500 hover:text-rose-500 cursor-pointer"
              >
                پاکسازی
              </button>
            )}
          </div>

          {history.length === 0 ? (
            <p className="py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              وقتی آلارمی فعال شود، جزئیات آن اینجا ثبت خواهد شد.
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
              {history.slice(0, 12).map((ev) => (
                <div key={ev.id} className="py-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-mono text-xs font-bold text-slate-900 dark:text-slate-100">
                      {ev.displaySymbol}
                    </span>
                    <span className="font-mono text-xs text-slate-700 dark:text-slate-300 tabular-nums">
                      {formatPrice(ev.price, persianDigits)}
                    </span>
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-400">
                    {ev.message}
                  </p>
                  <div className="mt-1 text-[11px] text-slate-400">
                    {ev.exchangeName} · {formatTimeAgo(ev.timestamp, persianDigits)}
                  </div>
                </div>
              ))}
            </div>
          )}
        </aside>
      </div>
    </div>
  );
};

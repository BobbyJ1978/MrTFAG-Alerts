import React, { useState } from 'react';
import {
  CheckCircle2,
  Edit3,
  Loader2,
  Plus,
  Trash2,
  X,
  XCircle,
  Zap,
} from 'lucide-react';
import { testExchangeConnection } from '../lib/api.ts';
import { formatTimeAgo, toPersianDigits } from '../lib/format.ts';
import type { ExchangeConfig } from '../types.ts';

interface ExchangesViewProps {
  exchanges: ExchangeConfig[];
  persianDigits: boolean;
  onSaveExchange: (ex: ExchangeConfig) => void;
  onDeleteExchange: (id: string) => void;
  onUpdateExchangeStatus: (id: string, patch: Partial<ExchangeConfig>) => void;
}

export const ExchangesView: React.FC<ExchangesViewProps> = ({
  exchanges,
  persianDigits,
  onSaveExchange,
  onDeleteExchange,
  onUpdateExchangeStatus,
}) => {
  const [testingId, setTestingId] = useState<string | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ExchangeConfig | null>(null);

  // Modal form fields
  const [name, setName] = useState('');
  const [englishName, setEnglishName] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [marketType, setMarketType] = useState<'spot' | 'futures'>('spot');
  const [apiHeaderName, setApiHeaderName] = useState('');
  const [apiHeaderValue, setApiHeaderValue] = useState('');
  const [tickerUrl, setTickerUrl] = useState('');
  const [klineUrl, setKlineUrl] = useState('');
  const [listPath, setListPath] = useState('');
  const [symbolKey, setSymbolKey] = useState('symbol');
  const [priceKey, setPriceKey] = useState('lastPrice');
  const [changeKey, setChangeKey] = useState('priceChangePercent');
  const [formError, setFormError] = useState<string | null>(null);

  const openAddCustom = () => {
    setEditing(null);
    setName('');
    setEnglishName('');
    setBaseUrl('');
    setMarketType('spot');
    setApiHeaderName('');
    setApiHeaderValue('');
    setTickerUrl('');
    setKlineUrl('');
    setListPath('');
    setSymbolKey('symbol');
    setPriceKey('lastPrice');
    setChangeKey('priceChangePercent');
    setFormError(null);
    setModalOpen(true);
  };

  const openEdit = (ex: ExchangeConfig) => {
    setEditing(ex);
    setName(ex.name);
    setEnglishName(ex.englishName);
    setBaseUrl(ex.baseUrl);
    setMarketType(ex.marketType ?? 'spot');
    setApiHeaderName(ex.apiHeaderName ?? '');
    setApiHeaderValue(ex.apiHeaderValue ?? '');
    setTickerUrl(ex.custom?.tickerUrl ?? '');
    setKlineUrl(ex.custom?.klineUrl ?? '');
    setListPath(ex.custom?.listPath ?? '');
    setSymbolKey(ex.custom?.symbolKey ?? 'symbol');
    setPriceKey(ex.custom?.priceKey ?? 'lastPrice');
    setChangeKey(ex.custom?.changeKey ?? 'priceChangePercent');
    setFormError(null);
    setModalOpen(true);
  };

  const handleTest = async (ex: ExchangeConfig) => {
    setTestingId(ex.id);
    try {
      const res = await testExchangeConnection(ex);
      onUpdateExchangeStatus(ex.id, {
        lastTestedAt: Date.now(),
        lastLatencyMs: res.latencyMs,
        lastStatus: res.ok ? 'ok' : 'error',
        lastError: res.ok ? undefined : res.error || 'اتصال برقرار نشد.',
        lastMarketCount: res.marketCount,
      });
    } catch {
      onUpdateExchangeStatus(ex.id, {
        lastTestedAt: Date.now(),
        lastStatus: 'error',
        lastError: 'خطا در برقراری ارتباط با سرور برنامه.',
      });
    } finally {
      setTestingId(null);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const isCustom = !editing || !editing.isBuiltIn;

    if (!name.trim()) {
      setFormError('نام فارسی صرافی را وارد کنید.');
      return;
    }

    if (isCustom && !tickerUrl.trim().startsWith('http')) {
      setFormError('آدرس Ticker URL باید با https:// یا http:// شروع شود.');
      return;
    }

    const updated: ExchangeConfig = editing
      ? {
          ...editing,
          name: name.trim(),
          englishName: englishName.trim() || name.trim(),
          baseUrl: baseUrl.trim(),
          marketType,
          apiHeaderName: apiHeaderName.trim() || undefined,
          apiHeaderValue: apiHeaderValue.trim() || undefined,
          custom: editing.isBuiltIn
            ? undefined
            : {
                tickerUrl: tickerUrl.trim(),
                klineUrl: klineUrl.trim() || undefined,
                listPath: listPath.trim(),
                symbolKey: symbolKey.trim() || 'symbol',
                priceKey: priceKey.trim() || 'lastPrice',
                changeKey: changeKey.trim() || 'priceChangePercent',
              },
        }
      : {
          id: `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: name.trim(),
          englishName: englishName.trim() || name.trim(),
          kind: 'custom',
          isBuiltIn: false,
          enabled: true,
          baseUrl: baseUrl.trim(),
          apiHeaderName: apiHeaderName.trim() || undefined,
          apiHeaderValue: apiHeaderValue.trim() || undefined,
          custom: {
            tickerUrl: tickerUrl.trim(),
            klineUrl: klineUrl.trim() || undefined,
            listPath: listPath.trim(),
            symbolKey: symbolKey.trim() || 'symbol',
            priceKey: priceKey.trim() || 'lastPrice',
            changeKey: changeKey.trim() || 'priceChangePercent',
          },
        };

    onSaveExchange(updated);
    setModalOpen(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900 dark:text-slate-50">
            مدیریت صرافی‌ها
          </h1>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            تنظیم اتصال به ۶ صرافی پیش‌فرض یا افزودن صرافی جدید به‌صورت دستی با REST API.
          </p>
        </div>

        <button
          type="button"
          onClick={openAddCustom}
          className="inline-flex min-h-[42px] items-center gap-1.5 rounded-xl bg-blue-600 px-4 text-xs md:text-sm font-medium text-white hover:bg-blue-500 transition-colors whitespace-nowrap cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          افزودن صرافی دستی
        </button>
      </div>

      {/* Exchange Grid */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {exchanges.map((ex) => {
          const isTesting = testingId === ex.id;
          return (
            <article
              key={ex.id}
              className="flex flex-col justify-between rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] p-4"
            >
              <div>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900 dark:text-slate-50">
                      {ex.name}
                    </h2>
                    <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                      {ex.englishName} · {ex.isBuiltIn ? 'پیش‌فرض' : 'دستی'}
                      {ex.kind === 'toobit' || ex.kind === 'bitunix'
                        ? ` · ${ex.marketType === 'futures' ? 'فیوچرز' : 'اسپات'}`
                        : ''}
                    </div>
                  </div>

                  <button
                    type="button"
                    role="switch"
                    aria-checked={ex.enabled}
                    onClick={() => onUpdateExchangeStatus(ex.id, { enabled: !ex.enabled })}
                    className={`relative h-6 w-11 shrink-0 rounded-full transition-colors cursor-pointer ${
                      ex.enabled ? 'bg-blue-600' : 'bg-slate-300 dark:bg-slate-700'
                    }`}
                  >
                    <span
                      className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${
                        ex.enabled ? 'left-0.5' : 'right-0.5'
                      }`}
                    />
                  </button>
                </div>

                <div
                  dir="ltr"
                  className="mt-3 truncate rounded-lg bg-slate-50 dark:bg-[#0B0E14] px-2.5 py-1.5 font-mono text-[11px] text-slate-500 dark:text-slate-400"
                >
                  {ex.isBuiltIn ? ex.baseUrl : ex.custom?.tickerUrl}
                </div>

                {/* Test status feedback */}
                {ex.lastStatus === 'ok' && (
                  <div className="mt-3 flex items-start gap-1.5 text-xs text-emerald-600 dark:text-emerald-400">
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>
                      متصل · {persianDigits ? toPersianDigits(ex.lastMarketCount ?? 0) : ex.lastMarketCount ?? 0} بازار ·{' '}
                      {persianDigits ? toPersianDigits(ex.lastLatencyMs ?? 0) : ex.lastLatencyMs ?? 0}ms
                    </span>
                  </div>
                )}

                {ex.lastStatus === 'error' && (
                  <div className="mt-3 flex items-start gap-1.5 text-xs leading-relaxed text-rose-600 dark:text-rose-400">
                    <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    <span>{ex.lastError || 'خطا در اتصال'}</span>
                  </div>
                )}

                {ex.lastTestedAt && (
                  <div className="mt-1 text-[11px] text-slate-400">
                    آخرین تست: {formatTimeAgo(ex.lastTestedAt, persianDigits)}
                  </div>
                )}
              </div>

              <div className="mt-4 flex items-center justify-between gap-2 border-t border-slate-100 dark:border-slate-800/70 pt-3">
                <button
                  type="button"
                  onClick={() => handleTest(ex)}
                  disabled={isTesting}
                  className="inline-flex min-h-[38px] items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-3 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-50"
                >
                  {isTesting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Zap className="h-3.5 w-3.5" />
                  )}
                  تست اتصال
                </button>

                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={() => openEdit(ex)}
                    aria-label="ویرایش صرافی"
                    className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                  {!ex.isBuiltIn && (
                    <button
                      type="button"
                      onClick={() => onDeleteExchange(ex.id)}
                      aria-label="حذف صرافی"
                      className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-lg text-slate-500 hover:bg-rose-500/10 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  )}
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {/* Add / Edit Exchange Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/65 backdrop-blur-sm p-0 sm:p-4">
          <div className="flex max-h-[92dvh] w-full max-w-lg flex-col overflow-hidden rounded-t-3xl sm:rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131823] shadow-2xl animate-sheet-up">
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 px-5 py-4">
              <h2 className="text-base font-bold text-slate-900 dark:text-slate-50">
                {editing
                  ? `تنظیمات صرافی ${editing.name}`
                  : 'افزودن صرافی جدید به‌صورت دستی'}
              </h2>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="flex min-h-[40px] min-w-[40px] items-center justify-center rounded-xl text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                    نام فارسی
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="مثلاً بایننس"
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                    نام انگلیسی
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={englishName}
                    onChange={(e) => setEnglishName(e.target.value)}
                    placeholder="Binance"
                    className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 text-sm text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              {editing?.isBuiltIn ? (
                <>
                  <div>
                    <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                      آدرس پایه (Base URL یا آدرس پروکسی شخصی)
                    </label>
                    <input
                      type="url"
                      dir="ltr"
                      value={baseUrl}
                      onChange={(e) => setBaseUrl(e.target.value)}
                      className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 font-mono text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  {editing.kind === 'toobit' && (
                    <div>
                      <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                        نوع بازار پیش‌فرض
                      </label>
                      <select
                        value={marketType}
                        onChange={(e) => setMarketType(e.target.value as 'spot' | 'futures')}
                        className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 text-sm text-slate-900 dark:text-slate-100"
                      >
                        <option value="spot">اسپات (Spot)</option>
                        <option value="futures">فیوچرز (Futures)</option>
                      </select>
                    </div>
                  )}
                </>
              ) : (
                <>
                  <div>
                    <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                      آدرس API دریافت لیست قیمت‌ها (Ticker URL)
                    </label>
                    <input
                      type="url"
                      dir="ltr"
                      value={tickerUrl}
                      onChange={(e) => setTickerUrl(e.target.value)}
                      placeholder="https://api.binance.com/api/v3/ticker/24hr"
                      className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 font-mono text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                      آدرس API کندل‌ها (اختیاری — برای ترندلاین و اندیکاتور)
                    </label>
                    <input
                      type="url"
                      dir="ltr"
                      value={klineUrl}
                      onChange={(e) => setKlineUrl(e.target.value)}
                      placeholder="https://api.binance.com/api/v3/klines?symbol={SYMBOL}&interval={interval}&limit={limit}"
                      className="w-full min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 font-mono text-xs text-slate-900 dark:text-slate-100"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3 rounded-xl bg-slate-50 dark:bg-[#0B0E14] p-3">
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-500">
                        مسیر آرایه JSON (خالی = ریشه)
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={listPath}
                        onChange={(e) => setListPath(e.target.value)}
                        placeholder="data"
                        className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-2.5 font-mono text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-500">
                        کلید نماد (Symbol Key)
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={symbolKey}
                        onChange={(e) => setSymbolKey(e.target.value)}
                        placeholder="symbol"
                        className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-2.5 font-mono text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-500">
                        کلید قیمت (Price Key)
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={priceKey}
                        onChange={(e) => setPriceKey(e.target.value)}
                        placeholder="lastPrice"
                        className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-2.5 font-mono text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-[11px] text-slate-500">
                        کلید تغییر ۲۴ ساعته
                      </label>
                      <input
                        type="text"
                        dir="ltr"
                        value={changeKey}
                        onChange={(e) => setChangeKey(e.target.value)}
                        placeholder="priceChangePercent"
                        className="w-full min-h-[38px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] px-2.5 font-mono text-xs text-slate-900 dark:text-slate-100"
                      />
                    </div>
                  </div>
                </>
              )}

              {/* Optional API header (e.g. X-BIT24-APIKEY) */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 border-t border-slate-100 dark:border-slate-800 pt-3">
                <div>
                  <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                    نام هدر API (اختیاری)
                  </label>
                  <input
                    type="text"
                    dir="ltr"
                    value={apiHeaderName}
                    onChange={(e) => setApiHeaderName(e.target.value)}
                    placeholder={editing?.kind === 'bit24' ? 'X-BIT24-APIKEY' : 'X-API-KEY'}
                    className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 font-mono text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                    مقدار کلید API (اختیاری)
                  </label>
                  <input
                    type="password"
                    dir="ltr"
                    value={apiHeaderValue}
                    onChange={(e) => setApiHeaderValue(e.target.value)}
                    placeholder="تنها در صورت نیاز صرافی"
                    className="w-full min-h-[42px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0E14] px-3 font-mono text-xs text-slate-900 dark:text-slate-100"
                  />
                </div>
              </div>

              {formError && (
                <div className="rounded-xl bg-rose-500/10 px-3.5 py-2.5 text-xs text-rose-600 dark:text-rose-400">
                  {formError}
                </div>
              )}

              <div className="flex items-center gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 px-5 text-sm font-medium text-slate-700 dark:text-slate-200 cursor-pointer"
                >
                  انصراف
                </button>
                <button
                  type="submit"
                  className="min-h-[44px] flex-1 rounded-xl bg-blue-600 px-5 text-sm font-medium text-white hover:bg-blue-500 cursor-pointer"
                >
                  ذخیره صرافی
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

import React, { useEffect, useState } from 'react';
import { Loader2, Search, AlertCircle } from 'lucide-react';
import { searchExchangeSymbols } from '../lib/api.ts';
import { formatPercent, formatPrice } from '../lib/format.ts';
import type { ExchangeConfig, MarketTicker } from '../types.ts';

interface SymbolSearchProps {
  exchange: ExchangeConfig;
  selected: MarketTicker | null;
  onSelect: (ticker: MarketTicker) => void;
  persianDigits?: boolean;
  placeholder?: string;
}

export const SymbolSearch: React.FC<SymbolSearchProps> = ({
  exchange,
  selected,
  onSelect,
  persianDigits = false,
  placeholder = 'نام ارز را بنویسید (مثلاً BTC، SOL، DOGE)...',
}) => {
  const [query, setQuery] = useState(selected?.displaySymbol ?? '');
  const [results, setResults] = useState<MarketTicker[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    setQuery(selected?.displaySymbol ?? '');
  }, [selected?.symbol, selected?.exchangeId]);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await searchExchangeSymbols(exchange, query === selected?.displaySymbol ? '' : query, 14);
        if (cancelled) return;
        if (res.ok && res.results) {
          setResults(res.results);
        } else {
          setResults([]);
          setError(res.error || 'خطا در جستجو روی صرافی');
        }
      } catch {
        if (!cancelled) {
          setResults([]);
          setError('ارتباط با سرور برای جستجو برقرار نشد.');
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }, 280);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [exchange, query, open]);

  return (
    <div className="relative">
      <div className="relative">
        <Search className="pointer-events-none absolute right-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
        <input
          type="text"
          value={query}
          dir="auto"
          onFocus={() => setOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          placeholder={placeholder}
          className="w-full min-h-[46px] rounded-xl border border-slate-200 dark:border-slate-700/80 bg-white dark:bg-[#0B0E14] pr-10 pl-10 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:border-blue-500 focus:outline-none focus:ring-2 focus:ring-blue-500/20 transition-all"
        />
        {loading && (
          <Loader2 className="absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 animate-spin text-blue-500" />
        )}
      </div>

      {open && (
        <>
          <div className="fixed inset-0 z-20" onClick={() => setOpen(false)} />
          <div className="absolute left-0 right-0 z-30 mt-2 max-h-72 overflow-y-auto rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#131823] shadow-2xl">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 px-3.5 py-2 text-xs text-slate-500 dark:text-slate-400">
              <span>جستجوی مستقیم در {exchange.name}</span>
              <span>{exchange.englishName}</span>
            </div>

            {error && (
              <div className="flex items-start gap-2 px-3.5 py-3 text-xs leading-relaxed text-rose-600 dark:text-rose-400">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
            )}

            {!error && !loading && results.length === 0 && (
              <div className="px-3.5 py-6 text-center text-xs text-slate-500 dark:text-slate-400">
                جفت‌ارزی با این نام در {exchange.name} پیدا نشد.
              </div>
            )}

            {!error && results.length > 0 && (
              <div className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {results.map((item) => {
                  const pos = (item.change24h ?? 0) >= 0;
                  return (
                    <button
                      key={item.symbol}
                      type="button"
                      onClick={() => {
                        onSelect(item);
                        setQuery(item.displaySymbol);
                        setOpen(false);
                      }}
                      className="flex w-full min-h-[50px] items-center justify-between gap-3 px-3.5 py-2.5 text-right hover:bg-slate-50 dark:hover:bg-slate-800/60 transition-colors cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                          {item.displaySymbol}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          {item.symbol}
                        </div>
                      </div>
                      <div className="text-left shrink-0">
                        <div className="font-mono text-sm font-medium text-slate-900 dark:text-slate-100 tabular-nums">
                          {formatPrice(item.price, persianDigits)}
                        </div>
                        {item.change24h !== null && (
                          <div
                            className={`font-mono text-[11px] tabular-nums ${
                              pos
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {formatPercent(item.change24h, persianDigits)}
                          </div>
                        )}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
};

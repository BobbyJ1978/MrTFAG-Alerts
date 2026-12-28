import type { Alarm, ExchangeConfig, Timeframe } from '../types.ts';

export const DEFAULT_EXCHANGES: ExchangeConfig[] = [
  {
    id: 'toobit',
    name: 'توبیت',
    englishName: 'Toobit',
    kind: 'toobit',
    isBuiltIn: true,
    enabled: true,
    baseUrl: 'https://api.toobit.com',
    marketType: 'spot',
  },
  {
    id: 'bitunix',
    name: 'بیت‌یونیکس',
    englishName: 'Bitunix',
    kind: 'bitunix',
    isBuiltIn: true,
    enabled: true,
    baseUrl: 'https://fapi.bitunix.com',
    marketType: 'futures',
  },
  {
    id: 'lbank',
    name: 'ال‌بنک',
    englishName: 'LBank',
    kind: 'lbank',
    isBuiltIn: true,
    enabled: true,
    baseUrl: 'https://api.lbank.info',
    marketType: 'spot',
  },
  {
    id: 'tabdeal',
    name: 'تبدیل',
    englishName: 'Tabdeal',
    kind: 'tabdeal',
    isBuiltIn: true,
    enabled: true,
    baseUrl: 'https://api1.tabdeal.org',
    marketType: 'spot',
  },
  {
    id: 'nobitex',
    name: 'نوبیتکس',
    englishName: 'Nobitex',
    kind: 'nobitex',
    isBuiltIn: true,
    enabled: true,
    baseUrl: 'https://apiv2.nobitex.ir',
    marketType: 'spot',
  },
  {
    id: 'bit24',
    name: 'بیت ۲۴',
    englishName: 'Bit24',
    kind: 'bit24',
    isBuiltIn: true,
    enabled: true,
    baseUrl: 'https://api.bit24.cash',
    marketType: 'spot',
  },
];

export const TIMEFRAME_LABELS: Record<Timeframe, string> = {
  '1m': '۱ دقیقه',
  '5m': '۵ دقیقه',
  '15m': '۱۵ دقیقه',
  '30m': '۳۰ دقیقه',
  '1h': '۱ ساعت',
  '4h': '۴ ساعت',
  '1d': 'روزانه',
};

export const DIRECTION_LABELS: Record<Alarm['direction'], string> = {
  above: 'عبور به بالا',
  below: 'عبور به پایین',
  cross: 'عبور دوطرفه',
};

export function toPersianDigits(input: string | number): string {
  const map = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];
  return String(input).replace(/\d/g, (d) => map[Number(d)]);
}

export function formatPrice(price: number | null | undefined, persian = false): string {
  if (price === null || price === undefined || !Number.isFinite(price)) return '—';
  const abs = Math.abs(price);
  let str: string;
  if (abs >= 1_000_000) {
    str = price.toLocaleString('en-US', { maximumFractionDigits: 0 });
  } else if (abs >= 1000) {
    str = price.toLocaleString('en-US', { maximumFractionDigits: 2 });
  } else if (abs >= 1) {
    str = price.toLocaleString('en-US', { maximumFractionDigits: 4 });
  } else if (abs >= 0.001) {
    str = price.toLocaleString('en-US', { maximumFractionDigits: 6 });
  } else if (abs === 0) {
    str = '0';
  } else {
    str = price.toLocaleString('en-US', { maximumFractionDigits: 8 });
  }
  return persian ? toPersianDigits(str) : str;
}

export function formatPercent(val: number | null | undefined, persian = false): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return '—';
  const sign = val > 0 ? '+' : '';
  const str = `${sign}${val.toFixed(2)}%`;
  return persian ? toPersianDigits(str) : str;
}

export function formatTimeAgo(ts: number | undefined, persian = false): string {
  if (!ts) return 'هنوز بررسی نشده';
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 10) return 'همین الان';
  if (diffSec < 60) {
    const s = `${diffSec} ثانیه پیش`;
    return persian ? toPersianDigits(s) : s;
  }
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) {
    const s = `${diffMin} دقیقه پیش`;
    return persian ? toPersianDigits(s) : s;
  }
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) {
    const s = `${diffHr} ساعت پیش`;
    return persian ? toPersianDigits(s) : s;
  }
  const d = new Date(ts);
  return d.toLocaleDateString('fa-IR', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function formatChartTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleTimeString('fa-IR', { hour: '2-digit', minute: '2-digit', hour12: false });
}

export function formatChartDateTime(ts: number): string {
  const d = new Date(ts);
  return d.toLocaleString('fa-IR', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function describeAlarmCondition(alarm: Alarm, persian = false): string {
  const tf = TIMEFRAME_LABELS[alarm.timeframe] || alarm.timeframe;
  const closeTag = alarm.candleClose ? ` · بسته شدن کندل ${tf}` : '';

  if (alarm.type === 'price') {
    const dir =
      alarm.direction === 'above'
        ? 'بالای'
        : alarm.direction === 'below'
          ? 'پایین'
          : 'تقاطع با';
    return `${dir} ${formatPrice(alarm.targetPrice, persian)}${closeTag}`;
  }

  if (alarm.type === 'percent') {
    const pct = alarm.percentChange ?? 0;
    const sign = alarm.direction === 'above' ? '+' : alarm.direction === 'below' ? '-' : '±';
    const modeLabel = alarm.percentMode === 'ticker_24h' ? 'تغییر ۲۴ ساعته' : 'از قیمت مبنا';
    return `${sign}${persian ? toPersianDigits(pct) : pct}% ${modeLabel}`;
  }

  if (alarm.type === 'trendline') {
    const dir =
      alarm.direction === 'above'
        ? 'شکست صعودی ترندلاین'
        : alarm.direction === 'below'
          ? 'شکست نزولی ترندلاین'
          : 'برخورد با ترندلاین';
    return `${dir}${closeTag}`;
  }

  if (alarm.type === 'indicator') {
    const p = alarm.indicatorParams ?? {};
    const dir =
      alarm.direction === 'above'
        ? 'عبور به بالا'
        : alarm.direction === 'below'
          ? 'عبور به پایین'
          : 'تقاطع';
    switch (alarm.indicator) {
      case 'ema':
        return `EMA(${persian ? toPersianDigits(p.period ?? 20) : p.period ?? 20}) · ${dir}${closeTag}`;
      case 'sma':
        return `SMA(${persian ? toPersianDigits(p.period ?? 20) : p.period ?? 20}) · ${dir}${closeTag}`;
      case 'ma_cross':
        return `تقاطع ${(p.maType ?? 'ema').toUpperCase()} ${p.fastPeriod ?? 9}/${p.slowPeriod ?? 21}${closeTag}`;
      case 'rsi':
        return `RSI(${p.period ?? 14}) · ${dir} ${persian ? toPersianDigits(p.level ?? 70) : p.level ?? 70}${closeTag}`;
      case 'macd':
        return `MACD(${p.fastPeriod ?? 12},${p.slowPeriod ?? 26},${p.signalPeriod ?? 9}) · ${dir}${closeTag}`;
      case 'bbands': {
        const bandFa = p.band === 'lower' ? 'باند پایین' : p.band === 'middle' ? 'خط میانی' : 'باند بالا';
        return `بولینگر (${bandFa}) · ${dir}${closeTag}`;
      }
      default:
        return `اندیکاتور تکنیکال${closeTag}`;
    }
  }

  if (alarm.type === 'volume') {
    const vp = alarm.volumeParams ?? { lookback: 20, multiplier: 2.5, candleFilter: 'any' };
    const filterFa =
      vp.candleFilter === 'bullish'
        ? 'کندل صعودی'
        : vp.candleFilter === 'bearish'
          ? 'کندل نزولی'
          : 'همه کندل‌ها';
    const mult = persian ? toPersianDigits(vp.multiplier) : vp.multiplier;
    const lb = persian ? toPersianDigits(vp.lookback) : vp.lookback;
    return `اسپایک حجم ${mult}× میانگین ${lb} (${filterFa})${closeTag}`;
  }

  if (alarm.type === 'combo') {
    const logicFa = alarm.comboLogic === 'OR' ? 'حداقل یکی از' : 'همه';
    const count = alarm.conditions?.length ?? 0;
    const cntStr = persian ? toPersianDigits(count) : String(count);
    return `ترکیبی (${logicFa} ${cntStr} شرط)${closeTag}`;
  }

  return 'آلارم';
}

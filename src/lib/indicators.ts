import type {
  Alarm,
  Candle,
  IndicatorParams,
  SubCondition,
  Timeframe,
  TrendlinePoint,
  VolumeSpikeParams,
} from '../types.ts';

export const TIMEFRAME_MS: Record<Timeframe, number> = {
  '1m': 60 * 1000,
  '5m': 5 * 60 * 1000,
  '15m': 15 * 60 * 1000,
  '30m': 30 * 60 * 1000,
  '1h': 60 * 60 * 1000,
  '4h': 4 * 60 * 60 * 1000,
  '1d': 24 * 60 * 60 * 1000,
};

export function calcSMA(values: number[], period: number): Array<number | null> {
  const result: Array<number | null> = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return result;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    sum += values[i];
    if (i >= period) {
      sum -= values[i - period];
    }
    if (i >= period - 1) {
      result[i] = sum / period;
    }
  }
  return result;
}

export function calcEMA(values: number[], period: number): Array<number | null> {
  const result: Array<number | null> = new Array(values.length).fill(null);
  if (period <= 0 || values.length < period) return result;
  let sum = 0;
  for (let i = 0; i < period; i++) {
    sum += values[i];
  }
  let ema = sum / period;
  result[period - 1] = ema;
  const k = 2 / (period + 1);
  for (let i = period; i < values.length; i++) {
    ema = values[i] * k + ema * (1 - k);
    result[i] = ema;
  }
  return result;
}

export function calcRSI(values: number[], period = 14): Array<number | null> {
  const result: Array<number | null> = new Array(values.length).fill(null);
  if (period <= 0 || values.length <= period) return result;

  let gainSum = 0;
  let lossSum = 0;
  for (let i = 1; i <= period; i++) {
    const diff = values[i] - values[i - 1];
    if (diff >= 0) gainSum += diff;
    else lossSum -= diff;
  }

  let avgGain = gainSum / period;
  let avgLoss = lossSum / period;
  result[period] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);

  for (let i = period + 1; i < values.length; i++) {
    const diff = values[i] - values[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;
    avgGain = (avgGain * (period - 1) + gain) / period;
    avgLoss = (avgLoss * (period - 1) + loss) / period;
    result[i] = avgLoss === 0 ? 100 : 100 - 100 / (1 + avgGain / avgLoss);
  }
  return result;
}

export interface MACDResult {
  macd: Array<number | null>;
  signal: Array<number | null>;
  histogram: Array<number | null>;
}

export function calcMACD(
  values: number[],
  fast = 12,
  slow = 26,
  signalPeriod = 9
): MACDResult {
  const fastEma = calcEMA(values, fast);
  const slowEma = calcEMA(values, slow);
  const macd: Array<number | null> = values.map((_, i) => {
    const f = fastEma[i];
    const s = slowEma[i];
    return f !== null && s !== null ? f - s : null;
  });

  const validStart = macd.findIndex((v) => v !== null);
  const signal: Array<number | null> = new Array(values.length).fill(null);
  const histogram: Array<number | null> = new Array(values.length).fill(null);

  if (validStart !== -1) {
    const slice = macd.slice(validStart).map((v) => v ?? 0);
    const sigSlice = calcEMA(slice, signalPeriod);
    for (let i = 0; i < sigSlice.length; i++) {
      const idx = validStart + i;
      signal[idx] = sigSlice[i];
      if (macd[idx] !== null && sigSlice[i] !== null) {
        histogram[idx] = (macd[idx] as number) - (sigSlice[i] as number);
      }
    }
  }

  return { macd, signal, histogram };
}

export interface BollingerResult {
  upper: Array<number | null>;
  middle: Array<number | null>;
  lower: Array<number | null>;
}

export function calcBollingerBands(
  values: number[],
  period = 20,
  stdDev = 2
): BollingerResult {
  const middle = calcSMA(values, period);
  const upper: Array<number | null> = new Array(values.length).fill(null);
  const lower: Array<number | null> = new Array(values.length).fill(null);

  for (let i = period - 1; i < values.length; i++) {
    const mean = middle[i];
    if (mean === null) continue;
    let sq = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const d = values[j] - mean;
      sq += d * d;
    }
    const sd = Math.sqrt(sq / period);
    upper[i] = mean + stdDev * sd;
    lower[i] = mean - stdDev * sd;
  }

  return { upper, middle, lower };
}

export function evalTrendlinePrice(
  p1: TrendlinePoint,
  p2: TrendlinePoint,
  targetTime: number
): number {
  if (p2.time === p1.time) return p2.price;
  const slope = (p2.price - p1.price) / (p2.time - p1.time);
  return p1.price + slope * (targetTime - p1.time);
}

/**
 * Returns the latest closed candle and the one preceding it.
 * If the latest candle from the exchange is still open (closeTime > now),
 * we step back one index so candle-close breakout is strictly after close.
 */
export function getEvaluationCandles(
  candles: Candle[],
  timeframe: Timeframe,
  candleClose: boolean,
  nowMs = Date.now()
): { prev: Candle | null; curr: Candle | null; currIdx: number; prevIdx: number } {
  if (candles.length === 0) {
    return { prev: null, curr: null, currIdx: -1, prevIdx: -1 };
  }
  const tfMs = TIMEFRAME_MS[timeframe] ?? 15 * 60 * 1000;
  let currIdx = candles.length - 1;
  if (candleClose) {
    const lastOpen = candles[currIdx].time;
    const isStillOpen = lastOpen + tfMs > nowMs - 2000;
    if (isStillOpen && currIdx > 0) {
      currIdx -= 1;
    }
  }
  const prevIdx = currIdx > 0 ? currIdx - 1 : -1;
  return {
    curr: candles[currIdx],
    prev: prevIdx >= 0 ? candles[prevIdx] : null,
    currIdx,
    prevIdx,
  };
}

function checkCrossing(
  direction: Alarm['direction'],
  prevVal: number | null,
  currVal: number,
  prevTarget: number | null,
  currTarget: number
): boolean {
  if (prevVal === null || prevTarget === null) {
    if (direction === 'above') return currVal >= currTarget;
    if (direction === 'below') return currVal <= currTarget;
    return false;
  }
  const wasAbove = prevVal >= prevTarget;
  const isAbove = currVal >= currTarget;
  const wasBelow = prevVal <= prevTarget;
  const isBelow = currVal <= currTarget;

  if (direction === 'above') return !wasAbove && isAbove;
  if (direction === 'below') return !wasBelow && isBelow;
  // cross either way
  return (!wasAbove && isAbove) || (!wasBelow && isBelow);
}

export function getPercentTargetPrices(alarm: Alarm): {
  upTarget: number | null;
  downTarget: number | null;
} {
  if (alarm.type !== 'percent') return { upTarget: null, downTarget: null };
  if (alarm.percentMode === 'ticker_24h') {
    return { upTarget: null, downTarget: null };
  }
  const ref = alarm.referencePrice;
  const pct = Math.abs(alarm.percentChange ?? 0);
  if (!ref || pct <= 0) return { upTarget: null, downTarget: null };
  return {
    upTarget: ref * (1 + pct / 100),
    downTarget: ref * (1 - pct / 100),
  };
}

export interface EvalOutput {
  triggered: boolean;
  targetValue: number | null;
  indicatorValue: number | null;
  message: string;
}

export function evaluateAlarm(
  alarm: Alarm,
  livePrice: number,
  change24h: number | null,
  candles: Candle[],
  nowMs = Date.now()
): EvalOutput {
  const tfLabel = alarm.timeframe;
  const closeNote = alarm.candleClose ? ` (بسته شدن کندل ${tfLabel})` : '';

  if (alarm.type === 'price') {
    const target = alarm.targetPrice ?? 0;
    if (target <= 0) {
      return { triggered: false, targetValue: null, indicatorValue: null, message: 'قیمت هدف نامعتبر' };
    }
    if (alarm.candleClose && candles.length >= 2) {
      const { prev, curr } = getEvaluationCandles(candles, alarm.timeframe, true, nowMs);
      if (!curr) {
        return { triggered: false, targetValue: target, indicatorValue: null, message: 'داده کندل کافی نیست' };
      }
      const prevClose = prev ? prev.close : null;
      const triggered = checkCrossing(alarm.direction, prevClose, curr.close, target, target);
      return {
        triggered,
        targetValue: target,
        indicatorValue: curr.close,
        message: triggered
          ? `شکست سطح ${formatCompactNumber(target)}${closeNote}`
          : `منتظر بسته شدن کندل ${tfLabel} روی ${formatCompactNumber(target)}`,
      };
    }

    // Touch / cross check against live price & previous alarm snapshot
    const prevPrice = alarm.lastPrice ?? null;
    let triggered = false;
    if (alarm.direction === 'above') {
      triggered = livePrice >= target && (prevPrice === null || prevPrice < target);
      // If user sets a target already below current price, allow instant trigger only when prevPrice was lower
      if (prevPrice === null) triggered = livePrice >= target;
    } else if (alarm.direction === 'below') {
      triggered = livePrice <= target && (prevPrice === null || prevPrice > target);
      if (prevPrice === null) triggered = livePrice <= target;
    } else {
      triggered =
        prevPrice !== null &&
        ((prevPrice < target && livePrice >= target) ||
          (prevPrice > target && livePrice <= target));
    }

    return {
      triggered,
      targetValue: target,
      indicatorValue: livePrice,
      message: triggered
        ? `رسیدن قیمت به هدف ${formatCompactNumber(target)}`
        : `در حال پایش سطح ${formatCompactNumber(target)}`,
    };
  }

  if (alarm.type === 'percent') {
    const pct = Math.abs(alarm.percentChange ?? 0);
    if (alarm.percentMode === 'ticker_24h') {
      const c24 = change24h ?? 0;
      const triggered =
        alarm.direction === 'above'
          ? c24 >= pct
          : alarm.direction === 'below'
            ? c24 <= -pct
            : Math.abs(c24) >= pct;
      return {
        triggered: change24h !== null && triggered,
        targetValue: alarm.direction === 'below' ? -pct : pct,
        indicatorValue: change24h,
        message: triggered
          ? `تغییر ۲۴ ساعته به ${c24.toFixed(2)}% رسید`
          : `در حال پایش تغییر ۲۴ ساعته ${pct}%`,
      };
    }

    const { upTarget, downTarget } = getPercentTargetPrices(alarm);
    if (upTarget === null || downTarget === null) {
      return { triggered: false, targetValue: null, indicatorValue: null, message: 'قیمت مبنا نامعتبر' };
    }
    const targetVal = alarm.direction === 'below' ? downTarget : upTarget;
    const hitUp = livePrice >= upTarget;
    const hitDown = livePrice <= downTarget;
    const triggered =
      alarm.direction === 'above'
        ? hitUp
        : alarm.direction === 'below'
          ? hitDown
          : hitUp || hitDown;
    const hitTarget = hitDown ? downTarget : upTarget;
    return {
      triggered,
      targetValue: alarm.direction === 'cross' && hitDown ? downTarget : targetVal,
      indicatorValue: alarm.referencePrice
        ? ((livePrice - alarm.referencePrice) / alarm.referencePrice) * 100
        : null,
      message: triggered
        ? `تغییر ${pct}% از مبنا محقق شد (هدف ${formatCompactNumber(hitTarget)})`
        : `هدف ${alarm.direction === 'below' ? '-' : alarm.direction === 'above' ? '+' : '±'}${pct}%`,
    };
  }

  if (alarm.type === 'trendline') {
    if (!alarm.p1 || !alarm.p2) {
      return { triggered: false, targetValue: null, indicatorValue: null, message: 'نقاط ترندلاین ناقص است' };
    }
    const nowLinePrice = evalTrendlinePrice(alarm.p1, alarm.p2, nowMs);
    if (alarm.candleClose && candles.length >= 2) {
      const { prev, curr } = getEvaluationCandles(candles, alarm.timeframe, true, nowMs);
      if (!curr) {
        return { triggered: false, targetValue: nowLinePrice, indicatorValue: null, message: 'داده کندل کافی نیست' };
      }
      const currLine = evalTrendlinePrice(alarm.p1, alarm.p2, curr.time);
      const prevLine = prev ? evalTrendlinePrice(alarm.p1, alarm.p2, prev.time) : null;
      const triggered = checkCrossing(alarm.direction, prev ? prev.close : null, curr.close, prevLine, currLine);
      return {
        triggered,
        targetValue: currLine,
        indicatorValue: curr.close,
        message: triggered
          ? `شکست ترندلاین در سطح ${formatCompactNumber(currLine)}${closeNote}`
          : `سطح فعلی ترندلاین: ${formatCompactNumber(currLine)}`,
      };
    }

    const prevPrice = alarm.lastPrice ?? null;
    const prevTarget = alarm.lastTargetValue ?? nowLinePrice;
    const triggered = checkCrossing(alarm.direction, prevPrice, livePrice, prevTarget, nowLinePrice);
    return {
      triggered,
      targetValue: nowLinePrice,
      indicatorValue: livePrice,
      message: triggered
        ? `برخورد/شکست ترندلاین در ${formatCompactNumber(nowLinePrice)}`
        : `سطح فعلی ترندلاین: ${formatCompactNumber(nowLinePrice)}`,
    };
  }

  if (alarm.type === 'indicator') {
    if (candles.length < 30) {
      return { triggered: false, targetValue: null, indicatorValue: null, message: 'در حال جمع‌آوری داده کندل برای اندیکاتور' };
    }
    const closes = candles.map((c) => c.close);
    const params: IndicatorParams = alarm.indicatorParams ?? {};
    const { prev, curr, currIdx, prevIdx } = getEvaluationCandles(
      candles,
      alarm.timeframe,
      alarm.candleClose,
      nowMs
    );
    if (!curr || currIdx < 1 || prevIdx < 0 || !prev) {
      return { triggered: false, targetValue: null, indicatorValue: null, message: 'کندل کافی نیست' };
    }

    const evalPrice = alarm.candleClose ? curr.close : livePrice;
    const prevPrice = prev.close;

    if (alarm.indicator === 'ema' || alarm.indicator === 'sma') {
      const period = params.period ?? 20;
      const series = alarm.indicator === 'ema' ? calcEMA(closes, period) : calcSMA(closes, period);
      const currLine = series[currIdx];
      const prevLine = series[prevIdx];
      if (currLine === null || prevLine === null) {
        return { triggered: false, targetValue: null, indicatorValue: null, message: `کندل کافی برای ${alarm.indicator.toUpperCase()}(${period}) نیست` };
      }
      const triggered = checkCrossing(alarm.direction, prevPrice, evalPrice, prevLine, currLine);
      const name = `${alarm.indicator.toUpperCase()}(${period})`;
      return {
        triggered,
        targetValue: currLine,
        indicatorValue: currLine,
        message: triggered
          ? `تقاطع قیمت با ${name} در ${formatCompactNumber(currLine)}${closeNote}`
          : `${name}: ${formatCompactNumber(currLine)}`,
      };
    }

    if (alarm.indicator === 'ma_cross') {
      const fast = params.fastPeriod ?? 9;
      const slow = params.slowPeriod ?? 21;
      const maFn = params.maType === 'sma' ? calcSMA : calcEMA;
      const fastSeries = maFn(closes, fast);
      const slowSeries = maFn(closes, slow);
      const fCurr = fastSeries[currIdx];
      const fPrev = fastSeries[prevIdx];
      const sCurr = slowSeries[currIdx];
      const sPrev = slowSeries[prevIdx];
      if (fCurr === null || fPrev === null || sCurr === null || sPrev === null) {
        return { triggered: false, targetValue: null, indicatorValue: null, message: 'داده کندل برای تقاطع میانگین‌ها کافی نیست' };
      }
      const triggered = checkCrossing(alarm.direction, fPrev, fCurr, sPrev, sCurr);
      const label = `${(params.maType ?? 'ema').toUpperCase()} ${fast}/${slow}`;
      return {
        triggered,
        targetValue: sCurr,
        indicatorValue: fCurr,
        message: triggered
          ? `تقاطع ${label}${closeNote}`
          : `${label}: ${formatCompactNumber(fCurr)} / ${formatCompactNumber(sCurr)}`,
      };
    }

    if (alarm.indicator === 'rsi') {
      const period = params.period ?? 14;
      const level = params.level ?? 70;
      const rsiSeries = calcRSI(closes, period);
      const rCurr = rsiSeries[currIdx];
      const rPrev = rsiSeries[prevIdx];
      if (rCurr === null || rPrev === null) {
        return { triggered: false, targetValue: level, indicatorValue: null, message: 'داده کافی برای RSI نیست' };
      }
      const triggered = checkCrossing(alarm.direction, rPrev, rCurr, level, level);
      return {
        triggered,
        targetValue: level,
        indicatorValue: rCurr,
        message: triggered
          ? `RSI(${period}) سطح ${level} را قطع کرد (${rCurr.toFixed(1)})${closeNote}`
          : `RSI(${period}): ${rCurr.toFixed(1)} (هدف ${level})`,
      };
    }

    if (alarm.indicator === 'macd') {
      const fast = params.fastPeriod ?? 12;
      const slow = params.slowPeriod ?? 26;
      const sig = params.signalPeriod ?? 9;
      const { macd, signal } = calcMACD(closes, fast, slow, sig);
      const mCurr = macd[currIdx];
      const mPrev = macd[prevIdx];
      const sCurr = signal[currIdx];
      const sPrev = signal[prevIdx];
      if (mCurr === null || mPrev === null || sCurr === null || sPrev === null) {
        return { triggered: false, targetValue: null, indicatorValue: null, message: 'داده کافی برای MACD نیست' };
      }
      const triggered = checkCrossing(alarm.direction, mPrev, mCurr, sPrev, sCurr);
      return {
        triggered,
        targetValue: sCurr,
        indicatorValue: mCurr,
        message: triggered
          ? `تقاطع خط MACD با سیگنال${closeNote}`
          : `MACD: ${mCurr.toFixed(4)} / سیگنال: ${sCurr.toFixed(4)}`,
      };
    }

    if (alarm.indicator === 'bbands') {
      const period = params.period ?? 20;
      const stdDev = params.stdDev ?? 2;
      const band = params.band ?? 'upper';
      const bb = calcBollingerBands(closes, period, stdDev);
      const targetSeries = band === 'upper' ? bb.upper : band === 'lower' ? bb.lower : bb.middle;
      const bCurr = targetSeries[currIdx];
      const bPrev = targetSeries[prevIdx];
      if (bCurr === null || bPrev === null) {
        return { triggered: false, targetValue: null, indicatorValue: null, message: 'داده کافی برای بولینگر نیست' };
      }
      const triggered = checkCrossing(alarm.direction, prevPrice, evalPrice, bPrev, bCurr);
      const bandFa = band === 'upper' ? 'باند بالا' : band === 'lower' ? 'باند پایین' : 'میانی';
      return {
        triggered,
        targetValue: bCurr,
        indicatorValue: evalPrice,
        message: triggered
          ? `تقاطع با ${bandFa} بولینگر در ${formatCompactNumber(bCurr)}${closeNote}`
          : `بولینگر (${bandFa}): ${formatCompactNumber(bCurr)}`,
      };
    }
  }

  if (alarm.type === 'volume') {
    const vp: VolumeSpikeParams = alarm.volumeParams ?? {
      lookback: 20,
      multiplier: 2.5,
      candleFilter: 'any',
    };
    return evaluateVolumeSpike(candles, alarm.timeframe, alarm.candleClose, vp, nowMs);
  }

  if (alarm.type === 'combo') {
    const conditions: SubCondition[] = alarm.conditions ?? [];
    if (conditions.length === 0) {
      return {
        triggered: false,
        targetValue: null,
        indicatorValue: null,
        message: 'هیچ شرطی در آلارم ترکیبی تعریف نشده است',
      };
    }
    const logic = alarm.comboLogic ?? 'AND';
    const results = conditions.map((cond) =>
      evaluateComboSubCondition(alarm, cond, livePrice, change24h, candles, nowMs)
    );
    const matched = results.filter((r) => r.passed).length;
    const triggered = logic === 'OR' ? matched >= 1 : matched === results.length;
    const summary = results
      .map((r) => `${r.passed ? '✓' : '○'} ${r.label}`)
      .join(' | ');
    return {
      triggered,
      targetValue: results.length,
      indicatorValue: matched,
      message: triggered
        ? `آلارم ترکیبی (${matched}/${results.length} شرط): ${summary}`
        : `وضعیت شروط (${matched}/${results.length}): ${summary}`,
    };
  }

  return { triggered: false, targetValue: null, indicatorValue: null, message: 'در حال پایش' };
}

function evaluateVolumeSpike(
  candles: Candle[],
  timeframe: Timeframe,
  candleClose: boolean,
  vp: VolumeSpikeParams,
  nowMs: number
): EvalOutput {
  const lookback = Math.max(3, Math.min(120, Math.round(vp.lookback || 20)));
  const multiplier = Math.max(1.1, vp.multiplier || 2.5);
  const { curr, currIdx } = getEvaluationCandles(candles, timeframe, candleClose, nowMs);
  if (!curr || currIdx < lookback) {
    return {
      triggered: false,
      targetValue: multiplier,
      indicatorValue: null,
      message: `داده کندل کافی برای میانگین حجم ${lookback} کندل نیست`,
    };
  }

  let volSum = 0;
  for (let i = currIdx - lookback; i < currIdx; i++) {
    volSum += candles[i].volume;
  }
  const avgVol = volSum / lookback;
  if (avgVol <= 0) {
    return {
      triggered: false,
      targetValue: multiplier,
      indicatorValue: null,
      message: 'میانگین حجم صفر است',
    };
  }
  const ratio = curr.volume / avgVol;
  const isBullish = curr.close >= curr.open;
  const candleOk =
    vp.candleFilter === 'any' ||
    (vp.candleFilter === 'bullish' && isBullish) ||
    (vp.candleFilter === 'bearish' && !isBullish);
  const triggered = ratio >= multiplier && candleOk;
  const filterNote =
    vp.candleFilter === 'bullish'
      ? ' (کندل صعودی)'
      : vp.candleFilter === 'bearish'
        ? ' (کندل نزولی)'
        : '';

  return {
    triggered,
    targetValue: avgVol * multiplier,
    indicatorValue: ratio,
    message: triggered
      ? `اسپایک حجم ${ratio.toFixed(2)}× میانگین ${lookback} کندل${filterNote}`
      : `نسبت حجم فعلی: ${ratio.toFixed(2)}× (هدف ${multiplier}×)`,
  };
}

function evaluateComboSubCondition(
  parent: Alarm,
  cond: SubCondition,
  livePrice: number,
  change24h: number | null,
  candles: Candle[],
  nowMs: number
): { passed: boolean; label: string } {
  const { curr, currIdx } = getEvaluationCandles(
    candles,
    parent.timeframe,
    cond.candleClose,
    nowMs
  );
  const evalPrice = cond.candleClose && curr ? curr.close : livePrice;

  if (cond.type === 'price') {
    const target = cond.targetPrice ?? 0;
    if (target <= 0) return { passed: false, label: 'قیمت نامعتبر' };
    const passed =
      cond.direction === 'above'
        ? evalPrice >= target
        : cond.direction === 'below'
          ? evalPrice <= target
          : Math.abs(evalPrice - target) / target <= 0.002;
    const op = cond.direction === 'above' ? '≥' : cond.direction === 'below' ? '≤' : '≈';
    return { passed, label: `قیمت ${op} ${formatCompactNumber(target)}` };
  }

  if (cond.type === 'percent') {
    const pct = Math.abs(cond.percentChange ?? 0);
    if (cond.percentMode === 'ticker_24h') {
      const c24 = change24h ?? 0;
      const passed =
        change24h !== null &&
        (cond.direction === 'above'
          ? c24 >= pct
          : cond.direction === 'below'
            ? c24 <= -pct
            : Math.abs(c24) >= pct);
      return { passed, label: `تغییر ۲۴h ${cond.direction === 'below' ? '≤ -' : '≥ +'}${pct}%` };
    }
    const ref = cond.referencePrice ?? parent.referencePrice ?? 0;
    if (ref <= 0 || pct <= 0) return { passed: false, label: 'درصد نامعتبر' };
    const chg = ((evalPrice - ref) / ref) * 100;
    const passed =
      cond.direction === 'above'
        ? chg >= pct
        : cond.direction === 'below'
          ? chg <= -pct
          : Math.abs(chg) >= pct;
    return { passed, label: `تغییر ${chg.toFixed(1)}% / هدف ${pct}%` };
  }

  if (cond.type === 'trendline') {
    if (!cond.p1 || !cond.p2) return { passed: false, label: 'ترندلاین ناقص' };
    const lineVal = evalTrendlinePrice(cond.p1, cond.p2, cond.candleClose && curr ? curr.time : nowMs);
    const passed =
      cond.direction === 'above'
        ? evalPrice >= lineVal
        : cond.direction === 'below'
          ? evalPrice <= lineVal
          : Math.abs(evalPrice - lineVal) / Math.max(lineVal, 1e-8) <= 0.002;
    return { passed, label: `ترندلاین ${cond.direction === 'below' ? '↓' : '↑'}` };
  }

  if (cond.type === 'volume') {
    const vp = cond.volumeParams ?? { lookback: 20, multiplier: 2, candleFilter: 'any' };
    const res = evaluateVolumeSpike(candles, parent.timeframe, cond.candleClose, vp, nowMs);
    return {
      passed: res.triggered,
      label: `حجم ${res.indicatorValue !== null ? `${res.indicatorValue.toFixed(1)}×` : '—'} (≥${vp.multiplier}×)`,
    };
  }

  if (cond.type === 'indicator') {
    if (!curr || currIdx < 2 || candles.length < 30) {
      return { passed: false, label: 'داده کندل کم' };
    }
    const closes = candles.map((c) => c.close);
    const p = cond.indicatorParams ?? {};
    if (cond.indicator === 'rsi') {
      const period = p.period ?? 14;
      const level = p.level ?? 55;
      const rsi = calcRSI(closes, period)[currIdx];
      if (rsi === null) return { passed: false, label: `RSI(${period})` };
      const passed = cond.direction === 'below' ? rsi <= level : rsi >= level;
      return { passed, label: `RSI ${rsi.toFixed(1)} ${cond.direction === 'below' ? '≤' : '≥'} ${level}` };
    }
    if (cond.indicator === 'ema' || cond.indicator === 'sma') {
      const period = p.period ?? 20;
      const line = (cond.indicator === 'ema' ? calcEMA(closes, period) : calcSMA(closes, period))[currIdx];
      if (line === null) return { passed: false, label: `${cond.indicator.toUpperCase()}(${period})` };
      const passed = cond.direction === 'below' ? evalPrice <= line : evalPrice >= line;
      return { passed, label: `${cond.indicator.toUpperCase()}(${period}) ${cond.direction === 'below' ? '↓' : '↑'}` };
    }
    if (cond.indicator === 'macd') {
      const { macd, signal } = calcMACD(closes, p.fastPeriod ?? 12, p.slowPeriod ?? 26, p.signalPeriod ?? 9);
      const m = macd[currIdx];
      const s = signal[currIdx];
      if (m === null || s === null) return { passed: false, label: 'MACD' };
      const passed = cond.direction === 'below' ? m <= s : m >= s;
      return { passed, label: `MACD ${cond.direction === 'below' ? '≤' : '≥'} Sig` };
    }
    if (cond.indicator === 'ma_cross') {
      const maFn = p.maType === 'sma' ? calcSMA : calcEMA;
      const f = maFn(closes, p.fastPeriod ?? 9)[currIdx];
      const s = maFn(closes, p.slowPeriod ?? 21)[currIdx];
      if (f === null || s === null) return { passed: false, label: 'MA Cross' };
      const passed = cond.direction === 'below' ? f <= s : f >= s;
      return { passed, label: `MA ${p.fastPeriod ?? 9}/${p.slowPeriod ?? 21}` };
    }
    if (cond.indicator === 'bbands') {
      const bb = calcBollingerBands(closes, p.period ?? 20, p.stdDev ?? 2);
      const bVal = (p.band === 'lower' ? bb.lower : p.band === 'middle' ? bb.middle : bb.upper)[currIdx];
      if (bVal === null) return { passed: false, label: 'BB' };
      const passed = cond.direction === 'below' ? evalPrice <= bVal : evalPrice >= bVal;
      return { passed, label: `BB ${p.band ?? 'upper'}` };
    }
  }

  return { passed: false, label: 'شرط' };
}

function formatCompactNumber(val: number): string {
  if (!Number.isFinite(val)) return '—';
  const abs = Math.abs(val);
  if (abs >= 1000) return val.toLocaleString('en-US', { maximumFractionDigits: 2 });
  if (abs >= 1) return val.toLocaleString('en-US', { maximumFractionDigits: 4 });
  return val.toLocaleString('en-US', { maximumFractionDigits: 8 });
}

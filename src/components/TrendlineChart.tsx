import React, { useMemo, useRef, useState } from 'react';
import {
  calcBollingerBands,
  calcEMA,
  calcRSI,
  calcSMA,
  evalTrendlinePrice,
  TIMEFRAME_MS,
} from '../lib/indicators.ts';
import { formatChartDateTime, formatChartTime, formatPrice } from '../lib/format.ts';
import type { Alarm, Candle, Timeframe, TrendlinePoint } from '../types.ts';

interface TrendlineChartProps {
  candles: Candle[];
  timeframe: Timeframe;
  height?: number;
  drawMode?: boolean;
  p1?: TrendlinePoint | null;
  p2?: TrendlinePoint | null;
  onChangeTrendline?: (p1: TrendlinePoint | null, p2: TrendlinePoint | null) => void;
  existingAlarms?: Alarm[];
  showEma20?: boolean;
  showSma50?: boolean;
  showBB?: boolean;
  showRsi?: boolean;
  persianDigits?: boolean;
  theme?: 'dark' | 'light';
}

const VIEW_W = 820;

export const TrendlineChart: React.FC<TrendlineChartProps> = ({
  candles,
  timeframe,
  height = 340,
  drawMode = false,
  p1 = null,
  p2 = null,
  onChangeTrendline,
  existingAlarms = [],
  showEma20 = false,
  showSma50 = false,
  showBB = false,
  showRsi = false,
  persianDigits = false,
  theme = 'dark',
}) => {
  const svgRef = useRef<SVGSVGElement | null>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [hoverPt, setHoverPt] = useState<TrendlinePoint | null>(null);

  const isDark = theme === 'dark';
  const gridColor = isDark ? 'rgba(148,163,184,0.09)' : 'rgba(15,23,42,0.07)';
  const axisText = isDark ? '#94A3B8' : '#64748B';
  const padLeft = 14;
  const padRight = 76; // price scale space
  const padTop = 18;
  const padBottom = 26;
  const rsiHeight = showRsi ? 78 : 0;
  const mainH = height - padTop - padBottom - (showRsi ? rsiHeight + 14 : 0);
  const chartW = VIEW_W - padLeft - padRight;

  // Show last N candles plus 12 future bar slots for trendline projection
  const visible = useMemo(() => candles.slice(-90), [candles]);
  const futureBars = 12;
  const totalSlots = visible.length + futureBars;
  const tfMs = TIMEFRAME_MS[timeframe] ?? 15 * 60 * 1000;

  const indicators = useMemo(() => {
    const closes = candles.map((c) => c.close);
    const offset = candles.length - visible.length;
    return {
      ema20: showEma20 ? calcEMA(closes, 20).slice(offset) : [],
      sma50: showSma50 ? calcSMA(closes, 50).slice(offset) : [],
      bb: showBB ? calcBollingerBands(closes, 20, 2) : null,
      bbOffset: offset,
      rsi: showRsi ? calcRSI(closes, 14).slice(offset) : [],
    };
  }, [candles, visible.length, showEma20, showSma50, showBB, showRsi]);

  const { minPrice, maxPrice, maxVol } = useMemo(() => {
    if (visible.length === 0) return { minPrice: 0, maxPrice: 1, maxVol: 1 };
    let lo = Infinity;
    let hi = -Infinity;
    let mv = 0;
    for (const c of visible) {
      if (c.low < lo) lo = c.low;
      if (c.high > hi) hi = c.high;
      if (c.volume > mv) mv = c.volume;
    }
    if (showBB && indicators.bb) {
      for (let i = 0; i < visible.length; i++) {
        const u = indicators.bb.upper[indicators.bbOffset + i];
        const l = indicators.bb.lower[indicators.bbOffset + i];
        if (u !== null && u > hi) hi = u;
        if (l !== null && l < lo) lo = l;
      }
    }
    if (p1) {
      if (p1.price < lo) lo = p1.price;
      if (p1.price > hi) hi = p1.price;
    }
    if (p2) {
      if (p2.price < lo) lo = p2.price;
      if (p2.price > hi) hi = p2.price;
    }
    const pad = (hi - lo) * 0.08 || hi * 0.01 || 1;
    return { minPrice: lo - pad, maxPrice: hi + pad, maxVol: mv || 1 };
  }, [visible, showBB, indicators.bb, indicators.bbOffset, p1, p2]);

  const xForIndex = (idx: number) =>
    padLeft + (idx + 0.5) * (chartW / Math.max(totalSlots, 1));

  const yForPrice = (price: number) => {
    const ratio = (price - minPrice) / Math.max(maxPrice - minPrice, 1e-12);
    return padTop + (1 - ratio) * mainH;
  };

  const priceForY = (y: number) => {
    const clamped = Math.max(padTop, Math.min(padTop + mainH, y));
    const ratio = 1 - (clamped - padTop) / mainH;
    return minPrice + ratio * (maxPrice - minPrice);
  };

  const timeForIndex = (idx: number) => {
    if (visible.length === 0) return Date.now();
    if (idx >= 0 && idx < visible.length) return visible[idx].time;
    const last = visible[visible.length - 1].time;
    return last + (idx - (visible.length - 1)) * tfMs;
  };

  const xForTime = (time: number) => {
    if (visible.length < 2) return padLeft;
    const first = visible[0].time;
    const diffBars = (time - first) / tfMs;
    return padLeft + (diffBars + 0.5) * (chartW / Math.max(totalSlots, 1));
  };

  const getPointerCoords = (e: React.PointerEvent<SVGSVGElement>): TrendlinePoint | null => {
    const svg = svgRef.current;
    if (!svg || visible.length === 0) return null;
    const rect = svg.getBoundingClientRect();
    const sx = ((e.clientX - rect.left) / rect.width) * VIEW_W;
    const sy = ((e.clientY - rect.top) / rect.height) * height;
    if (sy < padTop || sy > padTop + mainH) return null;
    const slotW = chartW / Math.max(totalSlots, 1);
    const idx = Math.round((sx - padLeft) / slotW - 0.5);
    const clampedIdx = Math.max(0, Math.min(totalSlots - 1, idx));
    if (clampedIdx < visible.length) setHoverIdx(clampedIdx);
    return {
      time: timeForIndex(clampedIdx),
      price: Number(priceForY(sy).toPrecision(8)),
    };
  };

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const pt = getPointerCoords(e);
    if (pt) setHoverPt(pt);
  };

  const handlePointerDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drawMode || !onChangeTrendline) return;
    const pt = getPointerCoords(e);
    if (!pt) return;
    if (!p1 || (p1 && p2)) {
      onChangeTrendline(pt, null);
    } else {
      // Ensure p1.time <= p2.time for clean slope readability
      if (pt.time < p1.time) {
        onChangeTrendline(pt, p1);
      } else {
        onChangeTrendline(p1, pt);
      }
    }
  };

  const buildPolyline = (series: Array<number | null>) => {
    const pts: string[] = [];
    for (let i = 0; i < series.length; i++) {
      const v = series[i];
      if (v === null) continue;
      pts.push(`${xForIndex(i).toFixed(1)},${yForPrice(v).toFixed(1)}`);
    }
    return pts.join(' ');
  };

  if (visible.length === 0) {
    return (
      <div
        className="flex items-center justify-center rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B0E14] text-sm text-slate-500 dark:text-slate-400"
        style={{ height }}
      >
        داده کندل برای نمایش نمودار موجود نیست.
      </div>
    );
  }

  const slotW = chartW / Math.max(totalSlots, 1);
  const candleW = Math.max(2.2, Math.min(8, slotW * 0.66));
  const lastCandle = visible[visible.length - 1];
  const lastY = yForPrice(lastCandle.close);
  const lastBull = lastCandle.close >= lastCandle.open;

  // Price ticks
  const priceTicks = 5;
  const ticks = Array.from({ length: priceTicks }, (_, i) => {
    const v = minPrice + ((maxPrice - minPrice) * i) / (priceTicks - 1);
    return { val: v, y: yForPrice(v) };
  });

  // Active trendline ray coordinates
  const activeP2 = p2 ?? (drawMode && p1 && hoverPt && hoverPt.time !== p1.time ? hoverPt : null);
  const projectedRightTime = timeForIndex(totalSlots - 1);
  const projectedLeftTime = p1 ? Math.min(p1.time, activeP2?.time ?? p1.time) : 0;
  const lineRightPrice = p1 && activeP2 ? evalTrendlinePrice(p1, activeP2, projectedRightTime) : null;
  const lineLeftPrice = p1 && activeP2 ? evalTrendlinePrice(p1, activeP2, projectedLeftTime) : null;

  const hoverCandle = hoverIdx !== null ? visible[hoverIdx] : null;
  const rsiTop = padTop + mainH + 14;

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B0E14] select-none">
      {/* Compact OHLC Readout */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800/80 px-3.5 py-2 text-[11px] font-mono tabular-nums" dir="ltr">
        <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-300">
          <span>
            O:{' '}
            <strong className="text-slate-900 dark:text-slate-100">
              {formatPrice((hoverCandle ?? lastCandle).open, persianDigits)}
            </strong>
          </span>
          <span>
            H:{' '}
            <strong className="text-emerald-600 dark:text-emerald-400">
              {formatPrice((hoverCandle ?? lastCandle).high, persianDigits)}
            </strong>
          </span>
          <span>
            L:{' '}
            <strong className="text-rose-600 dark:text-rose-400">
              {formatPrice((hoverCandle ?? lastCandle).low, persianDigits)}
            </strong>
          </span>
          <span>
            C:{' '}
            <strong className="text-slate-900 dark:text-slate-100">
              {formatPrice((hoverCandle ?? lastCandle).close, persianDigits)}
            </strong>
          </span>
        </div>
        <div className="text-slate-500 dark:text-slate-400" dir="rtl">
          {hoverCandle ? formatChartDateTime(hoverCandle.time) : drawMode ? (p1 && !p2 ? 'نقطه دوم ترندلاین را لمس کنید' : 'نقطه اول را روی نمودار انتخاب کنید') : 'آخرین کندل'}
        </div>
      </div>

      <svg
        ref={svgRef}
        viewBox={`0 0 ${VIEW_W} ${height}`}
        className={`block w-full touch-none ${drawMode ? 'cursor-crosshair' : 'cursor-default'}`}
        style={{ height: 'auto', maxHeight: height + 100 }}
        onPointerMove={handlePointerMove}
        onPointerDown={handlePointerDown}
        onPointerLeave={() => {
          setHoverIdx(null);
          setHoverPt(null);
        }}
      >
        <defs>
          <clipPath id="chart-clip">
            <rect x={padLeft} y={padTop} width={chartW} height={mainH} />
          </clipPath>
        </defs>

        {/* Horizontal grid lines & Y-axis labels */}
        {ticks.map((t, i) => (
          <g key={i}>
            <line
              x1={padLeft}
              y1={t.y}
              x2={padLeft + chartW}
              y2={t.y}
              stroke={gridColor}
              strokeWidth={1}
            />
            <text
              x={padLeft + chartW + 8}
              y={t.y + 3.5}
              fill={axisText}
              fontSize="10"
              fontFamily="JetBrains Mono, monospace"
            >
              {formatPrice(t.val, false)}
            </text>
          </g>
        ))}

        {/* Vertical X-axis ticks */}
        {[0, 0.25, 0.5, 0.75].map((frac, i) => {
          const idx = Math.floor(frac * (visible.length - 1));
          const c = visible[idx];
          if (!c) return null;
          const x = xForIndex(idx);
          return (
            <g key={i}>
              <line x1={x} y1={padTop} x2={x} y2={padTop + mainH} stroke={gridColor} strokeWidth={1} />
              <text
                x={x}
                y={height - 7}
                fill={axisText}
                fontSize="10"
                textAnchor="middle"
                fontFamily="JetBrains Mono, monospace"
              >
                {formatChartTime(c.time)}
              </text>
            </g>
          );
        })}

        <g clipPath="url(#chart-clip)">
          {/* Volume bars */}
          {visible.map((c, i) => {
            const x = xForIndex(i);
            const vh = (c.volume / maxVol) * (mainH * 0.16);
            const bull = c.close >= c.open;
            return (
              <rect
                key={`v-${c.time}`}
                x={x - candleW / 2}
                y={padTop + mainH - vh}
                width={candleW}
                height={Math.max(1, vh)}
                fill={bull ? 'rgba(16,185,129,0.18)' : 'rgba(244,63,94,0.18)'}
              />
            );
          })}

          {/* Bollinger Bands */}
          {showBB && indicators.bb && (
            <>
              <polyline
                fill="none"
                stroke="#6366F1"
                strokeOpacity="0.65"
                strokeWidth="1.2"
                points={buildPolyline(indicators.bb.upper.slice(indicators.bbOffset))}
              />
              <polyline
                fill="none"
                stroke="#6366F1"
                strokeOpacity="0.35"
                strokeDasharray="3 3"
                strokeWidth="1"
                points={buildPolyline(indicators.bb.middle.slice(indicators.bbOffset))}
              />
              <polyline
                fill="none"
                stroke="#6366F1"
                strokeOpacity="0.65"
                strokeWidth="1.2"
                points={buildPolyline(indicators.bb.lower.slice(indicators.bbOffset))}
              />
            </>
          )}

          {/* Candlesticks */}
          {visible.map((c, i) => {
            const x = xForIndex(i);
            const bull = c.close >= c.open;
            const color = bull ? '#10B981' : '#F43F5E';
            const yH = yForPrice(c.high);
            const yL = yForPrice(c.low);
            const yO = yForPrice(c.open);
            const yC = yForPrice(c.close);
            const bodyTop = Math.min(yO, yC);
            const bodyH = Math.max(1.5, Math.abs(yC - yO));
            return (
              <g key={c.time}>
                <line x1={x} y1={yH} x2={x} y2={yL} stroke={color} strokeWidth={1.2} />
                <rect
                  x={x - candleW / 2}
                  y={bodyTop}
                  width={candleW}
                  height={bodyH}
                  rx={0.6}
                  fill={color}
                />
              </g>
            );
          })}

          {/* EMA 20 */}
          {showEma20 && (
            <polyline
              fill="none"
              stroke="#3B82F6"
              strokeWidth="1.6"
              points={buildPolyline(indicators.ema20)}
            />
          )}

          {/* SMA 50 */}
          {showSma50 && (
            <polyline
              fill="none"
              stroke="#F59E0B"
              strokeWidth="1.6"
              points={buildPolyline(indicators.sma50)}
            />
          )}

          {/* Existing Alarms overlay */}
          {existingAlarms.map((a) => {
            if (a.type === 'price' && a.targetPrice) {
              const y = yForPrice(a.targetPrice);
              return (
                <line
                  key={a.id}
                  x1={padLeft}
                  y1={y}
                  x2={padLeft + chartW}
                  y2={y}
                  stroke={a.enabled ? '#F59E0B' : '#64748B'}
                  strokeDasharray="5 4"
                  strokeWidth={1.3}
                />
              );
            }
            if (a.type === 'trendline' && a.p1 && a.p2) {
              const x1 = xForTime(a.p1.time);
              const x2 = xForTime(projectedRightTime);
              const y1 = yForPrice(a.p1.price);
              const y2 = yForPrice(evalTrendlinePrice(a.p1, a.p2, projectedRightTime));
              return (
                <line
                  key={a.id}
                  x1={x1}
                  y1={y1}
                  x2={x2}
                  y2={y2}
                  stroke={a.enabled ? '#38BDF8' : '#64748B'}
                  strokeWidth={1.6}
                  strokeDasharray="6 3"
                />
              );
            }
            return null;
          })}

          {/* Current live price horizontal line */}
          <line
            x1={padLeft}
            y1={lastY}
            x2={padLeft + chartW}
            y2={lastY}
            stroke={lastBull ? '#10B981' : '#F43F5E'}
            strokeOpacity="0.55"
            strokeDasharray="2 3"
            strokeWidth={1}
          />

          {/* Interactive trendline ray */}
          {p1 && activeP2 && lineLeftPrice !== null && lineRightPrice !== null && (
            <line
              x1={xForTime(projectedLeftTime)}
              y1={yForPrice(lineLeftPrice)}
              x2={xForTime(projectedRightTime)}
              y2={yForPrice(lineRightPrice)}
              stroke="#3B82F6"
              strokeWidth={2.2}
              strokeDasharray={p2 ? undefined : '5 4'}
            />
          )}

          {/* Trendline anchor points */}
          {p1 && (
            <circle
              cx={xForTime(p1.time)}
              cy={yForPrice(p1.price)}
              r={5.5}
              fill="#3B82F6"
              stroke="#FFFFFF"
              strokeWidth={2}
            />
          )}
          {p2 && (
            <circle
              cx={xForTime(p2.time)}
              cy={yForPrice(p2.price)}
              r={5.5}
              fill="#10B981"
              stroke="#FFFFFF"
              strokeWidth={2}
            />
          )}

          {/* Crosshair */}
          {hoverIdx !== null && (
            <line
              x1={xForIndex(hoverIdx)}
              y1={padTop}
              x2={xForIndex(hoverIdx)}
              y2={padTop + mainH}
              stroke={isDark ? 'rgba(148,163,184,0.35)' : 'rgba(15,23,42,0.25)'}
              strokeDasharray="3 3"
              strokeWidth={1}
            />
          )}
          {drawMode && hoverPt && (
            <line
              x1={padLeft}
              y1={yForPrice(hoverPt.price)}
              x2={padLeft + chartW}
              y2={yForPrice(hoverPt.price)}
              stroke="rgba(59,130,246,0.4)"
              strokeDasharray="3 3"
              strokeWidth={1}
            />
          )}
        </g>

        {/* Current price pill on right axis */}
        <g transform={`translate(${padLeft + chartW + 2}, ${Math.max(padTop, Math.min(padTop + mainH - 16, lastY - 8))})`}>
          <rect
            width={70}
            height={17}
            rx={4}
            fill={lastBull ? '#10B981' : '#F43F5E'}
          />
          <text
            x={35}
            y={12}
            textAnchor="middle"
            fill="#FFFFFF"
            fontSize="9.5"
            fontWeight="600"
            fontFamily="JetBrains Mono, monospace"
          >
            {formatPrice(lastCandle.close, false)}
          </text>
        </g>

        {/* Optional RSI sub-pane */}
        {showRsi && (
          <g>
            <line
              x1={padLeft}
              y1={rsiTop}
              x2={padLeft + chartW}
              y2={rsiTop}
              stroke={gridColor}
              strokeWidth={1}
            />
            {[30, 70].map((lvl) => {
              const ry = rsiTop + (1 - lvl / 100) * rsiHeight;
              return (
                <g key={lvl}>
                  <line
                    x1={padLeft}
                    y1={ry}
                    x2={padLeft + chartW}
                    y2={ry}
                    stroke={lvl === 70 ? 'rgba(244,63,94,0.35)' : 'rgba(16,185,129,0.35)'}
                    strokeDasharray="3 3"
                    strokeWidth={1}
                  />
                  <text
                    x={padLeft + chartW + 8}
                    y={ry + 3}
                    fill={axisText}
                    fontSize="9"
                    fontFamily="JetBrains Mono, monospace"
                  >
                    {lvl}
                  </text>
                </g>
              );
            })}
            <polyline
              fill="none"
              stroke="#A855F7"
              strokeWidth="1.5"
              points={indicators.rsi
                .map((v, i) =>
                  v === null ? '' : `${xForIndex(i).toFixed(1)},${(rsiTop + (1 - v / 100) * rsiHeight).toFixed(1)}`
                )
                .filter(Boolean)
                .join(' ')}
            />
            <text
              x={padLeft + 4}
              y={rsiTop + 11}
              fill="#A855F7"
              fontSize="9.5"
              fontWeight="600"
              fontFamily="JetBrains Mono, monospace"
            >
              RSI(14)
            </text>
          </g>
        )}
      </svg>
    </div>
  );
};

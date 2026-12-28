import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Card } from "../ui/Card";
import { SegmentedControl } from "../ui/SegmentedControl";
import { StateMessage } from "../ui/StateMessage";
import { buildChartModel, type ChartRow } from "../../lib/chartData";
import { HarvestPriceRing, type RingStats } from "./HarvestPriceRing";
import { HarvestCalendarHeatmap } from "../dashboard/HarvestCalendarHeatmap";
import type { AnomalyFlagEntry, ForecastPoint, PriceRange, SeriesPoint } from "../../api/types";

type ChartMode = "timeline" | "ring" | "calendar";

const RANGE_OPTIONS: Array<{ value: PriceRange; label: string }> = [
  { value: "30D", label: "30D" },
  { value: "90D", label: "90D" },
  { value: "1Y", label: "1Y" },
];

const MODE_OPTIONS: Array<{ value: ChartMode; label: string }> = [
  { value: "timeline", label: "Timeline" },
  { value: "ring", label: "Ring" },
  { value: "calendar", label: "Calendar" },
];

const DAY_MS = 86_400_000;
const MONO = "var(--font-mono)";
const rupees = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;

const formatShort = (t: number, range: PriceRange) =>
  new Date(t).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    day: range === "1Y" ? undefined : "numeric",
    month: "short",
    year: range === "1Y" ? "2-digit" : undefined,
  });

const formatLong = (t: number) =>
  new Date(t).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

/** Evenly spaced day-aligned X ticks. */
function buildXTicks(minT: number, maxT: number, count: number): number[] {
  if (maxT <= minT) return [minT];
  const step = Math.max(DAY_MS, Math.round((maxT - minT) / (count - 1) / DAY_MS) * DAY_MS);
  const ticks: number[] = [];
  for (let t = minT; t <= maxT; t += step) ticks.push(t);
  return ticks;
}

/** Human-readable evenly spaced Y ticks. */
function buildYTicks(lo: number, hi: number, target = 5): number[] {
  if (!(hi > lo)) return [lo];
  const rough = (hi - lo) / target;
  const mag = 10 ** Math.floor(Math.log10(rough));
  const norm = rough / mag;
  const step = (norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 2.5 ? 2.5 : norm <= 5 ? 5 : 10) * mag;
  const start = Math.ceil(lo / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= hi; v += step) ticks.push(v);
  return ticks;
}

/** Linear-interpolation quantile on a pre-sorted ascending array. */
function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  const next = sorted[base + 1];
  return next !== undefined ? sorted[base]! + rest * (next - sorted[base]!) : sorted[base]!;
}

interface HistogramBin {
  lo: number;
  hi: number;
  count: number;
}

/** Builds real frequency buckets across the visible observed daily prices. */
function buildHistogram(values: number[], binCount: number): { bins: HistogramBin[]; maxCount: number } {
  if (values.length === 0) return { bins: [], maxCount: 0 };
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  if (!(hi > lo)) {
    return { bins: [{ lo: lo - 1, hi: hi + 1, count: values.length }], maxCount: values.length };
  }
  const width = (hi - lo) / binCount;
  const bins: HistogramBin[] = Array.from({ length: binCount }, (_, i) => ({
    lo: lo + i * width,
    hi: i === binCount - 1 ? hi : lo + (i + 1) * width,
    count: 0,
  }));
  for (const v of values) {
    const idx = Math.min(binCount - 1, Math.max(0, Math.floor((v - lo) / width)));
    bins[idx]!.count += 1;
  }
  const maxCount = Math.max(...bins.map((b) => b.count));
  return { bins, maxCount };
}

function TooltipRow({ label, value, strong = false }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-5">
      <span className="text-ink-muted">{label}</span>
      <span className={`font-mono ${strong ? "font-medium text-ink" : "text-ink"}`}>{value}</span>
    </div>
  );
}

/** Editorial pin callout for peak, trough, and largest anomaly. */
function PinBadge({
  x,
  y,
  text,
  tone,
  place,
  align,
  leader = false,
}: {
  x: number;
  y: number;
  text: string;
  tone: "ink" | "risk" | "stable";
  place: "above" | "below";
  align: "left" | "right" | "center";
  leader?: boolean;
}) {
  const fg =
    tone === "risk" ? "var(--color-risk)" : tone === "stable" ? "var(--color-stable)" : "var(--color-ink)";
  const bd =
    tone === "risk" ? "var(--color-risk)" : tone === "stable" ? "var(--color-stable)" : "var(--color-line-strong)";
  const boxW = Math.max(58, text.length * 6.2 + 12);
  const boxH = 18;
  const dy = leader ? (place === "above" ? -24 : 24) : place === "above" ? -18 : 18;
  const dx = leader ? (align === "left" ? -16 : align === "right" ? 16 : 0) : 0;
  const ax = x + dx;
  const ay = y + dy;
  const rx = align === "left" ? ax - boxW : align === "right" ? ax : ax - boxW / 2;
  const ry = ay - boxH / 2;

  return (
    <g pointerEvents="none" aria-hidden="true">
      {leader ? (
        <>
          <circle cx={x} cy={y} r={7.5} fill="none" stroke={bd} strokeWidth="1" strokeDasharray="2 2" />
          <line x1={x} y1={y} x2={ax} y2={ay} stroke={bd} strokeWidth="1" />
        </>
      ) : (
        <line
          x1={x}
          y1={y + (place === "above" ? -4 : 4)}
          x2={x}
          y2={place === "above" ? ry + boxH : ry}
          stroke={bd}
          strokeWidth="0.9"
          strokeOpacity="0.65"
        />
      )}
      <rect x={rx} y={ry} width={boxW} height={boxH} rx="3" fill="var(--color-paper-raised)" stroke={bd} strokeWidth="0.95" />
      <text
        x={rx + boxW / 2}
        y={ry + 12.2}
        textAnchor="middle"
        fill={fg}
        fontFamily={MONO}
        fontSize="9.5"
        fontWeight="500"
      >
        {text}
      </text>
    </g>
  );
}

interface PriceTrendChartProps {
  status: "loading" | "error" | "ready";
  stale?: boolean;
  onRetry?: () => void;
  series: SeriesPoint[];
  forecasts: ForecastPoint[];
  anomalies: AnomalyFlagEntry[];
  range: PriceRange;
  onRangeChange: (range: PriceRange) => void;
  subject: string;
  pair?: { marketId: string | null; commodityId: string | null };
}

export function PriceTrendChart({
  status,
  stale = false,
  onRetry,
  series,
  forecasts,
  anomalies,
  range,
  onRangeChange,
  subject,
  pair = { marketId: null, commodityId: null },
}: PriceTrendChartProps) {
  const [mode, setMode] = useState<ChartMode>("timeline");
  const [showSpine, setShowSpine] = useState(true);
  const [hoveredT, setHoveredT] = useState<number | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [measuredWidth, setMeasuredWidth] = useState(860);

  const uid = useId().replace(/:/g, "");
  const forecastHatchId = `forecast-hatch-${uid}`;

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const update = () => {
      const w = Math.floor(el.getBoundingClientRect().width);
      if (w > 0) setMeasuredWidth(w);
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [status, mode]);

  const model = useMemo(() => buildChartModel(series, forecasts, anomalies), [series, forecasts, anomalies]);
  const hasForecast = model.firstForecastT !== null;
  const hasRangeBand = model.rows.some((r) => r.range !== null);
  const hasForecastBand = model.rows.some((r) => r.forecastBand !== null);
  const hasData = series.length > 0;

  // Derived empirical stats from the visible real series (zero fabrication).
  const stats = useMemo(() => {
    if (series.length === 0) return null;
    const prices = series.map((p) => p.price).sort((a, b) => a - b);
    const sum = prices.reduce((acc, v) => acc + v, 0);
    const avg = sum / prices.length;
    const min = prices[0]!;
    const max = prices[prices.length - 1]!;
    const p25 = quantile(prices, 0.25);
    const p50 = quantile(prices, 0.5);
    const p75 = quantile(prices, 0.75);

    const historicalRows = model.rows.filter((r) => r.price !== null && !r.isForecast);
    const forecastRows = model.rows.filter((r) => r.isForecast && r.forecast !== null);
    const anomalyRows = historicalRows.filter((r) => r.anomaly !== null);

    let spreadSum = 0;
    let spreadCount = 0;
    let widestSpreadRow: ChartRow | null = null;
    let widestSpread = -1;
    for (const r of historicalRows) {
      if (!r.range) continue;
      const sp = r.range[1] - r.range[0];
      spreadSum += sp;
      spreadCount += 1;
      if (sp > widestSpread) {
        widestSpread = sp;
        widestSpreadRow = r;
      }
    }

    const peakRow = historicalRows.reduce<ChartRow | null>(
      (best, r) => (!best || (r.price ?? -Infinity) > (best.price ?? -Infinity) ? r : best),
      null,
    );
    const lowRow = historicalRows.reduce<ChartRow | null>(
      (best, r) => (!best || (r.price ?? Infinity) < (best.price ?? Infinity) ? r : best),
      null,
    );
    const largestAnomaly = anomalyRows.reduce<ChartRow | null>((best, r) => {
      if (!r.anomaly) return best;
      return !best?.anomaly || Math.abs(r.anomaly.deviationPct) > Math.abs(best.anomaly.deviationPct) ? r : best;
    }, null);

    const lastHistRow = historicalRows[historicalRows.length - 1] ?? null;
    const lastForecastRow = forecastRows[forecastRows.length - 1] ?? null;
    const latestPrice = lastHistRow?.price ?? prices[prices.length - 1]!;

    const percentileOf = (v: number) => {
      if (prices.length <= 1) return 50;
      let count = 0;
      for (const p of prices) if (p <= v) count += 1;
      return Math.round((count / prices.length) * 100);
    };

    const binCount = range === "30D" ? 12 : range === "90D" ? 16 : 20;
    const histogram = buildHistogram(prices, binCount);

    const ringStats: RingStats = {
      avg,
      min,
      max,
      p25,
      p50,
      p75,
      latestPrice,
      latestPctRank: percentileOf(latestPrice),
      avgSpread: spreadCount > 0 ? spreadSum / spreadCount : null,
      widestSpreadRow,
      largestAnomaly,
    };

    return {
      prices,
      avg,
      min,
      max,
      p25,
      p50,
      p75,
      historicalRows,
      forecastRows,
      anomalyRows,
      peakRow,
      lowRow,
      largestAnomaly,
      lastHistRow,
      lastForecastRow,
      latestPrice,
      latestPctRank: percentileOf(latestPrice),
      avgSpread: spreadCount > 0 ? spreadSum / spreadCount : null,
      widestSpreadRow,
      histogram,
      percentileOf,
      ringStats,
    };
  }, [series, model.rows, range]);

  // All interactive rows (historical + genuine forecasts).
  const interactiveRows = useMemo(
    () => (stats ? [...stats.historicalRows, ...stats.forecastRows] : []),
    [stats],
  );

  // Reset hover state when data pair/range changes so tooltip never lingers on a stale timestamp.
  useEffect(() => {
    setHoveredT(null);
  }, [range, subject, mode]);

  const activeRow = useMemo(() => {
    if (hoveredT === null) return null;
    return interactiveRows.find((r) => r.t === hoveredT) ?? null;
  }, [hoveredT, interactiveRows]);

  // Layout geometry for Timeline SVG.
  const W = Math.max(300, measuredWidth);
  const showSideHistogram = W >= 560;
  const H = showSideHistogram ? 344 : 292;
  const padTop = 30;
  const padBottom = 28;
  const padLeft = 10;
  const axisGap = showSideHistogram ? 62 : 56;
  const histW = showSideHistogram ? Math.min(138, Math.max(92, Math.round(W * 0.155))) : 0;
  const padRight = showSideHistogram ? 10 : 4;
  const plotLeft = padLeft;
  const plotW = Math.max(140, W - padLeft - axisGap - histW - padRight);
  const plotRight = plotLeft + plotW;
  const axisCenterX = plotRight + axisGap / 2;
  const histLeft = plotRight + axisGap;
  const plotTop = padTop;
  const plotH = H - padTop - padBottom;
  const plotBottom = plotTop + plotH;

  const yDomain: [number, number] = model.yDomain ?? [0, 100];
  const [yLo, yHi] = yDomain;
  const yOf = (v: number) => {
    if (!(yHi > yLo)) return plotTop + plotH / 2;
    return plotBottom - ((v - yLo) / (yHi - yLo)) * plotH;
  };
  const yTicks = useMemo(() => buildYTicks(yLo, yHi, 5), [yLo, yHi]);

  const firstT = model.rows[0]?.t ?? 0;
  const lastT = model.rows[model.rows.length - 1]?.t ?? firstT + DAY_MS;
  const timeSpan = Math.max(DAY_MS, lastT - firstT);
  const xPadPx = 6;
  const xOf = (t: number) => plotLeft + xPadPx + ((t - firstT) / timeSpan) * (plotW - xPadPx * 2);

  const xTicks = useMemo(() => {
    if (!hasData) return [];
    const desired = W < 480 ? 4 : W < 720 ? 5 : 6;
    return buildXTicks(firstT, lastT, desired);
  }, [hasData, firstT, lastT, W]);

  // Density focus: follows the hovered observed day, or rests on today's latest observed price.
  const focusPrice = activeRow && !activeRow.isForecast && activeRow.price !== null ? activeRow.price : stats?.latestPrice ?? null;
  const focusX = activeRow && !activeRow.isForecast ? xOf(activeRow.t) : stats?.lastHistRow ? xOf(stats.lastHistRow.t) : plotRight;
  const activeBinIdx = useMemo(() => {
    if (!stats || focusPrice === null) return -1;
    const { bins } = stats.histogram;
    for (let i = 0; i < bins.length; i++) {
      if (focusPrice >= bins[i]!.lo && (focusPrice < bins[i]!.hi || i === bins.length - 1)) return i;
    }
    return -1;
  }, [stats, focusPrice]);

  // Trend spine path (breaks across long gaps > 12 days so missing periods stay honest).
  const spinePath = useMemo(() => {
    if (!stats || stats.historicalRows.length === 0) return "";
    const parts: string[] = [];
    for (let i = 0; i < stats.historicalRows.length; i++) {
      const r = stats.historicalRows[i]!;
      const prev = stats.historicalRows[i - 1];
      const cmd = i === 0 || (prev && (r.t - prev.t) / DAY_MS > 12) ? "M" : "L";
      parts.push(`${cmd}${xOf(r.t).toFixed(1)},${yOf(r.price!).toFixed(1)}`);
    }
    return parts.join(" ");
  }, [stats, plotLeft, plotW, plotTop, plotH, firstT, timeSpan, yLo, yHi]);

  // Faint forecast midpoint connector path.
  const forecastLinePath = useMemo(() => {
    if (!stats || stats.forecastRows.length === 0 || !stats.lastHistRow) return "";
    const pts = [`M${xOf(stats.lastHistRow.t).toFixed(1)},${yOf(stats.lastHistRow.price!).toFixed(1)}`];
    for (const r of stats.forecastRows) {
      pts.push(`L${xOf(r.t).toFixed(1)},${yOf(r.forecast!).toFixed(1)}`);
    }
    return pts.join(" ");
  }, [stats, plotLeft, plotW, plotTop, plotH, firstT, timeSpan, yLo, yHi]);

  // Visual sizing tuned for each window density.
  const isDense = range === "1Y" || (stats?.historicalRows.length ?? 0) > 120;
  const rodWidth = isDense ? 1.3 : range === "90D" ? 1.9 : 2.5;
  const capHalf = isDense ? 0 : range === "90D" ? 2.1 : 3.2;

  // Collision-guarded editorial pins.
  const relX = (t: number) => (t - firstT) / timeSpan;
  const pinAlign = (t: number): "left" | "right" | "center" => {
    const x = relX(t);
    if (x > 0.68) return "left";
    if (x < 0.22) return "right";
    return "center";
  };

  const showPeakPin =
    stats?.peakRow !== null &&
    stats?.peakRow !== undefined &&
    stats.min < stats.max &&
    (!stats.largestAnomaly || Math.abs(relX(stats.peakRow.t) - relX(stats.largestAnomaly.t)) > 0.16);

  const showLowPin =
    stats?.lowRow !== null &&
    stats?.lowRow !== undefined &&
    stats.min < stats.max &&
    (!stats.largestAnomaly || Math.abs(relX(stats.lowRow.t) - relX(stats.largestAnomaly.t)) > 0.16);

  const largestFlipDown =
    stats?.largestAnomaly?.price !== null &&
    stats?.largestAnomaly?.price !== undefined &&
    yHi > yLo
      ? (stats.largestAnomaly.price - yLo) / (yHi - yLo) > 0.68
      : false;

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (interactiveRows.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const px = e.clientX - rect.left;
    if (px < plotLeft - 8 || px > plotRight + 10) {
      setHoveredT(null);
      return;
    }
    let bestRow = interactiveRows[0]!;
    let bestDist = Infinity;
    for (const r of interactiveRows) {
      const d = Math.abs(xOf(r.t) - px);
      if (d < bestDist) {
        bestDist = d;
        bestRow = r;
      }
    }
    setHoveredT(bestRow.t);
  };

  const handleKeyDown = (e: React.KeyboardEvent<SVGSVGElement>) => {
    if (interactiveRows.length === 0) return;
    const idx = activeRow ? interactiveRows.findIndex((r) => r.t === activeRow.t) : -1;
    if (e.key === "ArrowRight") {
      e.preventDefault();
      const next = idx < 0 ? interactiveRows.length - 1 : Math.min(interactiveRows.length - 1, idx + 1);
      setHoveredT(interactiveRows[next]!.t);
    } else if (e.key === "ArrowLeft") {
      e.preventDefault();
      const prev = idx < 0 ? interactiveRows.length - 1 : Math.max(0, idx - 1);
      setHoveredT(interactiveRows[prev]!.t);
    } else if (e.key === "Escape") {
      setHoveredT(null);
    }
  };

  const summary =
    hasData && stats
      ? `Price range-rod seismograph and density profile for ${subject}. ${series.length} days, range ${rupees(stats.min)} to ${rupees(stats.max)}, average ${rupees(stats.avg)}, latest ${rupees(stats.latestPrice)} (${stats.latestPctRank}th percentile).` +
        (hasForecast ? ` Includes a ${forecasts.length}-day bracketed forecast.` : "") +
        (model.anomalyCount > 0 ? ` ${model.anomalyCount} unusual price days flagged.` : "")
      : `Price chart for ${subject}: no data.`;

  const subtitle =
    hasData && stats
      ? [
          `Range ${rupees(stats.min)}–${rupees(stats.max)}`,
          `Avg ${rupees(stats.avg)}`,
          `P${stats.latestPctRank} today`,
          stats.avgSpread !== null ? `Avg spread ${rupees(stats.avgSpread)}` : null,
          model.anomalyCount > 0 ? `${model.anomalyCount} anomal${model.anomalyCount === 1 ? "y" : "ies"}` : null,
        ]
          .filter(Boolean)
          .join(" · ")
      : "Daily min–max range rods with window price distribution";

  // Tooltip anchoring (keeps popup cleanly inside the card even on 390px mobile).
  const activeX = activeRow ? xOf(activeRow.t) : 0;
  const activeY = activeRow ? yOf(activeRow.price ?? activeRow.forecast ?? stats?.avg ?? 0) : 0;
  const tooltipW = 216;
  const tooltipPlaceLeft = activeX > plotLeft + plotW * 0.58;
  const tooltipLeft = Math.min(
    Math.max(8, tooltipPlaceLeft ? activeX - tooltipW - 12 : activeX + 14),
    Math.max(8, W - tooltipW - 8),
  );
  const tooltipTop = Math.min(Math.max(10, activeY - 46), H - 150);

  return (
    <Card className="flex flex-col p-5">
      {/* Header */}
      <div className="mb-3.5 flex flex-wrap items-start justify-between gap-2.5">
        <div className="min-w-0">
          <h2 className="text-sm font-medium text-ink">
            {mode === "calendar" ? "Price calendar" : "Price spread & density"}
          </h2>
          <p className="truncate font-mono text-[11px] text-ink-muted">
            {mode === "calendar" ? `1-year daily price rhythm for ${subject || "selected pair"}` : subtitle}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <SegmentedControl options={MODE_OPTIONS} value={mode} onChange={setMode} ariaLabel="Chart view mode" />
          {mode !== "calendar" ? (
            <SegmentedControl options={RANGE_OPTIONS} value={range} onChange={onRangeChange} ariaLabel="Chart time range" />
          ) : (
            <span className="rounded-md border border-line bg-paper px-2.5 py-1 font-mono text-[11px] text-ink-muted">
              1Y fixed
            </span>
          )}
        </div>
      </div>

      {/* Body */}
      {mode === "calendar" ? (
        <HarvestCalendarHeatmap
          embedded
          pair={pair}
          subject={subject}
          sharedYearSeries={range === "1Y" && status === "ready" ? series : undefined}
          sharedYearAnomalies={range === "1Y" && status === "ready" ? anomalies : undefined}
        />
      ) : status === "loading" ? (
        <div className="h-80 animate-pulse rounded-md bg-paper-sunken sm:h-[344px]" aria-busy="true" aria-label="Loading chart" />
      ) : status === "error" ? (
        <StateMessage
          kind="error"
          title="Couldn't load the price history"
          action={onRetry ? { label: "Try again", onClick: onRetry } : undefined}
        >
          The data service didn't respond. Check that the API is running, then try again.
        </StateMessage>
      ) : !hasData || !stats ? (
        <StateMessage kind="empty" title="No price history for this market and commodity">
          Not every market reports every commodity. Try another market from the selector above, or open the Compare page to see which markets report this one.
        </StateMessage>
      ) : mode === "ring" ? (
        <div className={`transition-opacity duration-150 ${stale ? "opacity-50" : "opacity-100"}`}>
          <HarvestPriceRing
            rows={model.rows}
            yDomain={yDomain}
            stats={stats.ringStats}
            range={range}
            showSpine={showSpine}
            subject={subject}
            percentileOf={stats.percentileOf}
          />
        </div>
      ) : (
        <div
          ref={containerRef}
          className={`relative w-full transition-opacity duration-150 ${stale ? "opacity-50" : "opacity-100"}`}
        >
          <svg
            width={W}
            height={H}
            viewBox={`0 0 ${W} ${H}`}
            className="block w-full select-none overflow-visible outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2"
            role="img"
            tabIndex={0}
            aria-label={summary}
            onPointerMove={handlePointerMove}
            onPointerLeave={() => setHoveredT(null)}
            onKeyDown={handleKeyDown}
          >
            <defs>
              <pattern id={forecastHatchId} width="7" height="7" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
                <line x1="0" y1="0" x2="0" y2="7" stroke="var(--color-chart-forecast)" strokeOpacity="0.2" strokeWidth="1.05" />
              </pattern>
            </defs>

            {/* Horizontal gridlines spanning seismograph (and faintly behind histogram) */}
            {yTicks.map((v) => {
              const y = yOf(v);
              return (
                <g key={`yt-${v}`}>
                  <line
                    x1={plotLeft}
                    y1={y}
                    x2={plotRight}
                    y2={y}
                    stroke="var(--color-chart-grid)"
                    strokeDasharray="2 3"
                    strokeWidth="0.9"
                  />
                  {showSideHistogram && (
                    <>
                      <line x1={plotRight} y1={y} x2={plotRight + 4} y2={y} stroke="var(--color-line-strong)" strokeWidth="0.9" />
                      <line x1={histLeft - 4} y1={y} x2={histLeft} y2={y} stroke="var(--color-line-strong)" strokeWidth="0.9" />
                      <line
                        x1={histLeft}
                        y1={y}
                        x2={histLeft + histW}
                        y2={y}
                        stroke="var(--color-chart-grid)"
                        strokeOpacity="0.5"
                        strokeDasharray="2 3"
                        strokeWidth="0.8"
                      />
                    </>
                  )}
                  <text
                    x={showSideHistogram ? axisCenterX : plotRight + 8}
                    y={y + 3.4}
                    textAnchor={showSideHistogram ? "middle" : "start"}
                    fill="var(--color-ink-faint)"
                    fontFamily={MONO}
                    fontSize="10"
                  >
                    {rupees(v)}
                  </text>
                </g>
              );
            })}

            {/* Forecast hatched region */}
            {hasForecast && model.lastHistoricalT !== null && (
              <>
                <rect
                  x={xOf(model.lastHistoricalT)}
                  y={plotTop}
                  width={Math.max(4, plotRight - xOf(model.lastHistoricalT))}
                  height={plotH}
                  fill={`url(#${forecastHatchId})`}
                />
                <line
                  x1={xOf(model.lastHistoricalT)}
                  y1={plotTop}
                  x2={xOf(model.lastHistoricalT)}
                  y2={plotBottom}
                  stroke="var(--color-line-strong)"
                  strokeDasharray="2 3"
                  strokeWidth="1"
                />
                <text
                  x={xOf(model.lastHistoricalT) - 5}
                  y={plotTop - 10}
                  textAnchor="end"
                  fill="var(--color-ink-faint)"
                  fontFamily={MONO}
                  fontSize="8.8"
                  letterSpacing="0.06em"
                >
                  {plotRight - xOf(model.lastHistoricalT) < 58 ? "LATEST ·" : "LATEST"}
                </text>
                <text
                  x={plotRight - xOf(model.lastHistoricalT) < 58 ? plotRight : Math.min(plotRight - 2, xOf(model.lastHistoricalT) + 5)}
                  y={plotTop - 10}
                  textAnchor={plotRight - xOf(model.lastHistoricalT) < 58 ? "end" : "start"}
                  fill="var(--color-accent-strong)"
                  fontFamily={MONO}
                  fontSize="8.8"
                  letterSpacing="0.06em"
                >
                  {`${stats.forecastRows.length}D FCST`}
                </text>
              </>
            )}

            {/* Shared axis rules */}
            <line x1={plotLeft} y1={plotBottom} x2={plotRight} y2={plotBottom} stroke="var(--color-line-strong)" strokeWidth="0.95" />
            {showSideHistogram && (
              <line x1={histLeft} y1={plotTop} x2={histLeft} y2={plotBottom} stroke="var(--color-line-strong)" strokeWidth="0.95" />
            )}

            {/* Window average baseline spanning seismograph and density profile */}
            <line
              x1={plotLeft}
              y1={yOf(stats.avg)}
              x2={plotRight}
              y2={yOf(stats.avg)}
              stroke="var(--color-ink-muted)"
              strokeDasharray="4 4"
              strokeOpacity="0.65"
              strokeWidth="1"
            />
            {showSideHistogram && (
              <line
                x1={histLeft - 4}
                y1={yOf(stats.avg)}
                x2={histLeft + histW}
                y2={yOf(stats.avg)}
                stroke="var(--color-ink-muted)"
                strokeDasharray="3 3"
                strokeOpacity="0.5"
                strokeWidth="0.9"
              />
            )}
            <text
              x={plotLeft + 2}
              y={yOf(stats.avg) - 5}
              fill="var(--color-ink-muted)"
              fontFamily={MONO}
              fontSize="9.2"
              paintOrder="stroke"
              stroke="var(--color-paper-raised)"
              strokeWidth="3"
            >
              {`Avg ${rupees(stats.avg)}`}
            </text>

            {/* X-axis ticks */}
            {xTicks.map((t) => {
              const x = xOf(t);
              if (x < plotLeft || x > plotRight + 2) return null;
              return (
                <g key={`xt-${t}`}>
                  <line x1={x} y1={plotBottom} x2={x} y2={plotBottom + 4} stroke="var(--color-line-strong)" strokeWidth="0.95" />
                  <text
                    x={x}
                    y={plotBottom + 16}
                    textAnchor="middle"
                    fill="var(--color-ink-faint)"
                    fontFamily={MONO}
                    fontSize="10"
                  >
                    {formatShort(t, range)}
                  </text>
                </g>
              );
            })}

            {/* Optional whisper trend spine behind the range rods */}
            {showSpine && spinePath && (
              <path d={spinePath} fill="none" stroke="var(--color-ink)" strokeOpacity="0.2" strokeWidth="1.15" strokeLinejoin="round" />
            )}

            {/* Live vertical crosshair */}
            {activeRow && (
              <line
                x1={xOf(activeRow.t)}
                y1={plotTop}
                x2={xOf(activeRow.t)}
                y2={plotBottom}
                stroke="var(--color-ink-muted)"
                strokeWidth="1"
                strokeDasharray="2 2"
                strokeOpacity="0.8"
              />
            )}

            {/* Daily range rods (split delicately at window average: copper above, slate below) */}
            {stats.historicalRows.map((row) => {
              const x = xOf(row.t);
              const isHovered = activeRow?.t === row.t;
              const isWidest = stats.widestSpreadRow?.t === row.t && !isDense;
              const yPrice = yOf(row.price!);
              const aboveAvg = row.price! >= stats.avg;
              const rodStroke = isHovered ? 2.8 : isWidest ? rodWidth + 0.5 : rodWidth;

              return (
                <g key={`rod-${row.t}`}>
                  {row.range && (
                    <>
                      {row.range[0] < stats.avg && (
                        <line
                          x1={x}
                          y1={yOf(row.range[0])}
                          x2={x}
                          y2={yOf(Math.min(row.range[1], stats.avg))}
                          stroke="var(--color-ink-muted)"
                          strokeOpacity={isHovered ? 0.92 : isDense ? 0.34 : 0.44}
                          strokeWidth={rodStroke}
                          strokeLinecap="round"
                        />
                      )}
                      {row.range[1] > stats.avg && (
                        <line
                          x1={x}
                          y1={yOf(Math.max(row.range[0], stats.avg))}
                          x2={x}
                          y2={yOf(row.range[1])}
                          stroke="var(--color-accent)"
                          strokeOpacity={isHovered ? 0.98 : isDense ? 0.42 : 0.56}
                          strokeWidth={rodStroke}
                          strokeLinecap="round"
                        />
                      )}
                      {capHalf > 0 && (
                        <>
                          <line
                            x1={x - capHalf}
                            y1={yOf(row.range[0])}
                            x2={x + capHalf}
                            y2={yOf(row.range[0])}
                            stroke={row.range[0] >= stats.avg ? "var(--color-accent)" : "var(--color-ink-muted)"}
                            strokeOpacity={isHovered ? 0.95 : 0.42}
                            strokeWidth="1"
                          />
                          <line
                            x1={x - capHalf}
                            y1={yOf(row.range[1])}
                            x2={x + capHalf}
                            y2={yOf(row.range[1])}
                            stroke={row.range[1] >= stats.avg ? "var(--color-accent)" : "var(--color-ink-muted)"}
                            strokeOpacity={isHovered ? 0.95 : 0.5}
                            strokeWidth="1"
                          />
                        </>
                      )}
                    </>
                  )}

                  {/* Anomaly deviation stem + expected anchor */}
                  {row.anomaly && (
                    <>
                      <line
                        x1={x}
                        y1={yOf(row.anomaly.expected)}
                        x2={x}
                        y2={yPrice}
                        stroke={row.anomaly.deviationPct > 0 ? "var(--color-chart-anomaly)" : "var(--color-chart-anomaly-low)"}
                        strokeWidth={isHovered ? 2.2 : 1.5}
                        strokeOpacity="0.82"
                      />
                      {stats.anomalyRows.length <= 24 && (
                        <circle
                          cx={x}
                          cy={yOf(row.anomaly.expected)}
                          r={2.2}
                          fill="var(--color-paper-raised)"
                          stroke={row.anomaly.deviationPct > 0 ? "var(--color-chart-anomaly)" : "var(--color-chart-anomaly-low)"}
                          strokeWidth="1.05"
                        />
                      )}
                    </>
                  )}

                  {/* Modal/average price marker */}
                  {row.anomaly ? (
                    <circle
                      cx={x}
                      cy={yPrice}
                      r={isHovered ? 5.8 : Math.min(5.6, 3.3 + Math.abs(row.anomaly.deviationPct) / 20)}
                      fill={row.anomaly.deviationPct > 0 ? "var(--color-chart-anomaly)" : "var(--color-paper-raised)"}
                      stroke={row.anomaly.deviationPct > 0 ? "var(--color-paper-raised)" : "var(--color-chart-anomaly-low)"}
                      strokeWidth="1.45"
                    />
                  ) : isDense && !isHovered ? (
                    <line
                      x1={x - 1.4}
                      y1={yPrice}
                      x2={x + 1.4}
                      y2={yPrice}
                      stroke={aboveAvg ? "var(--color-ink)" : "var(--color-ink-muted)"}
                      strokeWidth="1.5"
                    />
                  ) : (
                    <circle
                      cx={x}
                      cy={yPrice}
                      r={isHovered ? 4.4 : 2.35}
                      fill={isHovered ? "var(--color-accent-strong)" : aboveAvg ? "var(--color-ink)" : "var(--color-ink-muted)"}
                      stroke="var(--color-paper-raised)"
                      strokeWidth={isHovered ? 1.5 : 0.9}
                    />
                  )}
                </g>
              );
            })}

            {/* 7-day forecast floating uncertainty brackets */}
            {forecastLinePath && (
              <path
                d={forecastLinePath}
                fill="none"
                stroke="var(--color-chart-forecast)"
                strokeWidth="1.25"
                strokeDasharray="3 3"
                strokeOpacity="0.72"
              />
            )}
            {stats.forecastRows.map((row) => {
              const x = xOf(row.t);
              const isHovered = activeRow?.t === row.t;
              const yMid = yOf(row.forecast!);
              return (
                <g key={`fc-${row.t}`}>
                  {row.forecastBand && (
                    <>
                      <line
                        x1={x}
                        y1={yOf(row.forecastBand[0])}
                        x2={x}
                        y2={yOf(row.forecastBand[1])}
                        stroke="var(--color-chart-forecast)"
                        strokeWidth={isHovered ? 2.4 : 1.5}
                        strokeDasharray={isHovered ? undefined : "2.5 2"}
                        strokeOpacity={isHovered ? 1 : 0.85}
                      />
                      <line
                        x1={x - 3.5}
                        y1={yOf(row.forecastBand[0])}
                        x2={x + 3.5}
                        y2={yOf(row.forecastBand[0])}
                        stroke="var(--color-chart-forecast)"
                        strokeWidth={isHovered ? 1.8 : 1.2}
                      />
                      <line
                        x1={x - 3.5}
                        y1={yOf(row.forecastBand[1])}
                        x2={x + 3.5}
                        y2={yOf(row.forecastBand[1])}
                        stroke="var(--color-chart-forecast)"
                        strokeWidth={isHovered ? 1.8 : 1.2}
                      />
                    </>
                  )}
                  <circle
                    cx={x}
                    cy={yMid}
                    r={isHovered ? 4.2 : 2.6}
                    fill="var(--color-paper-raised)"
                    stroke="var(--color-chart-forecast)"
                    strokeWidth="1.5"
                  />
                </g>
              );
            })}

            {/* Right-edge marginal price-density profile (shares exact same Y scale!) */}
            {showSideHistogram && (
              <g aria-hidden="true">
                <text
                  x={histLeft}
                  y={plotTop - 10}
                  fill="var(--color-ink-faint)"
                  fontFamily={MONO}
                  fontSize="8.8"
                  letterSpacing="0.06em"
                >
                  DENSITY
                </text>
                <text
                  x={histLeft + histW}
                  y={plotTop - 10}
                  textAnchor="end"
                  fill={activeRow && !activeRow.isForecast ? "var(--color-accent-strong)" : "var(--color-ink-muted)"}
                  fontFamily={MONO}
                  fontSize="9"
                  fontWeight="500"
                >
                  {focusPrice !== null ? `P${stats.percentileOf(focusPrice)}` : ""}
                </text>

                {/* Subtle IQR (P25–P75) vertical bracket hugging the left edge of the bars */}
                {stats.p75 > stats.p25 && (
                  <g>
                    <line
                      x1={histLeft - 1.5}
                      y1={yOf(stats.p75)}
                      x2={histLeft - 1.5}
                      y2={yOf(stats.p25)}
                      stroke="var(--color-ink)"
                      strokeOpacity="0.45"
                      strokeWidth="2.5"
                    />
                  </g>
                )}

                {/* Real frequency buckets */}
                {stats.histogram.bins.map((bin, i) => {
                  if (bin.count === 0) return null;
                  const yTop = yOf(bin.hi);
                  const yBot = yOf(bin.lo);
                  const barH = Math.max(2, yBot - yTop - 1.6);
                  const barW = Math.max(3, (bin.count / stats.histogram.maxCount) * (histW - 4));
                  const isActive = i === activeBinIdx;
                  return (
                    <g key={`bin-${i}`}>
                      <rect
                        x={histLeft + 1.5}
                        y={yTop + 0.8}
                        width={barW}
                        height={barH}
                        rx="1.5"
                        fill={isActive ? "var(--color-accent)" : "var(--color-ink)"}
                        fillOpacity={isActive ? 0.88 : 0.14}
                      />
                      {isActive && barH >= 9 && (
                        <text
                          x={histLeft + 5 + barW}
                          y={yTop + barH / 2 + 3.6}
                          fill="var(--color-accent-strong)"
                          fontFamily={MONO}
                          fontSize="8.5"
                          fontWeight="500"
                        >
                          {`${bin.count}d`}
                        </text>
                      )}
                    </g>
                  );
                })}

                {/* Live horizontal needle bridging seismograph straight into the active bucket */}
                {focusPrice !== null && (
                  <>
                    <line
                      x1={focusX}
                      y1={yOf(focusPrice)}
                      x2={histLeft + 1.5}
                      y2={yOf(focusPrice)}
                      stroke="var(--color-accent)"
                      strokeWidth="1"
                      strokeDasharray="2 2"
                      strokeOpacity={activeRow && !activeRow.isForecast ? 0.95 : 0.6}
                    />
                    <circle
                      cx={histLeft + 1.5}
                      cy={yOf(focusPrice)}
                      r="2.8"
                      fill="var(--color-accent)"
                      stroke="var(--color-paper-raised)"
                      strokeWidth="1"
                    />
                  </>
                )}

                <text
                  x={histLeft}
                  y={plotBottom + 16}
                  fill="var(--color-ink-faint)"
                  fontFamily={MONO}
                  fontSize="9"
                >
                  {`IQR ${rupees(stats.p25)}–${rupees(stats.p75)}`}
                </text>
              </g>
            )}

            {/* Editorial pins */}
            {showPeakPin && stats.peakRow && (
              <PinBadge
                x={xOf(stats.peakRow.t)}
                y={yOf(stats.peakRow.price!)}
                text={`High ${rupees(stats.peakRow.price!)}`}
                tone="ink"
                place="above"
                align={pinAlign(stats.peakRow.t)}
              />
            )}
            {showLowPin && stats.lowRow && (
              <PinBadge
                x={xOf(stats.lowRow.t)}
                y={yOf(stats.lowRow.price!)}
                text={`Low ${rupees(stats.lowRow.price!)}`}
                tone="ink"
                place="below"
                align={pinAlign(stats.lowRow.t)}
              />
            )}
            {stats.largestAnomaly?.anomaly && (
              <PinBadge
                x={xOf(stats.largestAnomaly.t)}
                y={yOf(stats.largestAnomaly.price!)}
                text={`${stats.largestAnomaly.anomaly.deviationPct > 0 ? "▲ +" : "▼ "}${stats.largestAnomaly.anomaly.deviationPct.toFixed(1)}%`}
                tone={stats.largestAnomaly.anomaly.deviationPct > 0 ? "risk" : "stable"}
                place={largestFlipDown ? "below" : "above"}
                align={relX(stats.largestAnomaly.t) > 0.56 ? "left" : "right"}
                leader
              />
            )}

            {/* Endpoint direct label for final forecast price */}
            {hasForecast && stats.lastForecastRow && stats.lastForecastRow.forecast !== null && (
              <text
                x={xOf(stats.lastForecastRow.t) - 6}
                y={yOf(stats.lastForecastRow.forecast) - 10}
                textAnchor="end"
                fill="var(--color-accent-strong)"
                fontFamily={MONO}
                fontSize="9.3"
                fontWeight="600"
                paintOrder="stroke"
                stroke="var(--color-paper-raised)"
                strokeWidth="3.5"
              >
                {`Fcst ${rupees(stats.lastForecastRow.forecast)}`}
              </text>
            )}
          </svg>

          {/* Mobile compact horizontal distribution strip (replaces side column on narrow viewports) */}
          {!showSideHistogram && (
            <div className="mt-2 rounded-md border border-line bg-paper/45 px-3 py-2">
              <div className="mb-1.5 flex items-baseline justify-between gap-2 font-mono text-[10px]">
                <span className="uppercase tracking-wider text-ink-faint">Price density ({range})</span>
                <span className="font-medium text-accent-strong">
                  {focusPrice !== null ? `${rupees(focusPrice)} · P${stats.percentileOf(focusPrice)}` : ""}
                </span>
              </div>
              <div className="flex h-7 items-end gap-[2px]" aria-hidden="true">
                {stats.histogram.bins.map((bin, i) => (
                  <div
                    key={`mb-${i}`}
                    className={`flex-1 rounded-t-[1px] ${i === activeBinIdx ? "bg-accent" : "bg-ink/20"}`}
                    style={{ height: `${bin.count === 0 ? 4 : Math.max(14, (bin.count / stats.histogram.maxCount) * 100)}%` }}
                  />
                ))}
              </div>
              <div className="mt-1 flex justify-between font-mono text-[9.5px] text-ink-faint">
                <span>{rupees(stats.min)}</span>
                <span>IQR {rupees(stats.p25)}–{rupees(stats.p75)}</span>
                <span>{rupees(stats.max)}</span>
              </div>
            </div>
          )}

          {/* Floating tooltip */}
          {activeRow && (
            <div
              className="pointer-events-none absolute z-10 min-w-52 rounded-md border border-line-strong/70 bg-paper-raised px-3 py-2.5 text-xs shadow-sm"
              style={{ left: `${tooltipLeft}px`, top: `${tooltipTop}px` }}
            >
              <p className="mb-1.5 border-b border-line pb-1 font-medium text-ink">{formatLong(activeRow.t)}</p>
              <div className="flex flex-col gap-0.5">
                {activeRow.price !== null && <TooltipRow label="Modal / avg price" value={rupees(activeRow.price)} strong />}
                {activeRow.price !== null && !activeRow.isForecast && (
                  <TooltipRow label="Window rank" value={`P${stats.percentileOf(activeRow.price)}`} />
                )}
                {activeRow.range && (
                  <>
                    <TooltipRow label="Min – max reported" value={`${rupees(activeRow.range[0])} – ${rupees(activeRow.range[1])}`} />
                    <TooltipRow label="Daily spread" value={rupees(activeRow.range[1] - activeRow.range[0])} />
                  </>
                )}
                {activeRow.isForecast && activeRow.forecast !== null && (
                  <TooltipRow label="Forecast" value={rupees(activeRow.forecast)} strong />
                )}
                {activeRow.forecastBand && (
                  <>
                    <TooltipRow label="Lower bound" value={rupees(activeRow.forecastBand[0])} />
                    <TooltipRow label="Upper bound" value={rupees(activeRow.forecastBand[1])} />
                  </>
                )}
              </div>
              {activeRow.anomaly && (
                <div className="mt-2 border-t border-line pt-2">
                  <p className={`mb-0.5 font-medium ${activeRow.anomaly.deviationPct > 0 ? "text-risk" : "text-stable"}`}>
                    {activeRow.anomaly.deviationPct > 0 ? "▲ Unusual spike" : "▼ Unusual dip"}
                  </p>
                  <TooltipRow label="Expected price" value={rupees(activeRow.anomaly.expected)} />
                  <TooltipRow
                    label="Deviation"
                    value={`${activeRow.anomaly.deviationPct > 0 ? "+" : ""}${activeRow.anomaly.deviationPct.toFixed(1)}%`}
                    strong
                  />
                </div>
              )}
              {activeRow.isForecast && <p className="mt-2 text-ink-faint">Model estimate, not a guaranteed price.</p>}
            </div>
          )}
        </div>
      )}

      {/* Legend (Timeline & Ring; Calendar renders its own legend above) */}
      {mode !== "calendar" && (
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-line pt-3 text-xs text-ink-muted">
        {hasRangeBand && (
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-3 w-[3px] rounded-full"
              style={{ background: "linear-gradient(to bottom, var(--color-accent) 0 50%, var(--color-ink-muted) 50% 100%)" }}
            />
            Daily min–max rod
          </span>
        )}
        <button
          type="button"
          aria-pressed={showSpine}
          onClick={() => setShowSpine((v) => !v)}
          className={`flex items-center gap-1.5 rounded px-1 py-0.5 transition-colors hover:text-ink ${showSpine ? "" : "opacity-55 line-through"}`}
          title="Toggle faint trend line connecting daily prices"
        >
          <span aria-hidden="true" className="inline-block h-px w-4 bg-ink/40" /> Trend spine
        </button>
        {hasForecast && (
          <span className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className="inline-block h-3 w-2 border-y border-chart-forecast"
              style={{
                background:
                  "linear-gradient(90deg, transparent 42%, var(--color-chart-forecast) 42% 58%, transparent 58%)",
              }}
            />
            {hasForecastBand ? (mode === "ring" ? "Forecast spokes" : "Forecast bracket") : "Forecast"}
          </span>
        )}
        {mode === "timeline" && (
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-2.5 w-3 rounded-[2px] bg-accent/85" />
            Today&apos;s density bucket
          </span>
        )}
        {model.anomalyCount > 0 && (
          <span className="flex items-center gap-1.5">
            <span aria-hidden="true" className="inline-block h-2.5 w-2.5 rounded-full bg-risk" /> Above expected
            <span aria-hidden="true" className="ml-1 inline-block h-2.5 w-2.5 rounded-full border-[1.5px] border-stable bg-paper-raised" /> Below expected
            <span aria-hidden="true" className="ml-1 inline-block h-3 w-px bg-ink-muted/70" /> Stem to expected
          </span>
        )}
      </div>
      )}
    </Card>
  );
}

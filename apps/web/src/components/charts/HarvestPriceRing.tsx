import { useId, useMemo, useState } from "react";
import type { ChartRow } from "../../lib/chartData";
import type { PriceRange } from "../../api/types";

const DAY_MS = 86_400_000;
const MONO = "var(--font-mono)";
const rupees = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const formatShort = (t: number) =>
  new Date(t).toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short" });

const formatLong = (t: number) =>
  new Date(t).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

/** Returns 0..1 position within the calendar year (UTC) so seasons stay anchored. */
function dayOfYearFraction(t: number): number {
  const d = new Date(t);
  const year = d.getUTCFullYear();
  const start = Date.UTC(year, 0, 1);
  const nextStart = Date.UTC(year + 1, 0, 1);
  return (t - start) / (nextStart - start);
}

function polarToCartesian(cx: number, cy: number, r: number, angleRad: number) {
  return { x: cx + r * Math.cos(angleRad), y: cy + r * Math.sin(angleRad) };
}

export interface RingStats {
  avg: number;
  min: number;
  max: number;
  p25: number;
  p50: number;
  p75: number;
  latestPrice: number;
  latestPctRank: number;
  avgSpread: number | null;
  widestSpreadRow: ChartRow | null;
  largestAnomaly: ChartRow | null;
}

interface HarvestPriceRingProps {
  rows: ChartRow[];
  yDomain: [number, number];
  stats: RingStats;
  range: PriceRange;
  showSpine: boolean;
  subject: string;
  percentileOf: (price: number) => number;
}

export function HarvestPriceRing({
  rows,
  yDomain,
  stats,
  range,
  showSpine,
  subject,
  percentileOf,
}: HarvestPriceRingProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const uid = useId().replace(/:/g, "");
  const ringHatchId = `ring-hatch-${uid}`;

  const SIZE = 420;
  const cx = SIZE / 2;
  const cy = SIZE / 2;
  const rInner = 84;
  const rOuter = 172;
  const [yLo, yHi] = yDomain;
  const rOf = (v: number) => {
    if (yHi <= yLo) return (rInner + rOuter) / 2;
    const clamped = Math.max(yLo, Math.min(yHi, v));
    return rInner + ((clamped - yLo) / (yHi - yLo)) * (rOuter - rInner);
  };

  const historicalRows = useMemo(() => rows.filter((r) => r.price !== null && !r.isForecast), [rows]);
  const forecastRows = useMemo(() => rows.filter((r) => r.isForecast && r.forecast !== null), [rows]);
  const firstT = historicalRows[0]?.t ?? 0;
  const lastHistT = historicalRows[historicalRows.length - 1]?.t ?? 0;
  const spanT = Math.max(DAY_MS, lastHistT - firstT);

  // Angle mapping:
  // - 1Y uses true calendar day-of-year (Jan at 12 o'clock, clockwise) so seasons align.
  // - 30D/90D sweeps a 312° open dial starting top-left with a clean 48° seam reserved for the 7d forecast & labels.
  const isYearClock = range === "1Y";
  const openArcStart = -Math.PI / 2 + (14 * Math.PI) / 180;
  const openArcSweep = (304 * Math.PI) / 180;

  const angleForHistorical = (t: number) => {
    if (isYearClock) {
      return -Math.PI / 2 + dayOfYearFraction(t) * Math.PI * 2;
    }
    return openArcStart + ((t - firstT) / spanT) * openArcSweep;
  };

  const forecastStepRad = isYearClock
    ? (DAY_MS / (365 * DAY_MS)) * Math.PI * 2
    : (Math.PI * 2 - openArcSweep) / Math.max(10, forecastRows.length + 5);

  const angleForForecast = (i: number) => {
    const anchor = angleForHistorical(lastHistT);
    return anchor + (i + 1) * (isYearClock ? forecastStepRad * 1.4 : forecastStepRad);
  };

  const plotted = useMemo(() => {
    const items: Array<{ row: ChartRow; angle: number; isForecast: boolean }> = [];
    for (const row of historicalRows) {
      items.push({ row, angle: angleForHistorical(row.t), isForecast: false });
    }
    forecastRows.forEach((row, i) => {
      items.push({ row, angle: angleForForecast(i), isForecast: true });
    });
    return items;
  }, [historicalRows, forecastRows, isYearClock, firstT, lastHistT, spanT]);

  // Whisper connecting polyline for historical beads (breaks cleanly across gaps > 10 days in 1Y).
  const spinePath = useMemo(() => {
    if (historicalRows.length === 0) return "";
    const parts: string[] = [];
    for (let i = 0; i < historicalRows.length; i++) {
      const r = historicalRows[i]!;
      const prev = historicalRows[i - 1];
      const gapDays = prev ? (r.t - prev.t) / DAY_MS : 0;
      const pt = polarToCartesian(cx, cy, rOf(r.price!), angleForHistorical(r.t));
      const cmd = i === 0 || gapDays > 12 ? "M" : "L";
      parts.push(`${cmd}${pt.x.toFixed(1)},${pt.y.toFixed(1)}`);
    }
    return parts.join(" ");
  }, [historicalRows, rInner, rOuter, yLo, yHi, isYearClock, firstT, spanT]);

  // Dashed forecast connector path bridging from the latest observed price.
  const forecastPath = useMemo(() => {
    if (forecastRows.length === 0 || historicalRows.length === 0) return "";
    const last = historicalRows[historicalRows.length - 1]!;
    const p0 = polarToCartesian(cx, cy, rOf(last.price!), angleForHistorical(last.t));
    const parts = [`M${p0.x.toFixed(1)},${p0.y.toFixed(1)}`];
    forecastRows.forEach((r, i) => {
      const pt = polarToCartesian(cx, cy, rOf(r.forecast!), angleForForecast(i));
      parts.push(`L${pt.x.toFixed(1)},${pt.y.toFixed(1)}`);
    });
    return parts.join(" ");
  }, [historicalRows, forecastRows, yLo, yHi, isYearClock, firstT, spanT]);

  // Subtle hatched forecast sector wedge.
  const forecastSectorPath = useMemo(() => {
    if (forecastRows.length === 0 || historicalRows.length === 0) return "";
    const a0 = angleForHistorical(lastHistT);
    const a1 = angleForForecast(forecastRows.length - 1) + (isYearClock ? 0.025 : 0.03);
    const r0 = rInner - 2;
    const r1 = rOuter + 2;
    const p0 = polarToCartesian(cx, cy, r1, a0);
    const p1 = polarToCartesian(cx, cy, r1, a1);
    const p2 = polarToCartesian(cx, cy, r0, a1);
    const p3 = polarToCartesian(cx, cy, r0, a0);
    const largeArc = a1 - a0 > Math.PI ? 1 : 0;
    return [
      `M${p0.x.toFixed(1)},${p0.y.toFixed(1)}`,
      `A${r1},${r1} 0 ${largeArc} 1 ${p1.x.toFixed(1)},${p1.y.toFixed(1)}`,
      `L${p2.x.toFixed(1)},${p2.y.toFixed(1)}`,
      `A${r0},${r0} 0 ${largeArc} 0 ${p3.x.toFixed(1)},${p3.y.toFixed(1)}`,
      "Z",
    ].join(" ");
  }, [historicalRows, forecastRows, isYearClock, firstT, lastHistT, spanT]);

  const rAvg = rOf(stats.avg);
  const rMin = rOf(stats.min);
  const rMax = rOf(stats.max);
  const latestAngle = angleForHistorical(lastHistT);

  const activeItem = hoveredIdx !== null ? plotted[hoveredIdx] ?? null : null;
  const activeRow = activeItem?.row ?? null;

  const handlePointerMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (plotted.length === 0) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - rect.left) / rect.width) * SIZE;
    const y = ((e.clientY - rect.top) / rect.height) * SIZE;
    const dx = x - cx;
    const dy = y - cy;
    const dist = Math.hypot(dx, dy);
    if (dist < rInner - 24 || dist > rOuter + 28) {
      setHoveredIdx(null);
      return;
    }
    const pointerAngle = Math.atan2(dy, dx);
    let bestIdx = 0;
    let bestDiff = Infinity;
    for (let i = 0; i < plotted.length; i++) {
      let diff = Math.abs(pointerAngle - plotted[i]!.angle);
      while (diff > Math.PI) diff = Math.abs(diff - Math.PI * 2);
      if (diff < bestDiff) {
        bestDiff = diff;
        bestIdx = i;
      }
    }
    setHoveredIdx(bestDiff < 0.3 ? bestIdx : null);
  };

  const handleKeyDown = (e: React.KeyboardEvent<SVGSVGElement>) => {
    if (plotted.length === 0) return;
    if (e.key === "ArrowRight" || e.key === "ArrowDown") {
      e.preventDefault();
      setHoveredIdx((prev) => (prev === null ? plotted.length - 1 : (prev + 1) % plotted.length));
    } else if (e.key === "ArrowLeft" || e.key === "ArrowUp") {
      e.preventDefault();
      setHoveredIdx((prev) => (prev === null ? plotted.length - 1 : (prev - 1 + plotted.length) % plotted.length));
    } else if (e.key === "Escape") {
      setHoveredIdx(null);
    }
  };

  const lastHist = historicalRows[historicalRows.length - 1] ?? null;
  const lastForecast = forecastRows[forecastRows.length - 1] ?? null;
  const centerDeltaVsAvg =
    stats.avg > 0 ? (((activeRow?.price ?? activeRow?.forecast ?? stats.latestPrice) - stats.avg) / stats.avg) * 100 : 0;

  return (
    <div className="grid items-center gap-4 md:grid-cols-[minmax(0,1fr)_224px] lg:grid-cols-[minmax(0,1fr)_252px]">
      {/* Centered polar harvest clock */}
      <div className="flex items-center justify-center">
        <svg
          viewBox={`0 0 ${SIZE} ${SIZE}`}
          className="h-auto w-full max-w-[390px] select-none outline-none focus-visible:ring-2 focus-visible:ring-accent focus-visible:ring-offset-2 sm:max-w-[404px]"
          role="img"
          tabIndex={0}
          aria-label={`Radial price ring for ${subject}. Latest ${rupees(stats.latestPrice)}, ${stats.latestPctRank}th percentile of ${range} range (${rupees(stats.min)} to ${rupees(stats.max)}). Use left and right arrow keys to inspect days.`}
          onPointerMove={handlePointerMove}
          onPointerLeave={() => setHoveredIdx(null)}
          onKeyDown={handleKeyDown}
        >
          <defs>
            <pattern id={ringHatchId} width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
              <line x1="0" y1="0" x2="0" y2="6" stroke="var(--color-chart-forecast)" strokeOpacity="0.22" strokeWidth="1" />
            </pattern>
          </defs>

          {/* Subtle outer rim and concentric reference rings */}
          <circle cx={cx} cy={cy} r={rOuter} fill="var(--color-paper)" fillOpacity="0.45" stroke="var(--color-line)" strokeWidth="0.9" />
          <circle cx={cx} cy={cy} r={rInner} fill="var(--color-paper-raised)" stroke="var(--color-line)" strokeWidth="0.9" />
          <circle cx={cx} cy={cy} r={rMin} fill="none" stroke="var(--color-chart-grid)" strokeWidth="0.8" />
          <circle cx={cx} cy={cy} r={rMax} fill="none" stroke="var(--color-chart-grid)" strokeWidth="0.8" />
          <circle
            cx={cx}
            cy={cy}
            r={rAvg}
            fill="none"
            stroke="var(--color-ink-muted)"
            strokeWidth="0.95"
            strokeDasharray="3 3"
            strokeOpacity="0.65"
          />

          {/* Hatched forecast sector */}
          {forecastSectorPath && <path d={forecastSectorPath} fill={`url(#${ringHatchId})`} />}

          {/* Calendar ticks */}
          {isYearClock
            ? MONTHS.map((m, i) => {
                const a = -Math.PI / 2 + (i / 12) * Math.PI * 2;
                const pIn = polarToCartesian(cx, cy, rOuter + 2, a);
                const pOut = polarToCartesian(cx, cy, rOuter + 8, a);
                const pLbl = polarToCartesian(cx, cy, rOuter + 21, a);
                return (
                  <g key={m}>
                    <line x1={pIn.x} y1={pIn.y} x2={pOut.x} y2={pOut.y} stroke="var(--color-line-strong)" strokeWidth="1" />
                    <text
                      x={pLbl.x}
                      y={pLbl.y + 3.2}
                      textAnchor="middle"
                      fill="var(--color-ink-faint)"
                      fontFamily={MONO}
                      fontSize="9.5"
                    >
                      {m}
                    </text>
                  </g>
                );
              })
            : [0, 0.25, 0.5, 0.75, 1].map((f) => {
                const t = firstT + f * spanT;
                const a = openArcStart + f * openArcSweep;
                const pIn = polarToCartesian(cx, cy, rOuter + 2, a);
                const pOut = polarToCartesian(cx, cy, rOuter + 8, a);
                const pLbl = polarToCartesian(cx, cy, rOuter + 21, a);
                return (
                  <g key={f}>
                    <line x1={pIn.x} y1={pIn.y} x2={pOut.x} y2={pOut.y} stroke="var(--color-line-strong)" strokeWidth="1" />
                    <text
                      x={pLbl.x}
                      y={pLbl.y + 3.2}
                      textAnchor="middle"
                      fill="var(--color-ink-faint)"
                      fontFamily={MONO}
                      fontSize="9"
                    >
                      {formatShort(t)}
                    </text>
                  </g>
                );
              })}

          {/* Whisper trend ring */}
          {showSpine && spinePath && (
            <path d={spinePath} fill="none" stroke="var(--color-ink)" strokeOpacity="0.22" strokeWidth="1" strokeLinejoin="round" />
          )}

          {/* Latest-data radial hairline divider */}
          {lastHist && (
            <>
              <line
                x1={polarToCartesian(cx, cy, rInner - 5, latestAngle).x}
                y1={polarToCartesian(cx, cy, rInner - 5, latestAngle).y}
                x2={polarToCartesian(cx, cy, rOuter + 5, latestAngle).x}
                y2={polarToCartesian(cx, cy, rOuter + 5, latestAngle).y}
                stroke="var(--color-line-strong)"
                strokeWidth="1"
                strokeDasharray="2 3"
              />
            </>
          )}

          {/* Active radial crosshair guide */}
          {activeItem && (
            <line
              x1={polarToCartesian(cx, cy, rInner, activeItem.angle).x}
              y1={polarToCartesian(cx, cy, rInner, activeItem.angle).y}
              x2={polarToCartesian(cx, cy, rOuter, activeItem.angle).x}
              y2={polarToCartesian(cx, cy, rOuter, activeItem.angle).y}
              stroke="var(--color-ink-muted)"
              strokeWidth="1"
              strokeDasharray="2 2"
              strokeOpacity="0.85"
            />
          )}

          {/* Historical radial range spokes + anomaly stems */}
          {historicalRows.map((row, idx) => {
            const a = angleForHistorical(row.t);
            const isHovered = activeRow?.t === row.t && !activeItem?.isForecast;
            const aboveAvg = (row.price ?? stats.avg) >= stats.avg;
            const pBead = polarToCartesian(cx, cy, rOf(row.price!), a);

            return (
              <g key={`hr-${row.t}-${idx}`}>
                {row.range && (
                  <>
                    {/* Split spoke subtly at window avg */}
                    {row.range[0] < stats.avg && (
                      <line
                        x1={polarToCartesian(cx, cy, rOf(row.range[0]), a).x}
                        y1={polarToCartesian(cx, cy, rOf(row.range[0]), a).y}
                        x2={polarToCartesian(cx, cy, rOf(Math.min(row.range[1], stats.avg)), a).x}
                        y2={polarToCartesian(cx, cy, rOf(Math.min(row.range[1], stats.avg)), a).y}
                        stroke="var(--color-ink-muted)"
                        strokeOpacity={isHovered ? 0.9 : range === "1Y" ? 0.28 : 0.42}
                        strokeWidth={isHovered ? 2.4 : range === "1Y" ? 1.15 : 1.7}
                        strokeLinecap="round"
                      />
                    )}
                    {row.range[1] > stats.avg && (
                      <line
                        x1={polarToCartesian(cx, cy, rOf(Math.max(row.range[0], stats.avg)), a).x}
                        y1={polarToCartesian(cx, cy, rOf(Math.max(row.range[0], stats.avg)), a).y}
                        x2={polarToCartesian(cx, cy, rOf(row.range[1]), a).x}
                        y2={polarToCartesian(cx, cy, rOf(row.range[1]), a).y}
                        stroke="var(--color-accent)"
                        strokeOpacity={isHovered ? 0.95 : range === "1Y" ? 0.36 : 0.54}
                        strokeWidth={isHovered ? 2.4 : range === "1Y" ? 1.15 : 1.7}
                        strokeLinecap="round"
                      />
                    )}
                  </>
                )}

                {row.anomaly && (
                  <line
                    x1={polarToCartesian(cx, cy, rOf(row.anomaly.expected), a).x}
                    y1={polarToCartesian(cx, cy, rOf(row.anomaly.expected), a).y}
                    x2={pBead.x}
                    y2={pBead.y}
                    stroke={row.anomaly.deviationPct > 0 ? "var(--color-chart-anomaly)" : "var(--color-chart-anomaly-low)"}
                    strokeWidth={isHovered ? 2 : 1.3}
                    strokeOpacity={0.8}
                  />
                )}

                {row.anomaly ? (
                  <circle
                    cx={pBead.x}
                    cy={pBead.y}
                    r={isHovered ? 5.2 : Math.min(4.8, 2.7 + Math.abs(row.anomaly.deviationPct) / 22)}
                    fill={row.anomaly.deviationPct > 0 ? "var(--color-chart-anomaly)" : "var(--color-paper-raised)"}
                    stroke={row.anomaly.deviationPct > 0 ? "var(--color-paper-raised)" : "var(--color-chart-anomaly-low)"}
                    strokeWidth={1.3}
                  />
                ) : (
                  <circle
                    cx={pBead.x}
                    cy={pBead.y}
                    r={isHovered ? 4 : range === "1Y" ? 1.3 : 2}
                    fill={isHovered ? "var(--color-accent-strong)" : aboveAvg ? "var(--color-ink)" : "var(--color-ink-muted)"}
                    stroke={isHovered ? "var(--color-paper-raised)" : "none"}
                    strokeWidth={isHovered ? 1.4 : 0}
                  />
                )}
              </g>
            );
          })}

          {/* Forecast dashed path + radial uncertainty spokes */}
          {forecastPath && (
            <path
              d={forecastPath}
              fill="none"
              stroke="var(--color-chart-forecast)"
              strokeWidth="1.3"
              strokeDasharray="3 3"
              strokeOpacity="0.85"
            />
          )}
          {forecastRows.map((row, i) => {
            const a = angleForForecast(i);
            const isHovered = activeRow?.t === row.t && activeItem?.isForecast;
            const pMid = polarToCartesian(cx, cy, rOf(row.forecast!), a);
            return (
              <g key={`fr-${row.t}`}>
                {row.forecastBand && (
                  <line
                    x1={polarToCartesian(cx, cy, rOf(row.forecastBand[0]), a).x}
                    y1={polarToCartesian(cx, cy, rOf(row.forecastBand[0]), a).y}
                    x2={polarToCartesian(cx, cy, rOf(row.forecastBand[1]), a).x}
                    y2={polarToCartesian(cx, cy, rOf(row.forecastBand[1]), a).y}
                    stroke="var(--color-chart-forecast)"
                    strokeWidth={isHovered ? 2.4 : 1.5}
                    strokeDasharray={isHovered ? undefined : "2 1.5"}
                    strokeOpacity={isHovered ? 1 : 0.8}
                  />
                )}
                <circle
                  cx={pMid.x}
                  cy={pMid.y}
                  r={isHovered ? 3.8 : 2.1}
                  fill="var(--color-paper-raised)"
                  stroke="var(--color-chart-forecast)"
                  strokeWidth={1.4}
                />
              </g>
            );
          })}

          {/* Quiet radial scale caption at the bottom-inner seam */}
          <text
            x={cx}
            y={cy - rAvg + 10}
            textAnchor="middle"
            fill="var(--color-ink-faint)"
            fontFamily={MONO}
            fontSize="8.5"
            paintOrder="stroke"
            stroke="var(--color-paper-raised)"
            strokeWidth="2.5"
          >
            Avg {rupees(stats.avg)}
          </text>

          {/* Center live readout */}
          <g pointerEvents="none">
            <text
              x={cx}
              y={cy - 22}
              textAnchor="middle"
              fill="var(--color-ink-faint)"
              fontFamily={MONO}
              fontSize="9"
            >
              {activeRow
                ? activeItem?.isForecast
                  ? `FCST · ${formatShort(activeRow.t)}`
                  : formatLong(activeRow.t).replace(/, \d{4}$/, "")
                : lastHist
                  ? `LATEST · ${formatShort(lastHist.t)}`
                  : range}
            </text>
            <text
              x={cx}
              y={cy + 4}
              textAnchor="middle"
              fill={activeItem?.isForecast ? "var(--color-accent-strong)" : "var(--color-ink)"}
              fontFamily={MONO}
              fontSize="24"
              fontWeight="500"
            >
              {rupees(activeRow ? (activeRow.price ?? activeRow.forecast ?? stats.latestPrice) : stats.latestPrice)}
            </text>
            <text
              x={cx}
              y={cy + 22}
              textAnchor="middle"
              fill={
                activeRow?.anomaly
                  ? activeRow.anomaly.deviationPct > 0
                    ? "var(--color-risk)"
                    : "var(--color-stable)"
                  : "var(--color-ink-muted)"
              }
              fontFamily={MONO}
              fontSize="9.5"
            >
              {activeRow?.anomaly
                ? `${activeRow.anomaly.deviationPct > 0 ? "▲ +" : "▼ "}${activeRow.anomaly.deviationPct.toFixed(1)}% vs exp`
                : activeRow?.forecastBand
                  ? `${rupees(activeRow.forecastBand[0])}–${rupees(activeRow.forecastBand[1])}`
                  : activeRow?.range
                    ? `${rupees(activeRow.range[0])}–${rupees(activeRow.range[1])}`
                    : `P${stats.latestPctRank} · ${centerDeltaVsAvg >= 0 ? "+" : ""}${centerDeltaVsAvg.toFixed(1)}% vs avg`}
            </text>
            {activeRow && !activeItem?.isForecast && activeRow.price !== null && (
              <text
                x={cx}
                y={cy + 36}
                textAnchor="middle"
                fill="var(--color-ink-faint)"
                fontFamily={MONO}
                fontSize="8.5"
              >
                {`P${percentileOf(activeRow.price)} in ${range}`}
              </text>
            )}
            {!activeRow && lastForecast && lastForecast.forecast !== null && (
              <text
                x={cx}
                y={cy + 36}
                textAnchor="middle"
                fill="var(--color-accent-strong)"
                fontFamily={MONO}
                fontSize="8.5"
              >
                {`7d fcst ${rupees(lastForecast.forecast)}`}
              </text>
            )}
          </g>
        </svg>
      </div>

      {/* Side calibration rail (keeps ring uncrowded while surfacing exact window readings) */}
      <div className="flex flex-col gap-3 rounded-md border border-line bg-paper/45 p-3.5 text-xs">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-wider text-ink-faint">
            {isYearClock ? "Calendar dial" : `${range} dial`}
          </p>
          <p className="mt-1 text-ink-muted">
            {isYearClock
              ? "Each spoke sits at its true day-of-year angle so seasonal humps align around the clock."
              : "Spokes sweep clockwise across the selected window; the hatched seam holds the 7-day forecast."}
          </p>
        </div>

        <dl className="grid grid-cols-2 gap-x-3 gap-y-2.5 border-t border-line pt-3">
          <div>
            <dt className="text-[10.5px] text-ink-faint">Window rank</dt>
            <dd className="font-mono text-sm font-medium text-ink">P{stats.latestPctRank}</dd>
          </div>
          <div>
            <dt className="text-[10.5px] text-ink-faint">Median (P50)</dt>
            <dd className="font-mono text-sm text-ink">{rupees(stats.p50)}</dd>
          </div>
          <div>
            <dt className="text-[10.5px] text-ink-faint">Typical band</dt>
            <dd className="font-mono text-[11px] text-ink">
              {rupees(stats.p25)}–{rupees(stats.p75)}
            </dd>
          </div>
          <div>
            <dt className="text-[10.5px] text-ink-faint">Avg spread</dt>
            <dd className="font-mono text-[11px] text-ink">
              {stats.avgSpread !== null ? rupees(stats.avgSpread) : "—"}
            </dd>
          </div>
        </dl>

        {(stats.widestSpreadRow || stats.largestAnomaly) && (
          <div className="flex flex-col gap-1.5 border-t border-line pt-3 font-mono text-[10.5px] text-ink-muted">
            {stats.widestSpreadRow?.range && (
              <div className="flex items-baseline justify-between gap-2">
                <span>Widest day</span>
                <span className="text-ink">
                  {formatShort(stats.widestSpreadRow.t)} · {rupees(stats.widestSpreadRow.range[1] - stats.widestSpreadRow.range[0])}
                </span>
              </div>
            )}
            {stats.largestAnomaly?.anomaly && (
              <div className="flex items-baseline justify-between gap-2">
                <span>Top anomaly</span>
                <span className={stats.largestAnomaly.anomaly.deviationPct > 0 ? "text-risk" : "text-stable"}>
                  {formatShort(stats.largestAnomaly.t)} ·{" "}
                  {stats.largestAnomaly.anomaly.deviationPct > 0 ? "▲ +" : "▼ "}
                  {stats.largestAnomaly.anomaly.deviationPct.toFixed(1)}%
                </span>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

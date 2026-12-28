import { useMemo, useRef, useState } from "react";
import { Card } from "../ui/Card";
import { Badge } from "../ui/Badge";
import { StateMessage } from "../ui/StateMessage";
import { useAnomalyHistory, usePriceSeries } from "../../hooks/usePriceIntelligence";
import type { AnomalyFlagEntry, SeriesPoint } from "../../api/types";

interface Pair {
  marketId: string | null;
  commodityId: string | null;
}

interface CalendarCell {
  iso: string;
  dayOfWeek: number;
  weekIdx: number;
  point: SeriesPoint | null;
  anomaly: AnomalyFlagEntry | null;
}

interface WeekColumn {
  key: string;
  monthLabel: string | null;
  cells: Array<CalendarCell | null>;
}

const DAY_MS = 86_400_000;
const rupees = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
const toIso = (t: number) => new Date(t).toISOString().slice(0, 10);
const parseIso = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);

const formatLong = (iso: string) =>
  new Date(parseIso(iso)).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    weekday: "short",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

const formatShortDate = (iso: string) =>
  new Date(parseIso(iso)).toLocaleDateString("en-IN", {
    timeZone: "UTC",
    day: "numeric",
    month: "short",
    year: "numeric",
  });

const formatMonth = (t: number) =>
  new Date(t).toLocaleDateString("en-IN", { timeZone: "UTC", month: "short" });

function cellColorClass(price: number, min: number, max: number): string {
  if (max <= min) return "bg-scale-3";
  const t = (price - min) / (max - min);
  if (t >= 0.75) return "bg-scale-4";
  if (t >= 0.5) return "bg-scale-3";
  if (t >= 0.25) return "bg-scale-2";
  return "bg-scale-1";
}

interface HarvestCalendarHeatmapProps {
  pair: Pair;
  subject: string;
  sharedYearSeries?: SeriesPoint[];
  sharedYearAnomalies?: AnomalyFlagEntry[];
  /** Render directly inside the hero chart card without a nested card frame or duplicate title. */
  embedded?: boolean;
}

export function HarvestCalendarHeatmap({
  pair,
  subject,
  sharedYearSeries,
  sharedYearAnomalies,
  embedded = false,
}: HarvestCalendarHeatmapProps) {
  const [showAnomalies, setShowAnomalies] = useState(true);
  const [activeIsoState, setActiveIsoState] = useState<string | null>(null);
  const cellRefs = useRef<Map<string, HTMLButtonElement>>(new Map());

  const skipFetch = sharedYearSeries !== undefined;
  const fetchedSeries = usePriceSeries(skipFetch ? { marketId: null, commodityId: null } : pair, "1Y");
  const seriesPoints = skipFetch
    ? sharedYearSeries
    : fetchedSeries.status === "ok"
      ? fetchedSeries.data.data.points
      : [];
  const firstDate = seriesPoints[0]?.date.slice(0, 10) ?? null;

  const skipAnomalyFetch = sharedYearAnomalies !== undefined;
  const fetchedAnomalies = useAnomalyHistory(skipAnomalyFetch ? { marketId: null, commodityId: null } : pair, firstDate);
  const anomalyList = skipAnomalyFetch
    ? sharedYearAnomalies
    : fetchedAnomalies.status === "ok"
      ? fetchedAnomalies.data.data
      : [];

  const status: "loading" | "error" | "ready" = skipFetch
    ? "ready"
    : fetchedSeries.status === "error"
      ? "error"
      : fetchedSeries.status === "ok"
        ? "ready"
        : "loading";

  const stale = !skipFetch && fetchedSeries.status === "ok" && Boolean(fetchedSeries.stale);

  const model = useMemo(() => {
    if (seriesPoints.length === 0) return null;

    const pointByDate = new Map<string, SeriesPoint>();
    let minPrice = Infinity;
    let maxPrice = -Infinity;
    let peakPoint = seriesPoints[0]!;
    let troughPoint = seriesPoints[0]!;

    for (const p of seriesPoints) {
      const iso = p.date.slice(0, 10);
      pointByDate.set(iso, p);
      if (p.price < minPrice) {
        minPrice = p.price;
        troughPoint = p;
      }
      if (p.price > maxPrice) {
        maxPrice = p.price;
        peakPoint = p;
      }
    }

    const anomalyByDate = new Map<string, AnomalyFlagEntry>();
    for (const a of anomalyList) {
      if (a.isAnomaly) anomalyByDate.set(a.date.slice(0, 10), a);
    }

    const lastIso = seriesPoints[seriesPoints.length - 1]!.date.slice(0, 10);
    const endT = parseIso(lastIso);
    const startT = endT - 364 * DAY_MS;

    const startDow = new Date(startT).getUTCDay();
    const gridStartT = startT - startDow * DAY_MS;

    const weeks: WeekColumn[] = [];
    const orderedCells: CalendarCell[] = [];
    let lastLabeledMonth = -1;
    let anomalyCount = 0;

    let weekIdx = 0;
    for (let wt = gridStartT; wt <= endT; wt += 7 * DAY_MS) {
      const cells: Array<CalendarCell | null> = [];
      let monthLabel: string | null = null;

      for (let d = 0; d < 7; d++) {
        const t = wt + d * DAY_MS;
        if (t < startT || t > endT) {
          cells.push(null);
          continue;
        }
        const iso = toIso(t);
        const dt = new Date(t);
        const m = dt.getUTCMonth();
        if (m !== lastLabeledMonth && dt.getUTCDate() <= 7) {
          monthLabel = formatMonth(t);
          lastLabeledMonth = m;
        }
        const point = pointByDate.get(iso) ?? null;
        const anomaly = point ? anomalyByDate.get(iso) ?? null : null;
        if (anomaly) anomalyCount += 1;
        const cell: CalendarCell = { iso, dayOfWeek: d, weekIdx, point, anomaly };
        cells.push(cell);
        orderedCells.push(cell);
      }

      weeks.push({ key: toIso(wt), monthLabel, cells });
      weekIdx += 1;
    }

    return {
      weeks,
      orderedCells,
      startIso: toIso(startT),
      endIso: lastIso,
      daysReported: seriesPoints.length,
      minPrice,
      maxPrice,
      peakPoint,
      troughPoint,
      anomalyCount,
      pointByDate,
      anomalyByDate,
    };
  }, [seriesPoints, anomalyList]);

  // Roving tabIndex target so keyboard users Tab into the calendar ONCE and move with arrow keys.
  const activeIso =
    activeIsoState && model?.orderedCells.some((c) => c.iso === activeIsoState)
      ? activeIsoState
      : model?.endIso ?? null;
  const activePoint = activeIso && model ? model.pointByDate.get(activeIso) ?? null : null;
  const activeAnomaly = activeIso && model ? model.anomalyByDate.get(activeIso) ?? null : null;

  const focusCell = (iso: string) => {
    setActiveIsoState(iso);
    cellRefs.current.get(iso)?.focus();
  };

  const handleCellKeyDown = (e: React.KeyboardEvent<HTMLButtonElement>, cell: CalendarCell) => {
    if (!model) return;
    let deltaDays = 0;
    if (e.key === "ArrowLeft") deltaDays = -7;
    else if (e.key === "ArrowRight") deltaDays = 7;
    else if (e.key === "ArrowUp") deltaDays = -1;
    else if (e.key === "ArrowDown") deltaDays = 1;
    else if (e.key === "Home") {
      e.preventDefault();
      focusCell(model.startIso);
      return;
    } else if (e.key === "End") {
      e.preventDefault();
      focusCell(model.endIso);
      return;
    } else {
      return;
    }
    e.preventDefault();
    const targetIso = toIso(parseIso(cell.iso) + deltaDays * DAY_MS);
    if (model.orderedCells.some((c) => c.iso === targetIso)) {
      focusCell(targetIso);
    }
  };

  const content = (
    <>
      <div className={`${embedded ? "mb-3" : "mb-4"} flex flex-wrap items-center justify-between gap-2`}>
        <p className="text-xs text-ink-muted">
          {model
            ? `${formatShortDate(model.startIso)} – ${formatShortDate(model.endIso)} · use arrow keys to step by day or week`
            : "1-year daily price intensity and seasonal gaps"}
        </p>
        {model && model.anomalyCount > 0 && (
          <button
            type="button"
            aria-pressed={showAnomalies}
            onClick={() => setShowAnomalies((v) => !v)}
            className={`inline-flex items-center gap-1.5 rounded-md border px-2 py-0.5 text-[11px] font-medium transition-colors ${
              showAnomalies
                ? "border-risk/30 bg-risk-soft text-risk"
                : "border-line bg-paper-sunken text-ink-muted hover:text-ink"
            }`}
          >
            <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${showAnomalies ? "bg-risk" : "bg-ink-faint"}`} />
            Anomalies ({model.anomalyCount})
          </button>
        )}
      </div>

      {status === "loading" ? (
        <div className="h-44 animate-pulse rounded-md bg-paper-sunken" aria-busy="true" aria-label="Loading price calendar" />
      ) : status === "error" ? (
        <StateMessage
          compact
          kind="error"
          title="Couldn't load the price calendar"
          action={fetchedSeries.status === "error" ? { label: "Try again", onClick: fetchedSeries.retry } : undefined}
        >
          The data service didn't respond. Check that the API is running, then try again.
        </StateMessage>
      ) : !model ? (
        <StateMessage compact kind="empty" title="No 1-year history for this pair yet">
          The calendar fills in as daily price reports accumulate for this market and commodity.
        </StateMessage>
      ) : (
        <div className={`transition-opacity duration-150 ${stale ? "opacity-55" : "opacity-100"}`}>
          <div className="overflow-x-auto pb-2">
            <div className="inline-flex min-w-max gap-1.5">
              <div className="mr-1 grid grid-rows-7 gap-[3px] pt-5 font-mono text-[10px] text-ink-faint" aria-hidden="true">
                <span className="h-[13px] leading-[13px]" />
                <span className="h-[13px] leading-[13px]">Mon</span>
                <span className="h-[13px] leading-[13px]" />
                <span className="h-[13px] leading-[13px]">Wed</span>
                <span className="h-[13px] leading-[13px]" />
                <span className="h-[13px] leading-[13px]">Fri</span>
                <span className="h-[13px] leading-[13px]" />
              </div>

              <div className="flex gap-[3px]" role="grid" aria-label={`1-year daily price calendar for ${subject}`}>
                {model.weeks.map((week) => (
                  <div key={week.key} className="flex flex-col gap-[3px]">
                    <span className="h-4 whitespace-nowrap font-mono text-[10px] leading-none text-ink-muted">
                      {week.monthLabel ?? ""}
                    </span>
                    {week.cells.map((cell, rowIdx) => {
                      if (!cell) {
                        return <span key={`${week.key}-${rowIdx}`} className="h-[13px] w-[13px]" aria-hidden="true" />;
                      }
                      const isActive = cell.iso === activeIso;
                      const ringClass =
                        showAnomalies && cell.anomaly
                          ? cell.anomaly.deviationPct > 0
                            ? "ring-2 ring-inset ring-risk"
                            : "ring-2 ring-inset ring-stable"
                          : "";
                      const activeRing = isActive ? "outline outline-2 outline-offset-1 outline-ink" : "";

                      if (!cell.point) {
                        return (
                          <button
                            key={cell.iso}
                            ref={(el) => {
                              if (el) cellRefs.current.set(cell.iso, el);
                              else cellRefs.current.delete(cell.iso);
                            }}
                            type="button"
                            tabIndex={isActive ? 0 : -1}
                            onMouseEnter={() => setActiveIsoState(cell.iso)}
                            onFocus={() => setActiveIsoState(cell.iso)}
                            onKeyDown={(e) => handleCellKeyDown(e, cell)}
                            aria-label={`${formatLong(cell.iso)}: No report`}
                            className={`h-[13px] w-[13px] rounded-[2px] border border-line bg-paper-sunken focus-visible:outline-2 focus-visible:outline-accent ${activeRing}`}
                          />
                        );
                      }

                      return (
                        <button
                          key={cell.iso}
                          ref={(el) => {
                            if (el) cellRefs.current.set(cell.iso, el);
                            else cellRefs.current.delete(cell.iso);
                          }}
                          type="button"
                          tabIndex={isActive ? 0 : -1}
                          onMouseEnter={() => setActiveIsoState(cell.iso)}
                          onFocus={() => setActiveIsoState(cell.iso)}
                          onKeyDown={(e) => handleCellKeyDown(e, cell)}
                          aria-label={`${formatLong(cell.iso)}: ${rupees(cell.point.price)}${
                            cell.anomaly
                              ? `, unusual price ${cell.anomaly.deviationPct > 0 ? "+" : ""}${cell.anomaly.deviationPct.toFixed(1)}%`
                              : ""
                          }`}
                          className={`relative h-[13px] w-[13px] rounded-[2px] transition-opacity hover:opacity-85 focus-visible:outline-2 focus-visible:outline-accent ${cellColorClass(
                            cell.point.price,
                            model.minPrice,
                            model.maxPrice,
                          )} ${ringClass} ${activeRing}`}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="mt-3 grid gap-3 border-t border-line pt-4 md:grid-cols-[minmax(0,1.4fr)_repeat(3,minmax(0,0.8fr))]">
            <div className="rounded-md border border-line bg-paper px-3.5 py-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-xs font-medium text-ink">
                  {activeIso ? formatLong(activeIso) : "Hover or focus a day"}
                </p>
                {activeAnomaly && (
                  <Badge tone={activeAnomaly.deviationPct > 0 ? "risk" : "stable"}>
                    <span aria-hidden="true" className="text-[9px]">
                      {activeAnomaly.deviationPct > 0 ? "▲" : "▼"}
                    </span>
                    {activeAnomaly.deviationPct > 0 ? "+" : ""}
                    {activeAnomaly.deviationPct.toFixed(1)}% vs expected
                  </Badge>
                )}
              </div>
              {activePoint ? (
                <p className="mt-1 text-xs text-ink-muted">
                  <span className="font-mono text-sm font-medium text-ink">{rupees(activePoint.price)}</span> avg
                  {activePoint.minPrice !== null && activePoint.maxPrice !== null && (
                    <>
                      {" "}
                      <span aria-hidden="true">·</span> range <span className="font-mono">{rupees(activePoint.minPrice)} – {rupees(activePoint.maxPrice)}</span>
                    </>
                  )}
                  {activeAnomaly && (
                    <>
                      {" "}
                      <span aria-hidden="true">·</span> expected <span className="font-mono">{rupees(activeAnomaly.expectedPrice)}</span>
                    </>
                  )}
                </p>
              ) : (
                <p className="mt-1 text-xs text-ink-faint">No observation reported on this date.</p>
              )}
            </div>

            <div className="rounded-md border border-line bg-paper-raised px-3.5 py-2.5">
              <p className="text-[11px] text-ink-muted">Days reported</p>
              <p className="mt-0.5 font-mono text-sm font-medium text-ink">
                {model.daysReported} <span className="text-xs font-normal text-ink-faint">/ 365</span>
              </p>
            </div>

            <div className="rounded-md border border-line bg-paper-raised px-3.5 py-2.5">
              <p className="text-[11px] text-ink-muted">1Y peak</p>
              <p className="mt-0.5 font-mono text-sm font-medium text-ink">{rupees(model.peakPoint.price)}</p>
              <p className="font-mono text-[11px] text-ink-faint">{formatShortDate(model.peakPoint.date)}</p>
            </div>

            <div className="rounded-md border border-line bg-paper-raised px-3.5 py-2.5">
              <p className="text-[11px] text-ink-muted">1Y trough</p>
              <p className="mt-0.5 font-mono text-sm font-medium text-ink-muted">{rupees(model.troughPoint.price)}</p>
              <p className="font-mono text-[11px] text-ink-faint">{formatShortDate(model.troughPoint.date)}</p>
            </div>
          </div>

          <div className="mt-3 flex flex-wrap items-center justify-between gap-x-5 gap-y-2 border-t border-line pt-3 text-[11px] text-ink-muted">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>Low ({rupees(model.minPrice)})</span>
              <span aria-hidden="true" className="h-3 w-3 rounded-[2px] bg-scale-1 ring-1 ring-inset ring-line" />
              <span aria-hidden="true" className="h-3 w-3 rounded-[2px] bg-scale-2" />
              <span aria-hidden="true" className="h-3 w-3 rounded-[2px] bg-scale-3" />
              <span aria-hidden="true" className="h-3 w-3 rounded-[2px] bg-scale-4" />
              <span>High ({rupees(model.maxPrice)})</span>
            </div>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true" className="h-3 w-3 rounded-[2px] border border-line bg-paper-sunken" /> No report
              </span>
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true" className="h-3 w-3 rounded-[2px] bg-paper-raised ring-2 ring-inset ring-risk" /> + Above expected
              </span>
              <span className="flex items-center gap-1.5">
                <span aria-hidden="true" className="h-3 w-3 rounded-[2px] bg-paper-raised ring-2 ring-inset ring-stable" /> − Below expected
              </span>
            </div>
          </div>
        </div>
      )}
    </>
  );

  if (embedded) return content;

  return (
    <Card className="p-5">
      <h2 className="mb-1 text-sm font-medium text-ink">Price calendar</h2>
      {content}
    </Card>
  );
}

import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Card } from "../ui/Card";
import { Badge } from "../ui/Badge";
import { SegmentedControl } from "../ui/SegmentedControl";
import { StateMessage } from "../ui/StateMessage";
import { useStatePrices } from "../../hooks/useStatePrices";
import { INDIA_HEX_COLS, INDIA_HEX_ROWS, INDIA_TILES, normalizeStateName, type IndiaTile } from "../../lib/indiaTileGrid";
import type { StatePriceEntry } from "../../api/types";

type MapMode = "price" | "change";

const MODE_OPTIONS: Array<{ value: MapMode; label: string }> = [
  { value: "price", label: "Median price" },
  { value: "change", label: "30d change" },
];

// Pointy-top hex geometry sized so code, value, and depth bar read cleanly on 1x displays.
const HEX_R = 31;
const HEX_W = Math.sqrt(3) * HEX_R;
const HEX_GAP = 3.8;
const STEP_X = HEX_W + HEX_GAP;
const STEP_Y = 1.5 * HEX_R + HEX_GAP * 0.866;
const PAD = 12;
const SVG_W = Math.ceil(PAD * 2 + INDIA_HEX_COLS * STEP_X + STEP_X * 0.5);
const SVG_H = Math.ceil(PAD * 2 + (INDIA_HEX_ROWS - 1) * STEP_Y + HEX_R * 2);

function hexPoints(cx: number, cy: number, r: number): string {
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const angle = (Math.PI / 180) * (60 * i - 30);
    pts.push(`${(cx + r * Math.cos(angle)).toFixed(1)},${(cy + r * Math.sin(angle)).toFixed(1)}`);
  }
  return pts.join(" ");
}

function hexCenter(col: number, row: number): { cx: number; cy: number } {
  return {
    cx: PAD + col * STEP_X + (row % 2 === 1 ? STEP_X / 2 : 0) + HEX_W / 2,
    cy: PAD + row * STEP_Y + HEX_R,
  };
}

const rupees = (v: number) => `₹${Math.round(v).toLocaleString("en-IN")}`;
const compactRupees = (v: number) => {
  if (v >= 10000) return `₹${(v / 1000).toFixed(v >= 100000 ? 0 : 1)}k`;
  if (v >= 1000) return `₹${(v / 1000).toFixed(1)}k`;
  return `₹${Math.round(v)}`;
};
const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString("en-IN", { timeZone: "UTC", day: "numeric", month: "short", year: "numeric" });

interface TilePaint {
  fill: string;
  stroke: string;
  text: string;
  subText: string;
}

function pricePaint(value: number, min: number, max: number): TilePaint {
  if (max <= min) {
    return { fill: "var(--color-scale-3)", stroke: "#7a4214", text: "#ffffff", subText: "#f7e8d8" };
  }
  const t = (value - min) / (max - min);
  if (t >= 0.75) return { fill: "var(--color-scale-4)", stroke: "var(--color-scale-4)", text: "#ffffff", subText: "#d5d8dc" };
  if (t >= 0.5) return { fill: "var(--color-scale-3)", stroke: "#7a4214", text: "#ffffff", subText: "#f7e8d8" };
  if (t >= 0.25) return { fill: "var(--color-scale-2)", stroke: "#cda87a", text: "var(--color-ink)", subText: "#5a3d1e" };
  return { fill: "var(--color-scale-1)", stroke: "#cfcbc0", text: "var(--color-ink)", subText: "var(--color-ink-muted)" };
}

function changePaint(pct: number | null): TilePaint {
  if (pct === null) return { fill: "var(--color-scale-1)", stroke: "#cfcbc0", text: "var(--color-ink)", subText: "var(--color-ink-muted)" };
  if (pct > 5) return { fill: "var(--color-risk)", stroke: "#912c22", text: "#ffffff", subText: "#fae2de" };
  if (pct > 1) return { fill: "var(--color-accent-soft)", stroke: "#cfa376", text: "var(--color-accent-strong)", subText: "#7a4214" };
  if (pct < -5) return { fill: "var(--color-stable)", stroke: "#2c573a", text: "#ffffff", subText: "#dcefe2" };
  if (pct < -1) return { fill: "var(--color-stable-soft)", stroke: "#a8cdb1", text: "var(--color-ink)", subText: "#2c573a" };
  return { fill: "var(--color-scale-1)", stroke: "#cfcbc0", text: "var(--color-ink)", subText: "var(--color-ink-muted)" };
}

interface IndiaStateTileMapProps {
  commodityId: string | null;
  commodityName: string | null;
  selectedMarketState: string | null;
}

export function IndiaStateTileMap({ commodityId, commodityName, selectedMarketState }: IndiaStateTileMapProps) {
  const navigate = useNavigate();
  const [mode, setMode] = useState<MapMode>("price");
  const [hoveredCode, setHoveredCode] = useState<string | null>(null);
  const query = useStatePrices(commodityId);

  const entries = query.status === "ok" ? query.data.data : [];

  const byTileCode = useMemo(() => {
    const map = new Map<string, StatePriceEntry>();
    for (const entry of entries) {
      const norm = normalizeStateName(entry.state);
      const tile = INDIA_TILES.find((t) => t.keys.includes(norm));
      if (tile) map.set(tile.code, entry);
    }
    return map;
  }, [entries]);

  const { minPrice, maxPrice, maxMarkets, lowestState, highestState, dotItems } = useMemo(() => {
    if (entries.length === 0) {
      return {
        minPrice: 0,
        maxPrice: 0,
        maxMarkets: 1,
        lowestState: null as StatePriceEntry | null,
        highestState: null as StatePriceEntry | null,
        dotItems: [] as Array<{ tile: IndiaTile; entry: StatePriceEntry; pct: number; lane: number }>,
      };
    }
    const sorted = [...entries].sort((a, b) => a.medianPrice - b.medianPrice);
    const min = sorted[0]!.medianPrice;
    const max = sorted[sorted.length - 1]!.medianPrice;
    const maxM = Math.max(1, ...entries.map((e) => e.markets));

    const usedPositions: Array<{ pct: number; lane: number }> = [];
    const items = sorted
      .map((entry) => {
        const tile = INDIA_TILES.find((t) => t.keys.includes(normalizeStateName(entry.state)));
        if (!tile) return null;
        const pct = max <= min ? 50 : ((entry.medianPrice - min) / (max - min)) * 100;
        const closeLanes = usedPositions.filter((p) => Math.abs(p.pct - pct) < 4.5).map((p) => p.lane);
        const lane = [0, 1, -1, 2, -2].find((l) => !closeLanes.includes(l)) ?? 0;
        usedPositions.push({ pct, lane });
        return { tile, entry, pct, lane };
      })
      .filter((x): x is { tile: IndiaTile; entry: StatePriceEntry; pct: number; lane: number } => x !== null);

    return {
      minPrice: min,
      maxPrice: max,
      maxMarkets: maxM,
      lowestState: sorted[0]!,
      highestState: sorted[sorted.length - 1]!,
      dotItems: items,
    };
  }, [entries]);

  const selectedStateTileCode = useMemo(() => {
    if (!selectedMarketState) return null;
    const norm = normalizeStateName(selectedMarketState);
    return INDIA_TILES.find((t) => t.keys.includes(norm))?.code ?? null;
  }, [selectedMarketState]);

  const activeTile: IndiaTile | null = useMemo(() => {
    if (hoveredCode) return INDIA_TILES.find((t) => t.code === hoveredCode) ?? null;
    if (selectedStateTileCode && byTileCode.has(selectedStateTileCode)) {
      return INDIA_TILES.find((t) => t.code === selectedStateTileCode) ?? null;
    }
    return INDIA_TILES.find((t) => byTileCode.has(t.code)) ?? null;
  }, [hoveredCode, selectedStateTileCode, byTileCode]);

  const activeEntry = activeTile ? byTileCode.get(activeTile.code) ?? null : null;
  const stale = query.status === "ok" && Boolean(query.stale);

  return (
    <Card className="p-5">
      <div className="mb-4 flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-sm font-medium text-ink">India price atlas</h2>
            {entries.length > 0 && (
              <Badge tone="pending">
                {entries.length}/{INDIA_TILES.length} states
              </Badge>
            )}
          </div>
          <p className="mt-0.5 text-xs text-ink-muted">
            {commodityName
              ? `State-level median across reporting markets for ${commodityName}. Hover or click any hex for details.`
              : "State-level median price by reporting market."}
          </p>
        </div>
        <SegmentedControl options={MODE_OPTIONS} value={mode} onChange={setMode} ariaLabel="Tile map metric" />
      </div>

      {query.status === "loading" || query.status === "idle" ? (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1.2fr)_minmax(270px,0.8fr)]" aria-busy="true" aria-label="Loading India price atlas">
          <div className="h-96 animate-pulse rounded-md bg-paper-sunken" />
          <div className="h-56 animate-pulse rounded-md bg-paper-sunken" />
        </div>
      ) : query.status === "error" ? (
        <StateMessage kind="error" title="Couldn't load state prices" action={{ label: "Try again", onClick: query.retry }}>
          The data service didn't respond. Check that the API is running, then try again.
        </StateMessage>
      ) : entries.length === 0 ? (
        <StateMessage kind="empty" title="No state-level prices for this commodity yet">
          Select another commodity from the top bar to see regional spread across India.
        </StateMessage>
      ) : (
        <div className={`grid gap-6 transition-opacity duration-150 lg:grid-cols-[minmax(0,1.18fr)_minmax(280px,0.82fr)] ${stale ? "opacity-55" : "opacity-100"}`}>
          {/* Left: Clean breathing hex cartogram + linked horizontal spread strip */}
          <div className="flex flex-col gap-3">
            <div className="flex items-center justify-center rounded-md border border-line bg-paper/45 p-3">
              <svg
                viewBox={`0 0 ${SVG_W} ${SVG_H}`}
                className="mx-auto block h-auto w-full max-w-[510px]"
                role="img"
                aria-label={`India hex cartogram for ${commodityName ?? "selected commodity"}`}
              >
                {INDIA_TILES.map((tile) => {
                  const { cx, cy } = hexCenter(tile.col, tile.row);
                  const entry = byTileCode.get(tile.code);
                  const isSelected = tile.code === selectedStateTileCode;
                  const isActive = tile.code === activeTile?.code;

                  if (!entry) {
                    return (
                      <g
                        key={tile.code}
                        onMouseEnter={() => setHoveredCode(tile.code)}
                        onMouseLeave={() => setHoveredCode((c) => (c === tile.code ? null : c))}
                        className="cursor-default"
                        opacity={isActive ? 0.9 : 0.62}
                      >
                        <title>{`${tile.label}: No reports`}</title>
                        <polygon
                          points={hexPoints(cx, cy, HEX_R)}
                          fill="var(--color-paper-sunken)"
                          stroke={isActive ? "var(--color-ink-muted)" : "var(--color-line-strong)"}
                          strokeWidth={isActive ? 1.4 : 0.95}
                          strokeDasharray="3 2.5"
                        />
                        <text
                          x={cx}
                          y={cy + 3.5}
                          textAnchor="middle"
                          fontFamily="var(--font-mono)"
                          fontSize="9.8"
                          fontWeight="500"
                          fill="var(--color-ink-muted)"
                        >
                          {tile.code}
                        </text>
                      </g>
                    );
                  }

                  const paint = mode === "price" ? pricePaint(entry.medianPrice, minPrice, maxPrice) : changePaint(entry.change30dPct);
                  const isThin = entry.markets < 3;
                  const subValue =
                    mode === "price"
                      ? compactRupees(entry.medianPrice)
                      : entry.change30dPct !== null
                        ? `${entry.change30dPct > 0 ? "+" : ""}${Math.round(entry.change30dPct)}%`
                        : "—";
                  const depthRatio = Math.log1p(entry.markets) / Math.log1p(maxMarkets);
                  const barW = Math.max(6, Math.round(depthRatio * 24));
                  const compareHref = `/compare?commodity=${encodeURIComponent(commodityId ?? "")}&state=${encodeURIComponent(entry.state)}`;
                  const activate = () => navigate(compareHref);

                  return (
                    <g
                      key={tile.code}
                      role="button"
                      tabIndex={0}
                      aria-label={`${tile.label}: median ${rupees(entry.medianPrice)}, ${entry.markets} markets. Compare.`}
                      onMouseEnter={() => setHoveredCode(tile.code)}
                      onFocus={() => setHoveredCode(tile.code)}
                      onMouseLeave={() => setHoveredCode((c) => (c === tile.code ? null : c))}
                      onClick={activate}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          activate();
                        }
                      }}
                      className="cursor-pointer focus:outline-none"
                    >
                      <title>{`${tile.label} — ${rupees(entry.medianPrice)} (${entry.markets} markets)`}</title>
                      <polygon
                        points={hexPoints(cx, cy, HEX_R)}
                        fill={paint.fill}
                        stroke={isSelected ? "var(--color-accent)" : isActive ? "var(--color-ink)" : paint.stroke}
                        strokeWidth={isSelected ? 2.8 : isActive ? 2.2 : 1}
                        className="transition-colors duration-200"
                      />
                      {isSelected && (
                        <polygon
                          points={hexPoints(cx, cy, HEX_R - 2.6)}
                          fill="none"
                          stroke="var(--color-paper-raised)"
                          strokeWidth="1.25"
                          pointerEvents="none"
                        />
                      )}
                      {isThin && (
                        <polygon
                          points={hexPoints(cx, cy, isSelected ? HEX_R - 5 : HEX_R - 3)}
                          fill="none"
                          stroke={paint.text}
                          strokeOpacity={0.34}
                          strokeWidth="1"
                          strokeDasharray="2.8 2.2"
                          pointerEvents="none"
                        />
                      )}
                      <text
                        x={cx}
                        y={cy - 6.5}
                        textAnchor="middle"
                        fontFamily="var(--font-mono)"
                        fontSize="10.5"
                        fontWeight="600"
                        fill={paint.text}
                        pointerEvents="none"
                      >
                        {tile.code}
                      </text>
                      <text
                        x={cx}
                        y={cy + 6}
                        textAnchor="middle"
                        fontFamily="var(--font-mono)"
                        fontSize="9.5"
                        fontWeight="500"
                        fill={paint.subText}
                        pointerEvents="none"
                      >
                        {subValue}
                      </text>
                      {/* Etched market-depth bar (log scale) */}
                      <rect
                        x={cx - 12}
                        y={cy + 13}
                        width={24}
                        height={2.2}
                        rx={1.1}
                        fill={paint.text}
                        fillOpacity={0.2}
                        pointerEvents="none"
                      />
                      <rect
                        x={cx - 12}
                        y={cy + 13}
                        width={barW}
                        height={2.2}
                        rx={1.1}
                        fill={paint.text}
                        fillOpacity={0.78}
                        pointerEvents="none"
                      />
                    </g>
                  );
                })}
              </svg>
            </div>

            {/* Linked horizontal distribution strip */}
            <div className="rounded-md border border-line bg-paper-raised px-4 py-3">
              <div className="mb-1 flex items-center justify-between text-[11px] text-ink-muted">
                <span className="font-medium text-ink">State median spread</span>
                <span className="font-mono">
                  {rupees(minPrice)} – {rupees(maxPrice)}
                </span>
              </div>
              <div className="relative h-10" aria-label="Linked price distribution of reporting states">
                <div className="absolute inset-x-2 top-1/2 h-px bg-line-strong" />
                {dotItems.map(({ tile, entry, pct, lane }) => {
                  const isActive = tile.code === activeTile?.code;
                  const isSelected = tile.code === selectedStateTileCode;
                  const topOffset = 20 + lane * 6;
                  return (
                    <button
                      key={tile.code}
                      type="button"
                      style={{ left: `calc(8px + (100% - 16px) * ${pct / 100})`, top: `${topOffset}px` }}
                      onMouseEnter={() => setHoveredCode(tile.code)}
                      onFocus={() => setHoveredCode(tile.code)}
                      onMouseLeave={() => setHoveredCode((c) => (c === tile.code ? null : c))}
                      onClick={() =>
                        navigate(`/compare?commodity=${encodeURIComponent(commodityId ?? "")}&state=${encodeURIComponent(entry.state)}`)
                      }
                      aria-label={`${tile.label}: ${rupees(entry.medianPrice)}`}
                      title={`${tile.label}: ${rupees(entry.medianPrice)} (${entry.markets} markets)`}
                      className={`absolute -translate-x-1/2 -translate-y-1/2 rounded-full border border-paper-raised transition-transform ${
                        isSelected
                          ? "z-20 h-3.5 w-3.5 bg-accent ring-2 ring-accent/40"
                          : isActive
                            ? "z-20 h-3.5 w-3.5 scale-110 bg-ink"
                            : entry.markets < 3
                              ? "z-10 h-2.5 w-2.5 bg-ink-muted hover:scale-125"
                              : "z-10 h-2.5 w-2.5 bg-accent-strong hover:scale-125"
                      }`}
                    />
                  );
                })}
              </div>
              <div className="flex justify-between font-mono text-[10px] text-ink-faint">
                <span>Lowest ({lowestState?.state})</span>
                <span>Highest ({highestState?.state})</span>
              </div>
            </div>
          </div>

          {/* Right rail: exact state readings, market depth, summary, and legend */}
          <div className="flex flex-col gap-4">
            <div className="rounded-md border border-line bg-paper p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-[11px] font-medium text-ink-muted">
                    {activeTile?.code === selectedStateTileCode ? "Selected market's state" : "State reading"}
                  </p>
                  <h3 className="mt-0.5 font-display text-xl font-semibold text-ink">
                    {activeTile?.label ?? "Hover or select a state"}
                  </h3>
                </div>
                {activeEntry && activeEntry.change30dPct !== null && (
                  <Badge
                    tone={
                      activeEntry.change30dPct > 1
                        ? "risk"
                        : activeEntry.change30dPct < -1
                          ? "stable"
                          : "pending"
                    }
                  >
                    <span aria-hidden="true" className="text-[9px]">
                      {activeEntry.change30dPct > 1 ? "▲" : activeEntry.change30dPct < -1 ? "▼" : "→"}
                    </span>
                    {activeEntry.change30dPct > 0 ? "+" : ""}
                    {activeEntry.change30dPct.toFixed(1)}% (30d)
                  </Badge>
                )}
              </div>

              {activeEntry ? (
                <>
                  <dl className="mt-3 grid grid-cols-2 gap-3 border-t border-line pt-3">
                    <div>
                      <dt className="text-[11px] text-ink-muted">Median price</dt>
                      <dd className="font-mono text-lg font-medium text-ink">{rupees(activeEntry.medianPrice)}</dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-ink-muted">Markets reporting</dt>
                      <dd className="flex items-center gap-1.5 font-mono text-lg font-medium text-ink">
                        {activeEntry.markets}
                        {activeEntry.markets < 3 && (
                          <span className="rounded bg-paper-sunken px-1.5 py-0.5 font-sans text-[10px] font-medium text-ink-muted">
                            thin
                          </span>
                        )}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-ink-muted">State spread</dt>
                      <dd className="font-mono text-xs text-ink">
                        {rupees(activeEntry.minPrice)} – {rupees(activeEntry.maxPrice)}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[11px] text-ink-muted">Latest report</dt>
                      <dd className="font-mono text-xs text-ink">{formatDate(activeEntry.latestDate)}</dd>
                    </div>
                  </dl>
                  <Link
                    to={`/compare?commodity=${encodeURIComponent(commodityId ?? "")}&state=${encodeURIComponent(activeEntry.state)}`}
                    className="mt-3.5 inline-flex items-center gap-1.5 rounded-md border border-line bg-paper-raised px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:bg-paper-sunken"
                  >
                    Compare markets in {activeTile?.label ?? activeEntry.state}
                    <span aria-hidden="true">→</span>
                  </Link>
                </>
              ) : (
                <p className="mt-2 border-t border-line pt-3 text-xs text-ink-muted">
                  No price observations ingested for {commodityName ?? "this commodity"} in {activeTile?.label ?? "this state"}.
                </p>
              )}
            </div>

            {lowestState && highestState && (
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-md border border-line bg-paper-raised px-3 py-2.5">
                  <p className="text-[11px] text-ink-muted">Lowest state median</p>
                  <p className="mt-0.5 truncate font-medium text-ink">{lowestState.state}</p>
                  <p className="font-mono text-sm font-medium text-ink-muted">{rupees(lowestState.medianPrice)}</p>
                </div>
                <div className="rounded-md border border-line bg-paper-raised px-3 py-2.5">
                  <p className="text-[11px] text-ink-muted">Highest state median</p>
                  <p className="mt-0.5 truncate font-medium text-ink">{highestState.state}</p>
                  <p className="font-mono text-sm font-medium text-ink">{rupees(highestState.medianPrice)}</p>
                </div>
              </div>
            )}

            {/* Legend */}
            <div className="space-y-2 border-t border-line pt-3 text-[11px] text-ink-muted">
              {mode === "price" ? (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <span className="font-medium text-ink">Price scale:</span>
                  <span className="flex items-center gap-1.5">
                    <span aria-hidden="true" className="h-3 w-3 rounded border border-line bg-scale-1" /> Low
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span aria-hidden="true" className="h-3 w-3 rounded border border-[#d7b68d] bg-scale-2" /> Low–mid
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span aria-hidden="true" className="h-3 w-3 rounded bg-scale-3" /> Mid–high
                  </span>
                  <span className="flex items-center gap-1.5">
                    <span aria-hidden="true" className="h-3 w-3 rounded bg-scale-4" /> High
                  </span>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                  <span className="font-medium text-ink">30d change:</span>
                  <span className="flex items-center gap-1">
                    <span aria-hidden="true" className="h-3 w-3 rounded bg-stable" /> &lt;−5%
                  </span>
                  <span className="flex items-center gap-1">
                    <span aria-hidden="true" className="h-3 w-3 rounded border border-stable/30 bg-stable-soft" /> −5 to −1%
                  </span>
                  <span className="flex items-center gap-1">
                    <span aria-hidden="true" className="h-3 w-3 rounded border border-line bg-scale-1" /> Flat
                  </span>
                  <span className="flex items-center gap-1">
                    <span aria-hidden="true" className="h-3 w-3 rounded border border-accent/30 bg-accent-soft" /> +1 to +5%
                  </span>
                  <span className="flex items-center gap-1">
                    <span aria-hidden="true" className="h-3 w-3 rounded bg-risk" /> &gt;+5%
                  </span>
                </div>
              )}
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] text-ink-faint">
                <span className="flex items-center gap-1.5">
                  <span aria-hidden="true" className="h-3 w-3 rounded border border-dashed border-line-strong bg-paper-sunken" /> No reports
                </span>
                <span className="flex items-center gap-1.5">
                  <span aria-hidden="true" className="inline-flex h-3 w-3 items-center justify-center rounded border border-[#cda87a] bg-scale-2">
                    <span className="h-2 w-2 rounded-[1px] border border-dashed border-ink/45" />
                  </span>
                  &lt;3 markets (dashed inner edge)
                </span>
                <span className="flex items-center gap-1.5">
                  <span aria-hidden="true" className="h-3 w-3 rounded border border-line bg-paper-raised ring-2 ring-accent" /> Selected market&apos;s state
                </span>
              </div>
              <p className="text-[10px] text-ink-faint">
                Slim bottom bar on each hex shows relative reporting market count (log scale).
              </p>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}

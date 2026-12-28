import { useSearchParams } from "react-router-dom";
import { Card } from "../components/ui/Card";
import { Badge } from "../components/ui/Badge";
import { PriceTrendChart } from "../components/charts/PriceTrendChart";
import { IndiaStateTileMap } from "../components/dashboard/IndiaStateTileMap";
import { MoversPanel } from "../components/dashboard/MoversPanel";
import { useSelection } from "../context/SelectionContext";
import { useOverview } from "../hooks/useOverview";
import {
  useAnomalyHistory,
  useExplanation,
  useForecast,
  usePriceSeries,
  usePriceSummary,
  useSpikeRisk,
} from "../hooks/usePriceIntelligence";
import type { PriceRange } from "../api/types";

const VALID_RANGES: PriceRange[] = ["30D", "90D", "1Y"];

const trendGlyph = { up: "▲", down: "▼", flat: "→" } as const;

export function Dashboard() {
  const { selectedMarket, selectedCommodity, markets, commodities } = useSelection();
  const [searchParams, setSearchParams] = useSearchParams();

  const rangeParam = searchParams.get("range") as PriceRange | null;
  const range: PriceRange = rangeParam && VALID_RANGES.includes(rangeParam) ? rangeParam : "90D";
  const setRange = (next: PriceRange) =>
    setSearchParams((prev) => {
      const params = new URLSearchParams(prev);
      params.set("range", next);
      return params;
    });

  const pair = { marketId: selectedMarket?.id ?? null, commodityId: selectedCommodity?.id ?? null };

  const overview = useOverview();
  const summary = usePriceSummary(pair);
  const series = usePriceSeries(pair, range);
  const seriesPoints = series.status === "ok" ? series.data.data.points : [];
  const firstSeriesDate = seriesPoints[0]?.date.slice(0, 10) ?? null;
  const anomalies = useAnomalyHistory(pair, firstSeriesDate);
  const forecast = useForecast(pair);
  const spikeRisk = useSpikeRisk(pair);
  const explanation = useExplanation(pair);

  const stillLoadingSelection = markets.status === "loading" || commodities.status === "loading";
  const nothingSelected = !selectedMarket || !selectedCommodity;
  const subject = nothingSelected ? "" : `${selectedCommodity.name}, ${selectedMarket.name}, ${selectedMarket.state}`;

  const chartStatus = series.status === "error" ? "error" : series.status === "ok" ? "ready" : "loading";

  return (
    <div className="flex flex-col gap-5">
      {/* Unified editorial hero header: title + dataset dateline left, headline KPIs right */}
      <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3 border-b border-line pb-3.5">
        <div className="min-w-0">
          {stillLoadingSelection ? (
            <div className="h-8 w-72 animate-pulse rounded bg-paper-sunken" />
          ) : nothingSelected ? (
            <h1 className="font-display text-2xl font-semibold text-ink">Select a commodity and market to begin</h1>
          ) : (
            <h1 className="font-display text-2xl font-semibold leading-tight text-ink">
              {selectedCommodity.name}
              <span className="text-ink-muted"> in </span>
              {selectedMarket.name}, {selectedMarket.state}
            </h1>
          )}
          <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 font-mono text-[11px] text-ink-muted">
            {overview.status === "ok" ? (
              <>
                <span>{overview.data.data.commoditiesTracked.toLocaleString("en-IN")} commodities</span>
                <span aria-hidden="true">·</span>
                <span>{overview.data.data.marketsTracked.toLocaleString("en-IN")} markets</span>
                <span aria-hidden="true">·</span>
                <span>{overview.data.data.anomaliesDetected.toLocaleString("en-IN")} anomalies</span>
              </>
            ) : overview.status === "error" ? (
              <button type="button" onClick={overview.retry} className="text-risk underline underline-offset-2">
                Couldn't load overview stats — retry
              </button>
            ) : (
              <span className="inline-block h-3 w-56 animate-pulse rounded bg-paper-sunken" />
            )}
          </div>
        </div>

        {/* Inline headline readings (Bloomberg/FT density — frees ~160px above the fold) */}
        <dl className="flex flex-wrap items-baseline gap-x-6 gap-y-2 sm:gap-x-7">
          <div>
            <dt className="text-[11px] font-medium text-ink-muted">Current price</dt>
            {summary.status === "ok" ? (
              <dd className="flex items-baseline gap-1.5">
                <span className="font-mono text-2xl font-medium text-ink">
                  ₹{Math.round(summary.data.data.currentPrice).toLocaleString("en-IN")}
                </span>
                <span className="text-[11px] text-ink-faint">/ quintal</span>
              </dd>
            ) : summary.status === "error" && summary.notFound ? (
              <dd className="font-mono text-lg text-ink-faint">—</dd>
            ) : (
              <dd className="mt-1 h-6 w-20 animate-pulse rounded bg-paper-sunken" />
            )}
          </div>

          <div>
            <dt className="text-[11px] font-medium text-ink-muted">
              {summary.status === "ok" ? `Vs. ${summary.data.data.windowDays}d avg` : "Vs. avg"}
            </dt>
            {summary.status === "ok" ? (
              <dd
                className={`font-mono text-2xl font-medium ${
                  Math.abs(summary.data.data.deviationPct) < 5
                    ? "text-ink"
                    : summary.data.data.deviationPct > 0
                      ? "text-risk"
                      : "text-stable"
                }`}
              >
                <span aria-hidden="true" className="mr-0.5 text-sm">
                  {trendGlyph[summary.data.data.trend]}
                </span>
                {summary.data.data.deviationPct > 0 ? "+" : ""}
                {summary.data.data.deviationPct}%
              </dd>
            ) : summary.status === "error" && summary.notFound ? (
              <dd className="font-mono text-lg text-ink-faint">—</dd>
            ) : (
              <dd className="mt-1 h-6 w-16 animate-pulse rounded bg-paper-sunken" />
            )}
          </div>

          <div>
            <dt className="text-[11px] font-medium text-ink-muted">
              {spikeRisk.status === "ok" && spikeRisk.data.data
                ? `Spike risk (${spikeRisk.data.data.horizonDays}d)`
                : "Spike risk"}
            </dt>
            {spikeRisk.status === "ok" && spikeRisk.data.data ? (
              <dd className="flex flex-col">
                <span
                  className={`font-mono text-2xl font-medium ${
                    spikeRisk.data.data.riskProbability >= 0.6
                      ? "text-risk"
                      : spikeRisk.data.data.riskProbability >= 0.3
                        ? "text-ink"
                        : "text-stable"
                  }`}
                >
                  {Math.round(spikeRisk.data.data.riskProbability * 100)}%
                </span>
                <span className="text-[10px] leading-tight text-ink-faint">Rule-based heuristic</span>
              </dd>
            ) : spikeRisk.status === "ok" || (spikeRisk.status === "error" && spikeRisk.notFound) ? (
              <dd className="font-mono text-lg text-ink-faint">—</dd>
            ) : (
              <dd className="mt-1 h-6 w-14 animate-pulse rounded bg-paper-sunken" />
            )}
          </div>
        </dl>
      </header>

      {/* Full-width unified hero visualization (Timeline | Ring | Calendar) */}
      <PriceTrendChart
        status={chartStatus}
        stale={series.status === "ok" && Boolean(series.stale)}
        onRetry={series.status === "error" ? series.retry : undefined}
        series={seriesPoints}
        forecasts={forecast.status === "ok" ? forecast.data.data.forecasts : []}
        anomalies={anomalies.status === "ok" ? anomalies.data.data : []}
        range={range}
        onRangeChange={setRange}
        subject={subject}
        pair={pair}
      />

      {/* Full-width India hex cartogram + linked spread strip */}
      <IndiaStateTileMap
        commodityId={selectedCommodity?.id ?? null}
        commodityName={selectedCommodity?.name ?? null}
        selectedMarketState={selectedMarket?.state ?? null}
      />

      {/* Below the fold: AI analyst note, model evaluation, and biggest movers */}
      <div className="grid gap-6 pt-2 lg:grid-cols-[minmax(0,1fr)_320px]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card className="border-l-2 border-l-ink p-5">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-xs font-medium text-ink-muted">AI interpretation</h2>
              {explanation.status === "ok" && (
                <Badge tone={explanation.data.data.source === "llm" ? "neutral" : "pending"}>
                  {explanation.data.data.source === "llm" ? "AI-generated" : "Deterministic summary"}
                </Badge>
              )}
            </div>
            {explanation.status === "ok" ? (
              <p className="mt-2 text-sm leading-relaxed text-ink">{explanation.data.data.text}</p>
            ) : explanation.status === "error" && explanation.notFound ? (
              <p className="mt-2 text-sm text-ink-muted">
                Not enough price data for this market and commodity yet to generate an explanation.
              </p>
            ) : explanation.status === "error" ? (
              <div className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                <span className="text-risk">Couldn't generate an explanation.</span>
                <button type="button" onClick={explanation.retry} className="text-ink underline underline-offset-2 hover:no-underline">
                  Try again
                </button>
              </div>
            ) : (
              <div className="mt-2 flex flex-col gap-2" aria-busy="true" aria-label="Loading explanation">
                <div className="h-3 w-full animate-pulse rounded bg-paper-sunken" />
                <div className="h-3 w-5/6 animate-pulse rounded bg-paper-sunken" />
              </div>
            )}
          </Card>

          {forecast.status === "ok" && forecast.data.data.evaluation?.metrics && (
            <section aria-labelledby="eval-heading">
              <div className="flex items-center justify-between gap-3">
                <h2 id="eval-heading" className="text-sm font-medium text-ink">
                  Forecast model evaluation
                </h2>
                <Badge tone="neutral">{forecast.data.data.evaluation.metrics.winner ?? forecast.data.data.evaluation.modelVersion}</Badge>
              </div>
              <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-3 border-t border-line pt-3 sm:grid-cols-4">
                {[
                  { label: "MAE", value: `₹${(forecast.data.data.evaluation.metrics.mae ?? 0).toFixed(1)}` },
                  { label: "RMSE", value: `₹${(forecast.data.data.evaluation.metrics.rmse ?? 0).toFixed(1)}` },
                  { label: "Train size", value: `${forecast.data.data.evaluation.metrics.trainSize} days` },
                  { label: "Test size", value: `${forecast.data.data.evaluation.metrics.testSize} days` },
                ].map((item) => (
                  <div key={item.label}>
                    <dt className="text-xs text-ink-muted">{item.label}</dt>
                    <dd className="font-mono text-sm text-ink">{item.value}</dd>
                  </div>
                ))}
              </dl>
              <p className="mt-3 text-xs text-ink-muted">
                Evaluated on a held-out, time-ordered split. Forecasts are estimates, not guarantees.
              </p>
            </section>
          )}
        </div>

        <MoversPanel />
      </div>
    </div>
  );
}

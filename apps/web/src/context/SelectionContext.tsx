import { createContext, useCallback, useContext, useEffect, useMemo, useState, type PropsWithChildren } from "react";
import { useSearchParams } from "react-router-dom";
import { apiClient } from "../api/client";
import { useCommodities, useMarkets } from "../hooks/useReferenceData";
import type { Commodity, Market } from "../api/types";

interface SelectionContextValue {
  /** Full list of all markets (used by directory pages and search palette). */
  markets: ReturnType<typeof useMarkets>;
  /** Markets scoped to the currently selected commodity for the Topbar selector. */
  marketOptions: Market[];
  /** True once `marketOptions` reflects only markets that report `selectedCommodity`. */
  marketsFilteredByCommodity: boolean;
  commodities: ReturnType<typeof useCommodities>;
  selectedMarket: Market | null;
  selectedCommodity: Commodity | null;
  selectMarketId: (id: string) => void;
  selectCommodityId: (id: string) => void;
  /** Subtle inline notice shown briefly when switching commodities auto-selects a reporting market. */
  switchedNotice: string | null;
  dismissSwitchedNotice: () => void;
  /** Query string ("?market=..&commodity=..") for whatever the user has
   *  explicitly chosen, so navigation links can carry the selection along. */
  selectionQuery: string;
}

const SelectionContext = createContext<SelectionContextValue | null>(null);

/**
 * The URL is the source of truth for the selected market/commodity
 * (`?market=<id>&commodity=<id>`), so a refresh, a shared link, and the
 * browser's back/forward buttons all behave naturally. When a user selects
 * a commodity that isn't reported in the current market, we automatically
 * pick the first reporting market so Overview never dead-ends on empty states.
 */
export function SelectionProvider({ children }: PropsWithChildren) {
  const markets = useMarkets();
  const commodities = useCommodities();
  const [searchParams, setSearchParams] = useSearchParams();
  const [switchedNotice, setSwitchedNotice] = useState<string | null>(null);
  // Key the fetched reporting-market list by commodityId so a commodity change
  // can NEVER validate the URL's market against the previous commodity's list.
  const [reportingState, setReportingState] = useState<{ commodityId: string; items: Market[] } | null>(null);

  const marketParam = searchParams.get("market");
  const commodityParam = searchParams.get("commodity");

  const selectedCommodity = useMemo(() => {
    if (commodities.status !== "ok" || commodities.items.length === 0) return null;
    return commodities.items.find((c) => c.id === commodityParam) ?? commodities.items[0]!;
  }, [commodities, commodityParam]);

  useEffect(() => {
    const commodityId = selectedCommodity?.id;
    if (!commodityId) return;

    let cancelled = false;
    apiClient
      .get<{ data: Market[] }>(`/v1/markets?commodityId=${encodeURIComponent(commodityId)}`)
      .then(({ data }) => {
        if (!cancelled) setReportingState({ commodityId, items: data });
      })
      .catch(() => {
        // Leave fallback to full markets list on error.
      });

    return () => {
      cancelled = true;
    };
  }, [selectedCommodity?.id]);

  const reportingForCurrent =
    selectedCommodity && reportingState?.commodityId === selectedCommodity.id
      ? reportingState.items
      : null;

  const hasReportingList = reportingForCurrent !== null && reportingForCurrent.length > 0;

  const marketOptions = useMemo(() => {
    if (hasReportingList) return reportingForCurrent;
    return markets.status === "ok" ? markets.items : [];
  }, [hasReportingList, reportingForCurrent, markets]);

  const selectedMarket = useMemo(() => {
    if (marketOptions.length === 0) return null;
    if (marketParam) {
      const match = marketOptions.find((m) => m.id === marketParam);
      if (match) return match;
      // While the new commodity's reporting list is still loading, keep the URL's
      // market visible from the full list rather than flashing to index 0.
      if (!hasReportingList && markets.status === "ok") {
        const fullMatch = markets.items.find((m) => m.id === marketParam);
        if (fullMatch) return fullMatch;
      }
    }
    return marketOptions[0]!;
  }, [marketOptions, marketParam, hasReportingList, markets]);

  // If the URL explicitly holds a market that doesn't report the selected
  // commodity (verified strictly against THAT commodity's fetched list),
  // gently replace it with the first reporting market and note why.
  useEffect(() => {
    if (!hasReportingList || !selectedCommodity || !marketParam) return;
    const valid = reportingForCurrent.some((m) => m.id === marketParam);
    if (valid) return;
    const fallback = reportingForCurrent[0]!;
    setSearchParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        next.set("market", fallback.id);
        return next;
      },
      { replace: true },
    );
    setSwitchedNotice(`Switched to ${fallback.name}, ${fallback.state} (reports ${selectedCommodity.name})`);
  }, [hasReportingList, reportingForCurrent, selectedCommodity, marketParam, setSearchParams]);

  const setParam = useCallback(
    (key: "market" | "commodity", id: string) => {
      if (key === "market") setSwitchedNotice(null);
      setSearchParams((prev) => {
        const next = new URLSearchParams(prev);
        next.set(key, id);
        return next;
      });
    },
    [setSearchParams],
  );

  const selectionQuery = useMemo(() => {
    const params = new URLSearchParams();
    if (marketParam) params.set("market", marketParam);
    if (commodityParam) params.set("commodity", commodityParam);
    const qs = params.toString();
    return qs ? `?${qs}` : "";
  }, [marketParam, commodityParam]);

  return (
    <SelectionContext.Provider
      value={{
        markets,
        marketOptions,
        marketsFilteredByCommodity: hasReportingList,
        commodities,
        selectedMarket,
        selectedCommodity,
        selectMarketId: (id) => setParam("market", id),
        selectCommodityId: (id) => {
          setSwitchedNotice(null);
          setParam("commodity", id);
        },
        switchedNotice,
        dismissSwitchedNotice: () => setSwitchedNotice(null),
        selectionQuery,
      }}
    >
      {children}
    </SelectionContext.Provider>
  );
}

export function useSelection() {
  const ctx = useContext(SelectionContext);
  if (!ctx) throw new Error("useSelection must be used within a SelectionProvider");
  return ctx;
}

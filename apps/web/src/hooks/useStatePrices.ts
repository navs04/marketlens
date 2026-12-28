import { useApiQuery } from "./useApiQuery";
import type { StatePriceEntry } from "../api/types";

export function useStatePrices(commodityId: string | null) {
  const path = commodityId ? `/v1/prices/by-state?commodityId=${encodeURIComponent(commodityId)}` : null;
  return useApiQuery<{ data: StatePriceEntry[] }>(path, [commodityId], { keepPrevious: true });
}

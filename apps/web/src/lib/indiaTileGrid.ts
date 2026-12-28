export interface IndiaTile {
  code: string;
  label: string;
  /** Normalized lookup keys matching dataset spellings (e.g. "uttrakhand", "jammu and kashmir"). */
  keys: string[];
  col: number; // 0-indexed hex column
  row: number; // 0-indexed hex row (odd rows shift right by +0.5 col)
}

/**
 * 8×9 pointy-top hex cartogram of India's states & UTs.
 * Uniform hexes require zero latitude/longitude while interlocking naturally
 * into India's silhouette and keeping smaller states (KL, NL, TR, GA) readable.
 */
export const INDIA_HEX_COLS = 8;
export const INDIA_HEX_ROWS = 9;

export const INDIA_TILES: IndiaTile[] = [
  // Crown (row 0, even)
  { code: "JK", label: "Jammu & Kashmir", keys: ["jammu and kashmir", "jammu & kashmir"], col: 2, row: 0 },
  { code: "LA", label: "Ladakh", keys: ["ladakh"], col: 3, row: 0 },
  // North (row 1, odd +0.5)
  { code: "PB", label: "Punjab", keys: ["punjab"], col: 1, row: 1 },
  { code: "HP", label: "Himachal Pradesh", keys: ["himachal pradesh"], col: 2, row: 1 },
  { code: "UK", label: "Uttarakhand", keys: ["uttarakhand", "uttrakhand"], col: 3, row: 1 },
  // Upper plains (row 2, even)
  { code: "HR", label: "Haryana", keys: ["haryana"], col: 1, row: 2 },
  { code: "DL", label: "Delhi", keys: ["delhi", "nct of delhi"], col: 2, row: 2 },
  { code: "UP", label: "Uttar Pradesh", keys: ["uttar pradesh"], col: 3, row: 2 },
  // West / Central / East (row 3, odd +0.5)
  { code: "RJ", label: "Rajasthan", keys: ["rajasthan"], col: 0, row: 3 },
  { code: "MP", label: "Madhya Pradesh", keys: ["madhya pradesh"], col: 1, row: 3 },
  { code: "BR", label: "Bihar", keys: ["bihar"], col: 3, row: 3 },
  { code: "SK", label: "Sikkim", keys: ["sikkim"], col: 5, row: 3 },
  { code: "AR", label: "Arunachal Pradesh", keys: ["arunachal pradesh"], col: 7, row: 3 },
  // Waist & NE (row 4, even)
  { code: "GJ", label: "Gujarat", keys: ["gujarat"], col: 0, row: 4 },
  { code: "MH", label: "Maharashtra", keys: ["maharashtra"], col: 1, row: 4 },
  { code: "CG", label: "Chhattisgarh", keys: ["chhattisgarh", "chattisgarh"], col: 2, row: 4 },
  { code: "JH", label: "Jharkhand", keys: ["jharkhand"], col: 3, row: 4 },
  { code: "WB", label: "West Bengal", keys: ["west bengal"], col: 4, row: 4 },
  { code: "AS", label: "Assam", keys: ["assam"], col: 6, row: 4 },
  { code: "NL", label: "Nagaland", keys: ["nagaland"], col: 7, row: 4 },
  // Deccan & NE (row 5, odd +0.5)
  { code: "GA", label: "Goa", keys: ["goa"], col: 0, row: 5 },
  { code: "TS", label: "Telangana", keys: ["telangana"], col: 1, row: 5 },
  { code: "OD", label: "Odisha", keys: ["odisha", "orissa"], col: 2, row: 5 },
  { code: "ML", label: "Meghalaya", keys: ["meghalaya"], col: 6, row: 5 },
  { code: "MN", label: "Manipur", keys: ["manipur"], col: 7, row: 5 },
  // South & NE tail (row 6, even)
  { code: "KA", label: "Karnataka", keys: ["karnataka"], col: 1, row: 6 },
  { code: "AP", label: "Andhra Pradesh", keys: ["andhra pradesh"], col: 2, row: 6 },
  { code: "TR", label: "Tripura", keys: ["tripura"], col: 6, row: 6 },
  { code: "MZ", label: "Mizoram", keys: ["mizoram"], col: 7, row: 6 },
  // Tip (row 7, odd +0.5)
  { code: "KL", label: "Kerala", keys: ["kerala"], col: 1, row: 7 },
  { code: "TN", label: "Tamil Nadu", keys: ["tamil nadu"], col: 2, row: 7 },
  { code: "PY", label: "Puducherry", keys: ["puducherry", "pondicherry"], col: 3, row: 7 },
  // Islands (row 8, even)
  { code: "LD", label: "Lakshadweep", keys: ["lakshadweep"], col: 0, row: 8 },
  { code: "AN", label: "Andaman & Nicobar", keys: ["andaman and nicobar", "andaman & nicobar islands", "andaman and nicobar islands"], col: 7, row: 8 },
];

export function normalizeStateName(name: string): string {
  return name.trim().toLowerCase().replace(/\s+/g, " ");
}

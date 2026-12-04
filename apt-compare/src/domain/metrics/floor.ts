import { median, validTrades } from "../aggregate";
import { ymOf } from "../dates";
import type { Manwon, TradeDeal, YearMonth } from "../types";

export type FloorBand = "low" | "mid" | "high";
export const FLOOR_BAND_LABEL: Record<FloorBand, string> = { low: "저층", mid: "중층", high: "고층" };

/**
 * 층 구분: 단지 최고층(거래에서 관측된 최고층)을 3등분.
 * 저층 = 최고층의 1/3 이하(최소 3층까지), 고층 = 2/3 초과, 나머지 중층.
 */
export function floorBand(floor: number, maxFloor: number): FloorBand {
  const lowTop = Math.max(3, Math.floor(maxFloor / 3));
  if (floor <= lowTop) return "low";
  if (floor > Math.floor((maxFloor * 2) / 3)) return "high";
  return "mid";
}

export const FLOOR_FORMULA =
  "층 구분: 거래에서 관측된 단지 최고층을 3등분 (저층 = 1/3 이하·최소 3층까지, 고층 = 2/3 초과). 각 구간의 매매 중위가, 해제 거래 제외.";

export interface FloorMedians {
  maxFloor: number;
  bands: Record<FloorBand, { median: Manwon | null; count: number }>;
}

/** fromYm 이후 거래의 층 구간별 중위가 */
export function floorMedians(trades: TradeDeal[], areaKey: number | undefined, fromYm: YearMonth): FloorMedians {
  const valid = validTrades(trades);
  const maxFloor = Math.max(1, ...valid.map((t) => t.floor));
  const target = valid.filter((t) => (areaKey == null || t.areaKey === areaKey) && ymOf(t.date) >= fromYm);
  const groups: Record<FloorBand, number[]> = { low: [], mid: [], high: [] };
  for (const t of target) groups[floorBand(t.floor, maxFloor)].push(t.price);
  const out = {} as FloorMedians["bands"];
  for (const b of ["low", "mid", "high"] as FloorBand[]) out[b] = { median: median(groups[b]), count: groups[b].length };
  return { maxFloor, bands: out };
}

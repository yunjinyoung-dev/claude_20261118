/**
 * 조건으로 아파트 찾기: 지역(시군구 여러 곳) × 가격대 × 평형 × 세대수 × 연식.
 * 같은 항목 안에서 여러 개 고르면 "또는", 항목끼리는 "그리고".
 * 가격·평형 조건은 같은 평형에 함께 맞아야 한다 (84㎡가 10~15억인 단지).
 */
import type { Manwon } from "./types";

export interface Range {
  key: string;
  label: string;
  min: number;
  /** 미만 (없으면 이상만) */
  max?: number;
}

export const PRICE_RANGES: Range[] = [
  { key: "0-5", label: "5억 이하", min: 0, max: 50001 },
  { key: "5-10", label: "5~10억", min: 50001, max: 100001 },
  { key: "10-15", label: "10~15억", min: 100001, max: 150001 },
  { key: "15-20", label: "15~20억", min: 150001, max: 200001 },
  { key: "20-30", label: "20~30억", min: 200001, max: 300001 },
  { key: "30-", label: "30억 초과", min: 300001 },
];

/** 공급면적 기준 평형 ≈ 전용㎡ × 0.403 (전용 59㎡ ≈ 24평형, 84㎡ ≈ 34평형, 114㎡ ≈ 46평형) */
export const pyeongType = (exclusive: number) => Math.round(exclusive * 0.403);

export const PYEONG_RANGES: Range[] = [
  { key: "10", label: "10평대 이하", min: 0, max: 20 },
  { key: "20", label: "20평대", min: 20, max: 30 },
  { key: "30", label: "30평대", min: 30, max: 40 },
  { key: "40", label: "40평대", min: 40, max: 50 },
  { key: "50", label: "50평 이상", min: 50 },
];

export const HOUSEHOLD_RANGES: Range[] = [
  { key: "0-300", label: "300세대 미만", min: 0, max: 300 },
  { key: "300-500", label: "300~499", min: 300, max: 500 },
  { key: "500-1000", label: "500~999", min: 500, max: 1000 },
  { key: "1000-2000", label: "1,000~1,999", min: 1000, max: 2000 },
  { key: "2000-", label: "2,000세대 이상", min: 2000 },
];

/** 연식 = 올해 − 준공연도 */
export const AGE_RANGES: Range[] = [
  { key: "0-5", label: "5년 이내", min: 0, max: 6 },
  { key: "6-10", label: "6~10년", min: 6, max: 11 },
  { key: "11-20", label: "11~20년", min: 11, max: 21 },
  { key: "21-30", label: "21~30년", min: 21, max: 31 },
  { key: "31-", label: "30년 초과", min: 31 },
];

export type PriceBasis = "median" | "last";
export type FinderSort = "price_asc" | "price_desc" | "households" | "newest" | "deals";

export interface FinderArea {
  /** 전용면적 ㎡ */
  exclusive: number;
  median: Manwon;
  count: number;
  last: Manwon;
  lastDate: string;
}

export interface FinderRow {
  id: string;
  name: string;
  umdNm: string;
  lawdCd: string;
  buildYear?: number;
  households?: number;
  areas: FinderArea[];
}

export interface FinderQuery {
  regions: string[];
  price: string[];
  pyeong: string[];
  households: string[];
  age: string[];
  basis: PriceBasis;
  /** 세대수 모르는 단지도 포함 (세대수 조건이 있을 때) */
  includeUnknownHouseholds: boolean;
  /** 평형별 최소 거래 수 */
  minDeals: number;
  sort: FinderSort;
}

export interface FinderHit extends Omit<FinderRow, "areas"> {
  /** 조건에 맞는 평형 (가격 낮은 순) */
  areas: FinderArea[];
  /** 조건에 맞는 평형 중 기준 가격 최저/최고 */
  minPrice: Manwon;
  maxPrice: Manwon;
  deals: number;
}

const inAny = (v: number, keys: string[], ranges: Range[]) =>
  keys.length === 0 || keys.some((k) => {
    const r = ranges.find((x) => x.key === k);
    return r ? v >= r.min && (r.max == null || v < r.max) : false;
  });

export const priceOf = (a: FinderArea, basis: PriceBasis) => (basis === "last" ? a.last : a.median);

export function runFinder(rows: FinderRow[], q: FinderQuery, year = new Date().getFullYear()): FinderHit[] {
  const regions = new Set(q.regions);
  const hits: FinderHit[] = [];
  for (const r of rows) {
    if (regions.size && !regions.has(r.lawdCd)) continue;
    if (q.age.length && (!r.buildYear || !inAny(year - r.buildYear, q.age, AGE_RANGES))) continue;
    if (q.households.length) {
      if (r.households == null) {
        if (!q.includeUnknownHouseholds) continue;
      } else if (!inAny(r.households, q.households, HOUSEHOLD_RANGES)) continue;
    }
    const areas = r.areas
      .filter((a) => a.count >= q.minDeals && inAny(pyeongType(a.exclusive), q.pyeong, PYEONG_RANGES) && inAny(priceOf(a, q.basis), q.price, PRICE_RANGES))
      .sort((a, b) => priceOf(a, q.basis) - priceOf(b, q.basis));
    if (!areas.length) continue;
    hits.push({
      ...r,
      areas,
      minPrice: priceOf(areas[0], q.basis),
      maxPrice: priceOf(areas[areas.length - 1], q.basis),
      deals: areas.reduce((s, a) => s + a.count, 0),
    });
  }
  const by: Record<FinderSort, (a: FinderHit, b: FinderHit) => number> = {
    price_asc: (a, b) => a.minPrice - b.minPrice,
    price_desc: (a, b) => b.maxPrice - a.maxPrice,
    households: (a, b) => (b.households ?? -1) - (a.households ?? -1),
    newest: (a, b) => (b.buildYear ?? 0) - (a.buildYear ?? 0),
    deals: (a, b) => b.deals - a.deals,
  };
  return hits.sort((a, b) => by[q.sort](a, b) || a.name.localeCompare(b.name, "ko"));
}

/** URLSearchParams ↔ 조건 */
export function parseFinderQuery(sp: URLSearchParams): FinderQuery {
  const list = (k: string) => (sp.get(k) ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  const sorts: FinderSort[] = ["price_asc", "price_desc", "households", "newest", "deals"];
  const sort = sp.get("sort") as FinderSort;
  return {
    regions: list("r").filter((x) => /^\d{5}$/.test(x)),
    price: list("price").filter((k) => PRICE_RANGES.some((r) => r.key === k)),
    pyeong: list("py").filter((k) => PYEONG_RANGES.some((r) => r.key === k)),
    households: list("hh").filter((k) => HOUSEHOLD_RANGES.some((r) => r.key === k)),
    age: list("age").filter((k) => AGE_RANGES.some((r) => r.key === k)),
    basis: sp.get("basis") === "last" ? "last" : "median",
    includeUnknownHouseholds: sp.get("unk") === "1",
    minDeals: Math.min(10, Math.max(1, Number(sp.get("min")) || 1)),
    sort: sorts.includes(sort) ? sort : "price_asc",
  };
}

export function finderQueryString(q: FinderQuery): string {
  const sp = new URLSearchParams();
  if (q.regions.length) sp.set("r", q.regions.join(","));
  if (q.price.length) sp.set("price", q.price.join(","));
  if (q.pyeong.length) sp.set("py", q.pyeong.join(","));
  if (q.households.length) sp.set("hh", q.households.join(","));
  if (q.age.length) sp.set("age", q.age.join(","));
  if (q.basis !== "median") sp.set("basis", q.basis);
  if (q.includeUnknownHouseholds) sp.set("unk", "1");
  if (q.minDeals > 1) sp.set("min", String(q.minDeals));
  if (q.sort !== "price_asc") sp.set("sort", q.sort);
  return sp.toString();
}

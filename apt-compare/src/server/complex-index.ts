import "server-only";
import index from "@/data/complex-index.json";
import type { ComplexSummary } from "@/domain/api";
import { searchIndex, type IndexRow } from "@/domain/complex-search";
import { regionByCode, regionOfComplex } from "./regions";

/** scripts/build-complex-index.mjs 로 만든 전국 단지 목록 (최근 12개월 매매가 있었던 단지) */
const data = index as unknown as { builtAt: string; months: [string, string]; items: IndexRow[] };

export const indexInfo = { builtAt: data.builtAt, from: data.months[0], to: data.months[1], count: data.items.length };

const toSummary = (row: IndexRow, region: { lawdCd: string; sido: string; sigungu: string }): ComplexSummary => ({
  id: row[0],
  name: row[1],
  umdNm: row[2],
  region: { lawdCd: region.lawdCd, sido: region.sido, sigungu: region.sigungu },
  buildYear: row[3] ?? undefined,
  tradeCount: row[4],
  lastDealDate: row[5] ?? undefined,
  roadAddress: row[6] ?? undefined,
  jibun: row[7] ?? undefined,
});

const dongById = new Map(data.items.map((r) => [r[0], r[2]]));
/** 목록에 있는 단지의 법정동 */
export const dongOfComplex = (id: string) => dongById.get(id);

/** 한 지역(과 법정동)의 단지 전체, 거래 많은 순 */
export function listRegionFromIndex(lawdCd: string, dong?: string): { complexes: ComplexSummary[]; total: number } {
  const region = regionByCode(lawdCd);
  if (!region) return { complexes: [], total: 0 };
  const rows = data.items
    .filter((r) => regionOfComplex(r[0], r[2])?.lawdCd === lawdCd && (!dong || r[2] === dong))
    .sort((a, b) => b[4] - a[4]);
  return { total: rows.length, complexes: rows.slice(0, 60).map((r) => toSummary(r, region)) };
}

export function searchComplexIndex(query: string): { complexes: ComplexSummary[]; total: number } {
  const { hits, total } = searchIndex(query, data.items, regionOfComplex);
  return {
    total,
    complexes: hits.map(({ row, region }) => toSummary(row, region)),
  };
}

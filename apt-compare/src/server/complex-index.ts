import "server-only";
import index from "@/data/complex-index.json";
import type { ComplexSummary } from "@/domain/api";
import { searchIndex, type IndexRow } from "@/domain/complex-search";
import { regionByCode } from "./regions";

/** scripts/build-complex-index.mjs 로 만든 전국 단지 목록 (최근 12개월 매매가 있었던 단지) */
const data = index as unknown as { builtAt: string; months: [string, string]; items: IndexRow[] };

export const indexInfo = { builtAt: data.builtAt, from: data.months[0], to: data.months[1], count: data.items.length };

export function searchComplexIndex(query: string): { complexes: ComplexSummary[]; total: number } {
  const { hits, total } = searchIndex(query, data.items, regionByCode);
  return {
    total,
    complexes: hits.map(({ row, region }) => ({
      id: row[0],
      name: row[1],
      umdNm: row[2],
      region: { lawdCd: region.lawdCd, sido: region.sido, sigungu: region.sigungu },
      buildYear: row[3] ?? undefined,
      tradeCount: row[4],
      lastDealDate: row[5] ?? undefined,
    })),
  };
}

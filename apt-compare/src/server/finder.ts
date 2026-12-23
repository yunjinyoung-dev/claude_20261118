import "server-only";
import index from "@/data/complex-index.json";
import market from "@/data/complex-market.json";
import households from "@/data/complex-households.json";
import type { FinderRow } from "@/domain/finder";
import { regionOfComplex } from "./regions";

type IndexItem = [string, string, string, number | null, number, string | null, string | null, string | null];
type MarketItem = [string, string, [number, number, number, number, string][]];

const idx = index as unknown as { items: IndexItem[] };
const mk = market as unknown as { builtAt: string; months: [string, string]; items: MarketItem[] };
const hh = households as unknown as { builtAt?: string; items: Record<string, number> };

let rows: FinderRow[] | null = null;

/** 단지 목록 + 평형별 시세 + 세대수 합치기 (처음 한 번) */
export function finderRows(): FinderRow[] {
  if (rows) return rows;
  const meta = new Map(idx.items.map((r) => [r[0], r]));
  rows = mk.items.flatMap(([id, , areas]) => {
    const m = meta.get(id);
    if (!m) return [];
    return [
      {
        id,
        name: m[1],
        umdNm: m[2],
        lawdCd: regionOfComplex(id, m[2])?.lawdCd ?? id.slice(0, 5),
        buildYear: m[3] ?? undefined,
        households: hh.items[id],
        areas: areas.map(([exclusive, median, count, last, lastDate]) => ({ exclusive, median, count, last, lastDate })),
      },
    ];
  });
  return rows;
}

export const finderInfo = () => ({
  builtAt: mk.builtAt,
  months: mk.months,
  complexes: finderRows().length,
  householdsKnown: Object.keys(hh.items).length,
});

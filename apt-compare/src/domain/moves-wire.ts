import type { DistrictMove, Move } from "./metrics/moves";

/**
 * 실거래 등락 전송·기기 저장용 압축 형식.
 * 단지 정보는 한 번만 싣고 거래는 숫자 배열로 보낸다 (변동률은 받아서 계산).
 */
export type MoveItem = Omit<Move, "areaKey">;
/** [단지 ID, 단지명, 법정동, 시군구 순번, 세대수] */
type WireComplex = [string, string, string, number, number | null];
/** [단지 순번, 전용면적, 층, 가격, 계약일, 직전 가격, 직전 계약일, 직전 층] */
type WireMove = [number, number, number | null, number, number, number, number, number | null];

export interface MovesMeta {
  from: string;
  to: string;
  days: number;
  latest: string | null;
  area: string;
  districts: (DistrictMove & { name: string; fullName: string })[];
  warnings: string[];
  updatedAt: string;
}
export type MovesData = MovesMeta & { moves: MoveItem[] };
export type MovesWire = MovesMeta & { v: 2; gu: string[]; complexes: WireComplex[]; rows: WireMove[] };

const toInt = (iso: string) => Number(iso.replaceAll("-", ""));
const toIso = (n: number) => {
  const s = String(n);
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6)}`;
};

export function packMoves({ from, to, days, latest, area, districts, warnings, updatedAt, moves }: MovesData): MovesWire {
  const gu: string[] = [];
  const complexes: WireComplex[] = [];
  const guIdx = new Map<string, number>();
  const cIdx = new Map<string, number>();
  const rows = moves.map((m): WireMove => {
    let g = guIdx.get(m.lawdCd);
    if (g == null) guIdx.set(m.lawdCd, (g = gu.push(m.lawdCd) - 1));
    const key = `${m.lawdCd}|${m.complexId}`;
    let c = cIdx.get(key);
    if (c == null) cIdx.set(key, (c = complexes.push([m.complexId, m.aptNm, m.umdNm, g, m.households ?? null]) - 1));
    return [c, m.exclusiveArea, m.floor ?? null, m.price, toInt(m.date), m.prev.price, toInt(m.prev.date), m.prev.floor ?? null];
  });
  return { v: 2, from, to, days, latest, area, districts, warnings, updatedAt, gu, complexes, rows };
}

export function unpackMoves({ v: _v, gu, complexes, rows, ...meta }: MovesWire): MovesData {
  return {
    ...meta,
    moves: rows.map(([c, exclusiveArea, floor, price, date, prevPrice, prevDate, prevFloor]) => {
      const [complexId, aptNm, umdNm, g, households] = complexes[c];
      return {
        complexId,
        aptNm,
        umdNm,
        lawdCd: gu[g],
        exclusiveArea,
        floor: floor ?? undefined,
        price,
        date: toIso(date),
        prev: { price: prevPrice, date: toIso(prevDate), floor: prevFloor ?? undefined },
        ratio: price / prevPrice - 1,
        households: households ?? undefined,
      };
    }),
  };
}

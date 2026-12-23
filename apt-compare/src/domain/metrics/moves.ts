/**
 * 실거래 등락: 고른 기간(직전일·7일·30일)에 계약된 매매마다
 * 같은 단지·같은 평형의 '직전 거래'와 비교한 변동률.
 * 구별로 묶어 하락순·상승순으로 보여 준다.
 */
import { median } from "../aggregate";
import type { ISODate, Manwon } from "../types";

export interface MoveInput {
  complexId: string;
  aptNm: string;
  umdNm: string;
  jibun?: string;
  /** 법정동코드 뒤 5자리 */
  umdCd?: string;
  lawdCd: string;
  areaKey: number;
  exclusiveArea: number;
  floor?: number;
  price: Manwon;
  date: ISODate;
  canceled: boolean;
  dealingType?: "중개거래" | "직거래";
}

export interface Move {
  complexId: string;
  aptNm: string;
  umdNm: string;
  lawdCd: string;
  areaKey: number;
  exclusiveArea: number;
  floor?: number;
  price: Manwon;
  date: ISODate;
  prev: { price: Manwon; date: ISODate; floor?: number };
  /** 직전 거래 대비 (0.05 = +5%) */
  ratio: number;
  /** 단지 세대수 (모르면 없음) */
  households?: number;
}

export interface DistrictMove {
  lawdCd: string;
  /** 기간 안 매매 건수 (해제·직거래 제외) */
  count: number;
  /** 직전 거래와 비교된 건수 */
  compared: number;
  up: number;
  down: number;
  /** 비교된 거래 변동률의 중간값 */
  median: number | null;
}

export const MOVES_FORMULA =
  "기간 안에 계약된 아파트 매매 각각을, 같은 단지·같은 전용면적(평형)의 바로 앞 거래와 비교한 변동률이에요. " +
  "해제된 거래와 직거래(가족 간 거래 등 시세와 다른 경우가 많음)는 뺐고, 직전 거래가 최근 1년 안에 없으면 비교하지 않아요. " +
  "구별 숫자는 그 구에서 비교된 거래 변동률의 중간값입니다. 층이 크게 다르거나 특수한 거래는 ±25% 넘게 차이 날 수 있어 '확인 필요'로 표시해요. " +
  "실거래 신고는 계약 후 30일 안에 하면 되기 때문에, 최근 날짜일수록 아직 신고되지 않은 거래가 많아 건수가 적어요.";

const DAY = 86_400_000;
const daysBetween = (a: ISODate, b: ISODate) => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

/** 기간 [from, to] 안 거래를 직전 거래와 비교 */
export function computeMoves(rows: MoveInput[], from: ISODate, to: ISODate): { moves: Move[]; districts: DistrictMove[] } {
  const valid = rows.filter((r) => !r.canceled && r.dealingType !== "직거래");
  // 단지·평형별로 날짜순 정렬
  const groups = new Map<string, MoveInput[]>();
  for (const r of valid) {
    const k = `${r.complexId}|${r.areaKey}`;
    (groups.get(k) ?? groups.set(k, []).get(k)!).push(r);
  }
  const moves: Move[] = [];
  const counts = new Map<string, number>();
  for (const list of groups.values()) {
    list.sort((a, b) => a.date.localeCompare(b.date));
    list.forEach((r, i) => {
      if (r.date < from || r.date > to) return;
      counts.set(r.lawdCd, (counts.get(r.lawdCd) ?? 0) + 1);
      // 같은 날 앞선 거래는 순서를 알 수 없으므로 하루 전까지의 마지막 거래와 비교
      let j = i - 1;
      while (j >= 0 && list[j].date === r.date) j--;
      const p = list[j];
      if (!p || daysBetween(p.date, r.date) > 366) return;
      moves.push({
        complexId: r.complexId,
        aptNm: r.aptNm,
        umdNm: r.umdNm,
        lawdCd: r.lawdCd,
        areaKey: r.areaKey,
        exclusiveArea: r.exclusiveArea,
        floor: r.floor,
        price: r.price,
        date: r.date,
        prev: { price: p.price, date: p.date, floor: p.floor },
        ratio: r.price / p.price - 1,
      });
    });
  }
  return { moves, districts: summarizeDistricts(moves, counts) };
}

/** 비교된 거래를 구별로 묶어 중간값·오름/내림 건수 (counts 없으면 비교 건수를 기간 건수로) */
export function summarizeDistricts(moves: Pick<Move, "lawdCd" | "ratio">[], counts?: Map<string, number>): DistrictMove[] {
  const byGu = new Map<string, Pick<Move, "lawdCd" | "ratio">[]>();
  for (const m of moves) (byGu.get(m.lawdCd) ?? byGu.set(m.lawdCd, []).get(m.lawdCd)!).push(m);
  const keys = counts ? [...counts.entries()] : [...byGu.entries()].map(([k, v]) => [k, v.length] as const);
  return keys.map(([lawdCd, count]) => {
    const ms = byGu.get(lawdCd) ?? [];
    const med = median(ms.map((m) => Math.round(m.ratio * 100000)));
    return {
      lawdCd,
      count,
      compared: ms.length,
      up: ms.filter((m) => m.ratio > 0).length,
      down: ms.filter((m) => m.ratio < 0).length,
      median: med == null ? null : med / 100000,
    };
  });
}

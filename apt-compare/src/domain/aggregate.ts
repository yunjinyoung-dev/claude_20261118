import { addMonths, ymOf } from "./dates";
import { sqmToPyeong } from "./format";
import type { Manwon, MonthlyPricePoint, RentDeal, TradeDeal, YearMonth } from "./types";

export function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = s.length >> 1;
  return s.length % 2 ? s[mid] : Math.round((s[mid - 1] + s[mid]) / 2);
}

/** 통계에 쓰는 유효 매매 (해제 거래 제외) */
export const validTrades = (trades: TradeDeal[]) => trades.filter((t) => !t.canceled);
export const jeonseOnly = (rents: RentDeal[]) => rents.filter((r) => r.kind === "jeonse");

const byDateDesc = <T extends { date: string }>(a: T, b: T) => b.date.localeCompare(a.date);

/** 월별 중위가·거래량 (거래 없는 달은 null) */
export function monthlySeries(
  trades: TradeDeal[],
  rents: RentDeal[],
  months: YearMonth[],
  areaKey?: number,
): MonthlyPricePoint[] {
  const inArea = <T extends { areaKey: number }>(d: T) => areaKey == null || d.areaKey === areaKey;
  const t = new Map<string, number[]>();
  const j = new Map<string, number[]>();
  const rentCount = new Map<string, number>();
  for (const d of validTrades(trades).filter(inArea)) {
    const ym = ymOf(d.date);
    t.set(ym, [...(t.get(ym) ?? []), d.price]);
  }
  for (const r of rents.filter(inArea)) {
    const ym = ymOf(r.date);
    rentCount.set(ym, (rentCount.get(ym) ?? 0) + 1);
    if (r.kind === "jeonse") j.set(ym, [...(j.get(ym) ?? []), r.deposit]);
  }
  return months.map((month) => ({
    month,
    tradeMedian: median(t.get(month) ?? []),
    jeonseMedian: median(j.get(month) ?? []),
    tradeCount: t.get(month)?.length ?? 0,
    rentCount: rentCount.get(month) ?? 0,
  }));
}

export function latestTrade(trades: TradeDeal[], areaKey?: number): TradeDeal | undefined {
  return validTrades(trades)
    .filter((d) => areaKey == null || d.areaKey === areaKey)
    .sort(byDateDesc)[0];
}

export function latestJeonse(rents: RentDeal[], areaKey?: number): RentDeal | undefined {
  return jeonseOnly(rents)
    .filter((d) => areaKey == null || d.areaKey === areaKey)
    .sort(byDateDesc)[0];
}

/** 전용면적 3.3㎡(1평)당 가격 */
export const pricePerPyeong = (price: Manwon, exclusiveArea: number): Manwon =>
  Math.round(price / sqmToPyeong(exclusiveArea));

export const PRICE_PER_PYEONG_FORMULA =
  "평당가 = 거래가 ÷ (전용면적㎡ ÷ 3.3058). 공급면적 자료가 없어 전용면적 기준입니다.";

/**
 * 1년 전 대비 변동률: 최근 3개월 매매 중위가 vs 1년 전 같은 3개월 중위가.
 * 어느 쪽이든 거래가 없으면 null.
 */
export function yearOverYear(
  trades: TradeDeal[],
  areaKey: number | undefined,
  currentYm: YearMonth,
): { ratio: number; recent: Manwon; prior: Manwon } | null {
  const pick = (endYm: YearMonth) => {
    const from = addMonths(endYm, -2);
    return median(
      validTrades(trades)
        .filter((d) => areaKey == null || d.areaKey === areaKey)
        .filter((d) => {
          const ym = ymOf(d.date);
          return ym >= from && ym <= endYm;
        })
        .map((d) => d.price),
    );
  };
  const recent = pick(currentYm);
  const prior = pick(addMonths(currentYm, -12));
  if (recent == null || prior == null) return null;
  return { ratio: (recent - prior) / prior, recent, prior };
}

export const YOY_FORMULA =
  "1년 전 대비 = (최근 3개월 매매 중위가 − 1년 전 같은 3개월 중위가) ÷ 1년 전 중위가. 해제 거래 제외.";

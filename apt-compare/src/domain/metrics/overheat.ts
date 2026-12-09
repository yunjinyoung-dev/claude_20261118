/**
 * 기간별 상승률과 과열 점수(0~100).
 * 전세가율·소득 자료가 없어서, 실거래가만으로 만든 참고용 지표다.
 */
import { median, validTrades } from "../aggregate";
import { addMonths, ymOf } from "../dates";
import type { TradeDeal, YearMonth } from "../types";
import { areaBand, rankByPyeong, type Peer, type RankInfo } from "./neighborhood";

export const PERIODS = [
  { months: 3, label: "3개월" },
  { months: 6, label: "6개월" },
  { months: 12, label: "1년" },
  { months: 36, label: "3년" },
] as const;

export const PERIOD_FORMULA =
  "각 기간 상승률 = (최근 3개월 매매 중위가 − N개월 전 같은 3개월 중위가) ÷ N개월 전 중위가. 같은 평형, 해제 거래 제외. 어느 한쪽에 거래가 없으면 '–'.";

/** 끝 달(포함) 기준 3개월 창의 중위가 */
function windowMedian(trades: TradeDeal[], areaKey: number | undefined, endYm: YearMonth) {
  const from = addMonths(endYm, -2);
  return median(
    trades
      .filter((d) => areaKey == null || d.areaKey === areaKey)
      .filter((d) => {
        const ym = ymOf(d.date);
        return ym >= from && ym <= endYm;
      })
      .map((d) => d.price),
  );
}

export interface PeriodChange {
  months: number;
  label: string;
  /** 상승률 (0.05 = +5%). 계산 불가면 null */
  ratio: number | null;
}

export function periodChanges(trades: TradeDeal[], areaKey: number | undefined, currentYm: YearMonth, monthsAvailable: number): PeriodChange[] {
  const valid = validTrades(trades);
  const recent = windowMedian(valid, areaKey, currentYm);
  return PERIODS.map(({ months, label }) => {
    // 받아 둔 기간보다 길면 계산하지 않는다 (3년 자료가 없을 때 3년 상승률 '–')
    if (months > monthsAvailable - 1) return { months, label, ratio: null };
    const prior = windowMedian(valid, areaKey, addMonths(currentYm, -months));
    return { months, label, ratio: recent != null && prior ? (recent - prior) / prior : null };
  });
}

export type OverheatLevel = "calm" | "normal" | "hot";
export const OVERHEAT_LABEL: Record<OverheatLevel, string> = { calm: "안정", normal: "보통", hot: "과열 주의" };

export interface OverheatPart {
  key: "trend" | "neighbor" | "speed";
  label: string;
  /** 원래 값 (0.12 = +12%) */
  value: number;
  /** 0~100 */
  score: number;
  weight: number;
}

export interface Overheat {
  score: number;
  level: OverheatLevel;
  parts: OverheatPart[];
}

export const OVERHEAT_FORMULA =
  "과열 점수(0~100, 높을수록 과열) = 3년 평균 대비 40% + 주변 대비 30% + 상승 속도 30%. " +
  "① 3년 평균 대비: 최근 3개월 중위가 ÷ 최근 3년 전체 거래 중위가 − 1 (−10% → 0점, +25% → 100점). " +
  "② 주변 대비: 같은 구·같은 면적 구간 단지들의 평당가 중위값보다 몇 % 비싼지 (−20% → 0점, +40% → 100점). " +
  "③ 상승 속도: 최근 6개월 상승률 (−5% → 0점, +15% → 100점). " +
  "값이 없는 항목은 빼고 나머지 비중으로 다시 나눕니다(2개 이상 있을 때만 계산). 0~29 안정 · 30~59 보통 · 60~100 과열 주의. " +
  "실거래가만으로 만든 참고 지표이며 전세가율·소득 대비 가격은 반영하지 않았습니다.";

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
/** lo → 0점, hi → 100점 선형 */
const scale = (v: number, lo: number, hi: number) => Math.round(clamp01((v - lo) / (hi - lo)) * 100);

export function overheat(input: {
  trades: TradeDeal[];
  areaKey: number | undefined;
  currentYm: YearMonth;
  monthsAvailable: number;
  /** 같은 구 평당가 순위 (rankByPyeong) */
  guRank?: RankInfo | null;
}): Overheat | null {
  const { trades, areaKey, currentYm, monthsAvailable, guRank } = input;
  const valid = validTrades(trades).filter((d) => areaKey == null || d.areaKey === areaKey);
  const parts: OverheatPart[] = [];

  // ① 3년 평균 대비 (자료가 2년 이상일 때)
  const recent = windowMedian(valid, undefined, currentYm);
  if (recent != null && monthsAvailable >= 24) {
    const from = addMonths(currentYm, -35);
    const all = valid.filter((d) => ymOf(d.date) >= from).map((d) => d.price);
    const base = all.length >= 6 ? median(all) : null;
    if (base) {
      const v = recent / base - 1;
      parts.push({ key: "trend", label: "3년 평균 대비", value: v, score: scale(v, -0.1, 0.25), weight: 0.4 });
    }
  }

  // ② 주변 대비
  if (guRank && guRank.median > 0) {
    const v = guRank.self / guRank.median - 1;
    parts.push({ key: "neighbor", label: "주변 대비", value: v, score: scale(v, -0.2, 0.4), weight: 0.3 });
  }

  // ③ 상승 속도 (6개월)
  const prior = windowMedian(valid, undefined, addMonths(currentYm, -6));
  if (recent != null && prior) {
    const v = (recent - prior) / prior;
    parts.push({ key: "speed", label: "6개월 상승", value: v, score: scale(v, -0.05, 0.15), weight: 0.3 });
  }

  if (parts.length < 2) return null;
  const w = parts.reduce((s, p) => s + p.weight, 0);
  const score = Math.round(parts.reduce((s, p) => s + p.score * p.weight, 0) / w);
  return { score, level: score >= 60 ? "hot" : score >= 30 ? "normal" : "calm", parts };
}

/** 상세 응답 + 고른 평형 → 기간별 상승률·과열 점수 (홈 비교·비교 표·상세 화면 공용) */
export function priceHeat(
  d: { trades: TradeDeal[]; months: YearMonth[]; peers?: Peer[]; complex: { id: string } },
  area: { key: number; exclusiveArea: number } | undefined,
): { changes: PeriodChange[]; overheat: Overheat | null } {
  const current = d.months[d.months.length - 1];
  const guRank = d.peers && area ? rankByPyeong(d.peers, d.complex.id, areaBand(area.exclusiveArea)) : null;
  return {
    changes: periodChanges(d.trades, area?.key, current, d.months.length),
    overheat: overheat({ trades: d.trades, areaKey: area?.key, currentYm: current, monthsAvailable: d.months.length, guRank }),
  };
}

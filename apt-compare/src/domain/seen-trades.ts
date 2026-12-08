import type { TradeDeal } from "./types";

/** 단지별 "마지막으로 본 거래" 기록 (브라우저 저장) */
export interface SeenRecord {
  /** 마지막 방문 시각 ISO */
  at: string;
  /** 그때 보인 최근 거래들의 키 */
  keys: string[];
}

/** 이 기간(계약일 기준) 안의 거래만 기억 — 실거래 신고는 계약 후 30일까지 늦게 올라온다 */
export const SEEN_WINDOW_DAYS = 120;

export const tradeKey = (t: Pick<TradeDeal, "date" | "price" | "floor" | "exclusiveArea">) => `${t.date}|${t.price}|${t.floor}|${t.exclusiveArea}`;

const windowStart = (now: Date) => new Date(now.getTime() - SEEN_WINDOW_DAYS * 86400_000).toISOString().slice(0, 10);

/** 지금 보이는 거래로 기록 만들기 */
export function makeSeen(trades: TradeDeal[], now = new Date()): SeenRecord {
  const from = windowStart(now);
  return { at: now.toISOString(), keys: trades.filter((t) => !t.canceled && t.date >= from).map(tradeKey) };
}

/** 지난 방문 이후 새로 올라온 거래 (계약일이 기억 기간 안이고 키가 처음 보는 것) */
export function newTradesSince(trades: TradeDeal[], seen: SeenRecord | undefined, now = new Date()): TradeDeal[] {
  if (!seen) return [];
  const known = new Set(seen.keys);
  // 지난 방문 때 기억 범위의 시작보다 오래된 계약은 비교 불가 → 제외
  const from = windowStart(new Date(seen.at)) > windowStart(now) ? windowStart(new Date(seen.at)) : windowStart(now);
  return trades.filter((t) => !t.canceled && t.date >= from && !known.has(tradeKey(t))).sort((a, b) => b.date.localeCompare(a.date));
}

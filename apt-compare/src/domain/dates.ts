import type { YearMonth } from "./types";

/** 한국 시간 기준 오늘 "YYYY-MM-DD" */
export function todayKST(now: Date = new Date()): string {
  return new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
}

export function ymOf(isoDate: string): YearMonth {
  return isoDate.slice(0, 4) + isoDate.slice(5, 7);
}

export function addMonths(ym: YearMonth, delta: number): YearMonth {
  const y = Number(ym.slice(0, 4));
  const m = Number(ym.slice(4, 6)) - 1 + delta;
  const ny = y + Math.floor(m / 12);
  const nm = ((m % 12) + 12) % 12;
  return `${ny}${String(nm + 1).padStart(2, "0")}`;
}

/** 이번 달 포함 최근 n개월, 오래된 달부터 */
export function recentMonths(n: number, now: Date = new Date()): YearMonth[] {
  const cur = ymOf(todayKST(now));
  return Array.from({ length: n }, (_, i) => addMonths(cur, i - n + 1));
}

/** "202410" → "24.10" */
export const ymLabel = (ym: YearMonth) => `${ym.slice(2, 4)}.${ym.slice(4, 6)}`;

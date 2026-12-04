import type { Manwon } from "./types";

/** 만원 → "12억 3,500만" / "8,500만" / "3억" */
export function formatManwon(v: Manwon | null | undefined): string {
  if (v == null || !Number.isFinite(v)) return "-";
  const sign = v < 0 ? "-" : "";
  const abs = Math.round(Math.abs(v));
  const eok = Math.floor(abs / 10000);
  const man = abs % 10000;
  if (eok === 0) return `${sign}${man.toLocaleString("ko-KR")}만`;
  if (man === 0) return `${sign}${eok}억`;
  return `${sign}${eok}억 ${man.toLocaleString("ko-KR")}만`;
}

/** ㎡ → 평 */
export const sqmToPyeong = (sqm: number) => sqm / 3.305785;

export function formatPercent(ratio: number | null | undefined, digits = 1): string {
  if (ratio == null || !Number.isFinite(ratio)) return "-";
  return `${(ratio * 100).toFixed(digits)}%`;
}

/** 발행시각 → "n분 전" */
export function timeAgo(iso: string, now: Date = new Date()): string {
  const diff = Math.max(0, now.getTime() - new Date(iso).getTime());
  const m = Math.floor(diff / 60000);
  if (m < 1) return "방금 전";
  if (m < 60) return `${m}분 전`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}시간 전`;
  return `${Math.floor(h / 24)}일 전`;
}

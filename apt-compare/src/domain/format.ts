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

/**
 * 사용자가 입력한 가격 → 만원.
 * "12억 3,000" / "12억3000만" / "12.3억" / "123000"(만원) / "8500만"
 */
export function parseKoreanPrice(input: string): Manwon | null {
  const s = input.replace(/[,\s원]/g, "");
  if (!s) return null;
  const m = s.match(/^(?:(\d+(?:\.\d+)?)억)?(?:(\d+(?:\.\d+)?)(?:만)?)?$/);
  if (!m || (!m[1] && !m[2])) return null;
  const eok = m[1] ? Number(m[1]) * 10000 : 0;
  const man = m[2] ? Number(m[2]) : 0;
  const v = Math.round(eok + man);
  return Number.isFinite(v) && v > 0 ? v : null;
}

/** 축 눈금용 짧은 표기: 123500 → "12.4억", 8500 → "8,500만" */
export function formatManwonShort(v: Manwon): string {
  if (Math.abs(v) >= 10000) {
    const e = v / 10000;
    return `${Number.isInteger(e) ? e : e.toFixed(1)}억`;
  }
  return `${v.toLocaleString("ko-KR")}만`;
}

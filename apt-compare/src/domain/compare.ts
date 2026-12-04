import type { AreaType } from "./types";
import { COMPARE_LIMIT } from "./types";

/** 비교 목록 한 항목 (URL·로컬 저장 공용) */
export interface CompareEntry {
  id: string;
  /** 단지별 비교 평형 (없으면 공통 기준 평형에 가장 가까운 것) */
  areaKey?: number;
  /** 색 번호 0~4 */
  color: number;
}

/**
 * URL 형식: ?c=11440-5410~85~0,11710-6346~~1
 *   단지ID ~ 평형(생략 가능) ~ 색번호
 */
export function serializeEntries(entries: CompareEntry[]): string {
  return entries.map((e) => `${e.id}~${e.areaKey ?? ""}~${e.color}`).join(",");
}

export function parseEntries(raw: string | null | undefined): CompareEntry[] {
  if (!raw) return [];
  const out: CompareEntry[] = [];
  const used = new Set<number>();
  for (const part of raw.split(",")) {
    const [id, area, color] = part.split("~");
    if (!id || !/^\d{5}-[\w]+$/.test(id) || out.some((e) => e.id === id)) continue;
    let c = Number(color);
    if (!Number.isInteger(c) || c < 0 || c >= COMPARE_LIMIT || used.has(c)) c = firstFreeColor(used);
    used.add(c);
    const a = Number(area);
    out.push({ id, areaKey: area && Number.isFinite(a) && a > 0 ? a : undefined, color: c });
    if (out.length === COMPARE_LIMIT) break;
  }
  return out;
}

export function firstFreeColor(used: Iterable<number>): number {
  const s = new Set(used);
  for (let i = 0; i < COMPARE_LIMIT; i++) if (!s.has(i)) return i;
  return 0;
}

/** 공통 기준 평형(㎡)에 가장 가까운 평형. 같은 거리면 작은 쪽 */
export function nearestArea(areas: AreaType[], target: number): AreaType | undefined {
  return [...areas].sort((a, b) => Math.abs(a.key - target) - Math.abs(b.key - target) || a.key - b.key)[0];
}

/** 여러 단지에 공통으로 고를 만한 기준 평형 후보 (흔한 평형대) */
export const COMMON_AREAS = [
  { key: 60, label: "59㎡ (24평형)" },
  { key: 85, label: "84㎡ (34평형)" },
  { key: 115, label: "114㎡ (44평형)" },
] as const;

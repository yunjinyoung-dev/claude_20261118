import { PYEONG_RANGES, pyeongType } from "./finder";
import type { MoveItem } from "./moves-wire";

/**
 * 실거래 등락의 평형·세대수 고르기 (주소의 py, hh 값).
 * - py: 없으면 기본값(20·30평대), "all"이면 전체, 아니면 "20,30"
 * - hh: 없으면 전체. "이상"은 큰 쪽이 작은 쪽에 포함되므로 하나만, "300 미만"과는 함께 고를 수 있다
 */
export const PY_ITEMS = PYEONG_RANGES.map((r) => [r.key, r.label] as const);
const PY_KEYS = PYEONG_RANGES.map((r) => r.key);
const PY_DEFAULT = ["20", "30"];

export const HH_ITEMS = [
  ["lt300", "300 미만"],
  ["300", "300 이상"],
  ["500", "500 이상"],
  ["1000", "1,000 이상"],
] as const;
const HH_KEYS: string[] = HH_ITEMS.map(([k]) => k);

const known = (raw: string, keys: string[]) => keys.filter((k) => raw.split(",").includes(k));

export function parsePy(raw: string | null): string[] {
  if (raw === "all") return [];
  const keys = known(raw ?? "", PY_KEYS);
  return keys.length ? keys : PY_DEFAULT;
}

/** @returns 주소에 넣을 값 (null이면 지움). key가 null이면 전체 */
export function togglePy(raw: string | null, key: string | null): string | null {
  if (key == null) return "all";
  const cur = parsePy(raw);
  const next = PY_KEYS.filter((k) => (k === key ? !cur.includes(k) : cur.includes(k)));
  if (next.length === 0 || next.length === PY_KEYS.length) return "all";
  return next.join() === PY_DEFAULT.join() ? null : next.join();
}

export function parseHh(raw: string | null): string[] {
  const keys = known(raw ?? "", HH_KEYS);
  const mins = keys.filter((k) => k !== "lt300");
  // 직접 만든 주소에 "이상"이 여러 개면 가장 넓은 것만
  return keys.filter((k) => k === "lt300" || k === mins[0]);
}

export function toggleHh(raw: string | null, key: string | null): string | null {
  if (key == null) return null;
  const cur = parseHh(raw);
  let next: string[];
  if (cur.includes(key)) next = cur.filter((k) => k !== key);
  else if (key === "lt300") next = [key, ...cur];
  else next = [...cur.filter((k) => k === "lt300"), key];
  // 300 미만 + 300 이상 = 전체
  if (next.length === 0 || (next.includes("lt300") && next.includes("300"))) return null;
  return next.join();
}

export function filterMoves<T extends Pick<MoveItem, "exclusiveArea" | "households">>(moves: T[], py: string[], hh: string[]): T[] {
  if (!py.length && !hh.length) return moves;
  const ranges = PYEONG_RANGES.filter((r) => py.includes(r.key));
  const under = hh.includes("lt300");
  const min = Number(hh.find((k) => k !== "lt300") ?? Infinity);
  return moves.filter((m) => {
    if (ranges.length) {
      const p = pyeongType(m.exclusiveArea);
      if (!ranges.some((r) => p >= r.min && (r.max == null || p < r.max))) return false;
    }
    if (!hh.length) return true;
    return m.households != null && ((under && m.households < 300) || m.households >= min);
  });
}

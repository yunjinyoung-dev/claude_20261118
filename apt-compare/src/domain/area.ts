import type { AreaType, Deal } from "./types";

/** 전용면적 → 평형 그룹 키 (84.97·84.99 → 85) */
export const areaKeyOf = (exclusiveArea: number) => Math.round(exclusiveArea);

/**
 * 공급평형 추정. 공공데이터에 공급면적이 없어서 전용면적 × 1.33 / 3.3058 로 근사한다.
 * (일반적인 아파트 전용률 약 75% 가정) → 59㎡ ≈ 24평형, 84㎡ ≈ 34평형
 */
export function pyeongLabel(exclusiveArea: number): string {
  return `${Math.round((exclusiveArea * 1.33) / 3.305785)}평형`;
}

/**
 * 한 단지 안에서 전용면적이 1.5㎡ 이내로 붙어 있으면 같은 평형으로 묶는다.
 * (예: 84.59㎡·84.97㎡ → 85, 114.8㎡·115.2㎡ → 115). 키 = 가장 많이 거래된 면적의 반올림값.
 * 반환: 실제 면적 → 평형 키
 */
export function clusterAreaKeys(areas: number[]): Map<number, number> {
  const counts = new Map<number, number>();
  for (const a of areas) counts.set(a, (counts.get(a) ?? 0) + 1);
  const sorted = [...counts.keys()].sort((a, b) => a - b);
  const result = new Map<number, number>();
  let cluster: number[] = [];
  const flush = () => {
    if (!cluster.length) return;
    const rep = [...cluster].sort((a, b) => counts.get(b)! - counts.get(a)!)[0];
    for (const a of cluster) result.set(a, areaKeyOf(rep));
    cluster = [];
  };
  for (const a of sorted) {
    if (cluster.length && a - cluster[0] > 1.5) flush();
    cluster.push(a);
  }
  flush();
  return result;
}

export function groupAreas(deals: Pick<Deal, "exclusiveArea" | "kind" | "areaKey">[]): AreaType[] {
  const groups = new Map<number, { counts: Map<number, number>; trades: number }>();
  for (const d of deals) {
    const key = d.areaKey;
    const g = groups.get(key) ?? { counts: new Map(), trades: 0 };
    g.counts.set(d.exclusiveArea, (g.counts.get(d.exclusiveArea) ?? 0) + 1);
    if (d.kind === "trade") g.trades++;
    groups.set(key, g);
  }
  return [...groups]
    .map(([key, g]) => {
      const exclusiveArea = [...g.counts].sort((a, b) => b[1] - a[1])[0][0];
      return { key, exclusiveArea, pyeongLabel: pyeongLabel(exclusiveArea), tradeCount: g.trades };
    })
    .sort((a, b) => a.key - b.key);
}

/** 거래가 가장 많은 평형 (기본 선택값) */
export function defaultAreaKey(areas: AreaType[]): number | undefined {
  return [...areas].sort((a, b) => b.tradeCount - a.tradeCount)[0]?.key;
}

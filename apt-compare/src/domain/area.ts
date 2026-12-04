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

export function groupAreas(deals: Pick<Deal, "exclusiveArea" | "kind">[]): AreaType[] {
  const groups = new Map<number, { counts: Map<number, number>; trades: number }>();
  for (const d of deals) {
    const key = areaKeyOf(d.exclusiveArea);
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

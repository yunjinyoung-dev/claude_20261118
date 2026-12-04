/**
 * 비교 단지 색 (dataviz 기준 팔레트 1~5번, 색각이상 구분 검증 통과 순서).
 * 색은 순위가 아니라 단지에 붙는다: 바구니에 담을 때 비어 있는 번호를 받고, 다른 단지를 빼도 바뀌지 않는다.
 */
export const COMPARE_COLORS = ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac"] as const;

export const colorOf = (slot: number) => COMPARE_COLORS[slot % COMPARE_COLORS.length];

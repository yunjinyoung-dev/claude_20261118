/**
 * 실거래 단지(이름·법정동) ↔ 공동주택관리정보시스템(K-apt) 단지 매칭.
 * 두 자료의 단지명 표기가 다르다 (예: 실거래 "헬리오시티" / K-apt "송파헬리오시티",
 * "래미안대치팰리스1단지" / "래미안대치팰리스"). 같은 법정동 안에서 이름 유사도로 고른다.
 */
export interface KaptListItem {
  kaptCode: string;
  kaptName: string;
  /** 법정동코드 10자리 */
  bjdCode?: string;
  /** 읍면동 이름 */
  as3?: string;
  /** 리 이름 */
  as4?: string;
}

export const normKaptName = (s: string) =>
  s
    .replace(/\(.*?\)/g, "")
    .replace(/아파트$|APT$/i, "")
    .replace(/[\s·.\-_,()]/g, "")
    .toLowerCase();

/** 단지 번호 표기 정리: "1단지"·"제1단지" 제거한 몸통 */
const stem = (s: string) => s.replace(/제?\d+차$|제?\d+단지$/g, "");

const bigrams = (s: string) => {
  const out = new Map<string, number>();
  for (let i = 0; i < s.length - 1; i++) out.set(s.slice(i, i + 2), (out.get(s.slice(i, i + 2)) ?? 0) + 1);
  return out;
};
/** 글자 2개씩 묶은 조각의 겹침 정도 (0~1) */
export function dice(a: string, b: string): number {
  if (a.length < 2 || b.length < 2) return a === b ? 1 : 0;
  const A = bigrams(a);
  const B = bigrams(b);
  let inter = 0;
  for (const [k, n] of A) inter += Math.min(n, B.get(k) ?? 0);
  return (2 * inter) / (a.length - 1 + (b.length - 1));
}

/** 이름 유사도 0~100 */
export function nameScore(a: string, b: string): number {
  const x = normKaptName(a);
  const y = normKaptName(b);
  if (!x || !y) return 0;
  if (x === y) return 100;
  // 단지 번호가 둘 다 있는데 다르면 다른 단지
  const nx = x.match(/(\d+)(?:차|단지)$/)?.[1];
  const ny = y.match(/(\d+)(?:차|단지)$/)?.[1];
  if (nx && ny && nx !== ny) return 0;
  if (x.includes(y) || y.includes(x)) return 90 - Math.min(20, Math.abs(x.length - y.length) * 2);
  const sx = stem(x);
  const sy = stem(y);
  if (sx && sy && (sx === sy || sx.includes(sy) || sy.includes(sx))) return 70;
  return Math.round(dice(x, y) * 60);
}

/** 법정동이 같은 후보에서 가장 비슷한 이름. 다른 동이면 이름이 거의 같을 때만 */
export function matchKapt(target: { name: string; umdNm: string }, candidates: KaptListItem[]): { item: KaptListItem; score: number } | null {
  const dong = target.umdNm.trim();
  let best: { item: KaptListItem; score: number } | null = null;
  for (const c of candidates) {
    const sameDong = c.as3?.trim() === dong || c.as4?.trim() === dong;
    const s = nameScore(target.name, c.kaptName) - (sameDong ? 0 : 25);
    if (!best || s > best.score) best = { item: c, score: s };
  }
  return best && best.score >= 45 ? best : null;
}

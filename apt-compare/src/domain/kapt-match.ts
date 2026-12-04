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
    // 지번 꼬리표 "(875번지)", "(894-0)"는 이름이 아님
    .replace(/\(\s*\d+(?:-\d+)?\s*(?:번지)?\s*\)/g, "")
    .replace(/[\s·.\-_,()]/g, "")
    .replace(/아파트$|apt$/i, "")
    .toLowerCase();

/** 단지 번호: "7단지", "2차", 끝자리 숫자("목동신시가지14", "우성2") */
const numbersOf = (s: string) => {
  const out = new Set<string>();
  for (const m of s.matchAll(/(\d+)(?:단지|차)/g)) out.add(String(Number(m[1])));
  const tail = s.match(/(\d+)$/);
  if (tail) out.add(String(Number(tail[1])));
  return out;
};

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
  // 단지 번호가 둘 다 있는데 겹치는 게 없으면 다른 단지
  const nx = numbersOf(x);
  const ny = numbersOf(y);
  if (nx.size && ny.size && ![...nx].some((n) => ny.has(n))) return 0;
  // 한쪽에만 단지 번호가 있으면("신흥주공" vs "신흥주공2") 다른 단지일 수 있어 감점
  const oneSided = nx.size !== ny.size && (nx.size === 0 || ny.size === 0) ? 10 : 0;
  if (x.includes(y) || y.includes(x)) return 90 - Math.min(20, Math.abs(x.length - y.length) * 2) - oneSided;
  const sx = stem(x);
  const sy = stem(y);
  // 번호 뗀 몸통이 너무 짧으면("방화2단지" → "방화") 동네 이름일 뿐이라 쓰지 않음
  if (Math.min(sx.length, sy.length) >= 4 && (sx === sy || sx.includes(sy) || sy.includes(sx))) return 70;
  return Math.round(dice(x, y) * 60);
}

/**
 * 법정동이 같은 후보에서 가장 비슷한 이름. 다른 동이면 이름이 거의 같을 때만.
 * 이름이 똑같지 않은데 2등과 점수 차가 거의 없으면(같은 동에 비슷한 단지가 여럿) 틀릴 수 있어 고르지 않는다.
 */
export function matchKapt(target: { name: string; umdNm: string }, candidates: KaptListItem[]): { item: KaptListItem; score: number } | null {
  const scored = rankKapt(target, candidates);
  const [best, second] = scored;
  if (!best || best.score < 45) return null;
  if (best.score < 100 && second && second.item.kaptCode !== best.item.kaptCode && best.score - second.score < 5) return null;
  return best;
}

/** 이름 점수순 후보 (같은 법정동이 아니면 25점 감점) */
export function rankKapt(target: { name: string; umdNm: string }, candidates: KaptListItem[]): { item: KaptListItem; score: number; sameDong: boolean }[] {
  // "조치원읍 신흥리"처럼 읍면+리로 오면 둘 중 하나만 맞아도 같은 동으로 본다
  const parts = new Set(target.umdNm.trim().split(/\s+/));
  return candidates
    .map((c) => {
      const sameDong = parts.has(c.as3?.trim() ?? "") || parts.has(c.as4?.trim() ?? "");
      return { item: c, score: nameScore(target.name, c.kaptName) - (sameDong ? 0 : 25), sameDong };
    })
    .sort((a, b) => b.score - a.score);
}

/** K-apt 주소("서울특별시 강서구 방화동 875 방화동부센트레빌")에 실거래 지번이 들어 있는지 */
export function addressHasJibun(kaptAddr: string | undefined, umdNm: string, jibun: string | undefined): boolean {
  if (!kaptAddr || !jibun) return false;
  const dong = umdNm.trim().split(/\s+/).pop()!;
  const j = jibun.trim().replace(/^산\s*/, "산");
  const esc = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`${esc(dong)}\\s+${esc(j)}(?![0-9-])`).test(kaptAddr);
}

/** 이 점수 이상이면 확실, 아래면 화면에 "추정" 표시 */
export const CONFIDENT_MATCH = 80;

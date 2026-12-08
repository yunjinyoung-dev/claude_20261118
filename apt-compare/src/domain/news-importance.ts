import type { NewsArticle } from "./types";
import { tokenize } from "./news";

/**
 * 뉴스 중요도 (별 1~5개) — "사회적으로 얼마나 크게 다뤄지는 이슈인가"를 규칙으로 추정한다.
 *
 * 1) 같은 소식 묶기: 새 제목의 핵심 단어(흔한 단어 제외) 중 2개 이상·절반 이상이 기존 묶음 제목들에 있으면 같은 소식.
 * 2) 보도량: 같은 소식을 다룬 서로 다른 언론사 수 → 별 기본값
 *    15곳↑ ★5 · 9곳↑ ★4 · 5곳↑ ★3 · 2곳↑ ★2 · 1곳 ★1
 * 3) 가산(+1, 최대 1번): 속보·단독·긴급, 또는 기준금리·대통령·정부 대책·폭락/급등·사상 최고/최저 등 파급이 큰 단어
 *    (보도한 곳이 3곳 미만이면 가산해도 ★2까지)
 * 4) 정부 보도자료(국토교통부)는 최소 ★3
 * 5) 같은 소식의 가장 최근 기사가 24시간보다 오래됐으면 −1
 */
export const IMPORTANCE_FORMULA =
  "같은 소식을 다룬 언론사 수로 기본 별점(15곳↑ ★5 · 9곳↑ ★4 · 5곳↑ ★3 · 2곳↑ ★2 · 1곳 ★1)을 매기고, 속보·단독이나 기준금리·대통령·정부 대책·폭락/급등·사상 최고 같은 파급이 큰 단어가 있으면 +1, 국토교통부 보도자료는 최소 ★3, 하루 넘게 새 보도가 없으면 −1. 같은 소식은 하나로 묶어 '같은 소식 N곳'으로 표시합니다. 제목만 보고 규칙으로 매긴 추정치예요.";

export interface Importance {
  stars: 1 | 2 | 3 | 4 | 5;
  /** 같은 소식을 다룬 언론사 수 */
  coverage: number;
  /** 같은 소식 묶음 ID (대표 기사 ID) */
  cluster: string;
  /** 별점 근거 (툴팁용) */
  reasons: string[];
}

const FLASH = /속보|단독|긴급|\[1보\]/;
const BIG = [
  "기준금리", "금통위", "대통령", "국회 통과", "대책", "특별법", "폭락", "폭등", "급락", "급등", "사상 최고", "사상 최저", "역대 최대",
  "역대 최저", "최고치", "최저치", "금리 인하", "금리 인상", "금리 동결", "파산", "부도", "디폴트", "탄핵", "전쟁", "관세", "해킹", "유출",
];

const clamp = (n: number) => Math.max(1, Math.min(5, n)) as Importance["stars"];

const cache = new WeakMap<NewsArticle[], Map<string, Importance>>();

export function rankImportance(all: NewsArticle[], now = new Date()): Map<string, Importance> {
  const hit = cache.get(all);
  if (hit) return hit;

  // 흔한 단어(전체 제목의 3% 이상에 나오는 단어)는 묶는 데 쓰지 않는다
  const toks = all.map((a) => tokenize(a.title));
  const df = new Map<string, number>();
  for (const ts of toks) for (const t of ts) df.set(t, (df.get(t) ?? 0) + 1);
  const common = Math.max(30, all.length * 0.03);
  const keys = toks.map((ts) => new Set(ts.filter((t) => (df.get(t) ?? 0) <= common)));

  // 오래된 기사부터 묶음 시드로 — 시드와 비교하므로 체인처럼 엉뚱하게 커지지 않는다
  const order = all.map((_, i) => i).sort((a, b) => all[a].publishedAt.localeCompare(all[b].publishedAt));
  const seeds: { id: string; keys: Set<string>; first: Set<string>; members: number[] }[] = [];
  const byToken = new Map<string, number[]>();
  for (const i of order) {
    const k = keys[i];
    let best = -1;
    if (k.size >= 2) {
      const shared = new Map<number, number>();
      for (const t of k) for (const s of byToken.get(t) ?? []) shared.set(s, (shared.get(s) ?? 0) + 1);
      let bestScore = 0;
      for (const [s, n] of shared) {
        // 새 제목의 핵심 단어 절반 이상이 그 묶음(지금까지 모인 제목들의 단어)에 있으면 같은 소식
        const ratio = n / k.size;
        if (n >= 2 && ratio >= 0.5 && ratio > bestScore) {
          bestScore = ratio;
          best = s;
        }
      }
    }
    if (best >= 0) {
      const seed = seeds[best];
      seed.members.push(i);
      for (const t of k) {
        if (seed.keys.has(t)) continue;
        seed.keys.add(t);
        (byToken.get(t) ?? byToken.set(t, []).get(t)!).push(best);
      }
    } else {
      const s = seeds.push({ id: all[i].id, keys: new Set(k), first: k, members: [i] }) - 1;
      for (const t of k) (byToken.get(t) ?? byToken.set(t, []).get(t)!).push(s);
    }
  }

  // 2차: 표현만 다른 같은 소식("순익 94% 급감" vs "순이익 93.5% 줄어") 묶음끼리 합친다
  const parent = seeds.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < seeds.length; i++) {
    const shared = new Map<number, number>();
    // 묶음이 커지며 늘어난 단어가 아니라 각 묶음 첫 제목의 단어끼리 비교 (사슬처럼 엉뚱하게 이어지지 않게)
    for (const t of seeds[i].first) for (const j of byToken.get(t) ?? []) if (j > i && seeds[j].first.has(t)) shared.set(j, (shared.get(j) ?? 0) + 1);
    for (const [j, n] of shared) {
      if (n >= 3 && n / Math.min(seeds[i].first.size, seeds[j].first.size) >= 0.5) parent[find(j)] = find(i);
    }
  }
  const merged = new Map<number, number[]>();
  seeds.forEach((s, i) => {
    const r = find(i);
    merged.set(r, [...(merged.get(r) ?? []), ...s.members]);
  });
  const groups = [...merged].map(([r, members]) => ({ id: seeds[r].id, members }));

  const out = new Map<string, Importance>();
  for (const s of groups) {
    const members = s.members.map((i) => all[i]);
    const coverage = new Set(members.map((a) => a.press)).size;
    let stars = coverage >= 15 ? 5 : coverage >= 9 ? 4 : coverage >= 5 ? 3 : coverage >= 2 ? 2 : 1;
    const reasons = [coverage > 1 ? `${coverage}개 언론사 보도` : "한 곳만 보도"];
    const titles = members.map((a) => a.title).join(" ");
    const big = BIG.find((w) => titles.includes(w));
    if (FLASH.test(titles) || big) {
      stars = coverage < 3 ? Math.min(2, stars + 1) : stars + 1;
      reasons.push(FLASH.test(titles) ? "속보·단독" : `'${big}'`);
    }
    if (members.some((a) => a.provider.startsWith("rss:"))) {
      stars = Math.max(stars, 3);
      reasons.push("정부 보도자료");
    }
    const newest = Math.max(...members.map((a) => new Date(a.publishedAt).getTime()));
    if (now.getTime() - newest > 24 * 3600_000) {
      stars -= 1;
      reasons.push("하루 넘게 새 보도 없음");
    }
    const imp: Importance = { stars: clamp(stars), coverage, cluster: s.id, reasons };
    for (const a of members) out.set(a.id, imp);
  }
  cache.set(all, out);
  return out;
}

/** 같은 소식은 가장 최근 기사 하나만 남기고 중요도 → 보도량 → 최신순 */
export function hottest<T extends NewsArticle & { importance?: Importance }>(articles: T[]): T[] {
  const seen = new Set<string>();
  const reps: T[] = [];
  for (const a of [...articles].sort((x, y) => y.publishedAt.localeCompare(x.publishedAt))) {
    const c = a.importance?.cluster ?? a.id;
    if (seen.has(c)) continue;
    seen.add(c);
    reps.push(a);
  }
  return reps.sort(
    (x, y) =>
      (y.importance?.stars ?? 0) - (x.importance?.stars ?? 0) ||
      (y.importance?.coverage ?? 0) - (x.importance?.coverage ?? 0) ||
      y.publishedAt.localeCompare(x.publishedAt),
  );
}

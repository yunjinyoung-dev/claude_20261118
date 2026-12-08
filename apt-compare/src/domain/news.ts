import { CATEGORY_TITLE_RULES, NEWS_KEYWORDS, TITLE_ONLY_CATEGORIES } from "@/providers/news/keywords";
import { todayKST } from "./dates";
import { NEWS_CATEGORIES, type NewsArticle, type NewsCategory, type NewsDigest } from "./types";
import { hottest, rankImportance } from "./news-importance";

/* ───────────── 정리 ───────────── */

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", middot: "·", hellip: "…",
  lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”",
};

/** 검색 API가 주는 <b>강조</b> 태그·HTML 엔티티 제거 */
export function stripHtml(s: string): string {
  return s
    .replace(/<[^>]*>/g, "")
    .replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, e: string) => {
      if (e[0] === "#") {
        const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
        return Number.isFinite(code) ? String.fromCodePoint(code) : m;
      }
      return ENTITIES[e.toLowerCase()] ?? m;
    })
    .replace(/\s+/g, " ")
    .trim();
}

/** 중복 판별용 URL: 프로토콜·www·끝 슬래시·utm 파라미터 제거 (기사 번호가 든 쿼리는 유지) */
export function normalizeUrl(url: string): string {
  try {
    const u = new URL(url);
    for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid)/i.test(k)) u.searchParams.delete(k);
    const host = u.hostname.replace(/^(www|m)\./, "");
    return `${host}${u.pathname.replace(/\/$/, "")}${u.search}`.toLowerCase();
  } catch {
    return url.trim().toLowerCase();
  }
}

/** 중복 판별용 제목: [단독]·(종합) 같은 말머리, 공백·문장부호 제거 */
export function titleKey(title: string): string {
  return title
    .replace(/^(\s*[\[(【<][^\])】>]{1,8}[\])】>]\s*)+/, "")
    .replace(/[^0-9a-zA-Z가-힣]/g, "")
    .toLowerCase();
}

/** 짧은 해시 (기사 ID) */
export function hashId(s: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0;
  for (let i = 0; i < s.length; i++) {
    h1 = Math.imul(h1 ^ s.charCodeAt(i), 16777619);
    h2 = (h2 * 31 + s.charCodeAt(i)) | 0;
  }
  return (h1 >>> 0).toString(36) + (h2 >>> 0).toString(36);
}

/* ───────────── 분류 ───────────── */

const KEYWORD_CATEGORIES = new Map(NEWS_KEYWORDS.map((k) => [k.keyword, k.categories]));

/** 수집 검색어의 기본 카테고리 + 제목 단어 규칙 */
export function categorize(title: string, matchedKeywords: string[]): NewsCategory[] {
  const set = new Set<NewsCategory>();
  for (const k of matchedKeywords) for (const c of KEYWORD_CATEGORIES.get(k) ?? []) if (!TITLE_ONLY_CATEGORIES.has(c)) set.add(c);
  for (const [cat, words] of Object.entries(CATEGORY_TITLE_RULES) as [NewsCategory, string[]][]) {
    if (words.some((w) => title.includes(w))) set.add(cat);
  }
  return [...set];
}

/**
 * 여러 검색어 결과 합치기: 원문 URL 또는 정리된 제목이 같으면 하나로 보고
 * 검색어·카테고리를 합친다. 최신순 정렬.
 */
export function dedupe(articles: NewsArticle[]): NewsArticle[] {
  const byUrl = new Map<string, NewsArticle>();
  const byTitle = new Map<string, NewsArticle>();
  const out: NewsArticle[] = [];
  for (const a of articles) {
    const u = normalizeUrl(a.url);
    const t = titleKey(a.title);
    const dup = byUrl.get(u) ?? (t.length >= 8 ? byTitle.get(t) : undefined);
    if (dup) {
      dup.matchedKeywords = [...new Set([...dup.matchedKeywords, ...a.matchedKeywords])];
      continue;
    }
    const copy = { ...a, matchedKeywords: [...a.matchedKeywords], categories: [...a.categories] };
    byUrl.set(u, copy);
    if (t.length >= 8) byTitle.set(t, copy);
    out.push(copy);
  }
  // 제공자가 미리 정한 카테고리(예: 국토부 보도자료 = 정책)는 유지
  for (const a of out) a.categories = [...new Set([...a.categories, ...categorize(a.title, a.matchedKeywords)])];
  return out.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
}

/* ───────────── 키워드 ───────────── */

const PARTICLES = ["으로", "에서", "까지", "부터", "에게", "보다", "처럼", "에도", "에는", "이라", "라고", "은", "는", "이", "가", "을", "를", "에", "의", "도", "로", "와", "과", "만"];
const STOPWORDS = new Set([
  "기자", "뉴스", "속보", "단독", "종합", "오늘", "내일", "어제", "올해", "지난해", "작년", "지난", "이번", "최근", "관련",
  "대비", "위해", "통해", "대한", "따른", "이후", "만에", "사진", "포토", "영상", "그래픽", "주간", "전망", "분석", "발표",
  "가능", "예정", "우려", "논란", "개월", "시장", "업계", "정부", "있다", "없다", "한다", "했다", "된다", "이상", "이하",
  ...NEWS_KEYWORDS.flatMap((k) => k.keyword.split(" ")),
  "대출", "규제", "예시",
]);

export function tokenize(title: string): string[] {
  const tokens = title.split(/[^0-9A-Za-z가-힣]+/).filter(Boolean);
  const out = new Set<string>();
  for (let t of tokens) {
    if (/\d/.test(t)) continue;
    for (const p of PARTICLES) {
      if (t.endsWith(p) && t.length - p.length >= 2) {
        t = t.slice(0, -p.length);
        break;
      }
    }
    if (t.length < 2 || STOPWORDS.has(t)) continue;
    out.add(t);
  }
  return [...out];
}

/** 제목에 가장 많이 등장한 단어 (기사당 1회) */
export function topKeywords(titles: string[], n = 5): { word: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const t of titles) for (const w of tokenize(t)) counts.set(w, (counts.get(w) ?? 0) + 1);
  return [...counts]
    .filter(([, c]) => c >= 2)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, n)
    .map(([word, count]) => ({ word, count }));
}

/* ───────────── 관심지역 ───────────── */

/** "서울 마포구" + "아현동" → ["마포구", "마포", "아현동"] (두 글자 미만·한 글자 줄임은 제외) */
export function interestTermsFrom(regionLabel: string, umdNm?: string): string[] {
  const parts = regionLabel.split(" ").slice(1); // 시도 제외
  const terms = new Set<string>();
  for (const p of parts) {
    if (p.length >= 2) terms.add(p);
    const short = p.replace(/[시군구]$/, "");
    if (short.length >= 2 && short !== p) terms.add(short);
  }
  if (umdNm && umdNm.length >= 3) terms.add(umdNm);
  return [...terms];
}

/* ───────────── 다이제스트 ───────────── */

const kstDateOf = (iso: string) => todayKST(new Date(iso));

export interface DigestOptions {
  interest?: string[];
  /** 키워드 칩 필터 */
  word?: string;
  /** 분류 탭: 지정하면 그 분류 기사를 최근 2일치 전부(최대 300건) 돌려준다 */
  category?: NewsCategory;
  /** 검색 모드: 공백으로 나눈 단어가 모두 제목·요약·언론사에 들어간 기사 */
  q?: string;
  limit?: number;
  now?: Date;
}

const MAX_LIST = 300;

/** 검색어 → 판별 함수 (대소문자 무시, 단어 모두 포함) */
export function matchQuery(q: string): ((a: Pick<NewsArticle, "title" | "summary" | "press">) => boolean) | null {
  const terms = q.toLowerCase().split(/\s+/).filter(Boolean);
  if (!terms.length) return null;
  return (a) => {
    const hay = `${a.title} ${a.summary} ${a.press}`.toLowerCase();
    return terms.every((t) => hay.includes(t));
  };
}

/** 수집·중복 제거된 전체 기사 → 화면용 다이제스트 */
export function buildDigest(
  all: NewsArticle[],
  base: Pick<NewsDigest, "fetchedAt" | "warnings">,
  { interest = [], word, category, q, limit = 120, now = new Date() }: DigestOptions = {},
): NewsDigest {
  const today = todayKST(now);
  const yesterday = todayKST(new Date(now.getTime() - 86400_000));
  const todays = all.filter((a) => kstDateOf(a.publishedAt) === today);
  const categoryCounts = { all: todays.length, ...Object.fromEntries(NEWS_CATEGORIES.map((c) => [c, 0])) } as Record<NewsCategory | "all", number>;
  for (const a of todays) for (const c of a.categories) categoryCounts[c]++;

  const importance = rankImportance(all, now);
  const withInterest = (a: NewsArticle): NewsArticle => {
    const hit = interest.filter((t) => a.title.includes(t));
    const imp = importance.get(a.id);
    return { ...a, ...(hit.length ? { interest: hit } : {}), ...(imp ? { importance: imp } : {}) };
  };
  const match = q ? matchQuery(q) : null;
  const searched = match ? all.filter(match) : all;
  let pool = (word ? searched.filter((a) => a.title.includes(word)) : searched).map(withInterest);
  if (category) pool = pool.filter((a) => a.categories.includes(category));
  const focused = Boolean(match || category);
  // 관심지역 기사는 최근 12시간 안의 것만 최대 3건 맨 위로 (오래된 기사가 위에 박혀 있지 않게), 나머지는 최신순
  const pinFrom = now.getTime() - 12 * 3600_000;
  const interestFirst = pool.filter((a) => a.interest && new Date(a.publishedAt).getTime() >= pinFrom).slice(0, 3);
  const ids = new Set(interestFirst.map((a) => a.id));
  const rest = pool.filter((a) => !ids.has(a.id));
  // 탭마다 기사가 충분하도록: 전체 최신 limit건 + 카테고리별 최신 30건 (최신순 유지)
  const pick = new Set(rest.slice(0, limit).map((a) => a.id));
  for (const c of NEWS_CATEGORIES) {
    for (const a of rest.filter((x) => x.categories.includes(c)).slice(0, 30)) pick.add(a.id);
  }
  // 정부 보도자료(RSS)는 건수가 적고 며칠 묵은 경우가 많아 최신 기사에 밀리지 않게 항상 포함
  for (const a of rest) if (a.provider.startsWith("rss:")) pick.add(a.id);
  // 검색·분류 지정 시에는 해당 기사를 전부 (최신순, 최대 300건)
  const articles = focused ? [...interestFirst, ...rest].slice(0, MAX_LIST) : [...interestFirst, ...rest.filter((a) => pick.has(a.id))];
  const sourceCounts: Record<string, number> = {};
  for (const a of all) {
    const k = a.provider.replace(/^rss:/, "");
    sourceCounts[k] = (sourceCounts[k] ?? 0) + 1;
  }

  return {
    status: "ok",
    articles,
    hot: hottest(pool).slice(0, MAX_LIST),
    categoryCounts,
    topKeywords: topKeywords(todays.map((a) => a.title)),
    todayCount: todays.length,
    // 공정한 비교를 위해 어제도 "지금과 같은 시각까지"만 센다
    yesterdayCount: all.filter(
      (a) => kstDateOf(a.publishedAt) === yesterday && new Date(a.publishedAt).getTime() <= now.getTime() - 86400_000,
    ).length,
    fetchedAt: base.fetchedAt,
    warnings: base.warnings,
    sourceCounts,
    searchCount: match ? pool.length : undefined,
  };
}

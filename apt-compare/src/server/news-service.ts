import "server-only";
import { buildDigest, dedupe, type DigestOptions } from "@/domain/news";
import { todayKST } from "@/domain/dates";
import { NEWS_CATEGORIES, type NewsArticle, type NewsDigest } from "@/domain/types";
import { NEWS_KEYWORDS, NEWS_REVALIDATE_SECONDS } from "@/providers/news/keywords";
import { NaverNewsProvider } from "@/providers/news/naver";
import { RssNewsProvider } from "@/providers/news/rss";
import { GoogleNewsProvider } from "@/providers/news/google";

/** 국토교통부 보도자료 RSS (국토부 RSS 서비스 안내 페이지 기준) */
const MOLIT_PRESS_RSS = "https://www.molit.go.kr/dev/board/board_rss.jsp?rss_id=NEWS";
import { SampleNewsProvider } from "@/providers/news/sample";
import { NewsApiError, type NewsProvider } from "@/providers/news/types";
import { readJson, writeJson } from "./blob-store";
import { cached } from "./cache";
import { serverEnv } from "./env";

function providers(): NewsProvider[] {
  const list: NewsProvider[] = [];
  const hubId = serverEnv.naverHubKeyId();
  const hubKey = serverEnv.naverHubKey();
  const id = serverEnv.naverClientId();
  const secret = serverEnv.naverClientSecret();
  // HUB 키를 우선 사용, 없으면 기존 개발자센터 키
  if (hubId && hubKey) list.push(new NaverNewsProvider({ kind: "hub", id: hubId, secret: hubKey }));
  else if (id && secret) list.push(new NaverNewsProvider({ kind: "legacy", id, secret }));
  // 확장: NEWS_RSS_FEEDS="언론사|URL,언론사|URL"
  for (const entry of (process.env.NEWS_RSS_FEEDS ?? "").split(",").filter(Boolean)) {
    const [press, url] = entry.split("|");
    if (press && url) list.push(new RssNewsProvider(press.trim(), url.trim()));
  }
  // 키 없이 쓰는 기본 출처 (끄려면 NEWS_FREE_SOURCES=0)
  if (process.env.NEWS_FREE_SOURCES !== "0" && process.env.USE_SAMPLE_DATA !== "1") {
    list.push(new GoogleNewsProvider());
    list.push(new RssNewsProvider("국토교통부", MOLIT_PRESS_RSS, { all: true, categories: ["policy"] }));
  }
  if (list.length === 0 && process.env.USE_SAMPLE_DATA === "1") list.push(new SampleNewsProvider());
  return list;
}

interface Collected {
  articles: NewsArticle[];
  fetchedAt: string;
  warnings: string[];
  failedAll: boolean;
  firstError?: string;
}

/** 검색어별 마지막 성공 결과 (일시적 차단 때 대신 사용) */
const lastGood = new Map<string, NewsArticle[]>();

const STORE_PATH = "news/v1/collected.json";
const STORE_MAX_AGE_MS = 24 * 3600_000;
const sourcesOf = (list: NewsProvider[]) => list.map((p) => p.name).join(",");
/** 이 서버가 마지막으로 읽거나 모은 결과 */
let latest: (Collected & { sources: string }) | null = null;
const isFresh = (c: Collected) => Date.now() - Date.parse(c.fetchedAt) < NEWS_REVALIDATE_SECONDS * 1000;

/**
 * 메모리 → 저장소 순으로 찾아 바로 돌려주고, 10분 지났으면 background로 새로 모은다.
 * 전부 새로 모으면 7초쯤 걸려서, 기다리는 것은 저장분이 없을 때(하루 넘게 안 쓴 경우)뿐이다.
 */
async function load(list: NewsProvider[]): Promise<{ c: Collected; background?: () => Promise<void> }> {
  const sources = sourcesOf(list);
  if (latest?.sources !== sources || !isFresh(latest)) {
    const saved = await readJson<Collected & { sources: string }>(STORE_PATH);
    if (saved?.sources === sources && (latest?.sources !== sources || saved.fetchedAt > latest.fetchedAt)) latest = saved;
  }
  const refresh = async () => {
    const c = await collect(list);
    if (latest?.fetchedAt === c.fetchedAt) return c;
    latest = { ...c, sources };
    await writeJson(STORE_PATH, latest);
    return c;
  };
  if (latest?.sources === sources && Date.now() - Date.parse(latest.fetchedAt) < STORE_MAX_AGE_MS)
    return { c: latest, background: isFresh(latest) ? undefined : () => refresh().then(() => {}) };
  return { c: await refresh() };
}

/** 모든 제공자 × 검색어를 병렬 호출 (10분 캐시). 일부 실패는 warnings로만 남긴다. */
function collect(list: NewsProvider[]): Promise<Collected> {
  return cached(`news:${sourcesOf(list)}`, NEWS_REVALIDATE_SECONDS, async () => {
    // 어제 0시(KST)까지 넘겨 받아야 "어제 대비" 계산이 가능
    const since = new Date(`${todayKST(new Date(Date.now() - 86400_000))}T00:00:00+09:00`).toISOString();
    const jobs = list.flatMap((p) => (p.fetchAll ? [{ p, keyword: p.name }] : NEWS_KEYWORDS.map(({ keyword }) => ({ p, keyword }))));
    // 구글 뉴스는 한꺼번에 30여 건을 보내면 429(요청 과다)로 막혀서 4개씩 나눠 보내고, 429면 잠시 뒤 한 번 더 시도
    const run = async ({ p, keyword }: (typeof jobs)[number]) => {
      const once = () => (p.fetchAll ? p.fetchAll() : p.fetch({ keyword, limit: 1000, since }));
      try {
        const got = await once();
        lastGood.set(`${p.name}|${keyword}`, got);
        return got;
      } catch (e) {
        if (!/429|503/.test(String((e as Error).message))) throw e;
        await new Promise((r) => setTimeout(r, 1500 + Math.random() * 1000));
        const got = await once();
        lastGood.set(`${p.name}|${keyword}`, got);
        return got;
      }
    };
    const results: PromiseSettledResult<NewsArticle[]>[] = new Array(jobs.length);
    let next = 0;
    await Promise.all(
      Array.from({ length: 4 }, async () => {
        while (next < jobs.length) {
          const i = next++;
          results[i] = await run(jobs[i]).then(
            (value) => ({ status: "fulfilled" as const, value }),
            (reason: unknown) => {
              // 실패하면 이 서버가 마지막으로 받은 결과(있으면)로 대신한다
              const prev = lastGood.get(`${jobs[i].p.name}|${jobs[i].keyword}`);
              return prev ? { status: "fulfilled" as const, value: prev } : { status: "rejected" as const, reason };
            },
          );
        }
      }),
    );
    const warnings: string[] = [];
    const raw: NewsArticle[] = [];
    let firstError: string | undefined;
    results.forEach((r, i) => {
      if (r.status === "fulfilled") raw.push(...r.value);
      else {
        const msg = r.reason instanceof NewsApiError ? r.reason.message : String(r.reason);
        firstError ??= msg;
        warnings.push(jobs[i].p.fetchAll ? `${jobs[i].p.name.replace("rss:", "")} 보도자료를 불러오지 못했어요` : `'${jobs[i].keyword}' 기사 수집 실패`);
        console.warn(`[news] ${jobs[i].p.name}/${jobs[i].keyword}:`, msg);
      }
    });
    const failedAll = results.every((r) => r.status === "rejected");
    if (failedAll) throw new NewsApiError(firstError ?? "뉴스를 불러오지 못했습니다.", "upstream"); // 실패는 캐시하지 않음
    return { articles: dedupe(raw), fetchedAt: new Date().toISOString(), warnings, failedAll, firstError };
  });
}

const EMPTY = { articles: [], categoryCounts: Object.fromEntries(["all", ...NEWS_CATEGORIES].map((c) => [c, 0])) as NewsDigest["categoryCounts"], topKeywords: [], todayCount: 0, yesterdayCount: 0, warnings: [] };

/** 화면용 뉴스. 어떤 경우에도 throw하지 않는다 (뉴스가 실패해도 대시보드는 정상 동작) */
export async function getNewsDigest(opts: DigestOptions): Promise<{ digest: NewsDigest; background?: () => Promise<void> }> {
  const list = providers();
  if (list.length === 0) {
    const digest: NewsDigest = {
      ...EMPTY,
      status: "not_configured",
      message: "뉴스 API 키가 설정되지 않았습니다. NAVER_APIHUB_KEY_ID / NAVER_APIHUB_KEY(또는 기존 NAVER_CLIENT_ID / NAVER_CLIENT_SECRET)를 설정하세요.",
      fetchedAt: new Date().toISOString(),
    };
    return { digest };
  }
  try {
    const { c, background } = await load(list);
    const digest = buildDigest(c.articles, { fetchedAt: c.fetchedAt, warnings: c.warnings }, opts);
    return { digest: background ? { ...digest, stale: true } : digest, background };
  } catch (e) {
    return { digest: { ...EMPTY, status: "error", message: (e as Error).message, fetchedAt: new Date().toISOString() } };
  }
}

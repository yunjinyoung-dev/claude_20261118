import { after, type NextRequest } from "next/server";
import { NEWS_CATEGORIES, type NewsCategory, type NewsDigest } from "@/domain/types";
import { getNewsDigest } from "@/server/news-service";

export const maxDuration = 60;

/** 화면마다 쓰는 것만 보낸다. home: 큰 소식 후보와 관심지역 기사 / page: 묶은 목록(hot)만 */
function forView(d: NewsDigest, view: string | null): NewsDigest {
  if (!d.hot) return d;
  if (view === "home") return { ...d, hot: d.hot.slice(0, 40), articles: d.articles.filter((a) => a.interest).slice(0, 10) };
  if (view === "page") return { ...d, articles: [] };
  return d;
}

/**
 * GET /api/news?interest=마포구,마포,아현동&word=재건축&cat=finance&q=삼성 HBM
 * &view=home|page: 그 화면에 필요한 것만.
 * 저장해 둔 결과를 바로 주고, 10분 지났으면 응답 뒤에 새로 모은다(stale). interest/word는 캐시된 목록에서 거르기만 한다.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const interest = (sp.get("interest") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length >= 2)
    .slice(0, 30);
  const word = sp.get("word")?.trim() || undefined;
  const q = sp.get("q")?.trim().slice(0, 50) || undefined;
  const cat = sp.get("cat");
  const category = (NEWS_CATEGORIES as readonly string[]).includes(cat ?? "") ? (cat as NewsCategory) : undefined;
  const { digest, background } = await getNewsDigest({ interest, word, q, category });
  if (background) after(() => background().catch((e) => console.warn("[news] refresh failed", (e as Error).message)));
  return Response.json(forView(digest, sp.get("view")), {
    headers: { "Cache-Control": digest.status === "ok" && !digest.stale ? "public, s-maxage=300, stale-while-revalidate=600" : "no-store" },
  });
}

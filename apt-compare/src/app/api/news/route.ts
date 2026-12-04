import type { NextRequest } from "next/server";
import { getNewsDigest } from "@/server/news-service";

export const maxDuration = 30;

/**
 * GET /api/news?interest=마포구,마포,아현동&word=재건축
 * 수집 결과는 서버에서 10분 캐시. interest/word는 캐시된 목록에서 거르기만 한다.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const interest = (sp.get("interest") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => s.length >= 2)
    .slice(0, 30);
  const word = sp.get("word")?.trim() || undefined;
  const digest = await getNewsDigest({ interest, word });
  return Response.json(digest, {
    headers: { "Cache-Control": digest.status === "ok" ? "public, s-maxage=300, stale-while-revalidate=600" : "no-store" },
  });
}

import { loadComplexDetail } from "@/server/complex-detail-store";
import { errorResponse, MAX_MONTHS } from "@/server/complex-service";
import { after, type NextRequest } from "next/server";

/** 처음 조회하는 지역은 공공데이터를 수십 번 호출하므로 넉넉히 (Vercel 함수 최대 실행 시간) */
export const maxDuration = 60;

/** GET /api/complexes/11440-123?years=3  (1~5년) */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  const { id } = await ctx.params;
  const years = Number(req.nextUrl.searchParams.get("years") ?? 3);
  const months = Math.min(MAX_MONTHS, Math.max(12, Math.round((Number.isFinite(years) ? years : 3) * 12)));
  try {
    const { data, background } = await loadComplexDetail(decodeURIComponent(id), months);
    if (background) after(() => background().catch((e) => console.warn("[detail] refresh failed", id, (e as Error).message)));
    return Response.json(data, { headers: { "Cache-Control": data.stale ? "no-store" : "private, max-age=600" } });
  } catch (e) {
    return errorResponse(e);
  }
}

import type { NextRequest } from "next/server";
import { revalidateTag } from "next/cache";
import { getSeoulMoves, MOVE_PERIODS, movesTag, type MovePeriod } from "@/server/seoul-moves";

// 처음 한 번은 서울 25개 구 × 13개월을 받아야 해서 오래 걸릴 수 있다 (이후 캐시)
export const maxDuration = 300;

/** GET /api/moves?days=1|7|30 — 서울 구별 실거래 등락 (직전 거래 대비) */
export async function GET(req: NextRequest) {
  const d = Number(req.nextUrl.searchParams.get("days"));
  const days: MovePeriod = (MOVE_PERIODS as readonly number[]).includes(d) ? (d as MovePeriod) : 1;
  try {
    const data = await getSeoulMoves(days);
    const partial = data.warnings.length > 0;
    // 일부 구가 빠진 결과는 1분 뒤부터 다시 계산하게 표시 (다음 요청은 이 결과를 주면서 뒤에서 새로 계산)
    if (partial && Date.now() - Date.parse(data.updatedAt) > 60_000) revalidateTag(movesTag(days), "max");
    const cache = partial ? "public, s-maxage=30" : "public, s-maxage=300, stale-while-revalidate=86400";
    return Response.json(data, { headers: { "Cache-Control": cache } });
  } catch (e) {
    return Response.json({ error: (e as Error).message || "실거래 자료를 불러오지 못했습니다." }, { status: 502 });
  }
}

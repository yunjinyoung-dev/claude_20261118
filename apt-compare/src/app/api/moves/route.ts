import type { NextRequest } from "next/server";
import { getSeoulMoves, MOVE_PERIODS, warmSeoulMoves, type MovePeriod } from "@/server/seoul-moves";

// 처음 한 번은 서울 25개 구 × 13개월을 받아야 해서 오래 걸릴 수 있다 (이후 캐시)
export const maxDuration = 300;

/**
 * GET /api/moves?days=1|7|30 — 서울 구별 실거래 등락 (직전 거래 대비)
 * &warm=1: 빠진 구가 없을 때까지 채운 뒤 응답 (매일 새벽 Vercel Cron)
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const d = Number(sp.get("days"));
  const days: MovePeriod = (MOVE_PERIODS as readonly number[]).includes(d) ? (d as MovePeriod) : 1;
  try {
    const warm = sp.get("warm") === "1" ? await warmSeoulMoves() : null;
    const data = await getSeoulMoves(days);
    // 다 채운 결과만 CDN에 둔다: 5분 동안은 그대로, 이후 하루 동안은 이전 결과를 바로 주고 뒤에서 새로 계산.
    // 빠진 구가 있는 결과는 CDN에 남기지 않아 이전의 온전한 결과를 덮어쓰지 않는다.
    const cache = warm || data.warnings.length ? "no-store" : "public, s-maxage=300, stale-while-revalidate=86400";
    return Response.json(warm ? { ...data, warm } : data, { headers: { "Cache-Control": cache } });
  } catch (e) {
    return Response.json({ error: (e as Error).message || "실거래 자료를 불러오지 못했습니다." }, { status: 502, headers: { "Cache-Control": "no-store" } });
  }
}

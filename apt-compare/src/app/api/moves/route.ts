import { after, type NextRequest } from "next/server";
import { packMoves } from "@/domain/moves-wire";
import {
  getMoves,
  MOVE_AREAS,
  MOVE_PERIODS,
  refreshMoves,
  warmMoves,
  type MoveArea,
  type MovePeriod,
} from "@/server/seoul-moves";

// 저장해 둔 결과가 하나도 없을 때(처음 한 번)만 오래 걸린다
export const maxDuration = 300;

/**
 * GET /api/moves?days=1|7|30&area=seoul|gg|ic — 서울·경기·인천 실거래 등락 (직전 거래 대비)
 * 저장해 둔 결과를 바로 주고, 3시간 지났으면 응답 뒤에 새로 계산한다.
 * &v=2: 압축한 형식 (domain/moves-wire.ts, 화면에서 사용)
 * &warm=1: 빠진 지역이 없을 때까지 새로 받아 저장 (매일 새벽 Vercel Cron)
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const d = Number(sp.get("days"));
  const days: MovePeriod = (MOVE_PERIODS as readonly number[]).includes(d)
    ? (d as MovePeriod)
    : 1;
  const area: MoveArea = (MOVE_AREAS as readonly string[]).includes(
    sp.get("area") ?? "",
  )
    ? (sp.get("area") as MoveArea)
    : "seoul";
  try {
    const warm = sp.get("warm") === "1" ? await warmMoves(area) : null;
    const { data, stale } = await getMoves(days, area);
    if (stale && !warm)
      after(() =>
        refreshMoves(area).catch((e) =>
          console.warn("[moves] refresh failed", area, (e as Error).message),
        ),
      );
    const cache =
      warm || data.warnings.length
        ? "no-store"
        : "public, s-maxage=300, stale-while-revalidate=86400";
    return Response.json(warm ? { ...data, warm } : sp.get("v") === "2" ? packMoves(data) : data, {
      headers: { "Cache-Control": cache },
    });
  } catch (e) {
    return Response.json(
      { error: (e as Error).message || "실거래 자료를 불러오지 못했습니다." },
      { status: 502, headers: { "Cache-Control": "no-store" } },
    );
  }
}

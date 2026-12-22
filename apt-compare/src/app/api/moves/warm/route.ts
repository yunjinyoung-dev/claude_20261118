import { getSeoulMoves, MOVE_PERIODS } from "@/server/seoul-moves";

// 매일 새벽 Vercel Cron이 불러 캐시를 미리 채운다 (vercel.json crons)
export const maxDuration = 300;
export const dynamic = "force-dynamic";

/** GET /api/moves/warm — 직전일·7일·30일 결과를 미리 계산 */
export async function GET() {
  const started = Date.now();
  const out: Record<string, unknown> = {};
  for (const d of MOVE_PERIODS) {
    try {
      const r = await getSeoulMoves(d);
      out[d] = { to: r.to, moves: r.moves.length, warnings: r.warnings.length };
    } catch (e) {
      out[d] = { error: (e as Error).message };
    }
  }
  return Response.json({ ms: Date.now() - started, ...out }, { headers: { "Cache-Control": "no-store" } });
}

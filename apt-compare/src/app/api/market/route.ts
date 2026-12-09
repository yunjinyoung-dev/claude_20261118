import { getMarket } from "@/server/market-service";

export const dynamic = "force-dynamic";

/** GET /api/market — 코스피·코스닥·S&P500·나스닥·다우·원/달러 (한국투자증권 KIS) */
export async function GET() {
  const m = await getMarket();
  const r = m.refreshSec ?? 300;
  const sMax = r <= 15 ? 10 : r <= 60 ? 30 : 120;
  return Response.json(m, {
    headers: { "Cache-Control": m.status === "ok" ? `public, s-maxage=${sMax}, stale-while-revalidate=${sMax * 2}` : "no-store" },
  });
}

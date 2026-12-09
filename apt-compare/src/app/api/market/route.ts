import { getMarket } from "@/server/market-service";

export const dynamic = "force-dynamic";

/** GET /api/market — 코스피·코스닥·S&P500·나스닥·다우·원/달러 (한국투자증권 KIS) */
export async function GET() {
  const m = await getMarket();
  const live = m.open.kr || m.open.us;
  return Response.json(m, {
    headers: { "Cache-Control": m.status === "ok" ? `public, s-maxage=${live ? 10 : 120}, stale-while-revalidate=${live ? 20 : 300}` : "no-store" },
  });
}

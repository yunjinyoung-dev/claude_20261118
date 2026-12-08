import type { NextRequest } from "next/server";
import { parseFinderQuery, runFinder } from "@/domain/finder";
import { regionLabel } from "@/domain/regions";
import { finderInfo, finderRows } from "@/server/finder";
import { regionByCode } from "@/server/regions";

const PAGE = 30;

/**
 * GET /api/finder?r=11500,11710&price=5-10,10-15&py=30&hh=500-1000&age=0-5&basis=median&sort=price_asc&offset=0
 * 미리 만들어 둔 전국 단지·평형별 12개월 시세(scripts/build-complex-index.mjs)에서 거른다.
 */
export async function GET(req: NextRequest) {
  const sp = req.nextUrl.searchParams;
  const q = parseFinderQuery(sp);
  const offset = Math.max(0, Number(sp.get("offset")) || 0);
  const hits = runFinder(finderRows(), q);
  const results = hits.slice(offset, offset + PAGE).map((h) => {
    const r = regionByCode(h.lawdCd);
    return { ...h, regionLabel: r ? regionLabel(r) : h.lawdCd };
  });
  return Response.json(
    { total: hits.length, offset, results, info: finderInfo() },
    { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" } },
  );
}

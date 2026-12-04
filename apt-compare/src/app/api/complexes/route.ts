import { errorResponse, searchComplexes } from "@/server/complex-service";
import type { NextRequest } from "next/server";

/** GET /api/complexes?q=마포 래미안[&lawdCd=11440] */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams.get("q")?.trim() ?? "";
  const lawdCd = req.nextUrl.searchParams.get("lawdCd") ?? undefined;
  if (!q && !lawdCd) return Response.json({ error: "검색어를 입력하세요.", code: "bad_request" }, { status: 400 });
  if (lawdCd && !/^\d{5}$/.test(lawdCd)) {
    return Response.json({ error: "lawdCd는 5자리 숫자입니다.", code: "bad_request" }, { status: 400 });
  }
  try {
    const data = await searchComplexes(q, lawdCd);
    return Response.json(data, { headers: { "Cache-Control": "private, max-age=600" } });
  } catch (e) {
    return errorResponse(e);
  }
}

import { getSeoulMoves, MOVE_PERIODS } from "@/server/seoul-moves";

// 배포 직후·매일 새벽(Vercel Cron) 불러 캐시를 미리 채운다.
// 공공데이터 서버가 요청을 자주 거절해서, 빠진 구가 없을 때까지 잠깐씩 쉬며 반복한다 (최대 약 4분)
export const maxDuration = 300;
export const dynamic = "force-dynamic";

export async function GET() {
  const started = Date.now();
  const rounds: unknown[] = [];
  for (let round = 1; ; round++) {
    const out: Record<string, unknown> = {};
    let complete = true;
    for (const d of MOVE_PERIODS) {
      try {
        const r = await getSeoulMoves(d);
        out[d] = { to: r.to, moves: r.moves.length, warnings: r.warnings.length };
        if (r.warnings.length) complete = false;
      } catch (e) {
        out[d] = { error: (e as Error).message };
        complete = false;
      }
    }
    rounds.push(out);
    if (complete || Date.now() - started > 200_000) {
      return Response.json({ complete, ms: Date.now() - started, rounds }, { headers: { "Cache-Control": "no-store" } });
    }
    // 메모리에 1분 보관된 부분 결과가 풀린 뒤 다시
    await new Promise((r) => setTimeout(r, 62_000));
  }
}

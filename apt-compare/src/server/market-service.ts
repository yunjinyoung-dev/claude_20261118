import "server-only";
import { marketOpen, type IndexQuote, type MarketResponse } from "@/domain/market";
import { KisMarketProvider } from "@/providers/market/kis";
import { TossMarketProvider } from "@/providers/market/toss";
import { cached } from "./cache";
import { serverEnv } from "./env";

interface Provider {
  source: string;
  quotes(now: Date): Promise<{ quotes: IndexQuote[]; errors: string[] }>;
}

/** 한국투자증권 키가 있으면 한투, 없으면 토스증권 (토스는 허용 IP 등록이 필요해 Vercel처럼 IP가 바뀌는 서버에선 막힌다) */
function provider(): Provider | null {
  const key = serverEnv.kisAppKey();
  const secret = serverEnv.kisAppSecret();
  if (key && secret) {
    const p = new KisMarketProvider(key, secret);
    return { source: "한국투자증권", quotes: (now) => p.quotes(now) };
  }
  const tid = serverEnv.tossClientId();
  const tsec = serverEnv.tossClientSecret();
  if (tid && tsec) {
    const p = new TossMarketProvider(tid, tsec);
    return { source: "토스증권", quotes: () => p.quotes() };
  }
  return null;
}

/** 실패 후 잠시 재시도 안 함 (허용 IP 미등록처럼 계속 실패할 때 매 요청마다 토큰 발급을 시도하지 않도록) */
let failedUntil = 0;
let lastError = "";

/** 지수 시세. 장중 15초, 장 마감 때 5분 서버 캐시. throw하지 않는다 */
export async function getMarket(now = new Date()): Promise<MarketResponse> {
  const open = marketOpen(now);
  const p = provider();
  if (!p) {
    return { status: "not_configured", message: "KIS_APP_KEY / KIS_APP_SECRET이 설정되지 않았어요.", quotes: [], open, fetchedAt: now.toISOString() };
  }
  if (Date.now() < failedUntil) return { status: "error", source: p.source, message: lastError, quotes: [], open, fetchedAt: now.toISOString() };
  try {
    const ttl = open.kr || open.us ? 15 : 300;
    const r = await cached(`market:${p.source}`, ttl, async () => {
      const got = await p.quotes(now);
      if (got.errors.length) console.warn("[market]", got.errors.join(" | "));
      if (!got.quotes.length) throw new Error(got.errors[0] ?? "지수를 받지 못했어요"); // 전부 실패는 캐시하지 않음
      return { ...got, fetchedAt: new Date().toISOString() };
    });
    return { status: "ok", source: p.source, quotes: r.quotes, open, fetchedAt: r.fetchedAt };
  } catch (e) {
    lastError = (e as Error).message;
    failedUntil = Date.now() + 5 * 60_000;
    console.warn("[market] failed:", lastError);
    return { status: "error", source: p.source, message: lastError, quotes: [], open, fetchedAt: now.toISOString() };
  }
}

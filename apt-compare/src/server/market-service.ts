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

/** 토스증권 키가 있으면 토스, 없으면 한국투자증권 */
function provider(): Provider | null {
  const tid = serverEnv.tossClientId();
  const tsec = serverEnv.tossClientSecret();
  if (tid && tsec) {
    const p = new TossMarketProvider(tid, tsec);
    return { source: "토스증권", quotes: () => p.quotes() };
  }
  const key = serverEnv.kisAppKey();
  const secret = serverEnv.kisAppSecret();
  if (key && secret) {
    const p = new KisMarketProvider(key, secret);
    return { source: "한국투자증권", quotes: (now) => p.quotes(now) };
  }
  return null;
}

/** 지수 시세. 장중 15초, 장 마감 때 5분 서버 캐시. throw하지 않는다 */
export async function getMarket(now = new Date()): Promise<MarketResponse> {
  const open = marketOpen(now);
  const p = provider();
  if (!p) {
    return { status: "not_configured", message: "TOSS_CLIENT_ID / TOSS_CLIENT_SECRET이 설정되지 않았어요.", quotes: [], open, fetchedAt: now.toISOString() };
  }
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
    return { status: "error", source: p.source, message: (e as Error).message, quotes: [], open, fetchedAt: now.toISOString() };
  }
}

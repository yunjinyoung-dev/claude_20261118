import "server-only";
import { marketOpen, type MarketResponse } from "@/domain/market";
import { KisError, KisMarketProvider } from "@/providers/market/kis";
import { cached } from "./cache";
import { serverEnv } from "./env";

/** 지수 시세. 장중 15초, 장 마감 때 5분 서버 캐시. throw하지 않는다 */
export async function getMarket(now = new Date()): Promise<MarketResponse> {
  const open = marketOpen(now);
  const key = serverEnv.kisAppKey();
  const secret = serverEnv.kisAppSecret();
  if (!key || !secret) {
    return { status: "not_configured", message: "KIS_APP_KEY / KIS_APP_SECRET이 설정되지 않았어요.", quotes: [], open, fetchedAt: now.toISOString() };
  }
  try {
    const ttl = open.kr || open.us ? 15 : 300;
    const r = await cached("market:kis", ttl, async () => {
      const got = await new KisMarketProvider(key, secret).quotes(now);
      if (got.errors.length) console.warn("[market]", got.errors.join(" | "));
      if (!got.quotes.length) throw new KisError(got.errors[0] ?? "지수를 받지 못했어요"); // 전부 실패는 캐시하지 않음
      return { ...got, fetchedAt: new Date().toISOString() };
    });
    return { status: "ok", quotes: r.quotes, open, fetchedAt: r.fetchedAt };
  } catch (e) {
    return { status: "error", message: (e as Error).message, quotes: [], open, fetchedAt: now.toISOString() };
  }
}

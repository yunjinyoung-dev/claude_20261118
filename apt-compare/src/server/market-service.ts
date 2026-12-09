import "server-only";
import { marketOpen, refreshSeconds, sessionOpen, type IndexQuote, type MarketResponse } from "@/domain/market";
import { KisMarketProvider } from "@/providers/market/kis";
import { TossMarketProvider } from "@/providers/market/toss";
import { YahooMarketProvider } from "@/providers/market/yahoo";
import { cached } from "./cache";
import { serverEnv } from "./env";

interface Provider {
  source: string;
  quotes(now: Date): Promise<{ quotes: IndexQuote[]; errors: string[] }>;
}

/**
 * 지수 출처 고르기
 * - MARKET_PROVIDER=toss|kis|yahoo 로 강제할 수 있다
 * - 기본: 한국투자증권 키가 있으면 한투, 없으면 야후(키 불필요·비공식, 개인용)
 * - 토스증권은 허용 IP 등록이 필요해 Vercel처럼 IP가 바뀌는 서버에선 막히므로 MARKET_PROVIDER=toss 일 때만
 */
function provider(): Provider {
  const forced = process.env.MARKET_PROVIDER?.trim();
  const key = serverEnv.kisAppKey();
  const secret = serverEnv.kisAppSecret();
  const tid = serverEnv.tossClientId();
  const tsec = serverEnv.tossClientSecret();
  if (forced === "toss" && tid && tsec) {
    const p = new TossMarketProvider(tid, tsec);
    return { source: "토스증권", quotes: () => p.quotes() };
  }
  if (forced !== "yahoo" && key && secret) {
    const p = new KisMarketProvider(key, secret);
    return { source: "한국투자증권", quotes: (now) => p.quotes(now) };
  }
  const p = new YahooMarketProvider();
  return { source: "야후 파이낸스", quotes: () => p.quotes() };
}

/** 실패 후 잠시 재시도 안 함 (허용 IP 미등록처럼 계속 실패할 때 매 요청마다 토큰 발급을 시도하지 않도록) */
let failedUntil = 0;
let lastError = "";

/** 지수 시세. 장중 15초, 장 마감 때 5분 서버 캐시. throw하지 않는다 */
export async function getMarket(now = new Date()): Promise<MarketResponse> {
  const open = marketOpen(now);
  const p = provider();
  const refreshSec = refreshSeconds(now);
  if (Date.now() < failedUntil) return { status: "error", source: p.source, message: lastError, quotes: [], open, refreshSec, fetchedAt: now.toISOString() };
  try {
    const ttl = refreshSec;
    const r = await cached(`market:${p.source}`, ttl, async () => {
      const got = await p.quotes(now);
      if (got.errors.length) console.warn("[market]", got.errors.join(" | "));
      if (!got.quotes.length) throw new Error(got.errors[0] ?? "지수를 받지 못했어요"); // 전부 실패는 캐시하지 않음
      return { ...got, fetchedAt: new Date().toISOString() };
    });
    // 거래 중 여부는 캐시와 상관없이 지금 기준으로
    const quotes = r.quotes.map((q) => ({ ...q, live: q.session ? sessionOpen(q.session, now) : q.kind === "kr" ? open.kr : q.kind === "us" ? open.us : open.kr || open.us }));
    return { status: "ok", source: p.source, quotes, open, refreshSec, fetchedAt: r.fetchedAt };
  } catch (e) {
    lastError = (e as Error).message;
    failedUntil = Date.now() + 5 * 60_000;
    console.warn("[market] failed:", lastError);
    return { status: "error", source: p.source, message: lastError, quotes: [], open, refreshSec, fetchedAt: now.toISOString() };
  }
}

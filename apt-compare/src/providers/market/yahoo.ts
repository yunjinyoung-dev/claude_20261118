import "server-only";
import type { IndexQuote, MarketKind } from "@/domain/market";

/**
 * 야후 파이낸스 차트 API (비공식, 키 없음). 개인용으로만 쓴다 — 예고 없이 막히거나 형식이 바뀔 수 있다.
 * GET https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?interval=5m&range=1d
 *   meta.regularMarketPrice = 현재가, meta.previousClose = 직전 거래일 종가
 */
const ITEMS: { key: string; label: string; kind: MarketKind; unit: IndexQuote["unit"]; symbol: string }[] = [
  { key: "kospi", label: "코스피", kind: "kr", unit: "pt", symbol: "^KS11" },
  { key: "kosdaq", label: "코스닥", kind: "kr", unit: "pt", symbol: "^KQ11" },
  { key: "spx", label: "S&P500", kind: "us", unit: "pt", symbol: "^GSPC" },
  { key: "nasdaq", label: "나스닥", kind: "us", unit: "pt", symbol: "^IXIC" },
  { key: "dow", label: "다우", kind: "us", unit: "pt", symbol: "^DJI" },
  { key: "usdkrw", label: "원/달러", kind: "fx", unit: "원", symbol: "KRW=X" },
];

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

export class YahooMarketProvider {
  private async one(symbol: string): Promise<{ price: number; prev: number }> {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=5m&range=1d`;
    const res = await fetch(url, { cache: "no-store", headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const j = (await res.json()) as { chart?: { result?: { meta?: { regularMarketPrice?: number; previousClose?: number; chartPreviousClose?: number } }[] } };
    const m = j.chart?.result?.[0]?.meta;
    const price = Number(m?.regularMarketPrice);
    const prev = Number(m?.previousClose ?? m?.chartPreviousClose);
    if (!Number.isFinite(price)) throw new Error("값 없음");
    return { price, prev };
  }

  async quotes(): Promise<{ quotes: IndexQuote[]; errors: string[] }> {
    const res = await Promise.allSettled(ITEMS.map((d) => this.one(d.symbol)));
    const quotes: IndexQuote[] = [];
    const errors: string[] = [];
    res.forEach((r, i) => {
      const d = ITEMS[i];
      if (r.status === "rejected") {
        errors.push(`${d.label}: ${(r.reason as Error).message}`);
        return;
      }
      const { price, prev } = r.value;
      const change = Number.isFinite(prev) ? price - prev : 0;
      quotes.push({
        key: d.key,
        label: d.label,
        kind: d.kind,
        unit: d.unit,
        value: price,
        change: round(change, 2),
        rate: Number.isFinite(prev) && prev ? round((change / prev) * 100, 2) : 0,
      });
    });
    return { quotes, errors };
  }
}

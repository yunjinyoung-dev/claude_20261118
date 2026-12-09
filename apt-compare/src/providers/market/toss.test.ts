import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_cache: (fn: () => unknown) => fn }));
import { TossMarketProvider } from "./toss";

afterEach(() => vi.unstubAllGlobals());

const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status });

describe("TossMarketProvider", () => {
  it("지수·ETF·국채·환율을 전일 종가 대비로 계산하고, 401이면 토큰을 한 번 다시 받는다", async () => {
    let tokens = 0;
    let first401 = true;
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        if (url.endsWith("/oauth2/token")) {
          expect(String(init?.body)).toContain("grant_type=client_credentials");
          return json({ access_token: `T${++tokens}`, token_type: "Bearer", expires_in: 86400 });
        }
        if (url.includes("/market-indicators/prices")) {
          if (first401) {
            first401 = false;
            return json({ error: { code: "unauthorized" } }, 401);
          }
          return json({ result: [{ symbol: "KOSPI", lastPrice: "2700" }, { symbol: "KOSDAQ", lastPrice: "850" }, { symbol: "KR_BOND_3Y", lastPrice: "2.95" }] });
        }
        if (url.includes("/api/v1/prices")) return json({ result: [{ symbol: "SPY", lastPrice: "600" }, { symbol: "QQQ", lastPrice: "500" }, { symbol: "DIA", lastPrice: "440" }] });
        const prev: Record<string, string> = { KOSPI: "2727", KOSDAQ: "850", KR_BOND_3Y: "3.0", SPY: "594", QQQ: "500", DIA: "440" };
        const m = url.match(/market-indicators\/(\w+)\/candles/) ?? url.match(/symbol=(\w+)/);
        if (url.includes("candles")) return json({ result: { candles: [{ closePrice: "0" }, { closePrice: prev[m![1]] }] } });
        if (url.includes("exchange-rate")) return json({ result: { midRate: url.includes("dateTime") ? "1400" : "1386" } });
        throw new Error(url);
      }),
    );
    const r = await new TossMarketProvider("tsck_live_x", "secret").quotes();
    expect(r.errors).toEqual([]);
    const q = Object.fromEntries(r.quotes.map((x) => [x.key, x]));
    expect(q.kospi).toMatchObject({ value: 2700, change: -27, rate: -0.99 });
    expect(q.spy).toMatchObject({ value: 600, change: 6, rate: 1.01, unit: "$" });
    expect(q.bond3y).toMatchObject({ value: 2.95, change: -0.05, unit: "%" });
    expect(q.usdkrw).toMatchObject({ value: 1386, change: -14, rate: -1 });
    expect(tokens).toBe(2);
  });
});

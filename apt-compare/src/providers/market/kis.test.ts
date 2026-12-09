import { afterEach, describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
vi.mock("next/cache", () => ({ unstable_cache: (fn: () => unknown) => fn }));
import { KisMarketProvider } from "./kis";

afterEach(() => vi.unstubAllGlobals());

describe("KisMarketProvider", () => {
  it("토큰을 한 번만 받고 국내·해외 지수를 부호대로 읽는다", async () => {
    const calls: string[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (url: string, init?: RequestInit) => {
        calls.push(url);
        const json = (b: unknown) => new Response(JSON.stringify(b), { status: 200 });
        if (url.endsWith("/oauth2/tokenP")) return json({ access_token: "T", expires_in: 86400 });
        expect((init?.headers as Record<string, string>).authorization).toBe("Bearer T");
        if (url.includes("inquire-index-price"))
          return json({ rt_cd: "0", output: { bstp_nmix_prpr: "2650.12", bstp_nmix_prdy_vrss: "12.30", prdy_vrss_sign: "5", bstp_nmix_prdy_ctrt: "0.46" } });
        return json({ rt_cd: "0", output1: { ovrs_nmix_prpr: "6012.5", ovrs_nmix_prdy_vrss: "30.1", prdy_vrss_sign: "2", prdy_ctrt: "0.50" } });
      }),
    );
    const r = await new KisMarketProvider("key123456", "secret").quotes(new Date("2026-12-09T01:00:00Z"));
    expect(calls.filter((u) => u.endsWith("/oauth2/tokenP"))).toHaveLength(1);
    expect(r.errors).toEqual([]);
    expect(r.quotes.find((q) => q.key === "kospi")).toMatchObject({ value: 2650.12, change: -12.3, rate: -0.46 });
    expect(r.quotes.find((q) => q.key === "spx")).toMatchObject({ value: 6012.5, change: 30.1, rate: 0.5 });
  });
});

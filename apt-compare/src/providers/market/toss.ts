import "server-only";
import { unstable_cache } from "next/cache";
import type { IndexQuote, MarketKind } from "@/domain/market";
import { cached } from "@/server/cache";

/**
 * 토스증권 Open API (https://openapi.tossinvest.com, 스펙 v1.2.32 기준). 키는 서버 환경변수에만 둔다.
 * - 토큰: POST /oauth2/token (form, client_credentials). 유효 24시간, client당 유효 토큰 1개(재발급 시 이전 토큰 즉시 무효) → 꼭 재사용
 * - 국내 지수·국채: GET /api/v1/market-indicators/prices?symbols=KOSPI,KOSDAQ,KR_BOND_3Y  (심볼 카탈로그 8종뿐, 해외 지수 없음)
 * - 해외: 지수 API가 없어 추종 ETF(SPY·QQQ·DIA) 현재가 GET /api/v1/prices
 * - 전일 종가: 일봉 candles의 두 번째 봉(첫 봉 = 오늘/마지막 거래일) 종가
 * - 환율: GET /api/v1/exchange-rate?baseCurrency=USD&quoteCurrency=KRW (1분 갱신, 매매기준율 midRate)
 */
const BASE = "https://openapi.tossinvest.com";

export class TossError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

type Def = { key: string; label: string; kind: MarketKind; unit: IndexQuote["unit"]; note?: string; src: "indicator" | "stock"; symbol: string };

export const TOSS_ITEMS: Def[] = [
  { key: "kospi", label: "코스피", kind: "kr", unit: "pt", src: "indicator", symbol: "KOSPI" },
  { key: "kosdaq", label: "코스닥", kind: "kr", unit: "pt", src: "indicator", symbol: "KOSDAQ" },
  { key: "spy", label: "S&P500", kind: "us", unit: "$", note: "SPY · S&P500 추종 ETF", src: "stock", symbol: "SPY" },
  { key: "qqq", label: "나스닥100", kind: "us", unit: "$", note: "QQQ · 나스닥100 추종 ETF", src: "stock", symbol: "QQQ" },
  { key: "dia", label: "다우", kind: "us", unit: "$", note: "DIA · 다우존스 추종 ETF", src: "stock", symbol: "DIA" },
  { key: "bond3y", label: "국고채 3년", kind: "kr", unit: "%", src: "indicator", symbol: "KR_BOND_3Y" },
];

async function issueToken(id: string, secret: string): Promise<{ token: string; expiresAt: number }> {
  const res = await fetch(`${BASE}/oauth2/token`, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ grant_type: "client_credentials", client_id: id, client_secret: secret }),
    signal: AbortSignal.timeout(8000),
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error?: { message?: string }; error_description?: string };
  if (!res.ok || !j.access_token) throw new TossError(`토스증권 토큰 발급 실패: ${j.error?.message ?? j.error_description ?? `HTTP ${res.status}`}`, res.status);
  return { token: j.access_token, expiresAt: Date.now() + (j.expires_in ?? 86400) * 1000 };
}

let memToken: { token: string; expiresAt: number } | null = null;
let inflight: Promise<{ token: string; expiresAt: number }> | null = null;

/** 동시에 여러 요청이 토큰을 받으려 해도 발급은 한 번만 (발급할 때마다 이전 토큰이 무효가 되므로) */
function once(load: () => Promise<{ token: string; expiresAt: number }>) {
  inflight ??= load()
    .then((t) => (memToken = t))
    .finally(() => (inflight = null));
  return inflight;
}

/** 서버 인스턴스끼리도 토큰을 나눠 쓰도록 데이터 캐시에 12시간 단위로 보관 */
async function token(id: string, secret: string): Promise<string> {
  if (memToken && memToken.expiresAt - Date.now() > 10 * 60_000) return memToken.token;
  const t = await once(async () => {
    const bucket = Math.floor(Date.now() / (12 * 3600_000));
    let shared: { token: string; expiresAt: number };
    try {
      shared = await unstable_cache(() => issueToken(id, secret), ["toss-token", id.slice(0, 10), String(bucket)], { revalidate: 12 * 3600 })();
    } catch (e) {
      if (e instanceof TossError) throw e;
      shared = await issueToken(id, secret); // Next 데이터 캐시를 못 쓰는 환경(테스트 등)
    }
    return shared.expiresAt - Date.now() > 10 * 60_000 ? shared : issueToken(id, secret);
  });
  return t.token;
}

/** 401: 내가 쓴 토큰이 이미 다른 요청에서 새로 바뀌었으면 그걸 쓰고, 아니면 한 번만 새로 발급 */
async function refreshed(id: string, secret: string, used: string): Promise<string> {
  if (memToken && memToken.token !== used) return memToken.token;
  return (await once(() => issueToken(id, secret))).token;
}

const num = (s: string | undefined | null) => (s == null ? NaN : Number(s));

export class TossMarketProvider {
  constructor(
    private id: string,
    private secret: string,
  ) {}

  private async get<T>(path: string, params: Record<string, string>, retryAfter?: string): Promise<T> {
    const t = retryAfter ? await refreshed(this.id, this.secret, retryAfter) : await token(this.id, this.secret);
    const res = await fetch(`${BASE}${path}?${new URLSearchParams(params)}`, {
      cache: "no-store",
      headers: { authorization: `Bearer ${t}`, accept: "application/json" },
      signal: AbortSignal.timeout(8000),
    });
    // 토큰 만료·무효(다른 곳에서 재발급)면 새로 받아 한 번 더
    if (res.status === 401 && !retryAfter) return this.get<T>(path, params, t);
    const j = (await res.json().catch(() => ({}))) as { result?: T; error?: { code?: string; message?: string } };
    if (!res.ok || j.result === undefined) throw new TossError(`토스증권 ${path}: ${j.error?.message ?? j.error?.code ?? `HTTP ${res.status}`}`, res.status);
    return j.result;
  }

  /** 전일(직전 거래일) 종가 — 하루 안에는 안 바뀌므로 30분 캐시 */
  private prevClose(d: Def): Promise<number> {
    return cached(`toss:prev:${d.symbol}`, 1800, async () => {
      const path = d.src === "indicator" ? `/api/v1/market-indicators/${d.symbol}/candles` : "/api/v1/candles";
      const params: Record<string, string> = { interval: "1d", count: "2" };
      if (d.src === "stock") params.symbol = d.symbol;
      const r = await this.get<{ candles: { closePrice: string }[] }>(path, params);
      const prev = num(r.candles[1]?.closePrice);
      if (!Number.isFinite(prev)) throw new TossError(`${d.label} 전일 종가 없음`);
      return prev;
    });
  }

  async quotes(): Promise<{ quotes: IndexQuote[]; errors: string[] }> {
    const errors: string[] = [];
    const last = new Map<string, number>();
    const ind = TOSS_ITEMS.filter((d) => d.src === "indicator");
    const stk = TOSS_ITEMS.filter((d) => d.src === "stock");
    const [a, b] = await Promise.allSettled([
      this.get<{ symbol: string; lastPrice: string }[]>("/api/v1/market-indicators/prices", { symbols: ind.map((d) => d.symbol).join(",") }),
      this.get<{ symbol: string; lastPrice: string }[]>("/api/v1/prices", { symbols: stk.map((d) => d.symbol).join(",") }),
    ]);
    for (const r of [a, b]) {
      if (r.status === "fulfilled") for (const p of r.value) last.set(p.symbol, num(p.lastPrice));
      else errors.push((r.reason as Error).message);
    }

    const quotes: IndexQuote[] = [];
    for (const d of TOSS_ITEMS) {
      const value = last.get(d.symbol);
      if (value == null || !Number.isFinite(value)) continue;
      let prev = NaN;
      try {
        prev = await this.prevClose(d);
      } catch (e) {
        errors.push(`${d.label}: ${(e as Error).message}`);
      }
      const change = Number.isFinite(prev) ? value - prev : 0;
      // 금리는 %p 차이를 그대로 등락으로, 나머지는 등락률(%)
      const rate = Number.isFinite(prev) && prev !== 0 ? (change / prev) * 100 : 0;
      quotes.push({ key: d.key, label: d.label, kind: d.kind, unit: d.unit, note: d.note, value, change: round(change, 4), rate: round(rate, 2) });
    }

    try {
      quotes.push(await this.usdkrw());
    } catch (e) {
      errors.push(`원/달러: ${(e as Error).message}`);
    }
    return { quotes, errors };
  }

  /** 원/달러 매매기준율. 등락은 24시간 전 기준율과 비교 */
  private async usdkrw(): Promise<IndexQuote> {
    type Fx = { midRate: string };
    const now = await this.get<Fx>("/api/v1/exchange-rate", { baseCurrency: "USD", quoteCurrency: "KRW" });
    const value = num(now.midRate);
    let prev = NaN;
    try {
      prev = await cached("toss:fx:prev", 600, async () => {
        const at = new Date(Date.now() - 86400_000).toISOString();
        return num((await this.get<Fx>("/api/v1/exchange-rate", { baseCurrency: "USD", quoteCurrency: "KRW", dateTime: at })).midRate);
      });
    } catch {
      /* 등락 없이 현재값만 */
    }
    const change = Number.isFinite(prev) ? value - prev : 0;
    return {
      key: "usdkrw",
      label: "원/달러",
      kind: "fx",
      unit: "원",
      note: "매매기준율 · 24시간 전 대비",
      value,
      change: round(change, 2),
      rate: Number.isFinite(prev) && prev ? round((change / prev) * 100, 2) : 0,
    };
  }
}

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

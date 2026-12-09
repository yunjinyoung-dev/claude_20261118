import "server-only";
import type { IndexQuote, MarketGroup, Session } from "@/domain/market";

/**
 * 야후 파이낸스 차트 API (비공식, 키 없음). 개인용으로만 쓴다 — 예고 없이 막히거나 형식이 바뀔 수 있다.
 * GET https://query1.finance.yahoo.com/v8/finance/chart/{symbol}?interval=5m&range=1d
 *   meta.regularMarketPrice = 현재가, meta.previousClose = 직전 거래일 종가(선물은 전일 정산가), indicators.quote[0].close = 오늘 5분봉
 */
type Def = { key: string; label: string; symbol: string; group: MarketGroup; session: Session; unit: IndexQuote["unit"]; digits: number; note?: string };

export const YAHOO_ITEMS: Def[] = [
  // 국내
  { key: "kospi", label: "코스피", symbol: "^KS11", group: "kr", session: "kr", unit: "pt", digits: 2 },
  { key: "kosdaq", label: "코스닥", symbol: "^KQ11", group: "kr", session: "kr", unit: "pt", digits: 2 },
  { key: "kospi200", label: "코스피200", symbol: "^KS200", group: "kr", session: "kr", unit: "pt", digits: 2 },
  // 미국
  { key: "spx", label: "S&P500", symbol: "^GSPC", group: "us", session: "us", unit: "pt", digits: 2 },
  { key: "nasdaq", label: "나스닥", symbol: "^IXIC", group: "us", session: "us", unit: "pt", digits: 2 },
  { key: "dow", label: "다우", symbol: "^DJI", group: "us", session: "us", unit: "pt", digits: 2 },
  { key: "rut", label: "러셀2000", symbol: "^RUT", group: "us", session: "us", unit: "pt", digits: 2, note: "미국 중소형주" },
  { key: "sox", label: "필라델피아 반도체", symbol: "^SOX", group: "us", session: "us", unit: "pt", digits: 2, note: "반도체 업황 · 삼성전자·SK하이닉스와 연동" },
  { key: "vix", label: "VIX 공포지수", symbol: "^VIX", group: "us", session: "us", unit: "pt", digits: 2, note: "S&P500 변동성 기대 · 20 넘으면 불안, 30 넘으면 공포" },
  // 선물 (프리·애프터·야간에 미국장 방향)
  { key: "es", label: "S&P500 선물", symbol: "ES=F", group: "futures", session: "futures", unit: "pt", digits: 2 },
  { key: "nq", label: "나스닥100 선물", symbol: "NQ=F", group: "futures", session: "futures", unit: "pt", digits: 2 },
  { key: "ym", label: "다우 선물", symbol: "YM=F", group: "futures", session: "futures", unit: "pt", digits: 0 },
  // 아시아
  { key: "n225", label: "니케이225", symbol: "^N225", group: "asia", session: "jp", unit: "pt", digits: 2 },
  { key: "sse", label: "상해종합", symbol: "000001.SS", group: "asia", session: "cn", unit: "pt", digits: 2 },
  { key: "hsi", label: "항셍", symbol: "^HSI", group: "asia", session: "hk", unit: "pt", digits: 2 },
  // 금리 (%, 등락은 %p)
  { key: "us3m", label: "미국채 3개월", symbol: "^IRX", group: "rates", session: "us", unit: "%", digits: 3, note: "단기 금리 · 연준 기준금리 수준을 따라감" },
  { key: "us10y", label: "미국채 10년", symbol: "^TNX", group: "rates", session: "us", unit: "%", digits: 3, note: "대출·모기지 금리의 기준 · 야후 금리 데이터는 하루씩 늦거나 멈춰 있을 때가 있어요" },
  { key: "us30y", label: "미국채 30년", symbol: "^TYX", group: "rates", session: "us", unit: "%", digits: 3 },
  // 환율
  { key: "usdkrw", label: "원/달러", symbol: "KRW=X", group: "fx", session: "fx", unit: "원", digits: 2 },
  { key: "jpykrw", label: "원/100엔", symbol: "JPYKRW=X", group: "fx", session: "fx", unit: "원", digits: 2 },
  { key: "dxy", label: "달러인덱스", symbol: "DX-Y.NYB", group: "fx", session: "fx", unit: "pt", digits: 2, note: "주요 6개 통화 대비 달러 가치" },
  // 원자재·코인
  { key: "wti", label: "WTI 유가", symbol: "CL=F", group: "commodity", session: "futures", unit: "$", digits: 2 },
  { key: "gold", label: "금", symbol: "GC=F", group: "commodity", session: "futures", unit: "$", digits: 1 },
  { key: "copper", label: "구리", symbol: "HG=F", group: "commodity", session: "futures", unit: "$", digits: 3, note: "경기 선행 지표(닥터 코퍼)" },
  { key: "btc", label: "비트코인", symbol: "BTC-USD", group: "commodity", session: "crypto", unit: "$", digits: 0 },
];

const round = (n: number, d: number) => Math.round(n * 10 ** d) / 10 ** d;

type Chart = {
  chart?: { result?: { timestamp?: number[]; meta?: { regularMarketPrice?: number; regularMarketTime?: number; previousClose?: number; chartPreviousClose?: number }; indicators?: { quote?: { close?: (number | null)[] }[] } }[] };
};

export class YahooMarketProvider {
  private async one(d: Def): Promise<IndexQuote> {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(d.symbol)}?interval=5m&range=1d`;
    const res = await fetch(url, { cache: "no-store", headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const r = ((await res.json()) as Chart).chart?.result?.[0];
    const m = r?.meta;
    const value = Number(m?.regularMarketPrice);
    // 금리처럼 previousClose가 비어 있으면 일봉에서 직전 거래일 종가를 찾는다
    // previousClose가 비었거나, 장 시작 전이라 이미 "오늘의 전일 = 현재가"로 넘어가 버렸으면
    // 일봉에서 마지막 거래일의 직전 종가를 찾아 어제 하루 변동을 보여 준다
    let prev = Number(m?.previousClose);
    if (!Number.isFinite(prev) || prev === value) prev = Number((await this.dailyPrev(d.symbol, value)) ?? m?.chartPreviousClose);
    if (!Number.isFinite(value)) throw new Error("값 없음");
    // 엔화는 1엔당 원 → 100엔당 원으로
    const k = d.key === "jpykrw" ? 100 : 1;
    const closes = (r?.indicators?.quote?.[0]?.close ?? []).filter((x): x is number => typeof x === "number").map((x) => round(x * k, d.digits + 1));
    const v = value * k;
    const p = prev * k;
    const change = Number.isFinite(p) ? v - p : 0;
    return {
      key: d.key,
      label: d.label,
      kind: d.group === "kr" ? "kr" : d.group === "fx" ? "fx" : "us",
      group: d.group,
      session: d.session,
      unit: d.unit,
      digits: d.digits,
      note: d.note,
      value: round(v, d.digits + 1),
      prev: Number.isFinite(p) ? round(p, d.digits + 1) : undefined,
      change: round(change, d.digits + 2),
      rate: Number.isFinite(p) && p ? round((change / p) * 100, 2) : 0,
      spark: thin(closes, 60),
    };
  }

  private async dailyPrev(symbol: string, value: number): Promise<number | undefined> {
    try {
      const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?interval=1d&range=5d`;
      const res = await fetch(url, { cache: "no-store", headers: { "User-Agent": "Mozilla/5.0", Accept: "application/json" }, signal: AbortSignal.timeout(8000) });
      if (!res.ok) return undefined;
      const r = ((await res.json()) as Chart).chart?.result?.[0];
      return prevDailyClose(r?.timestamp ?? [], r?.indicators?.quote?.[0]?.close ?? [], r?.meta?.regularMarketTime, value);
    } catch {
      return undefined;
    }
  }

  async quotes(): Promise<{ quotes: IndexQuote[]; errors: string[] }> {
    const out: (IndexQuote | null)[] = new Array(YAHOO_ITEMS.length).fill(null);
    const errors: string[] = [];
    let next = 0;
    // 한꺼번에 25건을 보내지 않도록 6개씩
    await Promise.all(
      Array.from({ length: 6 }, async () => {
        while (next < YAHOO_ITEMS.length) {
          const i = next++;
          try {
            out[i] = await this.one(YAHOO_ITEMS[i]);
          } catch (e) {
            errors.push(`${YAHOO_ITEMS[i].label}: ${(e as Error).message}`);
          }
        }
      }),
    );
    return { quotes: out.filter((q): q is IndexQuote => q !== null), errors };
  }
}

/** 차트 점이 너무 많으면 고르게 솎아 낸다 (마지막 점은 유지) */
function thin(xs: number[], max: number): number[] {
  if (xs.length <= max) return xs;
  const step = (xs.length - 1) / (max - 1);
  return Array.from({ length: max }, (_, i) => xs[Math.round(i * step)]);
}

/**
 * 일봉에서 "직전 거래일" 종가를 고른다.
 * 현재가가 속한 봉(시작 시각 ≤ regularMarketTime 인 마지막 봉)보다 앞선 봉들 중 마지막 종가.
 * 시각 정보가 없으면, 마지막 종가가 현재가와 같을 때 그 앞 종가를 쓴다.
 */
export function prevDailyClose(ts: number[], closes: (number | null)[], marketTime: number | undefined, value: number): number | undefined {
  const rows = closes.map((c, i) => ({ t: ts[i], c })).filter((r): r is { t: number; c: number } => typeof r.c === "number");
  if (marketTime && ts.length === closes.length) {
    const cur = Math.max(...ts.filter((t) => t <= marketTime));
    if (Number.isFinite(cur)) {
      const before = rows.filter((r) => r.t < cur);
      if (before.length) return before[before.length - 1].c;
    }
  }
  const xs = rows.map((r) => r.c);
  const last = xs[xs.length - 1];
  if (last !== undefined && Math.abs(last - value) > 1e-9) return last;
  return xs.length >= 2 ? xs[xs.length - 2] : undefined;
}

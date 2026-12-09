import "server-only";
import { unstable_cache } from "next/cache";
import { INDEXES, signedChange, type IndexDef, type IndexQuote } from "@/domain/market";

/**
 * 한국투자증권 KIS Open API (실전 도메인). 키는 서버 환경변수에만 둔다.
 * - 접근토큰: POST /oauth2/tokenP (유효 약 24시간, 재발급은 1분당 1회 → 반드시 재사용)
 * - 국내 지수: GET /uapi/domestic-stock/v1/quotations/inquire-index-price (tr_id FHPUP02100000)
 * - 해외 지수·환율: GET /uapi/overseas-price/v1/quotations/inquire-daily-chartprice (tr_id FHKST03030100, output1 = 현재가)
 */
const BASE = "https://openapi.koreainvestment.com:9443";

export class KisError extends Error {}

async function issueToken(appkey: string, appsecret: string): Promise<{ token: string; expiresAt: number }> {
  const res = await fetch(`${BASE}/oauth2/tokenP`, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ grant_type: "client_credentials", appkey, appsecret }),
    signal: AbortSignal.timeout(8000),
  });
  const j = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string; msg1?: string };
  if (!res.ok || !j.access_token) throw new KisError(`KIS 토큰 발급 실패: ${j.error_description ?? j.msg1 ?? `HTTP ${res.status}`}`);
  return { token: j.access_token, expiresAt: Date.now() + (j.expires_in ?? 86400) * 1000 };
}

/** 서버 인스턴스끼리도 토큰을 나눠 쓰도록 데이터 캐시에 12시간 단위로 보관 (토큰 발급마다 알림이 가고, 1분당 1회 제한이 있어서) */
let memToken: { token: string; expiresAt: number } | null = null;
async function token(appkey: string, appsecret: string, fresh = false): Promise<string> {
  if (!fresh && memToken && memToken.expiresAt - Date.now() > 10 * 60_000) return memToken.token;
  if (fresh) {
    memToken = await issueToken(appkey, appsecret);
    return memToken.token;
  }
  const bucket = Math.floor(Date.now() / (12 * 3600_000));
  let shared: { token: string; expiresAt: number };
  try {
    shared = await unstable_cache(() => issueToken(appkey, appsecret), ["kis-token", appkey.slice(0, 6), String(bucket)], {
      revalidate: 12 * 3600,
    })();
  } catch (e) {
    if (e instanceof KisError) throw e;
    shared = await issueToken(appkey, appsecret); // Next 데이터 캐시를 못 쓰는 환경(테스트 등)
  }
  memToken = shared.expiresAt - Date.now() > 10 * 60_000 ? shared : await issueToken(appkey, appsecret);
  return memToken.token;
}

const ymd = (d: Date) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Seoul" }).format(d).replaceAll("-", "");

export class KisMarketProvider {
  constructor(
    private appkey: string,
    private appsecret: string,
  ) {}

  private async get(path: string, trId: string, params: Record<string, string>, retry = true): Promise<Record<string, unknown>> {
    const t = await token(this.appkey, this.appsecret, !retry);
    const res = await fetch(`${BASE}${path}?${new URLSearchParams(params)}`, {
      cache: "no-store",
      headers: {
        "content-type": "application/json; charset=utf-8",
        authorization: `Bearer ${t}`,
        appkey: this.appkey,
        appsecret: this.appsecret,
        tr_id: trId,
        custtype: "P",
      },
      signal: AbortSignal.timeout(8000),
    });
    const j = (await res.json().catch(() => ({}))) as { rt_cd?: string; msg_cd?: string; msg1?: string };
    // 토큰 만료(EGW00123)·무효(EGW00121)면 새로 받아 한 번 더
    if (retry && (j.msg_cd === "EGW00123" || j.msg_cd === "EGW00121")) return this.get(path, trId, params, false);
    if (!res.ok || j.rt_cd !== "0") throw new KisError(`KIS ${trId}: ${j.msg1?.trim() ?? `HTTP ${res.status}`}`);
    return j as Record<string, unknown>;
  }

  private async one(d: IndexDef, now: Date): Promise<IndexQuote> {
    if (d.kind === "kr") {
      const j = await this.get("/uapi/domestic-stock/v1/quotations/inquire-index-price", "FHPUP02100000", {
        FID_COND_MRKT_DIV_CODE: "U",
        FID_INPUT_ISCD: d.code,
      });
      const o = j.output as Record<string, string>;
      return { key: d.key, label: d.label, kind: d.kind, value: Number(o.bstp_nmix_prpr), ...signedChange(o.prdy_vrss_sign, o.bstp_nmix_prdy_vrss, o.bstp_nmix_prdy_ctrt) };
    }
    const j = await this.get("/uapi/overseas-price/v1/quotations/inquire-daily-chartprice", "FHKST03030100", {
      FID_COND_MRKT_DIV_CODE: d.kind === "fx" ? "X" : "N",
      FID_INPUT_ISCD: d.code,
      FID_INPUT_DATE_1: ymd(new Date(now.getTime() - 10 * 86400_000)),
      FID_INPUT_DATE_2: ymd(now),
      FID_PERIOD_DIV_CODE: "D",
    });
    const o = j.output1 as Record<string, string>;
    return { key: d.key, label: d.label, kind: d.kind, value: Number(o.ovrs_nmix_prpr), ...signedChange(o.prdy_vrss_sign, o.ovrs_nmix_prdy_vrss, o.prdy_ctrt) };
  }

  /** 지수별로 따로 받아 하나가 실패해도 나머지는 보여 준다 (초당 호출 제한 때문에 순서대로) */
  async quotes(now = new Date()): Promise<{ quotes: IndexQuote[]; errors: string[] }> {
    const quotes: IndexQuote[] = [];
    const errors: string[] = [];
    for (const d of INDEXES) {
      try {
        const q = await this.one(d, now);
        if (Number.isFinite(q.value) && q.value > 0) quotes.push(q);
        else errors.push(`${d.label}: 값 없음`);
      } catch (e) {
        errors.push(`${d.label}: ${(e as Error).message}`);
      }
    }
    return { quotes, errors };
  }
}

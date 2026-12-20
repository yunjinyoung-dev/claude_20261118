import "server-only";
import { cached, createLimiter, ttlSecondsFor } from "@/server/cache";
import type { YearMonth } from "@/domain/types";
import { parseResponse, toRentRow, toTradeRow, type RawItem } from "./parse";
import { TransactionApiError, type RentRow, type TradeRow, type TransactionProvider } from "./types";

const BASE = "https://apis.data.go.kr/1613000";
const ENDPOINTS = {
  trade: `${BASE}/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev`, // 아파트 매매 실거래가 상세 자료
  /** 상세 자료 활용신청이 없을 때 대체: 아파트 매매 실거래가 자료 (aptSeq·도로명 없음 → 대체 ID 사용) */
  tradeBasic: `${BASE}/RTMSDataSvcAptTrade/getRTMSDataSvcAptTrade`,
  rent: `${BASE}/RTMSDataSvcAptRent/getRTMSDataSvcAptRent`, // 아파트 전월세 실거래가 자료
} as const;
const PAGE_SIZE = 1000;
// 공공데이터 API는 초당 호출 수 제한이 있어(오류 23) 동시 호출을 4개로 제한
const limit = createLimiter(4);

/** 공공데이터 오류 코드 → 사용자 메시지 */
function toApiError(code: string, msg: string): TransactionApiError {
  if (["20", "30", "31", "32"].includes(code) || /SERVICE_KEY|NOT_REGISTERED|ACCESS DENIED/i.test(msg)) {
    return new TransactionApiError(
      `공공데이터 인증키 오류(${code}: ${msg}). 활용신청 승인 여부와 .env.local의 Decoding 키를 확인하세요. 신청 직후에는 반영까지 1~2시간 걸릴 수 있습니다.`,
      "auth",
    );
  }
  if (code === "23") {
    return new TransactionApiError("공공데이터 서버가 바빠 잠시 후 다시 시도해 주세요 (초당 요청 제한).", "rate");
  }
  if (code === "22" || /LIMITED_NUMBER/i.test(msg)) {
    return new TransactionApiError("공공데이터 일일 호출 한도를 넘었습니다. 내일 다시 시도하세요.", "quota");
  }
  return new TransactionApiError(`공공데이터 API 오류(${code}: ${msg})`, "upstream");
}

export class MolitTransactionProvider implements TransactionProvider {
  readonly name = "molit" as const;
  private readonly key: string;
  /** 상세 API가 "등록되지 않은 서비스키"면 기본 API로 전환 (서버 재시작 전까지 유지) */
  private tradeEndpoint: "trade" | "tradeBasic" = "trade";
  /** 전월세 API 인증 실패 시각 — 10분간은 호출하지 않고 바로 실패 (헛된 호출 방지) */
  private rentAuthFailedAt = 0;

  constructor(serviceKey: string) {
    // Encoding 키(%2B 등 포함)를 넣어도 동작하도록 한 번 디코딩 → URLSearchParams가 다시 인코딩
    this.key = serviceKey.includes("%") ? decodeURIComponent(serviceKey) : serviceKey;
  }

  private async fetchAll(kind: keyof typeof ENDPOINTS, lawdCd: string, ym: YearMonth): Promise<RawItem[]> {
    const ttl = ttlSecondsFor(ym);
    const page = async (pageNo: number) => {
      const url = new URL(ENDPOINTS[kind]);
      url.search = new URLSearchParams({
        serviceKey: this.key,
        LAWD_CD: lawdCd,
        DEAL_YMD: ym,
        pageNo: String(pageNo),
        numOfRows: String(PAGE_SIZE),
      }).toString();
      let res: Response;
      try {
        res = await limit(() =>
          fetch(url, { next: { revalidate: ttl }, signal: AbortSignal.timeout(15000) }),
        );
      } catch (e) {
        throw new TransactionApiError(`공공데이터 서버에 연결하지 못했습니다 (${(e as Error).message})`, "network");
      }
      if (res.status === 429) throw new TransactionApiError("공공데이터 서버가 바빠 잠시 후 다시 시도해 주세요 (HTTP 429).", "rate");
      const text = await res.text();
      if (!res.ok && !text.includes("<")) {
        throw new TransactionApiError(`공공데이터 서버 응답 오류 HTTP ${res.status}`, "upstream");
      }
      const parsed = parseResponse(text);
      if (parsed.error) throw toApiError(...parsed.error);
      return parsed;
    };

    // 일시적 오류(연결 끊김·게이트웨이 오류·초당 요청 제한)는 점점 길게 쉬며 최대 3번 재시도
    const retrying = async (pageNo: number) => {
      for (let attempt = 0; ; attempt++) {
        try {
          return await page(pageNo);
        } catch (e) {
          const retryable = e instanceof TransactionApiError && ["network", "upstream", "rate"].includes(e.code);
          if (!retryable || attempt >= 3) throw e;
          // 요청 과다(429·23)는 더 길게: 1.5s → 3s → 6s
          const base = e.code === "rate" ? 1500 * 2 ** attempt : 800 * (attempt + 1);
          await new Promise((r) => setTimeout(r, base + Math.random() * 600));
        }
      }
    };
    const first = await retrying(1);
    const pages = Math.ceil(first.totalCount / PAGE_SIZE);
    const rest = await Promise.all(Array.from({ length: Math.max(0, pages - 1) }, (_, i) => retrying(i + 2)));
    return [first, ...rest].flatMap((p) => p.items);
  }

  private async fetchTrades(lawdCd: string, ym: YearMonth): Promise<RawItem[]> {
    if (this.tradeEndpoint === "trade") {
      try {
        return await this.fetchAll("trade", lawdCd, ym);
      } catch (e) {
        if (!(e instanceof TransactionApiError && e.code === "auth")) throw e;
        console.warn("[molit] 매매 상세 자료 API 미승인 → 기본 매매 API로 전환");
        this.tradeEndpoint = "tradeBasic";
      }
    }
    return this.fetchAll("tradeBasic", lawdCd, ym);
  }

  getTrades(lawdCd: string, ym: YearMonth): Promise<TradeRow[]> {
    return cached(`molit:trade:${lawdCd}:${ym}`, ttlSecondsFor(ym), async () =>
      (await this.fetchTrades(lawdCd, ym))
        .map((it) => toTradeRow(it, lawdCd))
        .filter((r): r is TradeRow => r !== null),
    );
  }

  private async fetchRents(lawdCd: string, ym: YearMonth): Promise<RawItem[]> {
    if (Date.now() - this.rentAuthFailedAt < 10 * 60_000) {
      throw new TransactionApiError("전월세 실거래 API 인증키 오류 (활용신청 확인 필요)", "auth");
    }
    try {
      return await this.fetchAll("rent", lawdCd, ym);
    } catch (e) {
      if (e instanceof TransactionApiError && e.code === "auth") this.rentAuthFailedAt = Date.now();
      throw e;
    }
  }

  getRents(lawdCd: string, ym: YearMonth): Promise<RentRow[]> {
    return cached(`molit:rent:${lawdCd}:${ym}`, ttlSecondsFor(ym), async () =>
      (await this.fetchRents(lawdCd, ym))
        .map((it) => toRentRow(it, lawdCd))
        .filter((r): r is RentRow => r !== null),
    );
  }
}

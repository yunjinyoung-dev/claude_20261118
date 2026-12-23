import type { RentDeal, TradeDeal, YearMonth } from "@/domain/types";

/**
 * 실거래가 제공자.
 * 구현: MolitTransactionProvider (국토교통부 공공데이터) / SampleTransactionProvider (키가 없을 때 예시 데이터)
 * 서버 전용 — API 키를 쓰므로 Route Handler에서만 호출한다.
 *
 * 공공데이터 API는 "시군구(LAWD_CD 5자리) + 계약년월" 단위로만 조회되므로
 * 인터페이스도 그 단위를 그대로 노출하고, 단지 필터링·기간 합치기는 서비스 계층(server/complex-service)이 한다.
 * (월 단위로 캐시 키를 잡아야 지난달 데이터를 오래 캐싱할 수 있음)
 */
export interface TransactionProvider {
  readonly name: "molit" | "sample";
  getTrades(lawdCd: string, ym: YearMonth): Promise<TradeRow[]>;
  getRents(lawdCd: string, ym: YearMonth): Promise<RentRow[]>;
}

/** 원본 행에 붙어 오는 단지 메타데이터 — 단지 목록 생성·전월세 매칭에 사용 */
export interface RowMeta {
  aptNm: string;
  umdNm: string;
  /** 법정동코드 뒤 5자리 */
  umdCd?: string;
  jibun?: string;
  roadNm?: string;
  buildYear?: number;
}

export type TradeRow = TradeDeal & RowMeta;
export type RentRow = RentDeal & RowMeta;

export class TransactionApiError extends Error {
  constructor(
    message: string,
    /** missing_key | auth | quota(일일 한도) | rate(초당 한도, 잠시 후 재시도) | upstream | network */
    public readonly code: "missing_key" | "auth" | "quota" | "rate" | "upstream" | "network",
  ) {
    super(message);
  }
}

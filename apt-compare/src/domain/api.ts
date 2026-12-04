/** Route Handler ↔ 화면 사이 응답 형식 (서버·클라이언트 공용) */
import type { Complex, Region, RentDeal, TradeDeal, YearMonth } from "./types";

export type DataSource = "molit" | "sample";

export interface ApiError {
  error: string;
  code?: string;
}

export interface ComplexSummary {
  id: string;
  name: string;
  umdNm: string;
  region: Region;
  buildYear?: number;
  /** 최근 12개월 매매 건수 (해제 제외) */
  tradeCount: number;
  lastDealDate?: string;
}

export type ComplexSearchResponse =
  | {
      status: "ok";
      source: DataSource;
      /** index: 전국 단지 목록에서 이름 검색 / region: 한 지역 실시간 조회 */
      scope: "index" | "region";
      region?: Region;
      dong?: string;
      complexes: ComplexSummary[];
      /** 조건에 맞는 전체 단지 수 (화면에는 일부만) */
      total: number;
      /** 전국 단지 목록 기준 (scope=index) */
      indexInfo?: { builtAt: string; from: string; to: string };
      warnings: string[];
    }
  | { status: "ambiguous"; regions: Region[] }
  | { status: "need_region"; message: string }
  | { status: "not_found"; message: string };

export interface ComplexDetailResponse {
  source: DataSource;
  complex: Complex;
  months: YearMonth[];
  trades: TradeDeal[];
  rents: RentDeal[];
  /** 일부 월 조회 실패 등 */
  warnings: string[];
  fetchedAt: string;
}

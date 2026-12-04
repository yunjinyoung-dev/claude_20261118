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
  | { status: "ok"; source: DataSource; region: Region; dong?: string; complexes: ComplexSummary[]; warnings: string[] }
  | { status: "ambiguous"; regions: Region[] }
  | { status: "need_region"; message: string };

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

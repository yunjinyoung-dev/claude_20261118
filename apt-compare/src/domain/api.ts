import type { Peer } from "./metrics/neighborhood";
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
  /** 도로명주소 "방화대로45길 32" (전국 목록에 있을 때) */
  roadAddress?: string;
  jibun?: string;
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

/** 공동주택 단지정보(K-apt)에서 가져온 세대수 등. 실패해도 상세 화면은 정상 */
/** 건축물대장 용적률·건폐율 */
export type BuildingRatios =
  | {
      status: "ok";
      /** 용적률 % */
      far?: number;
      /** 건폐율 % */
      bcr?: number;
      /** 대지면적 ㎡ */
      siteArea?: number;
      /** 연면적 ㎡ */
      totalArea?: number;
      /** 주차 총 대수 (대장 기준) */
      parking?: number;
    }
  | { status: "unavailable" | "not_found" | "error"; message: string };

export interface ComplexExtra {
  /** 분양/임대/혼합 */
  saleType?: string;
  /** 지역난방/개별난방/중앙난방 */
  heating?: string;
  /** 계단식/복도식/혼합식 */
  hallType?: string;
  builder?: string;
  developer?: string;
  topFloor?: number;
  baseFloor?: number;
  /** 연면적 ㎡ (K-apt) */
  totalArea?: number;
  /** 전용면적 구간별 세대수 */
  areaMix?: { le60: number; le85: number; le135: number; gt135: number };
  parking?: { total: number; ground?: number; underground?: number; perHousehold?: number };
  elevators?: number;
  cctv?: number;
  evChargers?: number;
  subway?: { line?: string; station?: string; walk?: string };
  busWalk?: string;
  structure?: string;
  management?: string;
  welfare?: string[];
  convenience?: string;
  education?: string;
  building?: BuildingRatios;
}

export type ComplexInfo =
  | {
      status: "ok";
      source: "kapt";
      kaptCode: string;
      kaptName: string;
      households: number;
      dongCount?: number;
      /** 사용승인일 YYYYMMDD */
      useDate?: string;
      matchScore: number;
      /** 단지 부가정보 (K-apt 기본·상세정보 + 건축물대장) */
      extra?: ComplexExtra;
    }
  | { status: "unavailable" | "not_matched" | "error"; message: string };

export interface ComplexDetailResponse {
  /** 세대수 자동 조회 결과 (예시 데이터 모드에서는 없음) */
  info?: ComplexInfo;
  source: DataSource;
  complex: Complex;
  months: YearMonth[];
  trades: TradeDeal[];
  rents: RentDeal[];
  /** 일부 월 조회 실패 등 */
  warnings: string[];
  fetchedAt: string;
  /** 같은 시군구 단지들의 최근 12개월 면적구간별 시세 (동네 비교·비슷한 단지) */
  peers?: Peer[];
  /** 저장해 둔 자료라 서버가 뒤에서 새로 받는 중 */
  stale?: boolean;
}

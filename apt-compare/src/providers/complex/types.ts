import type { Complex, ComplexId, Region } from "@/domain/types";

/**
 * 단지 검색·기본정보 제공자.
 *
 * MVP 구현(2단계): TransactionDerivedComplexProvider
 *   - 해당 시군구의 최근 12개월 매매 거래에서 aptSeq 별로 단지 목록을 만든다.
 *   - 단지명·준공연도·면적 목록은 얻을 수 있지만 "세대수"는 실거래 API에 없음.
 * 확장: KaptComplexInfoProvider (공동주택관리정보시스템 기본정보 API)로 세대수 보강.
 */
export interface ComplexProvider {
  readonly name: string;
  /** query: 단지명 일부. region 지정 시 그 시군구 안에서만 */
  search(query: string, region?: Region): Promise<Complex[]>;
  get(id: ComplexId): Promise<Complex | null>;
}

/** 세대수 등 부가정보만 보강하는 선택적 제공자 */
export interface ComplexInfoEnricher {
  readonly name: string;
  enrich(complex: Complex): Promise<Partial<Pick<Complex, "households" | "buildYear" | "roadAddress">>>;
}

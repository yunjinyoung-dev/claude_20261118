import type { Deal, Region, RentDeal, TradeDeal, YearMonth } from "@/domain/types";

/**
 * 실거래가 제공자. 현재 구현: MolitTransactionProvider (국토교통부 공공데이터, 2단계).
 * 서버 전용 — API 키를 쓰므로 Route Handler에서만 호출한다.
 *
 * 공공데이터 API는 "시군구(LAWD_CD) + 계약년월" 단위로만 조회되므로
 * 인터페이스도 그 단위를 그대로 노출하고, 단지 필터링·기간 합치기는 상위 서비스가 한다.
 * (월 단위로 캐시 키를 잡아야 지난달 데이터를 오래 캐싱할 수 있음)
 */
export interface TransactionProvider {
  readonly name: string;
  getTrades(lawdCd: Region["lawdCd"], ym: YearMonth): Promise<TradeDeal[]>;
  getRents(lawdCd: Region["lawdCd"], ym: YearMonth): Promise<RentDeal[]>;
}

/** 원본 행에서 단지 메타데이터를 같이 뽑아 단지 검색 인덱스를 만들 때 사용 */
export interface RawComplexHint {
  complexId: string;
  name: string;
  umdNm: string;
  jibun?: string;
  roadAddress?: string;
  buildYear?: number;
}

export type AnyDeal = Deal;

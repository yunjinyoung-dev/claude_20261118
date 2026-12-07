import type { ComplexId, Listing } from "@/domain/types";

/**
 * 현재 매물(호가) 제공자.
 * 네이버부동산·호갱노노 등 크롤링은 하지 않는다.
 *
 * 현재 구현: ManualListingProvider — 사용자가 직접 입력, 브라우저 localStorage 저장 (클라이언트 전용).
 * 이후 합법적 소스(제휴 API 등)가 생기면 같은 인터페이스로 RemoteListingProvider를 만들고
 * /api/listings Route Handler를 통해 호출하도록 교체한다.
 */
export interface ListingProvider {
  readonly name: string;
  /** 쓰기 가능 여부 (Manual만 true) — UI에서 입력 폼 노출 여부 결정 */
  readonly editable: boolean;
  list(complexId: ComplexId, areaKey?: number): Promise<Listing[]>;
  add?(listing: Omit<Listing, "id">): Promise<Listing>;
  update?(id: string, patch: Partial<Omit<Listing, "id" | "complexId">>): Promise<Listing>;
  remove?(id: string): Promise<void>;
}

/**
 * 네이버부동산 검색어용 단지명 정리.
 * 국토부 실거래 표기의 지번 꼬리표 "(875번지)", "(1278-0)"와 끝의 "아파트"는 네이버 단지명에 없어서 뺀다.
 */
export function cleanComplexName(name: string): string {
  return name
    .replace(/^\[예시\]\s*/, "")
    .replace(/\(\s*\d+(?:-\d+)?\s*(?:번지)?\s*\)/g, "")
    .replace(/\s*아파트$/, "")
    .trim();
}

/** 외부 확인용 링크 (크롤링이 아니라 사용자가 직접 열어보는 검색 링크) */
export function naverLandSearchUrl(complexName: string, regionHint?: string): string {
  const q = [regionHint, cleanComplexName(complexName)].filter(Boolean).join(" ");
  return `https://m.land.naver.com/search/result/${encodeURIComponent(q)}`;
}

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

/** 외부 확인용 링크 (크롤링이 아니라 사용자가 직접 열어보는 검색 링크) */
export function naverLandSearchUrl(complexName: string, regionHint?: string): string {
  const q = [regionHint, complexName].filter(Boolean).join(" ");
  // 모바일·PC 모두 열리는 네이버부동산 검색 결과 주소 (2단계에서 실제 동작 재확인)
  return `https://m.land.naver.com/search/result/${encodeURIComponent(q)}`;
}

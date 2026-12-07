import type { NewsArticle } from "@/domain/types";

/**
 * 뉴스 제공자. 제목/요약/언론사/발행시간/원문 링크만 다루며 본문은 가져오지 않는다.
 * 현재 구현: NaverNewsProvider (네이버 검색 API, 3단계)
 * 확장: RssNewsProvider (언론사 부동산·경제 섹션 RSS)
 *
 * 여러 제공자·키워드는 NewsAggregator가 Promise.allSettled로 병렬 호출 →
 * 중복 제거 → 최신순 정렬 → 카테고리 분류한다. 일부 실패는 warnings로만 남긴다.
 */
export interface NewsProvider {
  readonly name: string;
  fetch(query: NewsQuery): Promise<NewsArticle[]>;
  /** 검색어와 상관없이 목록 전체를 한 번만 받는 제공자 (예: 국토부 보도자료) */
  fetchAll?(): Promise<NewsArticle[]>;
}

export interface NewsQuery {
  keyword: string;
  /** 최대 건수 (네이버 API는 한 번에 100건, 최대 1,000건까지 페이지 조회) */
  limit: number;
  /** 이 시각(ISO)보다 오래된 기사가 나오면 더 이상 페이지를 넘기지 않음 */
  since?: string;
}

export class NewsApiError extends Error {
  constructor(
    message: string,
    public readonly code: "missing_key" | "auth" | "quota" | "upstream" | "network",
  ) {
    super(message);
  }
}

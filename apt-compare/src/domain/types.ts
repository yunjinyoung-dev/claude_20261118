/**
 * 핵심 도메인 모델.
 * - 금액은 모두 "만원" 단위 정수 (공공데이터 원본 단위와 동일). 화면에서만 억/만원으로 포맷.
 * - 면적은 전용면적 ㎡ (소수 둘째 자리까지).
 * - 날짜는 ISO 문자열 "YYYY-MM-DD" (직렬화·캐싱·URL 공유가 쉬워서 Date 객체를 쓰지 않음).
 */

/** 만원 단위 금액 */
export type Manwon = number;
/** "YYYY-MM-DD" */
export type ISODate = string;
/** "YYYYMM" (공공데이터 DEAL_YMD 형식) */
export type YearMonth = string;

/* ───────────── 지역 ───────────── */

/** 시군구 단위 지역. 실거래가 API 조회 키(LAWD_CD)는 법정동코드 앞 5자리 */
export interface Region {
  /** 법정동코드 앞 5자리 (예: "11440" = 서울 마포구) */
  lawdCd: string;
  sido: string; // "서울특별시"
  sigungu: string; // "마포구"
}

/* ───────────── 단지 ───────────── */

/**
 * 단지 식별자.
 * 실거래가 상세 API의 `aptSeq`(예: "11440-123")를 그대로 사용한다.
 * 같은 단지의 매매·전월세 거래를 묶는 유일한 공식 키이고, 앞 5자리가 LAWD_CD라서
 * ID만으로 어느 시군구를 조회할지 알 수 있다.
 */
export type ComplexId = string;

export interface Complex {
  id: ComplexId;
  name: string; // aptNm
  region: Region;
  umdNm: string; // 법정동명 (예: "아현동")
  jibun?: string;
  roadAddress?: string;
  /** 준공연도 (buildYear) */
  buildYear?: number;
  /** 세대수 — 실거래 API에 없음. ComplexInfoProvider(K-apt 등)가 채워 주며 없으면 undefined */
  households?: number;
  /** 거래에서 관측된 전용면적 목록 (평형 선택용) */
  areas: AreaType[];
}

/** 평형(전용면적) 그룹. 84.97/84.99 같은 미세 차이를 하나로 묶는다 */
export interface AreaType {
  /** 그룹 키: 전용면적 반올림 정수 ㎡ (예: 85) */
  key: number;
  /** 대표 전용면적 ㎡ (가장 많이 거래된 값) */
  exclusiveArea: number;
  /** 대략적인 공급평형 표기 (예: "34평형"). 공급면적 데이터가 없어 전용×1.33 추정 */
  pyeongLabel: string;
  tradeCount: number;
}

/* ───────────── 실거래 ───────────── */

export type DealKind = "trade" | "jeonse" | "monthly";

interface DealBase {
  complexId: ComplexId;
  date: ISODate; // 계약일
  exclusiveArea: number; // ㎡
  areaKey: number; // AreaType.key
  floor: number;
  /** 동 (공개된 경우만) */
  dong?: string;
}

export interface TradeDeal extends DealBase {
  kind: "trade";
  price: Manwon;
  /** 직거래/중개거래 */
  dealingType?: "중개거래" | "직거래";
  /** 해제(취소)된 거래 — 통계에서 제외하되 화면에는 표시 가능 */
  canceled: boolean;
  canceledDate?: ISODate;
}

export interface RentDeal extends DealBase {
  kind: "jeonse" | "monthly"; // 월세금 0이면 전세
  deposit: Manwon;
  monthlyRent: Manwon;
  contractType?: "신규" | "갱신";
  contractTerm?: string; // "202401~202601"
}

export type Deal = TradeDeal | RentDeal;

/* ───────────── 매물(호가) ───────────── */

export interface Listing {
  id: string;
  complexId: ComplexId;
  areaKey: number;
  kind: DealKind;
  /** 매매가 또는 보증금 */
  price: Manwon;
  monthlyRent?: Manwon;
  floor?: number;
  /** 층 대신 "고/중/저"만 알 때 */
  floorBand?: "low" | "mid" | "high";
  totalFloors?: number;
  /** 동 (예: "101동") */
  dong?: string;
  direction?: string;
  memo?: string;
  /** 출처 표기 (예: "직접 입력", "붙여넣기") */
  source: string;
  /** 사용자가 확인한 시점 — 오래된 호가 경고용 */
  observedAt: ISODate;
}

/* ───────────── 뉴스 ───────────── */

export const NEWS_CATEGORIES = ["realestate", "rate_loan", "policy", "subscription", "global", "finance", "semiconductor", "tesla", "nvidia", "aerospace"] as const;
export type NewsCategory = (typeof NEWS_CATEGORIES)[number];

export interface NewsArticle {
  /** 정규화된 원문 URL 해시 — 중복 제거 키 */
  id: string;
  title: string; // HTML 태그·엔티티 제거된 평문
  summary: string; // 검색 API가 주는 요약(description). 본문 크롤링 없음
  press: string; // 언론사명 (원문 도메인 → 매핑, 모르면 도메인)
  url: string; // 원문 링크
  publishedAt: string; // ISO datetime
  categories: NewsCategory[];
  /** 어떤 검색어로 수집됐는지 (복수 가능) */
  matchedKeywords: string[];
  /** 제공자 이름 ("naver", "rss:한경" ...) */
  provider: string;
  /** 제목에 들어간 내 관심지역 이름 (응답 시 계산) */
  interest?: string[];
  /** 중요도 (응답 시 계산, domain/news-importance.ts) */
  importance?: { stars: 1 | 2 | 3 | 4 | 5; coverage: number; cluster: string; reasons: string[] };
}

export interface NewsDigest {
  status: "ok" | "not_configured" | "error";
  /** status가 ok가 아닐 때 안내 문구 */
  message?: string;
  articles: NewsArticle[];
  /** 중요도순: 같은 소식은 하나로 묶은 대표 기사 (별 많은 순) */
  hot?: NewsArticle[];
  /** 전체 수집 기사 중 카테고리별 오늘 기사 수 */
  categoryCounts: Record<NewsCategory | "all", number>;
  /** 오늘 기사 제목에서 뽑은 상위 키워드 */
  topKeywords: { word: string; count: number }[];
  todayCount: number;
  /** 어제 0시 ~ 어제 같은 시각까지 */
  yesterdayCount: number;
  fetchedAt: string;
  /** 저장해 둔 기사라 서버가 뒤에서 새로 모으는 중 */
  stale?: boolean;
  /** 일부 제공자/키워드가 실패한 경우 경고 (전체 실패 시에도 200 + 빈 목록) */
  warnings: string[];
  /** 검색 모드: 수집된 전체 기사(최근 2일)에서 검색어가 들어간 기사 수 */
  searchCount?: number;
  /** 출처별 수집 건수 (google, 국토교통부, naver …) */
  sourceCounts?: Record<string, number>;
}

/* ───────────── 비교 ───────────── */

export interface CompareItem {
  complexId: ComplexId;
  /** 비교 기준 평형. 단지마다 따로 고를 수 있음 */
  areaKey?: number;
  color: string;
}

export const COMPARE_LIMIT = 5;

/** 시계열 집계 (차트용) */
export interface MonthlyPricePoint {
  month: YearMonth;
  /** 해당 월 매매 중위가 (거래 없으면 null) */
  tradeMedian: Manwon | null;
  jeonseMedian: Manwon | null;
  tradeCount: number;
  rentCount: number;
}

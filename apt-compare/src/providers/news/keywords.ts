import type { NewsCategory } from "@/domain/types";

/** 서버에서 병렬로 조회할 검색어와 기본 카테고리 */
export const NEWS_KEYWORDS: { keyword: string; categories: NewsCategory[] }[] = [
  { keyword: "부동산", categories: ["realestate"] },
  { keyword: "아파트 매매", categories: ["realestate"] },
  { keyword: "주담대 금리", categories: ["rate_loan"] },
  { keyword: "대출규제", categories: ["rate_loan", "policy"] },
  { keyword: "전세", categories: ["realestate"] },
  { keyword: "청약", categories: ["subscription"] },
  { keyword: "부동산 대책", categories: ["policy"] },
  // 해외경제
  { keyword: "미국 연준", categories: ["global"] },
  { keyword: "글로벌 증시", categories: ["global"] },
  { keyword: "환율", categories: ["global"] },
  { keyword: "세계 경제", categories: ["global"] },
  // 금융기관
  { keyword: "은행권", categories: ["finance"] },
  { keyword: "보험사", categories: ["finance"] },
  { keyword: "증권사", categories: ["finance"] },
  { keyword: "자산운용사", categories: ["finance"] },
  { keyword: "카드사", categories: ["finance"] },
  { keyword: "금융지주", categories: ["finance"] },
  // 관심 테마
  { keyword: "반도체", categories: ["semiconductor"] },
  { keyword: "테슬라", categories: ["tesla"] },
  { keyword: "엔비디아", categories: ["nvidia"] },
  { keyword: "우주항공", categories: ["aerospace"] },
];

/** 제목에 이 단어가 있으면 카테고리를 추가로 붙인다 (검색어와 무관하게) */
export const CATEGORY_TITLE_RULES: Record<NewsCategory, string[]> = {
  realestate: ["아파트", "부동산", "집값", "매매", "전세", "월세", "재건축", "재개발"],
  rate_loan: ["금리", "대출", "DSR", "LTV", "주담대", "기준금리", "한은"],
  policy: ["정부", "대책", "규제", "국토부", "세제", "양도세", "종부세", "토허제", "토지거래허가"],
  subscription: ["청약", "분양", "특공", "당첨", "모델하우스"],
  global: ["연준", "Fed", "FOMC", "미국", "美", "중국", "中", "일본", "日", "유럽", "ECB", "글로벌", "세계 경제", "환율", "달러", "엔화", "위안", "뉴욕증시", "나스닥", "관세", "국제유가"],
  semiconductor: ["반도체", "삼성전자", "SK하이닉스", "하이닉스", "HBM", "D램", "낸드", "파운드리", "TSMC", "마이크론", "메모리"],
  tesla: ["테슬라", "Tesla", "머스크", "로보택시", "사이버트럭"],
  nvidia: ["엔비디아", "NVIDIA", "Nvidia", "젠슨 황", "젠슨황", "블랙웰"],
  aerospace: ["우주", "항공우주", "스페이스X", "스페이스엑스", "누리호", "발사체", "인공위성", "위성", "한화에어로스페이스", "한국항공우주", "UAM", "도심항공"],
  finance: ["은행", "보험", "증권", "자산운용", "운용사", "카드사", "신용카드", "금융지주", "저축은행", "캐피탈", "금감원", "금융위", "인터넷은행", "핀테크"],
};

/** 관심 테마는 구글 검색 결과가 본문 언급만으로도 섞이므로 제목에 단어가 있을 때만 분류 */
export const TITLE_ONLY_CATEGORIES = new Set<NewsCategory>(["semiconductor", "tesla", "nvidia", "aerospace"]);

/** 분류 탭 위에 따로 보이는 관심 테마 */
export const NEWS_TOPICS: { key: NewsCategory; label: string }[] = [
  { key: "semiconductor", label: "반도체" },
  { key: "tesla", label: "테슬라" },
  { key: "nvidia", label: "엔비디아" },
  { key: "aerospace", label: "우주항공" },
];

export const NEWS_TABS: { key: "all" | NewsCategory; label: string }[] = [
  { key: "all", label: "전체" },
  { key: "realestate", label: "부동산" },
  { key: "rate_loan", label: "금리·대출" },
  { key: "policy", label: "정책" },
  { key: "subscription", label: "청약" },
  { key: "global", label: "해외경제" },
  { key: "finance", label: "금융기관" },
];

/** 뉴스 캐시 주기(초) */
export const NEWS_REVALIDATE_SECONDS = 600;

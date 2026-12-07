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
];

/** 제목에 이 단어가 있으면 카테고리를 추가로 붙인다 (검색어와 무관하게) */
export const CATEGORY_TITLE_RULES: Record<NewsCategory, string[]> = {
  realestate: ["아파트", "부동산", "집값", "매매", "전세", "월세", "재건축", "재개발"],
  rate_loan: ["금리", "대출", "DSR", "LTV", "주담대", "기준금리", "한은"],
  policy: ["정부", "대책", "규제", "국토부", "세제", "양도세", "종부세", "토허제", "토지거래허가"],
  subscription: ["청약", "분양", "특공", "당첨", "모델하우스"],
};

export const NEWS_TABS: { key: "all" | NewsCategory; label: string }[] = [
  { key: "all", label: "전체" },
  { key: "realestate", label: "부동산" },
  { key: "rate_loan", label: "금리·대출" },
  { key: "policy", label: "정책" },
  { key: "subscription", label: "청약" },
];

/** 뉴스 캐시 주기(초) */
export const NEWS_REVALIDATE_SECONDS = 600;

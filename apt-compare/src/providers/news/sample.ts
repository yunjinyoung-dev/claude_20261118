import "server-only";
import { hashId } from "@/domain/news";
import type { NewsArticle } from "@/domain/types";
import type { NewsProvider, NewsQuery } from "./types";

/**
 * 화면 확인용 예시 기사 (USE_SAMPLE_DATA=1 이고 네이버 키가 없을 때만).
 * 실제 기사가 아니며 제목에 [예시]를 붙이고, 링크는 네이버 뉴스 검색 결과로 연결한다.
 */
const TEMPLATES: Record<string, string[]> = {
  부동산: ["서울 아파트값 상승폭 확대…마포·성동 강세", "지방 미분양 다시 늘어…건설사 할인 분양", "강남 재건축 단지 신고가 잇따라"],
  "아파트 매매": ["아파트 매매 거래량 3개월 연속 증가", "송파 대단지 아파트 매매가 회복세", "수도권 아파트 매매 심리 개선"],
  금리: ["기준금리 동결 전망 우세…주담대 금리 하락세", "시중은행 주담대 금리 하단 3%대로"],
  대출규제: ["스트레스 DSR 3단계 시행…대출 한도 줄어", "대출규제 강화에 갭투자 위축"],
  전세: ["전세가율 다시 상승…서울 외곽 중심", "전세 매물 감소에 월세 전환 가속"],
  청약: ["마포 신축 단지 청약 경쟁률 최고치", "청약통장 가입자 감소세 이어져"],
};

export class SampleNewsProvider implements NewsProvider {
  readonly name = "sample";
  async fetch({ keyword }: NewsQuery): Promise<NewsArticle[]> {
    const now = Date.now();
    return (TEMPLATES[keyword] ?? []).map((t, i) => {
      const title = `[예시] ${t}`;
      const url = `https://search.naver.com/search.naver?where=news&query=${encodeURIComponent(t)}`;
      return {
        id: hashId(url),
        title,
        summary: "실제 기사가 아닌 화면 확인용 예시 문구입니다. 네이버 검색 API 키를 설정하면 실제 기사가 표시됩니다.",
        press: "예시",
        url,
        // 오늘·어제에 고루 퍼지도록
        publishedAt: new Date(now - (i * 7 + keyword.length * 3) * 3600_000 * 0.5).toISOString(),
        categories: [],
        matchedKeywords: [keyword],
        provider: this.name,
      };
    });
  }
}

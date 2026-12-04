import "server-only";
import { hashId, normalizeUrl, stripHtml } from "@/domain/news";
import type { NewsArticle } from "@/domain/types";
import { NEWS_REVALIDATE_SECONDS } from "./keywords";
import { pressFromUrl } from "./press";
import { NewsApiError, type NewsProvider, type NewsQuery } from "./types";

interface NaverItem {
  title: string;
  originallink: string;
  link: string;
  description: string;
  pubDate: string; // "Fri, 04 Dec 2026 10:20:00 +0900"
}

/**
 * 네이버 검색 API(뉴스). 제목·요약·원문 링크·발행시각만 쓰고 본문은 가져오지 않는다.
 * 두 가지 발급 경로를 모두 지원한다 (파라미터·응답 형식은 같음):
 *  - hub:    네이버클라우드 NAVER API HUB (2026-07-31 이후 신규 발급은 여기서만)
 *  - legacy: 네이버 개발자센터 (기존 발급 키, 2027-06-30 종료 예정)
 */
const ENDPOINTS = {
  hub: "https://naverapihub.apigw.ntruss.com/search/v1/news",
  legacy: "https://openapi.naver.com/v1/search/news.json",
} as const;

export type NaverAuth = { kind: "hub" | "legacy"; id: string; secret: string };

export class NaverNewsProvider implements NewsProvider {
  readonly name = "naver";
  constructor(private readonly auth: NaverAuth) {}

  private headers(): Record<string, string> {
    return this.auth.kind === "hub"
      ? { "X-NCP-APIGW-API-KEY-ID": this.auth.id, "X-NCP-APIGW-API-KEY": this.auth.secret }
      : { "X-Naver-Client-Id": this.auth.id, "X-Naver-Client-Secret": this.auth.secret };
  }

  private async page(keyword: string, start: number): Promise<NaverItem[]> {
    const url = `${ENDPOINTS[this.auth.kind]}?${new URLSearchParams({
      query: keyword,
      display: "100",
      start: String(start),
      sort: "date",
    })}`;
    let res: Response;
    try {
      res = await fetch(url, {
        headers: this.headers(),
        next: { revalidate: NEWS_REVALIDATE_SECONDS },
        signal: AbortSignal.timeout(10000),
      });
    } catch (e) {
      throw new NewsApiError(`네이버 검색 API에 연결하지 못했습니다 (${(e as Error).message})`, "network");
    }
    if (res.status === 401 || res.status === 403) {
      const where = this.auth.kind === "hub" ? "NAVER API HUB 앱의 Client ID/Secret과 검색 API 이용 신청" : "개발자센터 Client ID/Secret과 '검색' API 사용 설정";
      throw new NewsApiError(`네이버 검색 API 인증에 실패했습니다 (HTTP ${res.status}). ${where}을 확인하세요.`, "auth");
    }
    if (res.status === 429) throw new NewsApiError("네이버 검색 API 일일 호출 한도를 넘었습니다.", "quota");
    if (!res.ok) throw new NewsApiError(`네이버 검색 API 오류 HTTP ${res.status}`, "upstream");
    const json = (await res.json()) as { items?: NaverItem[] };
    return json.items ?? [];
  }

  async fetch({ keyword, limit, since }: NewsQuery): Promise<NewsArticle[]> {
    const out: NewsArticle[] = [];
    // start 최대 1000 (API 제한) → 최대 1,000건
    for (let start = 1; start <= 1000 && out.length < limit; start += 100) {
      const items = await this.page(keyword, start);
      for (const it of items) {
        const url = it.originallink || it.link;
        const publishedAt = new Date(it.pubDate);
        if (!url || Number.isNaN(publishedAt.getTime())) continue;
        out.push({
          id: hashId(normalizeUrl(url)),
          title: stripHtml(it.title),
          summary: stripHtml(it.description),
          press: pressFromUrl(url),
          url,
          publishedAt: publishedAt.toISOString(),
          categories: [],
          matchedKeywords: [keyword],
          provider: this.name,
        });
      }
      const oldest = out[out.length - 1]?.publishedAt;
      if (items.length < 100 || (since && oldest && oldest < since)) break;
    }
    return out;
  }
}

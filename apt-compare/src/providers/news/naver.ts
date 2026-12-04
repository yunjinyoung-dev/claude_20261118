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
 * https://developers.naver.com/docs/serviceapi/search/news/news.md
 */
export class NaverNewsProvider implements NewsProvider {
  readonly name = "naver";
  constructor(private readonly clientId: string, private readonly clientSecret: string) {}

  private async page(keyword: string, start: number): Promise<NaverItem[]> {
    const url = `https://openapi.naver.com/v1/search/news.json?${new URLSearchParams({
      query: keyword,
      display: "100",
      start: String(start),
      sort: "date",
    })}`;
    let res: Response;
    try {
      res = await fetch(url, {
        headers: { "X-Naver-Client-Id": this.clientId, "X-Naver-Client-Secret": this.clientSecret },
        next: { revalidate: NEWS_REVALIDATE_SECONDS },
        signal: AbortSignal.timeout(10000),
      });
    } catch (e) {
      throw new NewsApiError(`네이버 검색 API에 연결하지 못했습니다 (${(e as Error).message})`, "network");
    }
    if (res.status === 401 || res.status === 403) {
      throw new NewsApiError("네이버 검색 API 인증에 실패했습니다. Client ID/Secret과 '검색' API 사용 설정을 확인하세요.", "auth");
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

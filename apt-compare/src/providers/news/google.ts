import "server-only";
import { pressFromUrl } from "./press";
import { hashId, stripHtml } from "@/domain/news";
import type { NewsArticle } from "@/domain/types";
import { NewsApiError, type NewsProvider, type NewsQuery } from "./types";

/**
 * 구글 뉴스 검색 RSS (키 없음). 검색어별로 최근 2일 기사 목록(최대 100건)을 받는다.
 * 제목·언론사·발행시간·링크만 쓰고 본문은 가져오지 않는다.
 * 링크는 구글 뉴스를 거쳐 원문으로 이동한다. (개인·비상업 용도 피드 — 상업화 시 정식 API로 교체)
 */
export class GoogleNewsProvider implements NewsProvider {
  readonly name = "google";

  async fetch({ keyword, limit, since }: NewsQuery): Promise<NewsArticle[]> {
    const url = `https://news.google.com/rss/search?${new URLSearchParams({ q: `${keyword} when:2d`, hl: "ko", gl: "KR", ceid: "KR:ko" })}`;
    let xml: string;
    try {
      // Vercel 데이터 캐시(revalidate)는 갱신이 멈춰 어제 결과를 계속 줄 수 있어 쓰지 않는다. 10분 캐시는 news-service가 담당
      const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      xml = await res.text();
    } catch (e) {
      throw new NewsApiError(`구글 뉴스를 불러오지 못했습니다 (${(e as Error).message})`, "network");
    }
    return parseGoogleNews(xml, keyword)
      .filter((a) => !since || a.publishedAt >= since)
      .slice(0, limit);
  }
}

export function parseGoogleNews(xml: string, keyword: string): NewsArticle[] {
  const tag = (block: string, name: string) => block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))?.[1] ?? "";
  const out: NewsArticle[] = [];
  for (const m of xml.matchAll(/<item>[\s\S]*?<\/item>/g)) {
    const block = m[0];
    const rawPress = stripHtml(tag(block, "source")) || "구글 뉴스";
    // 언론사 이름 대신 주소가 오는 경우(https://www.ppss.kr/) → 알려진 이름이나 도메인
    const press = /^https?:\/\//i.test(rawPress) ? pressFromUrl(rawPress) : rawPress;
    // 제목 끝의 " - 언론사" 제거
    let title = stripHtml(tag(block, "title"));
    if (title.endsWith(` - ${rawPress}`)) title = title.slice(0, -(rawPress.length + 3));
    title = trimTitleTail(title);
    const link = stripHtml(tag(block, "link"));
    const date = new Date(stripHtml(tag(block, "pubDate")));
    if (!title || !link || Number.isNaN(date.getTime())) continue;
    out.push({
      // 같은 기사가 검색어마다 다른 링크로 올 수 있어 제목+언론사로 ID
      id: hashId(`${press}|${title}`),
      title,
      summary: "",
      press,
      url: link,
      publishedAt: date.toISOString(),
      categories: [],
      matchedKeywords: [keyword],
      provider: "google",
    });
  }
  return out;
}

/** "기사 제목 | 연합뉴스 - 내 손 안의 …" 처럼 뒤에 붙은 사이트 문구를 떼어낸다 (앞부분이 충분히 길 때만) */
export function trimTitleTail(title: string): string {
  let t = title;
  for (const sep of [" | ", " ｜ ", " :: "]) {
    const i = t.indexOf(sep);
    if (i >= 12) t = t.slice(0, i);
  }
  return t.trim();
}

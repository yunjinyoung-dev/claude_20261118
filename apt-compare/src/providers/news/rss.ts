import "server-only";
import { hashId, normalizeUrl, stripHtml } from "@/domain/news";
import type { NewsArticle, NewsCategory } from "@/domain/types";
import { NEWS_REVALIDATE_SECONDS } from "./keywords";
import { NewsApiError, type NewsProvider, type NewsQuery } from "./types";

/**
 * 언론사 RSS 제공자 (확장용, 기본 꺼짐).
 * 환경변수 NEWS_RSS_FEEDS="한국경제|https://.../realestate.xml,매일경제|https://..." 로 켠다.
 * RSS는 섹션 단위라 검색어가 제목·요약에 들어간 항목만 돌려준다. 본문은 가져오지 않는다.
 * (해당 언론사 RSS 이용약관을 확인하고 쓸 것)
 */
export class RssNewsProvider implements NewsProvider {
  readonly name: string;
  fetchAll?: () => Promise<NewsArticle[]>;
  /**
   * all: 검색어로 거르지 않고 목록 전체를 쓴다 (예: 국토부 보도자료 → 모두 '정책')
   */
  constructor(
    private readonly press: string,
    private readonly feedUrl: string,
    opts: { all?: boolean; categories?: NewsCategory[] } = {},
  ) {
    this.name = `rss:${press}`;
    if (opts.all) {
      this.fetchAll = async () => (await this.items()).map((a) => ({ ...a, categories: opts.categories ?? [], matchedKeywords: [] }));
    }
  }

  private async items(): Promise<NewsArticle[]> {
    let xml: string;
    try {
      const res = await fetch(this.feedUrl, { next: { revalidate: NEWS_REVALIDATE_SECONDS }, signal: AbortSignal.timeout(10000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      // 공공기관 RSS는 EUC-KR인 경우가 있어 선언된 인코딩으로 읽는다
      const buf = await res.arrayBuffer();
      const head = new TextDecoder("ascii").decode(buf.slice(0, 200));
      const enc = head.match(/encoding=["']([\w-]+)["']/i)?.[1]?.toLowerCase() ?? "utf-8";
      xml = new TextDecoder(enc === "euc-kr" || enc === "ks_c_5601-1987" ? "euc-kr" : "utf-8").decode(buf);
    } catch (e) {
      throw new NewsApiError(`${this.press} RSS를 불러오지 못했습니다 (${(e as Error).message})`, "network");
    }
    return parseRss(xml, this.press, this.name);
  }

  async fetch({ keyword, limit }: NewsQuery): Promise<NewsArticle[]> {
    const words = keyword.split(" ");
    return (await this.items())
      .filter((a) => words.every((w) => `${a.title} ${a.summary}`.includes(w)))
      .map((a) => ({ ...a, matchedKeywords: [keyword] }))
      .slice(0, limit);
  }
}

export function parseRss(xml: string, press: string, provider: string): NewsArticle[] {
  const tag = (block: string, name: string) => {
    const m = block.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`));
    return m ? stripHtml(m[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")) : "";
  };
  const out: NewsArticle[] = [];
  for (const m of xml.matchAll(/<item[\s>][\s\S]*?<\/item>/g)) {
    const url = tag(m[0], "link");
    const date = new Date(tag(m[0], "pubDate") || tag(m[0], "dc:date"));
    if (!url || Number.isNaN(date.getTime())) continue;
    out.push({
      id: hashId(normalizeUrl(url)),
      title: tag(m[0], "title"),
      summary: tag(m[0], "description").slice(0, 200),
      press,
      url,
      publishedAt: date.toISOString(),
      categories: [],
      matchedKeywords: [],
      provider,
    });
  }
  return out;
}

import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { parseGoogleNews } from "./google";

const xml = `<rss><channel><item><title>11월 서울 아파트 매매 상승거래 비중 절반 아래로 - 연합뉴스</title><link>https://news.google.com/rss/articles/ABC?oc=5</link><pubDate>Mon, 07 Dec 2026 00:23:20 GMT</pubDate><description>&lt;a href="x"&gt;제목&lt;/a&gt;</description><source url="https://www.yna.co.kr">연합뉴스</source></item>
<item><title>깨진 항목</title></item></channel></rss>`;

describe("구글 뉴스 RSS", () => {
  it("제목 끝 언론사 제거, 언론사·시간·링크", () => {
    const [a, ...rest] = parseGoogleNews(xml, "아파트 매매");
    expect(rest).toHaveLength(0);
    expect(a).toMatchObject({ title: "11월 서울 아파트 매매 상승거래 비중 절반 아래로", press: "연합뉴스", url: "https://news.google.com/rss/articles/ABC?oc=5", publishedAt: "2026-12-07T00:23:20.000Z", matchedKeywords: ["아파트 매매"], summary: "" });
  });
});

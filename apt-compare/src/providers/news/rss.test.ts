import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { parseRss } from "./rss";

describe("parseRss", () => {
  it("RSS 2.0 항목 (CDATA, 태그 제거)", () => {
    const xml = `<rss><channel><item><title><![CDATA[서울 <b>아파트</b> 거래 증가]]></title>
      <link>https://www.example.com/news/1</link><description>요약 &amp; 내용</description>
      <pubDate>Fri, 04 Dec 2026 10:20:00 +0900</pubDate></item><item><title>날짜 없음</title><link>x</link></item></channel></rss>`;
    const out = parseRss(xml, "예시일보", "rss:예시일보");
    expect(out).toHaveLength(1);
    expect(out[0]).toMatchObject({ title: "서울 아파트 거래 증가", summary: "요약 & 내용", press: "예시일보", publishedAt: "2026-12-04T01:20:00.000Z" });
  });
});

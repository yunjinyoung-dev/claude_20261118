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

import { trimTitleTail } from "./google";
describe("trimTitleTail", () => {
  it("뒤에 붙은 사이트 문구를 떼어낸다", () => {
    expect(trimTitleTail("카드사마저 뚫렸다…금융권 전방위 해킹에 '비상' | 연합뉴스 - 연합뉴스 | 내 손 안의")).toBe("카드사마저 뚫렸다…금융권 전방위 해킹에 '비상'");
  });
  it("앞부분이 짧으면 그대로 둔다", () => {
    expect(trimTitleTail("[속보] | 금리 동결")).toBe("[속보] | 금리 동결");
  });
});

describe("parseGoogleNews 언론사 주소", () => {
  it("source가 주소면 도메인으로 바꾼다", () => {
    const xml = `<rss><channel><item><title>새해 대출 한도 - https://www.ppss.kr/</title><link>https://news.google.com/x</link><pubDate>Sun, 20 Dec 2026 01:00:00 GMT</pubDate><source url="https://www.ppss.kr">https://www.ppss.kr/</source></item></channel></rss>`;
    const [a] = parseGoogleNews(xml, "대출");
    expect(a.press).toBe("ppss.kr");
    expect(a.title).toBe("새해 대출 한도");
  });
});

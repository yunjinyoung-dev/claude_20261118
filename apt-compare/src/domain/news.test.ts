import { describe, expect, it } from "vitest";
import { buildDigest, dedupe, interestTermsFrom, normalizeUrl, stripHtml, titleKey, topKeywords } from "./news";
import type { NewsArticle } from "./types";
import { pressFromUrl } from "@/providers/news/press";

const art = (p: Partial<NewsArticle>): NewsArticle => ({
  id: p.url ?? "x", title: "제목", summary: "", press: "", url: "https://a.com/1",
  publishedAt: "2026-12-04T01:00:00.000Z", categories: [], matchedKeywords: [], provider: "naver", ...p,
});

describe("정리", () => {
  it("HTML 태그·엔티티", () => {
    expect(stripHtml("서울 <b>아파트</b> &quot;반등&quot; &amp; 전세&#39;난&#x27;")).toBe(`서울 아파트 "반등" & 전세'난'`);
  });
  it("URL 정규화", () => {
    expect(normalizeUrl("https://www.hankyung.com/article/123/?utm_source=naver")).toBe("hankyung.com/article/123");
    expect(normalizeUrl("http://news.mt.co.kr/view.html?no=99")).toBe("news.mt.co.kr/view.html?no=99");
  });
  it("말머리 제거한 제목 키", () => {
    expect(titleKey("[단독] 서울 아파트값, 5주 연속 상승")).toBe(titleKey("서울 아파트값 5주 연속 상승"));
  });
  it("언론사", () => {
    expect(pressFromUrl("https://www.hankyung.com/a")).toBe("한국경제");
    expect(pressFromUrl("https://biz.chosun.com/a")).toBe("조선비즈");
    expect(pressFromUrl("https://www.chosun.com/a")).toBe("조선일보");
    expect(pressFromUrl("https://www.unknown-press.kr/a")).toBe("unknown-press.kr");
  });
});

describe("dedupe", () => {
  it("같은 URL·같은 제목은 하나로, 검색어·카테고리 합침", () => {
    const out = dedupe([
      art({ url: "https://a.com/1", title: "한은 기준금리 동결, 대출 규제는 유지", matchedKeywords: ["금리"], publishedAt: "2026-12-04T01:00:00Z" }),
      art({ url: "https://www.a.com/1/", title: "다른 제목", matchedKeywords: ["대출규제"] }),
      art({ url: "https://b.com/9", title: "[종합] 한은 기준금리 동결… 대출 규제는 유지", matchedKeywords: ["부동산"] }),
      art({ url: "https://c.com/2", title: "청약 경쟁률 역대 최고", matchedKeywords: ["청약"], publishedAt: "2026-12-04T03:00:00Z" }),
    ]);
    expect(out.length).toBe(2);
    expect(out[0].title).toContain("청약"); // 최신순
    expect(out[1].matchedKeywords.sort()).toEqual(["금리", "대출규제", "부동산"]);
    expect(out[1].categories).toEqual(expect.arrayContaining(["rate_loan", "policy", "realestate"]));
  });
});

describe("키워드·관심지역·다이제스트", () => {
  it("상위 키워드 (조사 제거, 검색어·숫자 제외)", () => {
    const top = topKeywords(["강남 재건축 규제 완화", "강남구 재건축 속도", "재건축 단지 3억 상승", "금리 인하 기대"]);
    expect(top[0]).toEqual({ word: "재건축", count: 3 });
    expect(top.find((t) => t.word === "금리")).toBeUndefined();
  });
  it("관심지역 단어", () => {
    expect(interestTermsFrom("서울 마포구", "아현동")).toEqual(["마포구", "마포", "아현동"]);
    expect(interestTermsFrom("서울 중구", "신당동")).toEqual(["중구", "신당동"]);
    expect(interestTermsFrom("경기 수원시 장안구")).toEqual(["수원시", "수원", "장안구", "장안"]);
  });
  it("오늘/어제 건수, 관심지역 우선", () => {
    const now = new Date("2026-12-04T05:00:00Z"); // KST 14시
    const all = dedupe([
      art({ url: "https://a.com/1", title: "서울 아파트 거래 늘어", publishedAt: "2026-12-04T04:00:00Z", matchedKeywords: ["부동산"] }),
      art({ url: "https://a.com/2", title: "마포 신축 청약 마감", publishedAt: "2026-12-04T02:00:00Z", matchedKeywords: ["청약"] }),
      art({ url: "https://a.com/3", title: "어제 기사", publishedAt: "2026-12-03T05:00:00Z" }),
      art({ url: "https://a.com/4", title: "그제 밤 기사 (KST 어제 00:30)", publishedAt: "2026-12-02T15:30:00Z" }),
    ]);
    const d = buildDigest(all, { fetchedAt: "", warnings: [] }, { interest: ["마포"], now });
    expect(d.todayCount).toBe(2);
    expect(d.yesterdayCount).toBe(2);
    expect(d.articles[0].interest).toEqual(["마포"]);
    expect(d.categoryCounts.subscription).toBe(1);
    expect(buildDigest(all, { fetchedAt: "", warnings: [] }, { word: "거래", now }).articles.length).toBe(1);
  });
});

describe("해외경제·금융기관 분류", () => {
  it("제목 단어로 분류", async () => {
    const { categorize } = await import("./news");
    expect(categorize("美 연준, 기준금리 동결…환율 1,400원대", [])).toEqual(expect.arrayContaining(["global", "rate_loan"]));
    expect(categorize("KB금융지주 3분기 순이익…증권·보험 계열사 선방", [])).toContain("finance");
    expect(categorize("[카드뉴스] 코레일+, 이렇게 달라집니다", [])).not.toContain("finance");
    expect(categorize("아무 제목", ["카드사"])).toEqual(["finance"]);
    // 테마는 검색어로 들어와도 제목에 없으면 제외
    expect(categorize("KAIST, 레이저 연구 성과", ["우주항공"])).toEqual([]);
    expect(categorize("누리호 5차 발사 성공", ["우주항공"])).toEqual(["aerospace"]);
  });
});

describe("검색 모드·분류 지정", () => {
  const now = new Date("2026-12-04T05:00:00Z");
  const all = dedupe([
    art({ url: "https://a.com/1", title: "삼성전자 HBM 공급 확대", press: "A일보", publishedAt: "2026-12-04T04:00:00Z" }),
    art({ url: "https://a.com/2", title: "SK하이닉스 HBM4 양산", press: "B경제", publishedAt: "2026-12-03T04:00:00Z" }),
    art({ url: "https://a.com/3", title: "테슬라 로보택시 확대", press: "C뉴스", publishedAt: "2026-12-04T03:00:00Z" }),
  ]);
  const base = { fetchedAt: "", warnings: [] };
  it("단어 모두 포함, 대소문자 무시, 어제 기사까지", () => {
    const d = buildDigest(all, base, { q: "hbm", now });
    expect(d.searchCount).toBe(2);
    expect(d.articles.map((a) => a.url)).toEqual(["https://a.com/1", "https://a.com/2"]);
    expect(buildDigest(all, base, { q: "삼성 hbm", now }).searchCount).toBe(1);
    expect(buildDigest(all, base, { now }).searchCount).toBeUndefined();
  });
  it("테마 분류", () => {
    expect(buildDigest(all, base, { category: "semiconductor", now }).articles.length).toBe(2);
    expect(buildDigest(all, base, { category: "tesla", now }).articles.map((a) => a.url)).toEqual(["https://a.com/3"]);
    expect(buildDigest(all, base, { category: "semiconductor", q: "삼성", now }).searchCount).toBe(1);
  });
});

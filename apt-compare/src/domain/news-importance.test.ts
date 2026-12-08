import { describe, expect, it } from "vitest";
import { hottest, rankImportance } from "./news-importance";
import type { NewsArticle } from "./types";

const now = new Date("2026-12-08T05:00:00Z");
let n = 0;
const art = (title: string, press: string, hoursAgo = 1, provider = "google"): NewsArticle => ({
  id: `a${n++}`,
  title,
  summary: "",
  press,
  url: `https://x.com/${n}`,
  publishedAt: new Date(now.getTime() - hoursAgo * 3600_000).toISOString(),
  categories: [],
  matchedKeywords: [],
  provider,
});

describe("rankImportance", () => {
  const big = Array.from({ length: 16 }, (_, i) => art(`자산운용사 3분기 순익 급감 적자 운용사 ${["속출", "확대", "비상", "충격"][i % 4]}`, `언론${i}`));
  const mid = Array.from({ length: 5 }, (_, i) => art(`은행권 공동ATM 운영지역 확대 설치 ${i}`, `매체${i}`));
  const one = art("동네 빵집 신메뉴 출시 소식", "지역지");
  const gov = art("주택 공급 확대 방안 발표", "국토교통부", 3, "rss:국토교통부");
  const all = [...big, ...mid, one, gov];
  const imp = rankImportance(all, now);

  it("보도한 언론사가 많을수록 별이 많다", () => {
    expect(imp.get(big[0].id)).toMatchObject({ stars: 5, coverage: 16 });
    expect(imp.get(mid[0].id)).toMatchObject({ stars: 3, coverage: 5 });
    expect(imp.get(one.id)?.stars).toBe(1);
  });
  it("정부 보도자료는 최소 ★3", () => {
    expect(imp.get(gov.id)?.stars).toBe(3);
  });
  it("같은 소식은 하나로 묶어 중요도순 정렬", () => {
    const hot = hottest(all.map((a) => ({ ...a, importance: imp.get(a.id) })));
    expect(hot.map((a) => a.importance?.stars)).toEqual([5, 3, 3, 1]);
    expect(hot.length).toBe(4);
  });
});

import { describe, expect, it } from "vitest";
import { cleanComplexName, naverLandSearchUrl } from "./types";

describe("네이버부동산 검색 링크", () => {
  it("지번 꼬리표·아파트 제거", () => {
    expect(cleanComplexName("방화동동부센트레빌(875번지)")).toBe("방화동동부센트레빌");
    expect(cleanComplexName("길음동동부센트레빌(1278-0)")).toBe("길음동동부센트레빌");
    expect(cleanComplexName("헬리오시티아파트")).toBe("헬리오시티");
    expect(cleanComplexName("판교풍경채어바니티(7단지)")).toBe("판교풍경채어바니티(7단지)");
  });
  it("검색 주소", () => {
    expect(decodeURIComponent(naverLandSearchUrl("방화동동부센트레빌(875번지)", "강서구"))).toBe("https://m.land.naver.com/search/result/강서구 방화동동부센트레빌");
  });
});

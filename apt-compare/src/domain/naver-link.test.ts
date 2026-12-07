import { describe, expect, it } from "vitest";
import { naverComplexUrl, parseNaverComplexNo } from "./naver-link";

const userUrl =
  "https://fin.land.naver.com/map?layer=NobwRAlgJmBcYGMD2BbADgGwKYA8D6UWALgIYQZgA0YaJATiSgM5zjLrY4CSMsAHAE4ArAIC%2B1JlnoIAFgAV6jFrHCkARnDBEGAOyYkERCEh1hRogLpA&tradeTypes=A1&realEstateTypes=A01-A04-B01&dealPrice=0-1100000000&householdNumber=300-Infinity&roomCount=RCF03&center=3zazb1-2AMop0&zoom=14.656584354972845";

describe("네이버부동산 단지 링크", () => {
  it("fin.land 지도 주소에서 단지번호", () => {
    expect(parseNaverComplexNo(userUrl)).toBe("8959");
  });
  it("다른 형식", () => {
    expect(parseNaverComplexNo("https://new.land.naver.com/complexes/8959?ms=37.5")).toBe("8959");
    expect(parseNaverComplexNo("fin.land.naver.com/complexes/111515")).toBe("111515");
    expect(parseNaverComplexNo("https://m.land.naver.com/complex/info/8959")).toBe("8959");
    expect(parseNaverComplexNo("https://example.com/complexes/1")).toBeNull();
    expect(parseNaverComplexNo("아무 글")).toBeNull();
  });
  it("만든 주소를 다시 읽으면 같은 번호", () => {
    expect(parseNaverComplexNo(naverComplexUrl("8959"))).toBe("8959");
  });
});

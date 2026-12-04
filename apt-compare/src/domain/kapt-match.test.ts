import { describe, expect, it } from "vitest";
import { addressHasJibun, matchKapt, nameScore } from "./kapt-match";

const c = (kaptCode: string, kaptName: string, as3: string) => ({ kaptCode, kaptName, as3 });

describe("K-apt 단지 매칭", () => {
  it("이름 유사도", () => {
    expect(nameScore("잠실엘스", "잠실엘스")).toBe(100);
    expect(nameScore("헬리오시티", "송파헬리오시티")).toBeGreaterThan(80);
    expect(nameScore("래미안대치팰리스1단지", "래미안대치팰리스")).toBeGreaterThanOrEqual(70);
    expect(nameScore("은마", "은마아파트")).toBe(100);
    expect(nameScore("현대1차", "현대2차")).toBe(0);
    expect(nameScore("방화동동부센트레빌(875번지)", "방화2단지")).toBeLessThan(30);
    expect(nameScore("방화동동부센트레빌(875번지)", "방화동부센트레빌")).toBeGreaterThan(nameScore("방화동동부센트레빌(875번지)", "개화산동부센트레빌"));
    expect(nameScore("판교풍경채어바니티(7단지)", "판교풍경채어바니티5단지아파트")).toBe(0);
    expect(nameScore("목동신시가지14", "목동9단지")).toBe(0);
    expect(nameScore("그린타운(우성2)", "중동그린타운우성2차")).toBeGreaterThan(nameScore("그린타운(우성2)", "중동그린타운한신"));
  });
  it("같은 법정동 우선", () => {
    const list = [c("A1", "송파헬리오시티", "가락동"), c("A2", "헬리오시티상가", "문정동"), c("A3", "가락쌍용1차", "가락동")];
    expect(matchKapt({ name: "헬리오시티", umdNm: "가락동" }, list)?.item.kaptCode).toBe("A1");
  });
  it("비슷한 단지가 여럿이면 고르지 않음", () => {
    const list = [c("B1", "중동복사골건영1차", "중동"), c("B2", "중동복사골건영2차", "중동")];
    expect(matchKapt({ name: "복사골아파트", umdNm: "중동" }, list)).toBeNull();
    expect(matchKapt({ name: "복사골건영2차", umdNm: "중동" }, list)?.item.kaptCode).toBe("B2");
  });
  it("읍면 + 리 표기", () => {
    expect(matchKapt({ name: "신흥주공", umdNm: "조치원읍 신흥리" }, [c("C1", "조치원신흥주공", "조치원읍"), c("C2", "다른단지", "조치원읍")])?.item.kaptCode).toBe("C1");
  });
  it("비슷한 게 없으면 null", () => {
    expect(matchKapt({ name: "리센츠", umdNm: "잠실동" }, [c("A1", "잠실엘스", "잠실동"), c("A2", "트리지움", "잠실동")])).toBeNull();
  });
  it("주소의 지번 확인", () => {
    expect(addressHasJibun("서울특별시 강서구 방화동 875 방화동부센트레빌", "방화동", "875")).toBe(true);
    expect(addressHasJibun("서울특별시 강서구 방화동 8750 다른단지", "방화동", "875")).toBe(false);
    expect(addressHasJibun("서울특별시 양천구 신정동 1278-1 신정삼성SH임대", "신정동", "1278-1")).toBe(true);
    expect(addressHasJibun("서울특별시 양천구 신정동 1278-12 X", "신정동", "1278-1")).toBe(false);
    expect(addressHasJibun("세종특별자치시 조치원읍 신흥리 10 X", "조치원읍 신흥리", "10")).toBe(true);
  });
});

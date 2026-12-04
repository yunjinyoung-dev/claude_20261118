import { describe, expect, it } from "vitest";
import { matchKapt, nameScore } from "./kapt-match";

const c = (kaptCode: string, kaptName: string, as3: string) => ({ kaptCode, kaptName, as3 });

describe("K-apt 단지 매칭", () => {
  it("이름 유사도", () => {
    expect(nameScore("잠실엘스", "잠실엘스")).toBe(100);
    expect(nameScore("헬리오시티", "송파헬리오시티")).toBeGreaterThan(80);
    expect(nameScore("래미안대치팰리스1단지", "래미안대치팰리스")).toBeGreaterThanOrEqual(70);
    expect(nameScore("은마", "은마아파트")).toBe(100);
    expect(nameScore("현대1차", "현대2차")).toBe(0);
  });
  it("같은 법정동 우선", () => {
    const list = [c("A1", "송파헬리오시티", "가락동"), c("A2", "헬리오시티상가", "문정동"), c("A3", "가락쌍용1차", "가락동")];
    expect(matchKapt({ name: "헬리오시티", umdNm: "가락동" }, list)?.item.kaptCode).toBe("A1");
  });
  it("비슷한 게 없으면 null", () => {
    expect(matchKapt({ name: "리센츠", umdNm: "잠실동" }, [c("A1", "잠실엘스", "잠실동"), c("A2", "트리지움", "잠실동")])).toBeNull();
  });
});

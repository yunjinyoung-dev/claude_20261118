import { describe, expect, it } from "vitest";
import data from "@/data/regions.json";
import { searchIndex, type IndexRow } from "./complex-search";
import type { RegionEntry } from "./regions";

const R = data as RegionEntry[];
const regionOf = (id: string) => R.find((r) => r.lawdCd === id.slice(0, 5));
const rows: IndexRow[] = [
  ["11710-6346", "잠실엘스", "잠실동", 2008, 120, "2026-11-20"],
  ["11710-7000", "헬리오시티", "가락동", 2018, 300, "2026-11-30"],
  ["11650-5126", "래미안원베일리", "반포동", 2023, 40, "2026-11-24"],
  ["11650-3559", "래미안퍼스티지", "반포동", 2009, 60, "2026-11-17"],
  ["11440-5410", "마포래미안푸르지오4단지", "아현동", 2014, 30, "2026-11-20"],
  ["44150-1", "반포래미안", "반포면", 2005, 2, "2026-05-01"], // 가상의 공주시 단지
  ["11500-233", "방화동동부센트레빌(875번지)", "방화동", 2003, 16, "2026-10-26", "방화대로45길 32", "875"],
  ["11500-220", "동부센트레빌", "방화동", 2003, 9, "2026-09-22", "양천로3길 17", "870"],
  ["41131-1276", "가천대역동부센트레빌2단지", "태평동", 2007, 6, "2026-09-12", "수정로 100", "1"],
];
const names = (q: string) => searchIndex(q, rows, regionOf).hits.map((h) => h.row[1]);

describe("단지명 검색", () => {
  it("단지명만", () => {
    expect(names("헬리오시티")).toEqual(["헬리오시티"]);
    expect(names("잠실엘스")).toEqual(["잠실엘스"]);
    expect(names("엘스")).toEqual(["잠실엘스"]);
  });
  it("부분 일치·여러 단지", () => {
    expect(names("래미안")).toEqual(expect.arrayContaining(["래미안원베일리", "래미안퍼스티지", "마포래미안푸르지오4단지", "반포래미안"]));
    expect(names("래미안")[0]).toMatch(/^래미안/); // 검색어로 시작하는 단지 먼저
  });
  it("띄어쓰기·지역 섞기", () => {
    expect(names("잠실 엘스")).toEqual(["잠실엘스"]);
    expect(names("래미안 원베일리")).toEqual(["래미안원베일리"]);
    expect(names("서초 래미안")).toEqual(["래미안퍼스티지", "래미안원베일리"]);
    expect(names("아현동 푸르지오")).toEqual(["마포래미안푸르지오4단지"]);
    expect(names("송파")).toEqual([]); // 지역만으로는 단지명 일치가 없어 제외
  });
  it("도로명·지번 주소", () => {
    expect(names("강서구 방화대로45길 32")[0]).toBe("방화동동부센트레빌(875번지)");
    expect(names("방화대로 45길 32")[0]).toBe("방화동동부센트레빌(875번지)");
    expect(names("방화동 875")[0]).toBe("방화동동부센트레빌(875번지)");
    expect(names("서초구 방화대로45길 32")).toEqual([]);
  });
  it("단지 번호가 안 맞으면 번호 뗀 이름으로도", () => {
    const r = names("동부센트레빌2단지");
    expect(r[0]).toBe("가천대역동부센트레빌2단지");
    expect(r).toEqual(expect.arrayContaining(["방화동동부센트레빌(875번지)", "동부센트레빌"]));
    expect(names("강서 동부센트레빌2단지")).toEqual(expect.arrayContaining(["방화동동부센트레빌(875번지)"]));
  });
});

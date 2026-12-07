import { describe, expect, it } from "vitest";
import { parseListingPaste, summarizeListings } from "./listing-paste";
import type { AreaType } from "./types";

const areas: AreaType[] = [
  { key: 59, exclusiveArea: 59.96, pyeongLabel: "24평형", tradeCount: 10 },
  { key: 85, exclusiveArea: 84.95, pyeongLabel: "34평형", tradeCount: 30 },
];

// 모바일 화면 복사 예시
const mobile = `헬리오시티 101동
매매25억 5,000
아파트 · 110A/84m², 15/35층, 남동향
역세권, 대단지
확인매물 26.12.01.
OO공인중개사사무소
헬리오시티 101동
매매25억 5,000
아파트 · 110A/84m², 15/35층, 남동향
확인매물 26.12.02.
△△부동산
헬리오시티 220동
매매 19억
아파트 · 79B/59m², 저/28층, 남향
확인매물 26.11.30.
헬리오시티 305동
전세 12억
아파트 · 110A/84m², 고/35층, 남향
헬리오시티 401동
월세 1억/350
아파트 · 79A/59m², 8/30층, 동향
헬리오시티 상가동
매매 9억
상가 · 45/30m², 1/3층`;

describe("붙여넣기 매물 정리", () => {
  it("모바일 화면 표기", () => {
    const r = parseListingPaste(mobile, areas);
    expect(r.duplicates).toBe(1);
    expect(r.unknownArea).toBe(1); // 30㎡ 상가
    expect(r.items).toHaveLength(4);
    expect(r.items[0]).toMatchObject({ kind: "trade", price: 255000, areaKey: 85, floor: 15, totalFloors: 35, floorBand: "mid", dong: "101동", direction: "남동향", confirmedAt: "2026-12-01" });
    expect(r.items[1]).toMatchObject({ kind: "trade", price: 190000, areaKey: 59, floorBand: "low", dong: "220동" });
    expect(r.items[2]).toMatchObject({ kind: "jeonse", price: 120000, floorBand: "high" });
    expect(r.items[3]).toMatchObject({ kind: "monthly", price: 10000, monthlyRent: 350, areaKey: 59 });
  });
  it("한 줄 표기 (PC 복사)", () => {
    const r = parseListingPaste("잠실엘스 112동 매매 9억 110/84m² 3/25층 매매 28억 5,000 112B/84.97m² 20/25층 월세5,000/250 84m² 10/25층", areas);
    expect(r.items.map((x) => [x.kind, x.price, x.monthlyRent ?? null, x.floor])).toEqual([
      ["trade", 90000, null, 3],
      ["trade", 285000, null, 20],
      ["monthly", 5000, 250, 10],
    ]);
  });
  it("가격이 없는 글은 무시", () => {
    expect(parseListingPaste("전세 끼고 매매 문의 주세요", areas).items).toEqual([]);
  });
  it("요약", () => {
    const s = summarizeListings(parseListingPaste(mobile, areas).items.filter((x) => x.areaKey === 85), 35);
    expect(s.trade).toMatchObject({ count: 1, min: 255000 });
    expect(s.jeonse).toMatchObject({ count: 1, median: 120000 });
    expect(s.tradeByFloor.map((x) => x.band)).toEqual(["mid"]);
  });
});

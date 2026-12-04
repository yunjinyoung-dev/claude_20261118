import { describe, expect, it } from "vitest";
import { nearestArea, parseEntries, serializeEntries } from "./compare";
import { floorBand, floorMedians } from "./metrics/floor";
import type { TradeDeal } from "./types";

describe("비교 URL", () => {
  it("직렬화 왕복", () => {
    const e = [{ id: "11440-5410", areaKey: 85, color: 0 }, { id: "11710-x1abc", color: 3 }];
    expect(parseEntries(serializeEntries(e))).toEqual([{ id: "11440-5410", areaKey: 85, color: 0 }, { id: "11710-x1abc", areaKey: undefined, color: 3 }]);
  });
  it("잘못된 항목·중복·색 충돌·6개 이상 정리", () => {
    const raw = "11440-1~85~0,bad,11440-1~60~1,11500-2~~0,11500-3~~9,11500-4,11500-5,11500-6";
    const out = parseEntries(raw);
    expect(out.map((e) => e.id)).toEqual(["11440-1", "11500-2", "11500-3", "11500-4", "11500-5"]);
    expect(new Set(out.map((e) => e.color)).size).toBe(5);
  });
  it("가까운 평형", () => {
    const areas = [59, 84, 114].map((k) => ({ key: k, exclusiveArea: k, pyeongLabel: "", tradeCount: 1 }));
    expect(nearestArea(areas, 85)?.key).toBe(84);
    expect(nearestArea(areas, 100)?.key).toBe(114);
  });
});

describe("층 구분", () => {
  it("3등분", () => {
    expect(floorBand(3, 30)).toBe("low");
    expect(floorBand(10, 30)).toBe("low");
    expect(floorBand(11, 30)).toBe("mid");
    expect(floorBand(21, 30)).toBe("high");
    expect(floorBand(3, 6)).toBe("low"); // 최소 3층까지 저층
  });
  it("구간별 중위가", () => {
    const t = (floor: number, price: number, date = "2026-06-01"): TradeDeal => ({ kind: "trade", complexId: "x", date, floor, price, canceled: false, exclusiveArea: 84.9, areaKey: 85 });
    const m = floorMedians([t(2, 100), t(15, 120), t(29, 140), t(30, 150), t(29, 999, "2020-01-01")], 85, "202601");
    expect(m.maxFloor).toBe(30);
    expect(m.bands.low.median).toBe(100);
    expect(m.bands.mid.median).toBe(120);
    expect(m.bands.high).toEqual({ median: 145, count: 2 });
  });
});

import { describe, expect, it } from "vitest";
import { median, monthlySeries, yearOverYear } from "./aggregate";
import type { RentDeal, TradeDeal } from "./types";

const t = (date: string, price: number, canceled = false): TradeDeal => ({ kind: "trade", complexId: "x", date, price, canceled, exclusiveArea: 84.9, areaKey: 85, floor: 5 });
const j = (date: string, deposit: number): RentDeal => ({ kind: "jeonse", complexId: "x", date, deposit, monthlyRent: 0, exclusiveArea: 84.9, areaKey: 85, floor: 5 });

describe("aggregate", () => {
  it("median", () => {
    expect(median([3, 1, 2])).toBe(2);
    expect(median([1, 2, 3, 4])).toBe(3);
    expect(median([])).toBeNull();
  });
  it("월별 중위가 (해제 제외)", () => {
    const s = monthlySeries([t("2024-01-05", 100), t("2024-01-20", 120), t("2024-01-25", 999, true)], [j("2024-02-01", 60)], ["202401", "202402"]);
    expect(s[0]).toMatchObject({ tradeMedian: 110, tradeCount: 2, jeonseMedian: null });
    expect(s[1]).toMatchObject({ tradeMedian: null, jeonseMedian: 60, rentCount: 1 });
  });
  it("1년 전 대비", () => {
    const y = yearOverYear([t("2024-12-01", 110), t("2023-11-01", 100)], 85, "202412");
    expect(y?.ratio).toBeCloseTo(0.1);
  });
});

import { clusterAreaKeys } from "./area";
describe("clusterAreaKeys", () => {
  it("1.5㎡ 이내는 같은 평형", () => {
    const m = clusterAreaKeys([84.59, 84.97, 84.97, 59.96, 114.8, 115.2, 115.2]);
    expect(m.get(84.59)).toBe(85);
    expect(m.get(84.97)).toBe(85);
    expect(m.get(59.96)).toBe(60);
    expect(m.get(114.8)).toBe(115);
  });
});

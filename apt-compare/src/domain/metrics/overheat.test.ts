import { describe, expect, it } from "vitest";
import type { TradeDeal } from "../types";
import { overheat, periodChanges } from "./overheat";

const t = (date: string, price: number): TradeDeal =>
  ({ complexId: "x", date, price, exclusiveArea: 84.9, areaKey: 85, floor: 5 }) as TradeDeal;

// 2023-01 ~ 2026-12: 매달 1건, 가격이 달마다 1%씩 오름 (100000 → …)
const trades: TradeDeal[] = Array.from({ length: 48 }, (_, i) => {
  const y = 2023 + Math.floor(i / 12);
  const m = String((i % 12) + 1).padStart(2, "0");
  return t(`${y}-${m}-15`, Math.round(100000 * 1.01 ** i));
});

describe("periodChanges", () => {
  it("3·6·12·36개월 상승률", () => {
    const r = periodChanges(trades, 85);
    expect(r.map((x) => x.label)).toEqual(["3개월", "6개월", "1년", "3년"]);
    expect(r[0].ratio).toBeCloseTo(1.01 ** 3 - 1, 2);
    expect(r[2].ratio).toBeCloseTo(1.01 ** 12 - 1, 2);
    expect(r[3].ratio).toBeCloseTo(1.01 ** 36 - 1, 2);
  });
  it("최근 실거래 vs N개월 전 무렵 실거래", () => {
    const r = periodChanges(trades, 85);
    expect(r[2].to?.date).toBe("2026-12-15");
    expect(r[2].from?.date).toBe("2025-12-15");
  });
  it("N개월 전 무렵에 거래가 없으면 null", () => {
    const r = periodChanges(trades.slice(12), 85);
    expect(r[3].ratio).toBeNull();
    expect(r[2].ratio).not.toBeNull();
  });
});

describe("overheat", () => {
  it("꾸준히 오르고 주변보다 비싸면 높은 점수", () => {
    const o = overheat({ trades, areaKey: 85, currentYm: "202612", monthsAvailable: 48, guRank: { rank: 1, total: 10, median: 1000, self: 1300, percentile: 0 } })!;
    expect(o.parts.map((p) => p.key)).toEqual(["trend", "neighbor", "speed"]);
    expect(o.score).toBeGreaterThanOrEqual(60);
    expect(o.level).toBe("hot");
  });
  it("가격이 그대로고 주변보다 싸면 안정", () => {
    const flat = trades.map((d) => ({ ...d, price: 100000 }));
    const o = overheat({ trades: flat, areaKey: 85, currentYm: "202612", monthsAvailable: 48, guRank: { rank: 9, total: 10, median: 1000, self: 850, percentile: 0.9 } })!;
    expect(o.level).toBe("calm");
  });
  it("항목이 2개 미만이면 null", () => {
    expect(overheat({ trades: [t("2026-12-01", 1)], areaKey: 85, currentYm: "202612", monthsAvailable: 12 })).toBeNull();
  });
});

import { describe, expect, it } from "vitest";
import { makeSeen, newTradesSince } from "./seen-trades";
import type { TradeDeal } from "./types";

const t = (date: string, price: number, canceled = false): TradeDeal =>
  ({ kind: "trade", complexId: "X", date, price, exclusiveArea: 84, areaKey: 85, floor: 5, canceled }) as TradeDeal;

describe("새 거래 표시", () => {
  it("지난 방문 이후 처음 보는 거래만", () => {
    const seen = makeSeen([t("2026-11-01", 100), t("2026-11-20", 101)], new Date("2026-12-01T00:00:00Z"));
    const now = new Date("2026-12-08T00:00:00Z");
    const list = [t("2026-11-01", 100), t("2026-11-20", 101), t("2026-11-25", 102), t("2026-12-03", 103), t("2026-12-04", 99, true)];
    expect(newTradesSince(list, seen, now).map((x) => x.price)).toEqual([103, 102]);
  });
  it("처음 보는 단지는 표시 안 함", () => {
    expect(newTradesSince([t("2026-12-03", 1)], undefined)).toEqual([]);
  });
});

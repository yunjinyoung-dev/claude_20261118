import { describe, expect, it } from "vitest";
import { computeMoves, type MoveInput } from "./moves";

const r = (p: Partial<MoveInput>): MoveInput => ({
  complexId: "a",
  aptNm: "A",
  umdNm: "동",
  lawdCd: "11680",
  areaKey: 85,
  exclusiveArea: 84.9,
  floor: 10,
  price: 100000,
  date: "2026-12-01",
  canceled: false,
  dealingType: "중개거래",
  ...p,
});

describe("computeMoves", () => {
  it("기간 안 거래를 같은 단지·평형의 직전 거래와 비교", () => {
    const { moves, districts } = computeMoves(
      [
        r({ date: "2026-10-01", price: 100000 }),
        r({ date: "2026-12-19", price: 110000 }),
        r({ complexId: "b", date: "2026-11-01", price: 50000, lawdCd: "11650" }),
        r({ complexId: "b", date: "2026-12-19", price: 45000, lawdCd: "11650" }),
        // 다른 평형은 비교 대상 아님
        r({ complexId: "b", areaKey: 60, date: "2026-12-19", price: 30000, lawdCd: "11650" }),
      ],
      "2026-12-19",
      "2026-12-19",
    );
    expect(moves.map((m) => [m.complexId, Math.round(m.ratio * 100)])).toEqual(
      expect.arrayContaining([
        ["a", 10],
        ["b", -10],
      ]),
    );
    expect(moves).toHaveLength(2);
    const gn = districts.find((d) => d.lawdCd === "11650")!;
    expect(gn.count).toBe(2);
    expect(gn.compared).toBe(1);
    expect(gn.down).toBe(1);
  });
  it("해제·직거래 제외, 같은 날 거래끼리는 비교하지 않음, 1년 넘은 직전 거래는 제외", () => {
    const { moves } = computeMoves(
      [
        r({ date: "2026-12-10", price: 100000 }),
        r({ date: "2026-12-19", price: 120000, canceled: true }),
        r({ date: "2026-12-19", price: 90000, dealingType: "직거래" }),
        r({ date: "2026-12-19", price: 105000 }),
        r({ date: "2026-12-19", price: 106000 }),
        r({ complexId: "c", date: "2025-06-01", price: 100000 }),
        r({ complexId: "c", date: "2026-12-19", price: 130000 }),
      ],
      "2026-12-19",
      "2026-12-19",
    );
    expect(moves.map((m) => m.prev.date)).toEqual(["2026-12-10", "2026-12-10"]);
  });
});

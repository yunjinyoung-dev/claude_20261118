import { describe, expect, it } from "vitest";
import type { TradeDeal } from "../types";
import { areaBand, buildPeers, landShare, rankByPyeong, recordInfo, similarComplexes } from "./neighborhood";

let n = 0;
const t = (complexId: string, price: number, extra: Partial<TradeDeal & { aptNm: string; umdNm: string; buildYear: number }> = {}) => ({
  id: String(n++),
  kind: "trade" as const,
  complexId,
  date: "2026-10-01",
  price,
  exclusiveArea: 84,
  areaKey: 85,
  floor: 10,
  canceled: false,
  aptNm: complexId,
  umdNm: "가동",
  buildYear: 2010,
  ...extra,
});

describe("동네 비교", () => {
  const rows = [
    t("A", 100000), t("A", 102000),
    t("B", 120000), t("B", 118000),
    t("C", 90000, { umdNm: "나동" }), t("C", 92000, { umdNm: "나동" }),
    t("D", 50000), // 1건 → 순위 제외
    t("E", 101500, { buildYear: 2020 }), t("E", 101500, { buildYear: 2020 }),
    t("A", 300000, { date: "2024-01-01" }), // 기간 밖
    t("A", 999999, { canceled: true }),
  ];
  const peers = buildPeers(rows as never, "2025-12-01");
  it("구간별 중위", () => {
    expect(areaBand(84.9)).toBe("m");
    expect(peers.find((p) => p.id === "A")!.bands.m).toMatchObject({ price: 101000, count: 2 });
  });
  it("순위", () => {
    expect(rankByPyeong(peers, "A", "m")).toMatchObject({ rank: 3, total: 4 });
    expect(rankByPyeong(peers, "A", "m", "가동")).toMatchObject({ rank: 3, total: 3 });
    expect(rankByPyeong(peers, "D", "m")).toBeNull();
  });
  it("비슷한 단지", () => {
    const s = similarComplexes(peers, "A", "m");
    expect(s.map((x) => x.peer.id)).toEqual(["E", "C", "B"]);
    expect(s.some((x) => x.peer.id === "D")).toBe(false);
  });
});

describe("신고가·신저가", () => {
  const base = (date: string, price: number) => t("X", price, { date });
  it("최근 거래가 이전 최고보다 높으면 신고가", () => {
    const list = [base("2026-01-01", 100), base("2026-02-01", 110), base("2026-03-01", 105), base("2026-04-01", 108), base("2026-05-01", 109), base("2026-06-01", 120)];
    expect(recordInfo(list, 85)).toMatchObject({ kind: "high", previous: 110, priorCount: 5 });
  });
  it("신저가 / 해당 없음 / 거래 부족", () => {
    const list = [base("2026-01-01", 100), base("2026-02-01", 110), base("2026-03-01", 105), base("2026-04-01", 108), base("2026-05-01", 109)];
    expect(recordInfo([...list, base("2026-06-01", 90)], 85)?.kind).toBe("low");
    expect(recordInfo([...list, base("2026-06-01", 107)], 85)).toBeNull();
    expect(recordInfo(list, 85)).toBeNull();
  });
});

describe("대지지분", () => {
  it("대지면적 ÷ 세대수", () => {
    expect(landShare(17791.3, 407)).toBe(43.7);
    expect(landShare(undefined, 407)).toBeUndefined();
  });
});

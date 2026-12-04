import { describe, expect, it } from "vitest";
import type { Listing, RentDeal, TradeDeal } from "../types";
import { addMonths } from "../dates";
import {
  acquisitionTax,
  askingGap,
  budget,
  compareSentences,
  floorPremium,
  jeonseInfo,
  peakInfo,
  valueScores,
  volumeInfo,
} from "./insights";

const t = (date: string, price: number, floor = 10, canceled = false): TradeDeal => ({ kind: "trade", complexId: "x", date, price, canceled, exclusiveArea: 84.9, areaKey: 85, floor });
const j = (date: string, deposit: number): RentDeal => ({ kind: "jeonse", complexId: "x", date, deposit, monthlyRent: 0, exclusiveArea: 84.9, areaKey: 85, floor: 5 });
const ask = (price: number): Listing => ({ id: String(price), complexId: "x", areaKey: 85, kind: "trade", price, source: "직접 입력", observedAt: "2024-12-01" });
const monthsTo = (end: string, n: number) => Array.from({ length: n }, (_, i) => addMonths(end, i - n + 1));

describe("insights", () => {
  it("호가 괴리율: 최저 호가 vs 최근 3개월 중위가", () => {
    const g = askingGap([t("2024-11-01", 100000), t("2024-12-01", 120000), t("2024-12-02", 999999, 10, true)], [ask(130000), ask(121000)], 85, "202412");
    expect(g).toMatchObject({ ask: 121000, reference: 110000, amount: 11000 });
    expect(g!.ratio).toBeCloseTo(0.1);
  });
  it("호가 괴리율: 최근 3개월 거래 없으면 마지막 거래", () => {
    const g = askingGap([t("2024-01-01", 100000)], [ask(110000)], 85, "202412");
    expect(g!.reference).toBe(100000);
    expect(askingGap([t("2024-01-01", 100000)], [], 85, "202412")).toBeNull();
  });
  it("전고점: 3개월 이동 중위가 최고치와 회복률", () => {
    const months = monthsTo("202412", 12);
    const trades = [t("2024-01-10", 100), t("2024-02-10", 100), t("2024-03-10", 100), t("2024-04-10", 200), t("2024-05-10", 200), t("2024-06-10", 200), t("2024-10-10", 150), t("2024-11-10", 150), t("2024-12-10", 150)];
    const p = peakInfo(trades, 85, months)!;
    expect(p.peak).toBe(200);
    expect(p.peakMonth).toBe("202405");
    expect(p.current).toBe(150);
    expect(p.recovery).toBeCloseTo(0.75);
  });
  it("전세가율·갭", () => {
    const r = jeonseInfo([t("2024-10-01", 100000)], [j("2024-11-01", 60000)], 85, "202412")!;
    expect(r.ratio).toBeCloseTo(0.6);
    expect(r.gap).toBe(40000);
    expect(jeonseInfo([t("2024-10-01", 100000)], [], 85, "202412")).toBeNull();
  });
  it("거래량: 최근 2개월 제외, 직전 12개월 대비 절벽", () => {
    const months = monthsTo("202412", 36);
    const trades: TradeDeal[] = [];
    // 2023.11 ~ 2024.10 이전 1년(2022.11~2023.10)엔 매달 4건, 최근 3개월(2024.08~10)엔 월 1건
    for (const m of monthsTo("202310", 12)) for (let i = 0; i < 4; i++) trades.push(t(`${m.slice(0, 4)}-${m.slice(4)}-0${i + 1}`, 1));
    for (const m of monthsTo("202410", 3)) trades.push(t(`${m.slice(0, 4)}-${m.slice(4)}-01`, 1));
    trades.push(t("2024-12-01", 1)); // 신고 중인 달 — 제외
    const v = volumeInfo(trades, months);
    expect(v.endYm).toBe("202410");
    expect(v.windows[0]).toMatchObject({ months: 3, count: 3 });
    expect(v.baseline).toBe(4);
    expect(v.signal).toBe("cliff");
    expect(v.monthly.at(-1)).toMatchObject({ month: "202412", count: 1, partial: true });
  });
  it("층 보정", () => {
    const trades = [t("2024-11-01", 100, 2), t("2024-11-02", 110, 15), t("2024-11-03", 120, 25), t("2024-11-04", 121, 30)];
    const f = floorPremium(trades, 85, "202412")!;
    expect(f.maxFloor).toBe(30);
    expect(f.low.median).toBe(100);
    expect(f.highVsLow).toBeCloseTo(0.21);
  });
  it("가성비 점수: 최소~최대 정규화, 빈 축 제외", () => {
    const s = valueScores([
      { id: "a", price: 5000, age: 5, volume: 10, size: null },
      { id: "b", price: 4000, age: 25, volume: 30, size: 1000 },
    ])!;
    expect(s.axes).toEqual(["price", "age", "volume"]);
    expect(s.skipped).toContain("size");
    expect(s.scores[0].byAxis).toEqual({ price: 0, age: 100, volume: 0 });
    expect(s.scores[1].total).toBe(67);
    expect(valueScores([{ id: "a", price: 1 }])).toBeNull();
  });
  it("예산: LTV·DSR·한도 중 작은 값", () => {
    const r = budget({ price: 100000, income: 10000, rate: 0.04, years: 30, ltv: 0.4, dsr: 0.4, cap: 60000 });
    expect(r.ltvLimit).toBe(40000);
    expect(r.binding).toBe("ltv");
    expect(r.equity).toBe(60000);
    const low = budget({ price: 100000, income: 3000, rate: 0.04, years: 30, ltv: 0.7, dsr: 0.4 });
    expect(low.binding).toBe("dsr");
    // 연 1,200만 상환 여력, 4%·30년 → 약 2.1억
    expect(low.dsrLimit).toBeGreaterThan(20800);
    expect(low.dsrLimit).toBeLessThan(21000);
  });
  it("취득세 추정", () => {
    expect(acquisitionTax(50000)).toBe(550);
    expect(acquisitionTax(150000)).toBe(4950);
    expect(acquisitionTax(75000)).toBe(Math.round(75000 * 0.02 * 1.1));
  });
  it("비교 문장", () => {
    const s = compareSentences([
      { id: "a", name: "헬리오시티", pyeongPrice: 8000, age: 8, volume12: 300, yoy: 0.1, recovery: 1.05, jeonseRatio: null, askingGap: null },
      { id: "b", name: "잠실엘스", pyeongPrice: 9000, age: 18, volume12: 100, yoy: 0.02, recovery: 0.95, jeonseRatio: null, askingGap: null },
    ]);
    expect(s[0]).toBe("잠실엘스는 헬리오시티보다 평당 1,000만원 비싸요 (13% 높음).");
    expect(s[1]).toBe("헬리오시티는 잠실엘스보다 10년 더 새 아파트예요.");
    expect(s.join(" ")).toContain("헬리오시티(300건)");
  });
});

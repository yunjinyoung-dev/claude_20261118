import { describe, expect, it } from "vitest";
import { finderQueryString, parseFinderQuery, pyeongType, runFinder, type FinderQuery, type FinderRow } from "./finder";

const area = (exclusive: number, median: number, count = 3, last = median) => ({ exclusive, median, count, last, lastDate: "2026-11-01" });
const rows: FinderRow[] = [
  { id: "A", name: "가단지", umdNm: "가동", lawdCd: "11500", buildYear: 2020, households: 1200, areas: [area(59.9, 80000), area(84.9, 120000)] },
  { id: "B", name: "나단지", umdNm: "나동", lawdCd: "11500", buildYear: 1995, households: 400, areas: [area(84.5, 95000, 1)] },
  { id: "C", name: "다단지", umdNm: "다동", lawdCd: "11710", buildYear: 2010, areas: [area(114, 210000)] },
];
const q = (p: Partial<FinderQuery> = {}): FinderQuery => ({ regions: [], price: [], pyeong: [], households: [], age: [], basis: "median", includeUnknownHouseholds: false, minDeals: 1, sort: "price_asc", ...p });

describe("조건 검색", () => {
  it("평형 추정", () => {
    expect(pyeongType(59.9)).toBe(24);
    expect(pyeongType(84.9)).toBe(34);
  });
  it("가격·평형은 같은 평형에서 함께 맞아야", () => {
    // 30평대 & 5~10억 → B(84㎡ 9.5억)만. A의 84㎡는 12억, 59㎡는 20평대
    expect(runFinder(rows, q({ pyeong: ["30"], price: ["5-10"] })).map((h) => h.id)).toEqual(["B"]);
    // 다중 선택은 또는
    expect(runFinder(rows, q({ pyeong: ["30"], price: ["5-10", "10-15"] })).map((h) => h.id)).toEqual(["B", "A"]);
  });
  it("지역·세대수·연식·거래수", () => {
    expect(runFinder(rows, q({ regions: ["11710"] })).map((h) => h.id)).toEqual(["C"]);
    expect(runFinder(rows, q({ households: ["1000-2000"] })).map((h) => h.id)).toEqual(["A"]);
    expect(runFinder(rows, q({ households: ["1000-2000"], includeUnknownHouseholds: true })).map((h) => h.id)).toEqual(["A", "C"]);
    expect(runFinder(rows, q({ age: ["0-5", "6-10"] }), 2026).map((h) => h.id)).toEqual(["A"]);
    expect(runFinder(rows, q({ minDeals: 2 })).map((h) => h.id)).toEqual(["A", "C"]);
  });
  it("정렬과 URL", () => {
    expect(runFinder(rows, q({ sort: "price_desc" })).map((h) => h.id)).toEqual(["C", "A", "B"]);
    expect(runFinder(rows, q({ sort: "households" })).map((h) => h.id)).toEqual(["A", "B", "C"]);
    const s = finderQueryString(q({ regions: ["11500"], price: ["5-10"], sort: "newest", minDeals: 2 }));
    expect(parseFinderQuery(new URLSearchParams(s))).toEqual(q({ regions: ["11500"], price: ["5-10"], sort: "newest", minDeals: 2 }));
  });
});

import { describe, expect, it } from "vitest";
import { filterMoves, parseHh, parsePy, toggleHh, togglePy } from "./moves-filter";
import { packMoves, unpackMoves, type MovesData } from "./moves-wire";

describe("평형 고르기", () => {
  it("주소에 없으면 20·30평대, all이면 전체", () => {
    expect(parsePy(null)).toEqual(["20", "30"]);
    expect(parsePy("all")).toEqual([]);
    expect(parsePy("40")).toEqual(["40"]);
    expect(parsePy("엉뚱")).toEqual(["20", "30"]);
  });
  it("기본값에서 더하고 빼기", () => {
    expect(togglePy(null, "40")).toBe("20,30,40");
    expect(togglePy(null, "20")).toBe("30");
    expect(togglePy("30", "20")).toBeNull();
    expect(togglePy("30", "30")).toBe("all");
    expect(togglePy("all", "20")).toBe("20");
    expect(togglePy("20", null)).toBe("all");
  });
});

describe("세대수 고르기", () => {
  it("'이상'은 하나만, '300 미만'과는 함께", () => {
    expect(toggleHh(null, "300")).toBe("300");
    expect(toggleHh("300", "1000")).toBe("1000");
    expect(toggleHh("500", "lt300")).toBe("lt300,500");
    expect(toggleHh("lt300", "300")).toBeNull();
    expect(toggleHh("500", "500")).toBeNull();
    expect(toggleHh("lt300,500", null)).toBeNull();
  });
  it("예전 주소 값은 무시", () => {
    expect(parseHh("500-1000")).toEqual([]);
    expect(parseHh("300,1000")).toEqual(["300"]);
  });
  it("경계값과 세대수를 모르는 단지", () => {
    const m = [299, 300, 499, 500, 1000, undefined].map((households) => ({ exclusiveArea: 84.9, households }));
    const got = (hh: string[]) => filterMoves(m, [], hh).map((x) => x.households);
    expect(got([])).toHaveLength(6);
    expect(got(["lt300"])).toEqual([299]);
    expect(got(["300"])).toEqual([300, 499, 500, 1000]);
    expect(got(["500"])).toEqual([500, 1000]);
    expect(got(["1000"])).toEqual([1000]);
    expect(got(["lt300", "1000"])).toEqual([299, 1000]);
  });
  it("평형", () => {
    const m = [{ exclusiveArea: 39 }, { exclusiveArea: 59.9 }, { exclusiveArea: 84.9 }, { exclusiveArea: 134 }];
    expect(filterMoves(m, ["20", "30"], []).map((x) => x.exclusiveArea)).toEqual([59.9, 84.9]);
  });
});

describe("전송 형식", () => {
  it("풀면 원래 값과 같다", () => {
    const d: MovesData = {
      from: "2026-12-01", to: "2026-12-19", days: 30, latest: "2026-12-19", area: "ic", warnings: [], updatedAt: "2026-12-20T00:00:00.000Z",
      districts: [{ lawdCd: "28185", count: 2, compared: 2, up: 1, down: 1, median: 0, name: "연수구", fullName: "연수구" }],
      moves: [
        { complexId: "28185-1", aptNm: "가", umdNm: "송도동", lawdCd: "28185", exclusiveArea: 84.97, floor: 3, price: 90000, date: "2026-12-19", prev: { price: 100000, date: "2026-11-02", floor: undefined }, ratio: 90000 / 100000 - 1, households: 1200 },
        { complexId: "28185-1", aptNm: "가", umdNm: "송도동", lawdCd: "28185", exclusiveArea: 59.9, floor: undefined, price: 70000, date: "2026-12-01", prev: { price: 60000, date: "2026-01-09", floor: 10 }, ratio: 70000 / 60000 - 1, households: 1200 },
      ],
    };
    const wire = packMoves(d);
    expect(wire.complexes).toHaveLength(1);
    expect(unpackMoves(JSON.parse(JSON.stringify(wire)))).toEqual(d);
  });
});

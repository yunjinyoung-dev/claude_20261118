import { describe, expect, it } from "vitest";
import data from "@/data/regions.json";
import { regionsForComplex } from "./legacy-regions";
import type { RegionEntry } from "./regions";

const R = data as RegionEntry[];
const of = (id: string, dong?: string) => regionsForComplex(id, (c) => R.find((r) => r.lawdCd === c), dong).map((r) => r.lawdCd);

describe("regionsForComplex", () => {
  it("지금 있는 코드는 그대로", () => expect(of("11680-1", "대치동")).toEqual(["11680"]));
  it("옛 코드는 법정동으로 새 구를 찾는다", () => {
    expect(of("41590-1498", "반송동")).toEqual(["41597"]);
    expect(of("41590-1", "향남읍 행정리")).toEqual(["41591"]);
    expect(of("28110-1", "운서동")).toEqual(["28155"]);
    expect(of("28260-1", "청라동")).toEqual(["28275"]);
    expect(of("28260-1", "당하동")).toEqual(["28290"]);
  });
  it("동을 모르면 후보 전체, 모르는 코드는 빈 목록", () => {
    expect(of("28260-1")).toEqual(["28275", "28290"]);
    expect(of("99999-1")).toEqual([]);
  });
});

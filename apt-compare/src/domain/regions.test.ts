import { describe, expect, it } from "vitest";
import data from "@/data/regions.json";
import { resolveQuery, type RegionEntry } from "./regions";

const R = data as RegionEntry[];
const codes = (q: string) => resolveQuery(q, R).regions.map((r) => r.lawdCd);

describe("resolveQuery", () => {
  it("구 이름 + 단지명", () => {
    const r = resolveQuery("마포 래미안", R);
    expect(r.regions.map((x) => x.lawdCd)).toEqual(["11440"]);
    expect(r.nameTokens).toEqual(["래미안"]);
  });
  it("같은 이름의 구는 모호함 → 시도로 좁힘", () => {
    expect(codes("강서").length).toBe(2);
    expect(codes("서울 강서")).toEqual(["11500"]);
    expect(codes("부산 강서구")).toEqual(["26440"]);
  });
  it("동 이름", () => {
    const r = resolveQuery("잠실 엘스", R);
    expect(r.regions.map((x) => x.lawdCd)).toEqual(["11710"]);
    expect(r.dong).toBe("잠실동");
    expect(r.nameTokens).toEqual(["엘스"]);
  });
  it("시 아래 구", () => {
    expect(codes("수원").length).toBe(4);
    expect(codes("수원 영통구")).toEqual(["41117"]);
  });
  it("지역 없음", () => {
    expect(codes("래미안")).toEqual([]);
  });
});

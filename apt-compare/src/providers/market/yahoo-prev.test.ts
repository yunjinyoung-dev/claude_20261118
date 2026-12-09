import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { prevDailyClose } from "./yahoo";

describe("prevDailyClose", () => {
  it("오늘 봉이 비어 있으면 현재가가 속한 날의 앞날 종가", () => {
    // VIX: 12-08 종가 21.83이 현재가, 12-09 봉은 아직 비어 있음
    const ts = [1, 2, 3, 4, 5];
    expect(prevDailyClose(ts, [18.46, 21.67, 23.26, 21.83, null], 4.5, 21.83)).toBe(23.26);
  });
  it("장중이면 오늘 봉 앞날 종가", () => {
    expect(prevDailyClose([1, 2, 3], [4.1, 4.2, 4.25], 3.2, 4.25)).toBe(4.2);
  });
  it("시각 정보가 없으면 현재가와 같은 마지막 값을 건너뛴다", () => {
    expect(prevDailyClose([], [4.1, 4.2], undefined, 4.2)).toBe(4.1);
  });
});

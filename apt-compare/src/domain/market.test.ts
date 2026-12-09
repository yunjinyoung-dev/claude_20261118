import { describe, expect, it } from "vitest";
import { marketOpen, signedChange } from "./market";

describe("signedChange", () => {
  it("하락 부호면 음수로", () => {
    expect(signedChange("5", "12.3", "0.47")).toEqual({ change: -12.3, rate: -0.47 });
    expect(signedChange("2", "-3", "1.2")).toEqual({ change: 3, rate: 1.2 });
    expect(signedChange("3", "0", "0")).toEqual({ change: 0, rate: 0 });
  });
});

describe("marketOpen", () => {
  it("국내 장중 / 미국 장중", () => {
    expect(marketOpen(new Date("2026-12-09T01:00:00Z"))).toEqual({ kr: true, us: false }); // KST 10:00 수
    expect(marketOpen(new Date("2026-12-09T15:00:00Z"))).toEqual({ kr: false, us: true }); // 뉴욕 10:00 수
    expect(marketOpen(new Date("2026-12-12T01:00:00Z"))).toEqual({ kr: false, us: false }); // 토요일
  });
});

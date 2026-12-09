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

import { refreshSeconds, sessionOpen, usExtendedHours } from "./market";
describe("장 운영 시간·휴장일·갱신 주기", () => {
  it("휴장일엔 정규장이 아니다", () => {
    expect(marketOpen(new Date("2026-12-25T01:00:00Z")).kr).toBe(false); // 성탄절 KST 10:00
    expect(marketOpen(new Date("2026-11-26T15:00:00Z")).us).toBe(false); // 추수감사절 뉴욕 10:00
  });
  it("선물·환율은 평일 거의 24시간, 주말엔 쉼", () => {
    expect(sessionOpen("futures", new Date("2026-12-09T07:00:00Z"))).toBe(true); // 뉴욕 02:00 수
    expect(sessionOpen("futures", new Date("2026-12-09T22:30:00Z"))).toBe(false); // 뉴욕 17:30 수 (휴식)
    expect(sessionOpen("fx", new Date("2026-12-12T15:00:00Z"))).toBe(false); // 토
    expect(sessionOpen("crypto", new Date("2026-12-12T15:00:00Z"))).toBe(true);
  });
  it("갱신 주기 15초 / 60초 / 5분", () => {
    expect(refreshSeconds(new Date("2026-12-09T01:00:00Z"))).toBe(15); // KST 10:00
    expect(refreshSeconds(new Date("2026-12-09T08:00:00Z"))).toBe(60); // KST 17:00 — 선물·환율
    expect(refreshSeconds(new Date("2026-12-12T15:00:00Z"))).toBe(300); // 토요일
  });
  it("미국 프리·애프터", () => {
    expect(usExtendedHours(new Date("2026-12-09T12:00:00Z"))).toBe(true); // 뉴욕 07:00
    expect(usExtendedHours(new Date("2026-12-09T15:00:00Z"))).toBe(false); // 정규장
  });
});

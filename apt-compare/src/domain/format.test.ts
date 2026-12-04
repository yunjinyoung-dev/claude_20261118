import { describe, expect, it } from "vitest";
import { formatManwon, timeAgo } from "./format";

describe("formatManwon", () => {
  it("억/만원 단위", () => {
    expect(formatManwon(123500)).toBe("12억 3,500만");
    expect(formatManwon(30000)).toBe("3억");
    expect(formatManwon(8500)).toBe("8,500만");
    expect(formatManwon(-2500)).toBe("-2,500만");
    expect(formatManwon(null)).toBe("-");
  });
});

describe("timeAgo", () => {
  it("상대 시간", () => {
    const now = new Date("2026-12-04T12:00:00+09:00");
    expect(timeAgo("2026-12-04T11:55:00+09:00", now)).toBe("5분 전");
    expect(timeAgo("2026-12-04T09:00:00+09:00", now)).toBe("3시간 전");
  });
});

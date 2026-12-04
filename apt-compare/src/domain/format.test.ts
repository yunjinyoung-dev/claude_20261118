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

import { parseKoreanPrice } from "./format";

describe("parseKoreanPrice", () => {
  it("여러 입력 형식", () => {
    expect(parseKoreanPrice("12억 3,000")).toBe(123000);
    expect(parseKoreanPrice("12억3000만")).toBe(123000);
    expect(parseKoreanPrice("12.3억")).toBe(123000);
    expect(parseKoreanPrice("9억")).toBe(90000);
    expect(parseKoreanPrice("85000")).toBe(85000);
    expect(parseKoreanPrice("8500만원")).toBe(8500);
    expect(parseKoreanPrice("abc")).toBeNull();
    expect(parseKoreanPrice("")).toBeNull();
  });
});

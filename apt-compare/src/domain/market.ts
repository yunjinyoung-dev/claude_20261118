/** 국내·해외 지수 (한국투자증권 KIS Open API) — 화면용 타입과 순수 함수 */

export type MarketKind = "kr" | "us" | "fx";

export interface IndexDef {
  key: string;
  label: string;
  kind: MarketKind;
  /** KIS 종목코드: 국내 업종코드(FHPUP02100000) / 해외지수·환율 코드(FHKST03030100) */
  code: string;
}

export const INDEXES: IndexDef[] = [
  { key: "kospi", label: "코스피", kind: "kr", code: "0001" },
  { key: "kosdaq", label: "코스닥", kind: "kr", code: "1001" },
  { key: "spx", label: "S&P500", kind: "us", code: "SPX" },
  { key: "nasdaq", label: "나스닥", kind: "us", code: "COMP" },
  { key: "dow", label: "다우", kind: "us", code: ".DJI" },
  { key: "usdkrw", label: "원/달러", kind: "fx", code: "FX@KRW" },
];

export interface IndexQuote {
  key: string;
  label: string;
  kind: MarketKind;
  /** 표시 단위: 지수 포인트 · 금리 % · 달러 · 원 (없으면 포인트) */
  unit?: "pt" | "%" | "$" | "원";
  /** 보조 설명 (예: "S&P500 추종 ETF") */
  note?: string;
  value: number;
  /** 전일 대비 (부호 포함) */
  change: number;
  /** 전일 대비율 % (부호 포함) */
  rate: number;
}

export interface MarketResponse {
  status: "ok" | "not_configured" | "error";
  message?: string;
  quotes: IndexQuote[];
  open: { kr: boolean; us: boolean };
  /** 데이터 출처 이름 (토스증권 / 한국투자증권) */
  source?: string;
  fetchedAt: string;
}

/** KIS 전일 대비 부호: 1 상한 · 2 상승 · 3 보합 · 4 하한 · 5 하락 */
export function signedChange(sign: string | undefined, change: string | undefined, rate: string | undefined) {
  const c = Math.abs(Number(change) || 0);
  const r = Math.abs(Number(rate) || 0);
  const dir = sign === "1" || sign === "2" ? 1 : sign === "4" || sign === "5" ? -1 : 0;
  return { change: dir * c, rate: dir * r };
}

function partsIn(tz: string, now: Date) {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: tz, weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  );
  return { wd: p.weekday as string, min: Number(p.hour) * 60 + Number(p.minute) };
}

/** 정규장 여부 (공휴일은 반영하지 않음): 국내 09:00~15:30 KST, 미국 09:30~16:00 뉴욕 시간 */
export function marketOpen(now = new Date()): { kr: boolean; us: boolean } {
  const kr = partsIn("Asia/Seoul", now);
  const us = partsIn("America/New_York", now);
  const weekday = (wd: string) => !["Sat", "Sun"].includes(wd);
  return {
    kr: weekday(kr.wd) && kr.min >= 9 * 60 && kr.min <= 15 * 60 + 30,
    us: weekday(us.wd) && us.min >= 9 * 60 + 30 && us.min <= 16 * 60,
  };
}

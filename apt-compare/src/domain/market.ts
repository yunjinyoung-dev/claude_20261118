/** 국내·해외 지수와 시장 지표 — 화면용 타입, 장 운영 시간·휴장일, 갱신 주기 (순수 함수) */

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
  /** 전일(직전 거래일) 종가 */
  prev?: number;
  /** 표시 소수 자릿수 */
  digits?: number;
  /** 묶음 (국내 · 미국 · 선물 · 아시아 · 금리 · 환율 · 원자재·코인) */
  group?: MarketGroup;
  /** 거래 시간대 */
  session?: Session;
  /** 지금 거래 중인지 (응답 때 계산) */
  live?: boolean;
  /** 오늘 흐름 (5분 간격 종가, 최대 ~80개) */
  spark?: number[];
}

export type MarketGroup = "kr" | "us" | "futures" | "asia" | "rates" | "fx" | "commodity";
export const GROUP_LABEL: Record<MarketGroup, string> = {
  kr: "국내",
  us: "미국",
  futures: "미국 지수 선물",
  asia: "아시아",
  rates: "금리",
  fx: "환율",
  commodity: "원자재 · 코인",
};

/**
 * 거래 시간대
 * - kr: 09:00~15:30 KST, us: 09:30~16:00 뉴욕 (정규장, 휴장일 제외)
 * - futures: CME 글로벡스 일~금 18:00~17:00 뉴욕 (평일 17~18시 휴식)
 * - fx: 일 17:00 ~ 금 17:00 뉴욕 연속
 * - jp 09:00~15:30 도쿄 · cn 09:30~15:00 상하이 · hk 09:30~16:00 홍콩 (점심 휴장·현지 공휴일은 반영 안 함)
 * - crypto: 항상
 */
export type Session = "kr" | "us" | "futures" | "fx" | "jp" | "cn" | "hk" | "crypto";

export interface MarketResponse {
  status: "ok" | "not_configured" | "error";
  message?: string;
  quotes: IndexQuote[];
  open: { kr: boolean; us: boolean };
  /** 다음 갱신까지 권장 초 (장중 15 · 선물/환율/코인만 거래 중 60 · 모두 쉼 300) */
  refreshSec?: number;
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
    new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" })
      .formatToParts(now)
      .map((x) => [x.type, x.value]),
  );
  return { wd: p.weekday as string, min: Number(p.hour) * 60 + Number(p.minute), date: `${p.year}-${p.month}-${p.day}` };
}

/**
 * 휴장일 (2026~2027). 한국거래소: 공휴일·대체공휴일·선거일·근로자의날·연말휴장(12/31).
 * 미국 NYSE: 공식 휴장일. 매년 초 거래소 공지로 다시 확인해 갱신할 것.
 */
export const KRX_HOLIDAYS = new Set([
  "2026-01-01", "2026-02-16", "2026-02-17", "2026-02-18", "2026-03-02", "2026-05-01", "2026-05-05", "2026-05-25", "2026-06-03",
  "2026-08-17", "2026-09-24", "2026-09-25", "2026-10-05", "2026-10-09", "2026-12-25", "2026-12-31",
  "2027-01-01", "2027-02-08", "2027-02-09", "2027-03-01", "2027-05-05", "2027-05-13", "2027-08-16", "2027-09-14", "2027-09-15",
  "2027-09-16", "2027-10-04", "2027-10-11", "2027-12-31",
]);
export const NYSE_HOLIDAYS = new Set([
  "2026-01-01", "2026-01-19", "2026-02-16", "2026-04-03", "2026-05-25", "2026-06-19", "2026-07-03", "2026-09-07", "2026-11-26", "2026-12-25",
  "2027-01-01", "2027-01-18", "2027-02-15", "2027-03-26", "2027-05-31", "2027-06-18", "2027-07-05", "2027-09-06", "2027-11-25", "2027-12-24",
]);

const WEEKEND = new Set(["Sat", "Sun"]);
const within = (min: number, from: number, to: number) => min >= from && min <= to;
const hm = (h: number, m = 0) => h * 60 + m;

export function sessionOpen(session: Session, now = new Date()): boolean {
  switch (session) {
    case "kr": {
      const t = partsIn("Asia/Seoul", now);
      return !WEEKEND.has(t.wd) && !KRX_HOLIDAYS.has(t.date) && within(t.min, hm(9), hm(15, 30));
    }
    case "us": {
      const t = partsIn("America/New_York", now);
      return !WEEKEND.has(t.wd) && !NYSE_HOLIDAYS.has(t.date) && within(t.min, hm(9, 30), hm(16));
    }
    case "futures": {
      const t = partsIn("America/New_York", now);
      if (t.wd === "Sat") return false;
      if (t.wd === "Sun") return t.min >= hm(18);
      if (t.wd === "Fri") return t.min < hm(17);
      return t.min < hm(17) || t.min >= hm(18);
    }
    case "fx": {
      const t = partsIn("America/New_York", now);
      if (t.wd === "Sat") return false;
      if (t.wd === "Sun") return t.min >= hm(17);
      if (t.wd === "Fri") return t.min < hm(17);
      return true;
    }
    case "jp": {
      const t = partsIn("Asia/Tokyo", now);
      return !WEEKEND.has(t.wd) && within(t.min, hm(9), hm(15, 30));
    }
    case "cn": {
      const t = partsIn("Asia/Shanghai", now);
      return !WEEKEND.has(t.wd) && within(t.min, hm(9, 30), hm(15));
    }
    case "hk": {
      const t = partsIn("Asia/Hong_Kong", now);
      return !WEEKEND.has(t.wd) && within(t.min, hm(9, 30), hm(16));
    }
    case "crypto":
      return true;
  }
}

/** 정규장 여부 (휴장일 반영): 국내 09:00~15:30 KST, 미국 09:30~16:00 뉴욕 시간 */
export function marketOpen(now = new Date()): { kr: boolean; us: boolean } {
  return { kr: sessionOpen("kr", now), us: sessionOpen("us", now) };
}

/** 미국 프리(04:00~09:30)·애프터(16:00~20:00) 시간대인지 (뉴욕 시간, 평일·휴장일 제외) */
export function usExtendedHours(now = new Date()): boolean {
  const t = partsIn("America/New_York", now);
  if (WEEKEND.has(t.wd) || NYSE_HOLIDAYS.has(t.date)) return false;
  return (t.min >= hm(4) && t.min < hm(9, 30)) || (t.min > hm(16) && t.min < hm(20));
}

/**
 * 갱신 주기: 국내·미국 정규장 중 15초 / 그 밖에 선물·환율·아시아 증시가 거래 중이면 60초 / 모두 쉬면 5분.
 * (비트코인은 24시간이지만 혼자서 주기를 끌어올리지 않는다)
 */
export function refreshSeconds(now = new Date()): number {
  const m = marketOpen(now);
  if (m.kr || m.us) return 15;
  if ((["futures", "fx", "jp", "cn", "hk"] as Session[]).some((s) => sessionOpen(s, now))) return 60;
  return 300;
}

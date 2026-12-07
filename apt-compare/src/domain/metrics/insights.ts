/**
 * 5단계 인사이트 계산 (순수 함수). 금액은 만원, 비율은 0.12 = 12%.
 * 모든 지표는 해제 거래를 빼고 계산하며, 각 지표 옆 FORMULA 문자열을 화면 툴팁에 그대로 보여준다.
 */
import { jeonseOnly, median, validTrades } from "../aggregate";
import { addMonths, ymOf } from "../dates";
import { sqmToPyeong } from "../format";
import type { Listing, Manwon, RentDeal, TradeDeal, YearMonth } from "../types";
import { floorMedians } from "./floor";

const inArea = (areaKey?: number) => (d: { areaKey: number }) => areaKey == null || d.areaKey === areaKey;
const between = (from: YearMonth, to: YearMonth) => (d: { date: string }) => {
  const ym = ymOf(d.date);
  return ym >= from && ym <= to;
};

/* ───────────── 1. 호가 괴리율 ───────────── */

export const ASKING_GAP_FORMULA =
  "호가 괴리율 = (입력·붙여넣은 매매 호가 중 최저가 − 기준 실거래가) ÷ 기준 실거래가. 호가가 3건 이상이면 중간 호가 기준 괴리율도 함께 표시. 기준 실거래가 = 최근 3개월 매매 중위가 (없으면 가장 최근 거래 1건).";

export interface AskingGap {
  ask: Manwon;
  askListing: Listing;
  reference: Manwon;
  referenceLabel: string;
  ratio: number;
  amount: Manwon;
  listingCount: number;
  /** 호가가 3건 이상이면 중간 호가와 그 괴리율 (최저가는 급매·저층에 치우칠 수 있어서) */
  medianAsk?: Manwon;
  medianRatio?: number;
}

export function askingGap(
  trades: TradeDeal[],
  listings: Listing[],
  areaKey: number | undefined,
  currentYm: YearMonth,
): AskingGap | null {
  const asks = listings.filter((l) => l.kind === "trade" && (areaKey == null || l.areaKey === areaKey)).sort((a, b) => a.price - b.price);
  if (!asks.length) return null;
  const valid = validTrades(trades).filter(inArea(areaKey));
  const recent = valid.filter(between(addMonths(currentYm, -2), currentYm));
  let reference = median(recent.map((t) => t.price));
  let referenceLabel = `최근 3개월 중위가 (${recent.length}건)`;
  if (reference == null) {
    const last = [...valid].sort((a, b) => b.date.localeCompare(a.date))[0];
    if (!last) return null;
    reference = last.price;
    referenceLabel = `최근 거래 ${last.date.slice(2).replaceAll("-", ".")}`;
  }
  const ask = asks[0].price;
  const medianAsk = asks.length >= 3 ? median(asks.map((a) => a.price))! : undefined;
  return {
    ask,
    askListing: asks[0],
    reference,
    referenceLabel,
    ratio: (ask - reference) / reference,
    amount: ask - reference,
    listingCount: asks.length,
    medianAsk,
    medianRatio: medianAsk != null ? (medianAsk - reference) / reference : undefined,
  };
}

/* ───────────── 2. 전고점 대비 ───────────── */

export const PEAK_FORMULA =
  "전고점 = 불러온 기간 중 '3개월 이동 중위가'(그 달 포함 3개월 매매 중위가)의 최고치. 현재 = 최근 3개월 매매 중위가. 회복률 = 현재 ÷ 전고점. 한두 건의 특이 거래에 흔들리지 않도록 3개월 묶음으로 계산합니다.";

export interface PeakInfo {
  peak: Manwon;
  peakMonth: YearMonth;
  current: Manwon;
  /** 현재 ÷ 전고점 (1 = 전고점 회복) */
  recovery: number;
  /** 전고점 대비 변동 (현재 − 전고점) ÷ 전고점 */
  fromPeak: number;
  /** 전고점 이후 가장 낮았던 3개월 중위가 */
  trough: { value: Manwon; month: YearMonth } | null;
  /** 계산에 쓴 첫 달 */
  since: YearMonth;
}

export function peakInfo(trades: TradeDeal[], areaKey: number | undefined, months: YearMonth[]): PeakInfo | null {
  if (months.length < 3) return null;
  const valid = validTrades(trades).filter(inArea(areaKey));
  const byMonth = new Map<string, number[]>();
  for (const t of valid) {
    const ym = ymOf(t.date);
    byMonth.set(ym, [...(byMonth.get(ym) ?? []), t.price]);
  }
  const rolling = (i: number) => median(months.slice(Math.max(0, i - 2), i + 1).flatMap((m) => byMonth.get(m) ?? []));
  const points = months.map((m, i) => ({ month: m, value: i >= 2 ? rolling(i) : null }));
  const current = points[points.length - 1].value;
  if (current == null) return null;
  let peakIdx = -1;
  points.forEach((p, i) => {
    if (p.value != null && (peakIdx < 0 || p.value > points[peakIdx].value!)) peakIdx = i;
  });
  const peak = points[peakIdx];
  let trough: PeakInfo["trough"] = null;
  for (const p of points.slice(peakIdx + 1)) if (p.value != null && (!trough || p.value < trough.value)) trough = { value: p.value, month: p.month };
  return {
    peak: peak.value!,
    peakMonth: peak.month,
    current,
    recovery: current / peak.value!,
    fromPeak: (current - peak.value!) / peak.value!,
    trough,
    since: months[2],
  };
}

/* ───────────── 3. 전세가율·갭 ───────────── */

export const JEONSE_FORMULA =
  "전세가율 = 최근 6개월 전세 보증금 중위가 ÷ 최근 6개월 매매 중위가. 갭 = 매매 중위가 − 전세 중위가 (전세 끼고 살 때 필요한 돈). 월세·해제 거래 제외, 같은 평형 기준.";

export interface JeonseInfo {
  trade: Manwon;
  jeonse: Manwon;
  ratio: number;
  gap: Manwon;
  tradeCount: number;
  jeonseCount: number;
}

export function jeonseInfo(trades: TradeDeal[], rents: RentDeal[], areaKey: number | undefined, currentYm: YearMonth): JeonseInfo | null {
  const win = between(addMonths(currentYm, -5), currentYm);
  const t = validTrades(trades).filter(inArea(areaKey)).filter(win);
  const j = jeonseOnly(rents).filter(inArea(areaKey)).filter(win);
  const trade = median(t.map((d) => d.price));
  const jeonse = median(j.map((d) => d.deposit));
  if (trade == null || jeonse == null) return null;
  return { trade, jeonse, ratio: jeonse / trade, gap: trade - jeonse, tradeCount: t.length, jeonseCount: j.length };
}

/* ───────────── 4. 거래량 추세 ───────────── */

export const VOLUME_FORMULA =
  "실거래는 계약 후 30일 안에 신고되므로 이번 달·지난달은 아직 덜 집계돼 제외합니다. 그 전달까지 최근 3·6·12개월의 월평균 매매 건수를 비교하고, 기준(직전 12개월 월평균, 없으면 최근 12개월)보다 3개월 월평균이 50% 이하로 줄면 '거래 절벽', 50% 이상 늘면 '거래 증가'로 표시합니다. 단지 전체(모든 평형) 기준.";

export type VolumeSignal = "cliff" | "down" | "flat" | "up" | "surge" | "none";
export const VOLUME_SIGNAL_LABEL: Record<VolumeSignal, string> = {
  cliff: "거래 절벽",
  down: "거래 감소",
  flat: "보합",
  up: "거래 증가",
  surge: "거래 급증",
  none: "거래 드묾",
};

export interface VolumeInfo {
  /** 집계 마지막 달 (신고 완료 기준) */
  endYm: YearMonth;
  windows: { months: 3 | 6 | 12; count: number; perMonth: number }[];
  /** 기준 월평균 (직전 12개월, 없으면 최근 12개월) */
  baseline: number;
  baselineLabel: string;
  /** 3개월 월평균 ÷ 기준 − 1 */
  change: number | null;
  signal: VolumeSignal;
  /** 최근 12개월 + 신고 중인 2개월 월별 건수 (막대용) */
  monthly: { month: YearMonth; count: number; partial: boolean }[];
}

export function volumeInfo(trades: TradeDeal[], months: YearMonth[]): VolumeInfo {
  const current = months[months.length - 1];
  const endYm = addMonths(current, -2);
  const valid = validTrades(trades);
  const countIn = (from: YearMonth, to: YearMonth) => valid.filter(between(from, to)).length;
  const windows = ([3, 6, 12] as const).map((n) => {
    const count = countIn(addMonths(endYm, -(n - 1)), endYm);
    return { months: n, count, perMonth: count / n };
  });
  const hasPriorYear = months[0] <= addMonths(endYm, -23);
  const baseline = hasPriorYear ? countIn(addMonths(endYm, -23), addMonths(endYm, -12)) / 12 : windows[2].perMonth;
  const baselineLabel = hasPriorYear ? "직전 12개월 월평균" : "최근 12개월 월평균";
  const recent = windows[0].perMonth;
  const change = baseline > 0 ? recent / baseline - 1 : null;
  let signal: VolumeSignal;
  if (baseline < 0.25 && recent < 0.34) signal = "none";
  else if (change == null) signal = recent > 0 ? "surge" : "none";
  else if (change <= -0.5) signal = "cliff";
  else if (change <= -0.2) signal = "down";
  else if (change < 0.2) signal = "flat";
  else if (change < 0.5) signal = "up";
  else signal = "surge";
  const monthly = Array.from({ length: 14 }, (_, i) => addMonths(current, i - 13)).map((m) => ({
    month: m,
    count: valid.filter((t) => ymOf(t.date) === m).length,
    partial: m > endYm,
  }));
  return { endYm, windows, baseline, baselineLabel, change, signal, monthly };
}

/* ───────────── 5. 층 보정 ───────────── */

export interface FloorPremium {
  months: number;
  maxFloor: number;
  low: { median: Manwon | null; count: number };
  mid: { median: Manwon | null; count: number };
  high: { median: Manwon | null; count: number };
  /** 중층 대비 고층·저층 (중층이 없으면 null) */
  highVsMid: number | null;
  lowVsMid: number | null;
  /** 고층 − 저층 ÷ 저층 */
  highVsLow: number | null;
}

/** 최근 12개월에 구간이 비면 24 → 36개월로 넓혀 본다 */
export function floorPremium(trades: TradeDeal[], areaKey: number | undefined, currentYm: YearMonth): FloorPremium | null {
  for (const n of [12, 24, 36]) {
    const fm = floorMedians(trades, areaKey, addMonths(currentYm, -(n - 1)));
    const { low, mid, high } = fm.bands;
    const filled = [low, mid, high].filter((b) => b.median != null).length;
    if (filled === 3 || (n === 36 && filled >= 2)) {
      const r = (a: number | null, b: number | null) => (a != null && b != null ? (a - b) / b : null);
      return {
        months: n,
        maxFloor: fm.maxFloor,
        low,
        mid,
        high,
        highVsMid: r(high.median, mid.median),
        lowVsMid: r(low.median, mid.median),
        highVsLow: r(high.median, low.median),
      };
    }
  }
  return null;
}

/* ───────────── 6. 가성비 점수 ───────────── */

export type ScoreAxis = "price" | "age" | "volume" | "size" | "jeonse";
export const SCORE_AXES: { key: ScoreAxis; label: string; better: "low" | "high"; desc: string }[] = [
  { key: "price", label: "가격", better: "low", desc: "평당가(전용, 최근 12개월 중위) — 낮을수록 높은 점수" },
  { key: "age", label: "신축", better: "low", desc: "연식 — 새 아파트일수록 높은 점수" },
  { key: "volume", label: "환금성", better: "high", desc: "최근 12개월 매매 건수(단지 전체) — 많을수록 사고팔기 쉬움" },
  { key: "size", label: "단지 규모", better: "high", desc: "세대수(직접 입력) — 클수록 높은 점수" },
  { key: "jeonse", label: "전세가율", better: "high", desc: "전세가율 — 높을수록 실수요가 받쳐 준다고 봄" },
];

export const VALUE_SCORE_FORMULA =
  "축마다 비교 중인 단지들 사이에서 최소~최대를 0~100점으로 맞춥니다 (점수 = (값 − 최솟값) ÷ (최댓값 − 최솟값) × 100, 낮을수록 좋은 축은 뒤집음). 값이 모두 같으면 50점. 한 단지라도 값이 없는 축은 빼고, 남은 축의 단순 평균이 가성비 점수입니다. 상대 비교라 단지를 바꾸면 점수도 바뀝니다.";

export type ScoreInput = { id: string } & Partial<Record<ScoreAxis, number | null>>;

export interface ValueScores {
  axes: ScoreAxis[];
  /** 데이터가 모자라 뺀 축 */
  skipped: ScoreAxis[];
  scores: { id: string; byAxis: Partial<Record<ScoreAxis, number>>; total: number }[];
}

export function valueScores(inputs: ScoreInput[]): ValueScores | null {
  if (inputs.length < 2) return null;
  const axes: ScoreAxis[] = [];
  const skipped: ScoreAxis[] = [];
  for (const a of SCORE_AXES) (inputs.every((i) => i[a.key] != null && Number.isFinite(i[a.key]!)) ? axes : skipped).push(a.key);
  if (!axes.length) return null;
  const scores = inputs.map((i) => ({ id: i.id, byAxis: {} as Partial<Record<ScoreAxis, number>>, total: 0 }));
  for (const key of axes) {
    const better = SCORE_AXES.find((a) => a.key === key)!.better;
    const vals = inputs.map((i) => i[key]!);
    const min = Math.min(...vals);
    const max = Math.max(...vals);
    vals.forEach((v, idx) => {
      let s = max === min ? 50 : ((v - min) / (max - min)) * 100;
      if (better === "low" && max !== min) s = 100 - s;
      scores[idx].byAxis[key] = Math.round(s);
    });
  }
  for (const s of scores) s.total = Math.round(axes.reduce((sum, k) => sum + s.byAxis[k]!, 0) / axes.length);
  return { axes, skipped, scores };
}

/** 최근 12개월 평당가 중위 (전용 기준) */
export function pyeongPriceMedian(trades: TradeDeal[], areaKey: number | undefined, currentYm: YearMonth): Manwon | null {
  const t = validTrades(trades).filter(inArea(areaKey)).filter(between(addMonths(currentYm, -11), currentYm));
  const v = median(t.map((d) => d.price / sqmToPyeong(d.exclusiveArea)));
  return v == null ? null : Math.round(v);
}

/* ───────────── 7. 예산 → 필요 자기자본 ───────────── */

export interface BudgetInput {
  price: Manwon;
  /** 연소득 (만원) */
  income: Manwon;
  /** 기존 대출 연간 원리금 (만원) */
  otherDebtPayment?: Manwon;
  /** 연 금리 (0.04 = 4%) */
  rate: number;
  /** DSR 계산용 가산 금리 (스트레스 DSR), 0.015 = 1.5%p */
  stressRate?: number;
  years: number;
  ltv: number;
  dsr: number;
  /** 주담대 최대 한도 (만원). 없으면 제한 없음 */
  cap?: Manwon | null;
}

export interface BudgetResult {
  ltvLimit: Manwon;
  dsrLimit: Manwon;
  cap: Manwon | null;
  loan: Manwon;
  /** 대출을 묶은 조건 */
  binding: "ltv" | "dsr" | "cap";
  equity: Manwon;
  acquisitionTax: Manwon;
  totalCash: Manwon;
  monthlyPayment: Manwon;
}

/** 원리금균등: 월 상환액 → 대출 원금 */
const principalFor = (monthly: number, annualRate: number, years: number) => {
  const n = years * 12;
  const r = annualRate / 12;
  return r === 0 ? monthly * n : (monthly * (1 - Math.pow(1 + r, -n))) / r;
};
/** 원리금균등: 대출 원금 → 월 상환액 */
export const monthlyPaymentFor = (principal: number, annualRate: number, years: number) => {
  const n = years * 12;
  const r = annualRate / 12;
  return r === 0 ? principal / n : (principal * r) / (1 - Math.pow(1 + r, -n));
};

/**
 * 1주택 취득세 추정 (지방교육세 포함, 농어촌특별세 제외).
 * 6억 이하 1%, 6~9억 (가격(억)×2/3 − 3)%, 9억 초과 3%. 지방교육세 = 취득세의 10%.
 */
export function acquisitionTax(price: Manwon): Manwon {
  const eok = price / 10000;
  const rate = eok <= 6 ? 0.01 : eok <= 9 ? (eok * (2 / 3) - 3) / 100 : 0.03;
  return Math.round(price * rate * 1.1);
}

export const BUDGET_FORMULA =
  "대출 가능액 = min(집값 × LTV, DSR 한도, 주담대 최대한도). DSR 한도 = (연소득 × DSR − 기존 대출 연 원리금)을 (금리 + 스트레스 가산금리)로 원리금균등 상환할 때 빌릴 수 있는 원금. 필요 자기자본 = 집값 − 대출. 취득세는 1주택 기준 추정(지방교육세 포함, 농특세·중개보수·등기비 별도). 실제 한도는 은행·소득 증빙·정책에 따라 다릅니다.";

export function budget(input: BudgetInput): BudgetResult {
  const ltvLimit = Math.max(0, Math.floor(input.price * input.ltv));
  const yearlyRoom = Math.max(0, input.income * input.dsr - (input.otherDebtPayment ?? 0));
  const dsrLimit = Math.max(0, Math.floor(principalFor(yearlyRoom / 12, input.rate + (input.stressRate ?? 0), input.years)));
  const cap = input.cap && input.cap > 0 ? input.cap : null;
  const candidates: [BudgetResult["binding"], number][] = [
    ["ltv", ltvLimit],
    ["dsr", dsrLimit],
    ...(cap != null ? ([["cap", cap]] as [BudgetResult["binding"], number][]) : []),
  ];
  const [binding, loan] = candidates.reduce((a, b) => (b[1] < a[1] ? b : a));
  const tax = acquisitionTax(input.price);
  const equity = input.price - loan;
  return {
    ltvLimit,
    dsrLimit,
    cap,
    loan,
    binding,
    equity,
    acquisitionTax: tax,
    totalCash: equity + tax,
    monthlyPayment: Math.round(monthlyPaymentFor(loan, input.rate, input.years)),
  };
}

/** 수도권·규제지역 주담대 최대한도 (2025.10 대책 기준, 참고용): 시가 15억 이하 6억 / 25억 이하 4억 / 초과 2억 */
export function regulatedCap(price: Manwon): Manwon {
  return price <= 150000 ? 60000 : price <= 250000 ? 40000 : 20000;
}

/* ───────────── 8. 비교 문장 ───────────── */

export interface SentenceInput {
  id: string;
  name: string;
  pyeongPrice: Manwon | null;
  age: number | null;
  volume12: number | null;
  yoy: number | null;
  recovery: number | null;
  jeonseRatio: number | null;
  askingGap: number | null;
}

const pct = (r: number) => `${Math.round(Math.abs(r) * 100)}%`;
const manShort = (v: number) => {
  const a = Math.round(Math.abs(v));
  return a >= 10000 ? `${(a / 10000).toFixed(a % 10000 ? 1 : 0)}억` : `${a.toLocaleString("ko-KR")}만원`;
};
/** 받침 유무로 은/는 */
const eunNeun = (s: string) => {
  const c = s.charCodeAt(s.length - 1);
  if (c >= 0xac00 && c <= 0xd7a3) return (c - 0xac00) % 28 ? "은" : "는";
  return /[0-9]$/.test(s) ? ((s.at(-1) as string) in { "2": 1, "4": 1, "5": 1, "9": 1 } ? "는" : "은") : "는";
};
const topic = (s: string) => `${s}${eunNeun(s)}`;

function extremes<T extends SentenceInput>(items: T[], key: keyof SentenceInput) {
  const has = items.filter((i) => typeof i[key] === "number") as (T & Record<string, number>)[];
  if (has.length < 2) return null;
  const sorted = [...has].sort((a, b) => (a[key] as number) - (b[key] as number));
  return { min: sorted[0], max: sorted[sorted.length - 1], n: has.length };
}

/** 비교 중인 단지들의 차이를 한국어 문장으로. 의미 있는 차이만 골라 최대 6개 */
export function compareSentences(items: SentenceInput[]): string[] {
  const out: string[] = [];
  const price = extremes(items, "pyeongPrice");
  if (price && price.max.pyeongPrice! > price.min.pyeongPrice!) {
    const diff = price.max.pyeongPrice! - price.min.pyeongPrice!;
    const r = diff / price.min.pyeongPrice!;
    if (r >= 0.03)
      out.push(`${topic(price.max.name)} ${price.min.name}보다 평당 ${manShort(diff)} 비싸요 (${pct(r)} 높음).`);
  }
  const age = extremes(items, "age");
  if (age && age.max.age! - age.min.age! >= 3) out.push(`${topic(age.min.name)} ${age.max.name}보다 ${age.max.age! - age.min.age!}년 더 새 아파트예요.`);
  const vol = extremes(items, "volume12");
  if (vol && vol.max.volume12! >= Math.max(4, vol.min.volume12! * 2))
    out.push(`최근 1년 거래는 ${vol.max.name}(${vol.max.volume12}건)이 가장 활발하고 ${vol.min.name}(${vol.min.volume12}건)이 가장 적어요.`);
  const yoy = extremes(items, "yoy");
  if (yoy && yoy.max.yoy! - yoy.min.yoy! >= 0.03) {
    const desc = (r: number) => (r >= 0 ? `${pct(r)} 올랐고` : `${pct(r)} 내렸고`);
    out.push(`1년 전보다 ${topic(yoy.max.name)} ${desc(yoy.max.yoy!)} ${topic(yoy.min.name)} ${yoy.min.yoy! >= 0 ? `${pct(yoy.min.yoy!)} 올랐어요` : `${pct(yoy.min.yoy!)} 내렸어요`}.`);
  }
  const rec = extremes(items, "recovery");
  if (rec && rec.max.recovery! - rec.min.recovery! >= 0.03)
    out.push(`전고점 회복률은 ${rec.max.name} ${pct(rec.max.recovery!)}, ${rec.min.name} ${pct(rec.min.recovery!)}로 ${rec.min.name} 쪽이 아직 회복 여지가 커요.`);
  const js = extremes(items, "jeonseRatio");
  if (js && js.max.jeonseRatio! - js.min.jeonseRatio! >= 0.03)
    out.push(`전세가율은 ${topic(js.max.name)} ${pct(js.max.jeonseRatio!)}로 ${js.min.name}(${pct(js.min.jeonseRatio!)})보다 ${Math.round((js.max.jeonseRatio! - js.min.jeonseRatio!) * 100)}%p 높아요.`);
  const gap = extremes(items, "askingGap");
  if (gap && gap.max.askingGap! - gap.min.askingGap! >= 0.03)
    out.push(`호가는 ${topic(gap.min.name)} 실거래 대비 ${gap.min.askingGap! >= 0 ? `${pct(gap.min.askingGap!)} 높게` : `${pct(gap.min.askingGap!)} 낮게`}, ${topic(gap.max.name)} ${pct(gap.max.askingGap!)} 높게 나와 있어요.`);
  return out.slice(0, 6);
}

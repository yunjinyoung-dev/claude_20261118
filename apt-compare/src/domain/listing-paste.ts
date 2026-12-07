/**
 * 사용자가 부동산 매물 화면(네이버부동산 등)에서 직접 복사해 붙여넣은 글자 → 매물 목록.
 * 서버로 보내지 않고 브라우저에서만 처리한다 (자동 수집 아님).
 *
 * 인식하는 표기 (모바일·PC 화면 복사 기준):
 *   "헬리오시티 101동"            ← 가격 바로 앞 줄의 "○○동"
 *   "매매25억 5,000" / "매매 25억"   "전세 12억" / "월세 1억/300" / "월세5,000/250"
 *   "아파트 · 110A/84m², 15/35층, 남동향"   (공급/전용 면적, 층/전체층, 고/중/저층)
 *   "확인매물 24.12.01."
 */
import { median } from "./aggregate";
import { FLOOR_BAND_LABEL, floorBand, type FloorBand } from "./metrics/floor";
import type { AreaType, DealKind, Manwon } from "./types";

export interface ParsedListing {
  kind: DealKind;
  price: Manwon;
  monthlyRent?: Manwon;
  supplyArea?: number;
  exclusiveArea?: number;
  /** 단지의 평형 키 (가장 가까운 전용면적, 3㎡ 이내). 못 찾으면 undefined */
  areaKey?: number;
  floor?: number;
  totalFloors?: number;
  floorBand?: FloorBand;
  dong?: string;
  direction?: string;
  /** "확인매물" 날짜 YYYY-MM-DD */
  confirmedAt?: string;
}

export interface PasteResult {
  items: ParsedListing[];
  /** 같은 매물이 여러 중개사로 올라와 합친 수 */
  duplicates: number;
  /** 평형을 알 수 없어 뺀 수 */
  unknownArea: number;
}

const NUM = String.raw`\d{1,3}(?:,\d{3})+|\d+`;
// "25억 5,000" / "25억" / "9,500" — 줄바꿈은 넘지 않음
// 억 뒤 숫자가 "110A/84m²" 같은 면적이면 가격으로 잡지 않음
const PRICE = String.raw`(?:(?:${NUM})[ \t]*억(?:[ \t]*(?:${NUM})(?![\d,]*[A-Za-z]{0,2}[ \t]*\/))?|(?:${NUM}))`;
const PRICE_RE = new RegExp(String.raw`(매매|전세|월세)[ \t]*(${PRICE})(?:[ \t]*\/[ \t]*(${NUM}))?`, "g");

const toManwon = (s: string): number | null => {
  const t = s.replace(/[,\s]/g, "");
  const m = t.match(/^(?:(\d+)억)?(\d+)?$/);
  if (!m || (!m[1] && !m[2])) return null;
  return (m[1] ? Number(m[1]) * 10000 : 0) + (m[2] ? Number(m[2]) : 0);
};

const KIND: Record<string, DealKind> = { 매매: "trade", 전세: "jeonse", 월세: "monthly" };

function nearestAreaKey(exclusive: number, areas: AreaType[]): number | undefined {
  let best: AreaType | undefined;
  for (const a of areas) if (!best || Math.abs(a.exclusiveArea - exclusive) < Math.abs(best.exclusiveArea - exclusive)) best = a;
  return best && Math.abs(best.exclusiveArea - exclusive) <= 3 ? best.key : undefined;
}

export function parseListingPaste(raw: string, areas: AreaType[]): PasteResult {
  const text = raw.replace(/ /g, " ").replace(/㎡|m2(?![0-9])/g, "m²").replace(/\r\n?/g, "\n");
  const matches = [...text.matchAll(PRICE_RE)];
  const items: ParsedListing[] = [];
  let unknownArea = 0;

  matches.forEach((m, i) => {
    const start = m.index!;
    const end = start + m[0].length;
    const next = i + 1 < matches.length ? matches[i + 1].index! : text.length;
    const detail = text.slice(end, Math.min(next, end + 400));
    // 가격 앞 줄(같은 줄 앞부분 포함)에서 동 번호
    const before = text.slice(Math.max(0, start - 120), start).split("\n").slice(-2).join(" ");

    const kind = KIND[m[1]];
    const price = toManwon(m[2]);
    if (price == null || price <= 0) return;
    const rent = m[3] ? toManwon(m[3]) ?? undefined : undefined;
    // 월세가 아닌데 "/숫자"가 붙으면 면적 표기를 잘못 잡은 것 → 무시
    const item: ParsedListing = { kind, price, monthlyRent: kind === "monthly" ? rent : undefined };
    if (kind === "monthly" && !item.monthlyRent) return;

    const area = detail.match(/(\d+(?:\.\d+)?)[A-Za-z]{0,2}[ \t]*\/[ \t]*(\d+(?:\.\d+)?)[ \t]*m²/) ?? null;
    if (area) {
      item.supplyArea = Number(area[1]);
      item.exclusiveArea = Number(area[2]);
    } else {
      const one = detail.match(/(\d+(?:\.\d+)?)[ \t]*m²/);
      if (one) item.exclusiveArea = Number(one[1]);
    }
    if (item.exclusiveArea) item.areaKey = nearestAreaKey(item.exclusiveArea, areas);
    // 전용으로 못 맞추면 공급면적이 전용인 경우(표기 순서가 반대)도 시도
    if (item.areaKey == null && item.supplyArea) item.areaKey = nearestAreaKey(item.supplyArea, areas);

    const fl = detail.match(/(\d+|고|중|저)[ \t]*\/[ \t]*(\d+)[ \t]*층/);
    if (fl) {
      item.totalFloors = Number(fl[2]);
      if (/^\d+$/.test(fl[1])) {
        item.floor = Number(fl[1]);
        item.floorBand = floorBand(item.floor, item.totalFloors);
      } else item.floorBand = ({ 고: "high", 중: "mid", 저: "low" } as const)[fl[1] as "고" | "중" | "저"];
    }
    const dir = detail.match(/(남동|남서|북동|북서|남|북|동|서)향/);
    if (dir) item.direction = `${dir[1]}향`;
    const dong = before.match(/(\d{1,4}|[A-Z가-힣]\d{0,3})동(?![가-힣])/g)?.pop();
    if (dong) item.dong = dong;
    const d = detail.match(/확인(?:매물)?[ \t]*(\d{2})\.(\d{1,2})\.(\d{1,2})/);
    if (d) item.confirmedAt = `20${d[1]}-${d[2].padStart(2, "0")}-${d[3].padStart(2, "0")}`;

    if (item.areaKey == null) {
      unknownArea++;
      return;
    }
    items.push(item);
  });

  // 같은 매물(유형·가격·평형·층·동)이 여러 중개사로 올라온 것 합치기
  const seen = new Set<string>();
  const unique = items.filter((x) => {
    const k = [x.kind, x.price, x.monthlyRent, x.areaKey, x.floor ?? x.floorBand, x.dong].join("|");
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
  return { items: unique, duplicates: items.length - unique.length, unknownArea };
}

/* ───────────── 요약 ───────────── */

export interface ListingStats {
  count: number;
  min: Manwon;
  median: Manwon;
  max: Manwon;
}

const stats = (prices: number[]): ListingStats | null =>
  prices.length ? { count: prices.length, min: Math.min(...prices), median: median(prices)!, max: Math.max(...prices) } : null;

export interface ListingSummary {
  trade: ListingStats | null;
  jeonse: ListingStats | null;
  monthly: { count: number; minDeposit: Manwon; medianRent: Manwon } | null;
  /** 매매 호가 층별 중간값 */
  tradeByFloor: { band: FloorBand; label: string; stats: ListingStats }[];
}

/** 한 평형의 매물 요약 */
export function summarizeListings(
  list: { kind: DealKind; price: Manwon; monthlyRent?: Manwon; floor?: number; floorBand?: FloorBand; totalFloors?: number }[],
  maxFloor?: number,
): ListingSummary {
  const trade = list.filter((l) => l.kind === "trade");
  const monthly = list.filter((l) => l.kind === "monthly");
  const bandOf = (l: (typeof list)[number]) =>
    l.floorBand ?? (l.floor != null && (l.totalFloors ?? maxFloor) ? floorBand(l.floor, (l.totalFloors ?? maxFloor)!) : undefined);
  const tradeByFloor = (["low", "mid", "high"] as FloorBand[])
    .map((band) => ({ band, label: FLOOR_BAND_LABEL[band], stats: stats(trade.filter((l) => bandOf(l) === band).map((l) => l.price)) }))
    .filter((x): x is { band: FloorBand; label: string; stats: ListingStats } => x.stats != null);
  return {
    trade: stats(trade.map((l) => l.price)),
    jeonse: stats(list.filter((l) => l.kind === "jeonse").map((l) => l.price)),
    monthly: monthly.length
      ? { count: monthly.length, minDeposit: Math.min(...monthly.map((l) => l.price)), medianRent: median(monthly.map((l) => l.monthlyRent ?? 0))! }
      : null,
    tradeByFloor,
  };
}

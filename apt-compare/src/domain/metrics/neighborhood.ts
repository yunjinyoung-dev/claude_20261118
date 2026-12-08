/**
 * 동네 비교: 같은 시군구 실거래(상세 조회 때 이미 받아 둔 지역 전체 거래)로
 *  - 같은 동·같은 구에서 평당가 순위
 *  - 비슷한 단지 추천
 *  - 신고가·신저가
 *  - 세대당 대지지분
 */
import { median } from "../aggregate";
import { sqmToPyeong } from "../format";
import type { ISODate, Manwon, TradeDeal } from "../types";

/** 전용면적 구간 */
export type AreaBand = "s" | "m" | "l" | "xl";
export const AREA_BAND_LABEL: Record<AreaBand, string> = { s: "60㎡ 이하", m: "60~85㎡", l: "85~135㎡", xl: "135㎡ 초과" };
export const areaBand = (exclusive: number): AreaBand => (exclusive <= 60 ? "s" : exclusive <= 85 ? "m" : exclusive <= 135 ? "l" : "xl");

export interface PeerBand {
  /** 전용 3.3㎡당 중위 (만원) */
  pyeong: Manwon;
  /** 거래가 중위 */
  price: Manwon;
  count: number;
}

export interface Peer {
  id: string;
  name: string;
  umdNm: string;
  buildYear?: number;
  bands: Partial<Record<AreaBand, PeerBand>>;
}

/** 지역 전체 매매(최근 12개월, 해제 제외) → 단지별·면적구간별 중위값 */
export function buildPeers(
  rows: (TradeDeal & { aptNm: string; umdNm: string; buildYear?: number })[],
  fromDate: ISODate,
): Peer[] {
  const byId = new Map<string, { peer: Peer; prices: Map<AreaBand, { pyeong: number[]; price: number[] }> }>();
  for (const t of rows) {
    if (t.canceled || t.date < fromDate) continue;
    let e = byId.get(t.complexId);
    if (!e) {
      e = { peer: { id: t.complexId, name: t.aptNm, umdNm: t.umdNm, buildYear: t.buildYear, bands: {} }, prices: new Map() };
      byId.set(t.complexId, e);
    }
    const b = areaBand(t.exclusiveArea);
    const p = e.prices.get(b) ?? { pyeong: [], price: [] };
    p.pyeong.push(t.price / sqmToPyeong(t.exclusiveArea));
    p.price.push(t.price);
    e.prices.set(b, p);
  }
  return [...byId.values()].map(({ peer, prices }) => {
    for (const [b, p] of prices) peer.bands[b] = { pyeong: Math.round(median(p.pyeong)!), price: Math.round(median(p.price)!), count: p.price.length };
    return peer;
  });
}

export const NEIGHBORHOOD_FORMULA =
  "같은 구(시군구) 최근 12개월 매매(해제 제외)에서 단지별로 같은 전용면적 구간의 전용 3.3㎡당 가격 중위값을 구해 비싼 순으로 매긴 순위. 거래 2건 이상인 단지만 셉니다.";

export interface RankInfo {
  rank: number;
  total: number;
  /** 비교 대상 단지들의 평당가 중위 */
  median: Manwon;
  self: Manwon;
  /** 1위 = 0, 꼴찌 = 1 */
  percentile: number;
}

/** 평당가 순위 (비싼 순 1위). 대상 단지는 거래 2건 이상 */
export function rankByPyeong(peers: Peer[], selfId: string, band: AreaBand, dong?: string): RankInfo | null {
  const pool = peers.filter((p) => (p.bands[band]?.count ?? 0) >= 2 && (!dong || p.umdNm === dong));
  const self = pool.find((p) => p.id === selfId);
  if (!self || pool.length < 2) return null;
  const sorted = [...pool].sort((a, b) => b.bands[band]!.pyeong - a.bands[band]!.pyeong);
  const rank = sorted.findIndex((p) => p.id === selfId) + 1;
  return {
    rank,
    total: sorted.length,
    median: Math.round(median(sorted.map((p) => p.bands[band]!.pyeong))!),
    self: self.bands[band]!.pyeong,
    percentile: (rank - 1) / (sorted.length - 1),
  };
}

export const SIMILAR_FORMULA =
  "같은 구에서 같은 전용면적 구간, 평당가 ±20% 이내인 단지를 평당가 차이 + 연식 차이(10년 = 평당가 5%p) 순으로 골랐습니다. 같은 동이면 조금 앞에 둡니다. 최근 12개월 거래 2건 이상.";

export interface SimilarComplex {
  peer: Peer;
  band: PeerBand;
  /** 평당가 차이 (상대 / 이 단지 − 1) */
  pyeongDiff: number;
  ageDiff?: number;
  sameDong: boolean;
}

export function similarComplexes(peers: Peer[], selfId: string, band: AreaBand, limit = 5): SimilarComplex[] {
  const self = peers.find((p) => p.id === selfId);
  const mine = self?.bands[band];
  if (!self || !mine) return [];
  return peers
    .filter((p) => p.id !== selfId && (p.bands[band]?.count ?? 0) >= 2)
    .map((p) => {
      const b = p.bands[band]!;
      const pyeongDiff = b.pyeong / mine.pyeong - 1;
      const ageDiff = p.buildYear && self.buildYear ? p.buildYear - self.buildYear : undefined;
      return { peer: p, band: b, pyeongDiff, ageDiff, sameDong: p.umdNm === self.umdNm };
    })
    .filter((s) => Math.abs(s.pyeongDiff) <= 0.2)
    .map((s) => ({ s, score: Math.abs(s.pyeongDiff) + (s.ageDiff != null ? Math.abs(s.ageDiff) * 0.005 : 0.05) - (s.sameDong ? 0.03 : 0) }))
    .sort((a, b) => a.score - b.score)
    .slice(0, limit)
    .map((x) => x.s);
}

/* ───────────── 신고가·신저가 ───────────── */

export interface RecordInfo {
  kind: "high" | "low";
  /** 이전 최고(신고가) / 최저(신저가) */
  previous: Manwon;
  previousDate: ISODate;
  latest: TradeDeal;
  /** 비교한 기간 (가장 오래된 거래일) */
  since: ISODate;
  priorCount: number;
}

export const RECORD_FORMULA =
  "선택 평형의 가장 최근 매매(해제 제외)가 불러온 기간 안의 그 이전 모든 거래보다 비싸면 신고가, 싸면 신저가. 이전 거래가 5건 이상일 때만 표시합니다.";

export function recordInfo(trades: TradeDeal[], areaKey: number | undefined): RecordInfo | null {
  const list = trades.filter((t) => !t.canceled && (areaKey == null || t.areaKey === areaKey)).sort((a, b) => a.date.localeCompare(b.date));
  if (list.length < 6) return null;
  const latest = list[list.length - 1];
  const prior = list.slice(0, -1);
  const max = prior.reduce((m, t) => (t.price > m.price ? t : m));
  const min = prior.reduce((m, t) => (t.price < m.price ? t : m));
  const base = { latest, since: list[0].date, priorCount: prior.length };
  if (latest.price > max.price) return { kind: "high", previous: max.price, previousDate: max.date, ...base };
  if (latest.price < min.price) return { kind: "low", previous: min.price, previousDate: min.date, ...base };
  return null;
}

/* ───────────── 대지지분 ───────────── */

export const LAND_SHARE_FORMULA =
  "세대당 대지지분 ≈ 건축물대장 대지면적 ÷ 세대수. 단지 내 상가 지분까지 포함된 대략값이라 실제 등기상 지분과 다를 수 있어요. 클수록 재건축 때 유리한 편입니다.";

/** 세대당 대지지분 ㎡ */
export const landShare = (siteArea?: number, households?: number) =>
  siteArea && households && households > 0 ? Math.round((siteArea / households) * 10) / 10 : undefined;

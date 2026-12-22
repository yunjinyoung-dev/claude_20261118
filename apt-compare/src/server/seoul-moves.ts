import "server-only";
import { recentMonths, todayKST } from "@/domain/dates";
import {
  computeMoves,
  type DistrictMove,
  type Move,
  type MoveInput,
} from "@/domain/metrics/moves";
import { getTransactionProvider } from "@/providers/transactions";
import type { YearMonth } from "@/domain/types";
import { cached, evict } from "./cache";
import { REGIONS } from "./regions";
import householdsData from "@/data/complex-households.json";

const HH = (householdsData as unknown as { items: Record<string, number> })
  .items;

export const MOVE_PERIODS = [1, 7, 30] as const;
export type MovePeriod = (typeof MOVE_PERIODS)[number];

export interface SeoulMovesResponse {
  /** 비교한 계약일 범위 */
  from: string;
  to: string;
  days: MovePeriod;
  /** 받아 온 자료 중 가장 최근 계약일 */
  latest: string | null;
  districts: (DistrictMove & { name: string })[];
  moves: Move[];
  warnings: string[];
  source: "molit" | "sample";
  /** 국토부 자료를 모아 온 시각 (ISO) */
  updatedAt: string;
}

const SEOUL = REGIONS.filter((r) => r.sido === "서울특별시");
const shift = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);

/** 구·월별 매매에서 화면에 필요한 칸만 (월별 캐시는 provider가 처리) */
async function monthRows(lawdCd: string, ym: YearMonth): Promise<MoveInput[]> {
  return (await getTransactionProvider().getTrades(lawdCd, ym)).map((t) => ({
    complexId: t.complexId,
    aptNm: t.aptNm,
    umdNm: t.umdNm,
    lawdCd: t.complexId.slice(0, 5),
    areaKey: t.areaKey,
    exclusiveArea: t.exclusiveArea,
    floor: t.floor,
    price: t.price,
    date: t.date,
    canceled: t.canceled,
    dealingType: t.dealingType,
  }));
}

/** 서울 25개 구 × 최근 13개월 매매 */
async function seoulRows(): Promise<{
  rows: MoveInput[];
  warnings: string[];
  source: "molit" | "sample";
}> {
  const months = recentMonths(13);
  const jobs = SEOUL.flatMap((r) => months.map((ym) => ({ r, ym })));
  const settle = (i: number) =>
    monthRows(jobs[i].r.lawdCd, jobs[i].ym).then(
      (value): PromiseSettledResult<MoveInput[]> => ({
        status: "fulfilled",
        value,
      }),
      (reason): PromiseSettledResult<MoveInput[]> => ({
        status: "rejected",
        reason,
      }),
    );
  let results = await Promise.all(jobs.map((_, i) => settle(i)));
  // 공공데이터 서버가 한꺼번에 몰린 요청을 거절할 때가 있어, 실패한 것만 잠시 쉬었다가 한 번 더
  if (results.some((x) => x.status === "rejected")) {
    await new Promise((r) => setTimeout(r, 3000));
    results = await Promise.all(
      results.map((res, i) => (res.status === "fulfilled" ? res : settle(i))),
    );
  }
  const rows: MoveInput[] = [];
  const failed = new Set<string>();
  results.forEach((res, i) => {
    if (res.status === "fulfilled") rows.push(...res.value);
    else failed.add(jobs[i].r.sigungu);
  });
  if (failed.size === SEOUL.length)
    throw (
      results.find((x) => x.status === "rejected") as PromiseRejectedResult
    ).reason;
  const warnings = failed.size
    ? [
        `일부 구 자료를 아직 못 받았어요(${[...failed].join(", ")}). 1분쯤 뒤 새로고침하면 채워져요.`,
      ]
    : [];
  return { rows, warnings, source: getTransactionProvider().name };
}

/** 구별 원자료: 전부 받았으면 30분, 일부 구가 빠졌으면 1분만 메모리에 보관 (빠진 구는 다음 요청에서 다시) */
async function seoulRowsCached(today: string) {
  const key = `seoul-rows:${today}`;
  const load = async () => ({ ...(await seoulRows()), at: Date.now() });
  let data = await cached(key, 30 * 60, load);
  if (data.warnings.length && Date.now() - data.at > 60_000) {
    evict(key);
    data = await cached(key, 30 * 60, load);
  }
  return data;
}

/** 서울 구별 등락 (원자료는 서버 메모리에 30분, 빠진 구가 있으면 1분) */
export const getSeoulMoves = (days: MovePeriod) => computeSeoulMoves(days);

/**
 * 캐시 미리 채우기 (매일 새벽 Cron).
 * 공공데이터 서버가 몰린 요청을 자주 거절해서, 빠진 구가 없을 때까지 1분씩 쉬며 반복 (최대 약 4분)
 */
export async function warmSeoulMoves(
  budgetMs = 200_000,
): Promise<{ complete: boolean; rounds: number; ms: number }> {
  const started = Date.now();
  for (let round = 1; ; round++) {
    let complete = true;
    try {
      complete = (await computeSeoulMoves(30)).warnings.length === 0;
    } catch {
      complete = false;
    }
    if (complete || Date.now() - started > budgetMs)
      return { complete, rounds: round, ms: Date.now() - started };
    await new Promise((r) => setTimeout(r, 62_000));
  }
}

async function computeSeoulMoves(
  days: MovePeriod,
): Promise<SeoulMovesResponse> {
  const today = todayKST();
  const { rows, warnings, source, at } = await seoulRowsCached(today);
  const yesterday = shift(today, -1);
  // 직전일: 어제. 어제 계약이 하나도 없으면(주말·연휴) 어제 이전 가장 최근 계약일
  const dates = rows
    .filter((r) => !r.canceled && r.date <= yesterday)
    .map((r) => r.date);
  const latest = dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : null;
  const to = latest && latest < yesterday ? latest : yesterday;
  const from = shift(to, -(days - 1));
  const { moves, districts } = computeMoves(rows, from, to);
  const name = (cd: string) =>
    SEOUL.find((r) => r.lawdCd === cd)?.sigungu ?? cd;
  return {
    from,
    to,
    days,
    latest,
    districts: districts.map((d) => ({ ...d, name: name(d.lawdCd) })),
    moves: moves
      .map((m) => (HH[m.complexId] ? { ...m, households: HH[m.complexId] } : m))
      .sort((a, b) => a.ratio - b.ratio),
    warnings,
    source,
    updatedAt: new Date(at).toISOString(),
  };
}

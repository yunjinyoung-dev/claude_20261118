import "server-only";
import { unstable_cache } from "next/cache";
import { recentMonths, todayKST } from "@/domain/dates";
import {
  computeMoves,
  type DistrictMove,
  type Move,
  type MoveInput,
} from "@/domain/metrics/moves";
import { getTransactionProvider } from "@/providers/transactions";
import type { YearMonth } from "@/domain/types";
import { cached, evict, ttlSecondsFor } from "./cache";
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

/**
 * 구·월별 매매를 화면에 필요한 칸만 남겨 Next 데이터 캐시에 보관 (배포가 바뀌어도 유지).
 * 지난 자료는 7일, 이번 달·지난달은 6시간마다 새로 받는다. 실패하면 보관하지 않는다.
 */
function monthRows(lawdCd: string, ym: YearMonth): Promise<MoveInput[]> {
  return unstable_cache(
    async () =>
      (await getTransactionProvider().getTrades(lawdCd, ym)).map((t) => ({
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
      })),
    ["seoul-month-v1", lawdCd, ym],
    { revalidate: ttlSecondsFor(ym) },
  )();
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

/** 일부 구가 빠진 결과: 캐시에 넣지 않고 그대로 돌려주기 위한 표시 */
class PartialResult extends Error {
  constructor(readonly data: SeoulMovesResponse) {
    super("partial");
  }
}

/**
 * 계산 결과를 Next 데이터 캐시(배포·서버 인스턴스가 바뀌어도 유지)에 30분 보관.
 * 30분이 지나면 일단 이전 결과를 바로 주고 뒤에서 새로 계산한다 → 처음 여는 사람도 기다리지 않음.
 */
export async function getSeoulMoves(
  days: MovePeriod,
): Promise<SeoulMovesResponse> {
  try {
    return await unstable_cache(
      async () => {
        const r = await computeSeoulMoves(days);
        if (r.warnings.length) throw new PartialResult(r); // 빠진 구가 있으면 보관하지 않음
        return r;
      },
      ["seoul-moves-v2", String(days)],
      { revalidate: 30 * 60, tags: [movesTag(days)] },
    )();
  } catch (e) {
    if (e instanceof PartialResult) return e.data;
    throw e;
  }
}

export const movesTag = (days: MovePeriod) => `seoul-moves-${days}`;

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

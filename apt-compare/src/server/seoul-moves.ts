import "server-only";
import { recentMonths, todayKST } from "@/domain/dates";
import { computeMoves, type DistrictMove, type Move } from "@/domain/metrics/moves";
import { getTransactionProvider } from "@/providers/transactions";
import type { TradeRow } from "@/providers/transactions/types";
import { cached } from "./cache";
import { REGIONS } from "./regions";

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
}

const SEOUL = REGIONS.filter((r) => r.sido === "서울특별시");
const shift = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** 서울 25개 구 × 최근 13개월 매매 (월별 캐시는 provider가 처리) */
async function seoulRows(): Promise<{ rows: TradeRow[]; warnings: string[]; source: "molit" | "sample" }> {
  const provider = getTransactionProvider();
  const months = recentMonths(13);
  const jobs = SEOUL.flatMap((r) => months.map((ym) => ({ r, ym })));
  const results = await Promise.allSettled(jobs.map(({ r, ym }) => provider.getTrades(r.lawdCd, ym)));
  const rows: TradeRow[] = [];
  const failed = new Set<string>();
  results.forEach((res, i) => {
    if (res.status === "fulfilled") rows.push(...res.value);
    else failed.add(jobs[i].r.sigungu);
  });
  if (failed.size === SEOUL.length) throw (results.find((x) => x.status === "rejected") as PromiseRejectedResult).reason;
  const warnings = failed.size ? [`일부 구 자료를 불러오지 못했어요: ${[...failed].join(", ")}`] : [];
  return { rows, warnings, source: provider.name };
}

export function getSeoulMoves(days: MovePeriod): Promise<SeoulMovesResponse> {
  const today = todayKST();
  return cached(`seoul-moves:${days}:${today}`, 30 * 60, async () => {
    const { rows, warnings, source } = await seoulRows();
    const yesterday = shift(today, -1);
    // 직전일: 어제. 어제 계약이 하나도 없으면(주말·연휴) 어제 이전 가장 최근 계약일
    const dates = rows.filter((r) => !r.canceled && r.date <= yesterday).map((r) => r.date);
    const latest = dates.length ? dates.reduce((a, b) => (a > b ? a : b)) : null;
    const to = latest && latest < yesterday ? latest : yesterday;
    const from = shift(to, -(days - 1));
    const { moves, districts } = computeMoves(
      rows.map((r) => ({ ...r, lawdCd: r.complexId.slice(0, 5) })),
      from,
      to,
    );
    const name = (cd: string) => SEOUL.find((r) => r.lawdCd === cd)?.sigungu ?? cd;
    return {
      from,
      to,
      days,
      latest,
      districts: districts.map((d) => ({ ...d, name: name(d.lawdCd) })),
      moves: moves.sort((a, b) => a.ratio - b.ratio),
      warnings,
      source,
    };
  });
}

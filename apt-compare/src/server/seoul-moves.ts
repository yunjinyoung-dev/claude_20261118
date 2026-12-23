import "server-only";
import { recentMonths, todayKST } from "@/domain/dates";
import {
  computeMoves,
  type DistrictMove,
  type Move,
  type MoveInput,
} from "@/domain/metrics/moves";
import type { YearMonth } from "@/domain/types";
import householdsData from "@/data/complex-households.json";
import { getTransactionProvider } from "@/providers/transactions";
import { readJson, writeJson } from "./blob-store";
import { jibunKey, KaptComplexInfoProvider } from "@/providers/complex/kapt";
import { serverEnv } from "./env";
import { REGIONS } from "./regions";
import type { RegionEntry } from "@/domain/regions";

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
  area: MoveArea;
  /** name: 순위용 짧은 이름, fullName: "성남시 분당구" */
  districts: (DistrictMove & { name: string; fullName: string })[];
  moves: Move[];
  warnings: string[];
  source: "molit" | "sample";
  /** 국토부 자료를 모아 계산한 시각 (ISO) */
  updatedAt: string;
}

/*
 * 저장 구조 (Vercel Blob)
 *  - results.json : 직전일·7일·30일 계산 결과. 요청은 이 파일만 읽어 바로 응답한다.
 *  - recent.json  : 최근 3개월 원자료 (계약 후 30일 신고라 계속 늘어남) → 새로 계산할 때마다 다시 받음
 *  - old.json     : 그 이전 10개월 원자료 (직전 거래 찾기용, 거의 안 바뀜) → 7일마다 다시 받음
 * 국토부가 일부 구를 거절해도 저장해 둔 자료로 메워 결과가 비지 않게 한다.
 */
export const MOVE_AREAS = ["seoul", "gg", "ic"] as const;
export type MoveArea = (typeof MOVE_AREAS)[number];
const AREAS: Record<
  MoveArea,
  { label: string; list: RegionEntry[]; prefix: string }
> = {
  seoul: {
    label: "서울",
    list: REGIONS.filter((r) => r.sido === "서울특별시"),
    prefix: "moves/v1/",
  },
  gg: {
    label: "경기",
    list: REGIONS.filter((r) => r.sido.startsWith("경기")),
    prefix: "moves/v1/gg/",
  },
  ic: {
    label: "인천",
    list: REGIONS.filter((r) => r.sido.startsWith("인천")),
    prefix: "moves/v1/ic/",
  },
};
const keysOf = (area: MoveArea) => {
  const p = AREAS[area].prefix;
  return {
    results: `${p}results.json`,
    recent: `${p}recent.json`,
    old: `${p}old.json`,
    households: `${p}households-ledger.json`,
  };
};
const STALE_MS = 3 * 3600_000; // 결과가 이보다 오래되면 뒤에서 새로 계산
const OLD_TTL_MS = 7 * 86_400_000;
const RECENT_MONTHS = 3;
const TOTAL_MONTHS = 13; // 직전 거래는 1년 안에서 찾는다
/** 지난 달 원자료를 한 번에 받는 최대 건수: 함수 실행 시간(300초) 안에 끝내고 저장하도록 */
const OLD_JOBS_PER_RUN = 150;

type Results = {
  updatedAt: string;
  complete: boolean;
  results: Record<MovePeriod, SeoulMovesResponse>;
};
/** 월별 → 구별 원자료 */
type MonthStore<R> = Record<
  YearMonth,
  { fetchedAt: number; gu: Record<string, R[]> }
>;
/** 지난 달 원자료는 직전 거래로만 쓰므로 [단지, 평형, 가격, 계약일, 층]만 */
type OldRow = [string, number, number, string, number | null];

const shift = (iso: string, days: number) =>
  new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000)
    .toISOString()
    .slice(0, 10);
/** 순위에 쓰는 짧은 이름: "성남시 분당구" → "분당구" (한 시도 안에서 구 이름은 겹치지 않음) */
const shortName = (sigungu: string) => sigungu.split(" ").at(-1) ?? sigungu;

async function fetchMonth(lawdCd: string, ym: YearMonth): Promise<MoveInput[]> {
  return (await getTransactionProvider().getTrades(lawdCd, ym))
    .filter((t) => !t.canceled && t.dealingType !== "직거래")
    .map((t) => ({
      complexId: t.complexId,
      aptNm: t.aptNm,
      umdNm: t.umdNm,
      // 세대수를 찾아볼 단지만
      ...(HH[t.complexId] ? {} : { jibun: t.jibun, umdCd: t.umdCd }),
      // 단지 ID 앞자리가 아니라 요청한 시군구 코드로 묶는다
      // (화성시는 2026년 구가 생겼지만 단지 ID는 옛 코드 41590으로 나옴)
      lawdCd,
      areaKey: t.areaKey,
      exclusiveArea: t.exclusiveArea,
      floor: t.floor,
      price: t.price,
      date: t.date,
      canceled: false,
      dealingType: t.dealingType,
    }));
}

const toOld = (r: MoveInput): OldRow => [
  r.complexId,
  r.areaKey,
  r.price,
  r.date,
  r.floor ?? null,
];
const fromOld = ([
  complexId,
  areaKey,
  price,
  date,
  floor,
]: OldRow): MoveInput => ({
  complexId,
  areaKey,
  price,
  date,
  floor: floor ?? undefined,
  lawdCd: complexId.slice(0, 5),
  aptNm: "",
  umdNm: "",
  exclusiveArea: areaKey,
  canceled: false,
});

/**
 * 고른 달들을 구별로 받아 저장분에 합친다. 실패한 구는 저장분 유지.
 * @returns 이번에 받지 못했고 저장분도 없는 구 이름
 */
async function refreshMonths<R>(
  list: RegionEntry[],
  store: MonthStore<R>,
  months: YearMonth[],
  convert: (r: MoveInput) => R,
  needsFetch: (ym: YearMonth) => boolean,
  /** 한 번에 받을 최대 건수 (넘치면 다음 계산 때 이어서) */
  maxJobs = Infinity,
): Promise<{ missing: Set<string>; changed: boolean }> {
  // 다시 받을 달은 전부, 아니면 저장분에 없는 구만
  const jobs = months.flatMap((ym) => {
    const all = needsFetch(ym);
    return list
      .filter((r) => all || !store[ym]?.gu[r.lawdCd])
      .map((r) => ({
        ym,
        r,
      }));
  });
  // 최근 달부터 (지난 달 자료는 오래된 것부터 버려지므로 새 달이 더 중요)
  jobs.reverse();
  jobs.splice(maxJobs);
  const settle = async (j: (typeof jobs)[number]) => {
    try {
      return { j, rows: (await fetchMonth(j.r.lawdCd, j.ym)).map(convert) };
    } catch {
      return { j, rows: null };
    }
  };
  let results = await Promise.all(jobs.map(settle));
  // 공공데이터 서버가 몰린 요청을 거절할 때가 있어, 실패한 것만 잠시 쉬었다가 한 번 더
  if (results.some((x) => !x.rows)) {
    await new Promise((r) => setTimeout(r, 3000));
    results = await Promise.all(results.map((x) => (x.rows ? x : settle(x.j))));
  }
  const now = Date.now();
  const failedMonths = new Set<YearMonth>();
  for (const { j, rows } of results) {
    const m = (store[j.ym] ??= { fetchedAt: 0, gu: {} });
    if (rows) m.gu[j.r.lawdCd] = rows;
    else failedMonths.add(j.ym);
  }
  // 그 달 모든 시군구가 모두 이번에 새로 받아졌거나 처음 다 채워졌을 때 받은 시각 갱신 (일부 실패면 다음에 다시)
  for (const ym of new Set(jobs.map((j) => j.ym))) {
    const full = jobs.filter((j) => j.ym === ym).length === list.length;
    if (!failedMonths.has(ym) && (full || store[ym].fetchedAt === 0))
      store[ym].fetchedAt = now;
  }
  const missing = new Set<string>();
  for (const ym of months)
    for (const r of list) if (!store[ym]?.gu[r.lawdCd]) missing.add(r.sigungu);
  return { missing, changed: jobs.length > 0 && results.some((x) => x.rows) };
}

/**
 * 미리 만들어 둔 목록에 세대수가 없는 단지(2026년 새 구 등)를 건축물대장에서 찾아 저장해 둔다.
 * 법정동마다 총괄표제부를 한 번에 받아 지번으로 맞추고, 없으면 그 지번의 표제부를 본다.
 * 시간이 다 되면 나머지는 다음 계산 때 이어서. 0은 '찾아봤지만 없음'.
 */
const HH_BUDGET_MS = 75_000;
async function extraHouseholds(
  area: MoveArea,
  rows: MoveInput[],
): Promise<Record<string, number>> {
  const key = serverEnv.dataGoKrKey();
  const path = keysOf(area).households;
  const known = (await readJson<Record<string, number>>(path)) ?? {};
  if (!key || getTransactionProvider().name !== "molit") return known;
  const since = shift(todayKST(), -31);
  const byDong = new Map<string, Map<string, MoveInput>>();
  for (const r of rows) {
    if (!r.umdCd || r.date < since || HH[r.complexId] || known[r.complexId] != null) continue;
    const dong = `${r.lawdCd}${r.umdCd}`;
    (byDong.get(dong) ?? byDong.set(dong, new Map()).get(dong)!).set(r.complexId, r);
  }
  if (!byDong.size) return known;
  const ledger = new KaptComplexInfoProvider(key);
  const until = Date.now() + HH_BUDGET_MS;
  // 초당 요청 제한이 있어 하나씩 차례로
  for (const [dong, list] of byDong) {
    if (Date.now() > until) break;
    // 동 단위 조회에 늘 실패하는 동이 있어, 그때는 지번별로 묻는다
    const recap = await ledger.dongHouseholds(dong).catch(() => null);
    let failures = 0;
    for (const r of list.values()) {
      const hit = recap?.get(jibunKey(r.jibun) ?? "");
      if (hit) known[r.complexId] = hit;
      else if (failures < 3 && Date.now() < until)
        try {
          known[r.complexId] = await ledger.jibunHouseholds(dong, r.jibun, !recap);
        } catch (e) {
          failures++; // 다음 계산 때 다시
          console.warn("[moves] households", dong, r.jibun, (e as Error).message);
        }
    }
  }
  await writeJson(path, known);
  return known;
}

/** 원자료로 기간별 결과 계산 */
function compute(
  area: MoveArea,
  rows: MoveInput[],
  days: MovePeriod,
  warnings: string[],
  updatedAt: string,
  extra: Record<string, number>,
): SeoulMovesResponse {
  const today = todayKST();
  const yesterday = shift(today, -1);
  // 직전일: 어제. 어제 계약이 하나도 없으면(주말·연휴) 어제 이전 가장 최근 계약일
  let latest: string | null = null;
  for (const r of rows)
    if (r.aptNm && r.date <= yesterday && (!latest || r.date > latest))
      latest = r.date;
  const to = latest && latest < yesterday ? latest : yesterday;
  const from = shift(to, -(days - 1));
  const { moves, districts } = computeMoves(rows, from, to);
  return {
    from,
    to,
    days,
    latest,
    area,
    districts: districts.map((d) => {
      const full =
        AREAS[area].list.find((r) => r.lawdCd === d.lawdCd)?.sigungu ??
        d.lawdCd;
      return { ...d, name: shortName(full), fullName: full };
    }),
    moves: moves
      .map((m) => {
        const households = HH[m.complexId] || extra[m.complexId];
        return households ? { ...m, households } : m;
      })
      .sort((a, b) => a.ratio - b.ratio),
    warnings,
    source: getTransactionProvider().name,
    updatedAt,
  };
}

/** 국토부에서 새로 받아 세 기간 결과를 다시 계산하고 저장 */
async function rebuild(area: MoveArea): Promise<Results> {
  const { list } = AREAS[area];
  const KEY = keysOf(area);
  const months = recentMonths(TOTAL_MONTHS);
  const recentYms = months.slice(-RECENT_MONTHS);
  const oldYms = months.slice(0, -RECENT_MONTHS);
  const [recentStore, oldStore] = await Promise.all([
    readJson<MonthStore<MoveInput>>(KEY.recent).then((s) => s ?? {}),
    readJson<MonthStore<OldRow>>(KEY.old).then((s) => s ?? {}),
  ]);
  // 지난 달: 최근 3개월 저장분에 있던 달이면 옮겨 오고(월이 바뀐 경우), 7일 지난 달만 새로 받음
  for (const ym of oldYms) {
    if (!oldStore[ym] && recentStore[ym]) {
      oldStore[ym] = {
        fetchedAt: recentStore[ym].fetchedAt,
        gu: Object.fromEntries(
          Object.entries(recentStore[ym].gu).map(([k, v]) => [k, v.map(toOld)]),
        ),
      };
    }
  }
  const now = Date.now();
  const [recent, old] = await Promise.all([
    refreshMonths(
      list,
      recentStore,
      recentYms,
      (r) => r,
      () => true,
    ),
    refreshMonths(
      list,
      oldStore,
      oldYms,
      toOld,
      (ym) =>
        !oldStore[ym] ||
        (oldStore[ym].fetchedAt > 0 &&
          now - oldStore[ym].fetchedAt > OLD_TTL_MS),
      OLD_JOBS_PER_RUN,
    ),
  ]);
  // 지금 목록에 없는 지역(예: 화성시 새 구 코드) 자료는 버림 → 같은 거래가 두 번 들어가지 않게
  const codes = new Set(list.map((r) => r.lawdCd));
  for (const st of [recentStore, oldStore] as MonthStore<unknown>[])
    for (const m of Object.values(st)) for (const k of Object.keys(m.gu)) if (!codes.has(k)) delete m.gu[k];
  // 범위를 벗어난 달은 버림
  for (const ym of Object.keys(recentStore))
    if (!recentYms.includes(ym as YearMonth))
      delete recentStore[ym as YearMonth];
  for (const ym of Object.keys(oldStore))
    if (!oldYms.includes(ym as YearMonth)) delete oldStore[ym as YearMonth];

  const rows: MoveInput[] = [];
  for (const ym of recentYms)
    for (const l of Object.values(recentStore[ym]?.gu ?? {})) rows.push(...l);
  for (const ym of oldYms)
    for (const l of Object.values(oldStore[ym]?.gu ?? {}))
      for (const r of l) rows.push(fromOld(r));

  // 받은 만큼은 먼저 저장 (다음 계산은 빠진 것만 받으면 됨)
  await Promise.all([
    recent.changed ? writeJson(KEY.recent, recentStore) : null,
    old.changed ? writeJson(KEY.old, oldStore) : null,
  ]);
  if (!rows.some((r) => r.aptNm))
    throw new Error(
      "공공데이터 서버가 응답하지 않아요. 잠시 후 다시 시도해 주세요.",
    );

  const missing = new Set([...recent.missing, ...old.missing]);
  const warnings = missing.size
    ? [
        `일부 지역 자료를 아직 못 받았어요(${[...missing].map(shortName).join(", ")}). 잠시 뒤 새로고침하면 채워져요.`,
      ]
    : [];
  const extra = await extraHouseholds(area, rows);
  const updatedAt = new Date().toISOString();
  const doc: Results = {
    updatedAt,
    complete: missing.size === 0,
    results: Object.fromEntries(
      MOVE_PERIODS.map((d) => [d, compute(area, rows, d, warnings, updatedAt, extra)]),
    ) as Results["results"],
  };
  if (doc.complete) await writeJson(KEY.results, doc); // 빠진 지역이 있는 결과는 저장하지 않음
  return doc;
}

/* 서버 인스턴스 메모리: 지역별 결과 문서 + 진행 중인 재계산 (동시에 여러 번 돌지 않게) */
const memo = new Map<MoveArea, { doc: Results; at: number }>();
const running = new Map<MoveArea, Promise<Results>>();

export function refreshMoves(area: MoveArea): Promise<Results> {
  let p = running.get(area);
  if (!p) {
    p = rebuild(area)
      .then((doc) => {
        if (doc.complete || !memo.get(area)?.doc.complete)
          memo.set(area, { doc, at: Date.now() });
        return doc;
      })
      .finally(() => running.delete(area));
    running.set(area, p);
  }
  return p;
}

const ageMs = (doc: Results) => Date.now() - Date.parse(doc.updatedAt);

/**
 * 지역별 실거래 등락.
 * 메모리 → 저장소(results.json) 순으로 찾아 바로 돌려주고, 3시간 지났으면 stale=true (호출한 쪽이 뒤에서 새로 계산).
 * 아무것도 없을 때(처음 한 번)만 기다려서 계산한다.
 */
export async function getMoves(
  days: MovePeriod,
  area: MoveArea,
): Promise<{ data: SeoulMovesResponse; stale: boolean }> {
  let m = memo.get(area);
  if (
    !m ||
    (!m.doc.complete && Date.now() - m.at > 60_000) ||
    Date.now() - m.at > 5 * 60_000
  ) {
    const saved = await readJson<Results>(keysOf(area).results);
    if (saved && (!m || saved.updatedAt >= m.doc.updatedAt || !m.doc.complete))
      memo.set(area, { doc: saved, at: Date.now() });
    m = memo.get(area);
  }
  if (!m) {
    await refreshMoves(area);
    m = memo.get(area)!;
  }
  const doc = m.doc;
  const data = doc.results[days];
  // 이전 형식(지역 정보 없음)으로 저장된 결과는 바로 새로 계산
  return {
    data: { ...data, area },
    stale: !doc.complete || !data.area || ageMs(doc) > STALE_MS,
  };
}

/** 매일 새벽 Cron: 빠진 지역이 없을 때까지 30초씩 쉬며 반복 (최대 약 4분) */
export async function warmMoves(
  area: MoveArea,
  budgetMs = 110_000,
): Promise<{ complete: boolean; rounds: number; ms: number }> {
  const started = Date.now();
  for (let round = 1; ; round++) {
    let complete = false;
    try {
      complete = (await refreshMoves(area)).complete;
    } catch {
      /* 다음 회차 */
    }
    if (complete || Date.now() - started > budgetMs)
      return { complete, rounds: round, ms: Date.now() - started };
    await new Promise((r) => setTimeout(r, 30_000));
  }
}

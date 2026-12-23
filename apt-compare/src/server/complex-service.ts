import "server-only";
import { buildPeers } from "@/domain/metrics/neighborhood";
import { clusterAreaKeys, groupAreas } from "@/domain/area";
import type { ComplexDetailResponse, ComplexSearchResponse, ComplexSummary } from "@/domain/api";
import { recentMonths, ymLabel } from "@/domain/dates";
import { resolveQuery } from "@/domain/regions";
import type { Complex, Region, RentDeal, TradeDeal, YearMonth } from "@/domain/types";
import { getTransactionProvider } from "@/providers/transactions";
import { normalizeJibun, normalizeName } from "@/providers/transactions/parse";
import { TransactionApiError, type RentRow, type TradeRow } from "@/providers/transactions/types";
import { dongOfComplex, indexInfo, listRegionFromIndex, searchComplexIndex } from "./complex-index";
import { REGIONS, regionByCode, regionCandidates } from "./regions";
import { KaptComplexInfoProvider } from "@/providers/complex/kapt";
import type { ComplexInfo } from "@/domain/api";
import { serverEnv } from "./env";

let kapt: KaptComplexInfoProvider | null = null;
/** 세대수 조회: 오래 걸려도 상세 응답을 붙잡지 않도록 8초 제한 */
async function lookupInfo(complex: Complex): Promise<ComplexInfo | undefined> {
  const key = serverEnv.dataGoKrKey();
  if (!key) return undefined;
  kapt ??= new KaptComplexInfoProvider(key);
  const timeout = new Promise<ComplexInfo>((r) => setTimeout(() => r({ status: "error", message: "단지정보 응답이 늦어 세대수를 표시하지 못했어요." }), 8000));
  return Promise.race([kapt.lookup(complex), timeout]);
}

export class NotFoundError extends Error {}

const toRegion = (r: Region): Region => ({ lawdCd: r.lawdCd, sido: r.sido, sigungu: r.sigungu });

/**
 * 여러 달을 병렬 조회. 일부 달이 실패하면 warnings에 남기고 나머지로 진행,
 * 전부 실패하면 첫 번째 오류를 던진다.
 */
async function fetchMonths<T>(months: YearMonth[], load: (ym: YearMonth) => Promise<T[]>, label: string) {
  const results = await Promise.allSettled(months.map(load));
  const rows: T[] = [];
  const failed: string[] = [];
  let firstError: unknown;
  results.forEach((r, i) => {
    if (r.status === "fulfilled") rows.push(...r.value);
    else {
      failed.push(ymLabel(months[i]));
      console.warn(`[${label}] ${months[i]} 조회 실패:`, (r.reason as Error)?.message);
      firstError ??= r.reason;
    }
  });
  if (failed.length === months.length && months.length > 0) throw firstError;
  const warnings = failed.length ? [`${label} ${failed.length}개월 조회 실패 (${failed.slice(0, 4).join(", ")}${failed.length > 4 ? " …" : ""})`] : [];
  return { rows, warnings };
}

/* ───────────── 검색 ───────────── */

export async function searchComplexes(query: string, lawdCd?: string): Promise<ComplexSearchResponse> {
  const provider = getTransactionProvider();
  const resolved = resolveQuery(query, REGIONS);
  if (provider.name === "molit") {
    // 1) 지역만 입력 ("송파", "서울 중구", "잠실동", 또는 모호한 지역 선택): 그 지역 단지 전체를 목록에서
    if (resolved.nameTokens.length === 0) {
      const only = lawdCd ? regionByCode(lawdCd) : resolved.regions.length === 1 ? resolved.regions[0] : undefined;
      if (only) {
        const dong = resolved.dong && only.dongs.includes(resolved.dong) ? resolved.dong : undefined;
        const { complexes, total } = listRegionFromIndex(only.lawdCd, dong);
        if (total > 0) return { status: "ok", source: "molit", scope: "region", region: toRegion(only), dong, complexes, total, indexInfo, warnings: [] };
      }
      // 지역 이름이 여러 곳에 있으면 ("강서", "목동") 어느 곳인지 고르게
      if (!lawdCd && resolved.regions.length > 1 && resolved.regions.length <= 30) {
        return { status: "ambiguous", regions: resolved.regions.map(toRegion) };
      }
    }
    // 2) 단지명 검색: 전국 단지 목록 (지역을 직접 고른 경우는 제외)
    if (!lawdCd) {
      const { complexes, total } = searchComplexIndex(query);
      if (total > 0) return { status: "ok", source: "molit", scope: "index", complexes, total, indexInfo, warnings: [] };
    }
  }
  // 3) 지역 실시간 조회 (목록에 없는 신규 단지 등)
  let regions = resolved.regions;
  if (lawdCd) {
    const r = regionByCode(lawdCd);
    regions = r ? [r] : [];
  }
  if (regions.length === 0) {
    return provider.name === "molit"
      ? { status: "not_found", message: `'${query}'에 맞는 단지를 찾지 못했어요. 최근 1년간 매매 거래가 있었던 단지만 검색됩니다. 단지명 일부만 넣거나 도로명주소(예: 방화대로45길 32)로 찾아 보세요.` }
      : { status: "need_region", message: "지역명(구·시·군 또는 동)을 함께 입력해 주세요. 예: 마포 래미안, 잠실 엘스" };
  }
  if (regions.length > 1) {
    return { status: "ambiguous", regions: regions.slice(0, 30).map(toRegion) };
  }
  const region = regions[0];
  const months = recentMonths(12);
  const { rows, warnings } = await fetchMonths(months, (ym) => provider.getTrades(region.lawdCd, ym), "매매");

  const map = new Map<string, ComplexSummary>();
  for (const t of rows) {
    const s =
      map.get(t.complexId) ??
      ({ id: t.complexId, name: t.aptNm, umdNm: t.umdNm, region: toRegion(region), buildYear: t.buildYear, tradeCount: 0, roadAddress: t.roadNm, jibun: t.jibun } as ComplexSummary);
    if (!t.canceled) {
      s.tradeCount++;
      if (!s.lastDealDate || t.date > s.lastDealDate) s.lastDealDate = t.date;
    }
    map.set(t.complexId, s);
  }
  const tokens = resolved.nameTokens.map(normalizeName);
  // 지역을 직접 고른 경우에도, 그 지역에 있는 동이면 동 필터 유지
  const dong = resolved.dong && region.dongs.includes(resolved.dong) ? resolved.dong : undefined;
  const complexes = [...map.values()]
    .filter((c) => !dong || c.umdNm === dong)
    .filter((c) => tokens.every((tok) => normalizeName(c.name).includes(tok)))
    .sort((a, b) => b.tradeCount - a.tradeCount);
  return { status: "ok", source: provider.name, scope: "region", region: toRegion(region), dong, complexes: complexes.slice(0, 60), total: complexes.length, warnings };
}

/* ───────────── 상세 ───────────── */

const stripTrade = ({ aptNm, umdNm, umdCd, jibun, roadNm, buildYear, ...d }: TradeRow): TradeDeal => d;
const stripRent = ({ aptNm, umdNm, umdCd, jibun, roadNm, buildYear, ...d }: RentRow): RentDeal => d;

export const MAX_MONTHS = 60;
export const RENT_NOT_APPROVED = "전세 정보 없음: 「국토교통부_아파트 전월세 실거래가 자료」 활용신청 승인이 필요해요.";

/**
 * 단지가 지금 속한 시군구. 구가 나뉜 곳(화성·인천)은 단지 ID에 옛 코드가 남아 있어,
 * 후보가 여럿이면 최근 달부터 거래를 찾아 어느 구인지 정한다.
 */
async function regionForDetail(id: string) {
  const cand = regionCandidates(id, dongOfComplex(id));
  if (cand.length <= 1) return cand[0];
  const provider = getTransactionProvider();
  for (const ym of recentMonths(12).reverse()) {
    const found = await Promise.all(
      cand.map((r) =>
        provider.getTrades(r.lawdCd, ym).then(
          (l) => l.some((t) => t.complexId === id),
          () => false,
        ),
      ),
    );
    const i = found.indexOf(true);
    if (i >= 0) return cand[i];
  }
  return cand[0];
}

export async function getComplexDetail(id: string, monthCount: number): Promise<ComplexDetailResponse> {
  const region = /^\d{5}-/.test(id) ? await regionForDetail(id) : undefined;
  if (!region) throw new NotFoundError("단지 ID 형식이 올바르지 않거나 지역 코드를 찾을 수 없습니다.");

  const provider = getTransactionProvider();
  const months = recentMonths(Math.min(Math.max(monthCount, 12), MAX_MONTHS));
  const [tr, rt] = await Promise.all([
    fetchMonths(months, (ym) => provider.getTrades(region.lawdCd, ym), "매매"),
    // 전월세가 통째로 실패해도(예: 활용신청 미승인) 매매 화면은 보여준다
    fetchMonths(months, (ym) => provider.getRents(region.lawdCd, ym), "전월세").catch((e: unknown) => ({
      rows: [] as RentRow[],
      warnings: [
        e instanceof TransactionApiError && e.code === "auth"
          ? RENT_NOT_APPROVED
          : `전세 정보를 잠시 불러오지 못했어요: ${(e as Error).message}`,
      ],
    })),
  ]);

  const matchedTrades = tr.rows.filter((t) => t.complexId === id);
  if (matchedTrades.length === 0) {
    throw new NotFoundError(`최근 ${Math.round(months.length / 12)}년간 매매 거래가 없거나 존재하지 않는 단지입니다.`);
  }
  // 대표 메타데이터는 가장 최근 거래에서
  const meta = [...matchedTrades].sort((a, b) => b.date.localeCompare(a.date))[0];
  const jibun = normalizeJibun(meta.jibun);
  const name = normalizeName(meta.aptNm);
  // 전월세 응답에는 aptSeq가 없을 수 있어 (법정동+지번) 또는 (법정동+단지명)으로도 매칭
  const matchedRents = rt.rows.filter(
    (r) =>
      r.complexId === id ||
      (r.umdNm === meta.umdNm && ((jibun && normalizeJibun(r.jibun) === jibun) || normalizeName(r.aptNm) === name)),
  );

  // 같은 평형의 미세한 면적 차이를 하나로 묶어 거래의 평형 키를 다시 매김
  // (캐시에 들어 있는 원본 행은 건드리지 않도록 복사본에 적용)
  const keyOf = clusterAreaKeys([...matchedTrades, ...matchedRents].map((d) => d.exclusiveArea));
  const rekey = <T extends { exclusiveArea: number; areaKey: number }>(d: T): T => ({ ...d, areaKey: keyOf.get(d.exclusiveArea) ?? d.areaKey });
  const trades = matchedTrades.map(rekey);
  const rents = matchedRents.map(rekey);

  const complex: Complex = {
    id,
    name: meta.aptNm,
    region: toRegion(region),
    umdNm: meta.umdNm,
    jibun: meta.jibun,
    roadAddress: meta.roadNm,
    buildYear: meta.buildYear,
    areas: groupAreas([...trades, ...rents]),
  };
  const info = provider.name === "molit" ? await lookupInfo(complex) : undefined;
  if (info?.status === "ok") complex.households = info.households;
  return {
    source: provider.name,
    complex,
    info,
    months,
    trades: trades.map(stripTrade).sort((a, b) => b.date.localeCompare(a.date)),
    rents: rents.map(stripRent).sort((a, b) => b.date.localeCompare(a.date)),
    warnings: [...tr.warnings, ...rt.warnings],
    fetchedAt: new Date().toISOString(),
    peers: buildPeers(tr.rows, `${months[Math.max(0, months.length - 12)].slice(0, 4)}-${months[Math.max(0, months.length - 12)].slice(4)}-01`),
  };
}

/** Route Handler 공통 오류 → HTTP 응답 */
export function errorResponse(e: unknown) {
  if (e instanceof NotFoundError) return Response.json({ error: e.message, code: "not_found" }, { status: 404 });
  if (e instanceof TransactionApiError) {
    const status = e.code === "quota" || e.code === "rate" ? 429 : 502;
    return Response.json({ error: e.message, code: e.code }, { status });
  }
  console.error(e);
  return Response.json({ error: "서버에서 알 수 없는 오류가 발생했습니다.", code: "internal" }, { status: 500 });
}

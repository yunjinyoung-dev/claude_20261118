"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { latestTrade, yearOverYear } from "@/domain/aggregate";
import { COMMON_AREAS, nearestArea, serializeEntries } from "@/domain/compare";
import { formatManwon } from "@/domain/format";
import { pyeongPriceMedian } from "@/domain/metrics/insights";
import { colorOf } from "@/domain/palette";
import { COMPARE_LIMIT } from "@/domain/types";
import { useAllComplexMeta } from "@/store/complex-meta";
import { addToBasket, useCompareBasket, type BasketItem } from "@/store/compare";
import { useRecentComplexes } from "@/store/recent";
import { FormulaTip } from "@/components/ui/FormulaTip";
import { toast } from "@/components/ui/Toast";
import { extraOf } from "@/components/complex/ComplexFacts";
import { RecordBadge } from "@/components/complex/RecordBadge";
import { recordInfo, type RecordInfo } from "@/domain/metrics/neighborhood";
import { makeSeen, newTradesSince } from "@/domain/seen-trades";
import { useSeenTrades } from "@/store/seen-trades";
import { useComplexDetails, type DetailState } from "@/components/compare/useComplexDetails";
import { priceHeat, type Overheat, type PeriodChange } from "@/domain/metrics/overheat";
import { OverheatMeter, PeriodChips } from "@/components/insights/Overheat";

export const SEARCH_INPUT_ID = "complex-search-input";

interface Row {
  item: BasketItem;
  state: DetailState | undefined;
  areaKey?: number;
  latest?: { price: number; date: string; floor?: number };
  recent3?: number;
  pyeong: number | null;
  yoy: number | null;
  age: number | null;
  households: number | null;
  far?: number;
  record?: RecordInfo | null;
  fresh?: number;
  parking?: number;
  subway?: string;
  changes?: PeriodChange[];
  heat?: Overheat | null;
}

/** 홈 상단: 비교함에 담긴 단지를 같은 평형 기준으로 바로 비교 */
export function QuickCompare() {
  const { items, remove, clear } = useCompareBasket();
  const [recent] = useRecentComplexes();
  const meta = useAllComplexMeta();
  const [area, setArea] = useState(85);
  const [mounted, setMounted] = useState(false);
  const [more, setMore] = useState(false);
  useEffect(() => setMounted(true), []);

  const ids = useMemo(() => items.map((i) => i.id), [items]);
  const { states, retry } = useComplexDetails(mounted ? ids : [], 4);
  const { all: seen, mark } = useSeenTrades();
  // 처음 담긴 단지는 지금 거래를 기준으로 기록해 두고, 이후 새 거래만 표시 (상세를 열면 초기화)
  useEffect(() => {
    for (const id of ids) {
      const st = states[id];
      if (st?.status === "ok" && !seen[id]) mark(id, makeSeen(st.data.trades));
    }
  }, [ids, states, seen, mark]);

  const rows: Row[] = items.map((item) => {
    const state = states[item.id];
    if (state?.status !== "ok") return { item, state, pyeong: null, yoy: null, age: null, households: null };
    const d = state.data;
    const current = d.months[d.months.length - 1];
    const a = d.complex.areas.find((x) => x.key === item.areaKey) ?? nearestArea(d.complex.areas, area);
    const t = latestTrade(d.trades, a?.key);
    const yoy = yearOverYear(d.trades, a?.key, current);
    const ex = extraOf(d.info);
    const ph = priceHeat(d, a);
    return {
      item,
      state,
      areaKey: a?.key,
      latest: t && { price: t.price, date: t.date, floor: t.floor },
      recent3: yoy?.recent,
      pyeong: pyeongPriceMedian(d.trades, a?.key, current),
      yoy: yoy?.ratio ?? null,
      age: d.complex.buildYear ? new Date().getFullYear() - d.complex.buildYear : null,
      households: meta[item.id]?.households ?? d.complex.households ?? null,
      far: ex?.building?.status === "ok" ? ex.building.far : undefined,
      record: recordInfo(d.trades, a?.key),
      fresh: newTradesSince(d.trades, seen[item.id]).length,
      parking: ex?.parking?.perHousehold,
      changes: ph.changes,
      heat: ph.overheat,
      subway: ex?.subway?.station ? `${ex.subway.station}역${ex.subway.walk ? ` ${ex.subway.walk.replace("이내", "")}` : ""}` : undefined,
    };
  });

  // 2곳 이상일 때 항목별 1위 표시
  const best = (pick: (r: Row) => number | null, dir: "min" | "max") => {
    const vals = rows.map((r) => [r.item.id, pick(r)] as const).filter((x): x is readonly [string, number] => x[1] != null);
    if (vals.length < 2) return undefined;
    return vals.reduce((b, x) => ((dir === "min" ? x[1] < b[1] : x[1] > b[1]) ? x : b))[0];
  };
  const bestPyeong = best((r) => r.pyeong, "min");
  const calmest = best((r) => r.heat?.score ?? null, "min");
  const newest = best((r) => r.age, "min");
  const bestParking = best((r) => r.parking ?? null, "max");
  const lowFar = best((r) => r.far ?? null, "min");

  const addable = recent.filter((r) => !items.some((i) => i.id === r.id)).slice(0, 6);
  const focusSearch = () => {
    const el = document.getElementById(SEARCH_INPUT_ID) as HTMLInputElement | null;
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
    el?.focus();
  };
  const addRecent = (r: (typeof recent)[number]) => {
    const res = addToBasket({ id: r.id, name: r.name, regionLabel: r.regionLabel, umdNm: r.umdNm });
    if (res === "full") toast(`비교는 최대 ${COMPARE_LIMIT}개까지예요. 하나를 빼고 담아 주세요.`);
  };
  const compareHref = `/compare?c=${encodeURIComponent(serializeEntries(items))}&area=${area}`;

  if (!mounted) return <section className="h-28 animate-pulse rounded-2xl bg-white" />;

  // 비어 있으면 한 장짜리 안내 카드만
  if (items.length === 0) {
    return (
      <section aria-labelledby="qc-title" className="space-y-2.5">
        <h2 id="qc-title" className="text-lg font-bold">
          단지 비교
        </h2>
        <div className="space-y-3 rounded-2xl bg-white p-4">
          <div className="flex items-center justify-between gap-3">
            <p className="text-sm text-slate-600">단지를 2곳 이상 담으면 같은 평형으로 나란히 비교해요.</p>
            <button onClick={focusSearch} className="shrink-0 rounded-xl bg-blue-50 px-3 py-2 text-sm font-semibold text-blue-700 hover:bg-blue-100">
              ＋ 담기
            </button>
          </div>
          {addable.length > 0 && (
            <div className="-mx-4 flex items-center gap-1.5 overflow-x-auto px-4 text-xs">
              <span className="shrink-0 text-slate-400">최근 본</span>
              {addable.map((r) => (
                <button key={r.id} onClick={() => addRecent(r)} className="shrink-0 rounded-full bg-slate-100 px-2.5 py-1 text-slate-700 hover:bg-blue-50 hover:text-blue-700">
                  + {r.name}
                </button>
              ))}
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <section aria-labelledby="qc-title" className="space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 id="qc-title" className="text-lg font-bold">
          단지 비교 <span className="text-sm font-normal text-slate-400">{items.length}/{COMPARE_LIMIT}</span>
          <FormulaTip label="기준" formula="단지마다 고른 평형에 가장 가까운 평형으로 비교해요. 큰 숫자는 가장 최근 실거래가. 3개월·6개월·1년·3년 상승률은 최근 실거래가와 그 거래일 N개월 전 무렵의 실거래가 비교. 평당가는 최근 12개월 중간값. 과열 점수는 ⓘ에 계산식." />
        </h2>
        <div className="flex gap-0.5 text-xs" role="radiogroup" aria-label="비교 평형">
          {COMMON_AREAS.map((a) => (
            <button
              key={a.key}
              role="radio"
              aria-checked={area === a.key}
              onClick={() => setArea(a.key)}
              className={`rounded-full px-2.5 py-1 ${area === a.key ? "bg-slate-900 font-semibold text-white" : "text-slate-500 hover:bg-white"}`}
            >
              {a.label.split(" ")[0]}
            </button>
          ))}
        </div>
      </div>

      <ul className="-mx-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:px-0 lg:grid-cols-5">
        {rows.map((r) => (
          <li key={r.item.id} className="relative w-[calc(50%-4px)] min-w-40 shrink-0 snap-start rounded-2xl bg-white p-3 sm:w-auto">
            <button onClick={() => remove(r.item.id)} aria-label={`${r.item.name ?? r.item.id} 빼기`} className="absolute top-2 right-2 rounded px-1 text-slate-300 hover:bg-slate-100 hover:text-slate-600">
              ✕
            </button>
            <Link href={`/complex/${encodeURIComponent(r.item.id)}`} className="block pr-5 hover:underline">
              <p className="flex items-center gap-1.5 truncate text-sm font-semibold">
                <span className="h-2 w-2 shrink-0 rounded-full" style={{ background: colorOf(r.item.color) }} aria-hidden />
                {r.state?.status === "ok" ? r.state.data.complex.name : (r.item.name ?? r.item.id)}</p>
            </Link>
            <p className="truncate text-[11px] text-slate-500">
              {r.item.regionLabel} {r.item.umdNm}
              {r.areaKey ? ` · ${r.areaKey}㎡` : ""}
            </p>
            {!r.state || r.state.status === "loading" ? (
              <div className="mt-2 space-y-1.5">
                <div className="h-6 animate-pulse rounded bg-slate-200" />
                <div className="h-12 animate-pulse rounded bg-slate-200" />
              </div>
            ) : r.state.status === "error" ? (
              <div className="mt-2 text-xs text-rose-700">
                {r.state.message}{" "}
                <button onClick={retry} className="underline">
                  다시 시도
                </button>
              </div>
            ) : (
              <>
                {r.fresh ? (
                  <Link href={`/complex/${encodeURIComponent(r.item.id)}`} className="mt-1 inline-block rounded-full bg-blue-600 px-2 py-0.5 text-[11px] font-semibold text-white">
                    새 거래 {r.fresh}건
                  </Link>
                ) : null}
                <p className="mt-1.5 text-base leading-tight font-bold sm:text-lg">
                  {r.latest ? formatManwon(r.latest.price) : "거래 없음"} <RecordBadge short record={r.record} />
                </p>
                <p className="text-[11px] text-slate-400">{r.latest ? `최근 실거래 ${r.latest.date.slice(2).replaceAll("-", ".")}${r.latest.floor ? ` · ${r.latest.floor}층` : ""}` : "이 평형 거래가 없어요"}</p>
                {r.changes && (
                  <div className="mt-2 rounded-lg bg-slate-50 px-2 py-1.5">
                    <PeriodChips changes={r.changes} />
                  </div>
                )}
                <div className="mt-2">
                  <OverheatMeter compact o={r.heat ?? null} badge={calmest === r.item.id ? "덜 과열" : undefined} />
                </div>
                <dl className="mt-2 space-y-0.5 text-[11px]">
                  <Metric label="평당가" value={r.pyeong != null ? formatManwon(r.pyeong) : "–"} badge={bestPyeong === r.item.id ? "최저" : undefined} />
                  <Metric label="연식" value={r.age != null ? `${r.age}년차` : "–"} badge={newest === r.item.id ? "가장 새것" : undefined} />
                  <Metric label="세대수" value={r.households ? `${r.households.toLocaleString()}세대` : "–"} />
                  {more && <Metric label="3개월 중간값" value={r.recent3 != null ? formatManwon(r.recent3) : "–"} />}
                  {more && <Metric label="세대당 주차" value={r.parking != null ? `${r.parking.toFixed(2)}대` : "–"} badge={bestParking === r.item.id ? "최고" : undefined} />}
                  {more && r.far != null && <Metric label="용적률" value={`${r.far}%`} badge={lowFar === r.item.id ? "최저" : undefined} />}
                  {more && r.subway && <Metric label="지하철" value={<span className="truncate">{r.subway}</span>} />}
                </dl>
              </>
            )}
          </li>
        ))}
        {items.length < COMPARE_LIMIT && (
          <li className="w-[calc(50%-4px)] min-w-40 shrink-0 snap-start sm:w-auto">
            <button
              onClick={focusSearch}
              className="flex h-full min-h-24 w-full flex-col items-center justify-center gap-1 rounded-2xl bg-white/60 p-2.5 text-xs text-slate-500 hover:bg-white hover:text-blue-600"
            >
              <span className="text-xl leading-none">＋</span>
              {items.length === 1 ? "하나 더 담으면 나란히 비교돼요" : "단지 추가"}
            </button>
          </li>
        )}
      </ul>

      {addable.length > 0 && items.length < COMPARE_LIMIT && (
        <div className="-mx-4 flex items-center gap-1.5 overflow-x-auto px-4 text-xs">
          <span className="shrink-0 text-slate-400">최근 본</span>
          {addable.map((r) => (
            <button key={r.id} onClick={() => addRecent(r)} className="shrink-0 rounded-full bg-white px-2.5 py-1 text-slate-700 hover:bg-blue-50 hover:text-blue-700">
              + {r.name}
            </button>
          ))}
        </div>
      )}

      {(
        <div className="flex items-center gap-2">
          <button onClick={() => setMore((m) => !m)} aria-expanded={more} className="shrink-0 rounded-xl bg-white px-3 py-2.5 text-xs text-slate-600 hover:bg-slate-50">
            {more ? "항목 접기" : "항목 더보기"}
          </button>
          <Link
            href={compareHref}
            className={`flex-1 rounded-xl py-2.5 text-center text-sm font-semibold ${items.length >= 2 ? "bg-blue-600 text-white hover:bg-blue-700" : "bg-white text-slate-400"}`}
          >
            자세히 비교 →
          </Link>
          <button onClick={clear} className="shrink-0 px-2 text-xs text-slate-500 hover:text-slate-800">
            비우기
          </button>
        </div>
      )}
    </section>
  );
}

function Metric({ label, value, badge }: { label: string; value: React.ReactNode; badge?: string }) {
  return (
    <div className="flex items-center justify-between gap-1">
      <dt className="shrink-0 whitespace-nowrap text-slate-500">{label}</dt>
      <dd className="flex min-w-0 items-center justify-end gap-1 text-right font-medium">
        {badge && <span className="shrink-0 rounded bg-blue-100 px-1 text-[10px] whitespace-nowrap text-blue-700">{badge}</span>}
        {value}
      </dd>
    </div>
  );
}

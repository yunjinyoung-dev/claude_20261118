"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { median, validTrades } from "@/domain/aggregate";
import { COMMON_AREAS, nearestArea, parseEntries, serializeEntries } from "@/domain/compare";
import { recentMonths, ymOf } from "@/domain/dates";
import { sqmToPyeong } from "@/domain/format";
import { colorOf } from "@/domain/palette";
import { regionLabel } from "@/domain/regions";
import { COMPARE_LIMIT } from "@/domain/types";
import { useAllManualListings } from "@/providers/listings/manual";
import { useAllComplexMeta } from "@/store/complex-meta";
import { useCompareBasket, type BasketItem } from "@/store/compare";
import { ComplexSearch } from "@/components/search/ComplexSearch";
import { SampleBanner } from "@/components/ui/SampleBanner";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, Notice, Warnings } from "@/components/ui/States";
import { toast } from "@/components/ui/Toast";
import type { ChartSeries } from "./CompareChart";
import { CompareTable, type TableColumn } from "./CompareTable";
import { useComplexDetails } from "./useComplexDetails";
import { columnMetrics } from "./columnMetrics";

// 차트 라이브러리가 커서 화면이 뜬 뒤 따로 받는다
const CompareChart = dynamic(() => import("./CompareChart").then((m) => m.CompareChart), { ssr: false, loading: () => <Skeleton className="h-72" /> });
const CompareInsights = dynamic(() => import("./CompareInsights").then((m) => m.CompareInsights), { ssr: false, loading: () => <Skeleton className="h-72" /> });

const PERIODS = [1, 3, 5] as const;
type Metric = "price" | "pyeong";

/**
 * 비교 화면. 비교함(localStorage)이 원본이고 URL(?c=...)은 그 복사본이라 링크로 공유된다.
 * 공유 링크로 들어오면 그 목록을 비교함으로 불러온다.
 */
export function CompareView() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const { items, replace } = useCompareBasket();
  const [ready, setReady] = useState(false);
  const initial = useRef(params.get("c"));

  const yearsParam = Number(params.get("years"));
  const years = (PERIODS as readonly number[]).includes(yearsParam) ? yearsParam : 3;
  const commonArea = Number(params.get("area")) || 85;
  const metric: Metric = params.get("metric") === "pyeong" ? "pyeong" : "price";

  // 1) 처음 들어올 때: URL 목록이 있으면 비교함으로 불러오기
  useEffect(() => {
    const fromUrl = parseEntries(initial.current);
    if (fromUrl.length) {
      const same = serializeEntries(fromUrl) === serializeEntries(items);
      if (!same) {
        replace(fromUrl.map((e) => ({ ...items.find((i) => i.id === e.id), ...e })));
        if (items.length) toast("공유받은 비교 목록을 비교함으로 불러왔어요.");
      }
    }
    setReady(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2) 비교함이 바뀌면 URL에 반영 (공유 가능)
  const setParam = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) (v == null ? next.delete(k) : next.set(k, v));
    router.replace(`${pathname}?${next}`, { scroll: false });
  };
  const serialized = serializeEntries(items);
  useEffect(() => {
    if (!ready) return;
    if (params.get("c") !== serialized) setParam({ c: serialized || null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, serialized]);

  const ids = useMemo(() => items.map((i) => i.id), [items]);
  // 3년 상승률·과열 점수용으로 최소 4년치를 받는다 (차트 기간은 따로)
  const { states, retry } = useComplexDetails(ready ? ids : [], Math.max(years, 4));
  const listings = useAllManualListings();
  const meta = useAllComplexMeta();

  // 이름이 비어 있는 항목(공유 링크로 들어온 것)은 불러온 데이터로 채움
  useEffect(() => {
    let changed = false;
    const next = items.map((i) => {
      const s = states[i.id];
      if (!i.name && s?.status === "ok") {
        changed = true;
        const c = s.data.complex;
        return { ...i, name: c.name, regionLabel: regionLabel(c.region), umdNm: c.umdNm };
      }
      return i;
    });
    if (changed) replace(next);
  }, [states, items, replace]);

  const update = (fn: (prev: BasketItem[]) => BasketItem[]) => replace(fn(items));

  const columns: TableColumn[] = items.map((i) => {
    const s = states[i.id];
    const areas = s?.status === "ok" ? s.data.complex.areas : [];
    const area = areas.find((a) => a.key === i.areaKey) ?? nearestArea(areas, commonArea);
    return { id: i.id, color: colorOf(i.color), state: s, area, listings: listings.filter((l) => l.complexId === i.id), households: meta[i.id]?.households ?? (s?.status === "ok" ? s.data.complex.households : undefined) };
  });

  const months = useMemo(() => recentMonths(years * 12), [years]);
  const series: ChartSeries[] = columns
    .filter((c) => c.state?.status === "ok")
    .map((c) => {
      const data = c.state!.status === "ok" ? c.state!.data : null!;
      const byMonth = new Map<string, number[]>();
      for (const t of validTrades(data.trades)) {
        if (t.areaKey !== c.area?.key) continue;
        const v = metric === "pyeong" ? t.price / sqmToPyeong(t.exclusiveArea) : t.price;
        const ym = ymOf(t.date);
        byMonth.set(ym, [...(byMonth.get(ym) ?? []), v]);
      }
      return {
        id: c.id,
        name: `${data.complex.name} ${c.area ? `${c.area.key}㎡` : ""}`,
        color: c.color,
        values: new Map(months.map((m) => [m, byMonth.has(m) ? Math.round(median(byMonth.get(m)!)!) : null])),
        counts: new Map(months.map((m) => [m, byMonth.get(m)?.length ?? 0])),
      };
    });

  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share && /Mobi/i.test(navigator.userAgent)) await navigator.share({ title: "아파트 비교", url });
      else {
        await navigator.clipboard.writeText(url);
        toast("비교 링크를 복사했어요.");
      }
    } catch {
      /* 공유 취소 */
    }
  };

  const anySample = columns.some((c) => c.state?.status === "ok" && c.state.data.source === "sample");
  const warnings = [...new Set(columns.flatMap((c) => (c.state?.status === "ok" ? c.state.data.warnings : [])))];
  const allAreasMismatch = columns.filter((c) => c.area && Math.abs(c.area.key - commonArea) > 10);

  if (!ready) return null;

  return (
    <div className="space-y-5">
      <header className="flex min-h-9 flex-wrap items-center justify-between gap-2 pr-12">
        <h1 className="text-[22px] font-extrabold tracking-tight">
          단지 비교{" "}
          <span className="text-base font-normal text-slate-400">
            {items.length}/{COMPARE_LIMIT}
          </span>
        </h1>
        {items.length > 0 && (
          <button onClick={share} className="rounded-full bg-white px-3 py-1.5 text-sm font-medium hover:bg-slate-100">
            🔗 링크 공유
          </button>
        )}
      </header>

      {anySample && <SampleBanner />}
      <Warnings items={warnings} />

      {items.length === 0 ? (
        <EmptyState title="비교함이 비어 있어요">아래에서 단지를 검색해 &lsquo;+ 비교&rsquo;를 누르면 최대 5개까지 담을 수 있어요.</EmptyState>
      ) : (
        <>
          {/* 공통 기준 */}
          <section className="flex flex-wrap items-center gap-2 text-sm">
            <span className="text-slate-500">같은 평형 기준</span>
            {COMMON_AREAS.map((a) => (
              <button
                key={a.key}
                onClick={() => {
                  update((prev) => prev.map((p) => ({ ...p, areaKey: undefined })));
                  setParam({ area: String(a.key) });
                }}
                aria-pressed={commonArea === a.key}
                className={`rounded-full px-3 py-1 ring-1 ${commonArea === a.key ? "bg-blue-600 text-white ring-blue-600" : "bg-white ring-slate-300 hover:bg-slate-100"}`}
              >
                {a.label}
              </button>
            ))}
            <span className="text-xs text-slate-400">단지마다 가장 가까운 평형을 고릅니다. 표 위에서 단지별로 바꿀 수 있어요.</span>
          </section>
          {allAreasMismatch.length > 0 && (
            <Notice>
              {allAreasMismatch.map((c) => (c.state?.status === "ok" ? c.state.data.complex.name : c.id)).join(", ")}에는 비슷한 평형이 없어 {allAreasMismatch.map((c) => `${c.area!.key}㎡`).join(", ")}로 비교합니다.
            </Notice>
          )}

          {/* 차트 */}
          <section className="rounded-2xl bg-white p-4">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold">실거래가 추이</h2>
              <div className="flex gap-2">
                <Segmented
                  label="지표"
                  value={metric}
                  options={[
                    ["price", "거래가"],
                    ["pyeong", "평당가"],
                  ]}
                  onChange={(v) => setParam({ metric: v === "price" ? null : v })}
                />
                <Segmented label="기간" value={String(years)} options={PERIODS.map((p) => [String(p), `${p}년`])} onChange={(v) => setParam({ years: v })} />
              </div>
            </div>
            {columns.some((c) => !c.state || c.state.status === "loading") && series.length === 0 ? (
              <div className="h-72 animate-pulse rounded-lg bg-slate-100" />
            ) : (
              <CompareChart months={months} series={series} unit={metric === "pyeong" ? "전용 3.3㎡당" : "거래가"} />
            )}
          </section>

          {/* 인사이트 */}
          <section className="rounded-2xl bg-white p-4">
            <h2 className="mb-3 font-semibold">인사이트</h2>
            <CompareInsights metrics={columns.map(columnMetrics).filter((m) => m != null)} />
          </section>

          {/* 표 */}
          <section className="rounded-2xl bg-white p-4">
            <h2 className="mb-3 font-semibold">한눈에 비교</h2>
            <CompareTable
              columns={columns}
              onAreaChange={(id, key) => update((prev) => prev.map((p) => (p.id === id ? { ...p, areaKey: key } : p)))}
              onRemove={(id) => update((prev) => prev.filter((p) => p.id !== id))}
              onRetry={retry}
            />
          </section>
        </>
      )}

      {items.length < COMPARE_LIMIT && (
        <section className="space-y-2">
          <h2 className="font-semibold">단지 추가</h2>
          <ComplexSearch />
        </section>
      )}
    </div>
  );
}

function Segmented({ label, value, options, onChange }: { label: string; value: string; options: (readonly [string, string])[]; onChange: (v: string) => void }) {
  return (
    <div className="flex rounded-lg bg-slate-100 p-0.5 text-sm whitespace-nowrap" role="radiogroup" aria-label={label}>
      {options.map(([v, l]) => (
        <button key={v} role="radio" aria-checked={value === v} onClick={() => onChange(v)} className={`rounded-md px-2.5 py-1 ${value === v ? "bg-white font-semibold shadow-sm" : "text-slate-500"}`}>
          {l}
        </button>
      ))}
    </div>
  );
}

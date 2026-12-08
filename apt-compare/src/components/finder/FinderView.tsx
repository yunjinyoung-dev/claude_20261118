"use client";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import {
  AGE_RANGES,
  finderQueryString,
  HOUSEHOLD_RANGES,
  parseFinderQuery,
  PRICE_RANGES,
  priceOf,
  PYEONG_RANGES,
  pyeongType,
  type FinderHit,
  type FinderQuery,
  type FinderSort,
  type Range,
} from "@/domain/finder";
import { formatManwon } from "@/domain/format";
import { shortSido } from "@/domain/regions";
import type { Region } from "@/domain/types";
import { AddToCompareButton } from "@/components/compare/AddToCompareButton";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";

type Hit = FinderHit & { regionLabel: string };
type Resp = { total: number; offset: number; results: Hit[]; info: { builtAt: string; months: [string, string]; complexes: number; householdsKnown: number } };

const SORTS: [FinderSort, string][] = [
  ["price_asc", "가격 낮은 순"],
  ["price_desc", "가격 높은 순"],
  ["households", "세대수 많은 순"],
  ["newest", "신축 순"],
  ["deals", "거래 많은 순"],
];

/** "수원시 장안구" → "수원시" (구가 있는 시) */
const cityOf = (sigungu: string) => (sigungu.includes(" ") ? sigungu.split(" ")[0] : null);

export function FinderView({ regions }: { regions: Region[] }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const q = useMemo(() => parseFinderQuery(new URLSearchParams(params.toString())), [params]);
  const qs = finderQueryString(q);

  const sidos = useMemo(() => [...new Set(regions.map((r) => r.sido))], [regions]);
  const firstSido = q.regions.length ? regions.find((r) => r.lawdCd === q.regions[0])?.sido : undefined;
  const [sido, setSido] = useState(firstSido ?? "서울특별시");

  const [data, setData] = useState<Resp | null>(null);
  const [state, setState] = useState<"idle" | "loading" | "error">("idle");
  const [more, setMore] = useState(false);

  const update = (patch: Partial<FinderQuery>) => {
    const next = finderQueryString({ ...q, ...patch });
    router.replace(next ? `${pathname}?${next}` : pathname, { scroll: false });
  };
  const toggle = (k: "price" | "pyeong" | "households" | "age" | "regions", key: string) => {
    const cur = q[k];
    update({ [k]: cur.includes(key) ? cur.filter((x) => x !== key) : [...cur, key] });
  };

  // 조건이 바뀌면 0.3초 뒤 조회
  useEffect(() => {
    const ctrl = new AbortController();
    setState("loading");
    const t = setTimeout(() => {
      fetch(`/api/finder?${qs}`, { signal: ctrl.signal })
        .then((r) => r.json() as Promise<Resp>)
        .then((d) => {
          setData(d);
          setState("idle");
        })
        .catch((e) => (e as Error).name !== "AbortError" && setState("error"));
    }, 300);
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [qs]);

  const loadMore = async () => {
    if (!data) return;
    setMore(true);
    try {
      const d = (await (await fetch(`/api/finder?${qs}&offset=${data.results.length}`)).json()) as Resp;
      setData({ ...d, results: [...data.results, ...d.results] });
    } finally {
      setMore(false);
    }
  };

  const inSido = regions.filter((r) => r.sido === sido);
  const cities = [...new Set(inSido.map((r) => cityOf(r.sigungu)).filter(Boolean))] as string[];
  const allSidoOn = inSido.every((r) => q.regions.includes(r.lawdCd));
  const setMany = (codes: string[], on: boolean) => update({ regions: on ? [...new Set([...q.regions, ...codes])] : q.regions.filter((c) => !codes.includes(c)) });
  const label = (code: string) => {
    const r = regions.find((x) => x.lawdCd === code);
    return r ? (r.sido === r.sigungu ? shortSido(r.sido) : `${shortSido(r.sido)} ${r.sigungu}`) : code;
  };
  const anyFilter = qs.length > 0;

  return (
    <div className="space-y-4">
      <Link href="/" className="inline-block text-sm text-slate-500 hover:text-slate-800">
        ← 홈
      </Link>
      <header>
        <h1 className="text-xl font-bold">조건으로 아파트 찾기</h1>
        <p className="text-sm text-slate-500">지역·가격대·평형·세대수·연식을 여러 개 골라 보세요. 같은 항목은 &lsquo;또는&rsquo;, 항목끼리는 &lsquo;그리고&rsquo;로 찾아요.</p>
      </header>

      <section className="space-y-4 rounded-xl bg-white p-4 ring-1 ring-slate-200">
        {/* 지역 */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold">지역 {q.regions.length > 0 && <span className="font-normal text-slate-500">{q.regions.length}곳</span>}</h2>
            {q.regions.length > 0 && (
              <button onClick={() => update({ regions: [] })} className="text-xs text-slate-500 hover:text-slate-800">
                지역 초기화
              </button>
            )}
          </div>
          <div className="-mx-4 flex gap-1 overflow-x-auto px-4 pb-1">
            {sidos.map((s) => {
              const n = regions.filter((r) => r.sido === s && q.regions.includes(r.lawdCd)).length;
              return (
                <button key={s} onClick={() => setSido(s)} className={`shrink-0 rounded-lg px-2.5 py-1 text-sm ${sido === s ? "bg-slate-900 font-semibold text-white" : "bg-slate-100 text-slate-600 hover:bg-slate-200"}`}>
                  {shortSido(s)}
                  {n > 0 && <span className="ml-1 rounded-full bg-blue-600 px-1.5 text-[10px] text-white">{n}</span>}
                </button>
              );
            })}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <Chip on={allSidoOn} onClick={() => setMany(inSido.map((r) => r.lawdCd), !allSidoOn)} strong>
              {shortSido(sido)} 전체
            </Chip>
            {cities.map((c) => {
              const codes = inSido.filter((r) => cityOf(r.sigungu) === c).map((r) => r.lawdCd);
              const on = codes.every((x) => q.regions.includes(x));
              return (
                <Chip key={c} on={on} onClick={() => setMany(codes, !on)} strong>
                  {c} 전체
                </Chip>
              );
            })}
            {inSido
              .filter((r) => r.sigungu !== r.sido)
              .map((r) => (
                <Chip key={r.lawdCd} on={q.regions.includes(r.lawdCd)} onClick={() => toggle("regions", r.lawdCd)}>
                  {r.sigungu}
                </Chip>
              ))}
          </div>
          {q.regions.length > 0 && (
            <div className="flex flex-wrap gap-1">
              {q.regions.slice(0, 12).map((c) => (
                <button key={c} onClick={() => toggle("regions", c)} className="rounded-full bg-blue-50 px-2 py-0.5 text-xs text-blue-800 hover:bg-blue-100">
                  {label(c)} ✕
                </button>
              ))}
              {q.regions.length > 12 && <span className="text-xs text-slate-500">외 {q.regions.length - 12}곳</span>}
            </div>
          )}
        </div>

        <ChipGroup title="가격대" hint={q.basis === "median" ? "평형별 최근 12개월 중간값" : "평형별 가장 최근 거래가"} ranges={PRICE_RANGES} selected={q.price} onToggle={(k) => toggle("price", k)}>
          <Segment
            value={q.basis}
            options={[
              ["median", "12개월 중간값"],
              ["last", "최근 거래가"],
            ]}
            onChange={(v) => update({ basis: v as FinderQuery["basis"] })}
          />
        </ChipGroup>
        <ChipGroup title="평형" hint="공급면적 기준 추정 (전용 59㎡ ≈ 24평형, 84㎡ ≈ 34평형)" ranges={PYEONG_RANGES} selected={q.pyeong} onToggle={(k) => toggle("pyeong", k)} />
        <ChipGroup title="세대수" hint="건축물대장 기준 · 여러 필지에 걸친 단지는 일부만 잡힐 수 있음" ranges={HOUSEHOLD_RANGES} selected={q.households} onToggle={(k) => toggle("households", k)}>
          {q.households.length > 0 && (
            <label className="flex items-center gap-1 text-xs text-slate-600">
              <input type="checkbox" checked={q.includeUnknownHouseholds} onChange={(e) => update({ includeUnknownHouseholds: e.target.checked })} />
              세대수 모르는 단지도 포함
            </label>
          )}
        </ChipGroup>
        <ChipGroup title="연식" ranges={AGE_RANGES} selected={q.age} onToggle={(k) => toggle("age", k)} />

        <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3 text-sm">
          <span className="text-xs text-slate-500">평형별 거래</span>
          <Segment
            value={String(q.minDeals)}
            options={[
              ["1", "1건 이상"],
              ["2", "2건 이상"],
              ["3", "3건 이상"],
            ]}
            onChange={(v) => update({ minDeals: Number(v) })}
          />
          {anyFilter && (
            <button onClick={() => router.replace(pathname, { scroll: false })} className="ml-auto text-xs text-slate-500 hover:text-slate-800">
              조건 모두 지우기
            </button>
          )}
        </div>
      </section>

      {/* 결과 */}
      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm">
            {data ? (
              <>
                <b className="text-lg">{data.total.toLocaleString("ko-KR")}</b>개 단지
                {state === "loading" && <span className="ml-1 text-xs text-slate-400">찾는 중…</span>}
              </>
            ) : (
              "찾는 중…"
            )}
          </p>
          <select value={q.sort} onChange={(e) => update({ sort: e.target.value as FinderSort })} aria-label="정렬" className="rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-sm">
            {SORTS.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>

        {state === "error" && <ErrorState message="조회하지 못했어요." onRetry={() => update({})} />}
        {!data && state === "loading" && (
          <div className="space-y-2">
            {[0, 1, 2].map((i) => (
              <Skeleton key={i} className="h-24" />
            ))}
          </div>
        )}
        {data && data.total === 0 && <EmptyState title="조건에 맞는 단지가 없어요">가격대나 평형을 하나 더 골라 보세요.</EmptyState>}
        {data && data.total > 0 && (
          <ul className={`space-y-2 transition-opacity ${state === "loading" ? "opacity-50" : ""}`}>
            {data.results.map((h) => (
              <ResultCard key={h.id} h={h} basis={q.basis} />
            ))}
          </ul>
        )}
        {data && data.results.length < data.total && (
          <button onClick={loadMore} disabled={more} className="w-full rounded-lg bg-white py-2 text-sm text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50">
            {more ? "불러오는 중…" : `더 보기 (${(data.total - data.results.length).toLocaleString("ko-KR")}곳 남음)`}
          </button>
        )}
        {data && (
          <p className="text-[11px] text-slate-400">
            {data.info.months[0].slice(0, 4)}.{data.info.months[0].slice(4)}~{data.info.months[1].slice(0, 4)}.{data.info.months[1].slice(4)} 국토교통부 매매 실거래(해제 제외) 기준,{" "}
            {data.info.builtAt.slice(0, 10)} 집계. 최근 12개월 거래가 있는 단지 {data.info.complexes.toLocaleString("ko-KR")}곳 중 세대수 확인 {data.info.householdsKnown.toLocaleString("ko-KR")}곳.
          </p>
        )}
      </section>
    </div>
  );
}

function ResultCard({ h, basis }: { h: Hit; basis: FinderQuery["basis"] }) {
  const age = h.buildYear ? new Date().getFullYear() - h.buildYear : undefined;
  return (
    <li className="rounded-xl bg-white p-3 ring-1 ring-slate-200">
      <div className="flex items-start gap-2">
        <Link href={`/complex/${encodeURIComponent(h.id)}`} className="min-w-0 flex-1 hover:underline">
          <p className="truncate font-semibold">{h.name}</p>
          <p className="truncate text-xs text-slate-500">
            {h.regionLabel} {h.umdNm} · {h.buildYear ? `${h.buildYear}년 (${age}년차)` : "준공 미상"} · {h.households ? `${h.households.toLocaleString("ko-KR")}세대` : "세대수 미확인"}
          </p>
        </Link>
        <AddToCompareButton compact item={{ id: h.id, name: h.name, regionLabel: h.regionLabel, umdNm: h.umdNm }} />
      </div>
      <ul className="mt-2 space-y-1">
        {h.areas.map((a) => (
          <li key={a.exclusive} className="flex flex-wrap items-baseline justify-between gap-x-2 rounded-lg bg-slate-50 px-2.5 py-1.5 text-sm">
            <span className="shrink-0 text-slate-600">
              {Math.round(a.exclusive)}㎡ <span className="text-xs text-slate-400">({pyeongType(a.exclusive)}평형)</span>
            </span>
            <span className="text-right">
              <b>{formatManwon(priceOf(a, basis))}</b>
              <span className="ml-1 text-xs text-slate-500">
                {basis === "median" ? `최근 ${formatManwon(a.last)} (${a.lastDate.slice(2, 7).replace("-", ".")})` : `중간 ${formatManwon(a.median)}`} · {a.count}건
              </span>
            </span>
          </li>
        ))}
      </ul>
    </li>
  );
}

function Chip({ on, onClick, children, strong }: { on: boolean; onClick: () => void; children: React.ReactNode; strong?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={on}
      className={`rounded-full px-3 py-1 text-sm ring-1 ${on ? "bg-blue-600 text-white ring-blue-600" : `bg-white ring-slate-300 hover:bg-slate-100 ${strong ? "font-semibold text-slate-800" : "text-slate-700"}`}`}
    >
      {children}
    </button>
  );
}

function ChipGroup({ title, hint, ranges, selected, onToggle, children }: { title: string; hint?: string; ranges: Range[]; selected: string[]; onToggle: (k: string) => void; children?: React.ReactNode }) {
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {hint && <span className="text-[11px] text-slate-400">{hint}</span>}
        <div className="ml-auto">{children}</div>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {ranges.map((r) => (
          <Chip key={r.key} on={selected.includes(r.key)} onClick={() => onToggle(r.key)}>
            {r.label}
          </Chip>
        ))}
      </div>
    </div>
  );
}

function Segment({ value, options, onChange }: { value: string; options: [string, string][]; onChange: (v: string) => void }) {
  return (
    <div className="flex rounded-lg bg-slate-100 p-0.5 text-xs whitespace-nowrap" role="radiogroup">
      {options.map(([v, l]) => (
        <button key={v} role="radio" aria-checked={value === v} onClick={() => onChange(v)} className={`rounded-md px-2 py-1 ${value === v ? "bg-white font-semibold shadow-sm" : "text-slate-500"}`}>
          {l}
        </button>
      ))}
    </div>
  );
}

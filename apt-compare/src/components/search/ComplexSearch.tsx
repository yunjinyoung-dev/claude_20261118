"use client";
import Link from "next/link";
import { useState } from "react";
import type { ApiError, ComplexSearchResponse } from "@/domain/api";
import { regionLabel } from "@/domain/regions";
import type { Region } from "@/domain/types";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState, Notice } from "@/components/ui/States";
import { SampleBanner } from "@/components/ui/SampleBanner";
import { SEARCH_INPUT_ID } from "@/components/home/QuickCompare";
import { AddToCompareButton } from "@/components/compare/AddToCompareButton";

type State =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "error"; message: string }
  | { kind: "done"; data: ComplexSearchResponse };

export function ComplexSearch() {
  const [q, setQ] = useState("");
  const [state, setState] = useState<State>({ kind: "idle" });
  const [lastQuery, setLastQuery] = useState<{ q: string; lawdCd?: string }>({ q: "" });

  async function run(query: string, lawdCd?: string) {
    if (!query.trim() && !lawdCd) return;
    setLastQuery({ q: query, lawdCd });
    setState({ kind: "loading" });
    try {
      const params = new URLSearchParams({ q: query });
      if (lawdCd) params.set("lawdCd", lawdCd);
      const res = await fetch(`/api/complexes?${params}`);
      const json = await res.json();
      if (!res.ok) throw new Error((json as ApiError).error);
      setState({ kind: "done", data: json as ComplexSearchResponse });
    } catch (e) {
      setState({ kind: "error", message: (e as Error).message || "검색 중 오류가 발생했습니다." });
    }
  }

  /** 모호한 지역을 고르면: 검색어에서 지역 단어를 빼지 않아도 서버가 lawdCd 우선으로 처리 */
  const pickRegion = (r: Region) => run(q, r.lawdCd);

  return (
    <section className="space-y-3">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          run(q);
        }}
        className="relative"
      >
        <svg aria-hidden viewBox="0 0 24 24" className="pointer-events-none absolute top-1/2 left-4 h-5 w-5 -translate-y-1/2 text-slate-400" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <input
          type="search"
          enterKeyHint="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="단지명이나 주소로 검색"
          id={SEARCH_INPUT_ID}
          aria-label="단지 검색 (예: 헬리오시티, 서초 래미안, 방화대로45길 32)"
          title="예: 헬리오시티, 서초 래미안, 방화대로45길 32"
          className="h-13 w-full rounded-2xl bg-white pr-20 pl-11 text-base shadow-[0_1px_3px_rgb(15_23_42/0.08)] outline-none placeholder:text-slate-400 focus:ring-2 focus:ring-blue-500/40"
        />
        <button className="absolute top-1/2 right-2 h-9 -translate-y-1/2 rounded-xl bg-blue-600 px-3.5 text-sm font-semibold text-white hover:bg-blue-700">검색</button>
      </form>

      {state.kind === "loading" && (
        <div className="space-y-2" aria-label="불러오는 중">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-16" />
          ))}
          <p className="text-xs text-slate-500">해당 지역 최근 12개월 실거래를 불러오는 중… (처음 한 번은 몇 초 걸릴 수 있어요)</p>
        </div>
      )}
      {state.kind === "error" && <ErrorState message={state.message} onRetry={() => run(lastQuery.q, lastQuery.lawdCd)} />}
      {state.kind === "done" && <Results data={state.data} onPickRegion={pickRegion} />}
    </section>
  );
}

function Results({ data, onPickRegion }: { data: ComplexSearchResponse; onPickRegion: (r: Region) => void }) {
  if (data.status === "need_region" || data.status === "not_found") return <Notice>{data.message}</Notice>;
  if (data.status === "ambiguous") {
    return (
      <div className="space-y-2">
        <p className="text-sm text-slate-600">어느 지역인가요?</p>
        <div className="flex flex-wrap gap-2">
          {data.regions.map((r) => (
            <button
              key={r.lawdCd}
              onClick={() => onPickRegion(r)}
              className="rounded-full bg-white px-3 py-1.5 text-sm ring-1 ring-slate-300 hover:bg-slate-100"
            >
              {regionLabel(r)}
            </button>
          ))}
        </div>
      </div>
    );
  }
  return (
    <div className="space-y-2">
      {data.source === "sample" && <SampleBanner />}
      {data.warnings.map((w) => (
        <Notice key={w}>{w}</Notice>
      ))}
      <p className="text-xs text-slate-500">
        {data.scope === "index" ? (
          <>
            전국 {data.total.toLocaleString("ko-KR")}곳{data.total > data.complexes.length ? ` 중 ${data.complexes.length}곳` : ""} (이름이 잘 맞는 순)
            {data.total > data.complexes.length && " · 지역명을 함께 넣으면 좁혀져요"}
          </>
        ) : (
          <>
            {data.region ? regionLabel(data.region) : ""}
            {data.dong ? ` ${data.dong}` : ""} · 최근 12개월 매매가 있었던 단지 {data.total}곳 (거래 많은 순)
          </>
        )}
      </p>
      {data.complexes.length === 0 ? (
        <EmptyState title="조건에 맞는 단지가 없어요">
          최근 12개월 동안 매매가 없는 단지는 검색되지 않습니다. 단지명을 줄이거나 도로명주소(예: 방화대로45길 32)로 검색해 보세요.
        </EmptyState>
      ) : (
        <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white shadow-[0_1px_3px_rgb(15_23_42/0.08)]">
          {data.complexes.map((c) => (
            <li key={c.id} className="flex items-center gap-2 pr-3 hover:bg-slate-50">
              <Link href={`/complex/${encodeURIComponent(c.id)}`} className="flex min-w-0 flex-1 items-center justify-between gap-3 py-3 pl-4">
                <div className="min-w-0">
                  <p className="truncate font-medium">{c.name}</p>
                  <p className="text-xs text-slate-500">
                    {regionLabel(c.region)} {c.umdNm}
                    {c.jibun ? ` ${c.jibun}` : ""}
                    {c.buildYear ? ` · ${c.buildYear}년 준공` : ""}
                    {c.roadAddress && <span className="block truncate text-slate-400">{c.roadAddress}</span>}
                  </p>
                </div>
                <span className="shrink-0 text-right text-xs text-slate-500">
                  1년 거래
                  <br />
                  {c.tradeCount}건
                </span>
              </Link>
              <AddToCompareButton compact item={{ id: c.id, name: c.name, regionLabel: regionLabel(c.region), umdNm: c.umdNm }} />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

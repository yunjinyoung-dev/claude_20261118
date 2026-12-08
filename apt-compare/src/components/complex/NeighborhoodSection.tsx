"use client";
import Link from "next/link";
import { useMemo } from "react";
import type { ComplexDetailResponse } from "@/domain/api";
import { formatManwon } from "@/domain/format";
import {
  AREA_BAND_LABEL,
  areaBand,
  NEIGHBORHOOD_FORMULA,
  rankByPyeong,
  SIMILAR_FORMULA,
  similarComplexes,
  type RankInfo,
} from "@/domain/metrics/neighborhood";
import { regionLabel } from "@/domain/regions";
import type { AreaType } from "@/domain/types";
import { AddToCompareButton } from "@/components/compare/AddToCompareButton";
import { Delta } from "@/components/ui/Delta";
import { FormulaTip } from "@/components/ui/FormulaTip";

/** 단지 상세: 같은 동·구 안에서의 평당가 순위 + 비슷한 단지 */
export function NeighborhoodSection({ data, area }: { data: ComplexDetailResponse; area?: AreaType }) {
  const c = data.complex;
  const band = area ? areaBand(area.exclusiveArea) : undefined;
  const m = useMemo(() => {
    if (!data.peers || !band) return null;
    return {
      dong: rankByPyeong(data.peers, c.id, band, c.umdNm),
      gu: rankByPyeong(data.peers, c.id, band),
      similar: similarComplexes(data.peers, c.id, band),
    };
  }, [data.peers, band, c.id, c.umdNm]);

  if (!m || !band || (!m.dong && !m.gu && m.similar.length === 0)) return null;
  const gu = c.region.sigungu;

  return (
    <section className="space-y-4 rounded-xl bg-white p-4 ring-1 ring-slate-200">
      <h2 className="font-semibold">
        동네 비교 <span className="text-xs font-normal text-slate-500">전용 {AREA_BAND_LABEL[band]} · 최근 12개월 평당가</span>
        <FormulaTip formula={NEIGHBORHOOD_FORMULA} />
      </h2>

      <div className="grid gap-3 sm:grid-cols-2">
        {m.dong && <RankBar title={`${c.umdNm} 안에서`} r={m.dong} />}
        {m.gu && <RankBar title={`${gu} 안에서`} r={m.gu} />}
      </div>

      {m.similar.length > 0 && (
        <div>
          <h3 className="mb-1.5 flex items-center text-sm font-semibold">
            비슷한 단지
            <FormulaTip formula={SIMILAR_FORMULA} />
          </h3>
          <ul className="divide-y divide-slate-100">
            {m.similar.map((s) => (
              <li key={s.peer.id} className="flex items-center gap-2 py-2">
                <Link href={`/complex/${encodeURIComponent(s.peer.id)}`} className="min-w-0 flex-1 hover:underline">
                  <p className="truncate text-sm font-medium">{s.peer.name}</p>
                  <p className="truncate text-xs text-slate-500">
                    {s.peer.umdNm}
                    {s.sameDong ? " (같은 동)" : ""} · {s.peer.buildYear ? `${s.peer.buildYear}년` : "준공 미상"}
                    {s.ageDiff ? ` (${s.ageDiff > 0 ? `${s.ageDiff}년 신축` : `${-s.ageDiff}년 구축`})` : ""} · 거래 {s.band.count}건
                  </p>
                </Link>
                <div className="shrink-0 text-right">
                  <p className="text-sm font-semibold">{formatManwon(s.band.price)}</p>
                  <p className="text-[11px] text-slate-500">
                    평당 <Delta ratio={s.pyeongDiff} />
                  </p>
                </div>
                <AddToCompareButton compact item={{ id: s.peer.id, name: s.peer.name, regionLabel: regionLabel(c.region), umdNm: s.peer.umdNm }} />
              </li>
            ))}
          </ul>
          <p className="text-[11px] text-slate-400">가격은 같은 면적 구간 최근 12개월 중간값, 평당 차이는 이 단지 대비.</p>
        </div>
      )}
    </section>
  );
}

function RankBar({ title, r }: { title: string; r: RankInfo }) {
  const pos = r.total > 1 ? 1 - r.percentile : 1;
  return (
    <div className="rounded-lg bg-slate-50 p-3">
      <p className="text-xs text-slate-500">{title}</p>
      <p className="font-bold">
        평당가 {r.rank}위 <span className="text-sm font-normal text-slate-500">/ {r.total}개 단지</span>
      </p>
      <div className="relative mt-2 h-2 rounded-full bg-slate-200" aria-hidden>
        <div className="absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-blue-600" style={{ left: `${pos * 100}%` }} />
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-slate-400">
        <span>저렴</span>
        <span>비쌈</span>
      </div>
      <p className="text-xs text-slate-600">
        이 단지 {formatManwon(r.self)} vs 중간 {formatManwon(r.median)} <Delta ratio={r.self / r.median - 1} />
      </p>
    </div>
  );
}

"use client";
import { useMemo } from "react";
import type { ComplexDetailResponse } from "@/domain/api";
import { ymLabel } from "@/domain/dates";
import { formatManwon, formatPercent } from "@/domain/format";
import { FLOOR_BAND_LABEL, FLOOR_FORMULA } from "@/domain/metrics/floor";
import {
  ASKING_GAP_FORMULA,
  askingGap,
  floorPremium,
  JEONSE_FORMULA,
  jeonseInfo,
  PEAK_FORMULA,
  peakInfo,
  VOLUME_FORMULA,
  VOLUME_SIGNAL_LABEL,
  volumeInfo,
  type VolumeSignal,
} from "@/domain/metrics/insights";
import type { Listing } from "@/domain/types";
import { Delta } from "@/components/ui/Delta";
import { BudgetCalculator } from "./BudgetCalculator";
import { OVERHEAT_FORMULA, OVERHEAT_LABEL, priceHeat } from "@/domain/metrics/overheat";
import { OverheatMeter, PeriodChips } from "./Overheat";
import { Badge, InsightCard } from "./InsightCard";

const dot = (d: string) => d.slice(2).replaceAll("-", ".");

export function ComplexInsights({
  data,
  areaKey,
  listings,
  loadingLonger,
}: {
  data: ComplexDetailResponse;
  areaKey: number | undefined;
  listings: Listing[];
  /** 전고점 계산용 5년 자료를 불러오는 중 */
  loadingLonger: boolean;
}) {
  const current = data.months[data.months.length - 1];
  const m = useMemo(
    () => ({
      gap: askingGap(data.trades, listings, areaKey, current),
      peak: peakInfo(data.trades, areaKey, data.months),
      jeonse: jeonseInfo(data.trades, data.rents, areaKey, current),
      volume: volumeInfo(data.trades, data.months),
      floor: floorPremium(data.trades, areaKey, current),
      heat: priceHeat(data, data.complex.areas.find((a) => a.key === areaKey)),
    }),
    [data, listings, areaKey, current],
  );
  const rentMissing = data.warnings.some((w) => w.includes("전월세"));
  const years = Math.round(data.months.length / 12);
  const defaultPrice = m.gap?.ask ?? m.peak?.current;

  return (
    <section className="space-y-2">
      <h2 className="font-semibold">
        인사이트 <span className="text-xs font-normal text-slate-500">{areaKey ? `${areaKey}㎡ 기준` : ""} · 각 ⓘ에 계산식</span>
      </h2>
      <div className="grid gap-2 sm:grid-cols-2">
        {/* 기간별 상승률 + 과열 점수 */}
        <InsightCard
          title="가격 흐름 · 과열 점수"
          formula={OVERHEAT_FORMULA}
          className="sm:col-span-2"
          badge={m.heat.overheat && <Badge tone={m.heat.overheat.level === "hot" ? "up" : m.heat.overheat.level === "calm" ? "down" : "neutral"}>{OVERHEAT_LABEL[m.heat.overheat.level]}</Badge>}
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <p className="mb-1.5 text-xs text-slate-500">기간별 상승률 (최근 실거래 vs N개월 전 무렵 실거래)</p>
              <div className="rounded-xl bg-slate-50 p-3">
                <PeriodChips changes={m.heat.changes} />
              </div>
              {loadingLonger && <p className="mt-1 text-[11px] text-slate-400">3년 상승률은 5년 자료를 받는 중이에요…</p>}
            </div>
            <OverheatMeter o={m.heat.overheat} />
          </div>
        </InsightCard>

        {/* 호가 괴리율 */}
        <InsightCard
          title="호가 괴리율"
          formula={ASKING_GAP_FORMULA}
          empty={!m.gap && (listings.some((l) => l.kind === "trade") ? "이 평형의 실거래가 없어 비교할 수 없어요." : <>아래 &lsquo;현재 매물 호가&rsquo;에 매매 호가를 붙여넣거나 입력하면 계산돼요.</>)}
          badge={m.gap && <Badge tone={m.gap.ratio > 0.1 ? "up" : m.gap.ratio < 0 ? "down" : "neutral"}>{m.gap.ratio > 0.1 ? "호가 높음" : m.gap.ratio < 0 ? "실거래보다 쌈" : "실거래 수준"}</Badge>}
        >
          {m.gap && (
            <>
              <p className="text-2xl font-bold">
                <Delta ratio={m.gap.ratio} />
              </p>
              <p className="mt-1 text-sm text-slate-600">
                최저 호가 <b>{formatManwon(m.gap.ask)}</b> vs 실거래 <b>{formatManwon(m.gap.reference)}</b>
              </p>
              {m.gap.medianAsk != null && (
                <p className="text-sm text-slate-600">
                  중간 호가 <b>{formatManwon(m.gap.medianAsk)}</b> 기준 <Delta ratio={m.gap.medianRatio} />
                </p>
              )}
              <p className="text-xs text-slate-500">
                차이 {m.gap.amount >= 0 ? "+" : ""}
                {formatManwon(m.gap.amount)} · 기준: {m.gap.referenceLabel} · 호가 {m.gap.listingCount}건 중 최저 ({dot(m.gap.askListing.observedAt)} 확인)
              </p>
            </>
          )}
        </InsightCard>

        {/* 전고점 대비 */}
        <InsightCard
          title="전고점 대비"
          formula={PEAK_FORMULA}
          empty={!m.peak && "최근 3개월 거래가 없어 계산할 수 없어요."}
          badge={m.peak && <Badge tone={m.peak.recovery >= 1 ? "up" : "neutral"}>{m.peak.recovery >= 1 ? "전고점 경신" : `회복률 ${formatPercent(m.peak.recovery)}`}</Badge>}
        >
          {m.peak && (
            <>
              <div className="flex items-baseline gap-2">
                <p className="text-2xl font-bold">{formatPercent(m.peak.recovery)}</p>
                <Delta ratio={m.peak.fromPeak} suffix="전고점 대비" />
              </div>
              <RecoveryGauge recovery={m.peak.recovery} />
              <p className="mt-2 text-sm text-slate-600">
                전고점 <b>{formatManwon(m.peak.peak)}</b> ({ymLabel(m.peak.peakMonth)}) → 현재 <b>{formatManwon(m.peak.current)}</b>
              </p>
              {m.peak.trough && m.peak.trough.value < m.peak.peak && (
                <p className="text-xs text-slate-500">
                  이후 저점 {formatManwon(m.peak.trough.value)} ({ymLabel(m.peak.trough.month)}) 대비 <Delta ratio={m.peak.current / m.peak.trough.value - 1} />
                </p>
              )}
              <p className="mt-1 text-xs text-slate-400">
                {ymLabel(m.peak.since)} 이후 최근 {years}년 기준{loadingLonger ? " · 5년 자료 불러오는 중…" : ""}
              </p>
            </>
          )}
        </InsightCard>

        {/* 전세가율 */}
        <InsightCard
          title="전세가율 · 갭"
          formula={JEONSE_FORMULA}
          empty={!m.jeonse && (rentMissing ? "전월세 실거래 자료를 아직 받을 수 없어요 (공공데이터 활용신청 승인 대기)." : "최근 6개월 이 평형의 전세·매매 거래가 부족해요.")}
          badge={m.jeonse && <Badge tone={m.jeonse.ratio >= 0.7 ? "warn" : "neutral"}>{m.jeonse.ratio >= 0.7 ? "전세가율 높음" : `갭 ${formatManwon(m.jeonse.gap)}`}</Badge>}
        >
          {m.jeonse && (
            <>
              <p className="text-2xl font-bold">{formatPercent(m.jeonse.ratio)}</p>
              <p className="mt-1 text-sm text-slate-600">
                매매 <b>{formatManwon(m.jeonse.trade)}</b> − 전세 <b>{formatManwon(m.jeonse.jeonse)}</b> = 갭 <b>{formatManwon(m.jeonse.gap)}</b>
              </p>
              <p className="text-xs text-slate-500">
                최근 6개월 매매 {m.jeonse.tradeCount}건 · 전세 {m.jeonse.jeonseCount}건
              </p>
            </>
          )}
        </InsightCard>

        {/* 거래량 */}
        <InsightCard title="거래량 추세" formula={VOLUME_FORMULA} badge={<Badge tone={signalTone(m.volume.signal)}>{VOLUME_SIGNAL_LABEL[m.volume.signal]}</Badge>}>
          <div className="grid grid-cols-3 gap-2 text-center">
            {m.volume.windows.map((w) => (
              <div key={w.months} className="rounded-lg bg-slate-50 py-1.5">
                <p className="text-[11px] text-slate-500">최근 {w.months}개월</p>
                <p className="font-bold">{w.count}건</p>
                <p className="text-[11px] text-slate-500">월 {w.perMonth.toFixed(1)}건</p>
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-600">
            3개월 월평균 {m.volume.windows[0].perMonth.toFixed(1)}건 vs {m.volume.baselineLabel} {m.volume.baseline.toFixed(1)}건{" "}
            {m.volume.change != null && <Delta ratio={m.volume.change} />}
          </p>
          <VolumeBars monthly={m.volume.monthly} />
          <p className="text-[11px] text-slate-400">{ymLabel(m.volume.endYm)}까지 집계 · 옅은 막대는 신고 진행 중 · 단지 전체 평형</p>
        </InsightCard>

        {/* 층 보정 */}
        <InsightCard title="층별 시세 차이" formula={FLOOR_FORMULA} empty={!m.floor && "층별로 비교할 만큼 거래가 없어요."} className="sm:col-span-2">
          {m.floor && (
            <>
              <div className="grid grid-cols-3 gap-2">
                {(["low", "mid", "high"] as const).map((b) => {
                  const band = m.floor![b];
                  const vsMid = b === "low" ? m.floor!.lowVsMid : b === "high" ? m.floor!.highVsMid : null;
                  return (
                    <div key={b} className="rounded-lg bg-slate-50 p-2">
                      <p className="text-xs text-slate-500">{FLOOR_BAND_LABEL[b]}</p>
                      <p className="font-bold">{formatManwon(band.median)}</p>
                      <p className="text-[11px] text-slate-500">
                        {band.count}건{vsMid != null && <> · 중층 대비 <Delta ratio={vsMid} /></>}
                      </p>
                    </div>
                  );
                })}
              </div>
              <p className="mt-2 text-xs text-slate-600">
                {m.floor.highVsLow != null ? (
                  <>
                    고층이 저층보다 <Delta ratio={m.floor.highVsLow} /> — 저층 매물이면 이만큼 싸게 사는 게 보통이에요.
                  </>
                ) : (
                  "저층·고층 중 한쪽 거래가 없어 차이를 계산하지 못했어요."
                )}
              </p>
              <p className="text-[11px] text-slate-400">
                최근 {m.floor.months}개월 · 관측 최고층 {m.floor.maxFloor}층 기준 3등분
              </p>
            </>
          )}
        </InsightCard>

        <BudgetCalculator defaultPrice={defaultPrice} className="sm:col-span-2" />
      </div>
    </section>
  );
}

const signalTone = (s: VolumeSignal) => (s === "cliff" || s === "down" ? "down" : s === "up" || s === "surge" ? "up" : "neutral");

/** 회복 게이지: 0~120% 눈금, 100%에 전고점 표시 */
function RecoveryGauge({ recovery }: { recovery: number }) {
  const max = 1.2;
  const w = Math.min(recovery, max) / max;
  return (
    <div className="relative mt-2 h-2.5 rounded-full bg-slate-100" role="meter" aria-valuemin={0} aria-valuemax={120} aria-valuenow={Math.round(recovery * 100)} aria-label="전고점 회복률">
      <div className="h-full rounded-full bg-[#257de0]" style={{ width: `${w * 100}%` }} />
      <div className="absolute -top-1 h-4.5 w-0.5 bg-slate-700" style={{ left: `${(1 / max) * 100}%` }} title="전고점(100%)" />
      <span className="absolute -top-5 -translate-x-1/2 text-[10px] text-slate-500" style={{ left: `${(1 / max) * 100}%` }}>
        전고점
      </span>
    </div>
  );
}

function VolumeBars({ monthly }: { monthly: { month: string; count: number; partial: boolean }[] }) {
  const max = Math.max(1, ...monthly.map((x) => x.count));
  return (
    <div className="mt-2 flex h-14 items-end gap-0.5" aria-label="월별 매매 건수">
      {monthly.map((x) => (
        <div key={x.month} className="group relative flex h-full flex-1 items-end" title={`${ymLabel(x.month)} ${x.count}건${x.partial ? " (신고 중)" : ""}`}>
          <div className={`w-full rounded-t ${x.partial ? "bg-slate-300" : "bg-[#257de0]"}`} style={{ height: `${Math.max(x.count ? 6 : 2, (x.count / max) * 100)}%` }} />
          <span className="pointer-events-none absolute -top-5 left-1/2 hidden -translate-x-1/2 rounded bg-slate-800 px-1 text-[10px] whitespace-nowrap text-white group-hover:block">
            {ymLabel(x.month)} {x.count}건
          </span>
        </div>
      ))}
    </div>
  );
}

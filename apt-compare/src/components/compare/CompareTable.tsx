"use client";
import { OVERHEAT_FORMULA, OVERHEAT_LABEL, PERIOD_FORMULA, PERIODS } from "@/domain/metrics/overheat";
import { partsText } from "@/components/insights/Overheat";
import Link from "next/link";
import { latestTrade, PRICE_PER_PYEONG_FORMULA, pricePerPyeong } from "@/domain/aggregate";
import { addMonths } from "@/domain/dates";
import { formatManwon } from "@/domain/format";
import { FLOOR_BAND_LABEL, FLOOR_FORMULA, floorMedians, type FloorBand } from "@/domain/metrics/floor";
import { regionLabel } from "@/domain/regions";
import type { AreaType, Listing } from "@/domain/types";
import { FormulaTip } from "@/components/ui/FormulaTip";
import { Skeleton } from "@/components/ui/Skeleton";
import type { DetailState } from "./useComplexDetails";
import { columnMetrics } from "./columnMetrics";
import { ASKING_GAP_FORMULA, JEONSE_FORMULA, PEAK_FORMULA } from "@/domain/metrics/insights";
import { formatPercent } from "@/domain/format";
import { Delta } from "@/components/ui/Delta";
import { extraOf, FAR_FORMULA, farLevel, PARKING_FORMULA } from "@/components/complex/ComplexFacts";
import { RecordBadge } from "@/components/complex/RecordBadge";
import { LAND_SHARE_FORMULA, landShare, recordInfo } from "@/domain/metrics/neighborhood";

export interface TableColumn {
  id: string;
  color: string;
  state: DetailState | undefined;
  area?: AreaType;
  listings: Listing[];
  households?: number;
}

const currentYear = new Date().getFullYear();

export function CompareTable({
  columns,
  onAreaChange,
  onRemove,
  onRetry,
}: {
  columns: TableColumn[];
  onAreaChange: (id: string, key: number) => void;
  onRemove: (id: string) => void;
  onRetry: () => void;
}) {
  // 행 정의: [라벨, 계산식, 셀 렌더러]
  const rows: { label: string; formula?: string; cell: (c: TableColumn) => React.ReactNode }[] = [
    {
      label: "최근 실거래가",
      formula: "선택 평형의 가장 최근 매매 1건 (해제 거래 제외)",
      cell: (c) => {
        const d = c.state?.status === "ok" ? latestTrade(c.state.data.trades, c.area?.key) : undefined;
        return d ? (
          <>
            <b>{formatManwon(d.price)}</b> {c.state?.status === "ok" && <RecordBadge short record={recordInfo(c.state.data.trades, c.area?.key)} />}
            <div className="text-[11px] text-slate-500">
              {d.date.slice(2).replaceAll("-", ".")} · {d.floor}층
            </div>
          </>
        ) : (
          "-"
        );
      },
    },
    {
      label: "현재 매물 최저가",
      formula: "직접 입력한 매매 호가 중 선택 평형의 최저가. 단지 상세 화면에서 입력합니다.",
      cell: (c) => {
        const l = c.listings.filter((x) => x.kind === "trade" && x.areaKey === c.area?.key).sort((a, b) => a.price - b.price)[0];
        return l ? (
          <>
            <b>{formatManwon(l.price)}</b>
            <div className="text-[11px] text-slate-500">{l.observedAt.slice(2).replaceAll("-", ".")} 확인</div>
          </>
        ) : (
          <Link href={`/complex/${encodeURIComponent(c.id)}`} className="text-xs text-blue-600 underline">
            입력하기
          </Link>
        );
      },
    },
    {
      label: "평당가 (전용)",
      formula: PRICE_PER_PYEONG_FORMULA + " 최근 실거래 기준.",
      cell: (c) => {
        const d = c.state?.status === "ok" ? latestTrade(c.state.data.trades, c.area?.key) : undefined;
        return d ? formatManwon(pricePerPyeong(d.price, d.exclusiveArea)) : "-";
      },
    },
    {
      label: "연식",
      formula: "올해 − 준공연도",
      cell: (c) => {
        const y = c.state?.status === "ok" ? c.state.data.complex.buildYear : undefined;
        return y ? (
          <>
            {currentYear - y}년<div className="text-[11px] text-slate-500">{y}년 준공</div>
          </>
        ) : (
          "-"
        );
      },
    },
    {
      label: "세대수",
      formula: "국토교통부 공동주택 기본정보(K-apt)에서 자동으로 가져온 값. 직접 입력한 값이 있으면 그 값을 씁니다.",
      cell: (c) =>
        c.households ? (
          `${c.households.toLocaleString("ko-KR")}세대`
        ) : (
          <Link href={`/complex/${encodeURIComponent(c.id)}`} className="text-xs text-blue-600 underline">
            입력하기
          </Link>
        ),
    },
    {
      label: "용적률",
      formula: FAR_FORMULA,
      cell: (c) => {
        const b = extraOf(c.state?.status === "ok" ? c.state.data.info : undefined)?.building;
        if (b?.status !== "ok") return <span className="text-xs text-slate-400">{b?.status === "unavailable" ? "승인 대기" : "-"}</span>;
        return (
          <>
            {b.far != null ? `${b.far}%` : "-"}
            <div className="text-[11px] text-slate-500">
              {farLevel(b.far) ?? ""}
              {b.bcr != null ? ` · 건폐율 ${b.bcr}%` : ""}
            </div>
          </>
        );
      },
    },
    {
      label: "세대당 대지지분",
      formula: LAND_SHARE_FORMULA,
      cell: (c) => {
        const b = extraOf(c.state?.status === "ok" ? c.state.data.info : undefined)?.building;
        const v = landShare(b?.status === "ok" ? b.siteArea : undefined, c.households);
        return v ? (
          <>
            {v}㎡<div className="text-[11px] text-slate-500">약 {(v / 3.305785).toFixed(1)}평</div>
          </>
        ) : (
          "-"
        );
      },
    },
    {
      label: "세대당 주차",
      formula: PARKING_FORMULA,
      cell: (c) => {
        const p = extraOf(c.state?.status === "ok" ? c.state.data.info : undefined)?.parking;
        return p?.perHousehold != null ? (
          <>
            {p.perHousehold.toFixed(2)}대<div className="text-[11px] text-slate-500">총 {p.total.toLocaleString()}대</div>
          </>
        ) : (
          "-"
        );
      },
    },
    {
      label: "지하철",
      cell: (c) => {
        const s = extraOf(c.state?.status === "ok" ? c.state.data.info : undefined)?.subway;
        return s ? (
          <>
            {[s.line, s.station && `${s.station}역`].filter(Boolean).join(" ")}
            {s.walk && <div className="text-[11px] text-slate-500">도보 {s.walk}</div>}
          </>
        ) : (
          "-"
        );
      },
    },
    {
      label: "난방 · 복도",
      cell: (c) => {
        const e = extraOf(c.state?.status === "ok" ? c.state.data.info : undefined);
        return e?.heating || e?.hallType ? [e.heating, e.hallType].filter(Boolean).join(" · ") : "-";
      },
    },
    {
      label: "최고층 · 동수",
      cell: (c) => {
        const info = c.state?.status === "ok" ? c.state.data.info : undefined;
        const e = extraOf(info);
        const dong = info?.status === "ok" ? info.dongCount : undefined;
        return e?.topFloor || dong ? [e?.topFloor && `${e.topFloor}층`, dong && `${dong}개동`].filter(Boolean).join(" · ") : "-";
      },
    },
    {
      label: "시공사",
      cell: (c) => <span className="text-xs">{extraOf(c.state?.status === "ok" ? c.state.data.info : undefined)?.builder ?? "-"}</span>,
    },
    {
      label: "호가 괴리율",
      formula: ASKING_GAP_FORMULA,
      cell: (c) => <Delta ratio={columnMetrics(c)?.askingGap} />,
    },
    {
      label: "과열 점수",
      formula: OVERHEAT_FORMULA,
      cell: (c) => {
        const o = columnMetrics(c)?.overheat;
        return o ? (
          <span title={partsText(o)} className={`font-semibold ${o.level === "hot" ? "text-rose-600" : o.level === "calm" ? "text-emerald-600" : "text-slate-600"}`}>
            {o.score} <span className="text-xs">{OVERHEAT_LABEL[o.level]}</span>
          </span>
        ) : (
          "-"
        );
      },
    },
    ...PERIODS.map((p, i) => ({
      label: `${p.label} 상승률`,
      formula: PERIOD_FORMULA,
      cell: (c: TableColumn) => <Delta ratio={columnMetrics(c)?.changes[i]?.ratio} />,
    })),
    {
      label: "전고점 회복률",
      formula: PEAK_FORMULA + " 비교 화면은 불러온 기간(기본 3년) 안에서 계산합니다.",
      cell: (c) => formatPercent(columnMetrics(c)?.recovery),
    },
    {
      label: "전세가율",
      formula: JEONSE_FORMULA,
      cell: (c) => formatPercent(columnMetrics(c)?.jeonseRatio),
    },
    {
      label: "1년 거래량",
      formula: "최근 12개월 매매 건수, 단지 전체 평형 (해제 제외)",
      cell: (c) => {
        const v = columnMetrics(c)?.volume12;
        return v == null ? "-" : `${v}건`;
      },
    },
    ...(["low", "mid", "high"] as FloorBand[]).map((band) => ({
      label: `${FLOOR_BAND_LABEL[band]} 시세`,
      formula: band === "low" ? `${FLOOR_FORMULA} 최근 12개월 기준.` : undefined,
      cell: (c: TableColumn) => {
        if (c.state?.status !== "ok") return "-";
        const months = c.state.data.months;
        const fm = floorMedians(c.state.data.trades, c.area?.key, addMonths(months[months.length - 1], -11));
        const b = fm.bands[band];
        return b.median != null ? (
          <>
            {formatManwon(b.median)}
            <div className="text-[11px] text-slate-500">{b.count}건</div>
          </>
        ) : (
          <span className="text-slate-400">거래 없음</span>
        );
      },
    })),
  ];

  return (
    <div className="-mx-4 overflow-x-auto sm:mx-0">
      <table className="w-full min-w-[560px] border-separate border-spacing-0 text-sm">
        <thead>
          <tr>
            <th className="sticky left-0 z-10 w-24 bg-white" />
            {columns.map((c) => (
              <th key={c.id} className="min-w-36 border-b border-slate-200 px-2 pb-2 text-left align-top font-normal">
                <div className="flex items-start gap-1.5">
                  <span className="mt-1.5 inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: c.color }} />
                  <div className="min-w-0 flex-1">
                    {c.state?.status === "ok" ? (
                      <>
                        <Link href={`/complex/${encodeURIComponent(c.id)}`} className="line-clamp-2 font-semibold hover:underline">
                          {c.state.data.complex.name}
                        </Link>
                        <p className="truncate text-[11px] text-slate-500">
                          {regionLabel(c.state.data.complex.region)} {c.state.data.complex.umdNm}
                        </p>
                        <select
                          value={c.area?.key ?? ""}
                          onChange={(e) => onAreaChange(c.id, Number(e.target.value))}
                          aria-label={`${c.state.data.complex.name} 평형`}
                          className="mt-1 w-full rounded border border-slate-300 bg-white px-1 py-0.5 text-xs"
                        >
                          {c.state.data.complex.areas.map((a) => (
                            <option key={a.key} value={a.key}>
                              {a.key}㎡ ({a.pyeongLabel})
                            </option>
                          ))}
                        </select>
                      </>
                    ) : c.state?.status === "error" ? (
                      <div className="text-xs text-rose-700">
                        {c.state.message}
                        <button onClick={onRetry} className="ml-1 underline">
                          다시 시도
                        </button>
                      </div>
                    ) : (
                      <Skeleton className="h-10" />
                    )}
                  </div>
                  <button onClick={() => onRemove(c.id)} aria-label="비교에서 빼기" className="shrink-0 rounded px-1 text-slate-300 hover:bg-slate-100 hover:text-slate-600">
                    ✕
                  </button>
                </div>
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.label}>
              <th scope="row" className="sticky left-0 z-10 border-b border-slate-100 bg-white py-2 pr-2 pl-4 text-left text-xs font-normal whitespace-nowrap text-slate-500 sm:pl-0">
                {r.label}
                {r.formula && <FormulaTip formula={r.formula} />}
              </th>
              {columns.map((c) => (
                <td key={c.id} className="border-b border-slate-100 px-2 py-2 align-top">
                  {c.state?.status === "loading" || !c.state ? <Skeleton className="h-5 w-20" /> : r.cell(c)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

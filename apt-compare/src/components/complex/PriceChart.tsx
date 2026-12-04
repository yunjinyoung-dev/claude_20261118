"use client";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ymLabel } from "@/domain/dates";
import { formatManwon, formatManwonShort } from "@/domain/format";
import type { MonthlyPricePoint } from "@/domain/types";

/** 카테고리 팔레트 1·2번 (dataviz 기준 팔레트, 색각이상 검증 통과 순서) */
export const SERIES = {
  trade: { color: "#257de0", label: "매매 중위가" },
  jeonse: { color: "#f47230", label: "전세 중위가" },
} as const;

export function PriceChart({ data }: { data: MonthlyPricePoint[] }) {
  const hasAny = data.some((d) => d.tradeMedian != null || d.jeonseMedian != null);
  if (!hasAny) {
    return <div className="flex h-64 items-center justify-center text-sm text-slate-500">이 기간에 해당 평형 거래가 없습니다.</div>;
  }
  return (
    <figure>
      <figcaption className="mb-2 flex flex-wrap gap-4 text-xs text-slate-600">
        {Object.values(SERIES).map((s) => (
          <span key={s.label} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded" style={{ background: s.color }} />
            {s.label}
          </span>
        ))}
        <span className="text-slate-400">월별 중위가 · 해제 거래 제외 · 거래 없는 달은 선으로 이음</span>
      </figcaption>
      <div className="h-64 sm:h-72">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 14, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="#e5e7eb" strokeDasharray="0" vertical={false} />
            <XAxis
              dataKey="month"
              tickFormatter={ymLabel}
              tick={{ fontSize: 11, fill: "#666" }}
              tickLine={false}
              axisLine={{ stroke: "#d4d4d4" }}
              minTickGap={24}
            />
            <YAxis
              tickFormatter={formatManwonShort}
              tick={{ fontSize: 11, fill: "#666" }}
              tickLine={false}
              axisLine={false}
              width={52}
              domain={["auto", "auto"]}
            />
            <Tooltip content={<ChartTooltip />} cursor={{ stroke: "#9ca3af", strokeWidth: 1 }} />
            <Line
              type="monotone"
              dataKey="tradeMedian"
              name={SERIES.trade.label}
              stroke={SERIES.trade.color}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, stroke: "#fff", strokeWidth: 2 }}
              connectNulls
              isAnimationActive={false}
            />
            <Line
              type="monotone"
              dataKey="jeonseMedian"
              name={SERIES.jeonse.label}
              stroke={SERIES.jeonse.color}
              strokeWidth={2}
              dot={false}
              activeDot={{ r: 4, stroke: "#fff", strokeWidth: 2 }}
              connectNulls
              isAnimationActive={false}
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

function ChartTooltip({ active, payload, label }: { active?: boolean; payload?: { payload: MonthlyPricePoint }[]; label?: string }) {
  if (!active || !payload?.length || !label) return null;
  const p = payload[0].payload;
  return (
    <div className="rounded-lg bg-white px-3 py-2 text-xs shadow-lg ring-1 ring-slate-200">
      <p className="mb-1 font-semibold text-slate-800">20{ymLabel(label)}</p>
      <Row color={SERIES.trade.color} label="매매" value={p.tradeMedian} count={p.tradeCount} />
      <Row color={SERIES.jeonse.color} label="전세" value={p.jeonseMedian} count={p.rentCount} countLabel="전월세" />
    </div>
  );
}

function Row({ color, label, value, count, countLabel }: { color: string; label: string; value: number | null; count: number; countLabel?: string }) {
  return (
    <p className="flex items-center gap-1.5 text-slate-700">
      <span className="inline-block h-2 w-2 rounded-full" style={{ background: color }} />
      {label} <b className="ml-auto pl-3">{value != null ? formatManwon(value) : "거래 없음"}</b>
      <span className="text-slate-400">({countLabel ?? label} {count}건)</span>
    </p>
  );
}

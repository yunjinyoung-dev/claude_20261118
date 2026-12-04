"use client";
import { CartesianGrid, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { ymLabel } from "@/domain/dates";
import { formatManwon, formatManwonShort } from "@/domain/format";

export interface ChartSeries {
  id: string;
  name: string;
  color: string;
  /** month → 값 (만원) */
  values: Map<string, number | null>;
  counts: Map<string, number>;
}

/** 단지별 월 중위가를 한 축에 겹쳐 그린다 (축은 하나, 단위 동일) */
export function CompareChart({ months, series, unit }: { months: string[]; series: ChartSeries[]; unit: string }) {
  const rows = months.map((m) => {
    const row: Record<string, string | number | null> = { month: m };
    for (const s of series) row[s.id] = s.values.get(m) ?? null;
    return row;
  });
  const hasAny = series.some((s) => [...s.values.values()].some((v) => v != null));
  if (!hasAny) return <div className="flex h-72 items-center justify-center text-sm text-slate-500">이 기간에 해당 평형 거래가 없습니다.</div>;

  return (
    <figure>
      <figcaption className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-700">
        {series.map((s) => (
          <span key={s.id} className="inline-flex items-center gap-1.5">
            <span className="inline-block h-0.5 w-4 rounded" style={{ background: s.color }} />
            {s.name}
          </span>
        ))}
        <span className="text-slate-400">{unit} · 월별 중위가 · 해제 거래 제외</span>
      </figcaption>
      <div className="h-72 sm:h-80">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ top: 14, right: 8, bottom: 0, left: 0 }}>
            <CartesianGrid stroke="#e5e7eb" vertical={false} />
            <XAxis dataKey="month" tickFormatter={ymLabel} tick={{ fontSize: 11, fill: "#666" }} tickLine={false} axisLine={{ stroke: "#d4d4d4" }} minTickGap={24} />
            <YAxis tickFormatter={formatManwonShort} tick={{ fontSize: 11, fill: "#666" }} tickLine={false} axisLine={false} width={52} domain={["auto", "auto"]} />
            <Tooltip
              cursor={{ stroke: "#9ca3af", strokeWidth: 1 }}
              content={({ active, label }) => {
                if (!active || !label) return null;
                const m = String(label);
                const items = series
                  .map((s) => ({ s, v: s.values.get(m) ?? null, n: s.counts.get(m) ?? 0 }))
                  .sort((a, b) => (b.v ?? -1) - (a.v ?? -1));
                return (
                  <div className="rounded-lg bg-white px-3 py-2 text-xs shadow-lg ring-1 ring-slate-200">
                    <p className="mb-1 font-semibold">20{ymLabel(m)}</p>
                    {items.map(({ s, v, n }) => (
                      <p key={s.id} className="flex items-center gap-1.5 text-slate-700">
                        <span className="inline-block h-2 w-2 shrink-0 rounded-full" style={{ background: s.color }} />
                        <span className="max-w-32 truncate">{s.name}</span>
                        <b className="ml-auto pl-3">{v != null ? formatManwon(v) : "거래 없음"}</b>
                        <span className="text-slate-400">({n}건)</span>
                      </p>
                    ))}
                  </div>
                );
              }}
            />
            {series.map((s) => (
              <Line
                key={s.id}
                type="monotone"
                dataKey={s.id}
                name={s.name}
                stroke={s.color}
                strokeWidth={2}
                dot={false}
                activeDot={{ r: 4, stroke: "#fff", strokeWidth: 2 }}
                connectNulls
                isAnimationActive={false}
              />
            ))}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </figure>
  );
}

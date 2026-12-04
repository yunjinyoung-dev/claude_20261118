"use client";
import { PolarAngleAxis, PolarGrid, PolarRadiusAxis, Radar, RadarChart, ResponsiveContainer, Tooltip } from "recharts";
import { compareSentences, SCORE_AXES, VALUE_SCORE_FORMULA, valueScores, type ScoreAxis } from "@/domain/metrics/insights";
import { FormulaTip } from "@/components/ui/FormulaTip";
import type { ColumnMetrics } from "./columnMetrics";

const axisInfo = (k: ScoreAxis) => SCORE_AXES.find((a) => a.key === k)!;

export function CompareInsights({ metrics }: { metrics: ColumnMetrics[] }) {
  if (metrics.length < 2) {
    return <p className="text-sm text-slate-400">단지를 2곳 이상 담으면 비교 요약과 가성비 점수가 나와요.</p>;
  }
  const sentences = compareSentences(metrics);
  const scores = valueScores(
    metrics.map((m) => ({ id: m.id, price: m.pyeongPrice, age: m.age, volume: m.volume12, size: m.households, jeonse: m.jeonseRatio })),
  );
  const byId = new Map(metrics.map((m) => [m.id, m]));
  const ranked = scores ? [...scores.scores].sort((a, b) => b.total - a.total) : [];
  const chartData = scores?.axes.map((k) => ({ axis: axisInfo(k).label, ...Object.fromEntries(scores.scores.map((s) => [s.id, s.byAxis[k]])) })) ?? [];

  return (
    <div className="space-y-4">
      {/* 비교 문장 */}
      <div>
        <h3 className="mb-1.5 text-sm font-semibold text-slate-700">
          한 줄 요약
          <FormulaTip formula="비교 중인 단지의 평당가(최근 12개월 중위)·연식·거래량·1년 변동률·전고점 회복률·전세가율·호가 괴리율에서 차이가 뚜렷한 것(대체로 3% 이상)만 골라 문장으로 만듭니다." />
        </h3>
        {sentences.length ? (
          <ul className="space-y-1 text-sm text-slate-700">
            {sentences.map((s) => (
              <li key={s} className="flex gap-2">
                <span className="text-slate-400">•</span>
                {s}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-slate-400">단지들 사이에 눈에 띄는 차이가 없어요.</p>
        )}
      </div>

      {/* 가성비 */}
      <div>
        <h3 className="mb-1.5 text-sm font-semibold text-slate-700">
          가성비 점수
          <FormulaTip formula={VALUE_SCORE_FORMULA} label="가성비 점수 계산식" />
        </h3>
        {!scores ? (
          <p className="text-sm text-slate-400">점수를 낼 수 있는 지표가 없어요.</p>
        ) : (
          <div className="grid items-center gap-3 sm:grid-cols-2">
            {scores.axes.length >= 3 ? (
              <div className="h-64" role="img" aria-label="가성비 레이더 차트 (아래 표와 같은 내용)">
                <ResponsiveContainer>
                  <RadarChart data={chartData} outerRadius="72%">
                    <PolarGrid stroke="#e2e8f0" />
                    <PolarAngleAxis dataKey="axis" tick={{ fontSize: 12, fill: "#475569" }} />
                    <PolarRadiusAxis domain={[0, 100]} tick={false} axisLine={false} tickCount={5} />
                    {scores.scores.map((s) => (
                      <Radar
                        key={s.id}
                        dataKey={s.id}
                        name={byId.get(s.id)!.name}
                        stroke={byId.get(s.id)!.color}
                        fill={byId.get(s.id)!.color}
                        fillOpacity={0.08}
                        strokeWidth={2}
                        dot={{ r: 3, strokeWidth: 0, fill: byId.get(s.id)!.color }}
                        isAnimationActive={false}
                      />
                    ))}
                    <Tooltip formatter={(v, name) => [`${v}점`, name]} contentStyle={{ fontSize: 12, borderRadius: 8 }} />
                  </RadarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="text-xs text-slate-400">축이 3개 미만이라 레이더 대신 표로만 보여드려요.</p>
            )}

            {/* 표: 레이더와 같은 값 (색 없이도 읽힘) */}
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-[11px] text-slate-500">
                    <th className="py-1 font-normal">단지</th>
                    {scores.axes.map((k) => (
                      <th key={k} className="px-1 py-1 text-right font-normal" title={axisInfo(k).desc}>
                        {axisInfo(k).label}
                      </th>
                    ))}
                    <th className="py-1 pl-1 text-right font-semibold text-slate-700">점수</th>
                  </tr>
                </thead>
                <tbody>
                  {ranked.map((s, i) => (
                    <tr key={s.id} className="border-t border-slate-100">
                      <td className="max-w-32 py-1.5">
                        <span className="flex items-center gap-1.5">
                          <span className="inline-block h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: byId.get(s.id)!.color }} />
                          <span className="truncate">{byId.get(s.id)!.name}</span>
                          {i === 0 && <span className="shrink-0 text-[10px] text-slate-500">1위</span>}
                        </span>
                      </td>
                      {scores.axes.map((k) => (
                        <td key={k} className="px-1 py-1.5 text-right text-slate-600 tabular-nums">
                          {s.byAxis[k]}
                        </td>
                      ))}
                      <td className="py-1.5 pl-1 text-right font-bold tabular-nums">{s.total}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <ul className="mt-2 space-y-0.5 text-[11px] text-slate-500">
                {scores.axes.map((k) => (
                  <li key={k}>
                    <b className="font-medium">{axisInfo(k).label}</b>: {axisInfo(k).desc}
                  </li>
                ))}
                {scores.skipped.length > 0 && (
                  <li className="text-slate-400">
                    제외된 축: {scores.skipped.map((k) => axisInfo(k).label).join(", ")} — 값이 없는 단지가 있어요
                    {scores.skipped.includes("size") && " (세대수를 못 가져온 단지는 상세 화면에서 입력)"}
                    {scores.skipped.includes("jeonse") && " (전세는 전월세 API 승인 후)"}
                  </li>
                )}
              </ul>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

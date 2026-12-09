import { formatPercent } from "@/domain/format";
import { OVERHEAT_FORMULA, OVERHEAT_LABEL, PERIOD_FORMULA, type Overheat, type PeriodChange } from "@/domain/metrics/overheat";
import { FormulaTip } from "@/components/ui/FormulaTip";

const signed = (r: number) => `${r > 0 ? "+" : r < 0 ? "−" : ""}${formatPercent(Math.abs(r))}`;
const tone = (r: number | null) => (r == null || Math.abs(r) < 0.0005 ? "text-slate-400" : r > 0 ? "text-[var(--up)]" : "text-[var(--down)]");

/** 3개월·6개월·1년·3년 상승률 (2×2 또는 한 줄) */
export function PeriodChips({ changes, row = false }: { changes: PeriodChange[]; row?: boolean }) {
  return (
    <dl className={`grid gap-x-2.5 gap-y-0.5 text-[11px] tabular-nums ${row ? "grid-cols-4" : "grid-cols-2"}`} title={PERIOD_FORMULA}>
      {changes.map((c) => (
        <div key={c.months} className="flex items-baseline justify-between gap-1">
          <dt className="shrink-0 whitespace-nowrap text-slate-400">{c.label}</dt>
          <dd className={`whitespace-nowrap font-semibold ${tone(c.ratio)}`}>{c.ratio == null ? "–" : signed(c.ratio)}</dd>
        </div>
      ))}
    </dl>
  );
}

const LEVEL_CLS = {
  calm: { text: "text-emerald-600", bar: "bg-emerald-500" },
  normal: { text: "text-slate-500", bar: "bg-slate-400" },
  hot: { text: "text-rose-600", bar: "bg-rose-500" },
} as const;

/** 과열 점수 막대. compact = 홈 비교 카드용 한 줄 */
export function OverheatMeter({ o, compact = false, badge }: { o: Overheat | null; compact?: boolean; badge?: string }) {
  if (!o) {
    return compact ? (
      <p className="text-[11px] text-slate-400">
        과열 점수 – <span className="text-[10px]">(거래 부족)</span>
      </p>
    ) : (
      <p className="text-sm text-slate-400">거래가 적어 계산할 수 없어요.</p>
    );
  }
  const c = LEVEL_CLS[o.level];
  return (
    <div>
      <div className="flex items-baseline justify-between gap-1">
        <span className={`whitespace-nowrap ${compact ? "text-[11px] text-slate-500" : "text-sm text-slate-600"}`}>
          {compact ? "과열" : "과열 점수"}
          {compact && <FormulaTip label="과열 점수 계산식" formula={`${partsText(o)} · ${OVERHEAT_FORMULA}`} />}
        </span>
        <span className="flex items-baseline gap-1 whitespace-nowrap">
          {!compact && badge && <span className="rounded bg-blue-100 px-1 text-[10px] text-blue-700">{badge}</span>}
          <b className={`tabular-nums ${compact ? "text-sm" : "text-2xl"} ${c.text}`}>{o.score}</b>
          <span className={`text-[11px] font-semibold ${c.text}`}>{OVERHEAT_LABEL[o.level]}</span>
        </span>
      </div>
      <div className="relative mt-1 h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden>
        {/* 30·60 구간 표시 */}
        <span className="absolute inset-y-0 left-[30%] w-px bg-white" />
        <span className="absolute inset-y-0 left-[60%] w-px bg-white" />
        <span className={`block h-full rounded-full ${c.bar}`} style={{ width: `${Math.max(4, o.score)}%` }} />
      </div>
      {compact && badge && <p className="mt-1 text-[10px] font-medium text-blue-700">✓ {badge} (담은 단지 중)</p>}
      {!compact && (
        <ul className="mt-3 space-y-1.5 text-sm">
          {o.parts.map((p) => (
            <li key={p.key} className="flex items-center justify-between gap-2">
              <span className="text-slate-600">
                {p.label} <span className="text-xs text-slate-400">· 비중 {Math.round(p.weight * 100)}%</span>
              </span>
              <span className="tabular-nums">
                <span className={`font-semibold ${tone(p.value)}`}>{signed(p.value)}</span>
                <span className="ml-2 text-xs text-slate-400">{p.score}점</span>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export const partsText = (o: Overheat) => o.parts.map((p) => `${p.label} ${signed(p.value)}(${p.score}점)`).join(", ");

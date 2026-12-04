import { FormulaTip } from "@/components/ui/FormulaTip";

/** 인사이트 카드 틀: 제목 + 계산식 툴팁 + 본문. 데이터가 없으면 empty 문구 */
export function InsightCard({
  title,
  formula,
  empty,
  badge,
  className = "",
  children,
}: {
  title: string;
  formula: string;
  empty?: React.ReactNode;
  badge?: React.ReactNode;
  className?: string;
  children?: React.ReactNode;
}) {
  return (
    <div className={`rounded-xl bg-white p-4 ring-1 ring-slate-200 ${className}`}>
      <div className="mb-2 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-700">
          {title}
          <FormulaTip formula={formula} label={`${title} 계산식`} />
        </h3>
        {badge}
      </div>
      {empty ? <p className="py-2 text-sm text-slate-400">{empty}</p> : children}
    </div>
  );
}

/** 상태 배지: 색만으로 구분하지 않도록 항상 글자와 함께 */
export function Badge({ tone, children }: { tone: "up" | "down" | "neutral" | "warn"; children: React.ReactNode }) {
  const cls = {
    up: "bg-red-50 text-[var(--up)] ring-red-200",
    down: "bg-blue-50 text-[var(--down)] ring-blue-200",
    neutral: "bg-slate-50 text-slate-600 ring-slate-200",
    warn: "bg-amber-50 text-amber-800 ring-amber-200",
  }[tone];
  return <span className={`shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ${cls}`}>{children}</span>;
}

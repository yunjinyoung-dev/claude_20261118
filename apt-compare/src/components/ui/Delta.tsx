import { formatPercent } from "@/domain/format";

/** 증감 표시: 상승 ▲빨강, 하락 ▼파랑 (국내 관례) */
export function Delta({ ratio, suffix }: { ratio: number | null | undefined; suffix?: string }) {
  if (ratio == null || !Number.isFinite(ratio)) return <span className="text-slate-400">-</span>;
  const up = ratio > 0;
  const flat = Math.abs(ratio) < 0.0005;
  const color = flat ? "text-slate-500" : up ? "text-[var(--up)]" : "text-[var(--down)]";
  return (
    <span className={`whitespace-nowrap font-medium ${color}`}>
      {flat ? "–" : up ? "▲" : "▼"} {formatPercent(Math.abs(ratio))}
      {suffix && <span className="ml-1 font-normal text-slate-500">{suffix}</span>}
    </span>
  );
}

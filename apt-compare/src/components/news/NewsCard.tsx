"use client";
import { timeAgo } from "@/domain/format";
import type { NewsArticle } from "@/domain/types";

function InterestBadge({ terms }: { terms: string[] }) {
  return (
    <span className="mr-1 inline-block rounded bg-rose-100 px-1 align-[1px] text-[10px] font-semibold text-rose-700" title={`제목에 '${terms.join(", ")}' 포함`}>
      관심지역
    </span>
  );
}

const linkProps = { target: "_blank", rel: "noopener noreferrer" } as const;

const BAR: Record<number, string> = { 5: "border-l-red-500", 4: "border-l-orange-400", 3: "border-l-amber-300", 2: "border-l-slate-300", 1: "border-l-slate-200" };

/** 언론사 첫 글자 동그라미 (외부 파비콘 요청 없이) */
function PressDot({ press }: { press: string }) {
  const ch = [...press.replace(/^www\./, "")][0]?.toUpperCase() ?? "·";
  return (
    <span aria-hidden className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-slate-800 text-[9px] leading-none font-bold text-white">
      {ch}
    </span>
  );
}

/** 목록 행: 왼쪽 색 막대(중요도) + 제목 + 언론사·시간 */
export function NewsRow({ a, now }: { a: NewsArticle; now: Date }) {
  const imp = a.importance;
  return (
    <a
      href={a.url}
      {...linkProps}
      title={imp ? `중요도 ★${imp.stars}: ${imp.reasons.join(", ")}` : a.title}
      className={`my-3 block border-l-[3px] py-0.5 pr-1 pl-3 hover:bg-slate-50 ${BAR[imp?.stars ?? 1]}`}
    >
      <h3 className="text-[15px] leading-snug font-semibold text-slate-900">
        {a.interest && <InterestBadge terms={a.interest} />}
        {a.title}
      </h3>
      <p className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-500">
        <PressDot press={a.press} />
        <bdi className="max-w-[40%] truncate">{a.press}</bdi>
        <span aria-hidden>·</span>
        <time dateTime={a.publishedAt} className="shrink-0">
          {timeAgo(a.publishedAt, now)}
        </time>
        {imp && imp.coverage > 1 && <span className="shrink-0 text-slate-400">· 같은 소식 {imp.coverage}곳</span>}
        {imp && (
          <span className="ml-auto shrink-0 text-[10px] tracking-[-1px]" role="img" aria-label={`중요도 별 ${imp.stars}개`}>
            <span className="text-amber-500">{"★".repeat(imp.stars)}</span>
          </span>
        )}
      </p>
    </a>
  );
}

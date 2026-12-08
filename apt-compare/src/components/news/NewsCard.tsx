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

export function Stars({ n, className = "" }: { n: number; className?: string }) {
  return (
    <span className={`shrink-0 tracking-[-1px] ${className}`} role="img" aria-label={`중요도 별 ${n}개 (5개 만점)`}>
      <span className="text-amber-500">{"★".repeat(n)}</span>
      <span className="text-slate-300">{"★".repeat(5 - n)}</span>
    </span>
  );
}

function Meta({ a, now }: { a: NewsArticle; now: Date }) {
  const imp = a.importance;
  return (
    <p className="mt-0.5 flex items-center gap-1 text-[11px] text-slate-400">
      {imp && <Stars n={imp.stars} className="mr-0.5 text-[10px]" />}
      <bdi className="max-w-[45%] truncate">{a.press}</bdi>·<time dateTime={a.publishedAt}>{timeAgo(a.publishedAt, now)}</time>
      {imp && imp.coverage > 1 && <span className="shrink-0">· 같은 소식 {imp.coverage}곳</span>}
    </p>
  );
}

const linkProps = { target: "_blank", rel: "noopener noreferrer" } as const;

/** 목록 행: 제목 2줄 + 언론사·시간 (요약은 제목과 겹치는 경우가 많아 생략) */
export function NewsRow({ a, now }: { a: NewsArticle; now: Date }) {
  return (
    <a href={a.url} {...linkProps} className="block px-3 py-2.5 hover:bg-slate-50" title={a.importance ? `중요도 ★${a.importance.stars}: ${a.importance.reasons.join(", ")}` : a.title}>
      <h3 className="line-clamp-2 text-sm leading-snug font-medium text-slate-900">
        {a.interest && <InterestBadge terms={a.interest} />}
        {a.title}
      </h3>
      <Meta a={a} now={now} />
    </a>
  );
}

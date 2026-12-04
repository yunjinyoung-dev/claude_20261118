"use client";
import { timeAgo } from "@/domain/format";
import type { NewsArticle } from "@/domain/types";

function InterestBadge({ terms }: { terms: string[] }) {
  return (
    <span className="mr-1.5 inline-block rounded bg-rose-100 px-1.5 py-0.5 align-middle text-[11px] font-semibold text-rose-700" title={`제목에 '${terms.join(", ")}' 포함`}>
      내 관심지역
    </span>
  );
}

function Meta({ a, now }: { a: NewsArticle; now: Date }) {
  return (
    <p className="mt-1 text-xs text-slate-500">
      {a.press} · <time dateTime={a.publishedAt}>{timeAgo(a.publishedAt, now)}</time>
    </p>
  );
}

const linkProps = { target: "_blank", rel: "noopener noreferrer" } as const;

/** 헤드라인: 크게, 요약 2줄 */
export function HeadlineCard({ a, now }: { a: NewsArticle; now: Date }) {
  return (
    <a href={a.url} {...linkProps} className="block rounded-xl bg-white p-4 ring-1 ring-slate-200 transition hover:ring-slate-400">
      <h3 className="text-lg leading-snug font-bold">
        {a.interest && <InterestBadge terms={a.interest} />}
        {a.title}
      </h3>
      <p className="mt-1.5 line-clamp-2 text-sm text-slate-600">{a.summary}</p>
      <Meta a={a} now={now} />
    </a>
  );
}

/** 목록 행: 제목 + 요약 2줄 */
export function NewsRow({ a, now }: { a: NewsArticle; now: Date }) {
  return (
    <a href={a.url} {...linkProps} className="block rounded-lg px-3 py-2.5 hover:bg-slate-50">
      <h4 className="line-clamp-2 text-[15px] leading-snug font-medium">
        {a.interest && <InterestBadge terms={a.interest} />}
        {a.title}
      </h4>
      <p className="mt-0.5 line-clamp-2 text-xs text-slate-500">{a.summary}</p>
      <Meta a={a} now={now} />
    </a>
  );
}

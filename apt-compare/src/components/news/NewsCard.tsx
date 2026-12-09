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

/** 언론사 첫 글자 동그라미 (외부 파비콘 요청 없이) */
function PressDot({ press }: { press: string }) {
  const ch = [...press.replace(/^www\./, "")][0]?.toUpperCase() ?? "·";
  return (
    <span aria-hidden className="grid h-4 w-4 shrink-0 place-items-center rounded-full bg-slate-200 text-[9px] leading-none font-bold text-slate-600">
      {ch}
    </span>
  );
}

/** 목록 행: 제목 + 언론사·시간 · 오른쪽 작은 별 */
export function NewsRow({ a, now }: { a: NewsArticle; now: Date }) {
  const imp = a.importance;
  return (
    <a href={a.url} {...linkProps} title={imp ? `중요도 ★${imp.stars}: ${imp.reasons.join(", ")}` : a.title} className="block py-3.5 hover:opacity-80">
      <h3 className="text-[15px] leading-snug font-semibold text-slate-900">
        {a.interest && <InterestBadge terms={a.interest} />}
        {a.title}
      </h3>
      <p className="mt-1.5 flex items-center gap-1.5 text-xs text-slate-400">
        <PressDot press={a.press} />
        <bdi className="max-w-[40%] truncate text-slate-500">{a.press}</bdi>
        <span aria-hidden>·</span>
        <time dateTime={a.publishedAt} className="shrink-0">
          {timeAgo(a.publishedAt, now)}
        </time>
        {imp && imp.coverage > 1 && <span className="shrink-0">· {imp.coverage}곳 보도</span>}
        {imp && <Stars n={imp.stars} />}
      </p>
    </a>
  );
}

export function Stars({ n, className = "ml-auto" }: { n: number; className?: string }) {
  return (
    <span className={`shrink-0 text-[10px] tracking-[-1px] text-amber-500 ${className}`} role="img" aria-label={`중요도 별 ${n}개`}>
      {"★".repeat(n)}
    </span>
  );
}

/** 맨 위 "지금 가장 큰 소식" 카드 */
export function HeadlineCard({ a, now, rank }: { a: NewsArticle; now: Date; rank: number }) {
  const imp = a.importance;
  return (
    <a href={a.url} {...linkProps} className="flex h-full flex-col justify-between gap-3 rounded-2xl bg-white p-4 hover:bg-slate-50">
      <div>
        <p className="flex items-center gap-1.5 text-xs font-semibold text-blue-600">
          {rank}
          {imp && <span className="font-normal text-slate-400">· {imp.coverage}곳 보도</span>}
          {imp && <Stars n={imp.stars} />}
        </p>
        <h3 className="mt-1.5 line-clamp-3 text-base leading-snug font-bold text-slate-900">{a.title}</h3>
      </div>
      <p className="flex items-center gap-1.5 text-xs text-slate-400">
        <PressDot press={a.press} />
        <bdi className="truncate text-slate-500">{a.press}</bdi>
        <span aria-hidden>·</span>
        <time dateTime={a.publishedAt} className="shrink-0">
          {timeAgo(a.publishedAt, now)}
        </time>
      </p>
    </a>
  );
}

/** "지금 가장 큰 소식": 24시간 안의 ★4 이상 상위 3개 (hot은 이미 중요도순) */
export function pickHeadlines(hot: NewsArticle[] | undefined, now: Date, n = 3): NewsArticle[] {
  if (!hot) return [];
  const since = now.getTime() - 24 * 3600_000;
  return hot.filter((a) => (a.importance?.stars ?? 0) >= 4 && Date.parse(a.publishedAt) >= since).slice(0, n);
}

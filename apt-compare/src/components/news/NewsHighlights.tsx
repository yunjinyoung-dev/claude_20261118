"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import type { NewsArticle, NewsDigest } from "@/domain/types";
import { useInterestTerms } from "@/store/interest";
import { Skeleton } from "@/components/ui/Skeleton";
import { HeadlineCard, NewsRow, pickHeadlines } from "./NewsCard";

/** 홈: 지금 가장 큰 소식 3개 + 관심지역 기사 몇 개, 나머지는 뉴스 탭으로 */
export function NewsHighlights() {
  const interest = useInterestTerms();
  const key = interest.join(",");
  const [data, setData] = useState<NewsDigest | null | "error">(null);
  const [now, setNow] = useState(() => new Date());

  useEffect(() => {
    const ctrl = new AbortController();
    const params = new URLSearchParams();
    if (key) params.set("interest", key);
    fetch(`/api/news?${params}`, { signal: ctrl.signal })
      .then((r) => r.json() as Promise<NewsDigest>)
      .then((d) => {
        setNow(new Date());
        setData(d);
      })
      .catch((e) => (e as Error).name !== "AbortError" && setData("error"));
    return () => ctrl.abort();
  }, [key]);

  if (data === "error" || (data && data.status !== "ok")) return null;
  const top = data ? pickHeadlines(data.hot, now) : [];
  const local: NewsArticle[] = data ? (data.articles ?? []).filter((a) => a.interest && !top.some((t) => t.id === a.id)).slice(0, 3) : [];

  return (
    <section aria-labelledby="hl-title" className="space-y-2.5">
      <div className="flex items-baseline justify-between">
        <h2 id="hl-title" className="text-lg font-bold">
          지금 큰 소식
        </h2>
        <Link href="/news" className="text-sm text-slate-500 hover:text-slate-800">
          뉴스 전체 ›
        </Link>
      </div>
      {!data ? (
        <Skeleton className="h-36 rounded-2xl" />
      ) : top.length === 0 ? (
        <Link href="/news" className="block rounded-2xl bg-white p-4 text-sm text-slate-500">
          지금은 크게 다뤄지는 소식이 없어요. 뉴스 탭에서 최신 기사를 볼 수 있어요 ›
        </Link>
      ) : (
        <ul className="-mx-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:px-0">
          {top.map((a, i) => (
            <li key={a.id} className="w-[78%] shrink-0 snap-start sm:w-auto">
              <HeadlineCard a={a} now={now} rank={i + 1} />
            </li>
          ))}
        </ul>
      )}
      {local.length > 0 && (
        <div className="rounded-2xl bg-white px-4">
          <p className="pt-3 text-xs font-semibold text-rose-600">내 관심지역</p>
          <ul className="divide-y divide-slate-100">
            {local.map((a) => (
              <li key={a.id}>
                <NewsRow a={a} now={now} />
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

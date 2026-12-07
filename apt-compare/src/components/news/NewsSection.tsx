"use client";
import { useEffect, useMemo, useState } from "react";
import type { NewsCategory, NewsDigest } from "@/domain/types";
import { NEWS_TABS } from "@/providers/news/keywords";
import { useInterestTerms } from "@/store/interest";
import { FormulaTip } from "@/components/ui/FormulaTip";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { HeadlineCard, NewsRow } from "./NewsCard";

type TabKey = "all" | NewsCategory;
type Load = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ok"; data: NewsDigest };

const LIST_PAGE = 20;
const GROUP = 4; // 모바일 가로 스와이프 한 장에 들어가는 기사 수

export function NewsSection() {
  const interest = useInterestTerms();
  const [tab, setTab] = useState<TabKey>("all");
  const [word, setWord] = useState<string | null>(null);
  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const [shown, setShown] = useState(LIST_PAGE);
  const [retry, setRetry] = useState(0);
  const [now, setNow] = useState(() => new Date());
  const interestKey = interest.join(",");

  useEffect(() => {
    const ctrl = new AbortController();
    setLoad((prev) => (prev.kind === "ok" ? prev : { kind: "loading" }));
    const params = new URLSearchParams();
    if (interestKey) params.set("interest", interestKey);
    if (word) params.set("word", word);
    fetch(`/api/news?${params}`, { signal: ctrl.signal })
      .then((r) => r.json() as Promise<NewsDigest>)
      .then((data) => {
        setNow(new Date());
        setLoad({ kind: "ok", data });
      })
      .catch((e) => {
        if ((e as Error).name !== "AbortError") setLoad({ kind: "error", message: "뉴스를 불러오지 못했습니다." });
      });
    return () => ctrl.abort();
  }, [interestKey, word, retry]);

  // "n분 전" 갱신
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  const data = load.kind === "ok" ? load.data : null;
  const articles = useMemo(
    () => (data?.articles ?? []).filter((a) => tab === "all" || a.categories.includes(tab)),
    [data, tab],
  );

  return (
    <section aria-labelledby="news-title" className="space-y-3">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h2 id="news-title" className="text-lg font-bold">
          오늘의 부동산·경제 뉴스
        </h2>
        {data?.status === "ok" && <CountDelta today={data.todayCount} yesterday={data.yesterdayCount} />}
      </div>

      {load.kind === "loading" && <NewsSkeleton />}
      {load.kind === "error" && <ErrorState message={load.message} onRetry={() => setRetry((n) => n + 1)} />}
      {data && data.status !== "ok" && (
        <ErrorState
          message={data.status === "not_configured" ? "뉴스 API 키가 아직 설정되지 않았습니다. 단지 검색·상세는 그대로 이용할 수 있어요." : `뉴스를 불러오지 못했습니다: ${data.message}`}
          onRetry={data.status === "error" ? () => setRetry((n) => n + 1) : undefined}
        />
      )}

      {data?.status === "ok" && (
        <>
          {/* 오늘의 키워드 */}
          {data.topKeywords.length > 0 && (
            <div className="flex items-center gap-2 overflow-x-auto pb-1">
              <span className="shrink-0 text-xs text-slate-500">
                오늘의 키워드
                <FormulaTip formula="오늘(한국시간) 수집된 기사 제목에서 단어를 뽑아 등장한 기사 수가 많은 순 5개. 검색어 자체(부동산·금리 등)와 숫자는 제외합니다. 누르면 그 단어가 들어간 기사만 봅니다." />
              </span>
              {data.topKeywords.map((k) => (
                <button
                  key={k.word}
                  onClick={() => {
                    setWord((w) => (w === k.word ? null : k.word));
                    setShown(LIST_PAGE);
                  }}
                  aria-pressed={word === k.word}
                  className={`shrink-0 rounded-full px-3 py-1 text-sm ring-1 ${word === k.word ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-100"}`}
                >
                  #{k.word} <span className="text-xs opacity-60">{k.count}</span>
                </button>
              ))}
              {word && !data.topKeywords.some((k) => k.word === word) && (
                <button onClick={() => setWord(null)} className="shrink-0 rounded-full bg-slate-900 px-3 py-1 text-sm text-white">
                  #{word} ✕
                </button>
              )}
            </div>
          )}

          {/* 탭 */}
          <div role="tablist" aria-label="뉴스 분류" className="flex gap-1 overflow-x-auto border-b border-slate-200">
            {NEWS_TABS.map((t) => (
              <button
                key={t.key}
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => {
                  setTab(t.key);
                  setShown(LIST_PAGE);
                }}
                className={`-mb-px shrink-0 border-b-2 px-3 py-2 text-sm ${tab === t.key ? "border-slate-900 font-semibold text-slate-900" : "border-transparent text-slate-500"}`}
              >
                {t.label}
                <span className="ml-1 text-xs text-slate-400">{data.categoryCounts[t.key]}</span>
              </button>
            ))}
          </div>

          {data.warnings.length > 0 && <p className="text-xs text-amber-700">일부 출처를 불러오지 못했어요: {data.warnings.join(", ")}</p>}

          {articles.length === 0 ? (
            <EmptyState title={word ? `'${word}' 기사가 없어요` : "이 분류의 기사가 없어요"} />
          ) : (
            <NewsList articles={articles} shown={shown} now={now} onMore={() => setShown((n) => n + LIST_PAGE)} />
          )}

          <p className="text-[11px] text-slate-400">
            구글 뉴스·국토교통부 보도자료 RSS에서 모은 제목·요약입니다. 기사를 누르면 언론사 원문으로 이동합니다. {interest.length > 0 && `'내 관심지역'은 최근 본 단지의 지역명(${interest.slice(0, 4).join(", ")}${interest.length > 4 ? " 등" : ""})이 제목에 들어간 기사입니다.`}
          </p>
        </>
      )}
    </section>
  );
}

function NewsList({ articles, shown, now, onMore }: { articles: NewsDigest["articles"]; shown: number; now: Date; onMore: () => void }) {
  const headlines = articles.slice(0, 2);
  const rest = articles.slice(2, 2 + shown);
  const groups: (typeof rest)[] = [];
  for (let i = 0; i < rest.length; i += GROUP) groups.push(rest.slice(i, i + GROUP));

  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2">
        {headlines.map((a) => (
          <HeadlineCard key={a.id} a={a} now={now} />
        ))}
      </div>
      {/* 모바일: 4건씩 묶어 가로 스와이프 / 데스크톱: 2열 목록 */}
      <div className="-mx-4 flex snap-x snap-mandatory gap-3 overflow-x-auto px-4 pb-2 sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-x-4 sm:gap-y-0 sm:overflow-visible sm:rounded-xl sm:bg-white sm:p-2 sm:ring-1 sm:ring-slate-200">
        {groups.map((g, i) => (
          <div key={i} className="w-[86%] shrink-0 snap-start divide-y divide-slate-100 rounded-xl bg-white ring-1 ring-slate-200 sm:contents">
            {g.map((a) => (
              <NewsRow key={a.id} a={a} now={now} />
            ))}
          </div>
        ))}
      </div>
      {articles.length > 2 + shown && (
        <button onClick={onMore} className="w-full rounded-lg bg-white py-2 text-sm text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50">
          기사 더 보기
        </button>
      )}
    </div>
  );
}

function CountDelta({ today, yesterday }: { today: number; yesterday: number }) {
  const diff = today - yesterday;
  const color = diff > 0 ? "text-[var(--up)]" : diff < 0 ? "text-[var(--down)]" : "text-slate-500";
  return (
    <p className="text-sm text-slate-600">
      오늘 기사 <b className="text-slate-900">{today.toLocaleString("ko-KR")}</b>건
      <span className={`ml-1.5 ${color}`}>
        {diff === 0 ? "– 어제와 같음" : `${diff > 0 ? "▲" : "▼"} ${Math.abs(diff).toLocaleString("ko-KR")}건`}
      </span>
      <span className="text-xs text-slate-400"> (어제 같은 시각 {yesterday.toLocaleString("ko-KR")}건)</span>
      <FormulaTip formula="6개 검색어로 수집해 중복을 뺀 기사 중 오늘 0시~지금 발행 건수 vs 어제 0시~어제 같은 시각 발행 건수(한국시간). 검색어마다 최근 1,000건까지만 받을 수 있어 실제 전체 기사 수보다 적을 수 있는 추세 지표입니다." />
    </p>
  );
}

function NewsSkeleton() {
  return (
    <div className="space-y-3" aria-label="뉴스 불러오는 중">
      <div className="flex gap-2">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-7 w-16 rounded-full" />
        ))}
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Skeleton className="h-28" />
        <Skeleton className="h-28" />
      </div>
      <Skeleton className="h-48" />
    </div>
  );
}

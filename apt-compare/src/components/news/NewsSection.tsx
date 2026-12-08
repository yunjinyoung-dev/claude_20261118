"use client";
import { Fragment, useEffect, useMemo, useState } from "react";
import type { NewsCategory, NewsDigest } from "@/domain/types";
import { NEWS_TABS, NEWS_TOPICS } from "@/providers/news/keywords";
import { useInterestTerms } from "@/store/interest";
import { FormulaTip } from "@/components/ui/FormulaTip";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { NewsRow, Stars } from "./NewsCard";
import { IMPORTANCE_FORMULA } from "@/domain/news-importance";

type TabKey = "all" | NewsCategory;
type Load = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ok"; data: NewsDigest };

const LIST_PAGE = 10;

export function NewsSection() {
  const interest = useInterestTerms();
  const [tab, setTab] = useState<TabKey>("all");
  const [word, setWord] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [qInput, setQInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [sort, setSort] = useState<"hot" | "new">("hot");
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
    if (tab !== "all") params.set("cat", tab);
    if (q) params.set("q", q);
    setBusy(true);
    fetch(`/api/news?${params}`, { signal: ctrl.signal })
      .then((r) => r.json() as Promise<NewsDigest>)
      .then((data) => {
        setNow(new Date());
        setLoad({ kind: "ok", data });
        setBusy(false);
      })
      .catch((e) => {
        if ((e as Error).name !== "AbortError") {
          setLoad({ kind: "error", message: "뉴스를 불러오지 못했습니다." });
          setBusy(false);
        }
      });
    return () => ctrl.abort();
  }, [interestKey, word, tab, q, retry]);

  const selectTab = (key: TabKey) => {
    setTab((t) => (t === key && key !== "all" && NEWS_TOPICS.some((x) => x.key === key) ? "all" : key));
    setShown(LIST_PAGE);
  };

  // "n분 전" 갱신
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 60_000);
    return () => clearInterval(t);
  }, []);

  const data = load.kind === "ok" ? load.data : null;
  const articles = useMemo(
    () => ((sort === "hot" ? data?.hot : undefined) ?? data?.articles ?? []).filter((a) => tab === "all" || a.categories.includes(tab)),
    [data, tab, sort],
  );

  return (
    <section aria-labelledby="news-title" className="space-y-3">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2">
        <h2 id="news-title" className="text-base font-bold">
          부동산·경제 뉴스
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
          {/* 수집 기사 검색 */}
          <form
            role="search"
            onSubmit={(e) => {
              e.preventDefault();
              setQ(qInput.trim());
              setShown(LIST_PAGE);
            }}
            className="relative"
          >
            <input
              type="search"
              value={qInput}
              onChange={(e) => setQInput(e.target.value)}
              placeholder="🔍 모은 기사에서 검색 (예: 삼성 HBM)"
              aria-label="뉴스 검색"
              enterKeyHint="search"
              className="h-9 w-full rounded-lg border border-slate-300 bg-white pr-14 pl-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
            />
            <button className="absolute top-1 right-1 h-7 rounded-md bg-slate-900 px-2.5 text-xs font-semibold text-white hover:bg-slate-700">검색</button>
          </form>
          {q && (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-blue-50 px-3 py-1.5 text-xs text-blue-900">
              <span>
                &lsquo;<b>{q}</b>&rsquo; {(data.searchCount ?? 0).toLocaleString("ko-KR")}건
                <span className="text-blue-700"> · 최근 2일{tab !== "all" ? ` · ${[...NEWS_TABS, ...NEWS_TOPICS].find((t) => t.key === tab)?.label}` : ""}</span>
              </span>
              <button
                onClick={() => {
                  setQ("");
                  setQInput("");
                }}
                className="shrink-0 rounded px-1.5 text-blue-700 hover:bg-blue-100"
              >
                지우기 ✕
              </button>
            </div>
          )}

          {/* 분류 + 관심 테마: 한 줄 */}
          <div role="tablist" aria-label="뉴스 분류" className="-mx-4 flex items-center gap-1.5 overflow-x-auto px-4 pb-0.5 sm:mx-0 sm:flex-wrap sm:px-0">
            {[...NEWS_TABS, ...NEWS_TOPICS].map((t, i) => (
              <Fragment key={t.key}>
                {i === NEWS_TABS.length && <span aria-hidden className="mx-0.5 h-4 w-px shrink-0 bg-slate-300" />}
                <button
                  role="tab"
                  aria-selected={tab === t.key}
                  onClick={() => selectTab(t.key)}
                  className={`shrink-0 rounded-full px-2.5 py-1 text-xs ${
                    tab === t.key ? "bg-slate-900 font-semibold text-white" : i >= NEWS_TABS.length ? "bg-blue-50 text-blue-800 hover:bg-blue-100" : "bg-white text-slate-700 ring-1 ring-slate-200 hover:bg-slate-100"
                  }`}
                >
                  {t.label}
                  {!q && <span className="ml-1 opacity-60">{data.categoryCounts[t.key]}</span>}
                </button>
              </Fragment>
            ))}
          </div>

          {/* 오늘의 키워드 */}
          {!q && data.topKeywords.length > 0 && (
            <div className="-mx-4 flex items-center gap-1 overflow-x-auto px-4 text-xs sm:mx-0 sm:px-0">
              <span className="shrink-0 text-slate-400">
                많이 나온 말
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
                  className={`shrink-0 rounded px-1.5 py-0.5 ${word === k.word ? "bg-slate-900 text-white" : "text-slate-600 hover:bg-slate-100"}`}
                >
                  #{k.word}
                </button>
              ))}
              {word && !data.topKeywords.some((k) => k.word === word) && (
                <button onClick={() => setWord(null)} className="shrink-0 rounded bg-slate-900 px-1.5 py-0.5 text-white">
                  #{word} ✕
                </button>
              )}
            </div>
          )}

          {/* 정렬 */}
          <div className="flex items-center justify-between gap-2 text-xs">
            <div role="radiogroup" aria-label="뉴스 정렬" className="inline-flex rounded-lg bg-slate-100 p-0.5">
              {(
                [
                  ["hot", "중요도순"],
                  ["new", "최신순"],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  role="radio"
                  aria-checked={sort === k}
                  onClick={() => {
                    setSort(k);
                    setShown(LIST_PAGE);
                  }}
                  className={`rounded-md px-2.5 py-1 ${sort === k ? "bg-white font-semibold text-slate-900 shadow-sm" : "text-slate-500"}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <span className="text-slate-400">
              <span className="text-amber-500">★</span> 많을수록 큰 이슈 (5개 만점)
              <FormulaTip label="중요도 기준" formula={IMPORTANCE_FORMULA} />
            </span>
          </div>

          {data.warnings.length > 0 && <p className="text-xs text-amber-700">일부 출처를 불러오지 못했어요: {data.warnings.join(", ")}</p>}

          {articles.length === 0 ? (
            <EmptyState title={q ? `'${q}'이(가) 들어간 기사가 없어요` : word ? `'${word}' 기사가 없어요` : "이 분류의 기사가 없어요"}>{q ? "최근 2일 동안 모은 기사 안에서만 찾아요. 다른 단어로 검색해 보세요." : null}</EmptyState>
          ) : (
            <NewsList busy={busy} articles={articles} shown={shown} now={now} grouped={sort === "hot"} onMore={() => setShown((n) => n + LIST_PAGE)} />
          )}

          <p className="text-[11px] text-slate-400">
            구글 뉴스·국토교통부 보도자료 RSS의 제목만 보여 주고, 누르면 언론사 원문으로 이동해요. {interest.length > 0 && `'관심지역'은 최근 본 단지의 지역명(${interest.slice(0, 3).join(", ")}${interest.length > 3 ? " 등" : ""})이 제목에 든 기사예요.`}
          </p>
        </>
      )}
    </section>
  );
}

const STAR_LABEL: Record<number, string> = { 5: "핫이슈", 4: "주요 뉴스", 3: "주목할 뉴스", 2: "일반", 1: "단신" };

function NewsList({ articles, shown, now, onMore, busy, grouped }: { articles: NewsDigest["articles"]; shown: number; now: Date; onMore: () => void; busy: boolean; grouped: boolean }) {
  const list = articles.slice(0, shown);
  // 중요도순: 별 개수별 묶음, 최신순: 한 묶음
  const groups: { stars: number | null; items: typeof list }[] = [];
  for (const a of list) {
    const s = grouped ? (a.importance?.stars ?? 1) : null;
    const last = groups[groups.length - 1];
    if (last && last.stars === s) last.items.push(a);
    else groups.push({ stars: s, items: [a] });
  }
  return (
    <div className={`space-y-2 transition-opacity ${busy ? "opacity-50" : ""}`}>
      {groups.map((g) => (
        <section key={g.stars ?? "all"} aria-label={g.stars ? `별 ${g.stars}개 ${STAR_LABEL[g.stars]}` : undefined}>
          {g.stars && (
            <h3 className="mb-1 flex items-center gap-1.5 px-1 text-xs font-semibold text-slate-600">
              <Stars n={g.stars} className="text-sm" /> {STAR_LABEL[g.stars]}
            </h3>
          )}
          <ul className="divide-y divide-slate-100 overflow-hidden rounded-xl bg-white ring-1 ring-slate-200 sm:grid sm:grid-cols-2 sm:divide-y-0">
            {g.items.map((a) => (
              <li key={a.id} className="sm:border-b sm:border-slate-100">
                <NewsRow a={a} now={now} />
              </li>
            ))}
          </ul>
        </section>
      ))}
      {articles.length > shown && (
        <button onClick={onMore} className="w-full rounded-lg bg-white py-2 text-xs text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50">
          기사 더 보기 <span className="text-slate-400">({(articles.length - shown).toLocaleString("ko-KR")}건 남음)</span>
        </button>
      )}
    </div>
  );
}

function CountDelta({ today, yesterday }: { today: number; yesterday: number }) {
  const diff = today - yesterday;
  const color = diff > 0 ? "text-[var(--up)]" : diff < 0 ? "text-[var(--down)]" : "text-slate-500";
  return (
    <p className="text-xs text-slate-500">
      오늘 <b className="text-slate-800">{today.toLocaleString("ko-KR")}</b>건
      <span className={`ml-1 ${color}`}>{diff === 0 ? "–" : `${diff > 0 ? "▲" : "▼"}${Math.abs(diff).toLocaleString("ko-KR")}`}</span>
      <FormulaTip formula={`어제 같은 시각까지 ${yesterday.toLocaleString("ko-KR")}건과 비교. 여러 검색어로 구글 뉴스에서 최근 2일치를 모아 중복을 뺀 기사 중 오늘 0시~지금 발행 건수 vs 어제 0시~어제 같은 시각 발행 건수(한국시간). 검색어마다 약 100건까지만 받을 수 있어 실제 전체 기사 수보다 적은 추세 지표입니다.`} />
    </p>
  );
}

function NewsSkeleton() {
  return (
    <div className="space-y-3" aria-label="뉴스 불러오는 중">
      <Skeleton className="h-9" />
      <div className="flex gap-1.5">
        {[0, 1, 2, 3, 4].map((i) => (
          <Skeleton key={i} className="h-6 w-14 rounded-full" />
        ))}
      </div>
      <Skeleton className="h-72" />
    </div>
  );
}

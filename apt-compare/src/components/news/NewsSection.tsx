"use client";
import { useEffect, useMemo, useState } from "react";
import type { NewsCategory, NewsDigest } from "@/domain/types";
import { NEWS_TABS, NEWS_TOPICS } from "@/providers/news/keywords";
import { useInterestTerms } from "@/store/interest";
import { FormulaTip } from "@/components/ui/FormulaTip";
import { Skeleton } from "@/components/ui/Skeleton";
import { EmptyState, ErrorState } from "@/components/ui/States";
import { HeadlineCard, NewsRow, pickHeadlines } from "./NewsCard";
import { IMPORTANCE_FORMULA } from "@/domain/news-importance";

type TabKey = "all" | NewsCategory;
type Load = { kind: "loading" } | { kind: "error"; message: string } | { kind: "ok"; data: NewsDigest };

const LIST_PAGE = 15;

export function NewsSection({ page = false }: { page?: boolean }) {
  const interest = useInterestTerms();
  const [tab, setTab] = useState<TabKey>("all");
  const [q, setQ] = useState("");
  const [qInput, setQInput] = useState("");
  const [busy, setBusy] = useState(false);
  // 중요도 별 다중 선택 (기본: ★5·★4). 하나도 안 고르면 전체
  const [stars, setStars] = useState<number[]>([5, 4]);
  const [searchOpen, setSearchOpen] = useState(false);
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
  }, [interestKey, tab, q, retry]);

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
  // 같은 소식은 하나로 묶은 목록(hot)을 최신순으로, 별 필터 적용
  const articles = useMemo(
    () =>
      [...(data?.hot ?? data?.articles ?? [])]
        .filter((a) => (tab === "all" || a.categories.includes(tab)) && (stars.length === 0 || stars.includes(a.importance?.stars ?? 1)))
        .sort((x, y) => y.publishedAt.localeCompare(x.publishedAt)),
    [data, tab, stars],
  );
  // 맨 위 "지금 가장 큰 소식": 전체 탭·검색 없음일 때, 24시간 안의 ★4 이상 상위 3개 (hot은 중요도순)
  const headlines = useMemo(() => {
    if (tab !== "all" || q) return [];
    return pickHeadlines(data?.hot, now);
  }, [data, tab, q, now]);
  const listed = useMemo(() => {
    const top = new Set(headlines.map((a) => a.id));
    return articles.filter((a) => !top.has(a.id));
  }, [articles, headlines]);
  const starCounts = useMemo(() => {
    const c = [0, 0, 0, 0, 0, 0];
    for (const a of data?.hot ?? []) if (tab === "all" || a.categories.includes(tab)) c[a.importance?.stars ?? 1]++;
    return c;
  }, [data, tab]);

  return (
    <section aria-labelledby="news-title" className="space-y-3">
      <div className={`flex items-center justify-between gap-2 ${page ? "pr-12" : ""}`}>
        <div className="flex min-w-0 items-baseline gap-2">
          {page ? (
            <h1 id="news-title" className="text-[22px] font-extrabold tracking-tight">
              뉴스
            </h1>
          ) : (
            <h2 id="news-title" className="text-lg font-bold">
              뉴스
            </h2>
          )}
          {data?.status === "ok" && <CountDelta today={data.todayCount} yesterday={data.yesterdayCount} />}
        </div>
        <button
          onClick={() => setSearchOpen((o) => !o || Boolean(q))}
          aria-label="뉴스 검색"
          aria-expanded={searchOpen || Boolean(q)}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-slate-600 hover:bg-slate-100"
        >
          <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
        </button>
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
          {(searchOpen || q) && (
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
                autoFocus={!q}
                value={qInput}
                onChange={(e) => setQInput(e.target.value)}
                placeholder="모은 기사에서 검색 (예: 삼성 HBM)"
                aria-label="뉴스 검색어"
                enterKeyHint="search"
                className="h-10 w-full rounded-full border border-slate-300 bg-white pr-16 pl-4 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
              />
              <button className="absolute top-1.5 right-1.5 h-7 rounded-full bg-slate-900 px-3 text-xs font-semibold text-white hover:bg-slate-700">검색</button>
            </form>
          )}
          {q && (
            <div className="flex items-center justify-between gap-2 rounded-lg bg-blue-50 px-3 py-1.5 text-xs text-blue-900">
              <span>
                &lsquo;<b>{q}</b>&rsquo; {(data.searchCount ?? 0).toLocaleString("ko-KR")}건<span className="text-blue-700"> · 최근 2일</span>
              </span>
              <button
                onClick={() => {
                  setQ("");
                  setQInput("");
                  setSearchOpen(false);
                }}
                className="shrink-0 rounded px-1.5 text-blue-700 hover:bg-blue-100"
              >
                지우기 ✕
              </button>
            </div>
          )}

          {headlines.length > 0 && (
            <ul aria-label="지금 가장 큰 소식" className="-mx-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:px-0">
              {headlines.map((a, i) => (
                <li key={a.id} className="w-[78%] shrink-0 snap-start sm:w-auto">
                  <HeadlineCard a={a} now={now} rank={i + 1} />
                </li>
              ))}
            </ul>
          )}

          {/* 분류 + 관심 테마 */}
          <div role="tablist" aria-label="뉴스 분류" className="-mx-4 flex items-center gap-2 overflow-x-auto px-4 pb-0.5 sm:mx-0 sm:flex-wrap sm:px-0">
            {[...NEWS_TABS, ...NEWS_TOPICS].map((t) => (
              <button
                key={t.key}
                role="tab"
                aria-selected={tab === t.key}
                onClick={() => selectTab(t.key)}
                className={`shrink-0 rounded-full px-3.5 py-1.5 text-sm font-medium ${
                  tab === t.key ? "bg-slate-900 text-white" : "bg-white text-slate-600 hover:bg-slate-100"
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* 중요도 별 필터 */}
          <div role="group" aria-label="중요도로 거르기 (여러 개 선택)" className="-mx-4 flex items-center gap-1 overflow-x-auto px-4 text-xs sm:mx-0 sm:px-0">
            <span className="mr-1 shrink-0 text-slate-400">중요도</span>
            {[5, 4, 3, 2, 1].map((n) => (
              <button
                key={n}
                aria-pressed={stars.includes(n)}
                aria-label={`별 ${n}개 기사만 (${starCounts[n]}건)`}
                onClick={() => {
                  setStars((s) => (s.includes(n) ? s.filter((x) => x !== n) : [...s, n]));
                  setShown(LIST_PAGE);
                }}
                className={`shrink-0 rounded-full px-2.5 py-1 font-semibold tabular-nums ${
                  stars.includes(n) ? "bg-amber-100 text-amber-800" : "text-slate-400 hover:bg-white"
                }`}
              >
                ★{n}
              </button>
            ))}
            {stars.length > 0 && (
              <button
                onClick={() => {
                  setStars([]);
                  setShown(LIST_PAGE);
                }}
                className="shrink-0 px-1.5 text-slate-500 underline-offset-2 hover:underline"
              >
                전체
              </button>
            )}
            <FormulaTip label="중요도 기준" formula={`별이 많을수록 사회적으로 크게 다뤄지는 이슈예요(5개 만점, 여러 개 선택 가능). ${IMPORTANCE_FORMULA} 구글 뉴스·국토교통부 보도자료 RSS의 제목만 보여 주고, 누르면 언론사 원문으로 이동해요. 같은 소식은 하나로 묶었어요.${interest.length > 0 ? ` '관심지역'은 최근 본 단지의 지역명(${interest.slice(0, 3).join(", ")}${interest.length > 3 ? " 등" : ""})이 제목에 든 기사예요.` : ""}`} />
          </div>

          {data.warnings.length > 0 && <p className="text-[11px] text-slate-400">일부 출처를 잠시 불러오지 못했어요 ({data.warnings.length})</p>}

          {listed.length === 0 ? (
            <EmptyState title={q ? `'${q}'이(가) 들어간 기사가 없어요` : stars.length ? `선택한 별점(${[...stars].sort((a, b) => b - a).map((n) => `★${n}`).join("·")}) 기사가 없어요` : "이 분류의 기사가 없어요"}>
              {stars.length ? "별을 더 고르거나 '전체'를 눌러 보세요." : q ? "최근 2일 동안 모은 기사 안에서만 찾아요. 다른 단어로 검색해 보세요." : null}</EmptyState>
          ) : (
            <NewsList busy={busy} articles={listed} shown={shown} now={now} onMore={() => setShown((n) => n + LIST_PAGE)} />
          )}

        </>
      )}
    </section>
  );
}

function NewsList({ articles, shown, now, onMore, busy }: { articles: NewsDigest["articles"]; shown: number; now: Date; onMore: () => void; busy: boolean }) {
  return (
    <div className={`transition-opacity ${busy ? "opacity-50" : ""}`}>
      <ul className="divide-y divide-slate-100 rounded-2xl bg-white px-4 sm:grid sm:grid-cols-2 sm:gap-x-8 sm:divide-y-0">
        {articles.slice(0, shown).map((a) => (
          <li key={a.id} className="sm:border-b sm:border-slate-100">
            <NewsRow a={a} now={now} />
          </li>
        ))}
      </ul>
      {articles.length > shown && (
        <button onClick={onMore} className="mt-2 w-full rounded-2xl bg-white py-3 text-sm font-medium text-slate-600 hover:bg-slate-50">
          더 보기 <span className="text-xs text-slate-400">{(articles.length - shown).toLocaleString("ko-KR")}</span>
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

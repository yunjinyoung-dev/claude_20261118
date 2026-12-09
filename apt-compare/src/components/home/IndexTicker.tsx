"use client";
import { useEffect, useState } from "react";
import type { IndexQuote, MarketResponse } from "@/domain/market";
import { Skeleton } from "@/components/ui/Skeleton";

const fmt = (n: number, d = 2) => n.toLocaleString("ko-KR", { minimumFractionDigits: d, maximumFractionDigits: d });

/** 홈 맨 위 지수 띠: 장중 15초마다, 장 마감이면 5분마다 갱신 (화면이 보일 때만) */
export function IndexTicker() {
  const [data, setData] = useState<MarketResponse | null>(null);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let alive = true;
    const load = async () => {
      try {
        const r = await fetch("/api/market");
        const j = (await r.json()) as MarketResponse;
        if (alive) setData(j);
        const live = j.open.kr || j.open.us;
        schedule(live ? 15_000 : 300_000);
      } catch {
        schedule(60_000);
      }
    };
    const schedule = (ms: number) => {
      clearTimeout(timer);
      if (alive) timer = setTimeout(() => (document.visibilityState === "visible" ? load() : schedule(ms)), ms);
    };
    const onVisible = () => document.visibilityState === "visible" && load();
    load();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, []);

  if (!data) return <Skeleton className="h-16" />;
  if (data.status === "not_configured") return null;
  if (data.status === "error" || data.quotes.length === 0) {
    return <p className="text-xs text-slate-400">지수를 불러오지 못했어요{data.message ? ` (${data.message})` : ""}</p>;
  }

  return (
    <section aria-label="국내·해외 지수" className="-mx-4 sm:mx-0">
      <ul className="flex gap-2 overflow-x-auto px-4 pb-0.5 sm:px-0">
        {data.quotes.map((q) => (
          <Item key={q.key} q={q} live={q.kind === "kr" ? data.open.kr : q.kind === "us" ? data.open.us : data.open.kr || data.open.us} />
        ))}
      </ul>
      <p className="mt-1 px-4 text-[10px] text-slate-400 sm:px-0">
        {data.source ?? "증권사"} · {new Date(data.fetchedAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })} 기준
        {!(data.open.kr || data.open.us) && " · 장 마감"}
        {data.quotes.some((q) => q.note?.includes("ETF")) && " · 미국 지수는 토스 API에 없어 추종 ETF 가격으로 보여요"}
      </p>
    </section>
  );
}

function valueText(q: IndexQuote) {
  if (q.unit === "%") return `${fmt(q.value, 3)}%`;
  if (q.unit === "$") return `$${fmt(q.value)}`;
  if (q.unit === "원") return `${fmt(q.value)}원`;
  return fmt(q.value);
}

function Item({ q, live }: { q: IndexQuote; live: boolean }) {
  const color = q.change > 0 ? "text-[var(--up)]" : q.change < 0 ? "text-[var(--down)]" : "text-slate-500";
  const arrow = q.change > 0 ? "▲" : q.change < 0 ? "▼" : "–";
  return (
    <li className="shrink-0 rounded-xl bg-white px-3 py-2 ring-1 ring-slate-200" title={q.note}>
      <p className="flex items-center gap-1 text-[11px] text-slate-500">
        {q.label}
        {q.note?.includes("ETF") && <span className="rounded bg-slate-100 px-1 text-[9px] text-slate-500">ETF</span>}
        {live && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" title="장중" aria-label="장중" />}
      </p>
      <p className="text-sm font-bold tabular-nums">{valueText(q)}</p>
      <p className={`text-[11px] tabular-nums ${color}`}>
        {q.unit === "%" ? (
          <>
            {arrow} {fmt(Math.abs(q.change), 3)}%p
          </>
        ) : (
          <>
            {arrow} {fmt(Math.abs(q.change))} ({q.rate > 0 ? "+" : ""}
            {fmt(q.rate)}%)
          </>
        )}
      </p>
    </li>
  );
}

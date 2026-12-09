"use client";
import { useEffect, useMemo, useState } from "react";
import { GROUP_LABEL, type IndexQuote, type MarketGroup, type MarketResponse } from "@/domain/market";
import { Skeleton } from "@/components/ui/Skeleton";
import { FormulaTip } from "@/components/ui/FormulaTip";

const EXPAND_KEY = "apt:market-expanded";
const GROUP_ORDER: MarketGroup[] = ["kr", "us", "futures", "asia", "rates", "fx", "commodity"];

const fmt = (n: number, d = 2) => n.toLocaleString("ko-KR", { minimumFractionDigits: d, maximumFractionDigits: d });

/**
 * 홈 맨 위 시장 지표.
 * - 위: 주요 지표 7개 (미국 정규장이 닫혀 있으면 S&P500·나스닥 대신 선물)
 * - '전체 지표 보기': 국내·미국·선물·아시아·금리·환율·원자재·코인
 * - 갱신: 서버가 알려 주는 주기(장중 15초 · 선물/환율 거래 중 1분 · 모두 쉼 5분), 화면이 보일 때만
 */
export function IndexTicker() {
  const [data, setData] = useState<MarketResponse | null>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => setExpanded(localStorage.getItem(EXPAND_KEY) === "1"), []);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    let alive = true;
    const schedule = (ms: number) => {
      clearTimeout(timer);
      if (alive) timer = setTimeout(() => (document.visibilityState === "visible" ? load() : schedule(ms)), ms);
    };
    const load = async () => {
      try {
        const j = (await (await fetch("/api/market")).json()) as MarketResponse;
        if (alive) setData(j);
        schedule((j.refreshSec ?? 300) * 1000);
      } catch {
        schedule(60_000);
      }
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

  const byKey = useMemo(() => new Map((data?.quotes ?? []).map((q) => [q.key, q])), [data]);

  if (!data) return <Skeleton className="h-24" />;
  // 실패하면 숨긴다 (원인은 /api/market 응답과 서버 로그에서 확인)
  if (data.status !== "ok" || data.quotes.length === 0) return null;

  const grouped = data.quotes.some((q) => q.group);
  const usLive = data.open.us;
  const mainKeys = ["kospi", "kosdaq", usLive ? "spx" : "es", usLive ? "nasdaq" : "nq", "usdkrw", "us10y", "vix"];
  const main = grouped ? mainKeys.map((k) => byKey.get(k)).filter((q): q is IndexQuote => Boolean(q)) : data.quotes;
  const refresh = data.refreshSec ?? 300;
  const toggle = () => {
    setExpanded((e) => {
      localStorage.setItem(EXPAND_KEY, e ? "0" : "1");
      return !e;
    });
  };

  return (
    <section aria-label="시장 지표" className="space-y-2">
      <ul className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-0.5 sm:mx-0 sm:px-0">
        {main.map((q) => (
          <li key={q.key} className="w-40 shrink-0 snap-start">
            <Card q={q} />
          </li>
        ))}
      </ul>

      <div className="flex items-center justify-between gap-2 text-[10px] text-slate-400">
        <span>
          {data.source} · {new Date(data.fetchedAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", second: "2-digit" })} ·{" "}
          {refresh <= 15 ? "15초마다" : refresh <= 60 ? "1분마다" : "5분마다"} 갱신
          {!usLive && grouped && " · 미국장 밖에는 선물로 방향을 봐요"}
          <FormulaTip
            label="갱신 기준"
            formula="국내(09:00~15:30)·미국(뉴욕 09:30~16:00) 정규장 중에는 15초, 그 밖에 미국 선물·환율·아시아 증시가 거래 중이면 1분, 모두 쉬면 5분마다 갱신합니다. 휴장일 반영(한국거래소·NYSE 2026~2027). 큰 숫자는 지금 값, 아래 작은 줄은 전일(직전 거래일) 종가 대비 등락이에요. 선은 오늘 흐름(5분 간격), 점선은 전일 종가. 야후 파이낸스 비공식 데이터라 지연·누락이 있을 수 있어요."
          />
        </span>
        {grouped && (
          <button onClick={toggle} aria-expanded={expanded} className="shrink-0 rounded-full bg-white px-2.5 py-1 text-xs text-slate-600 ring-1 ring-slate-200 hover:bg-slate-50">
            {expanded ? "접기 ▴" : `전체 지표 ${data.quotes.length}개 ▾`}
          </button>
        )}
      </div>

      {grouped && expanded && (
        <div className="space-y-3 rounded-2xl bg-white p-3 ring-1 ring-slate-200">
          {GROUP_ORDER.map((g) => {
            const items = data.quotes.filter((q) => q.group === g);
            if (!items.length) return null;
            return (
              <section key={g} aria-label={GROUP_LABEL[g]}>
                <h3 className="mb-1.5 text-xs font-semibold text-slate-600">{GROUP_LABEL[g]}</h3>
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
                  {items.map((q) => (
                    <li key={q.key}>
                      <Card q={q} flat />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      )}
    </section>
  );
}

function valueText(q: IndexQuote) {
  const d = q.digits ?? 2;
  if (q.unit === "%") return `${fmt(q.value, d)}%`;
  if (q.unit === "$") return `$${fmt(q.value, d)}`;
  if (q.unit === "원") return `${fmt(q.value, d)}`;
  return fmt(q.value, d);
}

function Card({ q, flat = false }: { q: IndexQuote; flat?: boolean }) {
  const up = q.change > 0;
  const down = q.change < 0;
  const color = up ? "text-[var(--up)]" : down ? "text-[var(--down)]" : "text-slate-500";
  const arrow = up ? "▲" : down ? "▼" : "–";
  const d = q.digits ?? 2;
  const pct = q.unit === "%";
  return (
    <div className={`h-full rounded-xl px-2.5 py-2 ${flat ? "bg-slate-50" : "bg-white ring-1 ring-slate-200"}`} title={q.note}>
      <p className="flex items-center gap-1 truncate text-[11px] text-slate-500">
        <span className="truncate">{q.label}</span>
        {q.unit === "원" && <span className="shrink-0 text-[9px] text-slate-400">원</span>}
        {q.live && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" title="거래 중" aria-label="거래 중" />}
      </p>
      {/* 지금 값 */}
      <p className={`text-base leading-tight font-bold tabular-nums ${color}`}>{valueText(q)}</p>
      {q.spark && q.spark.length > 1 && <Spark points={q.spark} prev={q.prev} up={up} down={down} />}
      {/* 전일 대비 */}
      <p className={`mt-0.5 flex flex-wrap items-baseline gap-x-1 text-[11px] leading-tight tabular-nums ${color}`}>
        <span className="shrink-0 text-[9px] whitespace-nowrap text-slate-400">전일비</span>
        <span>
          {arrow}
          {pct ? `${fmt(Math.abs(q.change), d)}%p` : fmt(Math.abs(q.change), d)}
        </span>
        {!pct && (
          <span className="rounded bg-current/10 px-0.5 font-semibold">
            {q.rate > 0 ? "+" : ""}
            {fmt(q.rate)}%
          </span>
        )}
      </p>
      {q.prev != null && <p className="text-[9px] text-slate-400 tabular-nums">전일 {pct ? `${fmt(q.prev, d)}%` : fmt(q.prev, d)}</p>}
    </div>
  );
}

/** 오늘 흐름 미니 차트 (점선 = 전일 종가) */
function Spark({ points, prev, up, down }: { points: number[]; prev?: number; up: boolean; down: boolean }) {
  const W = 100;
  const H = 22;
  const all = prev != null ? [...points, prev] : points;
  const min = Math.min(...all);
  const max = Math.max(...all);
  const span = max - min || 1;
  const y = (v: number) => H - 1 - ((v - min) / span) * (H - 2);
  const path = points.map((v, i) => `${((i / (points.length - 1)) * W).toFixed(1)},${y(v).toFixed(1)}`).join(" ");
  const stroke = up ? "var(--up)" : down ? "var(--down)" : "#94a3b8";
  return (
    <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="mt-1 h-5 w-full" aria-hidden>
      {prev != null && <line x1="0" x2={W} y1={y(prev)} y2={y(prev)} stroke="#94a3b8" strokeWidth="0.6" strokeDasharray="2 2" vectorEffect="non-scaling-stroke" />}
      <polyline points={path} fill="none" stroke={stroke} strokeWidth="1.4" vectorEffect="non-scaling-stroke" strokeLinejoin="round" />
    </svg>
  );
}

"use client";
import { useEffect, useMemo, useState } from "react";
import { GROUP_LABEL, type IndexQuote, type MarketGroup, type MarketResponse } from "@/domain/market";
import { Skeleton } from "@/components/ui/Skeleton";
import { FormulaTip } from "@/components/ui/FormulaTip";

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
  const [open, setOpen] = useState(false);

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

  if (!data) return <Skeleton className="h-16 rounded-2xl" />;
  // 실패하면 숨긴다 (원인은 /api/market 응답과 서버 로그에서 확인)
  if (data.status !== "ok" || data.quotes.length === 0) return null;

  const grouped = data.quotes.some((q) => q.group);
  const usLive = data.open.us;
  const mainKeys = ["kospi", "kosdaq", usLive ? "spx" : "es", usLive ? "nasdaq" : "nq", "usdkrw", "us10y", "vix"];
  const main = grouped ? mainKeys.map((k) => byKey.get(k)).filter((q): q is IndexQuote => Boolean(q)) : data.quotes;

  return (
    <section aria-labelledby="mk-title" className="space-y-2.5">
      <div className="flex items-baseline justify-between">
        <h2 id="mk-title" className="text-lg font-bold">
          시장
        </h2>
        {grouped && (
          <button onClick={() => setOpen(true)} className="text-sm text-slate-500 hover:text-slate-800">
            전체 {data.quotes.length}개 ›
          </button>
        )}
      </div>
      {/* 한 줄 요약: 숫자와 등락률만. 누르면 전체 지표 시트 */}
      <ul className="-mx-4 flex snap-x scroll-px-4 gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:px-0">
        {main.map((q) => (
          <li key={q.key} className="shrink-0 snap-start">
            <button onClick={() => grouped && setOpen(true)} className="flex flex-col items-start rounded-2xl bg-white px-3.5 py-2.5 text-left shadow-[0_1px_2px_rgb(15_23_42/0.06)] hover:bg-slate-50">
              <span className="flex items-center gap-1 text-xs text-slate-500">
                {q.label}
                {q.live && <span className="h-1.5 w-1.5 rounded-full bg-emerald-500" aria-label="거래 중" />}
              </span>
              <span className="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
                <span className="text-[15px] font-bold">{valueText(q)}</span>
                <Rate q={q} />
              </span>
            </button>
          </li>
        ))}
      </ul>
      {open && <MarketSheet data={data} onClose={() => setOpen(false)} />}
    </section>
  );
}

/** 등락률(금리는 %p 변화) — 색은 여기에만 쓴다 */
function Rate({ q, className = "text-xs" }: { q: IndexQuote; className?: string }) {
  const color = q.change > 0 ? "text-[var(--up)]" : q.change < 0 ? "text-[var(--down)]" : "text-slate-400";
  const pct = q.unit === "%";
  const sign = q.change > 0 ? "+" : q.change < 0 ? "−" : "";
  const text = pct ? `${sign}${fmt(Math.abs(q.change), q.digits ?? 2)}%p` : `${sign}${fmt(Math.abs(q.rate))}%`;
  return <span className={`font-semibold tabular-nums ${color} ${className}`}>{text}</span>;
}

/** 아래에서 올라오는 전체 지표 시트 */
function MarketSheet({ data, onClose }: { data: MarketResponse; onClose: () => void }) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  const refresh = data.refreshSec ?? 300;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <button aria-label="닫기" onClick={onClose} className="sheet-backdrop absolute inset-0 bg-slate-950/40" />
      <div className="sheet-panel relative flex max-h-[88dvh] w-full max-w-3xl flex-col rounded-t-3xl bg-[#f2f4f6] pb-[env(safe-area-inset-bottom)] sm:rounded-3xl">
        <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-slate-300 sm:hidden" aria-hidden />
        <div className="flex items-center justify-between px-5 pt-3 pb-2">
          <div>
            <h2 id="sheet-title" className="text-lg font-bold">
              시장 지표
            </h2>
            <p className="text-[11px] text-slate-500">
              {new Date(data.fetchedAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })} 기준 · {refresh <= 15 ? "15초" : refresh <= 60 ? "1분" : "5분"}마다 갱신
              <FormulaTip
                label="갱신 기준"
                formula={`국내(09:00~15:30)·미국(뉴욕 09:30~16:00) 정규장 중에는 15초, 그 밖에 미국 선물·환율·아시아 증시가 거래 중이면 1분, 모두 쉬면 5분마다 갱신합니다. 미국 정규장이 닫혀 있으면 홈 한 줄에는 S&P500·나스닥 대신 선물을 보여 줘요. 휴장일 반영(한국거래소·NYSE 2026~2027). 큰 숫자는 지금 값, 아래 줄은 전일(직전 거래일) 종가 대비. 선은 오늘 흐름, 점선은 전일 종가. 출처: ${data.source ?? "야후 파이낸스"}(비공식, 지연·누락 가능).`}
              />
            </p>
          </div>
          <button onClick={onClose} aria-label="닫기" className="grid h-9 w-9 place-items-center rounded-full bg-white text-slate-500 hover:bg-slate-100">
            ✕
          </button>
        </div>
        <div className="space-y-5 overflow-y-auto overscroll-contain px-4 pt-1 pb-6">
          {GROUP_ORDER.map((g) => {
            const items = data.quotes.filter((q) => q.group === g);
            if (!items.length) return null;
            return (
              <section key={g} aria-label={GROUP_LABEL[g]}>
                <h3 className="mb-2 px-1 text-sm font-semibold text-slate-600">{GROUP_LABEL[g]}</h3>
                <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {items.map((q) => (
                    <li key={q.key}>
                      <Card q={q} />
                    </li>
                  ))}
                </ul>
              </section>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function valueText(q: IndexQuote) {
  const d = q.digits ?? 2;
  if (q.unit === "%") return `${fmt(q.value, d)}%`;
  if (q.unit === "$") return `$${fmt(q.value, d)}`;
  if (q.unit === "원") return `${fmt(q.value, d)}`;
  return fmt(q.value, d);
}

function Card({ q }: { q: IndexQuote }) {
  const up = q.change > 0;
  const down = q.change < 0;
  const d = q.digits ?? 2;
  const pct = q.unit === "%";
  return (
    <div className="h-full rounded-2xl bg-white px-3 py-2.5" title={q.note}>
      <p className="flex items-center gap-1 truncate text-xs text-slate-500">
        <span className="truncate">{q.label}</span>
        {q.live && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-emerald-500" title="거래 중" aria-label="거래 중" />}
      </p>
      <p className="mt-0.5 flex items-baseline justify-between gap-1 tabular-nums">
        <span className="text-[17px] leading-tight font-bold">{valueText(q)}</span>
        <Rate q={q} />
      </p>
      {q.spark && q.spark.length > 1 && <Spark points={q.spark} prev={q.prev} up={up} down={down} />}
      {q.prev != null && (
        <p className="mt-0.5 text-[10px] text-slate-400 tabular-nums">
          전일 {pct ? `${fmt(q.prev, d)}%` : fmt(q.prev, d)} · {up ? "▲" : down ? "▼" : ""}
          {pct ? `${fmt(Math.abs(q.change), d)}%p` : fmt(Math.abs(q.change), d)}
        </p>
      )}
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

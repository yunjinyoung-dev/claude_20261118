"use client";
import { useEffect, useRef, useState } from "react";
import { Sheet } from "@/components/ui/Sheet";

/**
 * 미국 증시 히트맵 — TradingView 공식 무료 임베드 위젯(stock-heatmap).
 * 데이터·갱신은 TradingView가 처리한다. (finviz 화면 수집은 약관상 쓰지 않음)
 * 한국 시장(코스피 등)은 이 위젯이 지원하지 않는다.
 */
const SOURCES = [
  { key: "SPX500", label: "S&P500" },
  { key: "NASDAQ100", label: "나스닥100" },
] as const;
const PERIODS = [
  { key: "change", label: "오늘" },
  { key: "Perf.W", label: "1주" },
  { key: "Perf.1M", label: "1개월" },
  { key: "Perf.YTD", label: "올해" },
] as const;
const PREF_KEY = "apt:heatmap";

export function HeatmapSheet({ onClose }: { onClose: () => void }) {
  const [source, setSource] = useState<string>("SPX500");
  const [period, setPeriod] = useState<string>("change");

  useEffect(() => {
    try {
      const p = JSON.parse(localStorage.getItem(PREF_KEY) ?? "{}");
      if (SOURCES.some((s) => s.key === p.source)) setSource(p.source);
      if (PERIODS.some((s) => s.key === p.period)) setPeriod(p.period);
    } catch {}
  }, []);
  const save = (patch: { source?: string; period?: string }) => {
    const next = { source, period, ...patch };
    localStorage.setItem(PREF_KEY, JSON.stringify(next));
    setSource(next.source);
    setPeriod(next.period);
  };

  return (
    <Sheet tall title="미국 증시 지도" subtitle="크기 = 시가총액 · 색 = 등락률(초록 상승) · 자료 TradingView" onClose={onClose}>
      <div className="flex flex-wrap items-center gap-2 px-4 pb-2">
        <Segmented items={SOURCES} value={source} onChange={(v) => save({ source: v })} label="지수" />
        <Segmented items={PERIODS} value={period} onChange={(v) => save({ period: v })} label="기간" />
      </div>
      <div className="min-h-0 flex-1 px-2 pb-2">
        <Widget key={`${source}-${period}`} source={source} period={period} />
      </div>
    </Sheet>
  );
}

function Segmented({ items, value, onChange, label }: { items: readonly { key: string; label: string }[]; value: string; onChange: (v: string) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-full bg-white p-0.5 text-[13px]">
      {items.map((i) => (
        <button
          key={i.key}
          role="radio"
          aria-checked={value === i.key}
          onClick={() => onChange(i.key)}
          className={`rounded-full px-2.5 py-1 ${value === i.key ? "bg-slate-900 font-semibold text-white" : "text-slate-500 hover:text-slate-800"}`}
        >
          {i.label}
        </button>
      ))}
    </div>
  );
}

/** 위젯 스크립트를 넣는다. 설정이 바뀌면 key가 바뀌어 새로 만든다 */
function Widget({ source, period }: { source: string; period: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const dark = document.documentElement.classList.contains("dark");
    const inner = document.createElement("div");
    inner.className = "tradingview-widget-container__widget";
    const script = document.createElement("script");
    script.src = "https://s3.tradingview.com/external-embedding/embed-widget-stock-heatmap.js";
    script.async = true;
    script.text = JSON.stringify({
      exchanges: [],
      dataSource: source,
      grouping: "sector",
      blockSize: "market_cap_basic",
      blockColor: period,
      locale: "kr",
      symbolUrl: "",
      colorTheme: dark ? "dark" : "light",
      hasTopBar: false,
      isDataSetEnabled: false,
      isZoomEnabled: true,
      hasSymbolTooltip: true,
      isMonoSize: false,
      width: "100%",
      height: Math.max(320, el.clientHeight),
    });
    el.append(inner, script);
    const t = setTimeout(() => setLoaded(true), 1500);
    return () => {
      clearTimeout(t);
      el.replaceChildren();
    };
  }, [source, period]);

  return (
    <div className="relative h-full overflow-hidden rounded-2xl bg-white">
      {!loaded && <div className="absolute inset-0 animate-pulse bg-slate-100" aria-label="지도 불러오는 중" />}
      <div ref={box} className="tradingview-widget-container h-full" />
    </div>
  );
}

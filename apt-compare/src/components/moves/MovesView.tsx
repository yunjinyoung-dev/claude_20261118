"use client";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { formatManwon, formatPercent } from "@/domain/format";
import { pyeongType } from "@/domain/finder";
import { MOVES_FORMULA, summarizeDistricts } from "@/domain/metrics/moves";
import { filterMoves, HH_ITEMS, parseHh, parsePy, PY_ITEMS, toggleHh, togglePy } from "@/domain/moves-filter";
import { unpackMoves, type MoveItem, type MovesData, type MovesWire } from "@/domain/moves-wire";
import { FormulaTip } from "@/components/ui/FormulaTip";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState, Notice } from "@/components/ui/States";

type Sort = "down" | "up";
const PERIODS = [
  [1, "직전일"],
  [7, "7일"],
  [30, "30일"],
] as const;
const PAGE = 30;
const GU_PAGE = 20;
const labels = (items: readonly (readonly [string, string])[], keys: string[]) => items.filter(([k]) => keys.includes(k)).map(([, l]) => l).join("·");
const dot = (iso: string) => iso.slice(2).replaceAll("-", ".");
const signed = (r: number) => `${r > 0 ? "+" : r < 0 ? "−" : ""}${formatPercent(Math.abs(r))}`;
const tone = (r: number | null) => (r == null || Math.abs(r) < 0.0005 ? "text-slate-400" : r > 0 ? "text-[var(--up)]" : "text-[var(--down)]");

type Area = "seoul" | "gg" | "ic";
const AREAS: readonly (readonly [Area, string])[] = [
  ["seoul", "서울"],
  ["gg", "경기"],
  ["ic", "인천"],
];
const GU_TITLE: Record<Area, string> = { seoul: "구별", gg: "시군구별", ic: "구·군별" };

/** 기기 저장: 마지막으로 받은 온전한 결과 (지역·기간별, 압축 형식) */
const SAVE_PREFIX = "apt:moves2:";
const SAVE_KEY = (days: number, area: Area) => `${SAVE_PREFIX}${area}:${days}`;
function loadSaved(days: number, area: Area): MovesData | null {
  try {
    const raw = localStorage.getItem(SAVE_KEY(days, area));
    const d = raw ? (JSON.parse(raw) as MovesWire) : null;
    // 3일 넘은 자료는 쓰지 않는다
    return d && d.v === 2 && Date.now() - Date.parse(d.updatedAt) < 3 * 86_400_000 ? unpackMoves(d) : null;
  } catch {
    return null;
  }
}
function save(days: number, area: Area, d: MovesWire) {
  try {
    // 예전 형식(용량이 컸음)으로 저장해 둔 것은 지워 자리를 비운다
    for (const k of Object.keys(localStorage)) if (k.startsWith("apt:moves:")) localStorage.removeItem(k);
    localStorage.setItem(SAVE_KEY(days, area), JSON.stringify(d));
  } catch {
    /* 저장 공간 부족 등은 무시 */
  }
}

/** 서울·경기·인천 시군구별 실거래 등락 (직전 거래 대비) */
export function MovesView() {
  const pathname = usePathname();
  const params = useSearchParams();
  const days = ([1, 7, 30] as const).find((d) => String(d) === params.get("days")) ?? 1;
  const sort: Sort = params.get("sort") === "up" ? "up" : "down";
  const gu = params.get("gu");
  const [area, areaLabel] = AREAS.find(([k]) => k === params.get("area")) ?? AREAS[0];
  const pyRaw = params.get("py");
  const hhRaw = params.get("hh");
  const py = useMemo(() => parsePy(pyRaw), [pyRaw]);
  const hh = useMemo(() => parseHh(hhRaw), [hhRaw]);
  const filtered = py.length > 0 || hh.length > 0;
  // 빠르게 여러 번 눌러도 앞의 선택이 사라지지 않게, 화면 상태가 아니라 지금 주소에서 읽는다
  const toggle = (name: "py" | "hh", next: (raw: string | null, key: string | null) => string | null, key: string | null) =>
    set({ [name]: next(new URLSearchParams(window.location.search).get(name), key), gu: null });
  const [state, setState] = useState<{ kind: "loading" } | { kind: "error"; message: string } | { kind: "ok"; data: MovesData }>({ kind: "loading" });
  const [retry, setRetry] = useState(0);
  const [shown, setShown] = useState(PAGE);
  const [slow, setSlow] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const set = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(window.location.search);
    for (const [k, v] of Object.entries(patch)) (v == null ? next.delete(k) : next.set(k, v));
    // history.replaceState는 주소를 바로 바꾸고 useSearchParams에도 반영된다 (서버 왕복 없음)
    const qs = next.toString();
    window.history.replaceState(null, "", qs ? `${pathname}?${qs}` : pathname);
    setShown(PAGE);
  };

  useEffect(() => {
    const ctrl = new AbortController();
    // 이 기기에 저장해 둔 마지막 결과가 있으면 바로 보여 주고, 뒤에서 최신 자료로 바꾼다
    const saved = loadSaved(days, area);
    setState((s) => (saved ? { kind: "ok", data: saved } : s.kind === "ok" && s.data.days === days && s.data.area === area ? s : { kind: "loading" }));
    setRefreshing(true);
    setSlow(false);
    const t = setTimeout(() => setSlow(true), 4000);
    fetch(`/api/moves?days=${days}${area === "seoul" ? "" : `&area=${area}`}&v=2`, { signal: ctrl.signal })
      .then(async (r) => {
        const j = await r.json();
        if (!r.ok) throw new Error(j.error);
        const wire = j as MovesWire;
        const fresh = unpackMoves(wire);
        // 빠진 구가 있는 결과보다 저장해 둔 온전한 결과가 낫다
        if (fresh.warnings.length && saved) return;
        setState({ kind: "ok", data: fresh });
        if (!fresh.warnings.length) save(days, area, wire);
      })
      .catch((e) => {
        if ((e as Error).name === "AbortError" || saved) return;
        setState({ kind: "error", message: (e as Error).message || "불러오지 못했어요." });
      })
      .finally(() => {
        clearTimeout(t);
        if (!ctrl.signal.aborted) setRefreshing(false);
      });
    return () => {
      clearTimeout(t);
      ctrl.abort();
    };
  }, [days, area, retry]);

  const data = state.kind === "ok" ? state.data : null;
  const moves = useMemo(() => (data ? filterMoves(data.moves, py, hh) : []), [data, py, hh]);
  const districts = useMemo(() => {
    if (!data) return [];
    const name = (cd: string) => data.districts.find((d) => d.lawdCd === cd)?.name ?? cd;
    return summarizeDistricts(moves)
      .filter((d) => d.median != null)
      .map((d) => ({ ...d, name: name(d.lawdCd) }))
      .sort((a, b) => (sort === "down" ? a.median! - b.median! : b.median! - a.median!));
  }, [data, moves, sort]);
  const list: MoveItem[] = useMemo(() => (sort === "down" ? moves : [...moves].reverse()), [moves, sort]);
  const guList: MoveItem[] = useMemo(() => (gu ? list.filter((m) => m.lawdCd === gu) : []), [list, gu]);
  const [guShown, setGuShown] = useState(GU_PAGE);
  // 구를 누르면 그 줄이 화면 위쪽에 오도록
  useEffect(() => {
    setGuShown(GU_PAGE);
    if (gu) requestAnimationFrame(() => document.getElementById(`gu-${gu}`)?.scrollIntoView({ behavior: "smooth", block: "start" }));
  }, [gu]);
  // 세대수 조건을 걸면 세대수를 모르는 단지는 빠지므로 몇 건인지 알려 준다
  const unknownHh = useMemo(() => (data && hh.length ? filterMoves(data.moves, py, []).filter((m) => m.households == null).length : 0), [data, py, hh]);
  const compared = data?.moves.length ?? 0;
  const filterText = [labels(PY_ITEMS, py), labels(HH_ITEMS, hh).replace(/ (미만|이상)/g, "세대 $1")].filter(Boolean).join(" · ");
  const maxAbs = Math.max(0.01, ...districts.map((d) => Math.abs(d.median!)));
  const fullName = (cd: string) => {
    const d = data?.districts.find((x) => x.lawdCd === cd);
    return d?.fullName ?? d?.name ?? "";
  };

  return (
    <main className="space-y-5">
      <header className="pr-12">
        <h1 className="flex min-h-9 items-center text-[22px] font-extrabold tracking-tight">
          {areaLabel} 실거래 등락
          <FormulaTip label="계산 방법" formula={MOVES_FORMULA} />
        </h1>
        <p className="text-sm text-slate-500">
          {data ? (data.from === data.to ? `${dot(data.to)} 계약` : `${dot(data.from)} ~ ${dot(data.to)} 계약`) : "계약일 기준"} · 같은 단지·평형의 직전 거래 대비
        </p>
        {data && refreshing && <p className="text-xs text-blue-600">최신 실거래 확인 중…</p>}
      </header>

      <div className="flex flex-wrap items-center gap-2">
        <Segmented value={area} items={AREAS} onChange={(v) => set({ area: v === "seoul" ? null : v, gu: null })} label="지역" />
        <Segmented value={String(days)} items={PERIODS.map(([d, l]) => [String(d), l])} onChange={(v) => set({ days: v === "1" ? null : v, gu: null })} label="기간" />
        <Segmented value={sort} items={[["down", "하락순"], ["up", "상승순"]]} onChange={(v) => set({ sort: v === "down" ? null : v })} label="정렬" />
      </div>
      <div className="-mt-2 space-y-2">
        <ChipRow label="평형" items={PY_ITEMS} selected={py} onToggle={(k) => toggle("py", togglePy, k)} />
        <ChipRow label="세대" items={HH_ITEMS} selected={hh} onToggle={(k) => toggle("hh", toggleHh, k)} />
      </div>

      {state.kind === "loading" && (
        <div className="space-y-2">
          <Skeleton className="h-40 rounded-2xl" />
          <Skeleton className="h-64 rounded-2xl" />
          {slow && <p className="text-xs text-slate-500">{areaLabel} 시군구의 1년치 실거래를 모으는 중이에요. 처음 한 번은 1분 정도 걸릴 수 있어요.</p>}
        </div>
      )}
      {state.kind === "error" && <ErrorState message={state.message} onRetry={() => setRetry((n) => n + 1)} />}

      {data && (
        <>
          {data.warnings.map((w) => (
            <Notice key={w}>{w}</Notice>
          ))}
          {days === 1 && compared < 15 && (
            <div className="flex items-center justify-between gap-3 rounded-2xl bg-blue-50 px-4 py-3 text-sm text-blue-900">
              <p>
                {dot(data.to)} 계약은 아직 <b>{data.districts.reduce((s, d) => s + d.count, 0)}건</b>만 신고됐어요. 실거래 신고는 계약 후 30일 안에 하면 돼서 최근 날짜일수록 적게 잡혀요.
              </p>
              <button onClick={() => set({ days: "7", gu: null })} className="shrink-0 rounded-xl bg-blue-600 px-3 py-2 text-xs font-semibold text-white">
                7일 보기
              </button>
            </div>
          )}

          {/* 구별 */}
          <section aria-labelledby="gu-title" className="space-y-2">
            <div className="flex items-baseline justify-between gap-3">
              <h2 id="gu-title" className="shrink-0 text-lg font-bold">
                {GU_TITLE[area]} {sort === "down" ? "하락순" : "상승순"}
              </h2>
              <span className="truncate text-right text-xs text-slate-400">{filterText || "변동률 중간값 · 흐린 줄은 3건 미만"}</span>
            </div>
            {unknownHh > 0 && <p className="text-xs text-slate-500">세대수를 알 수 없는 단지의 거래 {unknownHh.toLocaleString()}건은 빠졌어요.</p>}
            {districts.length === 0 ? (
              <p className="rounded-2xl bg-white p-4 text-sm text-slate-500">
                {filtered ? "이 조건에 맞는 거래가 없어요. 평형·단지 조건을 넓히거나 기간을 늘려 보세요." : "비교할 수 있는 거래가 없어요."}
              </p>
            ) : (
              <ul className="divide-y divide-slate-100 overflow-hidden rounded-2xl bg-white">
                {districts.map((d, i) => {
                  const active = gu === d.lawdCd;
                  return (
                    <li key={d.lawdCd} id={`gu-${d.lawdCd}`} className="scroll-mt-3">
                      <button
                        onClick={() => set({ gu: active ? null : d.lawdCd })}
                        aria-pressed={active}
                        title={d.compared < 3 ? "비교된 거래가 3건 미만이라 참고만 하세요" : undefined}
                        className={`flex w-full items-center gap-3 px-4 py-2.5 text-left ${active ? "bg-blue-50" : "hover:bg-slate-50"} ${d.compared < 3 ? "opacity-55" : ""}`}
                      >
                        <span className="w-5 shrink-0 text-xs text-slate-400 tabular-nums">{i + 1}</span>
                        <span className="w-[4.25rem] shrink-0 font-semibold whitespace-nowrap">{d.name}</span>
                        <span className="relative h-2 flex-1 overflow-hidden rounded-full bg-slate-100" aria-hidden>
                          <span
                            className={`absolute inset-y-0 rounded-full ${d.median! >= 0 ? "left-1/2 bg-[var(--up)]" : "right-1/2 bg-[var(--down)]"}`}
                            style={{ width: `${(Math.abs(d.median!) / maxAbs) * 50}%` }}
                          />
                          <span className="absolute inset-y-0 left-1/2 w-px bg-slate-300" />
                        </span>
                        <span className={`w-14 shrink-0 text-right text-sm font-bold tabular-nums ${tone(d.median)}`}>{signed(d.median!)}</span>
                        <span className="w-[5.75rem] shrink-0 text-right text-[11px] whitespace-nowrap text-slate-400 tabular-nums">
                          ▲{d.up} ▼{d.down} · {d.compared}건
                        </span>
                        <span className={`shrink-0 text-xs text-slate-400 transition-transform ${active ? "rotate-90" : ""}`} aria-hidden>
                          ›
                        </span>
                      </button>
                      {active && (
                        <div className="border-t border-blue-100 bg-slate-50/60 px-4 pb-2 sheet-backdrop">
                          <p className="pt-2.5 text-xs font-medium text-slate-500">
                            {fullName(d.lawdCd) || d.name} 아파트 거래 {guList.length}건 · {sort === "down" ? "많이 내린 순" : "많이 오른 순"}
                          </p>
                          <ul className="divide-y divide-slate-100">
                            {guList.slice(0, guShown).map((m) => (
                              <MoveRow key={`${m.complexId}-${m.exclusiveArea}-${m.date}-${m.floor}-${m.price}`} m={m} gu="" />
                            ))}
                          </ul>
                          <div className="flex gap-2 pt-1">
                            {guList.length > guShown && (
                              <button onClick={() => setGuShown((n) => n + GU_PAGE)} className="flex-1 rounded-xl bg-white py-2.5 text-sm font-medium text-slate-600 hover:bg-slate-100">
                                더 보기 <span className="text-xs text-slate-400">{guList.length - guShown}</span>
                              </button>
                            )}
                            <button onClick={() => set({ gu: null })} className="flex-1 rounded-xl bg-white py-2.5 text-sm text-slate-500 hover:bg-slate-100">
                              접기
                            </button>
                          </div>
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </section>

          {/* 거래 목록 */}
          <section aria-labelledby="deal-title" className="space-y-2">
            <div className="flex items-baseline justify-between gap-2">
              <h2 id="deal-title" className="text-lg font-bold">
                {areaLabel} 전체 거래 {sort === "down" ? "하락순" : "상승순"} <span className="text-sm font-normal text-slate-400">{list.length}건</span>
              </h2>
            </div>
            {list.length === 0 ? (
              <p className="rounded-2xl bg-white p-4 text-sm text-slate-500">직전 거래와 비교할 수 있는 거래가 없어요.</p>
            ) : (
              <ul className="divide-y divide-slate-100 rounded-2xl bg-white px-4">
                {list.slice(0, shown).map((m) => (
                  <MoveRow key={`${m.complexId}-${m.exclusiveArea}-${m.date}-${m.floor}-${m.price}`} m={m} gu={fullName(m.lawdCd)} />
                ))}
              </ul>
            )}
            {list.length > shown && (
              <button onClick={() => setShown((n) => n + PAGE)} className="w-full rounded-2xl bg-white py-3 text-sm font-medium text-slate-600 hover:bg-slate-50">
                더 보기 <span className="text-xs text-slate-400">{list.length - shown}</span>
              </button>
            )}
            <p className="text-[11px] text-slate-400">자료: 국토교통부 아파트 매매 실거래가 · 해제·직거래 제외 · 가장 최근 계약일 {data.latest ? dot(data.latest) : "-"}
              {data.updatedAt && ` · ${updatedText(data.updatedAt)} 기준`}
            </p>
          </section>
        </>
      )}
    </main>
  );
}

/** 자료를 받아 온 시각 (오늘이면 시:분, 아니면 날짜) */
function updatedText(iso: string) {
  const d = new Date(iso);
  const t = d.toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "Asia/Seoul" });
  const day = d.toLocaleDateString("ko-KR", { month: "numeric", day: "numeric", timeZone: "Asia/Seoul" });
  return `${day} ${t}`;
}

function MoveRow({ m, gu }: { m: MoveItem; gu: string }) {
  return (
    <li>
      <Link href={`/complex/${encodeURIComponent(m.complexId)}`} className="flex items-start justify-between gap-3 py-3 hover:opacity-80">
        <div className="min-w-0">
          <p className="flex items-baseline gap-1.5">
            <span className="truncate font-semibold">{m.aptNm}</span>
            {m.households ? <span className="shrink-0 text-[11px] text-slate-400">{m.households.toLocaleString()}세대</span> : null}
          </p>
          <p className="truncate text-xs text-slate-500">
            {gu} {m.umdNm} · {Math.round(m.exclusiveArea)}㎡({pyeongType(m.exclusiveArea)}평){m.floor != null ? ` · ${m.floor}층` : ""} · {dot(m.date)}
          </p>
          <p className="truncate text-[11px] text-slate-400">
            직전 {formatManwon(m.prev.price)} ({dot(m.prev.date)}
            {m.prev.floor != null ? `, ${m.prev.floor}층` : ""})
          </p>
        </div>
        <div className="shrink-0 text-right">
          <p className="font-bold tabular-nums">{formatManwon(m.price)}</p>
          <p className={`text-sm font-semibold tabular-nums ${tone(m.ratio)}`}>{signed(m.ratio)}</p>
          {Math.abs(m.ratio) >= 0.25 && (
            <p className="text-[10px] text-amber-700" title="층·특수 거래 등으로 시세와 다를 수 있어요">확인 필요</p>
          )}
        </div>
      </Link>
    </li>
  );
}

/** 여러 개 고르는 칩 줄. '전체'는 조건을 없앤다 */
function ChipRow({ label, items, selected, onToggle }: { label: string; items: readonly (readonly [string, string])[]; selected: string[]; onToggle: (key: string | null) => void }) {
  const all: (readonly [string | null, string])[] = [[null, "전체"], ...items];
  return (
    <div className="flex items-center gap-2">
      <span className="w-7 shrink-0 text-xs font-medium text-slate-500">{label}</span>
      <div role="group" aria-label={`${label} (여러 개 선택)`} className="-mr-4 flex scroll-px-4 gap-1.5 overflow-x-auto pr-4 [scrollbar-width:none]">
        {all.map(([k, l]) => {
          const on = k == null ? selected.length === 0 : selected.includes(k);
          return (
            <button
              key={k ?? "all"}
              aria-pressed={on}
              onClick={() => onToggle(k)}
              className={`flex shrink-0 items-center gap-1 rounded-full px-3 py-1 text-xs whitespace-nowrap ${on ? "bg-blue-600 font-semibold text-white" : "bg-white text-slate-600 hover:text-slate-900"}`}
            >
              {k != null && on && <span aria-hidden>✓</span>}
              {l}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function Segmented({ items, value, onChange, label }: { items: readonly (readonly [string, string])[]; value: string; onChange: (v: string) => void; label: string }) {
  return (
    <div role="radiogroup" aria-label={label} className="flex rounded-full bg-white p-0.5 text-[13px]">
      {items.map(([k, l]) => (
        <button
          key={k}
          role="radio"
          aria-checked={value === k}
          onClick={() => onChange(k)}
          className={`rounded-full px-3 py-1.5 ${value === k ? "bg-slate-900 font-semibold text-white" : "text-slate-500 hover:text-slate-800"}`}
        >
          {l}
        </button>
      ))}
    </div>
  );
}

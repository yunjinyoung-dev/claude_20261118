"use client";
import dynamic from "next/dynamic";
import Link from "next/link";
import { tradeChange } from "@/domain/metrics/overheat";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  latestJeonse,
  latestTrade,
  monthlySeries,
  PRICE_PER_PYEONG_FORMULA,
  pricePerPyeong,
  validTrades,
} from "@/domain/aggregate";
import type { ComplexDetailResponse, ComplexInfo } from "@/domain/api";
import { defaultAreaKey, groupAreas } from "@/domain/area";
import { ymOf } from "@/domain/dates";
import { formatManwon } from "@/domain/format";
import { regionLabel } from "@/domain/regions";
import { CONFIDENT_MATCH } from "@/domain/kapt-match";
import { useComplexMeta } from "@/store/complex-meta";
import { useRecordRecent } from "@/store/recent";
import { Delta } from "@/components/ui/Delta";
import { FormulaTip } from "@/components/ui/FormulaTip";
import { SampleBanner } from "@/components/ui/SampleBanner";
import { Skeleton } from "@/components/ui/Skeleton";
import { ErrorState, Warnings } from "@/components/ui/States";
import { AddToCompareButton } from "@/components/compare/AddToCompareButton";
import { DealTable } from "./DealTable";
import { DetailError, fetchDetail, refetchIfStale } from "./fetch-detail";
import { ListingPanel } from "./ListingPanel";
import { ComplexInsights } from "@/components/insights/ComplexInsights";
import { useManualListings } from "@/providers/listings/manual";
import { ComplexFacts } from "./ComplexFacts";
import { NeighborhoodSection } from "./NeighborhoodSection";
import { RecordBadge } from "./RecordBadge";
import { makeSeen, newTradesSince } from "@/domain/seen-trades";
import { recordInfo } from "@/domain/metrics/neighborhood";
import type { TradeDeal } from "@/domain/types";
import { useSeenTrades } from "@/store/seen-trades";

// 차트 라이브러리가 커서 화면이 뜬 뒤 따로 받는다
const PriceChart = dynamic(() => import("./PriceChart").then((m) => m.PriceChart), { ssr: false, loading: () => <Skeleton className="h-64" /> });

const PERIODS = [1, 3, 5] as const;
type Period = (typeof PERIODS)[number];

type Load =
  | { kind: "loading" }
  | { kind: "error"; message: string; status?: number }
  | { kind: "ok"; data: ComplexDetailResponse; years: number };

export function ComplexDetail({ id }: { id: string }) {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const yearsParam = Number(params.get("years"));
  const period: Period = (PERIODS as readonly number[]).includes(yearsParam) ? (yearsParam as Period) : 3;
  const areaParam = params.get("area") ? Number(params.get("area")) : undefined;

  const [load, setLoad] = useState<Load>({ kind: "loading" });
  const loadedYears = load.kind === "ok" ? load.years : 0;

  const fetchData = useCallback(
    async (years: number) => {
      setLoad((prev) => (prev.kind === "ok" ? prev : { kind: "loading" }));
      try {
        setLoad({ kind: "ok", data: await fetchDetail(id, years), years });
      } catch (e) {
        if (e instanceof DetailError) setLoad({ kind: "error", message: e.message, status: e.status });
        else setLoad({ kind: "error", message: "네트워크 오류로 불러오지 못했습니다." });
      }
    },
    [id],
  );

  // 기간을 늘릴 때만 다시 불러옴 (1년은 3년 데이터에서 잘라 씀)
  const [refetching, setRefetching] = useState(false);
  useEffect(() => {
    if (period <= loadedYears) return;
    setRefetching(loadedYears > 0);
    fetchData(Math.max(period, 3)).finally(() => setRefetching(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [period, fetchData]);

  // 전고점 계산용: 화면이 뜬 뒤 5년 자료를 뒤에서 이어 받는다 (실패해도 3년 기준으로 계속 표시)
  const [loadingLonger, setLoadingLonger] = useState(false);
  useEffect(() => {
    if (load.kind !== "ok" || load.years >= 5 || loadingLonger) return;
    setLoadingLonger(true);
    fetchDetail(id, 5)
      .then((d) => setLoad((prev) => (prev.kind === "ok" && prev.years < 5 ? { kind: "ok", data: d, years: 5 } : prev)))
      .catch(() => {})
      .finally(() => setLoadingLonger(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [load.kind === "ok" ? load.years : 0, id]);

  // 저장해 둔 자료를 받았으면 서버가 새로 만든 뒤 한 번 더 받는다
  const loaded = load.kind === "ok" ? load : null;
  useEffect(() => {
    if (!loaded) return;
    return refetchIfStale(loaded.data, id, loaded.years, (d) => setLoad((prev) => (prev.kind === "ok" && prev.years === loaded.years ? { ...prev, data: d } : prev)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loaded?.data, id]);

  const setQuery = (patch: Record<string, string | number>) => {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) next.set(k, String(v));
    router.replace(`${pathname}?${next}`, { scroll: false });
  };

  const data = load.kind === "ok" ? load.data : null;
  const complex = data?.complex;
  // 기본 평형: 최근 12개월 매매가 가장 많은 평형 (불러온 기간이 바뀌어도 고정되도록 12개월 기준)
  const fallbackArea = useMemo(() => {
    if (!data) return undefined;
    const from = data.months[data.months.length - 12];
    const recent = validTrades(data.trades).filter((d) => ymOf(d.date) >= from);
    return defaultAreaKey(recent.length ? groupAreas(recent) : data.complex.areas);
  }, [data]);
  const areaKey = complex ? (complex.areas.some((a) => a.key === areaParam) ? areaParam : fallbackArea) : undefined;
  const area = complex?.areas.find((a) => a.key === areaKey);

  useRecordRecent(complex ? { id: complex.id, name: complex.name, regionLabel: regionLabel(complex.region), umdNm: complex.umdNm } : null);
  const [meta, setMeta] = useComplexMeta(id);
  const listings = useManualListings(id);

  // 지난 방문 이후 새 실거래: 처음 불러온 순간 한 번만 비교하고, 지금 본 거래를 기록
  const { all: seenAll, mark } = useSeenTrades();
  const [fresh, setFresh] = useState<{ trades: TradeDeal[]; since?: string } | null>(null);
  useEffect(() => {
    if (!data || fresh) return;
    const prev = seenAll[id];
    setFresh({ trades: newTradesSince(data.trades, prev), since: prev?.at });
    mark(id, makeSeen(data.trades));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, id]);
  const record = useMemo(() => (data ? recordInfo(data.trades, areaKey) : null), [data, areaKey]);

  const view = useMemo(() => {
    if (!data) return null;
    const months = data.months.slice(-period * 12);
    const from = months[0];
    const inPeriod = <T extends { date: string }>(d: T) => ymOf(d.date) >= from;
    const trades = data.trades.filter(inPeriod).filter((d) => areaKey == null || d.areaKey === areaKey);
    const rents = data.rents.filter(inPeriod).filter((d) => areaKey == null || d.areaKey === areaKey);
    const lt = latestTrade(data.trades, areaKey);
    const lj = latestJeonse(data.rents, areaKey);
    const current = data.months[data.months.length - 1];
    const count12 = validTrades(data.trades).filter((d) => (areaKey == null || d.areaKey === areaKey) && ymOf(d.date) >= data.months[data.months.length - 12]).length;
    return {
      series: monthlySeries(trades, rents, months, areaKey),
      trades,
      rents,
      latestTrade: lt,
      latestJeonse: lj,
      yoy: tradeChange(data.trades, areaKey, 12),
      count12,
    };
  }, [data, period, areaKey]);

  if (load.kind === "loading") return <DetailSkeleton />;
  if (load.kind === "error") {
    return (
      <div className="space-y-3">
        <BackLink />
        <ErrorState message={load.message} onRetry={load.status === 404 ? undefined : () => fetchData(Math.max(period, 3))} />
      </div>
    );
  }
  if (!complex || !view) return null;

  const age = complex.buildYear ? new Date().getFullYear() - complex.buildYear : undefined;

  return (
    <div className="space-y-4">
      <BackLink />
      {data!.source === "sample" && <SampleBanner />}
      <Warnings items={data!.warnings} />

      {/* 헤더 */}
      <header className="space-y-1">
        <div className="flex items-start justify-between gap-3">
          <h1 className="text-2xl font-bold">{complex.name}</h1>
          <AddToCompareButton item={{ id: complex.id, name: complex.name, regionLabel: regionLabel(complex.region), umdNm: complex.umdNm, areaKey }} />
        </div>
        <p className="text-sm text-slate-600">
          {regionLabel(complex.region)} {complex.umdNm} {complex.jibun}
          {complex.roadAddress ? ` (${complex.roadAddress})` : ""}
        </p>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-slate-700">
          <span>
            준공 {complex.buildYear ?? "-"}년{age != null && <span className="text-slate-500"> (연식 {age}년)</span>}
          </span>
          <HouseholdsInput value={meta.households} info={data!.info} onChange={(households) => setMeta({ households })} />
        </div>
      </header>

      {fresh && fresh.trades.length > 0 && (
        <div className="rounded-xl bg-blue-50 px-4 py-2.5 text-sm text-blue-900 ring-1 ring-blue-200">
          <p className="font-semibold">
            지난 방문({fresh.since ? fresh.since.slice(5, 10).replace("-", ".") : ""}) 이후 새 실거래 {fresh.trades.length}건
          </p>
          <ul className="mt-1 space-y-0.5 text-xs">
            {fresh.trades.slice(0, 5).map((t) => (
              <li key={`${t.date}${t.price}${t.floor}`}>
                {t.date.slice(2).replaceAll("-", ".")} · {t.areaKey}㎡ · {t.floor}층 · <b>{formatManwon(t.price)}</b>
              </li>
            ))}
            {fresh.trades.length > 5 && <li>외 {fresh.trades.length - 5}건</li>}
          </ul>
        </div>
      )}

      {/* 평형 선택 */}
      <div className="-mx-4 flex gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:flex-wrap sm:px-0" role="radiogroup" aria-label="평형 선택">
        {complex.areas.map((a) => (
          <button
            key={a.key}
            role="radio"
            aria-checked={a.key === areaKey}
            onClick={() => setQuery({ area: a.key })}
            className={`shrink-0 rounded-full px-3 py-1.5 text-sm ring-1 ${a.key === areaKey ? "bg-blue-600 text-white ring-blue-600" : "bg-white text-slate-700 ring-slate-300"}`}
          >
            {a.key}㎡ <span className="opacity-75">{a.pyeongLabel}</span>
          </button>
        ))}
      </div>

      {/* 핵심 지표 */}
      <section className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Kpi
          label="최근 실거래가"
          value={
            <>
              {formatManwon(view.latestTrade?.price)} <RecordBadge record={record} />
            </>
          }
          sub={view.latestTrade ? `${view.latestTrade.date.slice(2).replaceAll("-", ".")} · ${view.latestTrade.floor}층` : "거래 없음"}
          formula="해당 평형의 가장 최근 매매 계약 1건 (해제 거래 제외)"
        />
        <Kpi
          label="1년 전 대비"
          value={view.yoy.ratio != null ? <Delta ratio={view.yoy.ratio} /> : "-"}
          sub={view.yoy.from && view.yoy.to ? `${formatManwon(view.yoy.from.price)}(${view.yoy.from.date.slice(2, 7).replace("-", ".")}) → ${formatManwon(view.yoy.to.price)}` : "1년 전 무렵 거래 없음"}
          formula="최근 실거래가 ÷ 그 거래일 1년 전 시점의 마지막 실거래가 − 1. 같은 평형, 해제 거래 제외. 1년 전 ±3개월 안에 거래가 없으면 계산하지 않아요."
        />
        <Kpi
          label="평당가 (전용)"
          value={view.latestTrade && area ? formatManwon(pricePerPyeong(view.latestTrade.price, view.latestTrade.exclusiveArea)) : "-"}
          sub="최근 실거래 기준"
          formula={PRICE_PER_PYEONG_FORMULA}
        />
        <Kpi
          label="최근 전세가"
          value={formatManwon(view.latestJeonse?.deposit)}
          sub={view.latestJeonse ? `${view.latestJeonse.date.slice(2).replaceAll("-", ".")} · ${view.latestJeonse.contractType ?? ""}` : "거래 없음"}
          formula="해당 평형의 가장 최근 전세 계약 1건 (월세 제외, 신규·갱신 모두 포함)"
        />
      </section>

      {/* 단지 정보: 용적률·주차·교통 */}
      <ComplexFacts info={data!.info} households={meta.households ?? complex.households} />

      {/* 동네 비교: 같은 동·구 순위, 비슷한 단지 */}
      <NeighborhoodSection data={data!} area={area} />

      {/* 시세 차트 */}
      <section className="rounded-2xl bg-white p-4">
        <div className="mb-3 flex items-start justify-between gap-2">
          <h2 className="font-semibold">
            실거래가 추이
            <span className="block text-xs font-normal text-slate-500 sm:ml-2 sm:inline">최근 12개월 매매 {view.count12}건</span>
          </h2>
          <div className="flex shrink-0 rounded-lg bg-slate-100 p-0.5 text-sm whitespace-nowrap" role="radiogroup" aria-label="기간">
            {PERIODS.map((p) => (
              <button
                key={p}
                role="radio"
                aria-checked={period === p}
                onClick={() => setQuery({ years: p })}
                className={`rounded-md px-3 py-1 ${period === p ? "bg-white font-semibold shadow-sm" : "text-slate-500"}`}
              >
                {p}년
              </button>
            ))}
          </div>
        </div>
        {refetching ? <Skeleton className="h-64 sm:h-72" /> : <PriceChart data={view.series} />}
      </section>

      {/* 인사이트 */}
      <ComplexInsights key={areaKey} data={data!} areaKey={areaKey} listings={listings} loadingLonger={loadingLonger} />

      {/* 매물 호가 */}
      <section id="listings" className="scroll-mt-4 rounded-2xl bg-white p-4">
        <h2 className="mb-3 font-semibold">
          현재 매물 호가 <span className="text-xs font-normal text-slate-500">{area ? `${area.key}㎡` : ""} · 붙여넣기·직접 입력</span>
        </h2>
        <ListingPanel
          key={areaKey}
          complexId={complex.id}
          complexName={complex.name}
          regionHint={complex.region.sigungu}
          altName={data!.info?.status === "ok" ? data!.info.kaptName : undefined}
          roadAddress={complex.roadAddress}
          areas={complex.areas}
          areaKey={areaKey}
          maxFloor={Math.max(0, ...data!.trades.map((t) => t.floor)) || undefined}
        />
      </section>

      {/* 거래 내역 */}
      <section className="rounded-2xl bg-white p-4">
        <h2 className="mb-3 font-semibold">
          거래 내역 <span className="text-xs font-normal text-slate-500">{area ? `${area.key}㎡` : ""} · 최근 {period}년</span>
        </h2>
        <DealTable trades={view.trades} rents={view.rents} />
      </section>

      <p className="text-xs text-slate-400">
        출처: 국토교통부 실거래가 공개시스템(공공데이터포털). 계약 후 30일 내 신고되므로 최근 1~2개월은 거래가 더 늘어날 수 있습니다.
      </p>
    </div>
  );
}

function Kpi({ label, value, sub, formula }: { label: string; value: React.ReactNode; sub?: string; formula: string }) {
  return (
    <div className="rounded-2xl bg-white p-3">
      <p className="text-xs text-slate-500">
        {label}
        <FormulaTip formula={formula} />
      </p>
      <p className="mt-1 text-lg font-bold">{value}</p>
      {sub && <p className="truncate text-xs text-slate-500">{sub}</p>}
    </div>
  );
}

function HouseholdsInput({ value, info, onChange }: { value?: number; info?: ComplexInfo; onChange: (v: number | undefined) => void }) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const auto = info?.status === "ok" ? info : undefined;
  const shown = value ?? auto?.households;
  if (!editing) {
    return (
      <span>
        세대수 {shown ? `${shown.toLocaleString("ko-KR")}세대` : <span className="text-slate-400">미확인</span>}
        {value != null ? (
          <span className="text-xs text-slate-500"> (직접 입력)</span>
        ) : auto ? (
          <span className="text-xs text-slate-500">
            {auto.dongCount ? ` · ${auto.dongCount}개동` : ""} ({auto.matchScore < CONFIDENT_MATCH ? "단지명 추정 · " : ""}공동주택관리정보)
          </span>
        ) : null}
        <button
          onClick={() => {
            setText(shown ? String(shown) : "");
            setEditing(true);
          }}
          className="ml-1 text-xs text-blue-600 underline"
        >
          {shown ? "수정" : "입력"}
        </button>
        {value != null && auto && (
          <button onClick={() => onChange(undefined)} className="ml-1 text-xs text-slate-500 underline">
            자동값 사용
          </button>
        )}
        <FormulaTip
          formula={
            auto
              ? `국토교통부 공동주택 기본정보(K-apt)의 세대수입니다. 실거래 단지명과 K-apt 단지명「${auto.kaptName}」을 같은 법정동에서 이름으로 맞췄습니다. 다르면 '수정'으로 고칠 수 있어요(이 브라우저에만 저장).`
              : `${info && info.status !== "ok" ? info.message + " " : ""}직접 입력하면 이 브라우저에만 저장되고 가성비 점수에 쓰입니다.`
          }
          label="세대수 안내"
        />
      </span>
    );
  }
  return (
    <form
      className="inline-flex items-center gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        const n = Number(text.replace(/[^\d]/g, ""));
        onChange(n > 0 ? n : undefined);
        setEditing(false);
      }}
    >
      <input autoFocus value={text} onChange={(e) => setText(e.target.value)} inputMode="numeric" aria-label="세대수" className="w-24 rounded border border-slate-300 px-2 py-0.5" />
      <button className="rounded bg-slate-900 px-2 py-0.5 text-xs text-white">저장</button>
    </form>
  );
}

function BackLink() {
  return (
    <Link href="/" className="inline-block text-sm text-slate-500 hover:text-slate-800">
      ← 검색으로
    </Link>
  );
}

function DetailSkeleton() {
  return (
    <div className="space-y-4" aria-label="불러오는 중">
      <Skeleton className="h-4 w-20" />
      <Skeleton className="h-8 w-2/3" />
      <Skeleton className="h-4 w-1/2" />
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {[0, 1, 2, 3].map((i) => (
          <Skeleton key={i} className="h-20" />
        ))}
      </div>
      <Skeleton className="h-72" />
      <p className="text-center text-xs text-slate-500">최근 3년 실거래를 불러오는 중… 처음 조회하는 지역은 10초 이상 걸릴 수 있어요.</p>
    </div>
  );
}

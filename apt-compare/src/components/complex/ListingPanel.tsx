"use client";
import { useState } from "react";
import { formatManwon, parseKoreanPrice } from "@/domain/format";
import { todayKST } from "@/domain/dates";
import type { AreaType, DealKind } from "@/domain/types";
import { manualListingProvider, useManualListings } from "@/providers/listings/manual";
import { cleanComplexName, naverLandSearchUrl } from "@/providers/listings/types";
import { summarizeListings, type ListingStats } from "@/domain/listing-paste";
import { FLOOR_BAND_LABEL } from "@/domain/metrics/floor";
import { PasteImport } from "./PasteImport";

const KIND_LABEL: Record<DealKind, string> = { trade: "매매", jeonse: "전세", monthly: "월세" };

/** 현재 매물 호가 — 사용자가 직접 입력 (브라우저에만 저장) */
export function ListingPanel({
  complexId,
  complexName,
  regionHint,
  altName,
  roadAddress,
  areas,
  areaKey,
  maxFloor,
}: {
  complexId: string;
  complexName: string;
  regionHint: string;
  /** 공동주택 단지정보(K-apt)의 공식 단지명 — 네이버 단지명과 더 비슷한 경우가 많음 */
  altName?: string;
  /** 도로명주소 (시군구 + 도로명 + 건물번호) */
  roadAddress?: string;
  areas: AreaType[];
  areaKey?: number;
  /** 거래에서 관측된 단지 최고층 (층 → 저·중·고 구분용) */
  maxFloor?: number;
}) {
  const listings = useManualListings(complexId);
  const [kind, setKind] = useState<DealKind>("trade");
  const [formArea, setFormArea] = useState<number | undefined>(areaKey);
  const [priceText, setPriceText] = useState("");
  const [rentText, setRentText] = useState("");
  const [floor, setFloor] = useState("");
  const [memo, setMemo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [mode, setMode] = useState<"none" | "paste" | "manual">("none");
  const [showAll, setShowAll] = useState(false);

  const selectedArea = formArea ?? areaKey ?? areas[0]?.key;
  const price = parseKoreanPrice(priceText);
  const KIND_ORDER: Record<DealKind, number> = { trade: 0, jeonse: 1, monthly: 2 };
  const visible = listings
    .filter((l) => areaKey == null || l.areaKey === areaKey)
    .sort((a, b) => KIND_ORDER[a.kind] - KIND_ORDER[b.kind] || a.price - b.price);
  const lowestTrade = visible.find((l) => l.kind === "trade");
  const summary = summarizeListings(visible, maxFloor);
  const shown = showAll ? visible : visible.slice(0, 8);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!price) return setError("가격을 확인해 주세요. 예: 12억 3000, 12.3억, 123000");
    if (selectedArea == null) return setError("평형을 선택해 주세요.");
    const monthlyRent = kind === "monthly" ? Number(rentText.replace(/[^\d]/g, "")) : undefined;
    if (kind === "monthly" && !monthlyRent) return setError("월세 금액(만원)을 입력해 주세요.");
    await manualListingProvider.add({
      complexId,
      areaKey: selectedArea,
      kind,
      price,
      monthlyRent,
      floor: floor ? Number(floor) : undefined,
      memo: memo.trim() || undefined,
      source: "직접 입력",
      observedAt: todayKST(),
    });
    setPriceText("");
    setRentText("");
    setFloor("");
    setMemo("");
    setError(null);
  }

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-600">
          {lowestTrade ? (
            <>
              매매 최저 호가 <b className="text-slate-900">{formatManwon(lowestTrade.price)}</b>
              <span className="text-xs text-slate-400"> ({lowestTrade.observedAt.slice(2).replaceAll("-", ".")} 확인)</span>
            </>
          ) : (
            "입력된 매매 호가가 없습니다."
          )}
        </p>
        <NaverLinks complexName={complexName} altName={altName} regionHint={regionHint} roadAddress={roadAddress} />
      </div>

      {visible.length >= 2 && <Summary summary={summary} />}

      {visible.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">
          {shown.map((l) => (
            <li key={l.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              <span className="w-10 shrink-0 text-xs text-slate-500">{KIND_LABEL[l.kind]}</span>
              <span className="shrink-0 font-medium whitespace-nowrap">
                {formatManwon(l.price)}
                {l.monthlyRent ? ` / ${l.monthlyRent}만` : ""}
              </span>
              <span className="truncate text-xs text-slate-500">
                {l.areaKey}㎡{l.floor ? ` · ${l.floor}층` : l.floorBand ? ` · ${FLOOR_BAND_LABEL[l.floorBand]}` : ""}
                {l.dong ? ` · ${l.dong}` : ""}
                {l.memo ? ` · ${l.memo}` : ""} · {l.observedAt.slice(2).replaceAll("-", ".")}
                {l.source !== "직접 입력" ? ` · ${l.source}` : ""}
              </span>
              <button onClick={() => manualListingProvider.remove(l.id)} aria-label="삭제" className="ml-auto shrink-0 rounded px-2 text-slate-400 hover:bg-slate-100 hover:text-rose-600">
                ✕
              </button>
            </li>
          ))}
          {visible.length > shown.length && (
            <li>
              <button onClick={() => setShowAll(true)} className="w-full py-1.5 text-xs text-blue-600">
                {visible.length - shown.length}건 더 보기
              </button>
            </li>
          )}
        </ul>
      )}

      <div className="flex gap-2">
        <button onClick={() => setMode(mode === "paste" ? "none" : "paste")} aria-expanded={mode === "paste"} className={`flex-1 rounded-lg px-3 py-2 text-sm font-medium ring-1 ${mode === "paste" ? "bg-slate-900 text-white ring-slate-900" : "bg-white ring-slate-300 hover:bg-slate-50"}`}>
          📋 붙여넣기로 가져오기
        </button>
        <button onClick={() => setMode(mode === "manual" ? "none" : "manual")} aria-expanded={mode === "manual"} className={`flex-1 rounded-lg px-3 py-2 text-sm font-medium ring-1 ${mode === "manual" ? "bg-slate-900 text-white ring-slate-900" : "bg-white ring-slate-300 hover:bg-slate-50"}`}>
          ✏️ 직접 입력
        </button>
      </div>

      {mode === "paste" && <PasteImport complexId={complexId} areas={areas} onDone={() => setMode("none")} />}

      {mode === "manual" && <form onSubmit={submit} className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 text-sm sm:grid-cols-6">
        <select value={kind} onChange={(e) => setKind(e.target.value as DealKind)} aria-label="거래 유형" className="rounded-md border border-slate-300 bg-white px-2 py-2">
          <option value="trade">매매</option>
          <option value="jeonse">전세</option>
          <option value="monthly">월세</option>
        </select>
        <select value={selectedArea ?? ""} onChange={(e) => setFormArea(Number(e.target.value))} aria-label="평형" className="rounded-md border border-slate-300 bg-white px-2 py-2">
          {areas.map((a) => (
            <option key={a.key} value={a.key}>
              {a.key}㎡ ({a.pyeongLabel})
            </option>
          ))}
        </select>
        <div className="col-span-2 sm:col-span-2">
          <input
            value={priceText}
            onChange={(e) => setPriceText(e.target.value)}
            placeholder={kind === "monthly" ? "보증금 (예: 5000만)" : "호가 (예: 12억 3000)"}
            aria-label="가격"
            className="w-full rounded-md border border-slate-300 bg-white px-2 py-2"
          />
          {priceText && <p className="mt-0.5 text-xs text-slate-500">{price ? `= ${formatManwon(price)}` : "형식을 확인해 주세요"}</p>}
        </div>
        {kind === "monthly" && (
          <input value={rentText} onChange={(e) => setRentText(e.target.value)} inputMode="numeric" placeholder="월세(만원)" aria-label="월세" className="rounded-md border border-slate-300 bg-white px-2 py-2" />
        )}
        <input value={floor} onChange={(e) => setFloor(e.target.value)} inputMode="numeric" placeholder="층 (선택)" aria-label="층" className="rounded-md border border-slate-300 bg-white px-2 py-2" />
        <input value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="메모 (선택)" aria-label="메모" className="col-span-2 rounded-md border border-slate-300 bg-white px-2 py-2 sm:col-span-3" />
        <button className="col-span-2 rounded-md bg-slate-900 py-2 font-semibold text-white hover:bg-slate-700 sm:col-span-1">추가</button>
        {error && <p className="col-span-2 text-xs text-rose-600 sm:col-span-6">{error}</p>}
      </form>}
      <p className="text-xs text-slate-400">호가는 이 브라우저에만 저장되며 서버로 전송되지 않습니다.</p>
    </div>
  );
}

function Summary({ summary }: { summary: ReturnType<typeof summarizeListings> }) {
  const row = (label: string, st: ListingStats | null) =>
    st && (
      <div className="rounded-md bg-slate-50 p-2">
        <p className="text-[11px] text-slate-500">
          {label} {st.count}건
        </p>
        <p className="font-semibold">{formatManwon(st.median)}</p>
        <p className="text-[11px] text-slate-500">
          {formatManwon(st.min)} ~ {formatManwon(st.max)}
        </p>
      </div>
    );
  return (
    <div className="space-y-1.5">
      <div className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-3">
        {row("매매 호가 중간값", summary.trade)}
        {row("전세 호가 중간값", summary.jeonse)}
        {summary.monthly && (
          <div className="rounded-md bg-slate-50 p-2">
            <p className="text-[11px] text-slate-500">월세 {summary.monthly.count}건</p>
            <p className="font-semibold">월 {summary.monthly.medianRent.toLocaleString("ko-KR")}만</p>
            <p className="text-[11px] text-slate-500">보증금 {formatManwon(summary.monthly.minDeposit)}부터</p>
          </div>
        )}
      </div>
      {summary.tradeByFloor.length > 1 && (
        <p className="text-xs text-slate-600">
          층별 매매 호가 중간값:{" "}
          {summary.tradeByFloor.map((f) => `${f.label} ${formatManwon(f.stats.median)}(${f.stats.count})`).join(" · ")}
        </p>
      )}
    </div>
  );
}

/** 네이버부동산 검색 링크: 공식 단지명 → 실거래 단지명 → 도로명주소 순으로 (이름 표기가 서로 달라서) */
function NaverLinks({ complexName, altName, regionHint, roadAddress }: { complexName: string; altName?: string; regionHint: string; roadAddress?: string }) {
  const names = [...new Set([altName, complexName].filter((n): n is string => !!n).map(cleanComplexName))];
  const links = [
    ...names.map((n) => ({ label: n, href: naverLandSearchUrl(n, regionHint) })),
    ...(roadAddress ? [{ label: roadAddress, href: `https://m.land.naver.com/search/result/${encodeURIComponent(`${regionHint} ${roadAddress}`)}` }] : []),
  ];
  const [first, ...rest] = links;
  return (
    <div className="flex flex-col items-end gap-1">
      <a href={first.href} target="_blank" rel="noopener noreferrer" className="rounded-lg bg-[#03c75a] px-3 py-1.5 text-sm font-semibold text-white hover:brightness-95">
        네이버부동산에서 매물 보기 ↗
      </a>
      {rest.length > 0 && (
        <p className="text-[11px] text-slate-500">
          안 나오면:{" "}
          {rest.map((l, i) => (
            <span key={l.href}>
              {i > 0 && " · "}
              <a href={l.href} target="_blank" rel="noopener noreferrer" className="text-blue-600 underline">
                {l.label}
              </a>
            </span>
          ))}
        </p>
      )}
    </div>
  );
}

"use client";
import { useState } from "react";
import { formatManwon, parseKoreanPrice } from "@/domain/format";
import { todayKST } from "@/domain/dates";
import type { AreaType, DealKind } from "@/domain/types";
import { manualListingProvider, useManualListings } from "@/providers/listings/manual";
import { naverLandSearchUrl } from "@/providers/listings/types";

const KIND_LABEL: Record<DealKind, string> = { trade: "매매", jeonse: "전세", monthly: "월세" };

/** 현재 매물 호가 — 사용자가 직접 입력 (브라우저에만 저장) */
export function ListingPanel({
  complexId,
  complexName,
  regionHint,
  areas,
  areaKey,
}: {
  complexId: string;
  complexName: string;
  regionHint: string;
  areas: AreaType[];
  areaKey?: number;
}) {
  const listings = useManualListings(complexId);
  const [kind, setKind] = useState<DealKind>("trade");
  const [formArea, setFormArea] = useState<number | undefined>(areaKey);
  const [priceText, setPriceText] = useState("");
  const [rentText, setRentText] = useState("");
  const [floor, setFloor] = useState("");
  const [memo, setMemo] = useState("");
  const [error, setError] = useState<string | null>(null);

  const selectedArea = formArea ?? areaKey ?? areas[0]?.key;
  const price = parseKoreanPrice(priceText);
  const visible = listings.filter((l) => areaKey == null || l.areaKey === areaKey).sort((a, b) => a.price - b.price);
  const lowestTrade = visible.find((l) => l.kind === "trade");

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
              <span className="text-xs text-slate-400"> ({lowestTrade.observedAt} 확인)</span>
            </>
          ) : (
            "입력된 매매 호가가 없습니다."
          )}
        </p>
        <a
          href={naverLandSearchUrl(complexName.replace(/^\[예시\]\s*/, ""), regionHint)}
          target="_blank"
          rel="noopener noreferrer"
          className="rounded-lg bg-[#03c75a] px-3 py-1.5 text-sm font-semibold text-white hover:brightness-95"
        >
          네이버부동산에서 매물 보기 ↗
        </a>
      </div>

      {visible.length > 0 && (
        <ul className="divide-y divide-slate-100 rounded-lg ring-1 ring-slate-200">
          {visible.map((l) => (
            <li key={l.id} className="flex items-center gap-2 px-3 py-2 text-sm">
              <span className="w-10 shrink-0 text-xs text-slate-500">{KIND_LABEL[l.kind]}</span>
              <span className="font-medium">
                {formatManwon(l.price)}
                {l.monthlyRent ? ` / ${l.monthlyRent}만` : ""}
              </span>
              <span className="truncate text-xs text-slate-500">
                {l.areaKey}㎡{l.floor ? ` · ${l.floor}층` : ""}
                {l.memo ? ` · ${l.memo}` : ""} · {l.observedAt}
              </span>
              <button onClick={() => manualListingProvider.remove(l.id)} aria-label="삭제" className="ml-auto shrink-0 rounded px-2 text-slate-400 hover:bg-slate-100 hover:text-rose-600">
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={submit} className="grid grid-cols-2 gap-2 rounded-lg bg-slate-50 p-3 text-sm sm:grid-cols-6">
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
      </form>
      <p className="text-xs text-slate-400">호가는 이 브라우저에만 저장되며 서버로 전송되지 않습니다.</p>
    </div>
  );
}

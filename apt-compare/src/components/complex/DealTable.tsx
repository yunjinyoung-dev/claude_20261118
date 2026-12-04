"use client";
import { useState } from "react";
import { formatManwon } from "@/domain/format";
import type { RentDeal, TradeDeal } from "@/domain/types";

const PAGE = 15;

export function DealTable({ trades, rents }: { trades: TradeDeal[]; rents: RentDeal[] }) {
  const [tab, setTab] = useState<"trade" | "rent">("trade");
  const [shown, setShown] = useState(PAGE);
  const rows = tab === "trade" ? trades : rents;

  return (
    <div>
      <div role="tablist" className="mb-2 flex gap-1">
        {(
          [
            ["trade", `매매 ${trades.length}`],
            ["rent", `전월세 ${rents.length}`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={tab === key}
            onClick={() => {
              setTab(key);
              setShown(PAGE);
            }}
            className={`rounded-full px-3 py-1 text-sm ${tab === key ? "bg-slate-900 text-white" : "bg-slate-100 text-slate-600"}`}
          >
            {label}건
          </button>
        ))}
      </div>
      {rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">거래 내역이 없습니다.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-slate-500">
              <tr className="border-b border-slate-200">
                <th className="py-2 pr-2 font-normal">계약일</th>
                <th className="py-2 pr-2 font-normal">전용</th>
                <th className="py-2 pr-2 font-normal">층</th>
                <th className="py-2 pr-2 text-right font-normal">{tab === "trade" ? "거래가" : "보증금 / 월세"}</th>
                <th className="py-2 font-normal">비고</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, shown).map((d, i) => (
                <tr key={`${d.date}-${d.floor}-${i}`} className={`border-b border-slate-100 ${d.kind === "trade" && d.canceled ? "text-slate-400 line-through" : ""}`}>
                  <td className="py-2 pr-2 whitespace-nowrap">{d.date.slice(2).replaceAll("-", ".")}</td>
                  <td className="py-2 pr-2 whitespace-nowrap">{d.exclusiveArea.toFixed(1)}㎡</td>
                  <td className="py-2 pr-2">{d.floor}</td>
                  <td className="py-2 pr-2 text-right font-medium whitespace-nowrap">
                    {d.kind === "trade" ? formatManwon(d.price) : d.kind === "jeonse" ? formatManwon(d.deposit) : `${formatManwon(d.deposit)} / ${d.monthlyRent}만`}
                  </td>
                  <td className="py-2 text-xs whitespace-nowrap text-slate-500 no-underline">
                    {d.kind === "trade" ? (
                      <>
                        {d.canceled && <span className="rounded bg-rose-100 px-1 text-rose-700">해제</span>}
                        {d.dealingType === "직거래" && <span className="ml-1">직거래</span>}
                      </>
                    ) : (
                      <>
                        {d.kind === "jeonse" ? "전세" : "월세"}
                        {d.contractType && ` · ${d.contractType}`}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {shown < rows.length && (
            <button onClick={() => setShown((s) => s + PAGE * 2)} className="mt-2 w-full rounded-lg bg-slate-50 py-2 text-sm text-slate-600 hover:bg-slate-100">
              더 보기 ({rows.length - shown}건)
            </button>
          )}
        </div>
      )}
    </div>
  );
}

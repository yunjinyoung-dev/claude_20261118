"use client";
import { useMemo, useState } from "react";
import { todayKST } from "@/domain/dates";
import { formatManwon } from "@/domain/format";
import { parseListingPaste } from "@/domain/listing-paste";
import { FLOOR_BAND_LABEL } from "@/domain/metrics/floor";
import type { AreaType, DealKind } from "@/domain/types";
import { manualListingProvider } from "@/providers/listings/manual";
import { toast } from "@/components/ui/Toast";

export const PASTE_SOURCE = "붙여넣기";
const KIND_LABEL: Record<DealKind, string> = { trade: "매매", jeonse: "전세", monthly: "월세" };

/**
 * 매물 화면에서 직접 복사한 글자를 붙여넣으면 가격·평형·층을 골라 저장.
 * 글자는 이 브라우저 안에서만 처리하고 서버로 보내지 않는다.
 */
export function PasteImport({ complexId, areas, onDone }: { complexId: string; areas: AreaType[]; onDone: () => void }) {
  const [text, setText] = useState("");
  const [replace, setReplace] = useState(true);
  const result = useMemo(() => (text.trim() ? parseListingPaste(text, areas) : null), [text, areas]);

  const counts = result
    ? (["trade", "jeonse", "monthly"] as DealKind[]).map((k) => [k, result.items.filter((i) => i.kind === k).length] as const).filter(([, n]) => n > 0)
    : [];

  async function pasteFromClipboard() {
    try {
      setText(await navigator.clipboard.readText());
    } catch {
      toast("클립보드를 읽지 못했어요. 입력칸을 길게 눌러 붙여넣어 주세요.");
    }
  }

  async function save() {
    if (!result?.items.length) return;
    const today = todayKST();
    await manualListingProvider.addMany(
      result.items.map((i) => ({
        complexId,
        areaKey: i.areaKey!,
        kind: i.kind,
        price: i.price,
        monthlyRent: i.monthlyRent,
        floor: i.floor,
        floorBand: i.floorBand,
        totalFloors: i.totalFloors,
        dong: i.dong,
        direction: i.direction,
        source: PASTE_SOURCE,
        observedAt: i.confirmedAt && i.confirmedAt <= today ? i.confirmedAt : today,
      })),
      replace ? { complexId, source: PASTE_SOURCE } : undefined,
    );
    toast(`매물 ${result.items.length}건을 저장했어요.`);
    setText("");
    onDone();
  }

  return (
    <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-sm">
      <ol className="list-decimal space-y-0.5 pl-5 text-xs text-slate-600">
        <li>위 &lsquo;네이버부동산에서 매물 보기&rsquo;로 매물 목록을 엽니다.</li>
        <li>목록 화면에서 전체 선택 → 복사 (모바일: 길게 눌러 전체 선택).</li>
        <li>아래 칸에 붙여넣으면 가격·평형·층을 골라 정리해요.</li>
      </ol>
      <div className="flex gap-2">
        <textarea
          value={text}
          onChange={(e) => setText(e.target.value)}
          rows={4}
          placeholder={"여기에 붙여넣기\n예) 헬리오시티 101동\n매매25억 5,000\n아파트 · 110A/84m², 15/35층, 남동향"}
          aria-label="매물 목록 붙여넣기"
          className="min-w-0 flex-1 rounded-md border border-slate-300 bg-white px-2 py-1.5 text-xs"
        />
        <button type="button" onClick={pasteFromClipboard} className="shrink-0 self-start rounded-md bg-white px-2 py-1.5 text-xs ring-1 ring-slate-300 hover:bg-slate-100">
          📋 붙여넣기
        </button>
      </div>

      {result && (
        <div className="space-y-2">
          <p className="text-xs text-slate-600">
            {result.items.length ? (
              <>
                <b className="text-slate-900">{result.items.length}건</b> 인식 ({counts.map(([k, n]) => `${KIND_LABEL[k]} ${n}`).join(" · ")})
              </>
            ) : (
              "인식된 매물이 없어요. 가격(예: 매매 25억 5,000)과 면적(예: 110/84m²)이 들어 있는 부분을 복사했는지 확인해 주세요."
            )}
            {result.duplicates > 0 && ` · 같은 매물 ${result.duplicates}건 합침`}
            {result.unknownArea > 0 && ` · 이 단지 평형과 안 맞아 ${result.unknownArea}건 제외`}
          </p>
          {result.items.length > 0 && (
            <>
              <ul className="max-h-48 divide-y divide-slate-100 overflow-y-auto rounded-md bg-white ring-1 ring-slate-200">
                {result.items.map((i, idx) => (
                  <li key={idx} className="flex gap-2 px-2 py-1 text-xs">
                    <span className="w-8 shrink-0 text-slate-500">{KIND_LABEL[i.kind]}</span>
                    <span className="shrink-0 font-medium whitespace-nowrap">
                      {formatManwon(i.price)}
                      {i.monthlyRent ? ` / ${i.monthlyRent}만` : ""}
                    </span>
                    <span className="truncate text-slate-500">
                      {i.areaKey}㎡ · {i.floor ? `${i.floor}층` : i.floorBand ? FLOOR_BAND_LABEL[i.floorBand] : "층 미상"}
                      {i.totalFloors ? `/${i.totalFloors}` : ""}
                      {i.dong ? ` · ${i.dong}` : ""}
                      {i.direction ? ` · ${i.direction}` : ""}
                    </span>
                  </li>
                ))}
              </ul>
              <label className="flex items-center gap-1.5 text-xs text-slate-600">
                <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
                지난번 붙여넣은 매물은 지우고 이번 것으로 바꾸기 (직접 입력한 매물은 그대로)
              </label>
              <button onClick={save} className="w-full rounded-md bg-slate-900 py-2 font-semibold text-white hover:bg-slate-700">
                {result.items.length}건 저장
              </button>
            </>
          )}
        </div>
      )}
      <p className="text-[11px] text-slate-400">붙여넣은 글은 이 브라우저 안에서만 처리되고 서버로 보내지 않아요.</p>
    </div>
  );
}

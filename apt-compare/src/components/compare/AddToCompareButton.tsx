"use client";
import { colorOf } from "@/domain/palette";
import { COMPARE_LIMIT } from "@/domain/types";
import { addToBasket, useCompareBasket, type BasketItem } from "@/store/compare";
import { toast } from "@/components/ui/Toast";

/** 비교 바구니 담기/빼기 토글. 6번째는 안내 토스트 */
export function AddToCompareButton({ item, compact = false }: { item: Omit<BasketItem, "color">; compact?: boolean }) {
  const { items, remove } = useCompareBasket();
  const inBasket = items.find((i) => i.id === item.id);

  const onClick = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (inBasket) {
      remove(item.id);
      return;
    }
    const r = addToBasket(item);
    if (r === "full") toast(`비교는 최대 ${COMPARE_LIMIT}개까지 담을 수 있어요. 비교함에서 하나를 빼고 담아 주세요.`);
    else if (r === "added") toast(`비교함에 담았어요 (${items.length + 1}/${COMPARE_LIMIT})`);
  };

  return (
    <button
      type="button"
      onClick={onClick}
      aria-pressed={Boolean(inBasket)}
      className={`inline-flex shrink-0 items-center gap-1 rounded-lg font-medium ring-1 ${compact ? "px-2 py-1 text-xs" : "px-3 py-1.5 text-sm"} ${
        inBasket ? "bg-slate-900 text-white ring-slate-900" : "bg-white text-slate-700 ring-slate-300 hover:bg-slate-100"
      }`}
    >
      {inBasket ? (
        <>
          <span className="inline-block h-2 w-2 rounded-full" style={{ background: colorOf(inBasket.color) }} />
          비교중
        </>
      ) : (
        "+ 비교"
      )}
    </button>
  );
}

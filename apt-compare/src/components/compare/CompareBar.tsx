"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { serializeEntries } from "@/domain/compare";
import { colorOf } from "@/domain/palette";
import { COMPARE_LIMIT } from "@/domain/types";
import { useCompareBasket } from "@/store/compare";

/** 화면 아래 고정 비교함 바 (홈 상단 비교·비교 화면에서는 숨김) */
export function CompareBar() {
  const { items, remove, clear } = useCompareBasket();
  const pathname = usePathname();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  if (!mounted || items.length === 0 || pathname === "/" || pathname.startsWith("/compare")) return null;

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200 bg-white/95 px-4 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] shadow-[0_-4px_12px_rgba(0,0,0,0.06)] backdrop-blur">
      <div className="mx-auto flex max-w-5xl items-center gap-2">
        <span className="shrink-0 text-sm font-semibold">
          비교함 {items.length}/{COMPARE_LIMIT}
        </span>
        <ul className="flex min-w-0 flex-1 gap-1 overflow-x-auto">
          {items.map((i) => (
            <li key={i.id} className="flex shrink-0 items-center gap-1 rounded-full bg-slate-100 py-0.5 pr-1 pl-2 text-xs">
              <span className="inline-block h-2 w-2 rounded-full" style={{ background: colorOf(i.color) }} />
              <span className="max-w-24 truncate">{i.name ?? i.id}</span>
              <button onClick={() => remove(i.id)} aria-label={`${i.name ?? i.id} 빼기`} className="rounded-full px-1 text-slate-400 hover:text-slate-700">
                ✕
              </button>
            </li>
          ))}
        </ul>
        <button onClick={clear} className="hidden shrink-0 text-xs text-slate-500 hover:text-slate-800 sm:block">
          비우기
        </button>
        <Link href={`/compare?c=${encodeURIComponent(serializeEntries(items))}`} className="shrink-0 rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-700">
          비교하기 →
        </Link>
      </div>
    </div>
  );
}

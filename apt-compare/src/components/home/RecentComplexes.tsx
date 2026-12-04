"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { timeAgo } from "@/domain/format";
import { useRecentComplexes } from "@/store/recent";
import { EmptyState } from "@/components/ui/States";

export function RecentComplexes() {
  const [recent, update] = useRecentComplexes();
  // localStorage는 브라우저에만 있으므로 마운트 후에 그린다 (서버 HTML과 불일치 방지)
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  return (
    <section aria-labelledby="recent-title" className="space-y-2">
      <div className="flex items-center justify-between">
        <h2 id="recent-title" className="text-lg font-bold">
          최근 본 단지
        </h2>
        {mounted && recent.length > 0 && (
          <button onClick={() => update(() => [])} className="text-xs text-slate-500 hover:text-slate-800">
            전체 삭제
          </button>
        )}
      </div>
      {!mounted ? null : recent.length === 0 ? (
        <EmptyState title="아직 본 단지가 없어요">위에서 단지를 검색해 보세요. 본 단지의 지역 뉴스가 &lsquo;내 관심지역&rsquo;으로 먼저 보입니다.</EmptyState>
      ) : (
        <ul className="-mx-4 flex snap-x gap-2 overflow-x-auto px-4 pb-1 sm:mx-0 sm:grid sm:grid-cols-3 sm:px-0">
          {recent.slice(0, 9).map((r) => (
            <li key={r.id} className="relative w-44 shrink-0 snap-start sm:w-auto">
              <Link href={`/complex/${encodeURIComponent(r.id)}`} className="block h-full rounded-xl bg-white p-3 pr-7 ring-1 ring-slate-200 hover:ring-slate-400">
                <p className="truncate font-medium">{r.name}</p>
                <p className="truncate text-xs text-slate-500">
                  {r.regionLabel} {r.umdNm}
                </p>
                <p className="mt-1 text-[11px] text-slate-400">{timeAgo(r.viewedAt)} 봄</p>
              </Link>
              <button
                onClick={() => update((prev) => prev.filter((p) => p.id !== r.id))}
                aria-label={`${r.name} 삭제`}
                className="absolute top-2 right-2 rounded px-1 text-slate-300 hover:bg-slate-100 hover:text-slate-600"
              >
                ✕
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

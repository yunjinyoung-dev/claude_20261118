"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { useCompareBasket } from "@/store/compare";

const I = {
  home: (
    <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />
  ),
  compare: (
    <>
      <rect x="3.5" y="4" width="7" height="16" rx="1.5" />
      <rect x="13.5" y="8" width="7" height="12" rx="1.5" />
    </>
  ),
  finder: (
    <>
      <path d="M4 6h16M7 12h10M10 18h4" />
    </>
  ),
  news: (
    <>
      <rect x="3.5" y="4" width="17" height="16" rx="2" />
      <path d="M7.5 9h9M7.5 13h9M7.5 17h5" />
    </>
  ),
};

const TABS = [
  { href: "/", label: "홈", icon: I.home, match: (p: string) => p === "/" || p.startsWith("/complex") },
  { href: "/compare", label: "비교", icon: I.compare, match: (p: string) => p.startsWith("/compare") },
  { href: "/finder", label: "찾기", icon: I.finder, match: (p: string) => p.startsWith("/finder") },
  { href: "/news", label: "뉴스", icon: I.news, match: (p: string) => p.startsWith("/news") },
];

/** 화면 아래 고정 탭 바 (비교 탭에 담은 단지 수) */
export function TabBar() {
  const pathname = usePathname();
  const { items } = useCompareBasket();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const count = mounted ? items.length : 0;

  return (
    <nav aria-label="주요 메뉴" className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/70 bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-lg">
      <ul className="mx-auto grid max-w-md grid-cols-4">
        {TABS.map((t) => {
          const active = t.match(pathname);
          return (
            <li key={t.href}>
              <Link
                href={t.href}
                aria-current={active ? "page" : undefined}
                className={`relative flex h-14 flex-col items-center justify-center gap-0.5 text-[11px] font-medium ${active ? "text-slate-900" : "text-slate-400 hover:text-slate-600"}`}
              >
                <svg aria-hidden viewBox="0 0 24 24" className="h-6 w-6" fill="none" stroke="currentColor" strokeWidth={active ? 2.2 : 1.8} strokeLinecap="round" strokeLinejoin="round">
                  {t.icon}
                </svg>
                {t.label}
                {t.href === "/compare" && count > 0 && (
                  <span className="absolute top-1.5 left-1/2 ml-2 grid h-4 min-w-4 place-items-center rounded-full bg-blue-600 px-1 text-[10px] leading-none font-bold text-white">
                    {count}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

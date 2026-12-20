"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

const I = {
  home: (
    <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />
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
  // 비교 화면은 홈 '자세히 비교'로 들어가므로 홈 탭에 묶는다
  { href: "/", label: "홈", icon: I.home, match: (p: string) => p === "/" || p.startsWith("/complex") || p.startsWith("/compare") || p.startsWith("/moves") },
  { href: "/finder", label: "찾기", icon: I.finder, match: (p: string) => p.startsWith("/finder") },
  { href: "/news", label: "뉴스", icon: I.news, match: (p: string) => p.startsWith("/news") },
];

/** 화면 아래 고정 탭 바: 홈 · 찾기 · 뉴스 */
export function TabBar() {
  const pathname = usePathname();

  return (
    <nav aria-label="주요 메뉴" className="fixed inset-x-0 bottom-0 z-40 border-t border-slate-200/70 bg-white/90 pb-[env(safe-area-inset-bottom)] backdrop-blur-lg">
      <ul className="mx-auto grid max-w-sm grid-cols-3">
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
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

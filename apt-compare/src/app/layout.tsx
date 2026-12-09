import type { Metadata, Viewport } from "next";
import "./globals.css";
import { CompareBar } from "@/components/compare/CompareBar";
import { ToastHost } from "@/components/ui/Toast";
import { THEME_INIT_SCRIPT, ThemeToggle } from "@/components/ui/ThemeToggle";

export const metadata: Metadata = {
  title: "아파트 비교",
  description: "실거래가 기반 아파트 비교와 부동산·경제 뉴스",
  // 사파리 '홈 화면에 추가' → 전체 화면 앱처럼
  appleWebApp: { capable: true, title: "아파트비교", statusBarStyle: "default" },
  icons: { apple: "/apple-touch-icon.png" },
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f2f4f6" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1120" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-dvh bg-[#f2f4f6] pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] text-slate-900">
        {/* 아래 여백: 고정 비교함 바에 내용이 가리지 않도록 */}
        <div className="relative mx-auto max-w-5xl px-4 pt-[max(0.75rem,env(safe-area-inset-top))] pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-6">
          <div className="absolute top-[max(0.75rem,env(safe-area-inset-top))] right-4 z-30 sm:right-6">
            <ThemeToggle />
          </div>
          {children}
        </div>
        <CompareBar />
        <ToastHost />
      </body>
    </html>
  );
}

import type { Metadata, Viewport } from "next";
import "./globals.css";
import { CompareBar } from "@/components/compare/CompareBar";
import { ToastHost } from "@/components/ui/Toast";
import { THEME_INIT_SCRIPT, ThemeToggle } from "@/components/ui/ThemeToggle";

export const metadata: Metadata = {
  title: "아파트 비교",
  description: "실거래가 기반 아파트 비교와 부동산·경제 뉴스",
};

export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#f8fafc" },
    { media: "(prefers-color-scheme: dark)", color: "#0b1120" },
  ],
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-dvh bg-slate-50 pr-[env(safe-area-inset-right)] pl-[env(safe-area-inset-left)] text-slate-900">
        {/* 아래 여백: 고정 비교함 바에 내용이 가리지 않도록 */}
        <div className="relative mx-auto max-w-5xl px-4 pt-[max(1rem,env(safe-area-inset-top))] pb-[calc(6rem+env(safe-area-inset-bottom))] sm:px-6">
          <div className="absolute top-[max(1rem,env(safe-area-inset-top))] right-4 z-30 sm:right-6">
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

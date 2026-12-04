import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "아파트 비교",
  description: "실거래가 기반 아파트 비교와 부동산·경제 뉴스",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1 };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko">
      <body className="min-h-dvh bg-slate-50 text-slate-900">
        <div className="mx-auto max-w-5xl px-4 py-4 sm:px-6">{children}</div>
      </body>
    </html>
  );
}

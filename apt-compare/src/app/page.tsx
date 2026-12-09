import Link from "next/link";
import { IndexTicker } from "@/components/home/IndexTicker";
import { QuickCompare } from "@/components/home/QuickCompare";
import { RecentComplexes } from "@/components/home/RecentComplexes";
import { NewsSection } from "@/components/news/NewsSection";
import { ComplexSearch } from "@/components/search/ComplexSearch";
import { configStatus } from "@/server/env";

// 키 설정 여부를 요청 때마다 확인 (빌드 시점 고정 방지)
export const dynamic = "force-dynamic";

export default function Home() {
  const s = configStatus();
  return (
    <main className="space-y-6">
      <header className="space-y-3 pr-24">
        <h1 className="text-xl font-bold">
          아파트 비교 <span className="text-sm font-normal whitespace-nowrap text-slate-500">실거래가로 보는 우리 동네</span>
        </h1>
      </header>
      <IndexTicker />
      <QuickCompare />
      <section aria-label="단지 검색" className="space-y-2">
        <p className="text-sm text-slate-500">단지를 검색해 <b className="text-slate-700">+ 비교</b>를 누르면 위 비교에 바로 들어가요.</p>
        <ComplexSearch />
        <Link
          href="/finder"
          className="flex items-center justify-between rounded-xl bg-white px-4 py-3 ring-1 ring-slate-200 hover:ring-blue-400"
        >
          <span>
            <span className="font-semibold">🔎 조건으로 아파트 찾기</span>
            <span className="block text-xs text-slate-500">구·시 단위로 가격대·평형·세대수·연식을 골라 한 번에</span>
          </span>
          <span className="text-blue-600">→</span>
        </Link>
      </section>
      <NewsSection />
      <RecentComplexes />
      <footer className="border-t border-slate-200 pt-3 text-xs text-slate-400">
        <p>
          데이터: 국토교통부 실거래가(공공데이터포털) · 뉴스: 구글 뉴스·국토교통부 RSS · 매물 호가는 직접 입력(브라우저 저장)
        </p>
        <p className="mt-1">
          연결 상태: 실거래가 {s.molit ? "✅" : "⚠️ 예시 데이터"} · 뉴스 {s.news || s.naverNews ? "✅" : "⚠️ 꺼짐"} · 지수 {s.market ? "✅" : "⚠️ 키 미설정"}
        </p>
      </footer>
    </main>
  );
}

import { RecentComplexes } from "@/components/home/RecentComplexes";
import { NewsSection } from "@/components/news/NewsSection";
import { ComplexSearch } from "@/components/search/ComplexSearch";
import { configStatus } from "@/server/env";

// 키 설정 여부를 요청 때마다 확인 (빌드 시점 고정 방지)
export const dynamic = "force-dynamic";

export default function Home() {
  const s = configStatus();
  return (
    <main className="space-y-8">
      <header className="space-y-3">
        <h1 className="text-xl font-bold">
          아파트 비교 <span className="text-sm font-normal text-slate-500">실거래가로 보는 우리 동네</span>
        </h1>
        <ComplexSearch />
      </header>
      <NewsSection />
      <RecentComplexes />
      <footer className="border-t border-slate-200 pt-3 text-xs text-slate-400">
        <p>
          데이터: 국토교통부 실거래가(공공데이터포털) · 뉴스: 네이버 검색 API · 매물 호가는 직접 입력(브라우저 저장)
        </p>
        <p className="mt-1">
          연결 상태: 실거래가 {s.molit ? "✅" : "⚠️ 예시 데이터"} · 뉴스 {s.naverNews ? "✅" : "⚠️ 키 없음"}
        </p>
      </footer>
    </main>
  );
}

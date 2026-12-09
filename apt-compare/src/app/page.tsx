import Link from "next/link";
import { IndexTicker } from "@/components/home/IndexTicker";
import { QuickCompare } from "@/components/home/QuickCompare";
import { RecentComplexes } from "@/components/home/RecentComplexes";
import { NewsSection } from "@/components/news/NewsSection";
import { ComplexSearch } from "@/components/search/ComplexSearch";
import { FormulaTip } from "@/components/ui/FormulaTip";
import { configStatus } from "@/server/env";

// 키 설정 여부를 요청 때마다 확인 (빌드 시점 고정 방지)
export const dynamic = "force-dynamic";

/**
 * 홈 = "오늘 한눈에"
 * 검색(시작점) → 시장 한 줄 → 내 단지(비교·최근 본) → 주요 뉴스
 */
export default function Home() {
  const s = configStatus();
  return (
    <main className="space-y-7">
      <header className="flex h-9 items-center pr-14">
        <h1 className="text-[22px] font-extrabold tracking-tight">아파트 비교</h1>
      </header>

      <section aria-label="단지 검색" className="space-y-2.5">
        <ComplexSearch />
        <Link
          href="/finder"
          className="inline-flex items-center gap-1 rounded-full bg-white px-3.5 py-2 text-sm font-medium text-slate-700 shadow-[0_1px_2px_rgb(15_23_42/0.06)] hover:bg-slate-50"
        >
          조건으로 아파트 찾기 <span className="text-slate-400">›</span>
        </Link>
      </section>

      <IndexTicker />
      <QuickCompare />
      <RecentComplexes />
      <NewsSection />

      <footer className="flex items-center gap-1 pt-2 text-[11px] text-slate-400">
        <span>
          실거래가 {s.molit ? "●" : "○ 예시"} · 뉴스 {s.news || s.naverNews ? "●" : "○"} · 지수 {s.market ? "●" : "○"}
        </span>
        <FormulaTip
          label="데이터 출처"
          formula="실거래가: 국토교통부(공공데이터포털) · 뉴스: 구글 뉴스·국토교통부 보도자료 RSS(제목만, 누르면 원문) · 지수: 야후 파이낸스 · 매물 호가는 직접 입력(이 기기 브라우저에 저장). ●는 연결됨, ○는 꺼짐."
        />
      </footer>
    </main>
  );
}

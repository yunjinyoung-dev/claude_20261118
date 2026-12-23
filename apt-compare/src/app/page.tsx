import { IndexTicker } from "@/components/home/IndexTicker";
import { QuickCompare } from "@/components/home/QuickCompare";
import { RecentComplexes } from "@/components/home/RecentComplexes";
import { NewsHighlights } from "@/components/news/NewsHighlights";
import { ComplexSearch } from "@/components/search/ComplexSearch";
import Link from "next/link";
import { FormulaTip } from "@/components/ui/FormulaTip";
import { configStatus } from "@/server/env";

// 키 설정 여부를 요청 때마다 확인 (빌드 시점 고정 방지)
export const dynamic = "force-dynamic";

/**
 * 홈 = "오늘 한눈에"
 * 검색(시작점) → 시장 한 줄 → 내 단지(비교·최근 본) → 지금 큰 소식 (전체 뉴스·비교·찾기는 아래 탭)
 */
export default function Home() {
  const s = configStatus();
  return (
    <main className="space-y-7">
      <header className="flex h-9 items-center pr-14">
        <h1 className="text-[22px] font-extrabold tracking-tight">아파트 비교</h1>
      </header>

      <section aria-label="단지 검색">
        <ComplexSearch />
      </section>

      <IndexTicker />
      <Link href="/moves" className="flex items-center justify-between gap-3 rounded-2xl bg-white px-4 py-3.5 hover:bg-slate-50">
        <span>
          <span className="block font-bold">서울·경기 실거래 등락</span>
          <span className="block text-xs text-slate-500">직전일 계약을 직전 거래와 비교해 구별 하락순·상승순으로</span>
        </span>
        <span className="flex shrink-0 items-center gap-1 text-sm font-semibold">
          <span className="text-[var(--down)]">▼</span>
          <span className="text-[var(--up)]">▲</span>
          <span className="text-slate-400">›</span>
        </span>
      </Link>
      <QuickCompare />
      <RecentComplexes />
      <NewsHighlights />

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

import { ComplexSearch } from "@/components/search/ComplexSearch";
import { configStatus } from "@/server/env";

// 키 설정 여부를 요청 때마다 확인 (빌드 시점 고정 방지)
export const dynamic = "force-dynamic";

export default function Home() {
  const s = configStatus();
  return (
    <main className="space-y-4">
      <h1 className="text-xl font-bold">아파트 비교</h1>
      <ComplexSearch />
      {/* 3단계: 오늘의 부동산·경제 뉴스, 최근 본 단지 */}
      <details className="text-xs text-slate-500">
        <summary>API 연결 상태</summary>
        <ul className="mt-1 space-y-0.5">
          <li>공공데이터 실거래가: {s.molit ? "✅ 키 설정됨" : "⚠️ 키 없음 → 예시 데이터로 표시"}</li>
          <li>네이버 뉴스 검색: {s.naverNews ? "✅ 키 설정됨" : "⚠️ 키 없음 (3단계에서 사용)"}</li>
        </ul>
      </details>
    </main>
  );
}

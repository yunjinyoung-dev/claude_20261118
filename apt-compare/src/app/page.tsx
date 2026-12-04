import { configStatus } from "@/server/env";

// 키 설정 여부를 요청 때마다 확인 (빌드 시점 고정 방지)
export const dynamic = "force-dynamic";

export default function Home() {
  const s = configStatus();
  return (
    <main className="space-y-4">
      <h1 className="text-xl font-bold">아파트 비교 (1단계: 뼈대)</h1>
      <p className="text-sm text-slate-600">
        폴더 구조와 데이터 모델만 들어 있습니다. 화면은 2단계부터 만듭니다.
      </p>
      <ul className="rounded-xl bg-white p-4 text-sm shadow-sm">
        <li>공공데이터 키: {s.molit ? "✅ 설정됨" : "⚠️ 없음 (.env.local)"}</li>
        <li>네이버 검색 API 키: {s.naverNews ? "✅ 설정됨" : "⚠️ 없음 (.env.local)"}</li>
      </ul>
    </main>
  );
}

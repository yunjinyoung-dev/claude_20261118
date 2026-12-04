export function SampleBanner() {
  return (
    <div className="rounded-xl bg-violet-50 px-4 py-2 text-sm text-violet-900 ring-1 ring-violet-200">
      <b>예시 데이터</b>로 표시 중입니다. 실제 거래가 아닙니다. <code className="rounded bg-white px-1">.env.local</code>에
      공공데이터 인증키(<code className="rounded bg-white px-1">DATA_GO_KR_SERVICE_KEY</code>)를 넣고 서버를 다시 시작하면 실거래가가 표시됩니다.
    </div>
  );
}

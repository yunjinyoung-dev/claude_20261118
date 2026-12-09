export function EmptyState({ title, children }: { title: string; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl bg-white px-4 py-8 text-center">
      <p className="font-medium text-slate-700">{title}</p>
      {children && <div className="mt-1 text-sm text-slate-500">{children}</div>}
    </div>
  );
}

export function ErrorState({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-4 text-sm text-rose-800">
      <p>{message}</p>
      {onRetry && (
        <button onClick={onRetry} className="mt-2 rounded-md bg-white px-3 py-1 font-medium ring-1 ring-rose-200 hover:bg-rose-100">
          다시 시도
        </button>
      )}
    </div>
  );
}

export function Notice({ children }: { children: React.ReactNode }) {
  return <div className="rounded-2xl bg-amber-50 px-3.5 py-2.5 text-xs text-amber-900 sm:px-4 sm:text-sm">{children}</div>;
}

/** 서버 경고 목록: 늘 뜨는 '전세 정보 없음'류는 작은 회색 글씨로, 나머지는 안내 상자로 */
export function Warnings({ items }: { items: string[] }) {
  const rent = items.filter((w) => w.startsWith("전세 정보"));
  const other = items.filter((w) => !w.startsWith("전세 정보"));
  return (
    <>
      {other.map((w) => (
        <Notice key={w}>{w}</Notice>
      ))}
      {rent[0] && <p className="text-[11px] text-slate-400">{rent[0]}</p>}
    </>
  );
}

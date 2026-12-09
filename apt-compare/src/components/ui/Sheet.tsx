"use client";
import { useEffect } from "react";

/** 아래에서 올라오는 시트 (iPad·PC에서는 가운데 창) */
export function Sheet({
  title,
  subtitle,
  onClose,
  children,
  tall = false,
}: {
  title: string;
  subtitle?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  /** 높이를 화면 대부분으로 고정 (안쪽 위젯이 높이를 채워야 할 때) */
  tall?: boolean;
}) {
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [onClose]);
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center sm:items-center" role="dialog" aria-modal="true" aria-label={title}>
      <button aria-label="닫기" onClick={onClose} className="sheet-backdrop absolute inset-0 bg-slate-950/40" />
      <div
        className={`sheet-panel relative flex w-full max-w-3xl flex-col rounded-t-3xl bg-[#f2f4f6] pb-[env(safe-area-inset-bottom)] sm:rounded-3xl ${tall ? "h-[92dvh] sm:h-[85dvh] sm:max-w-5xl" : "max-h-[88dvh]"}`}
      >
        <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-slate-300 sm:hidden" aria-hidden />
        <div className="flex items-center justify-between gap-3 px-5 pt-3 pb-2">
          <div className="min-w-0">
            <h2 className="text-lg font-bold">{title}</h2>
            {subtitle && <div className="text-[11px] text-slate-500">{subtitle}</div>}
          </div>
          <button onClick={onClose} aria-label="닫기" className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-white text-slate-500 hover:bg-slate-100">
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

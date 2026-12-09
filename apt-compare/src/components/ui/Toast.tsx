"use client";
import { useEffect, useState } from "react";

const EVENT = "apt-toast";

/** 어디서든 호출: toast("메시지") */
export function toast(message: string) {
  window.dispatchEvent(new CustomEvent(EVENT, { detail: message }));
}

export function ToastHost() {
  const [msg, setMsg] = useState<{ text: string; id: number } | null>(null);
  useEffect(() => {
    const on = (e: Event) => setMsg({ text: (e as CustomEvent<string>).detail, id: Date.now() });
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  useEffect(() => {
    if (!msg) return;
    const t = setTimeout(() => setMsg(null), 2800);
    return () => clearTimeout(t);
  }, [msg]);
  return (
    <div aria-live="polite" className="pointer-events-none fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-50 flex justify-center px-4">
      {msg && (
        <div key={msg.id} role="status" className="pointer-events-auto max-w-sm rounded-xl bg-slate-900/95 px-4 py-3 text-sm text-white shadow-lg">
          {msg.text}
        </div>
      )}
    </div>
  );
}

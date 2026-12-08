"use client";
import { useEffect, useState } from "react";

export type Theme = "system" | "light" | "dark";
export const THEME_KEY = "apt:theme";

const NEXT: Record<Theme, Theme> = { system: "light", light: "dark", dark: "system" };
const LABEL: Record<Theme, string> = { system: "시스템", light: "라이트", dark: "나이트" };
const ICON: Record<Theme, string> = { system: "🖥️", light: "☀️", dark: "🌙" };

/** 페이지가 그려지기 전에 실행: 깜빡임 없이 저장된 테마 적용 (layout <head>에 인라인) */
export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_KEY}")||"system";var d=t==="dark"||(t==="system"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d)}catch(e){}})()`;

function apply(theme: Theme) {
  const dark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
}

/** 시스템 → 라이트 → 나이트 순으로 바뀌는 버튼 */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    setTheme((localStorage.getItem(THEME_KEY) as Theme | null) ?? "system");
  }, []);

  // 시스템 설정을 따를 때는 OS 설정이 바뀌면 바로 반영
  useEffect(() => {
    if (theme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const on = () => apply("system");
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, [theme]);

  if (!theme) return <span className="inline-block h-8 w-8 sm:w-20" />;

  return (
    <button
      type="button"
      onClick={() => {
        const next = NEXT[theme];
        localStorage.setItem(THEME_KEY, next);
        apply(next);
        setTheme(next);
      }}
      aria-label={`화면 모드: ${LABEL[theme]} (눌러서 ${LABEL[NEXT[theme]]}로 변경)`}
      title="화면 모드 바꾸기"
      className="inline-flex h-8 min-w-8 items-center justify-center gap-1 rounded-full bg-white px-2 text-xs sm:px-3 text-slate-700 ring-1 ring-slate-300 hover:bg-slate-100"
    >
      <span aria-hidden>{ICON[theme]}</span>
      <span className="hidden sm:inline">{LABEL[theme]}</span>
    </button>
  );
}

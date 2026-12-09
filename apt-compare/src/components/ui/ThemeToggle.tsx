"use client";
import { useEffect, useState } from "react";

export type Theme = "light" | "dark";
export const THEME_KEY = "apt:theme";

const LABEL: Record<Theme, string> = { light: "데이", dark: "나이트" };
const ICON: Record<Theme, string> = { light: "☀️", dark: "🌙" };

/** 페이지가 그려지기 전에 실행: 깜빡임 없이 저장된 테마 적용 (layout <head>에 인라인). 저장값이 없으면 처음 한 번만 기기 설정을 따른다 */
export const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem("${THEME_KEY}");var d=t==="dark"||(t!=="light"&&matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d)}catch(e){}})()`;

/** 데이 ↔ 나이트 전환 버튼 */
export function ThemeToggle() {
  const [theme, setTheme] = useState<Theme | null>(null);

  useEffect(() => {
    setTheme(document.documentElement.classList.contains("dark") ? "dark" : "light");
  }, []);

  if (!theme) return <span className="inline-block h-8 w-8 sm:w-20" />;
  const next: Theme = theme === "dark" ? "light" : "dark";

  return (
    <button
      type="button"
      onClick={() => {
        localStorage.setItem(THEME_KEY, next);
        document.documentElement.classList.toggle("dark", next === "dark");
        setTheme(next);
      }}
      aria-label={`화면 모드: ${LABEL[theme]} (눌러서 ${LABEL[next]}로 변경)`}
      title={`${LABEL[next]} 모드로 바꾸기`}
      className="inline-flex h-9 min-w-9 items-center justify-center gap-1 rounded-full bg-white px-2 text-xs text-slate-700 shadow-[0_1px_2px_rgb(15_23_42/0.06)] hover:bg-slate-100 sm:px-3"
    >
      <span aria-hidden>{ICON[theme]}</span>
      <span className="hidden sm:inline">{LABEL[theme]}</span>
    </button>
  );
}

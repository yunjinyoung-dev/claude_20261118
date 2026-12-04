"use client";
import { useMemo } from "react";
import { interestTermsFrom } from "@/domain/news";
import { useRecentComplexes } from "./recent";

/**
 * 뉴스 "내 관심지역" 단어: 최근 본 단지(최대 5곳)의 시군구·법정동 이름.
 * 4단계에서 비교 바구니 단지도 여기에 합친다.
 */
export function useInterestTerms(): string[] {
  const [recent] = useRecentComplexes();
  return useMemo(() => {
    const terms = new Set<string>();
    for (const r of recent.slice(0, 5)) for (const t of interestTermsFrom(r.regionLabel, r.umdNm)) terms.add(t);
    return [...terms].slice(0, 30);
  }, [recent]);
}

"use client";
import { useMemo } from "react";
import { interestTermsFrom } from "@/domain/news";
import { useCompareBasket } from "./compare";
import { useRecentComplexes } from "./recent";

/** 뉴스 "내 관심지역" 단어: 비교함 단지 + 최근 본 단지(최대 5곳)의 시군구·법정동 이름 */
export function useInterestTerms(): string[] {
  const [recent] = useRecentComplexes();
  const { items } = useCompareBasket();
  return useMemo(() => {
    const terms = new Set<string>();
    for (const b of items) if (b.regionLabel) for (const t of interestTermsFrom(b.regionLabel, b.umdNm)) terms.add(t);
    for (const r of recent.slice(0, 5)) for (const t of interestTermsFrom(r.regionLabel, r.umdNm)) terms.add(t);
    return [...terms].slice(0, 30);
  }, [recent, items]);
}

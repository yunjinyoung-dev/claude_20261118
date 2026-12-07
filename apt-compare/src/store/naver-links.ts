"use client";
import { useLocal } from "./local";

/** 단지별 네이버부동산 단지번호 (사용자가 붙여넣은 주소에서 꺼냄, 이 브라우저에만 저장) */
export interface NaverLink {
  complexNo: string;
  /** 붙여넣은 원래 주소 */
  url: string;
  savedAt: string;
}

const KEY = "apt:naver-links:v1";
const EMPTY: Record<string, NaverLink> = {};

export function useNaverLink(complexId: string): [NaverLink | undefined, (v: NaverLink | undefined) => void] {
  const [all, update] = useLocal(KEY, EMPTY);
  return [
    all[complexId],
    (v) =>
      update((prev) => {
        const next = { ...prev };
        if (v) next[complexId] = v;
        else delete next[complexId];
        return next;
      }),
  ];
}

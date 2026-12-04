"use client";
import { useEffect } from "react";
import { useLocal } from "./local";

export interface RecentComplex {
  id: string;
  name: string;
  regionLabel: string;
  umdNm: string;
  viewedAt: string;
}

const KEY = "apt:recent:v1";
const EMPTY: RecentComplex[] = [];
const MAX = 20;

export function useRecentComplexes() {
  return useLocal<RecentComplex[]>(KEY, EMPTY);
}

/** 단지 상세를 열면 최근 본 단지 맨 앞에 기록 */
export function useRecordRecent(item: Omit<RecentComplex, "viewedAt"> | null) {
  const [, update] = useRecentComplexes();
  const id = item?.id;
  useEffect(() => {
    if (!item) return;
    update((prev) => [{ ...item, viewedAt: new Date().toISOString() }, ...prev.filter((p) => p.id !== item.id)].slice(0, MAX));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id]);
}

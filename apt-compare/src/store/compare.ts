"use client";
import { useCallback } from "react";
import { firstFreeColor, type CompareEntry } from "@/domain/compare";
import { COMPARE_LIMIT } from "@/domain/types";
import { readLocal, useLocal, writeLocal } from "./local";

/** 비교 바구니 항목: URL 항목 + 화면 표시·관심지역용 이름 */
export interface BasketItem extends CompareEntry {
  name?: string;
  regionLabel?: string;
  umdNm?: string;
}

const KEY = "apt:compare:v1";
const EMPTY: BasketItem[] = [];

export type AddResult = "added" | "exists" | "full";

export function addToBasket(item: Omit<BasketItem, "color">): AddResult {
  const cur = readLocal<BasketItem[]>(KEY, EMPTY);
  if (cur.some((c) => c.id === item.id)) return "exists";
  if (cur.length >= COMPARE_LIMIT) return "full";
  writeLocal(KEY, [...cur, { ...item, color: firstFreeColor(cur.map((c) => c.color)) }]);
  return "added";
}

export function useCompareBasket() {
  const [items, update] = useLocal<BasketItem[]>(KEY, EMPTY);
  const remove = useCallback((id: string) => update((prev) => prev.filter((p) => p.id !== id)), [update]);
  const replace = useCallback((next: BasketItem[]) => update(() => next.slice(0, COMPARE_LIMIT)), [update]);
  return { items, remove, replace, clear: () => update(() => []) };
}

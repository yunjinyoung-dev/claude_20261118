"use client";
import { useLocal } from "./local";

/** 공공데이터에 없는 단지 정보를 사용자가 직접 입력 (지금은 세대수) */
export interface ComplexMeta {
  households?: number;
}

const KEY = "apt:complex-meta:v1";
const EMPTY: Record<string, ComplexMeta> = {};

export function useComplexMeta(id: string): [ComplexMeta, (patch: ComplexMeta) => void] {
  const [all, update] = useLocal(KEY, EMPTY);
  return [all[id] ?? {}, (patch) => update((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }))];
}

export function useAllComplexMeta(): Record<string, ComplexMeta> {
  return useLocal(KEY, EMPTY)[0];
}

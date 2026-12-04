"use client";
import { useEffect, useState } from "react";
import type { ApiError, ComplexDetailResponse } from "@/domain/api";

export type DetailState =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ok"; data: ComplexDetailResponse; years: number };

/** 탭 안에서 재사용: id → 가장 긴 기간으로 받은 결과 */
const memo = new Map<string, { years: number; data: ComplexDetailResponse }>();

/** 여러 단지 상세를 병렬로 불러온다. 이미 더 긴 기간을 받아 둔 단지는 다시 부르지 않음 */
export function useComplexDetails(ids: string[], years: number) {
  const [states, setStates] = useState<Record<string, DetailState>>({});
  const [retry, setRetry] = useState(0);
  const key = ids.join(",");

  useEffect(() => {
    let alive = true;
    const need = Math.max(3, years);
    for (const id of ids) {
      const hit = memo.get(id);
      if (hit && hit.years >= need) {
        setStates((s) => (s[id]?.status === "ok" ? s : { ...s, [id]: { status: "ok", data: hit.data, years: hit.years } }));
        continue;
      }
      setStates((s) => (s[id]?.status === "ok" ? s : { ...s, [id]: { status: "loading" } }));
      fetch(`/api/complexes/${encodeURIComponent(id)}?years=${need}`)
        .then(async (r) => {
          const json = await r.json();
          if (!r.ok) throw new Error((json as ApiError).error);
          return json as ComplexDetailResponse;
        })
        .then((data) => {
          memo.set(id, { years: need, data });
          if (alive) setStates((s) => ({ ...s, [id]: { status: "ok", data, years: need } }));
        })
        .catch((e: Error) => alive && setStates((s) => ({ ...s, [id]: { status: "error", message: e.message || "불러오지 못했습니다." } })));
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, years, retry]);

  return { states, retry: () => setRetry((n) => n + 1) };
}

import type { ApiError, ComplexDetailResponse } from "@/domain/api";

export class DetailError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

export async function fetchDetail(id: string, years: number): Promise<ComplexDetailResponse> {
  const r = await fetch(`/api/complexes/${encodeURIComponent(id)}?years=${years}`);
  const json = await r.json();
  if (!r.ok) throw new DetailError((json as ApiError).error, r.status);
  return json as ComplexDetailResponse;
}

/** 저장해 둔 자료를 받았으면, 서버가 뒤에서 새로 만들 시간을 준 뒤 한 번만 다시 받는다. @returns 취소 함수 */
export function refetchIfStale(d: ComplexDetailResponse, id: string, years: number, apply: (d: ComplexDetailResponse) => void): () => void {
  if (!d.stale) return () => {};
  const t = setTimeout(() => {
    fetchDetail(id, years).then(
      (next) => next.fetchedAt !== d.fetchedAt && apply(next),
      () => {},
    );
  }, 20_000);
  return () => clearTimeout(t);
}

import "server-only";
import type { ComplexDetailResponse } from "@/domain/api";
import { recentMonths } from "@/domain/dates";
import { blobEnabled, readJson, writeJson } from "./blob-store";
import { getComplexDetail, RENT_NOT_APPROVED } from "./complex-service";

/*
 * 단지 상세는 처음 조회하면 공공데이터를 수십 번 불러 10초 넘게 걸린다.
 * 한 번 만든 결과를 저장소에 두고, 다음부터는 바로 돌려준 뒤 오래됐으면 뒤에서 새로 만든다.
 */
const FRESH_MS = 6 * 3600_000;
const MAX_AGE_MS = 14 * 86_400_000;

const path = (id: string, months: number) => `detail/v1/${id}-${months}.json`;

/** 빠진 달이 있거나 세대수 조회가 실패한 결과는 저장하지 않는다 (전월세 활용신청 전 안내는 늘 붙으므로 괜찮음) */
const complete = (d: ComplexDetailResponse) => d.source === "molit" && d.warnings.every((w) => w === RENT_NOT_APPROVED) && d.info?.status !== "error";

export async function loadComplexDetail(id: string, months: number): Promise<{ data: ComplexDetailResponse; background?: () => Promise<void> }> {
  // 저장 경로로 쓰므로 정해진 형식의 ID만
  const storable = blobEnabled() && /^\d{5}-\w+$/.test(id);
  const saved = storable ? await readJson<ComplexDetailResponse>(path(id, months)) : null;
  const age = saved ? Date.now() - Date.parse(saved.fetchedAt) : Infinity;
  if (saved && age < MAX_AGE_MS) {
    const fresh = age < FRESH_MS && saved.months.at(-1) === recentMonths(1)[0];
    if (fresh) return { data: saved };
    return {
      data: { ...saved, stale: true },
      background: async () => {
        const next = await getComplexDetail(id, months);
        if (complete(next)) await writeJson(path(id, months), next);
      },
    };
  }
  const data = await getComplexDetail(id, months);
  return { data, background: storable && complete(data) ? () => writeJson(path(id, months), data) : undefined };
}

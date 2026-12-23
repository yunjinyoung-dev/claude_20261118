import type { RegionEntry } from "./regions";

/**
 * 2026년 구가 바뀐 곳: 실거래 자료는 새 시군구 코드로 받지만, 단지 ID 앞자리에는 옛 코드가 남아 있다.
 * 옛 코드 → 지금 코드 후보
 */
const LEGACY: Record<string, string[]> = {
  "41590": ["41591", "41593", "41595", "41597"], // 화성시 → 만세·효행·병점·동탄구
  "28110": ["28125", "28155"], // 인천 중구 → 제물포·영종구
  "28140": ["28125"], // 인천 동구 → 제물포구
  "28260": ["28275", "28290"], // 인천 서구 → 서해·검단구
};

/** 단지 ID(와 법정동)로 지금 시군구 후보를 찾는다. 하나로 정해지지 않으면 여러 개 */
export function regionsForComplex(id: string, regionOf: (lawdCd: string) => RegionEntry | undefined, umdNm?: string): RegionEntry[] {
  const code = id.slice(0, 5);
  const own = regionOf(code);
  if (own) return [own];
  const all = (LEGACY[code] ?? []).map(regionOf).filter((r): r is RegionEntry => Boolean(r));
  const dong = umdNm?.split(" ")[0];
  const byDong = dong ? all.filter((r) => r.dongs.includes(dong)) : [];
  return byDong.length ? byDong : all;
}

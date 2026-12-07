import type { BuildingRatios, ComplexExtra } from "./api";

type Raw = Record<string, string | undefined>;

const num = (s?: string) => {
  if (s == null || s.trim() === "") return undefined;
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) ? n : undefined;
};
const pos = (s?: string) => {
  const n = num(s);
  return n != null && n > 0 ? n : undefined;
};
const text = (s?: string) => {
  const t = s?.replace(/\s+/g, " ").trim();
  return t ? t : undefined;
};

/** "병원() 공원(근린공원)" → "병원 · 공원(근린공원)" */
const facilities = (s?: string) => {
  const parts = s?.replace(/\(\s*\)/g, "").match(/[^\s()]+(?:\([^)]*\))?/g);
  return parts?.length ? parts.join(" · ") : undefined;
};

/** K-apt 기본정보(basis) + 상세정보(detail) → 화면용 부가정보 */
export function toComplexExtra(basis: Raw, detail: Raw | undefined, households: number): ComplexExtra {
  const d = detail ?? {};
  const ground = num(d.kaptdPcnt);
  const under = num(d.kaptdPcntu);
  const total = (ground ?? 0) + (under ?? 0);
  const mix = [basis.kaptMparea60, basis.kaptMparea85, basis.kaptMparea135, basis.kaptMparea136].map((v) => num(v) ?? 0);
  const ev = (num(d.groundElChargerCnt) ?? 0) + (num(d.undergroundElChargerCnt) ?? 0);
  return {
    saleType: text(basis.codeSaleNm),
    heating: text(basis.codeHeatNm),
    hallType: text(basis.codeHallNm),
    builder: text(basis.kaptBcompany),
    developer: text(basis.kaptAcompany),
    topFloor: pos(basis.kaptTopFloor) ?? pos(basis.ktownFlrNo),
    baseFloor: pos(basis.kaptBaseFloor),
    totalArea: pos(basis.kaptTarea),
    areaMix: mix.some((x) => x > 0) ? { le60: mix[0], le85: mix[1], le135: mix[2], gt135: mix[3] } : undefined,
    parking:
      total > 0
        ? { total, ground, underground: under, perHousehold: households > 0 ? Math.round((total / households) * 100) / 100 : undefined }
        : undefined,
    elevators: pos(d.kaptdEcnt) ?? pos(basis.kaptdEcntp),
    cctv: pos(d.kaptdCccnt),
    evChargers: detail && ev > 0 ? ev : undefined,
    subway: text(d.subwayStation) || text(d.subwayLine) ? { line: text(d.subwayLine), station: text(d.subwayStation)?.replace(/역$/, ""), walk: text(d.kaptdWtimesub) } : undefined,
    busWalk: text(d.kaptdWtimebus),
    structure: text(d.codeStr),
    management: text(basis.codeMgrNm) ?? text(d.codeMgr),
    welfare: text(d.welfareFacility)
      ?.split(/[,，]/)
      .map((x) => x.trim())
      .filter((x) => x && x !== "기타"),
    convenience: facilities(d.convenientFacility),
    education: facilities(d.educationFacility),
  };
}

/** "875", "479-1", "산 12-3" → 건축물대장 번·지 (4자리) */
export function splitJibun(jibun?: string): { bun: string; ji: string; mountain: boolean } | null {
  const m = jibun?.trim().match(/^(산\s*)?(\d{1,4})(?:-(\d{1,4}))?$/);
  if (!m) return null;
  return { bun: m[2].padStart(4, "0"), ji: (m[3] ?? "0").padStart(4, "0"), mountain: Boolean(m[1]) };
}

/** K-apt 주소 "서울특별시 강서구 방화동 875 방화동부센트레빌" 에서 지번 */
export function jibunFromKaptAddr(addr?: string): string | undefined {
  return addr?.match(/[동리가]\s+(산\s*)?(\d{1,4}(?:-\d{1,4})?)(?:\s|$)/)?.slice(1).join("").trim() || undefined;
}

/**
 * 건축물대장 총괄표제부(여러 동 단지) 또는 표제부(동별) 응답 → 용적률·건폐율.
 * 총괄표제부가 있으면 그것을, 없으면 표제부 중 용적률이 있는 첫 건물을 쓴다.
 */
export function toBuildingRatios(recap: Raw[], titles: Raw[]): BuildingRatios {
  // 공동주택(아파트) 대장을 우선, 그중 세대수가 가장 많은 것 (같은 지번의 상가·교육센터 등 제외)
  const pick = (rows: Raw[]) => {
    const ok = rows.filter((r) => pos(r.vlRat) != null || pos(r.bcRat) != null);
    const homes = ok.filter((r) => /공동주택|아파트/.test(`${r.mainPurpsCdNm ?? ""}${r.etcPurps ?? ""}`));
    return (homes.length ? homes : ok).sort((a, b) => (num(b.hhldCnt) ?? 0) - (num(a.hhldCnt) ?? 0))[0];
  };
  const r = pick(recap) ?? pick(titles);
  if (!r) return { status: "not_found", message: "건축물대장에서 용적률을 찾지 못했어요." };
  const round1 = (n?: number) => (n == null ? undefined : Math.round(n * 10) / 10);
  return {
    status: "ok",
    far: round1(pos(r.vlRat)),
    bcr: round1(pos(r.bcRat)),
    siteArea: pos(r.platArea),
    totalArea: pos(r.totArea),
    parking: pos(r.totPkngCnt),
  };
}

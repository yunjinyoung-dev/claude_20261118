import type { Region } from "./types";

export interface RegionEntry extends Region {
  dongs: string[];
}

const SIDO_ALIASES: Record<string, string[]> = {
  서울특별시: ["서울", "서울시"],
  부산광역시: ["부산", "부산시"],
  대구광역시: ["대구", "대구시"],
  인천광역시: ["인천", "인천시"],
  광주광역시: ["광주", "광주시"],
  대전광역시: ["대전", "대전시"],
  울산광역시: ["울산", "울산시"],
  세종특별자치시: ["세종", "세종시"],
  경기도: ["경기"],
  충청북도: ["충북"],
  충청남도: ["충남"],
  전라남도: ["전남"],
  경상북도: ["경북"],
  경상남도: ["경남"],
  제주특별자치도: ["제주", "제주도"],
  강원특별자치도: ["강원", "강원도"],
  전북특별자치도: ["전북", "전라북도"],
};

/** "마포구"→"마포", "수원시"→"수원" (두 글자 이상일 때만 접미사 제거) */
const stripSuffix = (s: string, suffixes: string) =>
  s.length > 2 && suffixes.includes(s[s.length - 1]) ? s.slice(0, -1) : s;

export function shortSido(sido: string): string {
  return SIDO_ALIASES[sido]?.[0] ?? sido;
}

export function regionLabel(r: Region): string {
  return r.sido === r.sigungu ? shortSido(r.sido) : `${shortSido(r.sido)} ${r.sigungu}`;
}

export interface ResolvedQuery {
  /** 지역 후보 (0개: 지역 없음, 2개 이상: 모호함) */
  regions: RegionEntry[];
  /** 법정동 필터 (예: "아현동") */
  dong?: string;
  /** 단지명 검색어 조각 */
  nameTokens: string[];
}

/**
 * "마포 래미안", "서울 중구 황학동", "잠실 엘스", "수원 영통 자이" 같은 검색어를
 * 지역(시군구) + 법정동 + 단지명 조각으로 나눈다.
 */
export function resolveQuery(query: string, all: RegionEntry[]): ResolvedQuery {
  const tokens = query.trim().split(/\s+/).filter(Boolean);
  let sidoFilter: string | undefined;
  let candidates: RegionEntry[] | undefined;
  let dong: string | undefined;
  const nameTokens: string[] = [];

  for (const raw of tokens) {
    const tok = raw.replace(/[,]/g, "");
    const sido = Object.keys(SIDO_ALIASES).find((s) => s === tok || SIDO_ALIASES[s].includes(tok));
    if (sido && !sidoFilter) {
      sidoFilter = sido;
      continue;
    }
    const pool = candidates ?? all;
    const t = stripSuffix(tok, "시군구");
    const sgg = pool.filter((r) =>
      r.sigungu.split(" ").some((part) => part === tok || stripSuffix(part, "시군구") === t),
    );
    if (sgg.length > 0) {
      candidates = sgg;
      continue;
    }
    if (!dong) {
      const d = stripSuffix(tok, "동읍면가");
      const withDong = pool.filter((r) =>
        r.dongs.some((n) => n === tok || stripSuffix(n, "동읍면가") === d),
      );
      if (withDong.length > 0 && tok.length >= 2) {
        candidates = withDong;
        dong = withDong[0].dongs.find((n) => n === tok || stripSuffix(n, "동읍면가") === d);
        continue;
      }
    }
    nameTokens.push(tok);
  }

  let regions = candidates ?? (sidoFilter ? all.filter((r) => r.sido === sidoFilter) : []);
  if (sidoFilter) regions = regions.filter((r) => r.sido === sidoFilter);
  // 시도만 입력했고 시군구가 많으면 단지 검색은 못 함 → 후보로 돌려줌
  return { regions, dong, nameTokens };
}

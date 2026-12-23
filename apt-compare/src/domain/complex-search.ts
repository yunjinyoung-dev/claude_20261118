import { shortSido, type RegionEntry } from "./regions";

/** 전국 단지 목록 한 줄: [id, 단지명, 법정동, 준공연도, 최근12개월 매매건수, 마지막 거래일, 도로명주소, 지번] */
export type IndexRow = [string, string, string, number | null, number, string | null, (string | null)?, (string | null)?];

export const normalize = (s: string) => s.replace(/[^0-9a-zA-Z가-힣]/g, "").toLowerCase();

export interface IndexHit {
  row: IndexRow;
  region: RegionEntry;
  score: number;
}

/** 검색어에서 도로명주소 "방화대로45길 32" / "방화대로 45길 32" 찾기 */
const ROAD_RE = /([가-힣A-Za-z0-9]+?(?:대로|로|길))\s*(\d+(?:-\d+)?)?(?=\s|$)/;
/** 지번: 숫자 또는 숫자-숫자 */
const JIBUN_RE = /^(?:산)?\d+(?:-\d+)?(?:번지)?$/;

/** "동부센트레빌2단지" → "동부센트레빌" (단지 번호를 뗀 몸통) */
const stemOf = (s: string) => s.replace(/제?\d+(?:단지|차)$/, "");

/**
 * 단지 검색 (부분 일치).
 * - 단지명: 입력한 단어가 모두 "시도·시군구·법정동·단지명" 안에 들어 있으면 결과에 포함
 *   예) "헬리오시티", "잠실 엘스", "서초 래미안", "래미안 원베일리", "아현동 푸르지오"
 * - 주소: 도로명 "강서구 방화대로45길 32", 지번 "방화동 875"
 * - 단지 번호까지 맞는 이름이 없으면 번호를 뗀 이름으로도 찾는다 ("동부센트레빌2단지" → "…동부센트레빌…")
 *   (실거래 자료의 단지명은 "방화동동부센트레빌(875번지)"처럼 흔히 부르는 이름과 다를 수 있어서)
 * - 정렬: 주소 일치 > 단지명 완전 일치 > 단지명이 검색어로 시작 > 포함 > 단어가 모두 단지명에 > 번호 뗀 이름 > 지역과 섞여 일치, 같으면 거래 많은 순
 */
export function searchIndex(rawQuery: string, rows: IndexRow[], regionOf: (id: string, umdNm: string) => RegionEntry | undefined, limit = 60) {
  // "방화대로 45길" → "방화대로45길"
  const query = rawQuery.replace(/(대로|로)\s+(\d+번?(?:길|가길))/g, "$1$2");
  const tokens = query.split(/\s+/).map(normalize).filter(Boolean);
  if (tokens.length === 0) return { hits: [] as IndexHit[], total: 0 };
  const whole = tokens.join("");
  const stem = stemOf(whole);
  const useStem = stem !== whole && stem.length >= 3;

  // 주소 검색어 분해
  const road = query.match(ROAD_RE);
  const roadKey = road ? normalize(road[1]) : "";
  const roadNo = road?.[2];
  const rawTokens = query.split(/\s+/).filter(Boolean);
  const jibunToken = rawTokens.find((t) => JIBUN_RE.test(t))?.replace(/번지$/, "");
  /** 주소 부분을 뺀 나머지 단어 (지역 이름이어야 함) */
  const restTokens = rawTokens
    .filter((t) => !(road && road[0].includes(t)) && t !== jibunToken && t.replace(/번지$/, "") !== jibunToken)
    .map(normalize)
    .filter(Boolean);

  const hits: IndexHit[] = [];
  for (const row of rows) {
    const name = normalize(row[1]);
    const region = regionOf(row[0], row[2]);
    if (!region) continue;
    const place = normalize(`${region.sido}${shortSido(region.sido)}${region.sigungu}${row[2]}`);
    let score = 0;

    // 1) 도로명주소
    const rowRoad = row[6] ? normalize(row[6].replace(/\s\d.*$/, "")) : "";
    if (road && rowRoad && rowRoad === roadKey && restTokens.every((t) => place.includes(t) || name.includes(t))) {
      const rowNo = row[6]!.split(" ").pop();
      if (!roadNo) score = 70;
      else if (rowNo === roadNo) score = 110;
      else if (rowNo?.split("-")[0] === roadNo.split("-")[0]) score = 100;
    }
    // 2) 지번 ("방화동 875")
    if (!score && jibunToken && row[7] && (row[7] === jibunToken || row[7].split("-")[0] === jibunToken)) {
      const others = restTokens;
      if (others.length && others.every((t) => place.includes(t) || name.includes(t)) && others.some((t) => normalize(row[2]).includes(t))) {
        score = row[7] === jibunToken ? 105 : 95;
      }
    }
    // 3) 단지명
    if (!score) {
      if (name === whole) score = 100;
      else if (name.startsWith(whole)) score = 80;
      else if (name.includes(whole)) score = 60;
      else if (tokens.every((t) => name.includes(t))) score = 50;
      else if (useStem && name.includes(stem)) score = 40;
      else {
        const hay = place + name;
        if (tokens.every((t) => hay.includes(t)) && tokens.some((t) => name.includes(t))) score = 30;
        else if (useStem && tokens.length > 1) {
          const ts = tokens.map(stemOf);
          if (ts.every((t) => hay.includes(t)) && ts.some((t) => t.length >= 3 && name.includes(t))) score = 25;
        }
      }
    }
    if (score > 0) hits.push({ row, region, score: score + Math.min(9, Math.log2(1 + row[4])) });
  }
  hits.sort((a, b) => b.score - a.score || a.row[1].localeCompare(b.row[1]));
  return { hits: hits.slice(0, limit), total: hits.length };
}

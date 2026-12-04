import { shortSido, type RegionEntry } from "./regions";

/** 전국 단지 목록 한 줄: [id, 단지명, 법정동, 준공연도, 최근12개월 매매건수, 마지막 거래일] */
export type IndexRow = [string, string, string, number | null, number, string | null];

export const normalize = (s: string) => s.replace(/[^0-9a-zA-Z가-힣]/g, "").toLowerCase();

export interface IndexHit {
  row: IndexRow;
  region: RegionEntry;
  score: number;
}

/**
 * 단지명 검색 (부분 일치).
 * - 입력한 단어가 모두 "시도·시군구·법정동·단지명" 안에 들어 있으면 결과에 포함
 *   예) "헬리오시티", "잠실 엘스", "서초 래미안", "래미안 원베일리", "아현동 푸르지오"
 * - 정렬: 단지명 완전 일치 > 단지명이 검색어로 시작 > 단지명에 검색어 포함 > 단어가 모두 단지명에 > 지역과 섞여 일치, 같으면 거래 많은 순
 */
export function searchIndex(query: string, rows: IndexRow[], regionOf: (lawdCd: string) => RegionEntry | undefined, limit = 60) {
  const tokens = query.split(/\s+/).map(normalize).filter(Boolean);
  if (tokens.length === 0) return { hits: [] as IndexHit[], total: 0 };
  const whole = tokens.join("");
  const hits: IndexHit[] = [];
  for (const row of rows) {
    const name = normalize(row[1]);
    const region = regionOf(row[0].slice(0, 5));
    if (!region) continue;
    let score = 0;
    if (name === whole) score = 100;
    else if (name.startsWith(whole)) score = 80;
    else if (name.includes(whole)) score = 60;
    else if (tokens.every((t) => name.includes(t))) score = 50;
    else {
      const hay = normalize(`${region.sido}${shortSido(region.sido)}${region.sigungu}${row[2]}${row[1]}`);
      if (tokens.every((t) => hay.includes(t)) && tokens.some((t) => name.includes(t))) score = 30;
    }
    if (score > 0) hits.push({ row, region, score: score + Math.min(9, Math.log2(1 + row[4])) });
  }
  hits.sort((a, b) => b.score - a.score || a.row[1].localeCompare(b.row[1]));
  return { hits: hits.slice(0, limit), total: hits.length };
}

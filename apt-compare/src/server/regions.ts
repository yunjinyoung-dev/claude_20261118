import "server-only";
import data from "@/data/regions.json";
import { regionsForComplex } from "@/domain/legacy-regions";
import type { RegionEntry } from "@/domain/regions";

/** 법정동코드 전체자료로 만든 시군구 목록 (scripts/build-regions.mjs, 2026년 7월 인천 개편 반영) */
export const REGIONS = data as RegionEntry[];

const byCode = new Map(REGIONS.map((r) => [r.lawdCd, r]));
export const regionByCode = (lawdCd: string) => byCode.get(lawdCd);

/** 단지의 지금 시군구 후보 (구 개편 전 코드로 된 단지 ID는 법정동으로 찾음) */
export const regionCandidates = (id: string, umdNm?: string) => regionsForComplex(id, regionByCode, umdNm);
export const regionOfComplex = (id: string, umdNm?: string) => regionCandidates(id, umdNm)[0];

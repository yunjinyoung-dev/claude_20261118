import "server-only";
import data from "@/data/regions.json";
import type { RegionEntry } from "@/domain/regions";

/** 법정동코드 전체자료로 만든 시군구 목록 (scripts/build-regions.mjs) */
export const REGIONS = data as RegionEntry[];

export const regionByCode = (lawdCd: string) => REGIONS.find((r) => r.lawdCd === lawdCd);

import { areaKeyOf } from "@/domain/area";
import type { RentRow, TradeRow } from "./types";

/**
 * 공공데이터 실거래 응답 파싱 (XML 기본, JSON도 허용).
 * 응답 필드(2024년 개편 영문 태그):
 *  매매: aptSeq, aptNm, umdNm, jibun, roadNm, buildYear, excluUseAr, floor, aptDong,
 *        dealYear, dealMonth, dealDay, dealAmount("82,500"), dealingGbn, cdealType("O"=해제), cdealDay("24.10.05")
 *  전월세: (aptSeq가 없을 수 있음) aptNm, umdNm, jibun, buildYear, excluUseAr, floor,
 *        dealYear, dealMonth, dealDay, deposit("30,000"), monthlyRent("0"), contractType, contractTerm
 */
export type RawItem = Record<string, string | undefined>;

export interface ParsedResponse {
  items: RawItem[];
  totalCount: number;
  /** 정상이면 null, 아니면 [코드, 메시지] */
  error: [string, string] | null;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const decode = (s: string) =>
  s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&(#\d+|amp|lt|gt|quot|apos);/g, (_, e: string) =>
      e.startsWith("#") ? String.fromCharCode(Number(e.slice(1))) : ENTITIES[e],
    )
    .trim();

function tag(xml: string, name: string): string | undefined {
  const m = xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`));
  return m ? decode(m[1]) : undefined;
}

export function parseResponse(text: string): ParsedResponse {
  const body = text.trim();
  if (body.startsWith("{")) {
    const j = JSON.parse(body);
    const header = j?.response?.header ?? {};
    if (header.resultCode !== "00" && header.resultCode !== "000") {
      return { items: [], totalCount: 0, error: [String(header.resultCode), String(header.resultMsg ?? "")] };
    }
    let items = j?.response?.body?.items?.item ?? [];
    if (!Array.isArray(items)) items = [items];
    const norm = (items as Record<string, unknown>[]).map((it) =>
      Object.fromEntries(Object.entries(it).map(([k, v]) => [k, v == null ? undefined : String(v).trim()])),
    );
    return { items: norm, totalCount: Number(j?.response?.body?.totalCount ?? norm.length), error: null };
  }

  // 인증 실패 등 게이트웨이 오류 형식
  if (body.includes("<OpenAPI_ServiceResponse")) {
    return {
      items: [],
      totalCount: 0,
      error: [tag(body, "returnReasonCode") ?? "?", tag(body, "returnAuthMsg") ?? tag(body, "errMsg") ?? "오류"],
    };
  }
  const code = tag(body, "resultCode");
  if (code !== "00" && code !== "000") {
    return { items: [], totalCount: 0, error: [code ?? "?", tag(body, "resultMsg") ?? body.slice(0, 200)] };
  }
  const items: RawItem[] = [];
  for (const m of body.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
    const it: RawItem = {};
    for (const f of m[1].matchAll(/<(\w+)>([\s\S]*?)<\/\1>/g)) it[f[1]] = decode(f[2]);
    items.push(it);
  }
  return { items, totalCount: Number(tag(body, "totalCount") ?? items.length), error: null };
}

const num = (s: string | undefined) => {
  if (s == null || s.trim() === "") return undefined;
  const n = Number(s.replace(/[,\s]/g, ""));
  return Number.isFinite(n) ? n : undefined;
};
const str = (s: string | undefined) => (s && s.trim() ? s.trim() : undefined);
const pad = (n: number | undefined) => String(n ?? 1).padStart(2, "0");

/** 해제일 "24.10.05" → "2024-10-05" */
function parseShortDate(s: string | undefined): string | undefined {
  const m = s?.match(/^(\d{2})\.(\d{2})\.(\d{2})$/);
  return m ? `20${m[1]}-${m[2]}-${m[3]}` : undefined;
}

/** 단순 문자열 해시 (aptSeq가 없을 때 대체 ID용) */
function hash(s: string): string {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
}

export const normalizeName = (s: string) => s.replace(/[\s()·.\-]/g, "").toLowerCase();
export const normalizeJibun = (s: string | undefined) => (s ?? "").replace(/\s/g, "");

function common(it: RawItem, lawdCd: string) {
  const aptNm = str(it.aptNm) ?? "(단지명 없음)";
  const umdNm = str(it.umdNm) ?? "";
  const jibun = str(it.jibun);
  const exclusiveArea = num(it.excluUseAr) ?? 0;
  const complexId =
    str(it.aptSeq) ?? `${lawdCd}-x${hash(`${umdNm}|${normalizeJibun(jibun)}|${normalizeName(aptNm)}`)}`;
  return {
    complexId,
    date: `${it.dealYear}-${pad(num(it.dealMonth))}-${pad(num(it.dealDay))}`,
    exclusiveArea,
    areaKey: areaKeyOf(exclusiveArea),
    floor: num(it.floor) ?? 0,
    dong: str(it.aptDong),
    aptNm,
    umdNm,
    umdCd: str(it.umdCd),
    jibun,
    roadNm: roadWithNumber(it),
    buildYear: num(it.buildYear),
  };
}

/** 도로명 + 건물번호: "방화대로45길" + 00032 → "방화대로45길 32" */
function roadWithNumber(it: RawItem): string | undefined {
  const road = str(it.roadNm);
  if (!road) return undefined;
  const bon = num(it.roadNmBonbun);
  const bu = num(it.roadNmBubun);
  return bon ? `${road} ${bon}${bu ? `-${bu}` : ""}` : road;
}

export function toTradeRow(it: RawItem, lawdCd: string): TradeRow | null {
  const price = num(it.dealAmount);
  if (!price || !it.dealYear) return null;
  const dealing = str(it.dealingGbn);
  return {
    ...common(it, lawdCd),
    kind: "trade",
    price,
    dealingType: dealing === "직거래" || dealing === "중개거래" ? dealing : undefined,
    canceled: str(it.cdealType) === "O",
    canceledDate: parseShortDate(str(it.cdealDay)),
  };
}

export function toRentRow(it: RawItem, lawdCd: string): RentRow | null {
  const deposit = num(it.deposit);
  if (deposit == null || !it.dealYear) return null;
  const monthlyRent = num(it.monthlyRent) ?? 0;
  const ct = str(it.contractType);
  return {
    ...common(it, lawdCd),
    kind: monthlyRent > 0 ? "monthly" : "jeonse",
    deposit,
    monthlyRent,
    contractType: ct === "신규" || ct === "갱신" ? ct : undefined,
    contractTerm: str(it.contractTerm),
  };
}

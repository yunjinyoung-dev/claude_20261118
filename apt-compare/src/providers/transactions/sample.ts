import "server-only";
import { areaKeyOf } from "@/domain/area";
import { todayKST } from "@/domain/dates";
import type { YearMonth } from "@/domain/types";
import { regionByCode } from "@/server/regions";
import type { RentRow, TradeRow, TransactionProvider } from "./types";

/**
 * 공공데이터 키가 없을 때 화면을 확인하기 위한 예시 데이터.
 * 실제 거래가 아니며, 단지명 앞에 [예시]를 붙이고 화면 상단에 배너를 띄운다.
 * 같은 (시군구, 월)에는 항상 같은 결과가 나오도록 시드 고정 난수를 쓴다.
 */
function rng(seedStr: string) {
  let h = 1779033703 ^ seedStr.length;
  for (let i = 0; i < seedStr.length; i++) h = Math.imul(h ^ seedStr.charCodeAt(i), 3432918353);
  let a = h >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SampleComplex {
  seq: string;
  name: string;
  umdNm: string;
  jibun: string;
  buildYear: number;
  maxFloor: number;
  areas: number[];
  /** ㎡당 기준가(만원) */
  basePerSqm: number;
  activity: number;
}

const NAMES = ["힐스", "파크", "센트럴", "리버뷰", "푸른마을", "그린타운"];

function complexesFor(lawdCd: string): SampleComplex[] {
  const region = regionByCode(lawdCd);
  if (!region) return [];
  const r = rng(`complex:${lawdCd}`);
  const regionBase =
    region.sido === "서울특별시" ? 1300 : /경기|인천/.test(region.sido) ? 650 : /광역시|세종/.test(region.sido) ? 480 : 320;
  const dongs = region.dongs.length ? region.dongs : [region.sigungu];
  return NAMES.map((n, i) => {
    const umdNm = dongs[Math.floor(r() * dongs.length)];
    const buildYear = 1990 + Math.floor(r() * 33);
    const allAreas = [49.94, 59.98, 74.95, 84.97, 101.9, 114.8];
    const start = Math.floor(r() * 2);
    return {
      seq: `${lawdCd}-S${i + 1}`,
      name: `[예시] ${umdNm.replace(/\d*(동|읍|면|가)?\d*가?$/, "")}${n}`,
      umdNm,
      jibun: `${100 + Math.floor(r() * 800)}`,
      buildYear,
      maxFloor: 12 + Math.floor(r() * 25),
      areas: allAreas.slice(start, start + 3 + Math.floor(r() * 2)),
      basePerSqm: regionBase * (0.7 + r() * 0.7) * (1 + (buildYear - 2005) * 0.012),
      activity: 0.5 + r() * 1.5,
    };
  });
}

/** 2021 상승 → 2022 하락 → 이후 완만한 회복을 흉내 낸 가격 지수 */
function priceIndex(ym: YearMonth): number {
  const t = (Number(ym.slice(0, 4)) - 2020) * 12 + Number(ym.slice(4, 6)) - 1; // 2020-01 = 0
  if (t <= 21) return 1 + t * 0.012; // ~2021-10 고점
  if (t <= 36) return 1.252 - (t - 21) * 0.017; // ~2023-01 저점
  return 0.997 + (t - 36) * 0.0045;
}

function poisson(r: () => number, lambda: number) {
  let k = 0;
  let p = Math.exp(-lambda);
  let s = p;
  const u = r();
  while (u > s && k < 20) {
    k++;
    p *= lambda / k;
    s += p;
  }
  return k;
}

export class SampleTransactionProvider implements TransactionProvider {
  readonly name = "sample" as const;

  async getTrades(lawdCd: string, ym: YearMonth): Promise<TradeRow[]> {
    const rows: TradeRow[] = [];
    for (const c of complexesFor(lawdCd)) {
      const r = rng(`trade:${c.seq}:${ym}`);
      for (const area of c.areas) {
        const n = poisson(r, c.activity * (area < 90 ? 1.2 : 0.5));
        for (let k = 0; k < n; k++) {
          const floor = 1 + Math.floor(r() * c.maxFloor);
          const floorAdj = floor <= 3 ? 0.93 : floor > c.maxFloor * 0.66 ? 1.04 : 1;
          const price = Math.round((c.basePerSqm * area * priceIndex(ym) * floorAdj * (0.95 + r() * 0.1)) / 100) * 100;
          rows.push(this.base(c, ym, r, area, floor, { kind: "trade", price, canceled: r() < 0.04, dealingType: r() < 0.1 ? "직거래" : "중개거래" }));
        }
      }
    }
    return rows;
  }

  async getRents(lawdCd: string, ym: YearMonth): Promise<RentRow[]> {
    const rows: RentRow[] = [];
    for (const c of complexesFor(lawdCd)) {
      const r = rng(`rent:${c.seq}:${ym}`);
      for (const area of c.areas) {
        const n = poisson(r, c.activity * 1.6);
        for (let k = 0; k < n; k++) {
          const floor = 1 + Math.floor(r() * c.maxFloor);
          const jeonse = Math.round((c.basePerSqm * area * priceIndex(ym) * (0.5 + r() * 0.12)) / 500) * 500;
          const monthly = r() < 0.35;
          rows.push(
            this.base(c, ym, r, area, floor, {
              kind: monthly ? "monthly" : "jeonse",
              deposit: monthly ? Math.round(jeonse * 0.3 / 500) * 500 : jeonse,
              monthlyRent: monthly ? Math.round((jeonse * 0.7 * 0.045) / 12 / 5) * 5 : 0,
              contractType: r() < 0.4 ? "갱신" : "신규",
            }),
          );
        }
      }
    }
    return rows;
  }

  private base<T extends object>(c: SampleComplex, ym: YearMonth, r: () => number, area: number, floor: number, extra: T) {
    const today = todayKST();
    // 이번 달이면 오늘 이후 날짜가 나오지 않게
    const maxDay = today.slice(0, 7) === `${ym.slice(0, 4)}-${ym.slice(4, 6)}` ? Number(today.slice(8, 10)) : 28;
    const day = 1 + Math.floor(r() * maxDay);
    return {
      complexId: c.seq,
      date: `${ym.slice(0, 4)}-${ym.slice(4, 6)}-${String(day).padStart(2, "0")}`,
      exclusiveArea: area,
      areaKey: areaKeyOf(area),
      floor,
      aptNm: c.name,
      umdNm: c.umdNm,
      jibun: c.jibun,
      buildYear: c.buildYear,
      ...extra,
    };
  }
}

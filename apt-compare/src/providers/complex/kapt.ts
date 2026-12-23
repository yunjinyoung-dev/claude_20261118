import "server-only";
import type { BuildingRatios, ComplexInfo } from "@/domain/api";
import {
  jibunFromKaptAddr,
  splitJibun,
  toBuildingRatios,
  toComplexExtra,
} from "@/domain/complex-extra";
import {
  addressHasJibun,
  matchKapt,
  rankKapt,
  type KaptListItem,
} from "@/domain/kapt-match";
import type { Complex } from "@/domain/types";
import { cached, createLimiter } from "@/server/cache";
import { parseResponse, type RawItem } from "@/providers/transactions/parse";

/**
 * 공동주택관리정보시스템(K-apt) 공공데이터로 세대수·동수 보강.
 *  1) 국토교통부_공동주택 단지 목록제공 서비스: 시군구 → 단지코드(kaptCode) 목록
 *  2) 국토교통부_공동주택 기본 정보제공 서비스: kaptCode → 세대수(kaptdaCnt)·동수·사용승인일
 * 두 서비스 모두 공공데이터포털에서 별도 활용신청이 필요하다 (실거래 키와 같은 키 사용).
 */
const BASE = "https://apis.data.go.kr/1613000";
const LIST_URL = `${BASE}/AptListService4/getSigunguAptList4`;
const BASIS_URL = `${BASE}/AptBasisInfoServiceV5/getAphusBassInfoV5`;
const DETAIL_URL = `${BASE}/AptBasisInfoServiceV5/getAphusDtlInfoV5`;
// 국토교통부_건축HUB_건축물대장정보 서비스 (별도 활용신청 필요): 용적률·건폐율
const LEDGER_BASE = `${BASE}/BldRgstHubService`;
const limit = createLimiter(3);
const DAY = 24 * 3600;

class KaptError extends Error {
  constructor(
    message: string,
    readonly code: "auth" | "upstream",
  ) {
    super(message);
  }
}

/** 기본정보 응답은 body.item 하나만 오기도 해서 따로 처리 */
function parseAny(text: string): { items: RawItem[]; totalCount: number } {
  const body = text.trim();
  if (body.startsWith("{")) {
    const j = JSON.parse(body);
    const gw = j?.OpenAPI_ServiceResponse?.cmmMsgHeader;
    if (gw)
      throw toError(
        String(gw.returnReasonCode),
        String(gw.returnAuthMsg ?? gw.errMsg),
      );
    const header = j?.response?.header ?? {};
    if (
      header.resultCode &&
      header.resultCode !== "00" &&
      header.resultCode !== "000"
    )
      throw toError(String(header.resultCode), String(header.resultMsg));
    const b = j?.response?.body ?? {};
    let items = b.items?.item ?? b.items ?? b.item ?? [];
    if (!Array.isArray(items)) items = [items];
    const norm = (items as Record<string, unknown>[]).map((it) =>
      Object.fromEntries(
        Object.entries(it).map(([k, v]) => [
          k,
          v == null ? undefined : String(v).trim(),
        ]),
      ),
    );
    return { items: norm, totalCount: Number(b.totalCount ?? norm.length) };
  }
  const parsed = parseResponse(body);
  if (parsed.error) throw toError(...parsed.error);
  if (!parsed.items.length && body.includes("<item>") === false) {
    // <body><item>...</item></body> 가 아니라 필드가 바로 오는 형식
    const it: RawItem = {};
    for (const f of body.matchAll(
      /<(kapt\w+|doroJuso|hoCnt|bjdCode)>([\s\S]*?)<\/\1>/g,
    ))
      it[f[1]] = f[2].trim();
    if (Object.keys(it).length) return { items: [it], totalCount: 1 };
  }
  return parsed;
}

function toError(code: string, msg: string) {
  if (
    ["20", "30", "31", "32"].includes(code) ||
    /SERVICE_KEY|NOT_REGISTERED/i.test(msg)
  ) {
    return new KaptError(
      `K-apt 단지정보 API 인증 실패(${code}: ${msg})`,
      "auth",
    );
  }
  return new KaptError(`K-apt 단지정보 API 오류(${code}: ${msg})`, "upstream");
}

/** dongHouseholds의 키: 산 여부-본번-부번 */
export const jibunKey = (jibun: string | undefined) => {
  const j = splitJibun(jibun);
  return j ? `${j.mountain ? "1" : "0"}-${j.bun}-${j.ji}` : null;
};

type LookupTarget = Pick<Complex, "name" | "umdNm" | "region" | "jibun">;
const n = (s?: string) =>
  s && Number.isFinite(Number(s)) && Number(s) > 0 ? Number(s) : undefined;

export class KaptComplexInfoProvider {
  readonly name = "kapt";
  private readonly key: string;
  private authFailedAt = 0;

  constructor(serviceKey: string) {
    this.key = serviceKey.includes("%")
      ? decodeURIComponent(serviceKey)
      : serviceKey;
  }

  /** 초당 요청 제한(23)·일시적 연결 실패(05 등)면 잠깐 쉬었다가 다시 */
  private async get(url: string, params: Record<string, string>, ttl: number) {
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.getOnce(url, params, ttl);
      } catch (e) {
        if (attempt > 3 || !/\((?:23|05|\?):|HTTP (?:429|5\d\d)/.test((e as Error).message)) throw e;
        await new Promise((r) => setTimeout(r, attempt * 700 + Math.random() * 300));
      }
    }
  }

  private async getOnce(url: string, params: Record<string, string>, ttl: number) {
    const u = new URL(url);
    u.search = new URLSearchParams({
      serviceKey: this.key,
      _type: "json",
      ...params,
    }).toString();
    const res = await limit(() =>
      fetch(u, {
        next: { revalidate: ttl },
        signal: AbortSignal.timeout(12000),
      }),
    );
    const text = await res.text();
    if (!res.ok && !/[<{]/.test(text.trim()[0] ?? ""))
      throw new KaptError(`K-apt HTTP ${res.status}`, "upstream");
    return parseAny(text);
  }

  /** 시군구 단지 목록 (7일 캐시) */
  private listSigungu(lawdCd: string): Promise<KaptListItem[]> {
    return cached(`kapt:list:${lawdCd}`, 7 * DAY, async () => {
      const out: KaptListItem[] = [];
      for (let page = 1; page <= 10; page++) {
        const { items, totalCount } = await this.get(
          LIST_URL,
          { sigunguCode: lawdCd, pageNo: String(page), numOfRows: "1000" },
          7 * DAY,
        );
        out.push(
          ...items
            .filter((i) => i.kaptCode && i.kaptName)
            .map((i) => ({
              kaptCode: i.kaptCode!,
              kaptName: i.kaptName!,
              bjdCode: i.bjdCode,
              as3: i.as3,
              as4: i.as4,
            })),
        );
        if (out.length >= totalCount || items.length === 0) break;
      }
      return out;
    });
  }

  private basis(kaptCode: string) {
    return cached(
      `kapt:basis:${kaptCode}`,
      30 * DAY,
      async () =>
        (await this.get(BASIS_URL, { kaptCode }, 30 * DAY)).items[0] ?? {},
    );
  }

  private detail(kaptCode: string) {
    return cached(
      `kapt:detail:${kaptCode}`,
      30 * DAY,
      async () =>
        (await this.get(DETAIL_URL, { kaptCode }, 30 * DAY)).items[0] ?? {},
    );
  }

  private ledgerAuthFailedAt = 0;

  /** 재건축 단지는 실거래 지번(현재)과 K-apt 주소 지번(옛 지번)이 다를 수 있어 차례로 시도 */
  async buildingRatiosAny(
    bjdCode: string | undefined,
    jibuns: (string | undefined)[],
  ): Promise<BuildingRatios> {
    let last: BuildingRatios = {
      status: "not_found",
      message: "지번을 알 수 없어 건축물대장을 찾지 못했어요.",
    };
    for (const j of [...new Set(jibuns.filter(Boolean))]) {
      last = await this.buildingRatios(bjdCode, j);
      if (last.status === "ok" || last.status === "unavailable") return last;
    }
    return last;
  }

  /** 건축물대장 용적률·건폐율 (30일 캐시). 법정동코드 10자리 + 지번 */
  async buildingRatios(
    bjdCode: string | undefined,
    jibun: string | undefined,
  ): Promise<BuildingRatios> {
    const j = splitJibun(jibun);
    if (!bjdCode || bjdCode.length !== 10 || !j)
      return {
        status: "not_found",
        message: "지번을 알 수 없어 건축물대장을 찾지 못했어요.",
      };
    if (Date.now() - this.ledgerAuthFailedAt < 10 * 60_000)
      return ledgerUnavailable;
    const params = {
      sigunguCd: bjdCode.slice(0, 5),
      bjdongCd: bjdCode.slice(5),
      platGbCd: j.mountain ? "1" : "0",
      bun: j.bun,
      ji: j.ji,
      numOfRows: "100",
      pageNo: "1",
    };
    try {
      return await cached(
        `ledger:${bjdCode}:${j.bun}-${j.ji}`,
        30 * DAY,
        async () => {
          // 건축HUB는 가끔 "서비스 연결실패(05)"를 내므로 한 번 더 시도
          const get = (op: string) =>
            this.get(`${LEDGER_BASE}/${op}`, params, 30 * DAY).catch((e) => {
              if (e instanceof KaptError && e.code === "auth") throw e;
              return this.get(`${LEDGER_BASE}/${op}`, params, 30 * DAY);
            });
          const recap = await get("getBrRecapTitleInfo");
          const titles = recap.items.length
            ? { items: [] }
            : await get("getBrTitleInfo");
          return toBuildingRatios(recap.items, titles.items);
        },
      );
    } catch (e) {
      if (e instanceof KaptError && e.code === "auth") {
        console.warn("[ledger] auth", e.message);
        this.ledgerAuthFailedAt = Date.now();
        return ledgerUnavailable;
      }
      console.warn("[ledger]", (e as Error).message);
      return { status: "error", message: "건축물대장을 불러오지 못했어요." };
    }
  }

  /** 같은 단지를 찾아 기본정보까지 받는다 */
  private async find(
    complex: LookupTarget,
  ): Promise<{ m: { item: KaptListItem; score: number }; b: RawItem } | null> {
    const list = await this.listSigungu(complex.region.lawdCd);
    // 1) 같은 동에서 이름이 비슷한 후보 3곳의 주소를 열어 실거래 지번과 같은 곳을 고른다 (가장 확실)
    if (complex.jibun) {
      const top = rankKapt(complex, list)
        .filter((c) => c.sameDong && c.score >= 20)
        .slice(0, 3);
      let failure = "";
      const infos = await Promise.all(
        top.map((c) =>
          this.basis(c.item.kaptCode).catch((e: Error) => {
            failure = `${c.item.kaptCode}: ${e.message}`;
            return undefined;
          }),
        ),
      );
      // 후보를 하나도 못 열었으면 '없음'이 아니라 조회 실패
      if (top.length && infos.every((x) => !x))
        throw new KaptError(`K-apt 기본정보 응답 없음 (${failure})`, "upstream");
      const i = infos.findIndex((info) =>
        addressHasJibun(info?.kaptAddr, complex.umdNm, complex.jibun),
      );
      if (i >= 0) return { m: { item: top[i].item, score: 100 }, b: infos[i]! };
    }
    // 2) 주소로 못 찾으면 이름만으로
    const m = matchKapt(complex, list);
    return m && { m, b: await this.basis(m.item.kaptCode) };
  }

  /** 한 법정동의 건축물대장 총괄표제부 → 지번별 세대수 (여러 동 단지). 키는 jibunKey */
  async dongHouseholds(bjdCode: string): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    for (let page = 1; ; page++) {
      const { items, totalCount } = await this.get(
        `${LEDGER_BASE}/getBrRecapTitleInfo`,
        {
          sigunguCd: bjdCode.slice(0, 5),
          bjdongCd: bjdCode.slice(5),
          numOfRows: "100",
          pageNo: String(page),
        },
        30 * DAY,
      );
      for (const it of items) {
        const hh = n(it.hhldCnt);
        const k = `${it.platGbCd === "1" ? "1" : "0"}-${(it.bun ?? "").padStart(4, "0")}-${(it.ji ?? "").padStart(4, "0")}`;
        if (hh) out.set(k, Math.max(out.get(k) ?? 0, hh));
      }
      if (page * 100 >= totalCount || !items.length) return out;
    }
  }

  /** 지번 하나의 세대수: 총괄표제부(recap=true일 때) → 없으면 표제부의 공동주택 합. 못 찾으면 0 */
  async jibunHouseholds(
    bjdCode: string,
    jibun: string | undefined,
    recap: boolean,
  ): Promise<number> {
    const j = splitJibun(jibun);
    if (!j) return 0;
    const params = {
      sigunguCd: bjdCode.slice(0, 5),
      bjdongCd: bjdCode.slice(5),
      platGbCd: j.mountain ? "1" : "0",
      bun: j.bun,
      ji: j.ji,
      numOfRows: "100",
      pageNo: "1",
    };
    if (recap) {
      const { items } = await this.get(`${LEDGER_BASE}/getBrRecapTitleInfo`, params, 30 * DAY);
      const hh = Math.max(0, ...items.map((it) => n(it.hhldCnt) ?? 0));
      if (hh) return hh;
    }
    const { items } = await this.get(`${LEDGER_BASE}/getBrTitleInfo`, params, 30 * DAY);
    return items
      .filter((it) =>
        /공동주택|아파트/.test(`${it.mainPurpsCdNm ?? ""}${it.etcPurps ?? ""}`),
      )
      .reduce((s, it) => s + (n(it.hhldCnt) ?? 0), 0);
  }

  /** 실패해도 던지지 않고 상태로 돌려준다 (상세 화면은 그대로 보여야 하므로) */
  async lookup(
    complex: LookupTarget,
  ): Promise<ComplexInfo> {
    if (Date.now() - this.authFailedAt < 10 * 60_000) return unavailableAuth;
    try {
      const found = await this.find(complex);
      if (!found)
        return {
          status: "not_matched",
          message: "공동주택 단지정보에서 같은 단지를 찾지 못했어요.",
        };
      const { m, b } = found;
      const households = n(b.kaptdaCnt) ?? n(b.hoCnt);
      if (!households)
        return {
          status: "not_matched",
          message: "단지정보에 세대수가 없어요.",
        };
      // 부가정보: 상세정보·건축물대장은 실패해도 세대수는 보여준다
      const [detail, building] = await Promise.all([
        this.detail(m.item.kaptCode).catch((e: Error) => {
          console.warn("[kapt] detail", e.message);
          return undefined;
        }),
        this.buildingRatiosAny(b.bjdCode ?? m.item.bjdCode, [
          complex.jibun,
          jibunFromKaptAddr(b.kaptAddr),
        ]),
      ]);
      const extra = { ...toComplexExtra(b, detail, households), building };
      return {
        status: "ok",
        source: "kapt",
        kaptCode: m.item.kaptCode,
        kaptName: b.kaptName ?? m.item.kaptName,
        households,
        dongCount: n(b.kaptDongCnt),
        useDate: b.kaptUsedate,
        matchScore: m.score,
        extra,
      };
    } catch (e) {
      if (e instanceof KaptError && e.code === "auth") {
        this.authFailedAt = Date.now();
        return unavailableAuth;
      }
      console.warn("[kapt]", (e as Error).message);
      return {
        status: "error",
        message: "단지정보(세대수)를 불러오지 못했어요.",
      };
    }
  }
}

const unavailableAuth: ComplexInfo = {
  status: "unavailable",
  message:
    "세대수 자동 조회는 공공데이터포털 「공동주택 단지 목록제공」·「공동주택 기본 정보제공」 서비스 활용신청 승인 후 동작합니다.",
};

const ledgerUnavailable: BuildingRatios = {
  status: "unavailable",
  message:
    "용적률·건폐율은 공공데이터포털 「국토교통부_건축HUB_건축물대장정보 서비스」 활용신청 승인 후 표시됩니다.",
};

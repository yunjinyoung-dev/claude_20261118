import "server-only";
import type { ComplexInfo } from "@/domain/api";
import { addressHasJibun, matchKapt, rankKapt, type KaptListItem } from "@/domain/kapt-match";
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
const limit = createLimiter(2);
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
    if (gw) throw toError(String(gw.returnReasonCode), String(gw.returnAuthMsg ?? gw.errMsg));
    const header = j?.response?.header ?? {};
    if (header.resultCode && header.resultCode !== "00" && header.resultCode !== "000") throw toError(String(header.resultCode), String(header.resultMsg));
    const b = j?.response?.body ?? {};
    let items = b.items?.item ?? b.items ?? b.item ?? [];
    if (!Array.isArray(items)) items = [items];
    const norm = (items as Record<string, unknown>[]).map((it) => Object.fromEntries(Object.entries(it).map(([k, v]) => [k, v == null ? undefined : String(v).trim()])));
    return { items: norm, totalCount: Number(b.totalCount ?? norm.length) };
  }
  const parsed = parseResponse(body);
  if (parsed.error) throw toError(...parsed.error);
  if (!parsed.items.length && body.includes("<item>") === false) {
    // <body><item>...</item></body> 가 아니라 필드가 바로 오는 형식
    const it: RawItem = {};
    for (const f of body.matchAll(/<(kapt\w+|doroJuso|hoCnt|bjdCode)>([\s\S]*?)<\/\1>/g)) it[f[1]] = f[2].trim();
    if (Object.keys(it).length) return { items: [it], totalCount: 1 };
  }
  return parsed;
}

function toError(code: string, msg: string) {
  if (["20", "30", "31", "32"].includes(code) || /SERVICE_KEY|NOT_REGISTERED/i.test(msg)) {
    return new KaptError(`K-apt 단지정보 API 인증 실패(${code}: ${msg})`, "auth");
  }
  return new KaptError(`K-apt 단지정보 API 오류(${code}: ${msg})`, "upstream");
}

export class KaptComplexInfoProvider {
  readonly name = "kapt";
  private readonly key: string;
  private authFailedAt = 0;

  constructor(serviceKey: string) {
    this.key = serviceKey.includes("%") ? decodeURIComponent(serviceKey) : serviceKey;
  }

  private async get(url: string, params: Record<string, string>, ttl: number) {
    const u = new URL(url);
    u.search = new URLSearchParams({ serviceKey: this.key, _type: "json", ...params }).toString();
    const res = await limit(() => fetch(u, { next: { revalidate: ttl }, signal: AbortSignal.timeout(12000) }));
    const text = await res.text();
    if (!res.ok && !/[<{]/.test(text.trim()[0] ?? "")) throw new KaptError(`K-apt HTTP ${res.status}`, "upstream");
    return parseAny(text);
  }

  /** 시군구 단지 목록 (7일 캐시) */
  private listSigungu(lawdCd: string): Promise<KaptListItem[]> {
    return cached(`kapt:list:${lawdCd}`, 7 * DAY, async () => {
      const out: KaptListItem[] = [];
      for (let page = 1; page <= 10; page++) {
        const { items, totalCount } = await this.get(LIST_URL, { sigunguCode: lawdCd, pageNo: String(page), numOfRows: "1000" }, 7 * DAY);
        out.push(...items.filter((i) => i.kaptCode && i.kaptName).map((i) => ({ kaptCode: i.kaptCode!, kaptName: i.kaptName!, bjdCode: i.bjdCode, as3: i.as3, as4: i.as4 })));
        if (out.length >= totalCount || items.length === 0) break;
      }
      return out;
    });
  }

  private basis(kaptCode: string) {
    return cached(`kapt:basis:${kaptCode}`, 30 * DAY, async () => (await this.get(BASIS_URL, { kaptCode }, 30 * DAY)).items[0] ?? {});
  }

  /** 실패해도 던지지 않고 상태로 돌려준다 (상세 화면은 그대로 보여야 하므로) */
  async lookup(complex: Pick<Complex, "name" | "umdNm" | "region" | "jibun">): Promise<ComplexInfo> {
    if (Date.now() - this.authFailedAt < 10 * 60_000) return unavailableAuth;
    try {
      const list = await this.listSigungu(complex.region.lawdCd);
      // 1) 같은 동에서 이름이 비슷한 후보 3곳의 주소를 열어 실거래 지번과 같은 곳을 고른다 (가장 확실)
      let m: { item: KaptListItem; score: number } | null = null;
      let b: RawItem | undefined;
      if (complex.jibun) {
        const top = rankKapt(complex, list).filter((c) => c.sameDong && c.score >= 20).slice(0, 3);
        const infos = await Promise.all(top.map((c) => this.basis(c.item.kaptCode).catch(() => undefined)));
        const i = infos.findIndex((info) => addressHasJibun(info?.kaptAddr, complex.umdNm, complex.jibun));
        if (i >= 0) {
          m = { item: top[i].item, score: 100 };
          b = infos[i];
        }
      }
      // 2) 주소로 못 찾으면 이름만으로
      m ??= matchKapt(complex, list);
      if (!m) return { status: "not_matched", message: "공동주택 단지정보에서 같은 단지를 찾지 못했어요." };
      b ??= await this.basis(m.item.kaptCode);
      const n = (s?: string) => (s && Number.isFinite(Number(s)) && Number(s) > 0 ? Number(s) : undefined);
      const households = n(b.kaptdaCnt) ?? n(b.hoCnt);
      if (!households) return { status: "not_matched", message: "단지정보에 세대수가 없어요." };
      return {
        status: "ok",
        source: "kapt",
        kaptCode: m.item.kaptCode,
        kaptName: b.kaptName ?? m.item.kaptName,
        households,
        dongCount: n(b.kaptDongCnt),
        useDate: b.kaptUsedate,
        matchScore: m.score,
      };
    } catch (e) {
      if (e instanceof KaptError && e.code === "auth") {
        this.authFailedAt = Date.now();
        return unavailableAuth;
      }
      console.warn("[kapt]", (e as Error).message);
      return { status: "error", message: "단지정보(세대수)를 불러오지 못했어요." };
    }
  }
}

const unavailableAuth: ComplexInfo = {
  status: "unavailable",
  message: "세대수 자동 조회는 공공데이터포털 「공동주택 단지 목록제공」·「공동주택 기본 정보제공」 서비스 활용신청 승인 후 동작합니다.",
};

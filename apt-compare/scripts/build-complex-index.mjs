// 전국 아파트 단지 목록 + 평형별 시세 만들기
//   → src/data/complex-index.json  (단지 검색용: 이름·주소·최근 거래)
//   → src/data/complex-market.json (조건 검색용: 법정동코드·평형별 12개월 중위가)
// 최근 12개월 동안 매매가 1건이라도 있었던 단지를 시군구별로 모은다 (국토부 매매 실거래가 상세 자료).
//
// 사용법: node scripts/build-complex-index.mjs
//   키: 환경변수 또는 .env.local 의 DATA_GO_KR_SERVICE_KEY
//   받은 달은 scripts/.cache/rtms/ 에 저장해 두고, 다시 돌리면 최근 2개월(신고가 계속 늘어나는 달)과
//   실패한 달만 새로 받는다. 처음 한 번은 시군구 약 255곳 × 12개월 ≈ 3,100회 (개발계정 일일 한도 1만 건 이내).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const readEnvKey = () => {
  if (process.env.DATA_GO_KR_SERVICE_KEY) return process.env.DATA_GO_KR_SERVICE_KEY;
  try {
    const m = readFileSync(new URL(".env.local", root), "utf8").match(/^DATA_GO_KR_SERVICE_KEY=(.+)$/m);
    return m?.[1].trim().replace(/^"|"$/g, "");
  } catch {
    return undefined;
  }
};
let KEY = readEnvKey();
if (!KEY) {
  console.error("DATA_GO_KR_SERVICE_KEY가 없습니다.");
  process.exit(1);
}
if (KEY.includes("%")) KEY = decodeURIComponent(KEY);

const ENDPOINT = "https://apis.data.go.kr/1613000/RTMSDataSvcAptTradeDev/getRTMSDataSvcAptTradeDev";
const regions = JSON.parse(readFileSync(new URL("src/data/regions.json", root), "utf8"));
const CACHE = new URL("scripts/.cache/rtms/", root);
mkdirSync(CACHE, { recursive: true });

// 최근 12개월 (KST)
const now = new Date(Date.now() + 9 * 3600_000);
const months = Array.from({ length: 12 }, (_, i) => {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}).reverse();
const fresh = new Set(months.slice(-2)); // 이번 달·지난달은 매번 새로

const tag = (xml, name) => xml.match(new RegExp(`<${name}>([\\s\\S]*?)</${name}>`))?.[1]?.trim();
const decode = (s) => s.replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").trim();

async function page(lawdCd, ym, pageNo) {
  const url = `${ENDPOINT}?${new URLSearchParams({ serviceKey: KEY, LAWD_CD: lawdCd, DEAL_YMD: ym, pageNo: String(pageNo), numOfRows: "1000" })}`;
  const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
  const text = await res.text();
  if (text.includes("<OpenAPI_ServiceResponse")) throw new Error(`${tag(text, "returnReasonCode")}: ${tag(text, "returnAuthMsg")}`);
  const code = tag(text, "resultCode");
  if (code !== "00" && code !== "000") throw new Error(`${code}: ${tag(text, "resultMsg") ?? text.slice(0, 100)}`);
  const items = [...text.matchAll(/<item>([\s\S]*?)<\/item>/g)].map((m) => {
    const it = {};
    for (const f of m[1].matchAll(/<(\w+)>([\s\S]*?)<\/\1>/g)) it[f[1]] = decode(f[2]);
    return it;
  });
  return { items, total: Number(tag(text, "totalCount") ?? items.length) };
}

async function monthItems(lawdCd, ym) {
  for (let attempt = 0; ; attempt++) {
    try {
      const first = await page(lawdCd, ym, 1);
      const pages = Math.ceil(first.total / 1000);
      const rest = [];
      for (let p = 2; p <= pages; p++) rest.push(...(await page(lawdCd, ym, p)).items);
      return [...first.items, ...rest];
    } catch (e) {
      if (/SERVICE_KEY|^2[02]:|^3\d:/.test(e.message) || attempt >= 5) throw e;
      // 23: 초당 요청 제한 → 점점 길게 쉬었다가 재시도
      await new Promise((r) => setTimeout(r, (e.message.startsWith("23:") ? 2000 : 1000) * (attempt + 1) + Math.random() * 500));
    }
  }
}

const hash = (s) => {
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0;
  return (h >>> 0).toString(36);
};
const norm = (s) => (s ?? "").replace(/[\s()·.\-]/g, "").toLowerCase();

/** 캐시에 저장하는 최소 행: [id, 단지명, 법정동, 법정동코드, 건축년도, 계약일, 가격, 전용면적, 해제여부, 도로명, 지번] */
const slim = (lawdCd, it) => {
  const name = it.aptNm?.trim();
  if (!name) return null;
  const id = it.aptSeq?.trim() || `${lawdCd}-x${hash(`${it.umdNm?.trim()}|${(it.jibun ?? "").replace(/\s/g, "")}|${norm(name)}`)}`;
  const date = `${it.dealYear}-${String(it.dealMonth).padStart(2, "0")}-${String(it.dealDay).padStart(2, "0")}`;
  const bon = Number(it.roadNmBonbun) || 0;
  const bu = Number(it.roadNmBubun) || 0;
  const road = it.roadNm?.trim() && bon ? `${it.roadNm.trim()} ${bon}${bu ? `-${bu}` : ""}` : "";
  return [
    id,
    name,
    it.umdNm?.trim() ?? "",
    it.umdCd?.trim() ?? "",
    Number(it.buildYear) || 0,
    date,
    Number(String(it.dealAmount ?? "").replace(/[,\s]/g, "")) || 0,
    Number(it.excluUseAr) || 0,
    it.cdealType?.trim() === "O" ? 1 : 0,
    road,
    it.jibun?.trim() ?? "",
  ];
};

const cacheFile = (lawdCd, ym) => new URL(`${lawdCd}-${ym}.json`, CACHE);

/* ───────────── 1) 받기 ───────────── */
const jobs = regions.flatMap((r) => months.map((ym) => ({ lawdCd: r.lawdCd, ym }))).filter(({ lawdCd, ym }) => fresh.has(ym) || !existsSync(cacheFile(lawdCd, ym)));
const CONCURRENCY = 4;
const failed = [];
let done = 0;
let fatal = null;
const total = jobs.length;

async function worker() {
  while (jobs.length && !fatal) {
    const { lawdCd, ym } = jobs.shift();
    try {
      const rows = (await monthItems(lawdCd, ym)).map((it) => slim(lawdCd, it)).filter(Boolean);
      writeFileSync(cacheFile(lawdCd, ym), JSON.stringify(rows));
    } catch (e) {
      if (/SERVICE_KEY|^2[02]:|^3\d:/.test(e.message)) fatal = e;
      failed.push(`${lawdCd}/${ym}: ${e.message}`);
    }
    if (++done % 100 === 0) console.log(`${done}/${total}건 받음`);
  }
}

console.log(`시군구 ${regions.length}곳 × ${months.length}개월 (${months[0]}~${months.at(-1)}) · 새로 받을 달 ${total}건`);
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
if (fatal) {
  console.error("중단:", fatal.message);
  process.exit(1);
}

/* ───────────── 2) 합치기 ───────────── */
const median = (a) => {
  const s = [...a].sort((x, y) => x - y);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : Math.round((s[m - 1] + s[m]) / 2);
};
const complexes = new Map();
for (const r of regions) {
  for (const ym of months) {
    const f = cacheFile(r.lawdCd, ym);
    if (!existsSync(f)) continue;
    for (const [id, name, umdNm, umdCd, buildYear, date, price, area, canceled, road, jibun] of JSON.parse(readFileSync(f, "utf8"))) {
      const c = complexes.get(id) ?? { id, name, umdNm, umdCd: "", buildYear, count: 0, last: "", road: "", jibun: "", areas: new Map() };
      if (!c.road && road) c.road = road;
      if (!c.jibun && jibun) c.jibun = jibun;
      if (!c.umdCd && umdCd) c.umdCd = umdCd;
      if (!c.buildYear && buildYear) c.buildYear = buildYear;
      if (!canceled && price > 0) {
        c.count++;
        if (date > c.last) {
          c.last = date;
          c.name = name; // 가장 최근 표기 사용
        }
        // 전용면적 1㎡ 단위로 묶기
        const key = Math.round(area);
        const a = c.areas.get(key) ?? { areas: [], prices: [], last: "", lastPrice: 0 };
        a.areas.push(area);
        a.prices.push(price);
        if (date >= a.last) {
          a.last = date;
          a.lastPrice = price;
        }
        c.areas.set(key, a);
      }
      complexes.set(id, c);
    }
  }
}

/** 붙어 있는 1㎡ 묶음은 한 평형으로 합친다 (84.4 / 84.9 → 84~85) */
function mergeAreas(map) {
  const keys = [...map.keys()].sort((a, b) => a - b);
  const groups = [];
  for (const k of keys) {
    const g = groups.at(-1);
    const v = map.get(k);
    if (g && k - g.maxKey <= 1) {
      g.areas.push(...v.areas);
      g.prices.push(...v.prices);
      if (v.last >= g.last) {
        g.last = v.last;
        g.lastPrice = v.lastPrice;
      }
      g.maxKey = k;
    } else groups.push({ ...v, areas: [...v.areas], prices: [...v.prices], maxKey: k });
  }
  // [전용면적 중위(소수 1자리), 12개월 중위가(만원), 거래 수, 최근 거래가, 최근 거래일]
  return groups.map((g) => [Math.round(median(g.areas.map((x) => x * 10))) / 10, median(g.prices), g.prices.length, g.lastPrice, g.last]);
}

const sorted = [...complexes.values()].sort((a, b) => a.id.localeCompare(b.id));
const items = sorted.map((c) => [c.id, c.name, c.umdNm, c.buildYear || null, c.count, c.last || null, c.road || null, c.jibun || null]);
const builtAt = new Date().toISOString();
writeFileSync(
  new URL(process.env.INDEX_OUT ?? "src/data/complex-index.json", root),
  JSON.stringify({ builtAt, months: [months[0], months.at(-1)], fields: ["id", "name", "umdNm", "buildYear", "tradeCount12m", "lastDealDate", "roadAddress", "jibun"], failed, items }),
);
writeFileSync(
  new URL(process.env.MARKET_OUT ?? "src/data/complex-market.json", root),
  JSON.stringify({
    builtAt,
    months: [months[0], months.at(-1)],
    fields: ["id", "umdCd", "areas: [전용㎡, 12개월 중위가, 거래수, 최근가, 최근일]"],
    items: sorted.filter((c) => c.areas.size).map((c) => [c.id, c.umdCd, mergeAreas(c.areas)]),
  }),
);
console.log(`완료: 단지 ${items.length}곳, 실패 ${failed.length}건`);
if (failed.length) console.log(failed.slice(0, 20).join("\n"));

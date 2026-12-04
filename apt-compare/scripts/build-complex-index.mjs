// 전국 아파트 단지 목록 만들기 → src/data/complex-index.json
// 최근 12개월 동안 매매가 1건이라도 있었던 단지를 시군구별로 모은다 (국토부 매매 실거래가 상세 자료).
// 사용법: node scripts/build-complex-index.mjs   (키: 환경변수 또는 .env.local 의 DATA_GO_KR_SERVICE_KEY)
//         node scripts/build-complex-index.mjs --retry-failed   (지난번 실패한 달만 다시 받아 합치기)
// 호출 수: 시군구 약 255곳 × 12개월 ≈ 3,100회 (+ 1,000건 넘는 달은 페이지 추가). 개발계정 일일 한도 1만 건 이내.
import { readFileSync, writeFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const readEnvKey = () => {
  if (process.env.DATA_GO_KR_SERVICE_KEY) return process.env.DATA_GO_KR_SERVICE_KEY;
  try {
    const m = readFileSync(new URL(".env.local", root), "utf8").match(/^DATA_GO_KR_SERVICE_KEY=(.+)$/m);
    return m?.[1].trim();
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

// 최근 12개월 (KST)
const now = new Date(Date.now() + 9 * 3600_000);
const months = Array.from({ length: 12 }, (_, i) => {
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - i, 1));
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
}).reverse();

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

const RETRY = process.argv.includes("--retry-failed");
const OUT = new URL(process.env.INDEX_OUT ?? "src/data/complex-index.json", root);
const complexes = new Map();
let jobs = regions.flatMap((r) => months.map((ym) => ({ lawdCd: r.lawdCd, ym })));
if (RETRY) {
  // 이전 결과에서 실패한 달만 다시 받아 기존 목록에 더한다 (실패한 달은 집계에 안 들어갔으므로 중복 없음)
  const prev = JSON.parse(readFileSync(OUT, "utf8"));
  for (const [id, name, umdNm, buildYear, count, last, road, jibun] of prev.items) complexes.set(id, { id, name, umdNm, buildYear: buildYear ?? 0, count, last: last ?? "", road: road ?? "", jibun: jibun ?? "" });
  jobs = prev.failed.map((f) => {
    const [lawdCd, ym] = f.split(":")[0].split("/");
    return { lawdCd, ym };
  });
  console.log(`실패했던 ${jobs.length}건만 다시 조회`);
}
const CONCURRENCY = RETRY ? 2 : 4;
const failed = [];
let done = 0;
let fatal = null;

async function worker() {
  while (jobs.length && !fatal) {
    const { lawdCd, ym } = jobs.shift();
    try {
      for (const it of await monthItems(lawdCd, ym)) {
        const name = it.aptNm?.trim();
        if (!name) continue;
        const id = it.aptSeq?.trim() || `${lawdCd}-x${hash(`${it.umdNm?.trim()}|${(it.jibun ?? "").replace(/\s/g, "")}|${norm(name)}`)}`;
        const date = `${it.dealYear}-${String(it.dealMonth).padStart(2, "0")}-${String(it.dealDay).padStart(2, "0")}`;
        const c = complexes.get(id) ?? { id, name, umdNm: it.umdNm?.trim() ?? "", buildYear: Number(it.buildYear) || 0, count: 0, last: "", road: "", jibun: "" };
        // 도로명주소 "방화대로45길 32" (본번-부번), 지번 "875"
        const bon = Number(it.roadNmBonbun) || 0;
        const bu = Number(it.roadNmBubun) || 0;
        if (!c.road && it.roadNm?.trim() && bon) c.road = `${it.roadNm.trim()} ${bon}${bu ? `-${bu}` : ""}`;
        if (!c.jibun && it.jibun?.trim()) c.jibun = it.jibun.trim();
        if (it.cdealType?.trim() !== "O") {
          c.count++;
          if (date > c.last) {
            c.last = date;
            c.name = name; // 가장 최근 표기 사용
          }
        }
        complexes.set(id, c);
      }
    } catch (e) {
      if (/SERVICE_KEY|^2[02]:|^3\d:/.test(e.message)) fatal = e;
      failed.push(`${lawdCd}/${ym}: ${e.message}`);
    }
    if (++done % 200 === 0) console.log(`${done}건 완료, 단지 ${complexes.size}곳`);
  }
}

console.log(`시군구 ${regions.length}곳 × ${months.length}개월 (${months[0]}~${months.at(-1)}) 조회 시작`);
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
if (fatal) {
  console.error("중단:", fatal.message);
  process.exit(1);
}

const items = [...complexes.values()]
  .sort((a, b) => a.id.localeCompare(b.id))
  .map((c) => [c.id, c.name, c.umdNm, c.buildYear || null, c.count, c.last || null, c.road || null, c.jibun || null]);
const out = {
  builtAt: new Date().toISOString(),
  months: [months[0], months.at(-1)],
  fields: ["id", "name", "umdNm", "buildYear", "tradeCount12m", "lastDealDate", "roadAddress", "jibun"],
  failed,
  items,
};
writeFileSync(OUT, JSON.stringify(out));
console.log(`완료: 단지 ${items.length}곳, 실패 ${failed.length}건`);
if (failed.length) console.log(failed.slice(0, 20).join("\n"));

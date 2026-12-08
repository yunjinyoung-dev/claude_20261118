// 단지별 세대수 → src/data/complex-households.json
// 건축물대장(국토교통부_건축HUB_건축물대장정보 서비스) 총괄표제부를 법정동 단위로 받아
// 단지 목록(complex-market.json의 법정동코드 + complex-index.json의 지번)과 지번으로 맞춘다.
// 동이 하나뿐인 단지는 총괄표제부가 없어 표제부(동별)에서 공동주택의 세대수를 쓴다.
//
// 사용법: node scripts/build-households.mjs   (먼저 build-complex-index.mjs 실행)
//   받은 법정동은 scripts/.cache/ledger/ 에 저장해 두고 다시 돌리면 건너뛴다 (일일 호출 한도 대비).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
let KEY = process.env.DATA_GO_KR_SERVICE_KEY;
if (!KEY) KEY = readFileSync(new URL(".env.local", root), "utf8").match(/^DATA_GO_KR_SERVICE_KEY=(.+)$/m)?.[1].trim().replace(/^"|"$/g, "");
if (!KEY) {
  console.error("DATA_GO_KR_SERVICE_KEY가 없습니다.");
  process.exit(1);
}
if (KEY.includes("%")) KEY = decodeURIComponent(KEY);

const BASE = "https://apis.data.go.kr/1613000/BldRgstHubService";
const CACHE = new URL("scripts/.cache/ledger/", root);
mkdirSync(CACHE, { recursive: true });

const index = JSON.parse(readFileSync(new URL("src/data/complex-index.json", root), "utf8"));
const market = JSON.parse(readFileSync(new URL("src/data/complex-market.json", root), "utf8"));
const umdOf = new Map(market.items.map(([id, umdCd]) => [id, umdCd]));

/** "601-8" → "0601-0008" */
const jibunKey = (j) => {
  const m = String(j ?? "").trim().match(/^(?:산\s*)?(\d{1,4})(?:-(\d{1,4}))?$/);
  return m ? `${m[1].padStart(4, "0")}-${(m[2] ?? "0").padStart(4, "0")}` : null;
};

async function getPage(op, params, pageNo) {
  const url = `${BASE}/${op}?${new URLSearchParams({ serviceKey: KEY, ...params, numOfRows: "100", pageNo: String(pageNo), _type: "json" })}`;
  for (let attempt = 0; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(30000) });
      const text = await res.text();
      const j = JSON.parse(text);
      const gw = j?.OpenAPI_ServiceResponse?.cmmMsgHeader;
      if (gw) throw new Error(`${gw.returnReasonCode}: ${gw.returnAuthMsg}`);
      const body = j.response.body;
      let items = body.items?.item ?? [];
      if (!Array.isArray(items)) items = [items];
      return { items, total: Number(body.totalCount ?? 0) };
    } catch (e) {
      if (/SERVICE_KEY|^2[02]:|^3\d:/.test(e.message) || attempt >= 4) throw e;
      await new Promise((r) => setTimeout(r, 1500 * (attempt + 1)));
    }
  }
}

/** 한 법정동의 총괄표제부 → 지번별 최대 세대수 (캐시) */
async function dongRecap(sigunguCd, bjdongCd) {
  const f = new URL(`${sigunguCd}-${bjdongCd}.json`, CACHE);
  if (existsSync(f)) return JSON.parse(readFileSync(f, "utf8"));
  const out = {};
  for (let p = 1; ; p++) {
    const { items, total } = await getPage("getBrRecapTitleInfo", { sigunguCd, bjdongCd }, p);
    for (const it of items) {
      const hh = Number(it.hhldCnt) || 0;
      if (hh <= 0) continue;
      const k = `${String(it.bun).padStart(4, "0")}-${String(it.ji).padStart(4, "0")}`;
      out[k] = Math.max(out[k] ?? 0, hh);
    }
    if (p * 100 >= total || items.length === 0) break;
  }
  writeFileSync(f, JSON.stringify(out));
  return out;
}

/** 총괄표제부가 없는 단지(동 1개): 그 지번의 표제부에서 공동주택 세대수 합 (캐시) */
async function singleTitle(sigunguCd, bjdongCd, k) {
  const f = new URL(`t-${sigunguCd}-${bjdongCd}-${k}.json`, CACHE);
  if (existsSync(f)) return JSON.parse(readFileSync(f, "utf8")).hh;
  const [bun, ji] = k.split("-");
  const { items } = await getPage("getBrTitleInfo", { sigunguCd, bjdongCd, platGbCd: "0", bun, ji }, 1);
  const hh = items.filter((it) => /공동주택|아파트/.test(`${it.mainPurpsCdNm ?? ""}${it.etcPurps ?? ""}`)).reduce((s, it) => s + (Number(it.hhldCnt) || 0), 0);
  writeFileSync(f, JSON.stringify({ hh }));
  return hh;
}

// 법정동별로 단지 묶기
const countOf = new Map(index.items.map((r) => [r[0], r[4]]));
const byDong = new Map();
for (const row of index.items) {
  const [id, , , , , , , jibun] = row;
  const umd = umdOf.get(id);
  const k = jibunKey(jibun);
  if (!umd || !k) continue;
  const dk = `${id.slice(0, 5)}-${umd}`;
  byDong.set(dk, [...(byDong.get(dk) ?? []), { id, k }]);
}

const dongs = [...byDong.entries()];
console.log(`법정동 ${dongs.length}곳, 단지 ${dongs.reduce((s, [, v]) => s + v.length, 0)}곳`);
const outFile = new URL("src/data/complex-households.json", root);
const result = existsSync(outFile) ? JSON.parse(readFileSync(outFile, "utf8")).items : {};
let fatal = null;
const failed = [];
const save = () => writeFileSync(outFile, JSON.stringify({ builtAt: new Date().toISOString(), items: result }));

/* 1) 법정동별 총괄표제부 (여러 동 단지) */
let done = 0;
const missing = [];
async function recapWorker() {
  while (dongs.length && !fatal) {
    const [dk, list] = dongs.shift();
    const [sgg, umd] = dk.split("-");
    try {
      const recap = await dongRecap(sgg, umd);
      for (const c of list) {
        if (recap[c.k]) result[c.id] = recap[c.k];
        else if (!result[c.id]) missing.push({ ...c, sgg, umd });
      }
    } catch (e) {
      if (/SERVICE_KEY|^2[02]:|^3\d:/.test(e.message)) fatal = e;
      failed.push(`${dk}: ${e.message}`);
    }
    if (++done % 200 === 0) {
      console.log(`법정동 ${done}곳 완료, 세대수 ${Object.keys(result).length}곳`);
      save();
    }
  }
}
await Promise.all(Array.from({ length: 4 }, recapWorker));

/* 2) 총괄표제부가 없는 단지: 지번별 표제부 — 거래 많은 단지부터, 하루 SINGLE_LIMIT건 (캐시는 세지 않음) */
let budget = Number(process.env.SINGLE_LIMIT ?? 3000);
missing.sort((a, b) => (countOf.get(b.id) ?? 0) - (countOf.get(a.id) ?? 0));
console.log(`총괄표제부에 없는 단지 ${missing.length}곳 → 거래 많은 순으로 최대 ${budget}건 조회`);
async function singleWorker() {
  while (missing.length && !fatal) {
    const c = missing.shift();
    const cached = existsSync(new URL(`t-${c.sgg}-${c.umd}-${c.k}.json`, CACHE));
    if (!cached && budget-- <= 0) continue;
    try {
      const hh = await singleTitle(c.sgg, c.umd, c.k);
      if (hh) result[c.id] = hh;
    } catch (e) {
      if (/SERVICE_KEY|^2[02]:|^3\d:/.test(e.message)) fatal = e;
      failed.push(`${c.id}: ${e.message}`);
    }
  }
}
await Promise.all(Array.from({ length: 4 }, singleWorker));
save();
console.log(`완료: 세대수 ${Object.keys(result).length}곳 / ${index.items.length}곳, 실패 ${failed.length}건, 남은 미확인 ${Math.max(0, missing.length)}곳`);
if (fatal) console.error("중단:", fatal.message);
if (failed.length) console.log(failed.slice(0, 10).join("\n"));

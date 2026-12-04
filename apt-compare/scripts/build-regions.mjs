// 행정표준코드관리시스템 "법정동코드 전체자료"(탭 구분 txt, UTF-8) → src/data/regions.json
// 사용법: node scripts/build-regions.mjs <법정동코드_전체자료.txt>
// 결과: 실거래가 API 조회 단위인 시군구(5자리) 목록 + 각 시군구의 법정동(읍면동) 이름
import { readFileSync, writeFileSync } from "node:fs";

const src = process.argv[2];
if (!src) {
  console.error("사용법: node scripts/build-regions.mjs <법정동코드 전체자료 txt>");
  process.exit(1);
}

const rows = readFileSync(src, "utf8")
  .split(/\r?\n/)
  .slice(1)
  .map((l) => l.split("\t"))
  .filter((c) => c.length >= 3 && c[2].trim() === "존재")
  .map(([code, name]) => ({ code: code.trim(), name: name.trim().replace(/\s+/g, " ") }));

const sigunguNames = new Map(); // 5자리 → "서울특별시 마포구"
const dongsBy = new Map(); // 5자리 → Set(동 이름)
for (const { code, name } of rows) {
  const l5 = code.slice(0, 5);
  if (code.slice(5) === "00000") {
    if (code.slice(2, 5) !== "000") sigunguNames.set(l5, name);
    continue;
  }
  // 읍면동 단위(리는 제외: 마지막 2자리가 00인 것만)
  if (code.slice(8) !== "00") continue;
  const parts = name.split(" ");
  const dong = parts[parts.length - 1];
  if (!dongsBy.has(l5)) dongsBy.set(l5, new Set());
  dongsBy.get(l5).add(dong);
}

const regions = [];
for (const [lawdCd, full] of [...sigunguNames].sort()) {
  const dongs = dongsBy.get(lawdCd);
  // 하위 구가 있는 시(예: 수원시 41110)는 자체 법정동이 없으므로 제외 → 구 단위(41111...)만 남는다
  if (!dongs || dongs.size === 0) continue;
  const [sido, ...rest] = full.split(" ");
  regions.push({ lawdCd, sido, sigungu: rest.join(" ") || sido, dongs: [...dongs].sort() });
}

writeFileSync(new URL("../src/data/regions.json", import.meta.url), JSON.stringify(regions));
console.log(`시군구 ${regions.length}개, 법정동 ${regions.reduce((a, r) => a + r.dongs.length, 0)}개`);

/*
 * 폴라리스/엑셀 가계부(.xlsx) → 거래 목록
 *
 * 사용하는 시트: 이름이 월(YYYYMM)인 시트만. 예) 202406, 202404~202405
 * 그 밖의 시트(결산, 고정비용, 2026교재교구, Sheet1 …)는 읽지 않습니다.
 *
 * 월 시트 열 구성 (엑셀 원본과 동일)
 *   B 기준일자(YYYYMMDD, 같은 날이면 비워 둠) · C 금액 · D 사유 · E 참고(고정|특수|입금|외식배달|우주|여행…) · F 메모
 *   G~K 열의 요약 수식은 읽지 않고, 같은 규칙으로 앱에서 다시 계산합니다.
 */
(function (global) {
  'use strict';

  const MONTH_SHEET = /^\s*(\d{4})(\d{2})\s*(?:~\s*(\d{4})(\d{2}))?\s*$/;

  // 참고(E열) → 분류. 오타·변형도 흡수합니다.
  const CAT_ALIAS = {
    '입금': '입금',
    '고정': '고정',
    '특수': '특수',
    '외식배달': '외식배달', '최식배달': '외식배달', '외식대발': '외식배달', '외식': '외식배달', '배달': '외식배달',
    '우주': '우주',
    '여행': '여행', '일본': '여행',
    '미분류': '미분류',
  };
  /** 지출 분류(쌓는 순서 고정). '일반' = 참고 칸이 비어 있는 생활 변동비 */
  const SPEND_CATS = ['고정', '일반', '외식배달', '우주', '특수', '여행', '미분류']; // 미분류 = 캡처에서 분류가 애매했던 것

  const pad = (n) => String(n).padStart(2, '0');
  const ym = (y, m) => `${y}-${pad(m)}`;

  function cellVal(row, i) {
    const c = row && row[i];
    return c ? c.v : null;
  }

  /** B열 값 → {y,m,d} | null. YYYYMMDD 숫자, 엑셀 날짜 일련번호, '2026-01-05' 문자열 지원 */
  function parseDate(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') {
      if (v > 19000000 && v < 21001231) return split8(String(Math.round(v)));
      if (v > 20000 && v < 80000) { // 엑셀 일련번호
        const dt = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
        return { y: dt.getUTCFullYear(), m: dt.getUTCMonth() + 1, d: dt.getUTCDate() };
      }
      // 202251130 같은 자릿수 오타 → 끝 2자리만 일자로 사용
      const s = String(Math.round(v));
      if (s.length >= 3) return { y: null, m: null, d: +s.slice(-2) };
      return null;
    }
    const s = String(v).trim();
    let m = /^(\d{4})[.\-/ ]?(\d{1,2})[.\-/ ]?(\d{1,2})/.exec(s);
    if (m) return { y: +m[1], m: +m[2], d: +m[3] };
    if (/^\d+$/.test(s)) return parseDate(Number(s));
    return null;
  }
  function split8(s) {
    return { y: +s.slice(0, 4), m: +s.slice(4, 6), d: +s.slice(6, 8) };
  }
  const lastDay = (y, m) => new Date(y, m, 0).getDate();

  function normCat(tag) {
    const t = (tag === null || tag === undefined ? '' : String(tag)).replace(/\s+/g, '');
    return CAT_ALIAS[t] || '일반';
  }

  /**
   * @param sheets  MiniXlsx.readXlsx 결과
   * @returns {{ tx: Array, sheetsUsed: string[], sheetsSkipped: string[], warnings: string[] }}
   */
  function parseWorkbook(sheets) {
    const tx = [];
    const used = [], skipped = [], warnings = [];

    for (const sh of sheets) {
      const mm = MONTH_SHEET.exec(sh.name);
      if (!mm) { skipped.push(sh.name); continue; }
      const sy = +mm[1], sm = +mm[2];
      const isRange = !!mm[3];
      const ey = isRange ? +mm[3] : sy, em = isRange ? +mm[4] : sm;
      if (sm < 1 || sm > 12 || em < 1 || em > 12) { skipped.push(sh.name); continue; }
      used.push(sh.name);

      // 머리글 행 찾기 (B열 '기준일자' 또는 C열 '금액')
      let start = 0;
      for (let r = 0; r < Math.min(sh.rows.length, 6); r++) {
        const b = String(cellVal(sh.rows[r], 1) ?? ''), c = String(cellVal(sh.rows[r], 2) ?? '');
        if (/일자|날짜/.test(b) || /금액/.test(c)) { start = r + 1; break; }
      }

      let cur = null; // 같은 날짜 칸이 비어 있으면 위의 날짜를 이어 씀
      let seq = 0;
      for (let r = start; r < sh.rows.length; r++) {
        const row = sh.rows[r];
        const rawDate = cellVal(row, 1);
        if (rawDate !== null && rawDate !== '') {
          const p = parseDate(rawDate);
          if (p) {
            let { y, m, d } = p;
            // 단일 월 시트인데 날짜의 연·월이 다르거나(오타) 비어 있으면 시트 월을 따름
            const inRange = y && m && (y * 12 + m) >= (sy * 12 + sm) && (y * 12 + m) <= (ey * 12 + em);
            if (!inRange) {
              if (y && m) warnings.push(`${sh.name} ${r + 1}행: 날짜 ${rawDate} → 시트 월(${sy}.${pad(sm)})로 보정`);
              y = sy; m = sm;
            }
            d = Math.min(Math.max(d || 1, 1), lastDay(y, m));
            cur = { y, m, d };
          }
        }
        const amt = cellVal(row, 2);
        if (typeof amt !== 'number' || !isFinite(amt) || amt === 0) continue;
        const date = cur || { y: sy, m: sm, d: 1 };
        const desc = String(cellVal(row, 3) ?? '').trim();
        const tagRaw = cellVal(row, 4);
        const tag = tagRaw === null ? '' : String(tagRaw).trim();
        const cat = normCat(tag);
        const f = cellVal(row, 5);
        const notes = [];
        if (cat === '일반' && tag && tag !== '?') notes.push(tag); // 분류로 못 쓰는 참고 내용은 메모로
        if (typeof f === 'string' && f.trim() && !/:\s*$/.test(f)) notes.push(f.trim());
        tx.push({
          id: `${sh.name}#${r + 1}`,
          sheet: sh.name,
          // 가계부 월: 단일 월 시트는 시트 이름 기준, 범위 시트는 날짜 기준
          month: isRange ? ym(date.y, date.m) : ym(sy, sm),
          date: `${date.y}-${pad(date.m)}-${pad(date.d)}`,
          amt: Math.round(amt),
          desc,
          tag,
          cat,
          memo: notes.join(' · '),
          order: seq++,
        });
      }
    }
    tx.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.order - b.order));
    return { tx, sheetsUsed: used, sheetsSkipped: skipped, warnings };
  }

  global.BudgetParse = { parseWorkbook, SPEND_CATS, normCat, MONTH_SHEET };
})(typeof window !== 'undefined' ? window : globalThis);

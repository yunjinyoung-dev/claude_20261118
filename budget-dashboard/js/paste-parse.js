/*
 * 붙여넣은 거래내역 글자 → 가계부 내역 (AI 없이, 무료)
 * 아이폰 사진 앱에서 캡처의 글자를 '모두 선택 → 복사'해 붙여 넣은 텍스트를 읽습니다.
 * - 토스 거래내역: 날짜 머리글('12월 14일 일요일', '오늘', '어제') 아래 [이름, -금액/+금액, 시각, 잔액]
 * - 카드 승인 문자: '… 13,500원 일시불 12/14 14:23 스타벅스 …'
 * 사유·참고는 여러 해 가계부에서 사유별로 가장 많이 쓴 참고를 따르고, 애매하면 '미분류'.
 */
(function (global) {
  'use strict';

  const AMT = /([+\-−–]?)\s*(\d{1,3}(?:,\d{3})+|\d+)\s*원/; // 금액 (부호 포함)
  // '끌레 5900', '마트 3,980' 처럼 이름 뒤에 숫자만 있는 줄 (원 없이)
  const NAME_NUM = /([+\-−–]?)(\d{1,3}(?:,\d{3})+|\d{2,})\s*$/;
  /** 줄에서 금액 찾기: '13,500원' 또는 이름 뒤 숫자 */
  function amountIn(line) {
    const m = AMT.exec(line);
    if (m) return m;
    const n = NAME_NUM.exec(line);
    if (!n) return null;
    const before = line.slice(0, n.index);
    if (!/[가-힣A-Za-z]/.test(before) || /\d\s*[월일시분]\s*$|:\s*$/.test(before)) return null; // 날짜·시각 숫자는 제외
    return n;
  }
  const AMT_LINE = /^([+\-−–]?)\s*(\d{1,3}(?:,\d{3})+|\d+)\s*원?$/;
  const TIME = /\b\d{1,2}:\d{2}\b/;
  const NOT_TX = /잔액|평소보다|누적|한도|포인트|적립|결제\s*예정|청구\s*예정|이용\s*가능|합계|총\s*(?:지출|수입)|이번\s*달|지난\s*달/;
  const STOP = /^(?:입·출금|입출금|투자|페이·기타|페이 · 기타|더보기|체크카드|신용카드|카드|이체|입금|출금|결제|송금|자동이체|전체|내역|검색|필터|최신순|과거순|월별|입출금|\d+건|[|·•\-—]+|일시불|할부|승인|취소|\[?web발신\]?)$/i;
  const EAT = /카페|커피|순대|한우|곱창|곱돌|식사|밥집|아이스|빙수|떡|설기|빵|베이커리|스타벅스|투썸|이디야|메가.?커피|빽다방|컴포즈|배달의민족|배민|요기요|쿠팡이츠|편의점|GS25|지에스25|CU|씨유|세븐일레븐|이마트24|식당|치킨|피자|버거|맥도날드|롯데리아|버거킹|베이커리|파리바게|뚜레쥬르|떡볶이|분식|국밥|김밥|초밥|스시|고기|갈비|족발|보쌈|반점|짜장|마라|쌀국수|레스토랑|주점|포차|호프|베이글|도넛|던킨|배스킨|설빙/i;
  const SELF = /^내\s|적금|저축|예금|파킹|모으기|토스뱅크\s*통장|비상금|청약/;

  const pad2 = (n) => String(n).padStart(2, '0');
  const iso = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
  const norm = (s) => String(s || '').toLowerCase()
    .replace(/\(주\)|㈜|주식회사|\(유\)|유한회사/g, '')
    .replace(/^(?:토스페이|네이버페이|카카오페이|페이코|삼성페이|애플페이|nh페이|kb페이)\s*/i, '')
    .replace(/[\s()[\]_.\-·,/]/g, '');

  /** 가계부 전체에서 사유 사전 만들기 */
  function buildDict(tx) {
    const by = new Map(); // 정규화 사유 → {desc, n, tags}
    const learned = new Map(); // 캡처 원문 → 확정 사유·참고
    for (const t of tx) {
      const d = String(t.desc || '').trim();
      if (!d) continue;
      const k = norm(d);
      if (!k) continue;
      let e = by.get(k);
      if (!e) by.set(k, (e = { desc: d, n: 0, tags: {} }));
      e.n++;
      const tag = t.cat === '일반' ? '' : t.cat;
      e.tags[tag] = (e.tags[tag] || 0) + 1;
      if (t.src === 'web' && t.raw) learned.set(norm(t.raw), { desc: d, tag });
    }
    for (const e of by.values()) {
      const top = Object.entries(e.tags).sort((a, b) => b[1] - a[1])[0];
      e.tag = top[0]; e.share = top[1] / e.n;
    }
    // 긴 사유부터 (원문 안에 들어 있는지 찾을 때 더 구체적인 것 우선). 너무 짧은 건 오탐이 많아 제외
    const keys = [...by.keys()].filter((k) => k.length >= 2).sort((a, b) => b.length - a.length || by.get(b).n - by.get(a).n);
    return { by, learned, keys };
  }

  /** 원문 이름 → {desc, tag, memo}
   *  ① 예전에 확정한 원문 → 그 사유·참고
   *  ② 같은 사유가 가계부에 있으면 그 사유 (참고는 60% 이상 같은 것만)
   *  ③ 사유 일부가 원문에 들어 있으면(쿠팡식재료 ⊃ 쿠팡) 이름은 그대로 두고 참고만 따옴
   *  ④ 업종 낱말(카페·식당·편의점…) → 외식배달,  ⑤ 그래도 모르면 미분류 */
  function classify(raw, sign, dict, transfers) {
    const k = norm(raw);
    const l = dict.learned.get(k);
    if (l) return { desc: l.desc, tag: l.tag, memo: '' };
    const clean = String(raw).replace(/\(주\)|㈜|주식회사/g, '').replace(/^(?:토스페이|네이버페이|카카오페이|페이코)\s*/, '')
      .replace(/\s+\S+점$/, '').replace(/\(\s*\)/g, '').trim() || raw; // 지점명 떼기
    // 많이 쓴 사유는 60% 이상, 한두 번 쓴 사유는 업종 낱말과 어긋나지 않을 때만
    const sure = (e) => e && e.share >= 0.6 && (e.n >= 3 || (e.share === 1 && !EAT.test(raw)));
    let e = dict.by.get(k) || dict.by.get(norm(clean));
    if (!e) { // 사진 인식이 한 글자 틀린 경우 ('그당이츠' → 쿠팡이츠): 같은 길이, 한 글자만 다른 자주 쓴 사유
      const kc = norm(clean);
      if (kc.length >= 3) {
        let best = null;
        for (const [kk, ee] of dict.by) {
          if (kk.length !== kc.length || ee.n < 3) continue;
          let diff = 0;
          for (let i = 0; i < kk.length && diff < 2; i++) if (kk[i] !== kc[i]) diff++;
          if (diff === 1 && (!best || ee.n > best.n)) best = ee;
        }
        if (best) e = best;
      }
    }
    let desc = e ? e.desc : clean;
    if (!e && k.length >= 2) {
      // 한국어 합성어는 뒤쪽이 중심말(김포편의점→편의점, 엄마택시→택시): 끝 → 앞 → 가운데(3자 이상) 순
      // 고정·입금·특수는 '엄마'(용돈)처럼 특정 지출 이름이라 부분 일치에 쓰지 않음 (엄마택시 ≠ 엄마)
      const ok = (key) => { const x = dict.by.get(key); return x.n >= 2 && key !== k && !['고정', '입금', '특수'].includes(x.tag); };
      const hit = dict.keys.find((key) => ok(key) && k.endsWith(key)) || dict.keys.find((key) => ok(key) && k.startsWith(key))
        || dict.keys.find((key) => ok(key) && key.length >= 3 && k.includes(key));
      if (hit) {
        e = dict.by.get(hit);
        // 회사·지점 꼬리만 붙은 이름(스타벅스코리아, GS25강남점)은 가계부 표기로
        if (k.startsWith(hit) && /^(?:코리아|korea|[가-힣a-z0-9]{0,6}점|몰|스토어|공식몰)$/.test(k.slice(hit.length))) desc = e.desc;
      }
    }
    if (sign === '+') return { desc, tag: '입금', memo: '' };
    if (/송금|충전|이체/.test(raw) && !dict.by.get(k)) return { desc: String(raw).trim(), tag: '미분류', memo: '이체·충전?' };
    if (sure(e)) return { desc, tag: e.tag, memo: '' };
    if (EAT.test(raw)) return { desc, tag: '외식배달', memo: '' };
    if (SELF.test(raw)) return { desc, tag: '미분류', memo: '본인 계좌 이체?' };
    if (/송금|충전|이체|출금/.test(raw)) return { desc: String(raw).trim(), tag: '미분류', memo: '이체·충전?' };
    if (transfers && /^[가-힣]{2,3}$/.test(String(raw).trim()) && !e) return { desc, tag: '미분류', memo: '사람 이름 이체?' };
    return { desc, tag: '미분류', memo: e ? `예전 참고가 갈림(${Object.entries(e.tags).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([t, n]) => `${t || '없음'} ${n}`).join(', ')})` : '' };
  }

  /** 줄에서 날짜 찾기 → Date | null */
  function dateOf(line, today) {
    let m;
    const mk = (y, mo, d) => {
      if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
      let dt = new Date(y, mo - 1, d);
      if (y === null || y === undefined) {
        dt = new Date(today.getFullYear(), mo - 1, d);
        if (dt > today) dt = new Date(today.getFullYear() - 1, mo - 1, d); // 연도 없으면 오늘 이전 가장 가까운 날
      }
      return dt;
    };
    if (/^오늘(?:\s|$)/.test(line)) return new Date(today);
    if (/^어제(?:\s|$)/.test(line)) { const d = new Date(today); d.setDate(d.getDate() - 1); return d; }
    if ((m = /(20\d{2})\s*[.\-/년]\s*(\d{1,2})\s*[.\-/월]\s*(\d{1,2})/.exec(line))) return mk(+m[1], +m[2], +m[3]);
    if ((m = /(\d{1,2})\s*월\s*(\d{1,2})\s*일/.exec(line))) return mk(null, +m[1], +m[2]);
    if ((m = /(?:^|\s)(\d{1,2})[./](\d{1,2})(?:\s|$|\(|[가-힣])/.exec(line)) && !AMT.test(line.slice(m.index, m.index + 8))) return mk(null, +m[1], +m[2]);
    return null;
  }

  const TOSS_DAY = /^(?:[^\d\s]{1,2}\s*){0,3}(\d{1,2})\s?일\s*(\S)요일/; // 앞 잡음('블 . 12일토요일') 허용 // 요일 글자는 잘못 읽혀도('길요일') 날짜 숫자로
  const WEEKDAY_ONLY = /(?:^|\s)([월화수목금토일])요일$/; // 사진 글자 인식이 '11일'을 놓친 경우 ('ne 금요일')
  const WD = '일월화수목금토';
  /** 사진 글자 인식(OCR)에서 흔한 실수 고치기: '원'→'&', 'ー38,930', 부호만 있고 '원'이 빠진 금액 */
  function ocrFix(line) {
    return line
      .replace(/[—―ー–](?=\d)/g, '-')
      .replace(/([+\-−])\s?(\d{1,2}) (\d{1,2}(?:,\d{3})+)(?=\s*원|\s*$)/g, (m, sg, a, b) => ((a + b.split(',')[0]).length <= 3 ? sg + a + b : m)) // '-1 4,466원'
      .replace(/(\d,)(\d{1,2}) (\d{1,2})(?=[^\d,]|$)/g, (m, a, b, c) => ((b + c).length === 3 ? a + b + c : m)) // '21,51 0원'
      .replace(/(\d{1,3}(?:,\d{3})+)\s*[&#%윈웬뭔퀀d](?=\s|$)/g, '$1원')
      .replace(/(\d)\s*[윈웬뭔퀀환](?=\s|$)/g, '$1원') // '500환'
      .replace(/(^|\s)([+\-−]\s*\d{1,3}(?:,\d{3})+)\s*$/, (m, a, b, i, all) => ((all.match(/[+\-−]?\d[\d,]*/g) || []).length >= 3 ? m : a + b + '원')); // 달력 합계 줄은 그대로
  }
  const realName = (x) => /[가-힣]{2}|[A-Z]{2}/.test(x); // '208 디', 'copes' 같은 로고 잡음은 이름이 아님 // '11일 금요일' (월은 위 '12월' 머리글)
  const MONTH_HEAD = /^[◀<\s]*(?:(20\d{2})년\s*)?(\d{1,2})월[▶>\s]*$/; // '12월', '2026년 12월'
  const LOGO = /^[a-z][a-z\s._\-|:;,]{1,20}$/; // 'coupang', 'eats' 같은 로고 글자
  const hasWord = (s) => /[가-힣A-Za-z]/.test(s);
  /** 이름 줄 다듬기: '쿠팡 | 쿠팡 와우 카드' → 쿠팡,  'MY 카드 캐시백 → 내 케이뱅크계좌' → 이름 + 메모 */
  function nameParts(t) {
    let name = String(t || '').replace(/\s*(?:->|=>|›)\s*/g, ' → ').replace(/\s[>=ㅎ~\-]\s(?=\S)/g, ' → ').trim(), memo = '';
    // 앞쪽 잡음 조각 ('9 . 쿠팡이츠', '?하 . 쿠팡이츠', 'ⓒ 쿠팡') 떼기: 숫자·기호뿐, 기호 섞인 한 글자, 짧은 소문자
    const junk = (w) => /^[^가-힣A-Za-z]+$/.test(w) || (/[^가-힣A-Za-z0-9]/.test(w) && (w.match(/[가-힣A-Za-z]/g) || []).length <= 1) || /^[a-z]{1,3}$/.test(w);
    const ws = name.split(' ');
    while (ws.length > 1 && junk(ws[0]) && /[가-힣A-Za-z]/.test(ws.slice(1).join(''))) ws.shift();
    name = ws.join(' ');
    // 사진 인식이 한 글자씩 띄운 것('내 신 한계좌' → 내 신한계좌). 따로 쓰는 한 글자 말은 그대로
    {
      const tk = name.split(' '), o = [];
      tk.forEach((w, i) => {
        const prevSingle = i && /^[가-힣]$/.test(tk[i - 1]) && !/[내후전및등외각총]/.test(tk[i - 1]) && /^[가-힣]/.test(w);
        if (prevSingle) o[o.length - 1] += w; else o.push(w);
      });
      name = o.join(' ');
    }
    // 토스: '가맹점 | 카드', '취소 | 가맹점 | 카드', '토스쇼핑 | 상품명 | 카드'
    let parts = name.split(/\s*\|\s*/).filter(Boolean);
    let voided = false;
    if (parts.length > 1 && /^취소$/.test(parts[0])) { voided = true; parts = parts.slice(1); }
    if (parts.length > 1) {
      name = parts[0];
      const rest = parts.slice(1);
      if (/→/.test(rest.join(' '))) memo = rest.join(' ');
      else if (rest.length >= 2) memo = rest.slice(0, -1).join(' · '); // 가운데(상품명), 끝(카드)은 버림
    } else name = parts[0] || '';
    const ar = name.split(/\s*→\s*/);
    if (ar.length > 1) { name = ar[0]; memo = '→ ' + ar.slice(1).join(' → '); }
    name = name.replace(/^내\s*(?=[가-힣A-Za-z]{1,10}(?:계좌|통장)$)/, ''); // 토스 '내 신한계좌 → …'의 '내'
    return { name: name.trim(), memo: memo.trim(), voided };
  }

  /**
   * text: 붙여넣은 글자, tx: 지금 가계부 내역(패턴용), today: Date, fallbackDate: 날짜 없는 줄에 쓸 날짜
   * 반환: { transactions: [{date, amount, desc, tag, memo, raw}], note }
   */
  function parseText(text, tx, today = new Date(), fallbackDate = null) {
    const dict = buildDict(tx || []);
    // 줄마다 원래 몇 번째 줄인지 기억 (사진 검증에서 캡처의 그 줄을 찾아 보여 주려고)
    const lines = [], lidx = [];
    String(text || '').replace(/\r/g, '').split('\n').forEach((s0, i) => { const v = ocrFix(s0.replace(/\s+/g, ' ').trim()); if (v) { lines.push(v); lidx.push(i); } });
    const signed = lines.some((l) => /(^|\s)[+\-−–]\s*(\d{1,3}(?:,\d{3})+|\d+)\s*원/.test(l));

    // 1) 줄 → 토큰 (날짜 머리글 / 금액 / 이름 후보), 잡음은 버림
    const toks = [];
    let curLi = -1;
    const push0 = toks.push.bind(toks);
    toks.push = (o) => push0(Object.assign(o, { li: curLi }));
    let calAt = -1; // 달력·탭 영역이 끝난 토큰 위치
    let month = null, year = null;
    for (let n = 0; n < lines.length; n++) {
      let line = lines[n];
      curLi = lidx[n];
      let m;
      if ((m = MONTH_HEAD.exec(line))) { month = +m[2]; year = m[1] ? +m[1] : null; continue; }
      if ((m = TOSS_DAY.exec(line))) {
        const mo = month || today.getMonth() + 1;
        let dt = new Date(year || today.getFullYear(), mo - 1, +m[1]);
        if (!year && dt > today) dt = new Date(dt.getFullYear() - 1, mo - 1, +m[1]);
        if (WD[dt.getDay()] === m[2] || WD.indexOf(m[2]) < 0) { toks.push({ k: 'date', d: dt }); continue; }
        toks.push({ k: 'date', d: null, wd: WD.indexOf(m[2]), mo, year }); continue; // 날짜 숫자를 잘못 읽음 → 요일로 맞춤
      }
      if ((m = /^(?:[^\d\s]{1,2}\s*){0,3}(\d{1,2})\s?일\s*(?:평소보다|$)/.exec(line))) { // '22일 평소보다 많이씀' (요일을 놓침)
        const mo = month || today.getMonth() + 1;
        let dt = new Date(year || today.getFullYear(), mo - 1, +m[1]);
        if (!year && dt > today) dt = new Date(dt.getFullYear() - 1, mo - 1, +m[1]);
        toks.push({ k: 'date', d: dt, guess: true }); continue; // 요일 없이 읽힌 날짜는 확인 표시
      }
      if (line.length <= 12 && (m = WEEKDAY_ONLY.exec(line)) && !/\d{1,3}(?:,\d{3})/.test(line)) {
        toks.push({ k: 'date', d: null, wd: WD.indexOf(m[1]), mo: month || today.getMonth() + 1, year }); continue;
      }
      if ((line.match(/[+\-−]?\d[\d,]*/g) || []).length >= 3 && !/[가-힣]{2}/.test(line) && !/\d\s*원/.test(line)) { calAt = toks.length; continue; } // 달력 숫자·일별 합계 줄
      const chk = /\[금액 확인\]/.test(line);
      if (chk) line = line.replace(/\s*\[금액 확인\]/, '');
      const d = dateOf(line, today);
      const am = amountIn(line);
      if (d && !am) { toks.push({ k: 'date', d }); continue; }
      if (am) {
        if (NOT_TX.test(line) && !am[1]) continue; // 잔액·누적
        if (signed && !/원/.test(am[0])) { if (hasWord(line) && /[가-힣]{2}/.test(line) && !STOP.test(line)) toks.push({ k: 'txt', t: line }); continue; } // 토스 화면 금액은 늘 '원'으로 끝남 → '이 50'은 잡음, '치약 175g' 같은 이름 줄은 이름으로
        const amount = +am[2].replace(/,/g, '');
        if (!amount) continue;
        const sign = am[1] ? (am[1] === '+' ? '+' : '-') : '';
        const clean = (x) => x.replace(TIME, '').replace(/\[?web발신\]?|승인|일시불|\d+개월|할부|체크|신용|\(\d{3,4}\)|\d{1,2}[./]\d{1,2}|누적.*$|잔액.*$/gi, '').replace(/[+\-−–]?\s*\d{1,3}(?:,\d{3})+원?/g, '').replace(/\(\s*\)/g, '').trim();
        const here = clean(line.slice(0, am.index)), after = clean(line.slice(am.index + am[0].length));
        const same = [here, after].find((x) => x && hasWord(x) && !STOP.test(x) && realName(x)) || '';
        toks.push({ k: 'amt', sign, amount, same, d, cancel: /취소/.test(line), chk });
        continue;
      }
      if (!hasWord(line) || LOGO.test(line) || STOP.test(line) || NOT_TX.test(line)) continue; // 달력 숫자·요일·탭·로고
      if (TIME.test(line) && line.replace(TIME, '').replace(/[|·•\s]/g, '').length <= 6) continue; // '14:23 | 체크카드'
      if (/^(?:[월화수목금토일]\s*){2,}$/.test(line)) continue;
      toks.push({ k: 'txt', t: line });
    }

    // 요일만 읽힌 날짜 머리글: 토스는 최근 날짜가 위 → 아래 날짜보다 뒤, 위 날짜보다 앞인 그 요일
    toks.forEach((t, i) => {
      if (t.k !== 'date' || t.d) return;
      const below = toks.slice(i + 1).find((x) => x.k === 'date' && x.d);
      const above = toks.slice(0, i).reverse().find((x) => x.k === 'date' && x.d);
      let d = null;
      if (below) { d = new Date(below.d); do d.setDate(d.getDate() + 1); while (d.getDay() !== t.wd); }
      else if (above) { d = new Date(above.d); do d.setDate(d.getDate() - 1); while (d.getDay() !== t.wd); }
      else {
        d = new Date(t.year || today.getFullYear(), t.mo, 0); // 그 달 말일부터 거꾸로
        if (d > today) d = new Date(today);
        while (d.getDay() !== t.wd) d.setDate(d.getDate() - 1);
      }
      t.d = d;
    });

    // 토스는 최근 날짜가 위: 위 날짜보다 늦은 날짜 머리글은 잘못 읽은 것('12일'→'22일') → 고쳐 보고, 안 되면 하루 전으로 + 날짜 확인
    if (signed) {
      let prev = null;
      for (const t of toks) {
        if (t.k !== 'date' || !t.d) continue;
        if (prev && (t.d >= prev || prev - t.d > 45 * 864e5)) {
          const day = t.d.getDate(), s2 = String(day);
          const cands = [s2.length === 2 ? +('1' + s2[1]) : null, s2.length === 2 ? +s2[1] : null, s2.length === 2 ? +('0' + s2[1]) : null].filter((x) => x && x >= 1);
          let fixed = null;
          for (const c of cands) { const d = new Date(prev.getFullYear(), prev.getMonth(), c); if (d < prev) { fixed = d; break; } }
          if (!fixed) { fixed = new Date(prev); fixed.setDate(fixed.getDate() - 1); }
          t.d = fixed; t.guess = true;
        }
        prev = t.d;
      }
    }

    // 2) 배치 판단: 날짜 머리글 바로 뒤에 금액이 오면 '금액 → 아래 이름'(새 토스 화면)
    let vAfter = 0, vBefore = 0;
    toks.forEach((t, i) => { // 날짜 머리글 다음이 금액이면 '금액 → 이름', 이름 → 금액이면 '이름 → 금액'
      if (t.k !== 'date') return;
      const n1 = toks[i + 1], n2 = toks[i + 2];
      if (n1 && n1.k === 'amt' && !n1.same) vAfter++;
      else if (n1 && n1.k === 'txt' && n2 && n2.k === 'amt' && !n2.same) vBefore++;
    });
    if (toks.some((t) => t.k === 'txt' && /\s\|\s|→/.test(t.t))) vAfter += 2;
    const sms = !signed && lines.some((l) => /승인|web발신/i.test(l)); // 카드 문자: 가맹점이 금액 뒤
    const after = sms || vAfter > vBefore;

    // 3) 금액마다 이름·날짜 붙이기
    const used = new Set();
    let cur = null, curGuess = false;
    const calBefore = calAt; // 이 위치 앞의 금액은 달력 영역
    const firstDate = toks.findIndex((x) => x.k === 'date');
    // 첫 날짜 머리글을 못 읽은 채 시작하는 캡처: 그 위 거래는 아래 날짜의 다음 날로 (날짜 확인 표시)
    const guessTop = firstDate > 0 && !(calBefore >= 0 && calBefore <= firstDate) ? (() => { const d = new Date(toks[firstDate].d); d.setDate(d.getDate() + 1); return d > today ? new Date(today) : d; })() : null;
    const out = [];
    toks.forEach((t, i) => {
      if (t.k === 'date') { cur = t.d; curGuess = !!t.guess; return; }
      if (t.k !== 'amt') return;
      if (signed && firstDate > i && !t.d && calBefore >= 0 && calBefore <= firstDate) return; // 달력·탭 영역(첫 날짜 머리글 위)의 합계는 거래가 아님
      let sign = t.sign;
      // 새 토스: 부호 없는 파란 금액 = 들어온 돈 (이름이 같은 줄에 있어도) / 예전 화면: 이름 없는 금액 = 잔액
      if (signed && !sign) { if (after || t.same) sign = '+'; else return; }
      let raw = t.same, memo = '', nameLi = t.same ? t.li : -1;
      let dd = t.d || cur;
      let guessed = !t.d && curGuess;
      if (!dd && guessTop && i < firstDate) { dd = guessTop; guessed = true; }
      if (!raw) {
        const order = after ? [1, -1] : [-1, 1];
        const score = (x) => (/\s\|\s|\||→/.test(x) ? 20 : 0) + (x.match(/[가-힣]/g) || []).length + (realName(x) ? 5 : 0);
        for (const dir of order) {
          // 같은 묶음의 이름 후보(최대 3줄) 중 가장 이름다운 줄 ('쿠팡이츠 | 카드' > 로고 잡음 '빼 _')
          let bestJ = -1;
          for (let j = i + dir, n = 0; j >= 0 && j < toks.length && n < 3; j += dir) {
            const x = toks[j];
            if (x.k === 'date' && sms) continue;
            if (x.k !== 'txt') break;
            n++;
            if (used.has(j) || /\*/.test(x.t)) continue;
            if (bestJ < 0 || score(x.t) > score(toks[bestJ].t)) bestJ = j;
          }
          // 토스: 금액 바로 다음(가장 가까운) '|'·'→' 든 줄이 이름 (그 아래 '취소 | …'는 다음 거래)
          for (let j = i + dir, n = 0; j >= 0 && j < toks.length && n < 3; j += dir) {
            const x = toks[j];
            if (x.k === 'date' && sms) continue;
            if (x.k !== 'txt') break;
            n++;
            if (!used.has(j) && /\||→/.test(x.t) && !/\*/.test(x.t)) { bestJ = j; break; }
          }
          if (bestJ >= 0) { used.add(bestJ); raw = toks[bestJ].t; nameLi = toks[bestJ].li; break; }
        }
      }
      if (!signed && !dd) { // 카드 문자: 날짜가 금액 뒤 줄에
        for (let j = i + 1; j < Math.min(toks.length, i + 4); j++) if (toks[j].k === 'date') { dd = toks[j].d; break; }
      }
      const np = nameParts(raw);
      raw = np.name; memo = np.memo;
      const voided = np.voided || /^취소\b/.test(t.same || '');
      dd = dd || fallbackDate || today;
      const c = classify(raw || '(이름 없음)', sign, dict, signed);
      out.push({ date: iso(dd), amount: t.cancel ? -t.amount : t.amount, desc: c.desc, tag: raw ? c.tag : '미분류',
        memo: [voided ? '취소된 결제 (저장 안 함)' : '', c.memo, memo, t.cancel ? '승인 취소' : '', guessed ? '날짜 확인' : '', t.chk ? '금액 확인' : ''].filter(Boolean).join(' · '), raw: raw || '', voided, guessed: !!guessed, chk: !!t.chk, src: { amt: t.li, name: nameLi } });
    });

    // 같은 날·같은 금액·같은 이름 중복(겹쳐 찍은 캡처) 제거 — 토스처럼 날짜·부호가 있는 화면에서만
    const seen = new Set();
    const transactions = !signed ? out : out.filter((t) => { const k = `${t.date}|${t.amount}|${t.raw}`; if (seen.has(k)) return false; seen.add(k); return true; });
    const un = transactions.filter((t) => t.tag === '미분류').length;
    const note = transactions.length
      ? (un ? `지난 가계부에서 찾지 못했거나 분류가 갈리는 ${un}건은 미분류로 두었어요.` : '')
      : '거래를 찾지 못했어요. 금액이 든 글자를 붙여 넣었는지 확인해 주세요.';
    return { transactions, note };
  }

  global.PasteParse = { parseText, buildDict, classify, norm };
})(typeof window !== 'undefined' ? window : globalThis);

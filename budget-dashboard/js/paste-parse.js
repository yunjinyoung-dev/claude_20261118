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
  const NOT_TX = /잔액|누적|한도|포인트|적립|결제\s*예정|청구\s*예정|이용\s*가능|합계|총\s*(?:지출|수입)|이번\s*달|지난\s*달/;
  const STOP = /^(?:체크카드|신용카드|카드|이체|입금|출금|결제|송금|자동이체|전체|내역|검색|필터|최신순|과거순|월별|입출금|\d+건|[|·•\-—]+|일시불|할부|승인|취소|\[?web발신\]?)$/i;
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
    if (sure(e)) return { desc, tag: e.tag, memo: '' };
    if (EAT.test(raw)) return { desc, tag: '외식배달', memo: '' };
    if (SELF.test(raw)) return { desc, tag: '미분류', memo: '본인 계좌 이체?' };
    if (transfers && /^[가-힣]{2,3}$/.test(clean) && !e) return { desc, tag: '미분류', memo: '사람 이름 이체?' };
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

  /**
   * text: 붙여넣은 글자, tx: 지금 가계부 내역(패턴용), today: Date
   * 반환: { transactions: [{date, amount, desc, tag, memo, raw}], note }
   */
  function parseText(text, tx, today = new Date(), fallbackDate = null) {
    const dict = buildDict(tx || []);
    const lines = String(text || '').replace(/\r/g, '').split('\n').map((s) => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
    const signed = lines.some((l) => /(^|\s)[+\-−–]\s*(\d{1,3}(?:,\d{3})+|\d+)\s*원/.test(l));
    let cur = null; // 지금 날짜
    let name = ''; // 금액 앞에 나온 이름
    let lastWasTx = false;
    const out = [];
    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      const d = dateOf(line, today);
      const am = amountIn(line);
      if (d && !am) { cur = d; name = ''; lastWasTx = false; continue; } // 날짜 머리글
      if (NOT_TX.test(line) && !(am && am[1])) { lastWasTx = false; continue; } // 잔액·누적 등
      if (am) {
        const sign = am[1] ? (am[1] === '+' ? '+' : '-') : '';
        // 부호 있는 금액이 있는 화면(토스)에서는 부호 없는 금액 = 잔액 → 건너뜀
        if (signed && !sign) { lastWasTx = false; continue; }
        const amount = +am[2].replace(/,/g, '');
        if (!amount) continue;
        // 같은 줄에 이름이 있으면 그걸, 없으면 바로 앞 이름
        let here = line.slice(0, am.index).replace(TIME, '').replace(/\[?web발신\]?|승인|일시불|\d+개월|할부|체크|신용|\(\d{3,4}\)|\d{1,2}[./]\d{1,2}/gi, '').trim();
        let after = line.slice(am.index + am[0].length).replace(TIME, '').replace(/일시불|\d+개월|할부|승인|누적.*$|잔액.*$|\d{1,2}[./]\d{1,2}/g, '').trim();
        after = after.replace(/\(\s*\)/g, '').trim();
        let raw = (here && !STOP.test(here) ? here : '') || (after && !STOP.test(after) && !signed ? after : '');
        let dd = d || cur;
        if (!signed) { // 카드 승인 문자: 가맹점·날짜가 금액 뒤 줄에 옴
          for (let j = li + 1; j < Math.min(lines.length, li + 4) && (!raw || !dd); j++) {
            const nx = lines[j];
            if (AMT.test(nx) && !NOT_TX.test(nx)) break;
            if (NOT_TX.test(nx)) continue;
            const nd = dateOf(nx, today);
            if (nd && !dd) dd = nd;
            const rest = nx.replace(/\d{1,2}[./]\d{1,2}/, '').replace(TIME, '').trim();
            if (!raw && rest.length >= 2 && !STOP.test(rest) && !/\*/.test(rest)) { raw = rest; li = j; }
          }
        }
        if (!raw && name && !/\*/.test(name)) raw = name;
        dd = dd || fallbackDate || today;
        const cancel = /취소/.test(line);
        const c = classify(raw || '(이름 없음)', sign, dict, signed);
        out.push({ date: iso(dd), amount: cancel ? -amount : amount, desc: c.desc, tag: raw ? c.tag : '미분류', memo: [c.memo, cancel ? '승인 취소' : ''].filter(Boolean).join(' · '), raw: raw || '' });
        name = ''; lastWasTx = true;
        continue;
      }
      if (TIME.test(line) && line.replace(TIME, '').replace(/[|·•\s]/g, '').length <= 6) continue; // '14:23 | 체크카드' 같은 줄
      if (STOP.test(line)) continue;
      if (lastWasTx && name === '' && line.length <= 2) continue;
      name = line; // 다음 금액의 이름 후보
      lastWasTx = false;
    }
    // 같은 날·같은 금액·같은 이름 중복(겹쳐 찍은 캡처) 제거
    const seen = new Set(); // (토스처럼 날짜·부호가 있는 화면에서만 — 단순 목록은 같은 줄도 따로 씀)
    const transactions = !signed ? out : out.filter((t) => { const k = `${t.date}|${t.amount}|${t.raw}`; if (seen.has(k)) return false; seen.add(k); return true; });
    const un = transactions.filter((t) => t.tag === '미분류').length;
    const note = transactions.length
      ? (un ? `지난 가계부에서 찾지 못했거나 분류가 갈리는 ${un}건은 미분류로 두었어요.` : '')
      : '거래를 찾지 못했어요. 금액에 "원"이 붙은 글자를 붙여 넣었는지 확인해 주세요.';
    return { transactions, note };
  }

  global.PasteParse = { parseText, buildDict, classify, norm };
})(typeof window !== 'undefined' ? window : globalThis);

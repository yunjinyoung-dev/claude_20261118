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
      // 교재교구는 '쿠팡'에서 산 것도 있어, 배우면 다음 쿠팡이 모두 교재교구가 됨 → 배우지 않음
      if (t.src === 'web' && t.raw && d !== '교재교구') learned.set(norm(t.raw), { desc: d, tag });
    }
    for (const e of by.values()) {
      const top = Object.entries(e.tags).sort((a, b) => b[1] - a[1])[0];
      e.tag = top[0]; e.share = top[1] / e.n;
    }
    // 긴 사유부터 (원문 안에 들어 있는지 찾을 때 더 구체적인 것 우선). 너무 짧은 건 오탐이 많아 제외
    const keys = [...by.keys()].filter((k) => k.length >= 2).sort((a, b) => b.length - a.length || by.get(b).n - by.get(a).n);
    return { by, learned, keys };
  }

  /** 예전에 사용자가 고쳐 저장한 원문과 같거나 거의 같은 것 (사진 인식은 매번 한두 글자·번호가 다르게 깨짐)
   *  번호(4자리 이상)는 무시하고, 4글자 이상이면 1글자, 8글자 이상이면 2글자 차이까지 같은 것으로 봄 */
  function learnedOf(k, dict) {
    if (!k) return null;
    const ex = dict.learned.get(k);
    if (ex) return ex;
    const sk = (x) => x.replace(/\d{4,}/g, '#');
    const a = sk(k);
    if (a.length < 4) return null;
    const lim = a.length >= 8 ? 2 : 1;
    let best = null, bd = 99;
    for (const [kk, v] of dict.learned) {
      const b = sk(kk);
      if (Math.abs(b.length - a.length) > lim) continue;
      const d = lev(a, b, lim);
      if (d <= lim && d < bd) { bd = d; best = v; }
    }
    return best;
  }
  function lev(a, b, cap) {
    let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
    for (let i = 1; i <= a.length; i++) {
      const cur = [i];
      let mn = i;
      for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (cur[j] < mn) mn = cur[j]; }
      if (mn > cap) return cap + 1;
      prev = cur;
    }
    return prev[b.length];
  }

  /** 원문 이름 → {desc, tag, hint}  (hint = 화면 안내용, 메모로 저장하지 않음)
   *  ① 예전에 확정한 원문 → 그 사유·참고
   *  ② 같은 사유가 가계부에 있으면 그 사유 (참고는 60% 이상 같은 것만)
   *  ③ 사유 일부가 원문에 들어 있으면(쿠팡식재료 ⊃ 쿠팡) 이름은 그대로 두고 참고만 따옴
   *  ④ 업종 낱말(카페·식당·편의점…) → 외식배달,  ⑤ 그래도 모르면 미분류 */
  function classify(raw, sign, dict, transfers) {
    const k = norm(raw);
    const l = learnedOf(k, dict);
    if (l) return { desc: l.desc, tag: l.tag, hint: '예전에 고친 대로' };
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
    if (sign === '+') return { desc, tag: '입금', hint: '' };
    if (/송금|충전|이체/.test(raw) && !dict.by.get(k)) return { desc: String(raw).trim(), tag: '미분류', hint: '이체·충전?' };
    if (sure(e)) return { desc, tag: e.tag, hint: '' };
    if (EAT.test(raw)) return { desc, tag: '외식배달', hint: '' };
    if (SELF.test(raw)) return { desc, tag: '미분류', hint: '본인 계좌 이체?' };
    if (/송금|충전|이체|출금/.test(raw)) return { desc: String(raw).trim(), tag: '미분류', hint: '이체·충전?' };
    if (transfers && /^[가-힣]{2,3}$/.test(String(raw).trim()) && !e) return { desc, tag: '미분류', hint: '사람 이름 이체?' };
    return { desc, tag: '미분류', hint: e ? `예전 참고가 갈림(${Object.entries(e.tags).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([t, n]) => `${t || '없음'} ${n}`).join(', ')})` : '' };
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
  const NAV_W = '홈|혜택|토스페이|증권|전체|송금|메뉴|더보기|주식|쇼핑|내역|사용내역|카드\\s*사용내역|거래내역|입출금내역|이용내역|결제내역|카드내역';
  const NAVBAR = new RegExp(`^(?:[‹<〈←]\\s*)?(?:(?:${NAV_W})[\\s_ㆍ·|]*){1,6}$`);
  const FILTER_TAB = /^(?:(?:전체|카드|입\s*[ㆍ·]?\s*출금|투자|페이|기타|페이\s*[ㆍ·]\s*기타)[\s_ㆍ·|]*){3,}$/; // 토스 사용내역 위 거르개 탭
  const SEG = /^─+\s*사진\s*\d+\s*─+$/; // 사진 경계 (글자 인식이 사진마다 넣음)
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
    let name = String(t || '').replace(/\s*(?:->|=>|›)\s*/g, ' → ').replace(/([가-힣A-Za-z0-9)])\s*>\s*(?=[가-힣A-Za-z])/g, '$1 → ') /* '통장> 현대해상' */.replace(/\s[>=ㅎ~\-ㅜㅠㅡ—–→]\s(?=\S)/g, ' → ').trim(), memo = '';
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
    name = name.replace(/\s+ㅣ\s*|\s*ㅣ\s+|\s*ㅣ$/g, ' | '); // 'ㅣ'로 읽힌 구분선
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
    name = name.replace(/^내\s*(?=[가-힣A-Za-z]{1,10}\s?(?:계좌|통장)$)/, ''); // 토스 '내 신한계좌 → …'의 '내'
    return { name: name.trim(), memo: memo.trim(), voided };
  }

  /**
   * text: 붙여넣은 글자, tx: 지금 가계부 내역(패턴용), today: Date, fallbackDate: 날짜 없는 줄에 쓸 날짜
   * 반환: { transactions: [{date, amount, desc, tag, memo, raw}], note }
   */
  function parseText(text, tx, today = new Date(), fallbackDate = null, opts = {}) {
    const dict = buildDict(tx || []);
    today = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    const fm = /^(\d{4})-(\d{2})$/.exec(opts.month || '');
    const forced = fm ? { y: +fm[1], m: +fm[2] } : null; // 사용자가 고른 달
    // 줄마다 원래 몇 번째 줄인지 기억 (사진 검증에서 캡처의 그 줄을 찾아 보여 주려고)
    const all = [], allIdx = [];
    String(text || '').replace(/\r/g, '').split('\n').forEach((s0, i) => { const v = ocrFix(s0.replace(/\s+/g, ' ').trim()); if (v) { all.push(v); allIdx.push(i); } });
    const signed = all.some((l) => /(^|\s)[+\-−–]\s*(\d{1,3}(?:,\d{3})+|\d+)\s*원/.test(l));
    // 사진마다 따로 읽음 (사진 순서가 뒤섞여 있어도 날짜가 서로 끌려가지 않게)
    const segs = [];
    { let cur = { lines: [], lidx: [] }, img = 0;
      all.forEach((l, i) => { if (SEG.test(l)) { if (cur.lines.length) segs.push(cur); cur = { lines: [], lidx: [], img: ++img }; return; } cur.img = cur.img || img; cur.lines.push(l); cur.lidx.push(allIdx[i]); });
      if (cur.lines.length) segs.push(cur); }
    const outs = segs.map((sg) => parseSeg(sg.lines, sg.lidx, sg.img || 0));
    // 겹치게 찍은 사진: 한 사진의 끝 부분과 다른 사진의 앞 부분이 같은 내역이면 한 번만
    const key = (t) => `${t.amount}|${t.tag === '입금' ? '+' : '-'}|${t.voided ? 'v' : ''}`;
    const sameDay = (a, b) => a.date === b.date || a.guessed || b.guessed || ((a.autoMonth || b.autoMonth) && a.date.slice(8) === b.date.slice(8)); // 달만 추정이면 일이 같으면 같은 날일 수 있음
    // 한쪽 사진이 날짜 줄을 놓쳐 날짜가 어긋난 경우: 이름까지 같고 날짜가 열흘 안쪽이면 후보로 (3건 이상 이어질 때만 겹침으로 인정)
    const nearSame = (a, b) => !!a.raw && norm(a.raw) === norm(b.raw) && Math.abs(new Date(a.date) - new Date(b.date)) <= 10 * 864e5;
    // A 의 끝부분과 B 의 앞부분에서 같은 순서로 나오는 같은 내역(한쪽이 한 줄을 놓쳤어도 맞춤) → B 쪽 것을 뺄 목록
    const align = (A, B) => {
      const a0 = Math.max(0, A.length - 12), As = A.slice(a0), Bs = B.slice(0, 12);
      const L = As.map(() => Bs.map(() => 0));
      for (let i = As.length - 1; i >= 0; i--) for (let j = Bs.length - 1; j >= 0; j--) {
        const eq = key(As[i]) === key(Bs[j]) && (sameDay(As[i], Bs[j]) || nearSame(As[i], Bs[j]));
        L[i][j] = Math.max(eq ? 1 + ((L[i + 1] || [])[j + 1] || 0) : 0, (L[i + 1] || [])[j] || 0, L[i][j + 1] || 0);
      }
      const pairs = [];
      for (let i = 0, j = 0; i < As.length && j < Bs.length;) {
        if (key(As[i]) === key(Bs[j]) && (sameDay(As[i], Bs[j]) || nearSame(As[i], Bs[j])) && L[i][j] === 1 + ((L[i + 1] || [])[j + 1] || 0)) { pairs.push([a0 + i, j]); i++; j++; }
        else if (((L[i + 1] || [])[j] || 0) >= (L[i][j + 1] || 0)) i++; else j++;
      }
      if (!pairs.length) return null;
      if (pairs.length < 3 && pairs.some(([i, j]) => !sameDay(A[i], B[j]))) return null;
      // 겹침이라면: A 쪽 짝은 A 의 맨 끝 근처까지, B 쪽 짝은 B 의 맨 앞 근처부터 이어져야 함
      const lastA = pairs[pairs.length - 1][0], firstB = pairs[0][1];
      if (A.length - 1 - lastA > 1 || firstB > 1) return null;
      if (pairs.length === 1 && (lastA !== A.length - 1 || firstB !== 0)) return null;
      return pairs;
    };
    let dupDrop = 0;
    const dropSet = outs.map(() => new Set());
    // 겹친 같은 거래인데 날짜가 다르면 한쪽이 날짜 줄을 놓친 것: 놓친 쪽은 윗날짜(더 최근)를 물려받으므로 이른 날짜가 맞음.
    //  놓친 쪽에서 같은 날짜 줄에 묶인 그 아래 거래들도 함께 옮기고 '날짜 확인' 표시
    const sameDate = (A, i, B, j) => {
      if (sameDay(A[i], B[j])) return;
      const [X, k, d] = A[i].date > B[j].date ? [A, i, B[j].date] : [B, j, A[i].date], h = X[k].h;
      for (let n = k; n < X.length && X[n].h === h; n++) { const t = X[n]; if (t.date <= d) continue; t.date = d; t.guessed = true; t.fixD = true; if (!/날짜 확인/.test(t.hint)) t.hint = [t.hint, '날짜 확인'].filter(Boolean).join(' · '); }
    };
    // 사진 맨 아래에 걸려 이름이 반쯤 잘린 거래: 겹친 다음 사진에 온전히 있는 이름을 씀 (금액·날짜는 그대로)
    const betterName = (A, i, B) => {
      const a = A[i];
      if (!B.raw || !realName(B.raw) || (a.raw && i !== A.length - 1)) return;
      for (const k of ['desc', 'tag', 'raw', 'memo', 'src', 'img']) { const v = a[k]; a[k] = B[k]; B[k] = v; }
      const flags = a.hint.split(' · ').filter((x) => x === '날짜 확인');
      a.hint = B.hint.split(' · ').filter((x) => x && x !== '날짜 확인').concat(flags).join(' · ');
    };
    for (let a = 0; a < outs.length; a++) for (let b = a + 1; b < outs.length; b++) {
      const ab = align(outs[a], outs[b]), ba = align(outs[b], outs[a]);
      if (ab && (!ba || ab.length >= ba.length)) ab.forEach((p) => { dropSet[b].add(p[1]); sameDate(outs[a], p[0], outs[b], p[1]); betterName(outs[a], p[0], outs[b][p[1]]); });
      else if (ba) ba.forEach((p) => { dropSet[a].add(p[1]); sameDate(outs[b], p[0], outs[a], p[1]); betterName(outs[b], p[0], outs[a][p[1]]); });
    }
    // 겹친 구간 바로 앞의 짝 없는 두 줄(A 쪽·B 쪽)이 이름이 같으면 = 같은 거래를 한쪽이 잘못 읽은 것 (예: 2,300 ↔ 20,900)
    //  → 아래 사진(B) 맨 윗줄은 제목 밑에 가려 잘못 읽기 쉬우니 B 쪽은 빼고, 금액이 서로 다르면 A 쪽에 '금액 확인' 표시
    const nk = (t) => norm(t.desc || '').replace(/[^가-힣a-z0-9]/g, '');
    const simName = (a, b) => { const x = nk(a), y = nk(b); if (x.length < 2 || y.length < 2) return false; for (let i = 0; i + 2 <= x.length; i++) if (y.includes(x.slice(i, i + 2))) return true; return false; };
    for (let a = 0; a < outs.length; a++) for (let b = 0; b < outs.length; b++) {
      if (a === b) continue;
      const pr = align(outs[a], outs[b]);
      if (!pr) continue;
      const [ia, ib] = pr[0];
      if (ib < 1 || ia < 1 || dropSet[b].has(ib - 1)) continue;
      const A1 = outs[a][ia - 1], B1 = outs[b][ib - 1];
      if (pr.some((p) => p[0] === ia - 1) || (!B1.chk && (A1.tag === '입금') !== (B1.tag === '입금')) || !!A1.voided !== !!B1.voided) continue; // 깨진 금액('-노92 ,06 원')은 부호도 못 믿음
      if (!(simName(A1, B1) || B1.chk || !nk(B1))) continue;
      dropSet[b].add(ib - 1);
      if (A1.amount !== B1.amount && !B1.chk) { A1.conflict = B1.amount; A1.chk = true; A1.hint = [A1.hint, `겹친 사진에선 ${B1.amount.toLocaleString('ko-KR')}원으로 읽힘 · 금액 확인`].filter(Boolean).join(' · '); }
    }
    // 머리글 없이 시작하는 사진 윗줄(날짜 줄이 위로 지나감): 이어지는 앞 사진의 마지막 날짜를 씀
    //  - 겹친 내역으로 이어짐이 확인되면 그 날짜로 확정, 아니면 가장 가까운 앞 사진의 날짜로 추정(확인 표시 유지)
    const link = outs.map(() => null); // b → { a, pairs } (b 의 앞부분이 a 의 끝부분과 겹침)
    for (let a = 0; a < outs.length; a++) for (let b = 0; b < outs.length; b++) {
      if (a === b) continue;
      const pr = align(outs[a], outs[b]);
      if (pr && (!link[b] || pr.length > link[b].pairs.length)) link[b] = { a, pairs: pr };
    }
    // 겹친 두 사진의 같은 내역 날짜가 달이 다르게 정해졌으면(요일이 같은 달), 위 사진의 날짜 줄에 이어서 아래 사진의 날짜를 다시 정함
    {
      const fixed = new Set();
      for (let round = 0; round < outs.length; round++) outs.forEach((B, b) => {
        const lk = link[b];
        if (!lk || fixed.has(b) || (link[lk.a] && !fixed.has(lk.a) && round < outs.length - 1)) return;
        const A = outs[lk.a];
        if (!lk.pairs.some(([ia, ib]) => !B[ib].top && A[ia].date !== B[ib].date && !A[ia].guessed && !B[ib].guessed)) return;
        fixed.add(b);
        const hs = (B.H || []).filter((h) => h.D != null || h.d);
        if (!hs.length) return;
        const clones = (A.H || []).filter((h) => h.d && !h.guess).map((h) => ({ d: h.d }));
        hs.forEach((h) => { if (h.D != null) { h.d = null; h.amb = false; } });
        resolveHeaders(clones.concat(hs));
        for (const t of B) if (t.h && t.h.d && !t.fixD) {
          t.date = iso(t.h.d); t.guessed = !!t.h.guess;
          const ms = t.hint.split(' · ').filter((x) => x && x !== '날짜 확인'); if (t.guessed) ms.push('날짜 확인'); t.hint = ms.join(' · ');
          t.autoMonth = (!forced && !t.h.month && (t.h.D != null || t.h.wd >= 0)) || !!t.h.amb;
        }
      });
    }
    const firstHdr = (o) => { const x = o.find((t) => !t.top); return x ? x.date : null; };
    outs.forEach((o, b) => {
      const tops = o.filter((t, j) => t.top && !dropSet[b].has(j));
      if (!tops.length) return;
      let src = null, sure = false;
      if (link[b]) {
        const A = outs[link[b].a];
        const pt = link[b].pairs.find((p) => o[p[1]].top); // 같은 묶음(머리글 위)에서 겹친 내역 → 같은 날
        if (pt) { src = A[pt[0]]; sure = !src.guessed; }
        else { const p0 = link[b].pairs[0]; src = A[p0[0] - 1] || null; } // 겹친 내역 바로 앞 → 추정
      }
      if (!src) {
        const f = firstHdr(o);
        let best = null;
        // 다른 사진의 맨 끝: 마지막 날짜 줄(그 아래 거래가 이 사진으로 넘어옴), 없으면 마지막 거래
        outs.forEach((A, a) => {
          if (a === b || !A.length) return;
          const hs = (A.H || []).filter((h) => h.d && !h.unread), lh = hs[hs.length - 1];
          const lastT = A[A.length - 1];
          const hAfter = lh && A.every((t) => !t.h || t.h === lh || (A.H.indexOf(t.h) < A.H.indexOf(lh))) && A.H.indexOf(lh) >= A.H.indexOf(lastT.h);
          const L = lh && hAfter ? { date: iso(lh.d), autoMonth: (!forced && !lh.month) || !!lh.amb, guessed: !!lh.guess } : lastT;
          if (L.guessed || (f && L.date <= f)) return; if (!best || L.date < best.date) best = L;
        });
        src = best;
      }
      if (!src) return;
      for (const t of tops) {
        t.date = src.date; t.autoMonth = src.autoMonth;
        if (sure) { t.guessed = false; t.hint = t.hint.split(' · ').filter((x) => x !== '날짜 확인').join(' · '); }
      }
    });
    const out = [], dropped = [];
    outs.forEach((o, i) => o.forEach((t, j) => { if (dropSet[i].has(j)) { dupDrop++; dropped.push(t); } else out.push(t); }));
    const transactions = out;
    const un = transactions.filter((t) => t.tag === '미분류').length;
    const note = transactions.length
      ? [un ? `지난 가계부에서 찾지 못했거나 분류가 갈리는 ${un}건은 미분류로 두었어요.` : '', dupDrop ? `겹쳐 찍힌 사진의 같은 내역 ${dupDrop}건은 한 번만 넣었어요.` : ''].filter(Boolean).join(' ')
      : '거래를 찾지 못했어요. 금액이 든 글자를 붙여 넣었는지 확인해 주세요.';
    return { transactions, note, segments: segs.length, dupDrop, dropped };

  /**
   * 날짜 머리글('19일 토요일')의 연·월 정하기
   * - 후보: 최근 400일(고른 달이 있으면 그 달과 앞 달) 중 '일'과 '요일'이 모두 맞는 날 (요일이 없으면 '일'만 맞는 날 = 확인 표시)
   * - 토스는 위가 최근: 위→아래로 날짜가 늘지 않고, 이웃 머리글 사이가 62일 이내인 조합 중 가장 많이 맞는 것 (같으면 최근)
   * - 맞출 수 없는 머리글(숫자를 잘못 읽음)은 이웃 날짜 사이의 그 요일로 채우고 확인 표시
   */
  function resolveHeaders(H) {
    const DAY = 864e5;
    const win = (h) => {
      if (forced) return [new Date(forced.y, forced.m - 2, 1), new Date(Math.min(+new Date(forced.y, forced.m, 0), +today))];
      if (h.month) { // 화면에 '11월' 머리글
        let y = h.year || today.getFullYear();
        if (!h.year && new Date(y, h.month - 1, 1) > today) y--;
        return [new Date(y, h.month - 1, 1), new Date(Math.min(+new Date(y, h.month, 0), +today))];
      }
      return [new Date(+today - 400 * DAY), today];
    };
    const cands = H.map((h) => {
      if (h.d) return [{ d: h.d, s: 2 }];
      if (!h.D) return [];
      const [lo, hi] = win(h), r = [];
      for (let y = hi.getFullYear(), mo = hi.getMonth(); new Date(y, mo + 1, 0) >= lo; mo--) {
        if (mo < 0) { mo = 11; y--; }
        if (h.D > new Date(y, mo + 1, 0).getDate()) continue;
        const d = new Date(y, mo, h.D);
        if (d < lo || d > hi) continue;
        const wdOk = h.wd >= 0 && d.getDay() === h.wd;
        if (h.wd >= 0 && !wdOk) continue;
        r.push({ d, s: (wdOk ? 2 : 1) + (forced && d.getMonth() === forced.m - 1 ? 0.05 : 0) + (+d - +lo) / (+hi - +lo + 1) * 0.01 });
      }
      return r;
    });
    // DP: best[i][j] = i번째 머리글을 후보 j로 정했을 때 위쪽까지의 최고 점수
    const best = cands.map((c) => c.map(() => ({ v: -1, p: null })));
    for (let i = 0; i < H.length; i++) cands[i].forEach((c, j) => {
      let v = c.s, p = null;
      for (let i2 = 0; i2 < i; i2++) cands[i2].forEach((c2, j2) => {
        if (signed && (+c.d > +c2.d || +c2.d - +c.d > 62 * DAY)) return;
        const w = best[i2][j2].v + c.s;
        if (w > v) { v = w; p = [i2, j2]; }
      });
      best[i][j] = { v, p };
    });
    // 아래쪽 DP: i번째를 후보 j로 정했을 때 그 아래까지의 최고 점수 → 위+아래 = 그 후보를 지나는 가장 좋은 날짜 배치
    const bwd = cands.map((c) => c.map(() => 0));
    for (let i = H.length - 1; i >= 0; i--) cands[i].forEach((c, j) => {
      let v = c.s;
      for (let i2 = i + 1; i2 < H.length; i2++) cands[i2].forEach((c2, j2) => {
        if (signed && (+c2.d > +c.d || +c.d - +c2.d > 62 * DAY)) return;
        v = Math.max(v, bwd[i2][j2] + c.s);
      });
      bwd[i][j] = v;
    });
    let top = null;
    best.forEach((row, i) => row.forEach((b, j) => { if (!top || b.v > top.v) top = { v: b.v, i, j }; }));
    const pick = new Map();
    for (let q = top && [top.i, top.j]; q; q = best[q[0]][q[1]].p) pick.set(q[0], cands[q[0]][q[1]]);
    H.forEach((h, i) => {
      const c = pick.get(i); h.d = c ? c.d : null; h.guess = !c || c.s < 2;
      // 다른 날짜로 정해도 거의 같은 점수로 앞뒤가 맞으면 = 사진만으로는 달을 못 가림 (2026년 2월↔3월처럼 요일이 같은 달)
      if (c && forced) h.amb = cands[i].some((x, j) => +x.d !== +c.d && x.s >= 2 && best[i][j].v + bwd[i][j] - x.s >= top.v - 0.9); // 점수 차가 달 가산점(0.05)·최근 가산점 수준뿐이면 같은 셈
    });
    // 못 정한 머리글: 아래 날짜 다음의 그 요일(위 날짜를 넘지 않게) → 없으면 위 날짜 이전의 그 요일
    H.forEach((h, i) => {
      if (h.d) return;
      const below = H.slice(i + 1).find((x) => x.d && pick.has(H.indexOf(x)));
      const above = H.slice(0, i).reverse().find((x) => x.d);
      let d = null;
      if (h.wd >= 0) {
        if (below) { d = new Date(below.d); do d.setDate(d.getDate() + 1); while (d.getDay() !== h.wd); if (above && d > above.d) d = null; }
        if (!d && above) { d = new Date(above.d); do d.setDate(d.getDate() - 1); while (d.getDay() !== h.wd); }
        if (!d) { const [, hi] = win(h); d = new Date(hi); while (d.getDay() !== h.wd) d.setDate(d.getDate() - 1); }
      } else if (h.unread && (above || below)) { // 못 읽은 날짜 줄 = 위·아래와 다른 날: 아래 날짜 다음 날(위 날짜보다 앞), 아니면 위 날짜 전날
        if (below) { d = new Date(below.d); d.setDate(d.getDate() + 1); if ((above && d >= above.d) || d > today) d = null; }
        if (!d && above) { d = new Date(above.d); d.setDate(d.getDate() - 1); }
        if (!d) d = new Date(below.d);
      } else d = above ? new Date(above.d) : below ? new Date(below.d) : new Date(win(h)[1]);
      h.d = d; h.guess = true;
    });
  }

  /** 토스 '상세내역' 화면(거래 하나를 눌러 연 화면): 이름 · 큰 금액 · 결제일시 줄로 한 건 */
  function parseDetail(lines, lidx, img) {
    const all = lines.join('\n');
    if (!/상세\s*내역/.test(all) || !/(?:결제|거래|입금|출금|이체)\s*일\s*시/.test(all)) return null;
    let ai = -1, am = null;
    for (let i = 0; i < lines.length; i++) { const m = /^\s*([+\-−–]?)\s*(\d{1,3}(?:,\d{3})+|\d+)\s*원\s*(?:\[금액 확인\])?\s*(?:\[회색\])?\s*$/.exec(lines[i]); if (m) { ai = i; am = m; break; } }
    if (ai < 0) return null;
    const dl = lines.find((l) => /(?:결제|거래|입금|출금|이체)\s*일\s*시/.test(l)) || '';
    const dm = /(20\d{2})\s*[년.\-/]\s*(\d{1,2})\s*[월.\-/]\s*(\d{1,2})/.exec(dl);
    let name = '', nli = -1;
    for (let j = ai - 1; j >= 0 && j >= ai - 3; j--) {
      const t = lines[j].replace(/^[^가-힣A-Za-z0-9]*(?:[<(){}\[\]|]+\s*)*/, '').replace(/\s*\(?[iⓘ]\)?\s*$/, '').trim();
      if (!t || /상세\s*내역|숨기기|^해외$|^국내$/.test(t) || !/[가-힣A-Za-z]{2}/.test(t)) continue;
      name = t; nli = lidx[j]; break;
    }
    const sign = am[1] ? (am[1] === '+' ? '+' : '-') : '';
    const amount = +am[2].replace(/,/g, '');
    if (!amount) return null;
    const chk = /\[금액 확인\]/.test(lines[ai]);
    const own = /\[회색\]/.test(lines[ai]) || /지출\s*합계에\s*(?:미포함|제외)/.test(all);
    const dd = dm ? new Date(+dm[1], +dm[2] - 1, +dm[3]) : null;
    const c = classify(name || '(이름 없음)', sign, dict, false);
    const out = [{ date: iso(dd || fallbackDate || today), amount, desc: c.desc, tag: name ? c.tag : sign === '+' ? '입금' : '미분류',
      memo: '',
      hint: [/해외/.test(all) ? '해외 결제' : '', own ? '내 계좌 간 이체 · 지출 아님 (저장 안 함, 필요하면 체크)' : c.hint, dd ? '' : '날짜 확인', chk ? '금액 확인' : ''].filter(Boolean).join(' · '),
      raw: name, voided: false, own, guessed: !dd, top: false, chk, wd: -1, autoMonth: false, h: null, detail: true, src: { amt: lidx[ai], name: nli } }];
    out.forEach((t) => { t.img = img; });
    out.H = [];
    return out;
  }

  function parseSeg(lines, lidx, img) {
    const det = parseDetail(lines, lidx, img);
    if (det) return det;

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
      if (/^\D{0,2}(?:오[전후]\s*)?\d{1,2}:\d{2}(?!\d)/.test(line) && !/원|[가-힣]{2}.*[가-힣]{2}/.test(line)) continue; // 상태 표시줄 '1:43 5G 70' (달력 숫자로 착각하면 아래 거래를 버리게 됨)
      if ((m = MONTH_HEAD.exec(line))) { month = +m[2]; year = m[1] ? +m[1] : null; continue; }
      if (/^\[날짜 줄 못 읽음\]$/.test(line)) { toks.push({ k: 'date', d: null, D: null, wd: -1, month, year, unread: true }); continue; }
      if ((m = TOSS_DAY.exec(line))) { // '19일 토요일' — 달은 아래에서 요일로 맞춰 정함
        if (+m[1] >= 1 && +m[1] <= 31) { toks.push({ k: 'date', d: null, D: +m[1], wd: WD.indexOf(m[2]), month, year }); continue; }
        toks.push({ k: 'date', d: null, D: null, wd: WD.indexOf(m[2]), month, year }); continue;
      }
      if ((m = /^(?:[^\d\s]{1,2}\s*){0,3}(\d{1,2})\s?일\s*(?:평소보다|$)/.exec(line)) && +m[1] >= 1 && +m[1] <= 31) { // '22일 평소보다 많이씀' (요일을 놓침)
        toks.push({ k: 'date', d: null, D: +m[1], wd: -1, month, year }); continue;
      }
      if (line.length <= 12 && (m = WEEKDAY_ONLY.exec(line)) && !/\d{1,3}(?:,\d{3})/.test(line)) {
        toks.push({ k: 'date', d: null, D: null, wd: WD.indexOf(m[1]), month, year }); continue;
      }
      if ((line.match(/[+\-−]?\d[\d,]*/g) || []).length >= 3 && !/[가-힣]{2}/.test(line) && !/\d\s*원/.test(line)) { if (!toks.some((x) => x.k === 'date')) calAt = toks.length; continue; } // 달력 숫자·일별 합계 줄 (첫 날짜 줄 위에서만 = 아래쪽 잡음 숫자 줄이 덮어쓰지 않게)
      const chk = /\[금액 확인\]/.test(line);
      if (chk) line = line.replace(/\s*\[금액 확인\]/, '');
      const grey = /\[회색\]/.test(line); // 토스가 흐리게 보여 준 금액 = 지출에서 뺀 내역(내 계좌 간 이체 등)
      if (grey) line = line.replace(/\s*\[회색\]/, '');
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
        toks.push({ k: 'amt', sign, amount, same, d, cancel: /취소/.test(line), chk, grey });
        continue;
      }
      if (!hasWord(line) || LOGO.test(line) || STOP.test(line) || NOT_TX.test(line)) continue; // 달력 숫자·요일·탭·로고
      if (NAVBAR.test(line) || FILTER_TAB.test(line)) continue; // 아래 탭 메뉴 '홈 혜택 토스페이 증권 전체', 화면 제목
      if (TIME.test(line) && line.replace(TIME, '').replace(/[|·•\s]/g, '').length <= 6) continue; // '14:23 | 체크카드'
      if (/^(?:[월화수목금토일]\s*){2,}$/.test(line) || /^\S?\s*요일$/.test(line)) continue; // 요일 줄 조각
      toks.push({ k: 'txt', t: line });
    }

    resolveHeaders(toks.filter((t) => t.k === 'date'));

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
    let cur = null, curGuess = false, curWd = -1, curAuto = false, curH = null;
    const calBefore = calAt; // 이 위치 앞의 금액은 달력 영역
    const firstDate = toks.findIndex((x) => x.k === 'date');
    // 첫 날짜 머리글을 못 읽은 채 시작하는 캡처: 그 위 거래는 아래 날짜의 다음 날로 (날짜 확인 표시)
    const guessTop = firstDate > 0 && !(calBefore >= 0 && calBefore <= firstDate) ? (() => { const d = new Date(toks[firstDate].d); d.setDate(d.getDate() + 1); return d > today ? new Date(today) : d; })() : null;
    const out = [];
    toks.forEach((t, i) => {
      if (t.k === 'date') { curH = t; cur = t.d; curGuess = !!t.guess; curWd = t.wd >= 0 ? t.wd : -1; curAuto = (!forced && !t.month && (t.D != null || t.wd >= 0)) || !!t.amb; return; }
      if (t.k !== 'amt') return;
      if (signed && firstDate > i && !t.d && calBefore >= 0 && calBefore <= firstDate) return; // 달력·탭 영역(첫 날짜 머리글 위)의 합계는 거래가 아님
      let sign = t.sign;
      // 새 토스: 부호 없는 파란 금액 = 들어온 돈 (이름이 같은 줄에 있어도) / 예전 화면: 이름 없는 금액 = 잔액
      if (signed && !sign) { if (after || t.same) sign = '+'; else return; }
      let raw = t.same, memo = '', nameLi = t.same ? t.li : -1;
      let dd = t.d || cur;
      let guessed = !t.d && curGuess;
      let top = false;
      if (!dd && guessTop && i < firstDate) { dd = guessTop; guessed = true; top = true; }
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
          // 토스: 금액 바로 아래 줄이 이름. 그 사이의 로고 잡음('빼 _', '으')만 건너뜀 (그 아래 '취소 | …'는 다음 거래)
          if (signed && after && dir === 1) {
            for (let j = i + 1, n = 0; j < toks.length && n < 3; j++) {
              const x = toks[j];
              if (x.k !== 'txt') break;
              n++;
              if (used.has(j) || /\*/.test(x.t)) continue;
              if (/\||→/.test(x.t) || realName(nameParts(x.t).name)) { bestJ = j; break; }
            }
          } else for (let j = i + dir, n = 0; j >= 0 && j < toks.length && n < 3; j += dir) {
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
      raw = np.name; let from = '';
      // 메모 우선: '보낸 계좌 → 받는 곳'은 받는 곳, '가맹점 | 상품명 | 카드'는 상품명을 사유로 (가계부에도 받는 곳으로 적음), 원래 이름은 메모로
      //  단, 받는 곳이 내 계좌('캐시백 → 내 케이뱅크계좌')면 원래 이름이 사유
      if (np.memo && (/^→/.test(np.memo) || !/→/.test(np.memo))) { // '이름 → 받는 곳' 또는 상품명만 ('카카오페이 충전 후 송금 | 케이뱅크 → 카카오페이 머니'의 화살표는 결제 수단이라 제외)
        const parts = np.memo.replace(/^→\s*/, '').split(/\s*(?:→|·)\s*/).filter(Boolean);
        const main = parts[0] || '';
        // 내 통장에서 보낸 돈은 받는 곳이 사유 — 받는 곳 글자가 좀 깨져도(‘DB손02712’) 받는 곳을 씀 (깨진 이름은 검증에서 걸리고, 한 번 고치면 다음부터 학습)
        const fromMine = /^내\s|계좌|통장/.test(np.name || '') || SELF.test(np.name || '');
        if ((realName(main) || (fromMine && /^→/.test(np.memo) && main.replace(/\s/g, '').length >= 3)) && !/^내\s/.test(main) && !SELF.test(main)) {
          raw = main; from = np.name;
          if (!/^→/.test(np.memo)) memo = np.name; // 상품명을 사유로 쓴 결제만 산 곳(토스쇼핑)을 메모에. 보낸 통장·카드 이름은 메모에 넣지 않음
        }
      }
      // 내 계좌끼리 옮긴 돈: 토스가 회색으로 보여 주거나 '내 계좌 이체'로 적힌 줄 → 쓴 돈이 아니라 기본으로 저장 안 함
      const own = t.grey || /^내\s*계좌\s*(?:간\s*)?이체/.test(np.name || '');
      const voided = np.voided || /^취소\b/.test(t.same || '');
      dd = dd || fallbackDate || today;
      const c = classify(raw || '(이름 없음)', sign, dict, signed);
      out.push({ date: iso(dd), amount: t.cancel ? -t.amount : t.amount, desc: c.desc, tag: raw ? c.tag : sign === '+' ? '입금' : '미분류', // 이름을 못 읽어도 '+' 금액은 들어온 돈
        // 메모는 쓸모 있는 말만(기본은 빈칸). 앱의 안내는 hint 로 보여 주기만 하고 저장하지 않음
        memo: [memo, t.cancel ? '승인 취소' : ''].filter(Boolean).join(' · '),
        hint: [voided ? '취소된 결제 (저장 안 함)' : '', own && !voided ? '내 계좌 간 이체 · 지출 아님 (저장 안 함, 필요하면 체크)' : '', own || voided || (c.hint === '사람 이름 이체?' && !from) ? '' : c.hint, from && from !== memo ? `${from}에서` : '', guessed ? '날짜 확인' : '', t.chk ? '금액 확인' : ''].filter(Boolean).join(' · '), raw: raw || '', voided, own, guessed: !!guessed, top, chk: !!t.chk, wd: !t.d && dd === cur ? curWd : -1, autoMonth: !t.d && (dd === cur ? curAuto : !!guessTop && !forced), h: !t.d && dd === cur ? curH : null, src: { amt: t.li, name: nameLi } });
    });

    out.forEach((t) => { t.img = img; });
    out.H = toks.filter((t) => t.k === 'date');
    return out;
  }
  }

  global.PasteParse = { parseText, buildDict, classify, norm };
})(typeof window !== 'undefined' ? window : globalThis);

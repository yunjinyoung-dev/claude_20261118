/* 가계부 대시보드 — 화면 로직 */
(function () {
  'use strict';

  const { SPEND_CATS } = BudgetParse;
  const { esc } = Charts;
  const LS_DATA = 'budget-dash:data:v1';
  const LS_PREF = 'budget-dash:pref:v1';
  const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
  const CAT_DESC = {
    고정: '용돈·통신·보험 등 매월 나가는 돈',
    일반: '참고 칸이 빈 생활 변동비(쿠팡·마트·충전 등)',
    외식배달: '외식·배달·편의점',
    우주: '아이(분유·기저귀·문센 등)',
    특수: '경조사·명절·큰 구매 등 일회성',
    여행: '여행 경비',
    미분류: '캡처에서 분류가 애매했던 것 — 확인 후 바꿔 주세요',
  };

  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];

  /* ---------- 숫자 표기 ---------- */
  const won = (n) => (n < 0 ? '-' : '') + Math.abs(Math.round(n)).toLocaleString('ko-KR') + '원';
  const man = (n) => {
    const v = n / 10000;
    const a = Math.abs(v);
    return (a >= 100 ? Math.round(v).toLocaleString('ko-KR') : a >= 10 ? v.toFixed(0) : v.toFixed(1).replace(/\.0$/, '')) + '만';
  };
  const axisMan = (n) => (n === 0 ? '0' : Math.abs(n) >= 1e8 ? +(n / 1e8).toFixed(1) + '억' : man(n));
  const pct = (n, digits = 0) => (n > 0 ? '+' : '') + (n * 100).toFixed(digits) + '%';
  const share = (n) => (n * 100).toFixed(0) + '%';
  const monthLabel = (m) => `${m.slice(2, 4)}.${m.slice(5)}`;
  const monthLong = (m) => `${m.slice(0, 4)}년 ${+m.slice(5)}월`;
  const catColor = (c) => `var(--cat-${SPEND_CATS.indexOf(c)})`;
  /** 받침에 따라 은/는 */
  const eun = (w) => { const c = w.charCodeAt(w.length - 1); return c >= 0xac00 && c <= 0xd7a3 && (c - 0xac00) % 28 ? '은' : '는'; };
  const sum = (a) => a.reduce((s, v) => s + v, 0);
  const avg = (a) => (a.length ? sum(a) / a.length : 0);

  /* ---------- 상태 ---------- */
  const pref = Object.assign(
    { period: '12m', tab: 'dash', month: null, target: 3500000, trackers: ['쿠팡', '차지비', '교재교구'], theme: '', txOrder: 'date-desc' },
    JSON.parse(localStorage.getItem(LS_PREF) || '{}')
  );
  const savePref = () => localStorage.setItem(LS_PREF, JSON.stringify(pref));
  /** 앱이 메모에 적던 안내 문구(예전 버전) 지우기 — 직접 쓴 메모는 그대로 */
  const SYS_MEMO = /^(?:예전에 고친 대로|이체·충전\?|본인 계좌 이체\?|사람 이름 이체\?|예전 참고가 갈림\(.*\)|취소된 결제 \(저장 안 함\)|내 계좌 간 이체|지출 아님 \(저장 안 함, 필요하면 체크\)|날짜 확인|금액 확인|겹친 사진에선 .*원으로 읽힘)$/;
  const cleanMemo = (m) => String(m ?? '').split(' · ').filter((x) => !SYS_MEMO.test(x.trim())).join(' · ').trim();
  const tidy = (d) => { if (d && Array.isArray(d.tx)) for (const t of d.tx) if (t.src === 'web' && t.memo) t.memo = cleanMemo(t.memo); return d; };
  let data = tidy(JSON.parse(localStorage.getItem(LS_DATA) || 'null')); // { tx, meta } — 서버 데이터의 이 기기 사본(오프라인용)
  let etag = localStorage.getItem(LS_DATA + ':etag') || '';
  let sync = { state: 'idle', msg: '' }; // idle | loading | ok | offline | error
  let S = null; // 계산 결과

  const today = new Date();
  const thisMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}`;

  /* ---------- 집계 ---------- */
  function addMonths(m, k) {
    const [y, mo] = m.split('-').map(Number);
    const d = new Date(y, mo - 1 + k, 1);
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  }
  function compute() {
    const tx = data.tx;
    const byMonth = new Map();
    let first = null, last = null;
    for (const t of tx) {
      if (!first || t.month < first) first = t.month;
      if (!last || t.month > last) last = t.month;
    }
    const months = [];
    for (let m = first; m <= last; m = addMonths(m, 1)) months.push(m);
    for (const m of months) byMonth.set(m, { month: m, spend: 0, income: 0, salary: 0, cat: Object.fromEntries(SPEND_CATS.map((c) => [c, 0])), n: 0, tx: [] });
    for (const t of tx) {
      const s = byMonth.get(t.month);
      s.tx.push(t);
      if (t.cat === '입금') {
        s.income += t.amt;
        if (/월급/.test(t.desc)) s.salary += t.amt;
      } else {
        s.spend += t.amt;
        s.cat[t.cat] += t.amt;
        s.n++;
      }
    }
    for (const s of byMonth.values()) {
      s.balance = s.income - s.spend;
      s.partial = s.month >= thisMonth;
    }
    S = { months, byMonth, complete: months.filter((m) => m < thisMonth) };
  }
  /** 선택한 기간의 월 목록 (진행 중인 달 포함) */
  function periodMonths() {
    const p = pref.period;
    if (p === 'all') return S.months;
    if (p === '12m') {
      const lastComplete = S.complete[S.complete.length - 1] || S.months[S.months.length - 1];
      const from = addMonths(lastComplete, -11);
      return S.months.filter((m) => m >= from);
    }
    return S.months.filter((m) => m.startsWith(p));
  }
  const completeOf = (ms) => ms.filter((m) => !S.byMonth.get(m).partial);
  const stat = (m) => S.byMonth.get(m);

  /* ---------- 서버 동기화 ---------- */
  // 데이터는 Vercel 서버(비공개 Blob) 한 곳에 있고, 아이폰·아이패드는 열 때마다 최신본을 받아 옵니다.
  function setSync(state, msg = '') {
    sync = { state, msg };
    const b = $('#sync-badge');
    if (!b) return;
    b.dataset.state = state;
    b.textContent = { loading: '동기화 중…', ok: '최신', offline: '오프라인 사본', error: '동기화 실패', idle: '' }[state] + (msg ? ` · ${msg}` : '');
  }
  function keepLocal(d, tag) {
    data = tidy(d); etag = tag || '';
    try { localStorage.setItem(LS_DATA, JSON.stringify(d)); localStorage.setItem(LS_DATA + ':etag', etag); } catch (e) { /* 저장 공간 부족 시 무시 */ }
    applySettings();
  }
  function applySettings() {
    const st = data && data.meta && data.meta.settings;
    if (!st) return;
    if (st.target >= 0) pref.target = st.target;
    if (Array.isArray(st.trackers)) pref.trackers = st.trackers.slice();
  }
  /** 서버 요청. 로그인이 안 돼 있으면(401) 잠금 화면을 띄움 */
  async function api(url, opts) {
    const r = await fetch(url, opts);
    if (r.status !== 401) return r;
    const b = await r.json().catch(() => ({}));
    lock(b.error === 'setup' ? 'setup' : 'login', b.pin);
    throw Object.assign(new Error('비밀번호를 입력해 주세요'), { locked: true });
  }
  let lockMode = '';
  let pinMode = true;
  function lock(mode, pin = true) {
    pinMode = pin !== false || mode === 'setup';
    $('#brand-photo').hidden = true; $('#brand-photo').removeAttribute('src');
    birth = ''; showDday();
    lockMode = mode;
    // 잠기면 이 기기에 남은 사본도 지움
    data = null; etag = ''; S = null;
    localStorage.removeItem(LS_DATA); localStorage.removeItem(LS_DATA + ':etag');
    $$('dialog[open]').forEach((d) => d.close());
    boot();
    $('#empty').hidden = true;
    const f = $('#lock-form'), setup = mode === 'setup';
    f.reset();
    $('#lock-title').textContent = setup ? '비밀번호 정하기' : pinMode ? '비밀번호 4자리' : '비밀번호 입력';
    $('#lock-hint').textContent = setup ? '설정 코드를 넣고, 앞으로 쓸 숫자 4자리를 정해 주세요.' : '이 기기에서 한 번만 입력하면 계속 열려요.';
    f.code.closest('label').hidden = f.again.closest('label').hidden = !setup;
    f.code.required = f.again.required = setup;
    for (const i of [f.password, f.again]) { i.inputMode = pinMode ? 'numeric' : 'text'; i.maxLength = pinMode ? 4 : 100; i.classList.toggle('pin', pinMode); }
    f.password.autocomplete = setup ? 'new-password' : 'current-password';
    $('#lock-forgot').hidden = setup;
    $('#lock-msg').textContent = '';
    $('#lock').hidden = false;
  }
  const authMsg = (r, b) => ({
    wrong: `맞지 않아요 (${b.left}번 더 틀리면 잠겨요)`, busy: '잠시 뒤에 다시 해 주세요', locked: `여러 번 틀려서 잠겼어요. ${b.minutes >= 60 ? Math.ceil(b.minutes / 60) + '시간' : b.minutes + '분'} 뒤에 다시 해 주세요`,
    short: '비밀번호는 숫자 4자리로 정해 주세요', used: '이미 쓴 설정 코드예요',
  }[b.error] || `서버 오류 (HTTP ${r.status})`);
  async function authPost(body) {
    const r = await fetch('/api/auth', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }).catch(() => { throw new Error('서버에 연결할 수 없어요'); });
    const b = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(authMsg(r, b));
  }
  function wireLock() {
    const f = $('#lock-form');
    f.addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = $('#lock-msg'), btn = f.querySelector('[type=submit]'), setup = lockMode === 'setup';
      if (setup && f.password.value !== f.again.value) { msg.textContent = '두 비밀번호가 서로 달라요'; return; }
      msg.textContent = ''; btn.disabled = true;
      try {
        await authPost(setup ? { op: 'setup', code: f.code.value, password: f.password.value } : { op: 'login', password: f.password.value });
        f.reset();
        $('#lock').hidden = true;
        await pull();
        if ($('#lock').hidden) boot();
      } catch (err) { msg.textContent = err.message; if (!setup) f.password.value = ''; }
      btn.disabled = false;
    });
    f.password.addEventListener('input', () => { // 4자리를 다 누르면 바로 열기
      if (lockMode === 'login' && pinMode && /^\d{4}$/.test(f.password.value) && !f.querySelector('[type=submit]').disabled) f.requestSubmit();
    });
    $('#lock-forgot').addEventListener('click', () => lock('setup'));
    const c = $('#pw-form');
    c.addEventListener('submit', async (e) => {
      e.preventDefault();
      const msg = $('#pw-msg');
      if (c.next.value !== c.again.value) { msg.textContent = '새 비밀번호 두 개가 서로 달라요'; return; }
      msg.textContent = '바꾸는 중…';
      try { await authPost({ op: 'change', password: c.password.value, next: c.next.value }); c.reset(); msg.textContent = ''; toast('비밀번호를 바꿨어요 — 다른 기기는 새 비밀번호로 다시 열어야 해요'); }
      catch (err) { msg.textContent = err.message; }
    });
    $('#lock-now').addEventListener('click', async () => {
      try { await authPost({ op: 'logout' }); lock('login'); } catch (err) { toast(err.message); }
    });
  }
  /** 우주 D+일: 태어난 날이 1일 (백일 세는 방식). 생일은 로그인한 뒤에만 서버에서 받아 옴 */
  let birth = '';
  function showDday() {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(birth), el = $('#dday'), t = new Date();
    const n = m ? Math.round((Date.UTC(t.getFullYear(), t.getMonth(), t.getDate()) - Date.UTC(+m[1], m[2] - 1, +m[3])) / 864e5) + 1 : 0;
    el.hidden = n < 1;
    el.textContent = n < 1 ? '' : `우주 D+${n.toLocaleString('ko-KR')}`;
  }
  async function loadDday() {
    if (!birth) try { const r = await fetch('/api/photo?info=1', { cache: 'no-store' }); if (r.ok) birth = (await r.json()).birth || ''; } catch { /* 다음에 다시 */ }
    showDday();
  }
  setInterval(showDday, 60000); // 켜 둔 채 자정이 지나도 바뀌게
  /** 제목 옆 사진: 로그인한 뒤에만 받아 옴 */
  function showPhoto() {
    loadDday();
    const i = $('#brand-photo');
    if (i.getAttribute('src')) return;
    i.onload = () => { i.hidden = false; };
    i.onerror = () => { i.hidden = true; i.removeAttribute('src'); };
    i.src = '/api/photo';
  }
  async function pull(quiet) {
    if (!quiet) setSync('loading');
    try {
      const r = await api('/api/data', { headers: etag && data ? { 'If-None-Match': etag } : {}, cache: 'no-store' });
      if (r.ok || r.status === 304 || r.status === 404) showPhoto();
      if (r.status === 304) { setSync('ok', savedLabel()); return false; }
      if (r.status === 404) { setSync('ok', '서버에 데이터 없음'); return false; }
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const d = await r.json();
      keepLocal(d, r.headers.get('ETag'));
      setSync('ok', savedLabel());
      return true;
    } catch (e) {
      if (e.locked) { setSync('idle'); return false; }
      console.warn('pull 실패', e);
      setSync(data ? 'offline' : 'error', data ? savedLabel() : '서버에 연결할 수 없습니다');
      return false;
    }
  }
  async function push(d) {
    setSync('loading', '서버에 저장 중');
    const r = await api('/api/data', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(d) });
    if (!r.ok) throw new Error('서버 저장 실패 (HTTP ' + r.status + ')');
    const res = await r.json();
    d.meta.savedAt = res.savedAt;
    keepLocal(d, res.etag);
    setSync('ok', savedLabel());
  }
  function savedLabel() {
    const t = data && data.meta && (data.meta.savedAt || data.meta.at);
    if (!t) return '';
    const d = new Date(t);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} 업데이트`;
  }
  let settingsTimer;
  function saveSettings() {
    savePref();
    if (!data) return;
    data.meta.settings = { target: pref.target, trackers: pref.trackers };
    clearTimeout(settingsTimer);
    settingsTimer = setTimeout(() => push(data).catch((e) => setSync('error', e.message)), 800);
  }

  /* ---------- 데이터 불러오기 ---------- */
  async function importFile(file) {
    const status = $('#import-status');
    status.textContent = '읽는 중…';
    try {
      const buf = await file.arrayBuffer();
      const sheets = await MiniXlsx.readXlsx(buf);
      const res = BudgetParse.parseWorkbook(sheets);
      if (!res.tx.length) throw new Error('월(YYYYMM) 이름의 시트에서 거래를 찾지 못했습니다.');
      await pull(true); // 다른 기기에서 웹으로 입력한 최신 내역까지 받아 와서 합침
      const web = data ? data.tx.filter((t) => t.src === 'web') : [];
      const merged = mergeWeb(res.tx, web);
      const xe = reapplyXlEdits(res.tx, (data && data.xlEdits) || {});
      const next = {
        xlEdits: xe.edits,
        tx: res.tx.concat(merged.keep).sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.order || 0) - (b.order || 0))),
        meta: { file: file.name, at: new Date().toISOString(), used: res.sheetsUsed, skipped: res.sheetsSkipped, warnings: res.warnings,
          settings: { target: pref.target, trackers: pref.trackers } },
      };
      status.textContent = '서버에 저장 중…';
      // 원본 엑셀도 그대로 보관 → 내보낼 때 이 파일에 웹 입력분을 끼워 넣음
      if (/\.xlsx$/i.test(file.name)) {
        const r = await api('/api/data?original=1', { method: 'PUT', headers: { 'Content-Type': 'application/octet-stream' }, body: buf }).catch(() => null);
        if (r && r.ok) next.meta.original = { name: file.name, size: buf.byteLength, at: next.meta.at };
        else console.warn('원본 엑셀 보관 실패', r && r.status);
      }
      await push(next); // 서버에 올려야 다른 기기에서도 보입니다
      pref.month = null;
      savePref();
      status.textContent = '';
      boot();
      toast(`엑셀 ${res.tx.length.toLocaleString()}건 반영` + (web.length ? ` · 웹 입력 ${merged.keep.length}건 유지${merged.matched ? `, 엑셀에 옮긴 ${merged.matched}건 정리` : ''}` : '')
        + (xe.kept || xe.done || xe.excel ? ` · 엑셀 내역 수정 ${xe.kept}건 유지${xe.done ? `, 엑셀에 반영된 ${xe.done}건 정리` : ''}${xe.excel ? `, 엑셀에서 따로 고친 ${xe.excel}건은 엑셀 값` : ''}` : '') + ' — 모든 기기에 반영됩니다');
    } catch (e) {
      console.error(e);
      status.textContent = '불러오기 실패: ' + e.message;
      setSync(data ? 'offline' : 'error', e.message);
      if (data) alert('불러오기 실패: ' + e.message);
    }
  }

  /* ---------- 웹에서 내역 입력 ---------- */
  // 웹 입력분은 src:'web' 으로 표시되고, 엑셀을 올릴 때 엑셀에 없는 것만 남깁니다.
  const TAGS = ['', '고정', '특수', '외식배달', '우주', '여행', '미분류', '입금']; // '' = 참고 없음(일반)
  // 교재교구: 엑셀 요약 칸(SUMIF 사유="교재교구")과 같게 '사유 = 교재교구, 참고 = 우주'로 적는 우주 안의 세부 분류
  const EDU = '교재교구';
  const isEdu = (t) => t.cat !== '입금' && String(t.desc || '').trim() === EDU;
  const pad2 = (n) => String(n).padStart(2, '0');
  const isoToday = () => `${today.getFullYear()}-${pad2(today.getMonth() + 1)}-${pad2(today.getDate())}`;

  /** 금액 입력: 12000, 1.2만, 5천, 4500*3, =4500*3+2000 */
  function parseAmount(raw) {
    let s = String(raw || '').replace(/[\s,₩원]/g, '').replace(/^=/, '');
    if (!s) return { error: '금액을 입력하세요' };
    s = s.replace(/(\d+(?:\.\d+)?)만/g, '($1*10000)').replace(/(\d+(?:\.\d+)?)천/g, '($1*1000)').replace(/[x×]/gi, '*').replace(/÷/g, '/');
    if (!/^[\d.+\-*/()]+$/.test(s)) return { error: '숫자, 만·천, + - * / 만 쓸 수 있어요' };
    let i = 0;
    const num = () => { const m = /^\d+(?:\.\d+)?|^\.\d+/.exec(s.slice(i)); if (!m) throw 0; i += m[0].length; return parseFloat(m[0]); };
    const atom = () => { if (s[i] === '(') { i++; const v = expr(); if (s[i++] !== ')') throw 0; return v; } if (s[i] === '-') { i++; return -atom(); } return num(); };
    const term = () => { let v = atom(); while (s[i] === '*' || s[i] === '/') { const o = s[i++]; const r = atom(); v = o === '*' ? v * r : v / r; } return v; };
    const expr = () => { let v = term(); while (s[i] === '+' || s[i] === '-') { const o = s[i++]; const r = term(); v = o === '+' ? v + r : v - r; } return v; };
    try {
      const v = expr();
      if (i !== s.length || !isFinite(v)) throw 0;
      const a = Math.round(v);
      if (a === 0) return { error: '0원은 저장할 수 없어요' };
      return { amount: a, calc: /[+\-*/()]/.test(s) };
    } catch (e) { return { error: '금액 식을 이해하지 못했어요' }; }
  }

  let editing = null; // 수정 중인 거래 id
  function openEntry(t) {
    editing = t ? t.id : null;
    eduPrev = null;
    const f = $('#entry-form');
    f.reset();
    const xl = t && t.src !== 'web';
    const ed = xl && data.xlEdits && data.xlEdits[t.id];
    $('#entry-title').textContent = t ? (xl ? '엑셀 내역 수정' : '내역 수정') : '내역 추가';
    $('#entry-delete').hidden = !t;
    $('#entry-revert').hidden = !ed;
    const xi = $('#entry-xl');
    xi.hidden = !xl;
    if (xl) {
      const [sh, row] = t.id.split(/#(?=\d+$)/);
      const o = ed && ed.orig;
      xi.innerHTML = `엑셀 <b>${esc(sh)}</b> 시트 <b>${esc(row)}행</b>에서 온 내역이에요. 고치면 모든 기기에 바로 반영되고, <b>원본 엑셀 받기</b>에서 그 칸이 고친 값으로 바뀌어요. 엑셀을 다시 올려도 고친 내용은 유지돼요(엑셀에서 그 줄을 따로 고쳤다면 엑셀 쪽이 우선).`
        + (o ? `<br>원래 값: ${esc(o.date.replace(/-/g, ''))} · ${won(o.amt)} · ${esc(o.desc || '(사유 없음)')} · ${esc(o.cat)}${o.memo ? ' · ' + esc(o.memo) : ''}` : '');
    }
    $('#entry-more').hidden = !!t;
    f.date.value = t ? t.date : (entryLastDate || isoToday());
    f.amount.value = t ? t.amt : '';
    f.desc.value = t ? t.desc : '';
    f.memo.value = t ? t.memo : '';
    setTag(t ? (t.cat === '일반' ? '' : t.cat) : '');
    $('#entry-preview').textContent = '';
    $('#entry-msg').textContent = '';
    fillDescList();
    $('#entry').showModal();
    if (!t) setTimeout(() => f.amount.focus(), 60);
  }
  let entryLastDate = '';
  /** 사유 자동완성: 최근에 자주 쓴 순서 */
  function fillDescList() {
    const cnt = new Map();
    for (const x of data.tx.slice(-1500)) if (x.desc) cnt.set(x.desc, (cnt.get(x.desc) || 0) + 1);
    $('#desc-list').innerHTML = [...cnt.entries()].sort((a, b) => b[1] - a[1]).slice(0, 200).map(([d]) => `<option value="${esc(d)}">`).join('');
  }
  function setTag(tag) {
    $('#entry-form').dataset.tag = tag;
    const edu = $('#entry-form').desc.value.trim() === EDU;
    $$('#entry-tags .pill').forEach((b) => b.classList.toggle('on', b.dataset.sub ? edu : b.dataset.tag === tag));
  }
  /** 교재교구 버튼: 사유를 교재교구로, 참고를 우주로. 적어 둔 사유는 메모로 옮기고, 다시 누르면 되돌림 */
  let eduPrev = null;
  function toggleEdu() {
    const f = $('#entry-form'), d = f.desc.value.trim();
    if (d === EDU) {
      f.desc.value = eduPrev ? eduPrev.desc : '';
      if (eduPrev) f.memo.value = eduPrev.memo;
      setTag(eduPrev ? eduPrev.tag : '우주');
      eduPrev = null;
      return;
    }
    eduPrev = { desc: d, memo: f.memo.value, tag: f.dataset.tag || '' };
    f.memo.value = [d, f.memo.value.trim()].filter(Boolean).join(' · ');
    f.desc.value = EDU;
    setTag('우주');
  }
  /** 사유를 입력하면 같은 사유의 마지막 참고값을 자동 선택 */
  function guessTag(desc) {
    if (!desc) return;
    for (let i = data.tx.length - 1; i >= 0; i--) {
      const x = data.tx[i];
      if (x.desc === desc) { setTag(x.cat === '일반' ? '' : x.cat); return; }
    }
  }
  async function saveEntry(keepOpen) {
    const f = $('#entry-form');
    const a = parseAmount(f.amount.value);
    if (a.error) { $('#entry-msg').textContent = a.error; f.amount.focus(); return; }
    if (!f.date.value) { $('#entry-msg').textContent = '날짜를 고르세요'; return; }
    const tag = f.dataset.tag || '';
    const prev = editing && data.tx.find((x) => x.id === editing);
    const tx = {
      id: editing || undefined,
      date: f.date.value, amt: a.amount, desc: f.desc.value.trim(),
      tag, cat: tag || '일반', memo: f.memo.value.trim(),
      createdAt: prev ? prev.createdAt : undefined,
    };
    $('#entry-msg').textContent = '저장 중…';
    try {
      const saved = await txOp(editing ? 'update' : 'add', { tx });
      entryLastDate = tx.date;
      toast(`${saved.desc || '내역'} ${won(saved.amt)} ${editing ? '수정' : '저장'}했어요`);
      if (keepOpen) { // 계속 입력: 날짜는 그대로, 나머지 비움
        f.amount.value = ''; f.desc.value = ''; f.memo.value = ''; eduPrev = null; setTag('');
        $('#entry-preview').textContent = ''; $('#entry-msg').textContent = ''; f.amount.focus();
      } else $('#entry').close();
    } catch (e) { $('#entry-msg').textContent = e.message; }
  }
  /** 서버에 한 건 반영 후 이 기기 사본도 같게 맞춤 */
  async function txOp(op, payload) {
    setSync('loading', '저장 중');
    const r = await api('/api/data', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ op, ...payload }) })
      .catch(() => { throw new Error('서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.'); });
    if (!r.ok) throw new Error('저장 실패 (HTTP ' + r.status + ')');
    const res = await r.json();
    const xlRow = op === 'revert' || ((op === 'update' || op === 'delete') && (data.tx.find((x) => x.id === (payload.id || (payload.tx && payload.tx.id))) || {}).src !== 'web');
    const stale = xlRow || (res.prevEtag && etag && res.prevEtag !== etag); // 다른 기기에서 바뀐 게 있었음 · 엑셀 줄 수정 기록(xlEdits)도 받아 옴
    if (op === 'delete') data.tx = data.tx.filter((x) => x.id !== payload.id);
    else {
      for (const t of res.txs || [res.tx]) {
        const i = data.tx.findIndex((x) => x.id === t.id);
        if (i >= 0) data.tx[i] = t; else data.tx.push(t);
      }
      data.tx.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.order || 0) - (b.order || 0)));
    }
    data.meta.savedAt = res.savedAt;
    if (stale) { etag = ''; await pull(true); } // 다른 기기 변경분까지 통째로 다시 받음
    else keepLocal(data, res.etag);
    setSync('ok', savedLabel());
    const keepMonth = op === 'delete' ? pref.month : (res.tx || res.txs[res.txs.length - 1]).month;
    boot();
    if (pref.tab === 'month' && keepMonth && keepMonth !== pref.month && S.byMonth.has(keepMonth)) { pref.month = keepMonth; savePref(); renderMonth(); }
    return res.txs || res.tx;
  }

  /**
   * 엑셀을 새로 올릴 때: 웹에서 고치거나 지운 엑셀 줄을 새 엑셀에 다시 적용
   * - 새 엑셀의 그 줄이 원래 값 그대로면 → 고친 값(또는 삭제)을 다시 적용 (줄이 밀렸으면 같은 시트에서 원래 값으로 찾음)
   * - 이미 고친 값과 같으면(엑셀에 옮겨 적음) → 기록 정리
   * - 엑셀에서 따로 바뀌었으면 → 엑셀 값 우선
   */
  function reapplyXlEdits(tx, edits) {
    const same = (a, b) => !!a && !!b && a.date === b.date && a.amt === b.amt && (a.desc || '') === (b.desc || '') && (a.cat || '') === (b.cat || '') && (a.memo || '') === (b.memo || '');
    const out = {}; let kept = 0, done = 0, excel = 0;
    const taken = new Set();
    const del = new Set();
    for (const [id, e] of Object.entries(edits)) {
      let i = tx.findIndex((x) => x.id === id);
      if (i >= 0 && e.now && same(tx[i], e.now)) { done++; continue; }
      if (i < 0 || !same(tx[i], e.orig) || taken.has(i)) i = tx.findIndex((x, j) => !taken.has(j) && x.sheet === e.orig.sheet && same(x, e.orig));
      if (i < 0) { if (e.now === null) done++; else excel++; continue; }
      taken.add(i);
      const x = tx[i];
      if (e.now === null) del.add(i);
      else tx[i] = { ...e.now, id: x.id, sheet: x.sheet, order: x.order, edited: true };
      out[x.id] = { orig: x, now: e.now && { ...e.now, id: x.id, sheet: x.sheet, order: x.order }, at: e.at };
      kept++;
    }
    for (const i of [...del].sort((a, b) => b - a)) tx.splice(i, 1);
    return { edits: out, kept, done, excel };
  }

  /** 엑셀을 새로 올릴 때: 웹 입력분 중 엑셀에 이미 옮겨 적은 것은 정리, 없는 것은 유지 */
  function mergeWeb(excelTx, webTx) {
    const used = new Set();
    const keep = [];
    const dayOf = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 86400000;
    const norm = (s) => String(s || '').replace(/\s+/g, '');
    for (const w of webTx) {
      let best = -1, bestScore = -1;
      for (let i = 0; i < excelTx.length; i++) {
        const x = excelTx[i];
        if (used.has(i) || x.amt !== w.amt) continue;
        const dd = Math.abs(dayOf(x.date) - dayOf(w.date));
        if (dd > 3) continue;
        const score = (norm(x.desc) === norm(w.desc) ? 10 : 0) + (3 - dd);
        if (score > bestScore) { bestScore = score; best = i; }
      }
      if (best >= 0) used.add(best); else keep.push(w);
    }
    return { keep, matched: webTx.length - keep.length };
  }

  /* ---------- 엑셀로 내보내기 (가계부 월 시트와 같은 모양) ---------- */
  async function exportXlsx(onlyWeb) {
    const list = data.tx.filter((t) => !onlyWeb || t.src === 'web');
    if (!list.length) { toast(onlyWeb ? '웹에서 입력한 내역이 없어요' : '내보낼 내역이 없어요'); return; }
    const byMonth = new Map();
    for (const t of list) { const k = t.month.replace('-', ''); if (!byMonth.has(k)) byMonth.set(k, []); byMonth.get(k).push(t); }
    const sheets = [...byMonth.keys()].sort().map((name) => {
      const rows = [[null, '기준일자', '금액', '사유', '참고(고정 | 특수 | 입금 | 외식배달)', '메모']];
      let prevDate = '';
      for (const t of byMonth.get(name)) {
        const d = Number(t.date.replace(/-/g, ''));
        rows.push([null, t.date === prevDate ? null : d, t.amt, t.desc, t.tag || (t.cat === '일반' ? null : t.cat), t.memo || null]);
        prevDate = t.date;
      }
      if (!onlyWeb) { // 원본처럼 오른쪽에 요약 수식
        const put = (r, c, v) => { while (rows.length <= r) rows.push([]); rows[r][c] = v; };
        const F = (f) => ({ f });
        [['소비 : ', F('SUMIF($E:$E,"<>입금",$C:$C)+SUMIF($E:$E,"",$C:$C)')], ['고정 : ', F('SUMIF($E:$E,"=고정",$C:$C)')], ['소비-고정 : ', F('H2-H3')],
          ['월급 : ', F('SUMIF($D:$D,"진영월급",$C:$C)+SUMIF($D:$D,"보람월급",$C:$C)')], ['입금 : ', F('SUMIF($E:$E,"입금",$C:$C)')], ['잔액 : ', F('H6-H2')]]
          .forEach(([k, v], i) => { put(i + 1, 6, k); put(i + 1, 7, v); });
        [['여행', F('SUMIF($E:$E,"=여행",$C:$C)')], ['쿠팡', F('SUMIF($D:$D,"=쿠팡",$C:$C)')], ['우주', F('SUMIF($E:$E,"=우주",$C:$C)')], ['교재교구', F('SUMIF($D:$D,"=교재교구",$C:$C)')]]
          .forEach(([k, v], i) => { put(i + 10, 6, k); put(i + 10, 7, v); });
        [['특수 : ', F('SUMIF($E:$E,"=특수",$C:$C)')], null, ['소비-고정-특수:', F('H4-K2')], null, ['외식배달 : ', F('SUMIF($E:$E,"=외식배달",$C:$C)')], null,
          ['목표잔액 :', pref.target], ['목표잔액-실제잔액 : ', F('H7-K8')]]
          .forEach((x, i) => { if (x) { put(i + 1, 9, x[0]); put(i + 1, 10, x[1]); } });
      }
      return { name, rows, cols: [3, 11, 11, 22, 14, 16, 12, 12, 3, 16, 12] };
    });
    const blob = await MiniXlsx.writeXlsx(sheets);
    download(blob, `가계부_${onlyWeb ? '웹입력분' : '전체'}_${isoToday().replace(/-/g, '')}.xlsx`);
  }

  /** 마지막으로 올린 원본 엑셀에 웹 입력분을 이어 적어 받기 (서식·요약 수식·다른 시트 그대로) */
  async function exportOriginal() {
    const web = data.tx.filter((t) => t.src === 'web');
    const edits = data.xlEdits || {};
    const nEd = Object.keys(edits).length;
    const r = await api('/api/data?original=1', { cache: 'no-store' }).catch(() => null);
    if (!r || r.status === 404) { toast('보관된 원본 엑셀이 없어요. 엑셀을 한 번 다시 올려 주세요'); return; }
    if (!r.ok) throw new Error('원본을 받지 못했어요 (HTTP ' + r.status + ')');
    const buf = await r.arrayBuffer();
    const { blob, sheets, edited } = web.length || nEd ? await OriginalExport.build(buf, web, edits) : { blob: new Blob([buf], { type: MiniXlsx.MIME }), sheets: [] };
    const base = String((data.meta.original && data.meta.original.name) || '가계부.xlsx').replace(/\.xlsx$/i, '');
    download(blob, `${base}_${isoToday().replace(/-/g, '')}.xlsx`);
    const msg = [];
    if (sheets.length) msg.push(`웹 입력 ${sheets.reduce((a, s) => a + s.count, 0)}건을 ${sheets.map((s) => s.name + (s.created ? '(새 시트)' : '')).join(', ')} 시트 끝에 넣었어요`);
    if (edited) msg.push(`엑셀 내역 수정 ${edited.upd}건${edited.del ? ` · 삭제 ${edited.del}건` : ''}을 그 칸에 반영했어요${edited.miss ? ` (원본에서 못 찾은 ${edited.miss}건 제외)` : ''}`);
    toast(msg.join(' · ') || '웹 입력분이 없어 원본 그대로 받았어요');
  }
  function download(blob, name) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  }

  /* ---------- 캡처로 추가 ---------- */
  // 사진을 줄여(가로 1000px 이하, 아주 긴 캡처는 나눠서) 서버로 보내면 Claude 가 가계부 형식으로 정리해 줍니다.
  async function loadBitmap(file) {
    if (window.createImageBitmap) { try { return await createImageBitmap(file); } catch (e) { /* 아래 방법으로 */ } }
    const url = await new Promise((ok, no) => { const fr = new FileReader(); fr.onload = () => ok(fr.result); fr.onerror = no; fr.readAsDataURL(file); });
    const img = new Image();
    await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('사진을 열 수 없어요')); img.src = url; });
    return img;
  }
  async function prepareImages(files) {
    const out = [];
    for (const f of files) {
      const bmp = await loadBitmap(f);
      const w0 = bmp.width, h0 = bmp.height;
      const sc = Math.min(1, 1000 / w0);
      const w = Math.round(w0 * sc), h = Math.round(h0 * sc);
      const cuts = h <= 2200 ? [[0, h]] : [];
      for (let y = 0; h > 2200 && y < h; y += 1500) cuts.push([y, Math.min(h, y + 1600)]);
      for (const [y0, y1] of cuts) {
        const c = document.createElement('canvas');
        c.width = w; c.height = y1 - y0;
        const g = c.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
        g.drawImage(bmp, 0, y0 / sc, w0, (y1 - y0) / sc, 0, 0, w, y1 - y0);
        out.push({ type: 'image/jpeg', data: c.toDataURL('image/jpeg', 0.85).split(',')[1] });
        if (out.length >= 10) return out;
      }
    }
    return out;
  }
  const AI_SCAN = false; // Claude 로 캡처 읽기(유료, ANTHROPIC_API_KEY 필요) — 지금은 숨김
  let scanItems = [];
  /** 붙여넣기로 추가: 아이폰에서 복사한 거래내역 글자를 폰 안에서 정리(무료) */
  function openPaste() {
    fillDescList();
    fillScanMonth();
    $('#paste-box').hidden = false;
    if (!$('#paste-date').value) $('#paste-date').value = isoToday();
    $('#scan-list').innerHTML = '';
    $('#scan-note').textContent = '';
    $('#scan-status').textContent = '';
    $('#scan-save').disabled = true;
    $('#scan-save').hidden = true; // 정리한 결과가 생기면 보임
    $('#scan-more').hidden = true;
    $('#scan-verify').hidden = true;
    $('#scan-vf').hidden = true; $('#scan-vf').innerHTML = '';
    if (!$('#scan').open) $('#scan').showModal();
  }
  /** 캡처 사진 → 폰 안에서 글자 읽기(무료) → 정리 */
  let ocrBusy = false, ocrText = null, scanFromImg = false, scanDropped = [];
  /** 최근 달 목록 (YYYY-MM, 최근 먼저) */
  function recentMonths(n) {
    const r = [];
    for (let i = 0; i < n; i++) { const d = new Date(today.getFullYear(), today.getMonth() - i, 1); r.push(`${d.getFullYear()}-${pad2(d.getMonth() + 1)}`); }
    return r;
  }
  function fillScanMonth() {
    const sel = $('#scan-month'), v = sel.value;
    sel.innerHTML = '<option value="">자동 — 날짜와 요일로 판단</option>' + recentMonths(24).map((m) => `<option value="${m}">${m.slice(0, 4)}년 ${+m.slice(5)}월</option>`).join('');
    sel.value = v;
  }
  async function runOcr(files) {
    files = [...files].filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|heic|heif|webp)$/i.test(f.name));
    if (!files.length || ocrBusy) return;
    openPaste();
    ocrBusy = true;
    const st = $('#scan-status');
    $('#paste-box').hidden = true;
    $('#scan-list').innerHTML = '';
    st.className = 'status info';
    try {
      const text = await FreeOcr.readImages(files, (msg, r) => {
        st.innerHTML = `<span class="spinner" aria-hidden="true"></span> ${esc(msg)}${r > 0 && r < 1 ? ` ${Math.round(r * 100)}%` : ''}`;
      });
      $('#paste-text').value = text;
      ocrText = text;
      runPaste(true);
      if (!scanItems.length) {
        $('#paste-box').hidden = false;
        st.className = 'status';
        st.textContent = '사진에서 거래를 찾지 못했어요. 읽은 글자를 아래에 넣어 뒀으니 고쳐서 정리하기를 눌러 보세요.';
      }
    } catch (e) {
      $('#paste-box').hidden = false;
      st.className = 'status';
      st.textContent = (e && e.message) || '글자를 읽지 못했어요';
    } finally { ocrBusy = false; }
  }
  function runPaste(fromOcr) {
    const text = $('#paste-text').value;
    const st = $('#scan-status');
    if (!text.trim()) { st.className = 'status'; st.textContent = '붙여 넣은 글자가 없어요'; return; }
    const fd = $('#paste-date').value;
    scanFromImg = ocrText !== null && text === ocrText && !!(window.FreeOcr && FreeOcr.last); // 사진에서 읽은 그대로일 때만 사진 대조 검증
    const res = PasteParse.parseText(text, data.tx, today, fd ? new Date(+fd.slice(0, 4), +fd.slice(5, 7) - 1, +fd.slice(8, 10)) : null, { month: $('#scan-month').value });
    scanDropped = res.dropped || [];
    showScanResult(res);
    if (scanItems.length) { $('#paste-box').hidden = true; $('#scan-more').hidden = false; }
  }
  function showScanResult(res) {
    scanItems = res.transactions.map((t) => ({ ...t, dup: findDup(t), on: true }));
    scanItems.forEach((t) => { t.dupWeak = dupWeak(t); if ((t.dup && !t.dupWeak) || t.voided || t.own) t.on = false; }); // 이미 있는 내역·토스에서 취소된 결제는 체크 해제
    const st = $('#scan-status');
    const un = scanItems.filter((t) => t.tag === '미분류').length;
    st.className = scanItems.length ? 'status info' : 'status';
    st.textContent = scanItems.length ? `${scanItems.length}건을 가계부 모양으로 정리했어요${un ? ` (미분류 ${un}건)` : ''}. 칸을 눌러 고친 뒤 저장하세요.` : '거래를 찾지 못했어요.';
    $('#scan-note').textContent = res.note || '';
    $('#scan-save').hidden = !scanItems.length;
    $('#scan-verify').hidden = !scanItems.length;
    $('#scan-vf').hidden = true; $('#scan-vf').innerHTML = '';
    renderScan();
  }
  async function startScan(files) {
    files = [...files].filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|heic|webp)$/i.test(f.name));
    if (!files.length) return;
    const dlg = $('#scan');
    fillDescList();
    if (!dlg.open) dlg.showModal();
    $('#scan-list').innerHTML = '';
    $('#scan-note').textContent = '';
    $('#scan-save').disabled = true;
    const st = $('#scan-status');
    st.className = 'status info';
    st.innerHTML = `<span class="spinner"></span>캡처 ${files.length}장 읽는 중… 보통 10~40초 걸려요`;
    try {
      const images = await prepareImages(files);
      const r = await api('/api/scan', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ images }) })
        .catch(() => { throw new Error('서버에 연결할 수 없어요. 인터넷 연결을 확인해 주세요.'); });
      const res = await r.json().catch(() => ({}));
      if (!r.ok) {
        if (res.error === 'no-key' || res.error === 'bad-key') throw new Error('캡처 읽기를 쓰려면 Vercel 프로젝트 설정 → Environment Variables 에 ANTHROPIC_API_KEY 를 넣어야 해요.');
        throw new Error(res.message || '읽기 실패 (HTTP ' + r.status + ')');
      }
      showScanResult(res);
    } catch (e) {
      console.error(e);
      st.className = 'status';
      st.textContent = e.message;
    }
  }
  /** 이미 있는 내역(같은 금액, 날짜 ±1일)인지 */
  function findDup(t) {
    const day = (d) => Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)) / 864e5;
    const d0 = day(t.date);
    return data.tx.find((x) => x.amt === t.amount && Math.abs(day(x.date) - d0) <= 1) || null;
  }
  /** 금액·날짜는 같은데 이름이 확실히 다른 '중복 의심' (예: 가계부 '쿠팡 7,600' ↔ 캡처 '세븐일레븐 7,600') → 체크는 두고 알림만 */
  function dupWeak(t) {
    if (!t.dup) return false;
    const a = PasteParse.norm(t.desc || ''), b = PasteParse.norm(t.dup.desc || '');
    if ((a.match(/[가-힣A-Za-z]/g) || []).length < 2 || (b.match(/[가-힣A-Za-z]/g) || []).length < 2 || /[ㄱ-ㅣ]/.test(t.desc || '')) return false;
    for (let i = 0; i + 2 <= a.length; i++) if (b.includes(a.slice(i, i + 2))) return false;
    return true;
  }
  /** 캡처 결과를 가계부 월 시트 모양(B 기준일자 · C 금액 · D 사유 · E 참고 · F 메모)으로 보여 줌 */
  function renderScan() {
    const opt = (v) => TAGS.flatMap((t) => (t === '우주' ? [t, EDU] : [t])).map((t) => `<option value="${t}"${t === v ? ' selected' : ''}>${t || '(없음)'}</option>`).join('');
    const ymd = (d) => String(d || '').replace(/-/g, '');
    const groups = new Map(); // 월 시트별
    scanItems.forEach((t, i) => { const k = ymd(t.date).slice(0, 6) || '날짜?'; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(i); });
    let html = '';
    for (const [sheet, idx] of [...groups.entries()].sort()) {
      idx.sort((x, y) => (scanItems[x].date < scanItems[y].date ? -1 : scanItems[x].date > scanItems[y].date ? 1 : x - y));
      const on = idx.map((i) => scanItems[i]).filter((t) => t.on);
      const num = (t) => parseAmount(t.amount).amount || 0;
      const spend = on.filter((t) => t.tag !== '입금').reduce((x, t) => x + num(t), 0);
      const inc = on.filter((t) => t.tag === '입금').reduce((x, t) => x + num(t), 0);
      const un = on.filter((t) => t.tag === '미분류').length;
      const exists = S.byMonth.has(sheet.slice(0, 4) + '-' + sheet.slice(4));
      let prev = '';
      html += `<div class="xl">
        <div class="xl-tab">${/^\d{6}$/.test(sheet) ? `<select class="xl-month" data-act="month" data-sheet="${sheet}" aria-label="이 묶음의 달 바꾸기" title="날짜의 달이 틀렸으면 여기서 바꾸세요 (일은 그대로)">${[...new Set([sheet.slice(0, 4) + '-' + sheet.slice(4)].concat(recentMonths(24)))].sort().reverse().map((m) => `<option value="${m}"${m.replace('-', '') === sheet ? ' selected' : ''}>${m.replace('-', '')}</option>`).join('')}</select>` : `<b>${esc(sheet)}</b>`}<span>${exists ? '시트 끝에 추가' : '새 시트'}</span>${idx.some((i) => scanItems[i].autoMonth) ? `<button type="button" class="btn small month-ok" data-act="month-ok" data-sheet="${sheet}" title="캡처에는 '19일 토요일'처럼 일·요일만 있어 달을 요일로 추정했어요">${+sheet.slice(4)}월 맞음 ✓</button>` : ''}</div>
        <div class="xl-scroll"><table class="xl-grid">
          <thead><tr><th class="rn"></th><th>B</th><th>C</th><th>D</th><th>E</th><th>F</th></tr></thead>
          <tbody><tr class="xl-head"><td class="rn">1</td><td>기준일자</td><td>금액</td><td>사유</td><td>참고</td><td>메모</td></tr>
          ${idx.map((i, n) => {
            const t = scanItems[i];
            const d = ymd(t.date);
            const same = d === prev; prev = d;
            return `<tr class="${t.on ? '' : 'off'}${t.tag === '미분류' ? ' un' : ''}${t.vf ? ' vf-' + t.vf.level : ''}" data-i="${i}">
              <td class="rn"><label><input type="checkbox" data-k="on"${t.on ? ' checked' : ''} aria-label="${n + 2}행 저장"><span>${n + 2}</span></label></td>
              <td><input class="${same ? 'same' : ''}" data-k="date" inputmode="numeric" value="${esc(d)}" aria-label="기준일자"></td>
              <td><input class="num" data-k="amount" inputmode="text" value="${esc(Number.isFinite(+t.amount) ? (+t.amount).toLocaleString() : t.amount)}" aria-label="금액"></td>
              <td><input data-k="desc" list="desc-list" value="${esc(t.desc)}" aria-label="사유">${t.raw && t.raw !== t.desc ? `<small>${esc(t.raw)}</small>` : ''}${t.memo ? `<small class="memo-sm">메모 ${esc(t.memo)}</small>` : ''}${t.hint ? `<small class="hint-sm">${esc(t.hint)}</small>` : ''}</td>
              <td class="tag"><select data-k="tag" aria-label="참고">${opt(t.tag === '우주' && String(t.desc).trim() === EDU ? EDU : t.tag)}</select></td>
              <td><input data-k="memo" value="${esc(t.memo)}" aria-label="메모"></td>
            </tr>${t.vf ? vfRow(t, i) : photoRow(t, i)}${t.dup ? `<tr class="xl-note" data-i="${i}"><td class="rn"></td><td colspan="4">↑ ${t.dupWeak ? '같은 날 같은 금액이 이미 있어요(이름은 다름)' : '이미 있는 내역 같아요'}: ${esc(t.dup.date.replace(/-/g, ''))} ${esc(t.dup.desc || '')} ${won(t.dup.amt)} — ${t.dupWeak ? '다른 거래면 그대로 저장' : '저장하려면 체크'}</td><td class="xl-f"></td></tr>` : ''}`;
          }).join('')}</tbody>
        </table></div>
        <div class="xl-sum">선택 ${on.length}건 · 소비 ${won(spend)}${inc ? ` · 입금 ${won(inc)}` : ''}${un ? ` · <b class="un-badge">미분류 ${un}건</b>` : ''}</div>
      </div>`;
    }
    $('#scan-list').innerHTML = photoBar() + html;
    updateScanSave();
  }
  /* ---------- 사진 대조: 줄마다 캡처의 그 부분을 붙여 눈으로 비교 ---------- */
  let photoOn = true;
  function rowImg(t) {
    // t.img 는 파서가 넣는 '몇 번째 사진' 번호 → 미리보기 그림은 t.thumb 에 따로
    if (t.thumb === undefined) t.thumb = scanFromImg && t.src && window.FreeOcr ? FreeOcr.thumb([t.src.amt, t.src.name].filter((x) => x >= 0)) : '';
    return t.thumb;
  }
  function seenBox(t) {
    return `<label class="seen${t.seen ? ' on' : ''}"><input type="checkbox" data-k="seen"${t.seen ? ' checked' : ''}> 눈으로 확인</label>`;
  }
  function photoRow(t, i) {
    if (!photoOn || !rowImg(t)) return '';
    return `<tr class="xl-vf xl-photo${t.seen ? ' seen-row' : ''}" data-i="${i}"><td class="rn">${t.seen ? '👁' : '📷'}</td><td colspan="4">
      <img class="vf-img" decoding="async" src="${t.thumb}" alt="캡처의 이 줄"><div class="photo-cmp"><span>표: <b>${esc(t.desc || '(이름 없음)')}</b> · <b class="${t.tag === '입금' ? 'in' : ''}">${t.tag === '입금' ? '+' : '-'}${esc(Number.isFinite(+t.amount) ? (+t.amount).toLocaleString() : t.amount)}원</b> · ${esc(String(t.date || ''))}</span>${seenBox(t)}</div>
    </td><td class="xl-f"></td></tr>`;
  }
  function photoBar() {
    if (!scanFromImg || !scanItems.some((t) => t.src)) return '';
    const withImg = scanItems.filter((t) => t.src), seen = withImg.filter((t) => t.seen).length;
    return `<div class="photo-bar"><button type="button" class="btn small" data-act="photo">${photoOn ? '사진 대조 끄기' : '사진 대조 켜기'}</button>
      <span>눈으로 확인 <b>${seen}/${withImg.length}</b>${seen === withImg.length ? ' ✓' : ''}</span>
      ${photoOn && seen < withImg.length ? '<button type="button" class="btn small ghost" data-act="seen-all">모두 확인함</button>' : ''}</div>`;
  }
  /* ---------- 검증 (채점표) ---------- */
  const VF_ICON = { ok: '✓', warn: '!', bad: '✕' };
  function vfRow(t, i) {
    const img = rowImg(t) || t.vf.img;
    return `<tr class="xl-vf" data-i="${i}"><td class="rn vf-${t.vf.level}">${VF_ICON[t.vf.level]}</td><td colspan="4">
      ${img ? `<img class="vf-img" decoding="async" src="${img}" alt="캡처의 이 줄"><div class="photo-cmp"><span>표: <b>${esc(t.desc || '(이름 없음)')}</b> · <b>${t.tag === '입금' ? '+' : '-'}${esc(Number.isFinite(+t.amount) ? (+t.amount).toLocaleString() : t.amount)}원</b></span>${seenBox(t)}</div>` : ''}
      <div class="vf-chips">${t.vf.checks.map((c) => `<span class="vf-chip vf-${c.level}" title="${esc(c.msg)}">${VF_ICON[c.level]} ${esc(c.name)}${c.level !== 'ok' || c.show ? ` · ${esc(c.msg)}` : ''}</span>`).join('')}</div>
    </td><td class="xl-f"></td></tr>`;
  }
  let verifying = false;
  async function runVerify() {
    if (verifying || !scanItems.length) return;
    verifying = true;
    const btn = $('#scan-verify'), out = $('#scan-vf');
    btn.disabled = true;
    out.hidden = false;
    out.innerHTML = '<p class="status info"><span class="spinner" aria-hidden="true"></span> 검증 중… 금액을 다른 방식으로 한 번 더 읽고 있어요</p>';
    try {
      const L = scanFromImg ? FreeOcr.last : null;
      const dict = PasteParse.buildDict(data.tx);
      const norm = PasteParse.norm;
      const lv = (ok, warn) => (ok ? 'ok' : warn ? 'warn' : 'bad');
      let done = 0;
      for (const t of scanItems) {
        const checks = [];
        const amt = +t.amount;
        // ① 금액 이중 판독 (사진)
        if (L && t.src && t.src.amt >= 0 && L.lines[t.src.amt]) {
          const rr = await FreeOcr.rereadAmount(t.src.amt);
          const agree = rr.filter((v) => v === amt).length;
          const other = rr.find((v) => v != null && v !== amt);
          const wl = L.lines[t.src.amt];
          if (other != null && wl && wl.wfix && String(other).length < String(amt).length) checks.push({ name: '금액 재판독', level: 'warn', msg: `작게 다시 읽으면 ${won(other)}이지만 금액 글자 폭은 ${won(amt)} 자릿수에 맞음 — 사진과 비교` });
          else if (other != null) checks.push({ name: '금액 재판독', level: 'bad', msg: `다시 읽으니 ${won(other)}` });
          else if (agree) checks.push({ name: '금액 재판독', level: 'ok', msg: `${agree}번 다시 읽어도 ${won(amt)}` });
          else checks.push({ name: '금액 재판독', level: 'warn', msg: '다시 읽지 못함 — 사진과 비교해 주세요' });
        }
        // ② 금액 형식 (+ 글자 폭 검산: 같은 사진 금액들의 한 글자 폭으로 자릿수가 맞는지)
        const ln0 = L && t.src && L.lines[t.src.amt];
        if (!Number.isFinite(amt) || amt <= 0) checks.push({ name: '금액 형식', level: 'bad', msg: '숫자가 아님' });
        else if (t.chk) checks.push({ name: '금액 형식', level: 'bad', msg: ln0 && ln0.wbad ? '사진 속 금액 글자 폭과 읽은 자릿수가 안 맞음 — 숫자를 빠뜨렸을 수 있음' : '쉼표 자리가 이상해 추정한 값' });
        else if (ln0 && ln0.wfix) checks.push({ name: '금액 형식', level: 'warn', msg: '처음 읽은 자릿수가 글자 폭과 안 맞아 크게 다시 읽어 고친 값 — 사진과 비교' });
        else checks.push({ name: '금액 형식', level: 'ok', msg: '정상 (글자 폭과 자릿수도 맞음)' });
        // ③ 부호 (토스: 파란 글씨 = 들어온 돈)
        const ln = ln0;
        if (ln && ln.blue != null) {
          const inc = t.tag === '입금';
          checks.push(ln.blue === inc ? { name: '입금/지출', level: 'ok', msg: inc ? '파란 글씨 = 입금' : '검은 글씨 = 지출' }
            : { name: '입금/지출', level: 'bad', msg: ln.blue ? '사진은 파란 글씨(입금)인데 지출로 됨' : '사진은 검은 글씨(지출)인데 입금으로 됨' });
        }
        // ④ 날짜
        const dd = new Date(t.date);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(t.date) || isNaN(dd)) checks.push({ name: '날짜', level: 'bad', msg: '날짜 형식 오류' });
        else if (dd > today) checks.push({ name: '날짜', level: 'bad', msg: '미래 날짜' });
        else if (t.wd >= 0 && dd.getDay() !== t.wd) checks.push({ name: '날짜', level: 'bad', msg: `사진의 요일(${'일월화수목금토'[t.wd]})과 날짜가 안 맞음` });
        else if (t.guessed || /날짜 확인/.test(t.hint || '')) checks.push({ name: '날짜', level: 'warn', msg: '날짜 줄을 확실히 못 읽어 추정' });
        else if (t.autoMonth) checks.push({ name: '날짜', level: 'warn', msg: `달은 요일로 추정(${t.date.slice(0, 7)}) — 맞으면 표 위 「${+t.date.slice(5, 7)}월 맞음」` });
        else checks.push({ name: '날짜', level: 'ok', msg: '날짜 줄 확인' });
        // ⑤ 이름
        const nm = String(t.desc || '').trim();
        const e = dict.by.get(norm(nm));
        if (t.own) { /* 내 계좌 간 이체: 기본 저장 안 함 — 이름·분류 검사는 생략 */ }
        else if (!nm || /[ㄱ-ㅣ]/.test(nm) || (nm.match(/[가-힣A-Za-z]/g) || []).length < 2) checks.push({ name: '이름', level: 'bad', msg: '글자가 깨졌거나 비어 있음' });
        else if (e) checks.push({ name: '이름', level: 'ok', msg: `가계부에 ${e.n}번`, show: true });
        else checks.push({ name: '이름', level: 'warn', msg: '처음 보는 이름 — 사진과 비교' });
        // ⑥ 분류·중복·취소
        if (t.tag === '미분류' && !t.own) checks.push({ name: '분류', level: 'warn', msg: '미분류' });
        if (t.conflict) checks.push({ name: '겹친 사진', level: 'bad', msg: `다른 사진에선 ${won(t.conflict)}으로 읽힘 — 사진 보고 금액 확인` });
        if (t.dup) checks.push({ name: '중복', level: 'warn', msg: t.dupWeak ? `같은 날 같은 금액이 가계부에 있음(${t.dup.desc || '이름 없음'}) — 이름이 달라 체크는 둠` : '이미 있는 내역 같음' });
        if (t.voided) checks.push({ name: '취소', level: 'warn', msg: '토스에서 취소된 결제 — 저장 안 함' });
        if (t.own) checks.push({ name: '내 계좌 이체', level: 'warn', msg: '토스가 회색(지출 제외)으로 보여 준 내 계좌 간 이체 — 기본은 저장 안 함, 필요하면 체크' });
        let level = checks.some((c) => c.level === 'bad') ? 'bad' : checks.some((c) => c.level === 'warn') ? 'warn' : 'ok';
        if ((t.voided || (t.own && !t.on)) && level === 'bad') level = 'warn'; // 취소된 결제는 저장하지 않으니 고칠 필요 없음
        t.vf = { level, checks, img: L && t.src ? FreeOcr.thumb([t.src.amt, t.src.name].filter((x) => x >= 0)) : '' };
        done++;
        out.querySelector('p').innerHTML = `<span class="spinner" aria-hidden="true"></span> 검증 중… ${done}/${scanItems.length}`;
      }
      // 사진 단위 검사
      const img = [];
      if (L) {
        for (const im of L.images) {
          const px = im.w * im.h, bpp = im.bytes / px;
          img.push({ name: `해상도 (${im.name})`, level: lv(im.w >= 1000, im.w >= 700), msg: `${im.w}×${im.h}${im.w < 1000 ? ' — 작으면 글자를 잘못 읽기 쉬워요' : ''}` });
          if (/jpe?g/i.test(im.type) || /\.jpe?g$/i.test(im.name)) img.push({ name: '압축', level: bpp >= 0.25 ? 'ok' : 'warn', msg: bpp < 0.25 ? '많이 압축된 사진 — 원본 캡처(PNG)를 쓰면 더 정확' : '양호' });
          if (im.dark) img.push({ name: '다크 모드', level: 'ok', msg: '자동으로 뒤집어 읽음', show: true });
        }
        // 놓친 금액 줄: '…원'이 보이는데 표에 없는 줄
        const usedLi = new Set(scanItems.concat(scanDropped).map((t) => t.src && t.src.amt));
        const missed = L.lines.map((o, i) => ({ o, i })).filter(({ o, i }) => !usedLi.has(i) && /[+\-−]?\s*\d{1,3}(?:,\d{3})+\s*원/.test(o.t) && !/잔액|평소|합계/.test(o.t));
        img.push({ name: '놓친 금액 줄', level: missed.length ? 'bad' : 'ok', msg: missed.length ? `${missed.length}줄 — 아래 그림 확인` : '없음', missed });
        // 로고는 있는데 표에 없는 거래 줄: 토스는 거래마다 왼쪽에 로고가 있음 → 글자를 못 읽어 통째로 빠진 거래를 잡음
        {
          // 거래가 아닌 알림 줄('13건 캐시백 가능한 내역 받기', 혜택·쿠폰 배너)도 로고가 있음 → 빠진 거래로 치지 않음
          const BANNER = /^\s*\d+\s*건\s*$|캐시백\s*가능|받기\s*$|쿠폰|혜택\s*받|포인트\s*받|이벤트|광고/;
          const usedAny = new Set(scanItems.concat(scanDropped).flatMap((t) => (t.src ? [t.src.amt, t.src.name] : [])));
          const hs = (L.marks || []).map((m) => m.bbox.y1 - m.bbox.y0).sort((x, y) => x - y), mh = hs[hs.length >> 1] || 0;
          const lone0 = (L.marks || []).filter((m) => !L.lines.some((o, i) => o.c === m.c && Math.min(o.bbox.y1, m.bbox.y1) - Math.max(o.bbox.y0, m.bbox.y0) > 0 && (usedAny.has(i) || o.cutT || /취소/.test(o.t) || BANNER.test(o.t))));
          const lone = lone0.filter((m) => m.bbox.y1 - m.bbox.y0 >= mh * 0.85), part = lone0.filter((m) => m.bbox.y1 - m.bbox.y0 < mh * 0.85); // 덜 보이는 로고 = 제목·탭 밑에 걸린 줄
          if (L.marks && L.marks.length) img.push({ name: '로고만 있는 줄', level: lone.length ? 'bad' : 'ok', msg: lone.length ? `${lone.length}줄 — 거래 로고는 있는데 표에 없음, 아래 그림 확인` : `거래 로고 ${L.marks.length - part.length}개 모두 표에 있음`, missed: lone.map((m) => ({ i: m, o: { t: '' } })) });
          if (part.length) img.push({ name: '반쯤 가린 줄', level: 'warn', msg: `화면 위·아래에 걸려 반만 보이는 거래 ${part.length}줄 — 다른 사진에 온전히 있는지 그림 확인`, missed: part.map((m) => ({ i: m, o: { t: '' } })) });
        }
        const cutL = L.lines.map((o, i) => ({ o: { t: o.cutT }, i })).filter(({ o }) => o.t);
        if (cutL.length) img.push({ name: '잘려서 뺀 줄', level: 'warn', msg: `사진 끝·탭 메뉴에 걸려 반만 보이는 금액 ${cutL.length}줄은 넣지 않았어요 — 다른 사진에 온전히 있는지 그림 확인`, missed: cutL });
        // 날짜 순서 (토스는 최근 날짜가 위)
        const desc = [...new Set(scanItems.map((t) => t.img || 0))].every((im) => {
          const ds = scanItems.filter((t) => t.src && (t.img || 0) === im).sort((a, b) => a.src.amt - b.src.amt).map((t) => t.date);
          return ds.every((d, i) => !i || d <= ds[i - 1]);
        });
        if (L.lines.some((o) => o.blue != null)) img.push({ name: '날짜 순서', level: desc ? 'ok' : 'warn', msg: desc ? '위에서 아래로 최근→과거' : '순서가 뒤섞임 — 날짜 확인' });
      } else img.push({ name: '사진 대조', level: 'warn', msg: '붙여넣은 글자라 사진 대조 검사는 건너뜀' });
      // 점수
      const all = [...img, ...scanItems.flatMap((t) => t.vf.checks)];
      const pts = all.reduce((a, c) => a + (c.level === 'ok' ? 1 : c.level === 'warn' ? 0.5 : 0), 0);
      const score = Math.round((pts / all.length) * 100);
      const bad = scanItems.filter((t) => t.vf.level === 'bad').length, warn = scanItems.filter((t) => t.vf.level === 'warn').length;
      const grade = bad ? '확인 필요' : warn ? '대체로 정확' : '정확';
      out.innerHTML = `<div class="vf-sum vf-${bad ? 'bad' : warn ? 'warn' : 'ok'}"><b>${score}점</b> · ${grade} — ✓ ${scanItems.length - bad - warn}건 · ! ${warn}건 · ✕ ${bad}건</div>
        <table class="vf-table"><thead><tr><th>사진 검사</th><th>결과</th></tr></thead><tbody>
        ${img.map((c) => `<tr><td>${esc(c.name)}</td><td class="vf-${c.level}">${VF_ICON[c.level]} ${esc(c.msg)}${c.missed && c.missed.length ? c.missed.map(({ i, o }) => `<div class="vf-miss"><img class="vf-img" decoding="async" src="${FreeOcr.thumb([i])}" alt="놓친 줄"><small>${esc(o.t)}</small></div>`).join('') : ''}</td></tr>`).join('')}
        </tbody></table>
        <p class="hint">줄마다 아래에 캡처의 그 부분과 채점 결과가 붙어요. ✕·! 줄은 사진과 비교해 고친 뒤 저장하세요. 채점: 금액 재판독(두 방식으로 다시 읽기) · 금액 형식 · 입금/지출(글자 색) · 날짜 · 이름(가계부 기록) · 분류 · 중복.</p>`;
      renderScan();
    } catch (e) {
      out.innerHTML = `<p class="status">검증하지 못했어요: ${esc((e && e.message) || e)}</p>`;
    } finally { verifying = false; btn.disabled = false; }
  }
  function updateScanSave() {
    const n = scanItems.filter((t) => t.on).length;
    const b = $('#scan-save');
    b.disabled = !n;
    b.textContent = n ? `${n}건 저장` : '저장';
  }
  async function saveScan() {
    const txs = [];
    for (const t of scanItems.filter((x) => x.on)) {
      const a = parseAmount(t.amount);
      if (a.error) { $('#scan-status').className = 'status'; $('#scan-status').textContent = `${t.desc || '내역'}: ${a.error}`; return; }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(t.date) || isNaN(Date.parse(t.date))) { $('#scan-status').className = 'status'; $('#scan-status').textContent = `${t.desc || '내역'}: 기준일자를 20261214 처럼 적어 주세요`; return; }
      txs.push({ date: t.date, amt: a.amount, desc: String(t.desc || '').trim(), tag: t.tag, cat: t.tag || '일반', memo: String(t.memo || '').trim(), raw: t.raw || '' });
    }
    $('#scan-save').disabled = true;
    $('#scan-status').className = 'status info';
    $('#scan-status').textContent = '저장 중…';
    try {
      const saved = await txOp('addMany', { txs });
      $('#scan').close();
      toast(`${saved.length}건 저장했어요`);
      $('#paste-text').value = '';
    } catch (e) { $('#scan-status').className = 'status'; $('#scan-status').textContent = e.message; updateScanSave(); }
  }

  /* ---------- 공통 렌더 ---------- */
  function legend(cats) {
    return `<div class="legend">${cats.map((c) => `<span class="lg"><i style="background:${catColor(c)}"></i>${c}</span>`).join('')}</div>`;
  }
  function monthTip(m) {
    const s = stat(m);
    const rows = SPEND_CATS.slice().reverse().filter((c) => s.cat[c] > 0)
      .map((c) => `<div class="tip-row"><i style="background:${catColor(c)}"></i><span>${c}</span><b>${won(s.cat[c])}</b></div>`).join('');
    return `<div class="tip-title">${monthLong(m)}${s.partial ? ' (진행 중)' : ''}</div>${rows}
      <div class="tip-row total"><span>소비 합계</span><b>${won(s.spend)}</b></div>
      <div class="tip-row"><span>입금</span><b>${won(s.income)}</b></div>`;
  }
  function goMonth(m) { pref.month = m; pref.tab = 'month'; savePref(); render(); window.scrollTo({ top: 0 }); }

  function hbarList(items, opts = {}) {
    // items: [{label, value, sub, color}]
    const max = Math.max(1, ...items.map((i) => i.value));
    return `<div class="hbars">${items.map((i) => `
      <div class="hbar" ${i.tip ? `title="${esc(i.tip)}"` : ''}>
        <div class="hbar-label">${i.dot ? `<i class="dot" style="background:${i.color}"></i>` : ''}${esc(i.label)}</div>
        <div class="hbar-track"><div class="hbar-fill" style="width:${(Math.max(0, i.value) / max) * 100}%;background:${i.color || 'var(--cat-0)'}"></div>
          ${i.marker !== undefined ? `<div class="hbar-marker" style="left:${Math.min(100, (i.marker / max) * 100)}%" title="${esc(opts.markerLabel || '')}"></div>` : ''}</div>
        <div class="hbar-val">${i.valueText}${i.sub ? `<small>${i.sub}</small>` : ''}</div>
      </div>`).join('')}</div>`;
  }

  /* ---------- 대시보드 ---------- */
  function renderDash() {
    const ms = periodMonths();
    const done = completeOf(ms);
    const base = done.length ? done : ms;
    const avgSpend = avg(base.map((m) => stat(m).spend));
    const avgIncome = avg(base.map((m) => stat(m).income));
    const avgBal = avg(base.map((m) => stat(m).balance));
    const hit = base.filter((m) => stat(m).balance >= pref.target).length;
    const fixedShare = sum(base.map((m) => stat(m).cat['고정'])) / Math.max(1, sum(base.map((m) => stat(m).spend)));
    const latest = S.complete[S.complete.length - 1];
    const prev12 = S.complete.slice(-13, -1);
    const latestVsAvg = latest && prev12.length ? stat(latest).spend / avg(prev12.map((m) => stat(m).spend)) - 1 : null;

    $('#kpis').innerHTML = [
      kpi('월평균 소비', won(avgSpend), `${base.length}개월 평균`),
      kpi('월평균 입금', won(avgIncome), `월급 평균 ${man(avg(base.map((m) => stat(m).salary)))}`),
      kpi('월평균 잔액', won(avgBal), '입금 − 소비', avgBal < 0 ? 'neg' : 'pos'),
      kpi('목표잔액 달성', `${hit} / ${base.length}개월`, `목표 ${man(pref.target)} 이상 남긴 달`),
      kpi('고정비 비중', share(fixedShare), '소비 중 고정 분류'),
      latest ? kpi(`최근 마감월 (${monthLabel(latest)})`, won(stat(latest).spend), latestVsAvg === null ? '' : `직전 12개월 평균 대비 ${pct(latestVsAvg)}`, latestVsAvg > 0.1 ? 'neg' : latestVsAvg < -0.1 ? 'pos' : '') : '',
    ].join('');

    renderSavings(ms, done);
    renderYearStats();

    $('#insights').innerHTML = insights(ms).map((t) => `<li>${t}</li>`).join('') || '<li>분석할 데이터가 부족합니다.</li>';

    // 월별 소비 구성
    const faded = ms.map((m) => stat(m).partial);
    $('#legend-stack').innerHTML = legend(SPEND_CATS);
    Charts.stackedBars($('#chart-stack'), {
      labels: ms.map(monthLabel), faded,
      series: SPEND_CATS.map((c) => ({ key: c, label: c, color: catColor(c), values: ms.map((m) => stat(m).cat[c]) })),
      fmtAxis: axisMan, tipHtml: (i) => monthTip(ms[i]), onClick: (i) => goMonth(ms[i]),
    });
    // 월별 잔액
    Charts.signedBars($('#chart-balance'), {
      labels: ms.map(monthLabel), values: ms.map((m) => stat(m).balance), faded,
      posColor: 'var(--pos)', negColor: 'var(--neg)', ref: { value: pref.target, label: `목표 ${man(pref.target)}` },
      fmtAxis: axisMan, onClick: (i) => goMonth(ms[i]),
      tipHtml: (i) => { const s = stat(ms[i]); return `<div class="tip-title">${monthLong(ms[i])}${s.partial ? ' (진행 중)' : ''}</div>
        <div class="tip-row"><span>입금</span><b>${won(s.income)}</b></div><div class="tip-row"><span>소비</span><b>${won(s.spend)}</b></div>
        <div class="tip-row total"><span>잔액</span><b>${won(s.balance)}</b></div><div class="tip-row"><span>목표 대비</span><b>${won(s.balance - pref.target)}</b></div>`; },
    });
    // 분류별 월평균
    const tot = sum(base.map((m) => stat(m).spend)) || 1;
    $('#cat-bars').innerHTML = hbarList(SPEND_CATS.map((c) => {
      const t = sum(base.map((m) => stat(m).cat[c]));
      return { label: c, value: t / base.length, valueText: won(t / base.length), sub: share(t / tot), color: catColor(c), dot: true, tip: CAT_DESC[c] };
    }).sort((a, b) => b.value - a.value));

    // 큰 지출
    const big = ms.flatMap((m) => stat(m).tx).filter((t) => t.cat !== '입금' && t.cat !== '고정').sort((a, b) => b.amt - a.amt).slice(0, 10);
    $('#big-list').innerHTML = big.map((t) => `<tr><td>${t.date.slice(2).replace(/-/g, '.')}</td><td>${esc(t.desc)}</td><td>${chip(t.cat)}</td><td class="num">${won(t.amt)}</td></tr>`).join('');

    // 표 보기
    $('#month-table').innerHTML = `<thead><tr><th>월</th>${SPEND_CATS.map((c) => `<th class="num">${c}</th>`).join('')}<th class="num">소비</th><th class="num">입금</th><th class="num">잔액</th></tr></thead><tbody>${
      ms.slice().reverse().map((m) => { const s = stat(m); return `<tr data-m="${m}"><td><a href="#" data-go="${m}">${monthLabel(m)}</a>${s.partial ? ' <small>진행 중</small>' : ''}</td>${SPEND_CATS.map((c) => `<td class="num">${s.cat[c].toLocaleString()}</td>`).join('')}<td class="num b">${s.spend.toLocaleString()}</td><td class="num">${s.income.toLocaleString()}</td><td class="num ${s.balance < 0 ? 'neg' : ''}">${s.balance.toLocaleString()}</td></tr>`; }).join('')}</tbody>`;
  }
  /** 모은 돈 = 마감된 달의 (입금 − 소비) 누적. 진행 중인 달은 따로 표시 */
  function renderSavings(ms, done) {
    const all = S.complete;
    const total = sum(all.map((m) => stat(m).balance));
    const periodSaved = sum(done.map((m) => stat(m).balance));
    const cur = S.months.filter((m) => stat(m).partial);
    const curBal = sum(cur.map((m) => stat(m).balance));
    const best = all.slice().sort((a, b) => stat(b).balance - stat(a).balance)[0];
    const periodName = { '12m': '최근 12개월', all: '전체 기간' }[pref.period] || `${pref.period}년`;
    $('#savings-stats').innerHTML = `
      <div class="save-hero">
        <div class="kpi-label">지금까지 모은 돈</div>
        <div class="save-total ${total < 0 ? 'neg' : ''}">${won(total)}</div>
        <div class="kpi-sub">${all.length ? `${monthLong(all[0])} ~ ${monthLong(all[all.length - 1])} · ${all.length}개월 (입금 − 소비 누적)` : ''}</div>
      </div>
      <div class="save-sub">
        <div><div class="kpi-label">${periodName}에 모은 돈</div><b class="${periodSaved < 0 ? 'neg' : ''}">${won(periodSaved)}</b><small>${done.length}개월 · 월평균 ${man(done.length ? periodSaved / done.length : 0)}</small></div>
        ${cur.length ? `<div><div class="kpi-label">이번 달 진행 중</div><b class="${curBal < 0 ? 'neg' : ''}">${won(curBal)}</b><small>누적에는 달 마감 후 반영</small></div>` : ''}
        ${best ? `<div><div class="kpi-label">가장 많이 모은 달</div><b>${won(stat(best).balance)}</b><small>${monthLong(best)}</small></div>` : ''}
      </div>`;
    let acc = 0;
    const cum = all.map((m) => (acc += stat(m).balance));
    Charts.lineChart($('#chart-saved'), {
      labels: all.map(monthLabel), height: 200,
      series: [{ label: '누적', color: 'var(--pos)', values: cum }],
      fmtAxis: axisMan, fmtVal: won,
      tipTitle: (i) => `${monthLong(all[i])}까지 (그 달 ${won(stat(all[i]).balance)})`,
    });
  }
  function kpi(label, value, sub, tone = '') {
    return `<div class="kpi"><div class="kpi-label">${label}</div><div class="kpi-value ${tone}">${value}</div><div class="kpi-sub">${sub}</div></div>`;
  }
  function chip(cat) {
    return `<span class="chip" style="--c:${cat === '입금' ? 'var(--pos)' : catColor(cat)}">${cat}</span>`;
  }

  /** 자동 패턴 문장 */
  function insights(ms) {
    const out = [];
    const done = completeOf(ms);
    if (done.length < 2) return out;
    // 1) 최근 3개월 vs 그 이전 분류 변화
    if (S.complete.length >= 6) {
      const r3 = S.complete.slice(-3), p = S.complete.slice(-15, -3);
      const ch = SPEND_CATS.map((c) => {
        const a = avg(r3.map((m) => stat(m).cat[c])), b = avg(p.map((m) => stat(m).cat[c]));
        return { c, a, b, d: a - b };
      }).filter((x) => x.b > 0);
      ch.sort((x, y) => y.d - x.d);
      const up = ch[0], down = ch[ch.length - 1];
      if (up && up.d > 0) out.push(`최근 3개월 <b>${up.c}</b> 지출이 월평균 <b>${man(up.a)}</b>원으로, 이전 ${p.length}개월 평균(${man(up.b)})보다 <b class="neg">${man(up.d)}원 늘었습니다</b>.`);
      if (down && down.d < 0) out.push(`반대로 <b>${down.c}</b>${eun(down.c)} 월평균 ${man(down.a)}원으로 <b class="pos">${man(-down.d)}원 줄었습니다</b>.`);
    }
    // 2) 가장 많이 쓴 달 / 적게 쓴 달
    const sorted = done.slice().sort((a, b) => stat(b).spend - stat(a).spend);
    const top = sorted[0], low = sorted[sorted.length - 1];
    const topCat = SPEND_CATS.slice().sort((a, b) => stat(top).cat[b] - stat(top).cat[a])[0];
    out.push(`이 기간 소비가 가장 많은 달은 <b>${monthLong(top)}</b>(${man(stat(top).spend)}원, 가장 큰 분류 ${topCat} ${man(stat(top).cat[topCat])}원), 가장 적은 달은 <b>${monthLong(low)}</b>(${man(stat(low).spend)}원)입니다.`);
    // 3) 특수 제외 시 평균
    const noSpecial = avg(done.map((m) => stat(m).spend - stat(m).cat['특수'] - stat(m).cat['여행']));
    out.push(`특수·여행을 뺀 <b>평상시 월 소비</b>는 평균 <b>${man(noSpecial)}원</b>입니다. 특수·여행이 월평균 ${man(avg(done.map((m) => stat(m).cat['특수'] + stat(m).cat['여행'])))}원을 더합니다.`);
    // 4) 잔액 목표
    const miss = done.filter((m) => stat(m).balance < pref.target).length;
    const negs = done.filter((m) => stat(m).balance < 0).length;
    out.push(`${done.length}개월 중 <b>${done.length - miss}개월</b>이 목표잔액(${man(pref.target)})을 달성했고, 입금보다 더 쓴 달은 <b>${negs}개월</b>입니다.`);
    // 5) 최다 사용처
    const mer = merchants(ms).sort((a, b) => b.n - a.n)[0];
    if (mer) out.push(`가장 자주 쓰는 곳은 <b>${esc(mer.name)}</b> — 월평균 <b>${(mer.n / ms.length).toFixed(1)}건</b>, ${man(mer.total / ms.length)}원 (건당 평균 ${won(mer.total / mer.n)}).`);
    // 6) 요일
    const wd = weekday(ms);
    const maxD = wd.indexOf(Math.max(...wd));
    if (wd[maxD] > 0) out.push(`생활비(일반+외식배달)는 <b>${WEEK[maxD]}요일</b>에 가장 많이 씁니다 (하루 평균 ${won(wd[maxD])}).`);
    return out;
  }

  /* ---------- 패턴 계산 ---------- */
  function merchKey(desc) {
    return desc.replace(/\s+/g, '').replace(/\(.*?\)|\?/g, '') || '(사유 없음)';
  }
  function merchants(ms) {
    const map = new Map();
    for (const m of ms) for (const t of stat(m).tx) {
      if (t.cat === '입금') continue;
      const k = merchKey(t.desc);
      const o = map.get(k) || { name: k, n: 0, total: 0, months: new Set(), cats: {} };
      o.n++; o.total += t.amt; o.months.add(m); o.cats[t.cat] = (o.cats[t.cat] || 0) + 1;
      map.set(k, o);
    }
    return [...map.values()];
  }
  /** 요일별 생활비 하루 평균 (기간 내 해당 요일 수로 나눔) */
  function weekday(ms) {
    const tot = Array(7).fill(0), days = Array(7).fill(0);
    for (const m of ms) {
      const [y, mo] = m.split('-').map(Number);
      const last = new Date(y, mo, 0).getDate();
      for (let d = 1; d <= last; d++) {
        const dt = new Date(y, mo - 1, d);
        if (dt > today) break;
        days[dt.getDay()]++;
      }
      for (const t of stat(m).tx) {
        if (t.cat !== '일반' && t.cat !== '외식배달') continue;
        const [yy, mm, dd] = t.date.split('-').map(Number);
        tot[new Date(yy, mm - 1, dd).getDay()] += t.amt;
      }
    }
    return tot.map((v, i) => (days[i] ? v / days[i] : 0));
  }

  /* ---------- 연도별 통계 · 상세내역 ---------- */
  // 누를 수 있는 통계 항목 → 그 항목에 들어가는 내역
  const DRILL = {
    입금: (t) => t.cat === '입금',
    월급: (t) => t.cat === '입금' && /월급/.test(t.desc),
    소비: (t) => t.cat !== '입금',
    '소비 − 고정': (t) => t.cat !== '입금' && t.cat !== '고정',
    '소비 − 고정 − 특수': (t) => t.cat !== '입금' && t.cat !== '고정' && t.cat !== '특수',
    [EDU]: isEdu,
  };
  for (const c of SPEND_CATS) DRILL[c] = (t) => t.cat === c;
  const YEAR_KEYS = ['입금', '월급', '소비', ...SPEND_CATS.flatMap((c) => (c === '우주' ? [c, EDU] : [c]))];
  const years = () => [...new Set(S.months.map((m) => m.slice(0, 4)))];
  const yearMonths = (y) => S.months.filter((m) => m.startsWith(y));
  const yearTx = (y, key) => yearMonths(y).flatMap((m) => stat(m).tx).filter(DRILL[key]);

  /** 요약 칸 하나. 내역이 있는 항목은 버튼(누르면 그 해 상세내역) */
  function sumCell(k, v, sub, tone, month) {
    const body = `<div class="kpi-label">${k}</div><div class="sum-val ${tone || ''}">${won(v)}</div>${sub || ''}`;
    return DRILL[k] ? `<button type="button" class="sum-cell tap" data-drill="${k}" data-month="${month || ''}" title="${k} 그 해 내역 모두 보기">${body}</button>` : `<div class="sum-cell">${body}</div>`;
  }
  let statYear = '';
  function renderYearStats() {
    const ys = years();
    if (/^\d{4}$/.test(pref.period)) statYear = pref.period; // 위에서 연도를 고르면 따라감
    if (!ys.includes(statYear)) statYear = ys[ys.length - 1];
    $('#year-select').innerHTML = ys.slice().reverse().map((y) => `<option value="${y}"${y === statYear ? ' selected' : ''}>${y}년</option>`).join('');
    $('#year-prev').disabled = statYear === ys[0];
    $('#year-next').disabled = statYear === ys[ys.length - 1];
    const ms = yearMonths(statYear);
    const cells = YEAR_KEYS.map((k) => ({ k, l: yearTx(statYear, k) })).filter(({ k, l }) => l.length || k !== '미분류')
      .map(({ k, l }) => sumCell(k, sum(l.map((t) => t.amt)), `<small>${l.length.toLocaleString()}건${k === EDU ? ' · 우주에 포함' : k === '월급' ? ' · 입금에 포함' : ''}</small>`));
    const bal = sum(ms.map((m) => stat(m).balance));
    cells.push(sumCell('잔액', bal, `<small>입금 − 소비 · ${ms.length}개월${ms.some((m) => stat(m).partial) ? '(진행 중 포함)' : ''}</small>`, bal < 0 ? 'neg' : 'pos'));
    $('#year-stats').innerHTML = cells.join('');
  }
  function setStatYear(y) {
    if (!years().includes(y)) return;
    statYear = y;
    if (/^\d{4}$/.test(pref.period)) { pref.period = y; savePref(); render(); } else renderYearStats();
  }

  let drill = null; // { key, year, open: 펼친 달, id: 펼친 내역 }
  function openDrill(key, year, month) {
    drill = { key, year, id: null };
    drillMonths(month);
    renderDrill();
    const d = $('#drill');
    d.showModal();
    d.scrollTop = 0;
    const h = month && d.querySelector(`[data-dm="${month}"]`);
    if (h) d.scrollTop = Math.max(0, h.offsetTop - $('.drill-top').offsetHeight - 4);
  }
  /** 내역이 많은 항목(소비 등)은 한 달만 펼쳐 두고, 적으면 모두 펼침 */
  function drillMonths(month) {
    const l = yearTx(drill.year, drill.key);
    const ms = [...new Set(l.map((t) => t.month))].sort();
    drill.open = new Set(l.length <= 150 ? ms : [ms.includes(month) ? month : ms[ms.length - 1]]);
  }
  function renderDrill() {
    const { key, year } = drill, d = $('#drill'), y0 = d.scrollTop;
    const l = yearTx(year, key), ys = years();
    const inc = key === '입금' || key === '월급';
    const full = yearMonths(year).filter((m) => !stat(m).partial);
    const fullSum = sum(l.filter((t) => full.includes(t.month)).map((t) => t.amt));
    $('#drill-title').textContent = `${year}년 ${key}`;
    $('#drill-prev').disabled = year === ys[0];
    $('#drill-next').disabled = year === ys[ys.length - 1];
    $('#drill-sum').innerHTML = `<b class="${inc ? 'pos' : ''}">${won(sum(l.map((t) => t.amt)))}</b><span>${l.length.toLocaleString()}건${full.length ? ` · 월평균 ${won(fullSum / full.length)} (마감 ${full.length}개월)` : ''}</span>`;
    const by = new Map();
    for (const t of l) { if (!by.has(t.month)) by.set(t.month, []); by.get(t.month).push(t); }
    $('#drill-list').innerHTML = [...by.keys()].sort().reverse().map((m) => {
      const a = by.get(m), on = drill.open.has(m);
      return `<button type="button" class="drill-month" data-dm="${m}" aria-expanded="${on}"><span>${+m.slice(5)}월</span><small>${a.length}건</small><b>${won(sum(a.map((t) => t.amt)))}</b></button>`
        + (on ? sortTx(a, 'date-desc').map((t) => drillRow(t, l)).join('') : '');
    }).join('') || '<p class="empty-note">이 해에는 내역이 없습니다</p>';
    d.scrollTop = y0;
  }
  const dayOf = (t) => WEEK[new Date(+t.date.slice(0, 4), +t.date.slice(5, 7) - 1, +t.date.slice(8)).getDay()];
  const signed = (t) => (t.cat === '입금' ? '+' : '') + won(t.amt);
  function drillRow(t, l) {
    const on = drill.id === t.id;
    return `<button type="button" class="drill-row${on ? ' on' : ''}" data-tx="${esc(t.id)}" aria-expanded="${on}">
      <span class="dr-day">${+t.date.slice(5, 7)}.${+t.date.slice(8)} <small>${dayOf(t)}</small></span>
      <span class="dr-name">${esc(t.desc || '(사유 없음)')}${t.memo ? `<small>${esc(t.memo)}</small>` : ''}</span>
      <b class="${t.cat === '입금' ? 'pos' : ''}">${signed(t)}</b></button>${on ? drillDetail(t, l) : ''}`;
  }
  /** 내역 한 줄의 상세: 적힌 값 전부 + 그 해 같은 사유 내역 */
  function drillDetail(t, l) {
    const same = sortTx(l.filter((x) => x.desc === t.desc && x.cat === t.cat), 'date-desc');
    const others = same.filter((x) => x.id !== t.id);
    const rows = [
      ['날짜', `${t.date.slice(0, 4)}년 ${+t.date.slice(5, 7)}월 ${+t.date.slice(8)}일 ${dayOf(t)}요일`],
      ['금액', signed(t)], ['사유', t.desc || '—'], ['참고', t.cat === '일반' ? '없음 (일반)' : t.cat], ['메모', t.memo || '—'],
      ...(t.raw && t.raw !== t.desc ? [['캡처 원문', t.raw]] : []),
      ['적은 곳', addedLabel(t) + (t.edited ? ' · 웹에서 고침' : '')],
    ];
    return `<div class="drill-detail"><dl>${rows.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
      ${others.length ? `<div class="dd-same"><p>${drill.year}년 「${esc(t.desc || '(사유 없음)')}」 모두 ${same.length}건 · ${won(sum(same.map((x) => x.amt)))}</p>${others.slice(0, 10).map((x) => `<button type="button" data-goto="${esc(x.id)}"><span>${+x.date.slice(5, 7)}.${+x.date.slice(8)}</span><span>${esc(x.memo || '')}</span><b>${signed(x)}</b></button>`).join('')}${others.length > 10 ? `<p>최근 10건만 표시 · 나머지 ${others.length - 10}건</p>` : ''}</div>` : ''}
      <div class="btn-row"><span class="grow"></span><button type="button" class="btn" data-edit="${esc(t.id)}">수정</button></div></div>`;
  }
  function wireDrill() {
    const onCell = (e) => {
      const b = e.target.closest('[data-drill]'); if (!b) return;
      openDrill(b.dataset.drill, b.dataset.month ? b.dataset.month.slice(0, 4) : statYear, b.dataset.month);
    };
    $('#year-stats').addEventListener('click', onCell);
    $('#month-summary').addEventListener('click', onCell);
    const step = (list, y, k) => list[list.indexOf(y) + k];
    $('#year-select').addEventListener('change', (e) => setStatYear(e.target.value));
    $('#year-prev').addEventListener('click', () => setStatYear(step(years(), statYear, -1)));
    $('#year-next').addEventListener('click', () => setStatYear(step(years(), statYear, 1)));
    const d = $('#drill');
    const go = (k) => { const y = step(years(), drill.year, k); if (!y) return; drill.year = y; drill.id = null; drillMonths(); d.scrollTop = 0; renderDrill(); };
    $('#drill-prev').addEventListener('click', () => go(-1));
    $('#drill-next').addEventListener('click', () => go(1));
    $('#drill-close').addEventListener('click', () => d.close());
    d.addEventListener('click', (e) => { if (e.target === d) d.close(); }); // 바깥을 누르면 닫기
    $('#drill-list').addEventListener('click', (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.edit) { const t = data.tx.find((x) => x.id === b.dataset.edit); if (t) openEntry(t); return; }
      if (b.dataset.dm) { const m = b.dataset.dm; if (!drill.open.delete(m)) drill.open.add(m); renderDrill(); return; }
      if (b.dataset.tx) { drill.id = drill.id === b.dataset.tx ? null : b.dataset.tx; renderDrill(); return; }
      if (b.dataset.goto) { // 같은 사유의 다른 내역으로
        const t = data.tx.find((x) => x.id === b.dataset.goto); if (!t) return;
        drill.id = t.id; drill.open.add(t.month); renderDrill();
        const r = $$('#drill-list [data-tx]').find((x) => x.dataset.tx === t.id);
        if (r) d.scrollTop = Math.max(0, r.offsetTop - $('.drill-top').offsetHeight - 4);
      }
    });
  }

  /* ---------- 월별 상세 ---------- */
  function renderMonth() {
    const sel = $('#month-select');
    if (!pref.month || !S.byMonth.has(pref.month)) pref.month = S.months[S.months.length - 1];
    sel.innerHTML = S.months.slice().reverse().map((m) => `<option value="${m}" ${m === pref.month ? 'selected' : ''}>${monthLong(m)}${stat(m).partial ? ' (진행 중)' : ''}</option>`).join('');
    const m = pref.month, s = stat(m);
    const ref = S.complete.filter((x) => x < m).slice(-12);
    const ra = (f) => (ref.length ? avg(ref.map((x) => f(stat(x)))) : null);
    const cmp = (v, a, lowerIsGood = true) => {
      if (a === null || !a) return '';
      if (s.partial) return `<small>평균 ${man(a)}</small>`;
      const d = v / a - 1;
      const good = lowerIsGood ? d <= 0 : d >= 0;
      return `<small class="${Math.abs(d) < 0.05 ? '' : good ? 'pos' : 'neg'}">평균 ${man(a)} · ${pct(d)}</small>`;
    };
    const fixed = s.cat['고정'], special = s.cat['특수'];
    const eduSum = (x) => sum(x.tx.filter(isEdu).map((t) => t.amt));
    const rows = [
      ['소비', s.spend, cmp(s.spend, ra((x) => x.spend))],
      ['고정', fixed, cmp(fixed, ra((x) => x.cat['고정']))],
      ['소비 − 고정', s.spend - fixed, cmp(s.spend - fixed, ra((x) => x.spend - x.cat['고정']))],
      ['특수', special, cmp(special, ra((x) => x.cat['특수']))],
      ['소비 − 고정 − 특수', s.spend - fixed - special, cmp(s.spend - fixed - special, ra((x) => x.spend - x.cat['고정'] - x.cat['특수']))],
      ['외식배달', s.cat['외식배달'], cmp(s.cat['외식배달'], ra((x) => x.cat['외식배달']))],
      ['우주', s.cat['우주'] || 0, cmp(s.cat['우주'] || 0, ra((x) => x.cat['우주'] || 0))],
      [EDU, eduSum(s), cmp(eduSum(s), ra(eduSum)) || '<small>우주에 포함</small>'],
      ['월급', s.salary, cmp(s.salary, ra((x) => x.salary), false)],
      ['입금', s.income, cmp(s.income, ra((x) => x.income), false)],
      ['잔액', s.balance, '', s.balance < 0 ? 'neg' : 'pos'],
      ['목표잔액 − 실제잔액', s.balance - pref.target, `<small>목표 ${man(pref.target)}</small>`, s.balance - pref.target < 0 ? 'neg' : 'pos'],
    ];
    $('#month-summary').innerHTML = rows.map(([k, v, c, tone]) => sumCell(k, v, c, tone, m)).join('');
    $('#month-note').textContent = s.partial ? `진행 중인 달입니다 (${today.getMonth() + 1}월 ${today.getDate()}일 기준). 비교는 직전 ${ref.length}개월 평균.` : `비교 기준: 직전 ${ref.length}개월 평균`;

    renderMonthSaved(m, ref);

    // 분류별 (이번 달 vs 평균 마커)
    $('#month-cats').innerHTML = hbarList(SPEND_CATS.map((c) => ({
      label: c, value: s.cat[c], valueText: won(s.cat[c]), color: catColor(c), dot: true,
      marker: ref.length ? avg(ref.map((x) => stat(x).cat[c])) : undefined,
      sub: ref.length ? `평균 ${man(avg(ref.map((x) => stat(x).cat[c])))}` : '',
    })), { markerLabel: '직전 평균' });

    // 누적 곡선
    const [y, mo] = m.split('-').map(Number);
    const nd = new Date(y, mo, 0).getDate();
    const cum = (mm) => {
      const arr = Array(32).fill(0);
      for (const t of stat(mm).tx) if (t.cat !== '입금') arr[+t.date.slice(8)] += t.amt;
      const out = []; let a = 0;
      for (let d = 1; d <= 31; d++) { a += arr[d]; out.push(a); }
      return out;
    };
    const cur = cum(m).slice(0, nd);
    const lastDay = s.partial && m === thisMonth ? today.getDate() : nd;
    const ref6 = ref.slice(-6);
    const series = [];
    if (ref6.length) {
      const curves = ref6.map(cum);
      series.push({ label: `직전 ${ref6.length}개월 평균`, color: 'var(--muted-line)', values: Array.from({ length: nd }, (_, i) => avg(curves.map((c) => c[i]))), dim: true });
    }
    series.push({ label: '이번 달', color: 'var(--cat-0)', values: cur.map((v, i) => (i < lastDay ? v : null)) });
    Charts.lineChart($('#chart-cum'), {
      labels: Array.from({ length: nd }, (_, i) => `${i + 1}일`), series, fmtAxis: axisMan, fmtVal: won,
      tipTitle: (i) => `${+m.slice(5)}월 ${i + 1}일까지 누적`,
    });

    renderTxTable();
  }

  /** 월별 상세: 그 달에 모은 돈(입금 − 소비), 그 달까지 누적, 월별 막대 */
  function renderMonthSaved(m, ref) {
    const s = stat(m);
    const cumTo = sum(S.months.filter((x) => x <= m && (!stat(x).partial || x === m)).map((x) => stat(x).balance));
    const avgRef = ref.length ? avg(ref.map((x) => stat(x).balance)) : null;
    const rank = S.complete.length && !s.partial ? S.complete.slice().sort((a, b) => stat(b).balance - stat(a).balance).indexOf(m) + 1 : 0;
    const diffT = s.balance - pref.target;
    $('#month-saved-stats').innerHTML = `
      <div class="save-hero">
        <div class="kpi-label">${monthLong(m)}에 모은 돈${s.partial ? ' (진행 중)' : ''}</div>
        <div class="save-total ${s.balance < 0 ? 'neg' : ''}">${won(s.balance)}</div>
        <div class="kpi-sub">입금 ${won(s.income)} − 소비 ${won(s.spend)}</div>
      </div>
      <div class="save-sub">
        <div><div class="kpi-label">이 달까지 누적</div><b class="${cumTo < 0 ? 'neg' : ''}">${won(cumTo)}</b><small>${monthLong(S.months[0])}부터${s.partial ? ' · 진행 중인 이번 달 포함' : ''}</small></div>
        ${s.partial ? `<div><div class="kpi-label">평균·목표 비교</div><b>—</b><small>진행 중인 달이라 달이 끝나면 비교합니다</small></div>` : ''}
        ${!s.partial && avgRef !== null ? `<div><div class="kpi-label">직전 ${ref.length}개월 평균과 비교</div><b class="${s.balance - avgRef < 0 ? 'neg' : 'pos'}">${s.balance - avgRef >= 0 ? '+' : ''}${won(s.balance - avgRef)}</b><small>평균 ${won(avgRef)}</small></div>` : ''}
        ${s.partial ? '' : `<div><div class="kpi-label">목표(${man(pref.target)}) 대비</div><b class="${diffT < 0 ? 'neg' : 'pos'}">${diffT >= 0 ? '+' : ''}${won(diffT)}</b><small>${diffT >= 0 ? '목표 달성' : '목표 미달'}${rank ? ` · 전체 ${S.complete.length}개월 중 ${rank}위` : ''}</small></div>`}
      </div>`;
    // 선택한 달을 중심으로 최근 12개월 막대 (선택한 달만 진하게)
    const i = S.months.indexOf(m);
    const from = Math.max(0, Math.min(i - 6, S.months.length - 12));
    const ms = S.months.slice(from, from + 12);
    Charts.signedBars($('#chart-month-saved'), {
      labels: ms.map(monthLabel), values: ms.map((x) => stat(x).balance), faded: ms.map((x) => x !== m),
      posColor: 'var(--pos)', negColor: 'var(--neg)', ref: { value: pref.target, label: `목표 ${man(pref.target)}` },
      fmtAxis: axisMan, height: 200, onClick: (k) => { pref.month = ms[k]; savePref(); renderMonth(); },
      tipHtml: (k) => { const t = stat(ms[k]); return `<div class="tip-title">${monthLong(ms[k])}${t.partial ? ' (진행 중)' : ''}</div><div class="tip-row"><span>모은 돈</span><b>${won(t.balance)}</b></div>`; },
    });
  }

  let txFilter = { cat: '', q: '' };
  /**
   * 내역 정렬. date: 날짜 오래된 순(같은 날은 원래 순서) · date-desc: 날짜 최근 순 · added: 등록 최신 순
   * 등록 순서: 웹에서 넣은 내역(createdAt)이 가장 최근, 그다음 엑셀 내역은 시트·행 순서(아래 행일수록 나중에 적은 것)
   */
  function sortTx(list, mode) {
    const idx = new Map(list.map((t, i) => [t, i]));
    const a = list.slice();
    if (mode === 'date-desc') a.sort((x, y) => (x.date < y.date ? 1 : x.date > y.date ? -1 : idx.get(y) - idx.get(x)));
    else if (mode === 'added') {
      const key = (t) => (t.src === 'web' ? '2|' + (t.createdAt || '') : '1|' + String(t.sheet || '').padStart(16, '0') + '|' + String(t.order ?? idx.get(t)).padStart(8, '0'));
      a.sort((x, y) => { const kx = key(x), ky = key(y); return kx < ky ? 1 : kx > ky ? -1 : idx.get(y) - idx.get(x); });
    } else a.sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : idx.get(x) - idx.get(y)));
    return a;
  }
  function addedLabel(t) {
    if (t.src === 'web' && t.createdAt) {
      const d = new Date(t.createdAt);
      if (!isNaN(d)) return `웹 등록 ${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    }
    return t.src === 'web' ? '웹 등록' : `엑셀 ${t.sheet || ''}${t.order != null ? ` · ${t.order}번째` : ''}`;
  }
  function renderTxTable() {
    const s = stat(pref.month);
    const cats = ['', ...SPEND_CATS.flatMap((c) => (c === '우주' ? [c, EDU] : [c])), '입금'];
    $('#tx-filters').innerHTML = cats.map((c) => `<button class="pill ${txFilter.cat === c ? 'on' : ''}" data-cat="${c}">${c || '전체'}</button>`).join('');
    const q = txFilter.q.trim();
    const list = sortTx(s.tx.filter((t) => (!txFilter.cat || (txFilter.cat === EDU ? isEdu(t) : t.cat === txFilter.cat)) && (!q || (t.desc + ' ' + t.memo).includes(q))), pref.txOrder);
    $('#tx-sort').value = pref.txOrder;
    $('#tx-count').textContent = `${list.length}건 · ${won(sum(list.filter((t) => t.cat !== '입금').map((t) => t.amt)))}${list.some((t) => t.cat === '입금') ? ` (입금 ${won(sum(list.filter((t) => t.cat === '입금').map((t) => t.amt)))} 별도)` : ''}`;
    $('#tx-body').innerHTML = list.map((t) => {
      const [yy, mm, dd] = t.date.split('-').map(Number);
      return `<tr data-id="${esc(t.id)}" class="${t.src === 'web' ? 'web' : ''}"><td>${mm}.${dd} <small>${WEEK[new Date(yy, mm - 1, dd).getDay()]}</small></td><td>${esc(t.desc)}${t.src === 'web' ? ' <span class="web-badge">웹</span>' : t.edited ? ' <span class="edit-badge">수정</span>' : ''}${t.memo ? `<small class="memo">${esc(t.memo)}</small>` : ''}${pref.txOrder === 'added' ? `<small class="memo added">${esc(addedLabel(t))}</small>` : ''}</td><td>${chip(t.cat)}</td><td class="num ${t.cat === '입금' ? 'pos' : ''}">${t.cat === '입금' ? '+' : ''}${won(t.amt)}</td></tr>`;
    }).join('') || '<tr><td colspan="4" class="empty">내역이 없습니다</td></tr>';
  }

  /* ---------- 패턴 분석 ---------- */
  function renderPattern() {
    const ms = periodMonths();
    const done = completeOf(ms);
    const nM = ms.length;
    // 사용처 TOP
    const mer = merchants(ms).sort((a, b) => b.total - a.total).slice(0, 15);
    $('#merchant-bars').innerHTML = hbarList(mer.map((o) => {
      const mainCat = Object.entries(o.cats).sort((a, b) => b[1] - a[1])[0][0];
      return { label: o.name, value: o.total, valueText: won(o.total), sub: `${o.n}건 · ${o.months.size}/${nM}개월 · 건당 ${man(o.total / o.n)}`, color: catColor(mainCat), dot: true, tip: `주 분류: ${mainCat}` };
    }));
    // 요일
    const wd = weekday(ms);
    const order = [1, 2, 3, 4, 5, 6, 0];
    Charts.simpleBars($('#chart-weekday'), {
      labels: order.map((i) => WEEK[i]), values: order.map((i) => wd[i]), color: 'var(--cat-1)',
      fmtAxis: axisMan, height: 200, maxBar: 36,
      tipHtml: (k) => `<div class="tip-title">${WEEK[order[k]]}요일</div><div class="tip-row"><span>하루 평균 생활비</span><b>${won(wd[order[k]])}</b></div>`,
    });
    // 일자 구간
    const bins = [[1, 5], [6, 10], [11, 15], [16, 20], [21, 25], [26, 31]];
    const binTot = bins.map(() => 0);
    for (const m of done) for (const t of stat(m).tx) {
      if (t.cat === '입금' || t.cat === '고정') continue;
      const d = +t.date.slice(8);
      binTot[bins.findIndex(([a, b]) => d >= a && d <= b)] += t.amt;
    }
    const nDone = Math.max(1, done.length);
    Charts.simpleBars($('#chart-dom'), {
      labels: bins.map(([a, b]) => `${a}~${b}일`), values: binTot.map((v) => v / nDone), color: 'var(--cat-0)', fmtAxis: axisMan, height: 200, maxBar: 36,
      tipHtml: (k) => `<div class="tip-title">${bins[k][0]}~${bins[k][1]}일</div><div class="tip-row"><span>월평균 (고정 제외)</span><b>${won(binTot[k] / nDone)}</b></div>`,
    });

    // 고정비 항목
    const recent = done.slice(-6);
    const fx = new Map();
    for (const m of recent) for (const t of stat(m).tx) {
      if (t.cat !== '고정') continue;
      const k = merchKey(t.desc);
      const o = fx.get(k) || { name: t.desc, months: new Set(), total: 0, last: 0, lastM: '' };
      o.months.add(m); o.total += t.amt;
      if (m >= o.lastM) { if (m > o.lastM) o.last = 0; o.last += t.amt; o.lastM = m; }
      fx.set(k, o);
    }
    const fxl = [...fx.values()].sort((a, b) => b.total - a.total);
    $('#fixed-body').innerHTML = fxl.slice(0, 15).map((o) => `<tr><td>${esc(o.name)}</td><td class="num">${o.months.size}/${recent.length}</td><td class="num">${won(o.total / recent.length)}</td><td class="num">${won(o.last)} <small>${monthLabel(o.lastM)}</small></td></tr>`).join('') || '<tr><td colspan="4" class="empty">고정 항목 없음</td></tr>';
    $('#fixed-note').textContent = recent.length ? `최근 마감 ${recent.length}개월 (${monthLabel(recent[0])}~${monthLabel(recent[recent.length - 1])}) · 상위 ${Math.min(15, fxl.length)}/${fxl.length}개` : '';

    // 수입 구성
    const inc = new Map();
    for (const m of ms) for (const t of stat(m).tx) {
      if (t.cat !== '입금') continue;
      const k = /월급|소급|연차수당/.test(t.desc) ? (/진영/.test(t.desc) ? '진영 월급' : /보람/.test(t.desc) ? '보람 월급' : '월급(기타)') : /부모급여|아동수당|교육보조금|양육/.test(t.desc) ? '정부 지원금' : /환급|페이백|실비|환불/.test(t.desc) ? '환급·보험금' : /당근/.test(t.desc) ? '중고거래' : '기타 입금';
      inc.set(k, (inc.get(k) || 0) + t.amt);
    }
    const incl = [...inc.entries()].sort((a, b) => b[1] - a[1]);
    const incTot = sum(incl.map((x) => x[1])) || 1;
    $('#income-bars').innerHTML = hbarList(incl.map(([k, v]) => ({ label: k, value: v / nM, valueText: won(v / nM), sub: share(v / incTot), color: 'var(--pos)' })));

    // 항목 추적
    renderTrackers(ms);
  }
  function renderTrackers(ms) {
    $('#tracker-chips').innerHTML = pref.trackers.map((k, i) => `<span class="pill on">${esc(k)}<button aria-label="${esc(k)} 삭제" data-del="${i}">×</button></span>`).join('');
    const wrap = $('#trackers');
    wrap.innerHTML = '';
    const jobs = [];
    for (const k of pref.trackers) {
      const vals = ms.map((m) => sum(stat(m).tx.filter((t) => t.cat !== '입금' && (t.desc.includes(k) || t.cat === k)).map((t) => t.amt)));
      const cnt = ms.map((m) => stat(m).tx.filter((t) => t.cat !== '입금' && (t.desc.includes(k) || t.cat === k)).length);
      const done = ms.map((m, i) => (stat(m).partial ? null : vals[i])).filter((v) => v !== null);
      const card = document.createElement('div');
      card.className = 'tracker';
      card.innerHTML = `<div class="tracker-head"><b>${esc(k)}</b><span>월평균 ${won(avg(done))}</span></div><div class="tracker-chart"></div>`;
      wrap.appendChild(card);
      jobs.push(() => Charts.simpleBars(card.querySelector('.tracker-chart'), {
        labels: ms.map(monthLabel), values: vals, color: 'var(--cat-0)', fmtAxis: axisMan, height: 150, maxBar: 18,
        tipHtml: (i) => `<div class="tip-title">${esc(k)} · ${monthLong(ms[i])}</div><div class="tip-row"><span>${cnt[i]}건</span><b>${won(vals[i])}</b></div>`,
      }));
    }
    jobs.forEach((j) => j()); // 카드 배치가 끝난 뒤 폭을 재서 그림
  }

  /* ---------- 데이터 탭 ---------- */
  function renderData() {
    const meta = data.meta;
    $('#data-info').innerHTML = `
      <p><b>${esc(meta.file)}</b> · 서버 저장 ${new Date(meta.savedAt || meta.at).toLocaleString('ko-KR')} · 거래 ${data.tx.length.toLocaleString()}건 · ${S.months.length}개월 (${monthLong(S.months[0])} ~ ${monthLong(S.months[S.months.length - 1])})</p>
      <p><b>웹에서 입력한 내역</b> ${data.tx.filter((t) => t.src === 'web').length}건 — 엑셀에 옮겨 적은 뒤 엑셀을 올리면 자동으로 정리됩니다</p>
      ${(() => { const e = Object.values(data.xlEdits || {}); return e.length ? `<p><b>웹에서 고친 엑셀 내역</b> 수정 ${e.filter((x) => x.now).length}건 · 삭제 ${e.filter((x) => !x.now).length}건 — 원본 엑셀 받기에 그 칸이 바뀌어 들어가요</p>` : ''; })()}
      <p><b>사용한 시트 (${meta.used.length})</b><br><span class="sheet-list">${meta.used.map(esc).join(', ')}</span></p>
      <p><b>제외한 시트 (${meta.skipped.length})</b> — 월 이름이 아닌 시트는 참고하지 않습니다<br><span class="sheet-list muted">${meta.skipped.map(esc).join(', ') || '없음'}</span></p>
      ${meta.warnings.length ? `<p><b>자동 보정 ${meta.warnings.length}건</b></p><ul class="warn-list">${meta.warnings.slice(0, 20).map((w) => `<li>${esc(w)}</li>`).join('')}</ul>` : ''}`;
    $('#target-input').value = pref.target;
    const o = meta.original;
    $('#export-orig').disabled = !o;
    $('#export-hint').innerHTML = o
      ? `<b>원본 엑셀 + 웹 입력분</b>: 마지막으로 올린 <b>${esc(o.name)}</b>를 그대로 두고, 웹에서 입력한 내역을 해당 월 시트 마지막 줄 아래에 이어 적습니다(서식·요약 수식·다른 시트 그대로, 없는 달은 시트를 새로 만듦). 받은 파일을 폴라리스에서 이어 쓰면 됩니다.`
      : '원본 엑셀 모양 그대로 받으려면 엑셀을 한 번 다시 올려 주세요(그때부터 원본을 보관합니다). 그 전에는 아래 두 방법으로 받을 수 있어요.';
  }

  /* ---------- 전체 ---------- */
  function render() {
    $$('.tab').forEach((b) => b.setAttribute('aria-selected', b.dataset.tab === pref.tab));
    $$('.view').forEach((v) => (v.hidden = v.id !== 'view-' + pref.tab));
    $('#period-bar').hidden = !(pref.tab === 'dash' || pref.tab === 'pattern');
    $$('#period-bar .pill').forEach((b) => b.classList.toggle('on', b.dataset.p === pref.period));
    if (pref.tab === 'dash') renderDash();
    else if (pref.tab === 'month') renderMonth();
    else if (pref.tab === 'pattern') renderPattern();
    else renderData();
    if (drill && $('#drill').open) renderDrill(); // 상세내역에서 고친 값 바로 반영
  }

  function boot() {
    const has = data && data.tx && data.tx.length;
    $('#empty').hidden = !!has;
    $('#fab').hidden = !has;
    $('#fab-scan').hidden = !has;
    $('#app').hidden = !has;
    if (!has) return;
    compute();
    // 기간 버튼: 최근12개월 · 연도들 · 전체
    const years = [...new Set(S.months.map((m) => m.slice(0, 4)))].reverse();
    if (!['12m', 'all', ...years].includes(pref.period)) pref.period = '12m';
    $('#period-bar').innerHTML = `<span class="period-label">기간</span>` + [['12m', '최근 12개월'], ...years.map((y) => [y, y + '년']), ['all', '전체']]
      .map(([k, l]) => `<button class="pill" data-p="${k}">${l}</button>`).join('');
    $('#data-badge').textContent = `${monthLabel(S.months[0])} ~ ${monthLabel(S.months[S.months.length - 1])} · ${data.tx.length.toLocaleString()}건`;
    render();
  }

  /* ---------- 이벤트 ---------- */
  function wire() {
    const onFile = (e) => { const f = e.target.files[0]; if (f) importFile(f); e.target.value = ''; };
    $$('input[type=file][accept=".xlsx"]').forEach((i) => i.addEventListener('change', onFile));
    const drop = document.body;
    drop.addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('dragging'); });
    drop.addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('dragging'); });
    drop.addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('dragging'); const f = e.dataTransfer.files[0]; if (f) importFile(f); });

    wireDrill();
    wireLock();
    $('.tabs').addEventListener('click', (e) => { const b = e.target.closest('.tab'); if (!b) return; pref.tab = b.dataset.tab; savePref(); render(); });
    $('#period-bar').addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (!b) return; pref.period = b.dataset.p; savePref(); render(); });
    $('#month-select').addEventListener('change', (e) => { pref.month = e.target.value; savePref(); renderMonth(); });
    $('#month-prev').addEventListener('click', () => stepMonth(-1));
    $('#month-next').addEventListener('click', () => stepMonth(1));
    $('#tx-filters').addEventListener('click', (e) => { const b = e.target.closest('[data-cat]'); if (!b) return; txFilter.cat = b.dataset.cat; renderTxTable(); });
    $('#tx-search').addEventListener('input', (e) => { txFilter.q = e.target.value; renderTxTable(); });
    $('#tx-sort').addEventListener('change', (e) => { pref.txOrder = e.target.value; savePref(); renderTxTable(); });
    // iPhone 키보드: 아래에 붙은 시트(캡처·입력 창)가 키보드에 가리고, 페이지가 밀려 올라가면서 커서가 엉뚱한 자리에 그려지는 문제
    //  → 키보드 높이만큼 시트를 올리고, 페이지는 밀리지 않게, 입력칸을 시트 안에서 보이게 한 뒤 커서를 다시 그림
    if (window.visualViewport) {
      const vv = window.visualViewport;
      const fit = () => {
        const kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
        document.documentElement.style.setProperty('--vvh', `${Math.round(vv.height)}px`);
        document.querySelectorAll('dialog.sheet[open]').forEach((d) => { d.style.marginBottom = kb > 80 ? `${Math.round(kb)}px` : ''; });
      };
      vv.addEventListener('resize', fit);
      vv.addEventListener('scroll', fit);
    }
    document.addEventListener('focusin', (e) => {
      const el = e.target, d = el.closest && el.closest('dialog.sheet');
      if (!d || !/^(INPUT|TEXTAREA)$/.test(el.tagName)) return;
      setTimeout(() => {
        if (window.scrollY) window.scrollTo(0, 0);
        const r = el.getBoundingClientRect(), dr = d.getBoundingClientRect();
        if (r.bottom > dr.bottom - 80 || r.top < dr.top + 10) d.scrollTop += r.top - dr.top - dr.height / 3;
        d.scrollTop += 1; d.scrollTop -= 1; // 커서 다시 그리기
      }, 350);
    });
    $('#month-table').addEventListener('click', (e) => { const a = e.target.closest('[data-go]'); if (!a) return; e.preventDefault(); goMonth(a.dataset.go); });
    $('#tracker-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const v = $('#tracker-input').value.trim();
      if (v && !pref.trackers.includes(v)) { pref.trackers.push(v); saveSettings(); renderTrackers(periodMonths()); }
      $('#tracker-input').value = '';
    });
    $('#tracker-chips').addEventListener('click', (e) => { const b = e.target.closest('[data-del]'); if (!b) return; pref.trackers.splice(+b.dataset.del, 1); saveSettings(); renderTrackers(periodMonths()); });
    $('#target-input').addEventListener('change', (e) => { const v = Math.round(+e.target.value); if (v >= 0) { pref.target = v; saveSettings(); } });
    $('#fab').addEventListener('click', () => openEntry(null));
    $('#fab-scan').addEventListener('click', () => { if (AI_SCAN) return $('#scan-file').click(); openPaste(); if (window.FreeOcr) FreeOcr.warm(); }); // 달을 먼저 고를 수 있게 창만 엶
    $('#scan-month').addEventListener('change', () => { if ($('#paste-text').value.trim() && scanItems.length) runPaste(); }); // 달을 바꾸면 다시 정리
    $('#scan-more').addEventListener('click', () => (AI_SCAN ? $('#scan-file').click() : openPaste()));
    $('#paste-go').addEventListener('click', () => runPaste());
    $('#ocr-pick').addEventListener('click', () => $('#ocr-file').click());
    $('#scan-verify').addEventListener('click', () => runVerify());
    $('#scan-list').addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]'); if (!b || b.dataset.act === 'month') return;
      if (b.dataset.act === 'photo') photoOn = !photoOn;
      else if (b.dataset.act === 'month-ok') scanItems.forEach((t) => { if (String(t.date).replace(/-/g, '').slice(0, 6) === b.dataset.sheet && t.autoMonth) { t.autoMonth = false; if (t.vf) t.vf = null; } });
      else if (b.dataset.act === 'seen-all') scanItems.forEach((t) => { if (t.src) t.seen = true; });
      const y = $('#scan-list').scrollTop; renderScan(); $('#scan-list').scrollTop = y;
    });
    $('#paste-clear').addEventListener('click', () => {
      $('#paste-text').value = '';
      $('#scan-status').textContent = '';
      $('#scan-note').textContent = '';
      $('#paste-text').focus();
    });
    $('#ocr-file').addEventListener('change', (e) => { const fs = [...e.target.files]; e.target.value = ''; runOcr(fs); });
    $('#paste-clip').addEventListener('click', async () => {
      try { $('#paste-text').value = await navigator.clipboard.readText(); runPaste(); }
      catch (e) { $('#scan-status').className = 'status'; $('#scan-status').textContent = '클립보드를 읽지 못했어요. 칸을 길게 눌러 붙여넣기 해 주세요.'; }
    });
    $('#scan-file').addEventListener('change', (e) => { const fs = [...e.target.files]; e.target.value = ''; startScan(fs); });
    $('#scan-cancel').addEventListener('click', () => $('#scan').close());
    $('#scan-form').addEventListener('submit', (e) => { e.preventDefault(); saveScan(); });
    $('#scan-list').addEventListener('input', (e) => {
      const row = e.target.closest('[data-i]'); const k = e.target.dataset.k;
      if (!row || !k) return;
      const t = scanItems[+row.dataset.i];
      const v = e.target.value.trim();
      if (k === 'seen') { t.seen = e.target.checked; const y = $('#scan-list').scrollTop; renderScan(); $('#scan-list').scrollTop = y; return; }
      if (k === 'on') t.on = e.target.checked;
      else if (k === 'date') t.date = /^\d{8}$/.test(v) ? `${v.slice(0, 4)}-${v.slice(4, 6)}-${v.slice(6)}` : v;
      else if (k === 'tag') { // 교재교구를 고르면 사유=교재교구·참고=우주, 읽은 이름은 메모로 (다른 참고로 바꾸면 되돌림)
        const was = String(t.desc).trim() === EDU;
        if (v === EDU) {
          if (!was) { t.eduPrev = { desc: t.desc, memo: t.memo }; t.memo = [t.desc, t.memo].filter(Boolean).join(' · '); t.desc = EDU; }
          t.tag = '우주';
        } else {
          if (was) { const o = t.eduPrev || { desc: t.raw || '', memo: t.memo }; t.desc = o.desc; t.memo = o.memo; t.eduPrev = null; }
          t.tag = v;
        }
      } else t[k] = e.target.value;
      if (k === 'amount') t.conflict = null; // 사용자가 사진 보고 금액을 고침
      if (k !== 'on' && t.vf) { t.vf = null; row.classList.remove('vf-ok', 'vf-warn', 'vf-bad'); const nx = row.nextElementSibling; if (nx && nx.classList.contains('xl-vf')) nx.outerHTML = photoRow(t, +row.dataset.i); } // 고치면 그 줄 검증 결과는 지우고 사진만 남김
      if (k !== 'on' && k !== 'tag') { const nx = row.nextElementSibling; if (nx && nx.classList.contains('xl-photo')) { const c = nx.querySelector('.photo-cmp span'); if (c) { const tmp = document.createElement('tbody'); tmp.innerHTML = photoRow(t, +row.dataset.i); const n2 = tmp.querySelector('.photo-cmp span'); if (n2) c.innerHTML = n2.innerHTML; } } }
      if (k === 'on' || k === 'tag') { const y = $('#scan-list').scrollTop; renderScan(); $('#scan-list').scrollTop = y; }
    });
    $('#scan-list').addEventListener('change', (e) => { // 사유를 고르면 그 사유의 참고를 따라감
      if (e.target.dataset.act === 'month') { // 묶음의 달 바꾸기: 일은 그대로, 달만
        const from = e.target.dataset.sheet, to = e.target.value;
        const [y, m] = to.split('-').map(Number), last = new Date(y, m, 0).getDate();
        for (const t of scanItems) {
          if (String(t.date).replace(/-/g, '').slice(0, 6) !== from) continue;
          t.date = `${to}-${pad2(Math.min(+t.date.slice(8, 10), last))}`;
          t.dup = findDup(t); t.dupWeak = dupWeak(t); if (t.dup && !t.dupWeak) t.on = false;
          t.vf = null; t.monthSet = true; t.autoMonth = false;
        }
        const y0 = $('#scan-list').scrollTop; renderScan(); $('#scan-list').scrollTop = y0;
        return;
      }
      const row = e.target.closest('[data-i]');
      if (row && e.target.dataset.k === 'date') { renderScan(); return; }
      if (!row || e.target.dataset.k !== 'desc') return;
      const d = e.target.value.trim();
      for (let i = data.tx.length - 1; i >= 0; i--) if (data.tx[i].desc === d) {
        const tag = data.tx[i].cat === '일반' ? '' : data.tx[i].cat;
        scanItems[+row.dataset.i].tag = tag; const y = $('#scan-list').scrollTop; renderScan(); $('#scan-list').scrollTop = y; break;
      }
    });
    $('#export-orig').addEventListener('click', () => exportOriginal().catch((e) => alert('내보내기 실패: ' + e.message)));
    $('#entry-tags').addEventListener('click', (e) => { const b = e.target.closest('.pill'); if (!b) return; if (b.dataset.sub) toggleEdu(); else setTag(b.dataset.tag); });
    $('#entry-form').amount.addEventListener('input', (e) => {
      const r = parseAmount(e.target.value);
      $('#entry-preview').textContent = e.target.value && !r.error && (r.calc || /[만천]/.test(e.target.value)) ? `= ${won(r.amount)}` : '';
    });
    $('#entry-form').desc.addEventListener('change', (e) => { if (!editing) guessTag(e.target.value.trim()); setTag($('#entry-form').dataset.tag || ''); });
    $('#entry-form').addEventListener('submit', (e) => { e.preventDefault(); saveEntry(false); });
    $('#entry-more').addEventListener('click', () => saveEntry(true));
    $('#entry-cancel').addEventListener('click', () => $('#entry').close());
    $('#entry-delete').addEventListener('click', async () => {
      if (!editing || !confirm('이 내역을 지울까요?')) return;
      try { await txOp('delete', { id: editing }); $('#entry').close(); toast('지웠어요'); } catch (e) { $('#entry-msg').textContent = e.message; }
    });
    $('#entry-revert').addEventListener('click', async () => {
      if (!editing || !confirm('엑셀에 있던 원래 값으로 되돌릴까요?')) return;
      try { await txOp('revert', { id: editing }); $('#entry').close(); toast('원래대로 되돌렸어요'); } catch (e) { $('#entry-msg').textContent = e.message; }
    });
    $('#tx-body').addEventListener('click', (e) => {
      const tr = e.target.closest('tr[data-id]'); if (!tr) return;
      const t = data.tx.find((x) => x.id === tr.dataset.id); if (!t) return;
      openEntry(t);
    });
    $('#export-web').addEventListener('click', () => exportXlsx(true).catch((e) => alert('내보내기 실패: ' + e.message)));
    $('#export-all').addEventListener('click', () => exportXlsx(false).catch((e) => alert('내보내기 실패: ' + e.message)));
    $('#refresh').addEventListener('click', async () => { if (await pull()) boot(); });
    // 앱으로 돌아올 때마다(아이폰↔아이패드 전환) 바뀐 게 있으면 새로 받아 옴
    document.addEventListener('visibilitychange', async () => { if (document.visibilityState === 'visible' && (await pull(true))) boot(); });
    // 화면 모드: 자동(기기 설정) → 라이트 → 다크 → 나이트 → 자동
    $('#theme-toggle').addEventListener('click', () => {
      const order = ['', 'light', 'dark', 'night'];
      pref.theme = order[(order.indexOf(pref.theme || '') + 1) % order.length]; savePref(); applyTheme();
      toast(`${THEME_NAME[pref.theme || '']} 모드`);
    });
    let rt;
    window.addEventListener('resize', () => { clearTimeout(rt); rt = setTimeout(() => data && S && render(), 150); });
  }
  function stepMonth(k) {
    const i = S.months.indexOf(pref.month) + k;
    if (i < 0 || i >= S.months.length) return;
    pref.month = S.months[i]; savePref(); renderMonth();
  }
  const THEME_NAME = { '': '자동', light: '라이트', dark: '다크', night: '나이트' };
  const THEME_ICON = { '': '◐', light: '☀', dark: '☾', night: '★' };
  function applyTheme() {
    if (pref.theme) document.documentElement.dataset.theme = pref.theme;
    else delete document.documentElement.dataset.theme;
    const b = $('#theme-toggle');
    if (b) { const n = THEME_NAME[pref.theme || ''] || '자동'; b.textContent = THEME_ICON[pref.theme || ''] || '◐'; b.title = b.ariaLabel = `화면 모드: ${n} (누르면 바뀜)`; b.setAttribute('aria-label', b.title); }
    const tc = document.querySelector('meta[name="theme-color"]');
    if (tc) tc.content = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim() || '#f5f6f8';
    if (data && S) render(); // 첫 계산(boot) 전에는 그리지 않음 — 다시 열 때 멈추던 원인
  }

  let toastTimer;
  function toast(msg) {
    const t = $('#toast');
    t.textContent = msg; t.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (t.hidden = true), 3500);
  }

  // 예기치 못한 오류는 화면에 표시 (빈 화면으로 멈추지 않게)
  function showFatal(msg) {
    const t = $('#toast');
    t.textContent = '화면을 그리다 오류가 났어요: ' + (msg || '알 수 없음') + ' — ↻ 버튼을 눌러 보세요';
    t.hidden = false;
  }
  window.addEventListener('error', (e) => showFatal(e.message));
  window.addEventListener('unhandledrejection', (e) => showFatal(e.reason && e.reason.message));

  wire();
  applySettings();
  applyTheme();
  boot(); // 이 기기 사본으로 먼저 그리고
  pull().then((changed) => { if ($('#lock').hidden && (changed || !data)) boot(); }); // 서버 최신본 받아서 다시 그림
})();

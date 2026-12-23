/* 캡처 사진 → 글자 (무료, 폰 안에서 처리)
   인식 엔진을 이 사이트에서 직접 내려받아 브라우저 안에서 돌립니다. 사진은 서버로 가지 않아요.
   기본은 PaddleOCR 한국어 모델(js/ocr-worker.js, 약 20MB), 그것이 안 켜지는 기기만 Tesseract(약 5MB).
   처음 한 번만 받고, 그다음부터는 기기에 저장된 것을 씁니다. */
(function () {
  'use strict';
  const BASE = new URL('vendor/tess/', document.baseURI).href;
  let libP = null, workerP = null, onProg = null;

  function loadLib() {
    if (window.Tesseract) return Promise.resolve();
    if (!libP) libP = new Promise((ok, no) => {
      const s = document.createElement('script');
      s.src = BASE + 'tesseract.min.js';
      s.onload = ok;
      s.onerror = () => { libP = null; no(new Error('글자 인식 엔진을 받지 못했어요. 인터넷 연결을 확인해 주세요.')); };
      document.head.appendChild(s);
    });
    return libP;
  }
  // 금액·한글은 한글 전용(영문을 섞으면 '원'을 숫자·기호로 읽음), 영문이 섞인 이름 줄(TESLA, MY(K-패스))만 한글+영문으로 다시 읽음
  let worker2P = null;
  function worker2() {
    if (!worker2P) worker2P = makeWorker(['kor', 'eng']).catch((e) => { worker2P = null; throw e; });
    return worker2P;
  }
  function makeWorker(langs) {
    return loadLib().then(() => window.Tesseract.createWorker(langs, 1, {
      workerPath: BASE + 'worker.min.js',
      corePath: BASE,
      langPath: BASE + 'lang',
      gzip: true,
      workerBlobURL: false,
      logger: (m) => onProg && onProg(m),
    })).then(async (w) => {
      await w.setParameters({ preserve_interword_spaces: '1', tessedit_pageseg_mode: '7' });
      return w;
    });
  }
  function worker() {
    if (!workerP) workerP = loadLib().then(() => window.Tesseract.createWorker(['kor'], 1, {
      workerPath: BASE + 'worker.min.js',
      corePath: BASE,
      langPath: BASE + 'lang',
      gzip: true,
      workerBlobURL: false,
      logger: (m) => onProg && onProg(m),
    })).then(async (w) => {
      await w.setParameters({ preserve_interword_spaces: '1', tessedit_pageseg_mode: '4' }); // 4: 한 단 글 (화면 캡처에 가장 안정적)
      return w;
    }).catch((e) => { workerP = null; throw e; });
    return workerP;
  }

  /* ---------- 새 엔진: PaddleOCR 한국어 (js/ocr-worker.js). 켜지지 않는 기기에서는 위 Tesseract 로 ---------- */
  let ppP = null;
  function ppEngine() {
    if (!ppP) ppP = new Promise((ok, no) => {
      if (window.__ocrForceTess || ppDead || !window.Worker || !window.DecompressionStream) { no(new Error('이 브라우저는 새 엔진을 쓸 수 없음')); return; }
      const wk = new Worker('js/ocr-worker.js?v=' + (/v=(\d+)/.exec((document.querySelector('script[src*="js/ocr.js"]') || {}).src || '') || [0, 0])[1]);
      const wait = new Map();
      let seq = 0, dog = 0;
      const die = (er) => { clearTimeout(dog); wk.terminate(); ppDead = true; ppP = null; wait.forEach((w) => w.n(er)); wait.clear(); no(er); };
      const feed = () => { clearTimeout(dog); if (wait.size) dog = setTimeout(() => die(new Error('글자 인식 엔진이 응답하지 않음')), window.__ocrDog || 60000); }; // 메모리 부족 등으로 조용히 멈춘 경우
      const call = (op, im, prog, box) => new Promise((y, n) => {
        const id = ++seq;
        wait.set(id, { y, n, prog });
        wk.postMessage({ id, op, im, box }, im ? [im.d.buffer] : []);
        feed();
      });
      wk.onmessage = (e) => {
        const m = e.data, w = wait.get(m.id);
        if (!w) return;
        if (m.prog == null) wait.delete(m.id);
        feed();
        if (m.prog != null) { if (w.prog) w.prog(m.prog); return; }
        if (m.err) w.n(new Error(m.err)); else w.y(m.res);
      };
      wk.onerror = (e) => die(new Error((e && e.message) || '글자 인식 엔진 오류'));
      const px = (c) => ({ w: c.width, h: c.height, d: c.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, c.width, c.height).data });
      const eng = {
        pp: true,
        page: (c, prog) => call('page', px(c), prog),
        setParameters: async () => {},
        recognize: async (c) => { const r = await call('line', px(c)); return { data: { text: r.text, cs: r.cs } }; }, // 한 줄 (Tesseract 와 같은 모양)
      };
      call('init', null, (r) => ppProg && ppProg(r)).then(() => ok(eng), (e) => { clearTimeout(dog); wk.terminate(); no(e); });
    }).catch((e) => { console.warn('새 글자 인식 엔진을 못 켬 → 예비 엔진', e); ppP = null; throw e; });
    return ppP;
  }
  let ppProg = null, ppDead = false;
  const engine = () => ppEngine().catch(() => worker());

  /** 새 엔진으로 한 장 읽기 → 화면의 줄 목록 (모양은 readCanvas 와 같음) */
  async function readCanvasPP(w, c, prog) {
    const W = c.width, MNY = /[+\-−–]?\s*\d[\d,.]*\s*원/;
    const bs = (await w.page(c.color, prog)).map((b) => { const p = b.text.length - b.text.trimStart().length; return { ...b, text: b.text.trim(), lead: p }; }).filter((b) => b.text);
    // 글자 칸 시작점: 부호 붙은 금액이 가장 많이 시작하는 x (토스는 왼쪽 로고, 그 오른쪽에 금액·이름)
    let edge = 0;
    {
      const xs = bs.filter((b) => /^[+\-−–]?\s*\d[\d,.]*\s*원/.test(b.text)).map((b) => b.x0).filter((x) => x > W * 0.08 && x < W * 0.4);
      let bn = 0;
      for (const x of xs) { const g = xs.filter((y) => Math.abs(y - x) < W * 0.012); if (g.length > bn) { bn = g.length; edge = g.reduce((a, y) => a + y, 0) / g.length; } }
      const names = bs.filter((b) => edge && Math.abs(b.x0 - edge) < W * 0.015 && !MNY.test(b.text)).length;
      if (bn < 2 && !(bn === 1 && names >= 1)) edge = 0;
      edge = Math.round(edge);
    }
    const useEdge = edge > 0;
    const marks = useEdge ? rowMarks(c, edge) : [];
    const logo = useEdge ? logoMask(c, edge) : null;
    const keep = [];
    for (const b of bs) {
      if (useEdge && b.x1 < edge + 6) {
        // 로고 칸 안의 글자: 로고 높이면 로고 글자(coupang), 아니면 날짜 줄 조각
        const cy = Math.round((b.y0 + b.y1) / 2);
        if (logo[Math.min(c.height - 1, cy)] || marks.some((m) => cy > m.y0 - 4 && cy < m.y1 + 4)) continue;
      } else if (useEdge && b.x0 < edge - 20 && marks.some((m) => Math.min(m.y1, b.y1) - Math.max(m.y0, b.y0) > (b.y1 - b.y0) * 0.5)) {
        // 로고와 글자가 한 덩어리로 잡힘 → 글자 칸부터 다시 읽기
        const r = await lineOf(w, c.color, { x0: edge - 6, y0: b.y0, x1: b.x1, y1: b.y1 }, 1);
        if (!r.text.trim()) continue;
        { const kx = (b.x1 - edge + 6) / lineW; Object.assign(b, { x0: edge - 6, text: r.text.trim(), cs: r.cs.map((q) => ({ ...q, x: edge - 6 + q.x * kx })) }); }
      }
      keep.push(b);
    }
    // 놓친 글자 줄: 글자(잉크)가 있는데 아무 덩어리로도 안 잡힌 띠 → 그 띠만 다시 읽기
    //  (연한 날짜 줄을 놓치면 아래 거래가 모두 윗날짜로 들어가고, 겹친 사진의 중복도 못 거름)
    if (useEdge) {
      const g = c.color.getContext('2d', { willReadFrequently: true });
      for (const [zx0, zx1, isLeft] of [[34, edge - 14, true], [edge - 2, W - 40, false]]) {
        const zw = Math.round(zx1 - zx0), H = c.height, d = g.getImageData(Math.round(zx0), 0, zw, H).data;
        const lum = (i) => d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
        const on = new Uint8Array(H), right = new Int32Array(H);
        for (let y = 0; y < H; y++) {
          if (isLeft && logo[y]) continue;
          const bg = lum((y * zw + zw - 1) * 4); let n = 0;
          for (let x = 0; x < zw; x++) if (Math.abs(lum((y * zw + x) * 4) - bg) > 40) { n++; right[y] = x; }
          on[y] = n >= 2 && n < zw * 0.9 ? 1 : 0;
        }
        for (let y = 0, y0 = -1, gap = 0; y <= H; y++) {
          if (y < H && on[y]) { if (y0 < 0) y0 = y; gap = 0; continue; }
          if (y0 < 0 || (y < H && ++gap <= 3)) continue;
          const y1 = y - gap, bh = y1 - y0, a = y0;
          y0 = -1; gap = 0;
          if (bh < W * 0.015 || bh > W * 0.07 || (c.imgTop != null && a <= c.imgTop + 3) || (c.imgBot != null && y1 >= c.imgBot - 3)) continue;
          if (keep.some((b) => b.x1 > zx0 && b.x0 < zx1 && Math.min(b.y1, y1) - Math.max(b.y0, a) > 0.4 * Math.min(bh, b.y1 - b.y0))) continue;
          let rx = 0; for (let k = a; k < y1; k++) rx = Math.max(rx, right[k]);
          const bx = { x0: zx0 - 8, y0: a - 8, x1: isLeft ? edge + W * 0.42 : zx0 + rx + 12, y1: y1 + 8 };
          const r = await lineOf(w, c.color, bx, 1), t = r.text.trim();
          const p = r.cs.length ? r.cs.reduce((s, q) => s + q.p, 0) / r.cs.length : 0;
          if (window.__ocrDbg) console.log('edge miss', isLeft, a, y1, t, p.toFixed(2));
          if (isLeft ? !/\d{1,2}\s*일|요일/.test(t) : p < 0.85 || t.length < 2) continue;
          const kx = (bx.x1 - bx.x0) / lineW;
          keep.push({ x0: bx.x0 + 8, y0: a - 4, x1: isLeft ? Math.max(edge + 20, bx.x0 + r.cs[r.cs.length - 1].x * kx + 14) : bx.x1, y1: y1 + 4, text: t, cs: r.cs.map((q) => ({ ...q, x: bx.x0 + q.x * kx })) });
        }
      }
    }
    // 같은 높이의 덩어리를 한 줄로 (이름 왼쪽·금액 오른쪽인 다른 앱 화면, 두 덩어리로 갈라진 줄)
    keep.sort((a, b) => a.y0 + a.y1 - b.y0 - b.y1);
    const rows = [];
    for (const b of keep) {
      const r = rows.find((q) => q.some((o) => Math.min(o.y1, b.y1) - Math.max(o.y0, b.y0) > 0.55 * Math.min(o.y1 - o.y0, b.y1 - b.y0)));
      if (r) r.push(b); else rows.push([b]);
    }
    const out = [];
    for (const r of rows) {
      r.sort((a, b) => a.x0 - b.x0);
      const bx = { x0: Math.min(...r.map((b) => b.x0)), y0: Math.min(...r.map((b) => b.y0)), x1: Math.max(...r.map((b) => b.x1)), y1: Math.max(...r.map((b) => b.y1)) };
      let t = wonFix(r.map((b) => b.text).join('  ').replace(/\s+[>›»]\s*$/, '')) /* 줄 끝 '>' 아이콘 */, blue = null, chk = false, fit = null;
      const left = useEdge && bx.x0 < edge - 20;
      const cs = r.flatMap((b) => b.cs);
      const isAmt = /\d\s*원/.test(t) && !/[가-힣]{2}/.test(t.replace(/원/g, ''));
      if (left && /\d\s*원/.test(t)) t = '합계 ' + t.replace(/[+\-−]\s*(?=\d)/g, ''); // 날짜 줄 칸의 금액 = 합계
      else if (useEdge && isAmt) {
        const ib = inkBox(c, bx, edge);
        blue = ib.blue;
        const got = lastAmt(t);
        // 숫자 하나라도 덜 확실하거나 쉼표 자리가 틀리면 다르게 잘라 두 번 더 읽고 다수결
        const low = cs.some((q) => /[\d,]/.test(q.c) && q.p < 0.9);
        let num = got;
        if (!got || low) {
          const v = got ? [got] : [];
          for (const [pad, k] of [[5, 2], [0, 1.5], [9, 1]]) { const n = lastAmt(wonFix((await lineOf(w, c.color, { x0: bx.x0 - pad, y0: bx.y0 - pad, x1: bx.x1 + pad, y1: bx.y1 + pad }, k)).text)); if (n) v.push(n); }
          const cnt = new Map(); v.forEach((n) => cnt.set(n, (cnt.get(n) || 0) + 1));
          const top = [...cnt].sort((a, b) => b[1] - a[1])[0];
          if (top) num = top[0];
          if (!top || top[1] < 3) chk = true;
        }
        // 글자 폭 검산용: 마지막 금액의 첫 글자부터 끝까지의 폭 (취소선 그은 원래 금액은 빼고, 부호가 안 적힌 파란 금액은 부호 없이)
        if (num) {
          let i = cs.length - 1, dig = 0;
          while (i >= 0 && !/\d/.test(cs[i].c)) i--;
          for (; i >= 0 && /[\d,.]/.test(cs[i].c); i--) dig++;
          const sg = i >= 0 && /[+\-−–=]/.test(cs[i].c);
          const first = sg ? i : i + 1, avgW = cs.length > 2 ? (bx.x1 - cs[first].x) / (cs.length - first) : 0;
          if (dig) fit = { sign: sg, px: first === 0 ? bx.x1 - bx.x0 : bx.x1 - cs[first].x + avgW * 0.45 };
        }
        if (num) t = (blue ? '+' : '-') + num + '원' + (chk ? ' [금액 확인]' : '') + (!blue && ib.grey ? ' [회색]' : '');
        else t += ' [금액 확인]';
      } else if (useEdge && left && /요일|일\s*[월화수목금토일]\S?$/.test(t) && !/\d{1,2}\s*일/.test(t)) {
        const r2 = await lineOf(w, c.color, { x0: bx.x0 - 14, y0: bx.y0 - 6, x1: bx.x1 + 8, y1: bx.y1 + 6 }, 2);
        t = /^\D{0,2}\d{1,2}\s*일/.test(r2.text.trim()) ? r2.text.trim() : '[날짜 줄 못 읽음]';
      }
      out.push({ t, y: (bx.y0 + bx.y1) / 2, bbox: bx, blue, c, left: left ? bx : null, lb: bx, fit, p: cs.length ? cs.reduce((a, q) => a + q.p, 0) / cs.length : 0 });
    }
    // 사진 위·아래 끝에 걸려 글자가 잘린 줄: 금액이면 '잘린 줄'로 따로 보여 주고, 흐릿하게 읽힌 이름은 버림
    for (const o of out) {
      const top = c.imgTop != null && o.bbox.y0 <= c.imgTop + 3, bot = c.imgBot != null && o.bbox.y1 >= c.imgBot - 3;
      if (!top && !bot) continue;
      if (/^[+\-−–=]?\s*\d[\d,. ]{2,}/.test(o.t) && !/\d\s*원/.test(o.t)) { o.cut = true; continue; }
      if (!/\d\s*원/.test(o.t) && (o.p < 0.9 || /[ㄱ-ㅣ]/.test(o.t) || o.t.trim().length < 2)) o.drop = true;
    }
    // 로고는 있는데 금액 줄이 없는 자리: 그 띠를 직접 읽어 봄
    for (const m of marks) {
      if (out.some((o) => /\d\s*원|금액 확인|건/.test(o.t) && Math.min(o.bbox.y1, m.y1) - Math.max(o.bbox.y0, m.y0) > -10)) continue;
      const h = m.y1 - m.y0, y0 = Math.max(0, m.y0 - h * 0.25), y1 = m.y0 + h * 0.5;
      const t = wonFix((await lineOf(w, c.color, { x0: edge - 6, y0, x1: Math.min(W, edge + W * 0.45), y1 }, 1)).text.trim()), n = lastAmt(t);
      if (n) { const bx = { x0: edge, y0, x1: edge + W * 0.3, y1 }, ib = inkBox(c, bx, edge); out.push({ t: (ib.blue ? '+' : '-') + n + '원 [금액 확인]', y: (y0 + y1) / 2, bbox: bx, blue: ib.blue, c, lb: bx, rescued: true }); }
    }
    out.sort((a, b) => a.y - b.y);
    return finish(w, c, out, useEdge, edge);
  }
  const lastAmt = (t) => { const a = [...String(t).matchAll(/(\d[\d,.\s]*\d|\d)\s*원/g)], n = a.length ? a[a.length - 1][1].replace(/\s/g, '').replace(/\./g, ',') : ''; return /^\d{1,3}(?:,\d{3})*$/.test(n) && !/^0\d/.test(n) ? n : null; };
  let lineW = 1;
  /** 사진의 한 부분만 k배로 키워 한 줄 읽기 */
  async function lineOf(w, src, b, k) {
    const x0 = Math.max(0, Math.floor(b.x0)), y0 = Math.max(0, Math.floor(b.y0)), cw = Math.max(4, Math.min(src.width, Math.ceil(b.x1)) - x0), ch = Math.max(4, Math.min(src.height, Math.ceil(b.y1)) - y0);
    const cc = document.createElement('canvas');
    cc.width = Math.round(cw * k); cc.height = Math.round(ch * k);
    cc.getContext('2d').drawImage(src, x0, y0, cw, ch, 0, 0, cc.width, cc.height);
    lineW = cc.width;
    return (await w.recognize(cc)).data;
  }
  /** 금액 글자 색: blue = 들어온 돈, grey = 토스가 지출에서 뺀 흐린 글씨 */
  function inkBox(c, bx, edge) {
    const x0 = Math.max(0, Math.round(Math.max(bx.x0, edge - 2))), y0 = Math.max(0, Math.round(bx.y0)), ww = Math.max(1, Math.round(bx.x1) - x0), hh = Math.max(1, Math.round(bx.y1) - y0);
    const d = c.color.getContext('2d', { willReadFrequently: true }).getImageData(x0, y0, ww, hh).data;
    let ink = 0, blue = 0; const v = [];
    for (let i = 0; i < d.length; i += 4) {
      const r = d[i], g = d[i + 1], b = d[i + 2], l = r * 0.299 + g * 0.587 + b * 0.114;
      if (c.dark ? l < 70 : l > 200) continue;
      ink++; v.push(l); if (b > r + 50 && b > g + 20) blue++;
    }
    if (ink <= 20) return { blue: null, grey: false };
    v.sort((a, b) => (c.dark ? b - a : a - b));
    const k = Math.max(5, Math.round(v.length * 0.3)); let m = 0; for (let i = 0; i < k && i < v.length; i++) m += v[i]; m /= Math.min(k, v.length);
    return { blue: blue / ink > 0.35, grey: v.length >= 40 && (c.dark ? m < 165 : m > 110) };
  }

  async function loadBitmap(file) {
    if (window.createImageBitmap) { try { return await createImageBitmap(file); } catch (e) { /* 아래 방법으로 */ } }
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      await new Promise((ok, no) => { img.onload = ok; img.onerror = () => no(new Error('사진을 열 수 없어요')); img.src = url; });
      return img;
    } finally { setTimeout(() => URL.revokeObjectURL(url), 1000); }
  }

  /** 인식이 잘 되도록: 흑백, 어두운 화면(다크 모드)은 뒤집기, 대비 올리기, 글자가 작으면 키우기.
      아주 긴 캡처는 겹치게 잘라서 넘깁니다. */
  function prepare(bmp) {
    const w0 = bmp.width, h0 = bmp.height;
    const O = Object.assign({ width: 0, contrast: 1.5, white: 215 }, window.__ocrOpt || {});
    const sc = O.width ? O.width / w0 : w0 < 1000 ? 1200 / w0 : w0 > 1800 ? 1500 / w0 : 1;
    const w = Math.round(w0 * sc), h = Math.round(h0 * sc);
    const parts = [];
    const STEP = 3600, SPAN = 4000;
    for (let y = 0; y < h; y += STEP) {
      const y1 = Math.min(h, y + SPAN);
      const P = 24; // 가장자리 여백: 맨 위·아래 줄('13일 일요일')이 잘려 읽히지 않게
      const c = document.createElement('canvas');
      c.width = w + P * 2; c.height = y1 - y + P * 2;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(bmp, 0, y / sc, w0, (y1 - y) / sc, P, P, w, y1 - y);
      const im = g.getImageData(P, P, w, y1 - y), d = im.data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
      const dark = sum / (d.length / 4) < 110;
      const raw = document.createElement('canvas'); // 대비 처리 전 사본: 연한 회색 글씨('13일 일요일') 다시 읽기용
      raw.width = c.width; raw.height = c.height;
      { const rg = raw.getContext('2d'); rg.filter = dark ? 'invert(1)' : 'none'; rg.drawImage(c, 0, 0); }
      const color = document.createElement('canvas'); // 원래 색: 파란 금액(들어온 돈) 구분용
      color.width = c.width; color.height = c.height;
      color.getContext('2d').drawImage(c, 0, 0);
      c.color = color; c.dark = dark;
      for (let i = 0; i < d.length; i += 4) {
        // 밝은 화면은 밝기, 어두운 화면은 가장 밝은 채널 기준으로 뒤집기 (다크 모드의 파란 +금액이 흐려지지 않게)
        let v = dark ? 255 - Math.max(d[i], d[i + 1], d[i + 2]) : d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
        v = (v - 128) * O.contrast + 128; // 대비
        if (v > O.white) v = 255; // 옅은 회색 배경·구분선 지우기
        d[i] = d[i + 1] = d[i + 2] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
      g.putImageData(im, P, P);
      c.raw = raw;
      c.imgTop = y === 0 ? P : null; c.imgBot = y1 >= h ? c.height - P : null; // 진짜 사진 끝(여백 안쪽)
      // 나눠 읽는 긴 캡처: 겹치는 400px 은 가운데를 기준으로 한쪽에서만 씀 (같은 줄이 두 번 나오지 않게)
      c.keep = [y > 0 ? P + (SPAN - STEP) / 2 : -Infinity, y1 < h ? P + STEP + (SPAN - STEP) / 2 : Infinity];
      parts.push(c);
      if (y1 >= h) break;
    }
    return parts;
  }

  let quiet = false;
  /**
   * 한 장 읽기. 토스처럼 왼쪽에 로고가 있는 화면은 로고가 같은 줄의 금액 인식을 망치므로,
   * 글자 칸이 시작하는 x(가장 흔한 줄 시작점)를 찾아 로고가 섞인 줄만 그 오른쪽을 잘라 다시 읽습니다.
   */
  async function readCanvas(w, c) {
    await w.setParameters({ tessedit_pageseg_mode: '4' });
    const r = await w.recognize(c, {}, { blocks: true, text: true });
    const lines = [];
    for (const b of r.data.blocks || []) for (const p of b.paragraphs) for (const l of p.lines) lines.push(l);
    if (!lines.length) return r.data.text || '';
    lines.sort((a, b) => (a.bbox.y0 + a.bbox.y1) - (b.bbox.y0 + b.bbox.y1)); // 화면 위→아래 순서 (엔진이 가끔 순서를 섞음)
    // 글자 칸 시작점: 확신도 높은 줄들의 시작 x 중 가장 흔한 값
    const W = c.width, cnt = new Map();
    for (const l of lines) if (l.confidence >= 80) { const k = Math.round(l.bbox.x0 / 8); cnt.set(k, (cnt.get(k) || 0) + 1); }
    let edge = 0, best = 0;
    for (const [k, n] of cnt) if (n > best || (n === best && k * 8 < edge)) { best = n; edge = k * 8; }
    // 더 확실한 기준: 부호 붙은 금액 낱말('-8,800원')이 시작하는 x (토스는 금액이 늘 글자 칸 맨 앞)
    {
      const ac = new Map();
      for (const l of lines) for (const x of l.words || []) if (/^[+\-−–]\d[\d,]*(?:원)?$/.test(x.text.trim()) || /^[+\-−–]\d[\d,]*\d원/.test(x.text.trim())) { const k = Math.round(x.bbox.x0 / 8), e = ac.get(k) || { n: 0, min: 1e9 }; e.n++; e.min = Math.min(e.min, x.bbox.x0); ac.set(k, e); }
      let ab = 0, ae = 0;
      for (const [, e] of ac) if (e.n > ab || (e.n === ab && e.min < ae)) { ab = e.n; ae = e.min; }
      if (ab >= 2 && ae > W * 0.08 && ae < W * 0.4) { edge = ae; best = Math.max(best, 3); }
      else {
        // 부호 금액이 모자라면(취소 줄이 많은 화면): '이름 | 카드' 줄과 '…원' 금액 낱말이 시작하는 x로
        const pc = new Map();
        for (const l of lines) {
          const ws = (l.words || []).filter((x) => x.text.trim());
          const amtW = ws.find((x) => /\d[\d,]*원$/.test(x.text.trim()));
          const pipeL = /[|ㅣ]/.test(l.text) && ws.length >= 3;
          const xs = [];
          if (amtW) xs.push(ws.slice(0, ws.indexOf(amtW) + 1).filter((x) => /^[+\-−–~\d]/.test(x.text.trim()))[0] || amtW);
          if (pipeL) xs.push(ws.find((x) => /[가-힣A-Za-z]{2}/.test(x.text)) || ws[0]);
          for (const x of xs) { if (!x) continue; const k = Math.round(x.bbox.x0 / 8), e = pc.get(k) || { n: 0, min: 1e9 }; e.n++; e.min = Math.min(e.min, x.bbox.x0); pc.set(k, e); }
        }
        let pb = 0, pe = 0;
        for (const [k, e] of pc) { const n = e.n + ((pc.get(k - 1) || {}).n || 0) + ((pc.get(k + 1) || {}).n || 0); if (n > pb || (n === pb && e.min < pe)) { pb = n; pe = Math.min(e.min, (pc.get(k - 1) || {}).min || 1e9); } }
        if (window.__ocrDbg) console.log("edge pc", JSON.stringify([...pc]), pb, pe);
        if (pb >= 2 && pe > W * 0.08 && pe < W * 0.4) { edge = pe; best = Math.max(best, 3); }
      }
    }
    const useEdge = best >= 3 && edge > W * 0.08 && edge < W * 0.4;
    if (window.__ocrDbg) console.log("edge", edge, best, useEdge, W);
    const out = [];
    const crop = (x0, l) => {
      // 높이는 글자 칸 단어 기준 (로고는 두 줄에 걸쳐 있어 줄 높이를 부풀림)
      const tw = (l.words || []).filter((x) => x.bbox.x0 >= x0 - 2);
      const yy0 = tw.length ? Math.min(...tw.map((x) => x.bbox.y0)) : l.bbox.y0, yy1 = tw.length ? Math.max(...tw.map((x) => x.bbox.y1)) : l.bbox.y1;
      const y0 = Math.max(0, yy0 - 6);
      const cw = Math.min(W, l.bbox.x1 + 10) - x0, ch = Math.min(c.height, yy1 + 6) - y0;
      if (cw <= 10 || ch <= 6) return null;
      const cc = document.createElement('canvas'), pad = 12;
      cc.width = cw + pad * 2; cc.height = ch + pad * 2;
      const g = cc.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, cc.width, cc.height);
      g.drawImage(c, x0, y0, cw, ch, pad, pad, cw, ch);
      return cc;
    };
    const wordsOf = (res) => {
      const ws = [];
      for (const b of res.data.blocks || []) for (const p of b.paragraphs) for (const ln of p.lines) for (const x of ln.words) ws.push(x);
      return ws;
    };
    const jamo = (x) => /[ㄱ-ㅣ]/.test(x);
    const hangul = (x) => (String(x).match(/[가-힣]/g) || []).length;
    const jamoN = (x) => (String(x).match(/[ㄱ-ㅣ]/g) || []).length;
    /** 한글 결과의 단어 중 미심쩍은 것(확신 낮음·자모 조각)만 같은 자리의 한글+영문 결과로 바꿈 */
    const fuse = (kw, ew) => {
      if (!kw.some((k) => k.confidence < 75 || jamo(k.text))) return null; // 고칠 단어 없음
      const usedE = new Set();
      const parts = kw.map((k) => {
      const bad = k.confidence < 75 || jamo(k.text);
      if (!bad || /^[가-힣]+$/.test(k.text)) return k.text; // 온전한 한글 낱말은 영문 결과로 바꾸지 않음
      const ov = ew.filter((e) => Math.min(k.bbox.x1, e.bbox.x1) - Math.max(k.bbox.x0, e.bbox.x0) > 0.5 * Math.min(k.bbox.x1 - k.bbox.x0, e.bbox.x1 - e.bbox.x0));
      if (!ov.length) return k.text;
      const ec = ov.reduce((a, e) => a + e.confidence, 0) / ov.length;
      const et = ov.map((e) => e.text).join(' ');
      // 영문·숫자 자리에만 영문 결과를 씀 (한글을 영문 모델이 망가뜨리지 않게)
      if (ec > k.confidence && /^[A-Za-z0-9()\-.,|&+:/]+(?: [A-Za-z0-9()\-.,|&+:/]+)*$/.test(et)) {
        if (ov.every((e) => usedE.has(e))) { k._rep = et; return ''; } // 이미 넣은 영문 단어와 겹치는 조각은 버림
        ov.forEach((e) => usedE.add(e)); k._rep = et; return et;
      }
      return k.text;
      });
      // 원래 붙어 있던 글자는 붙여 쓰기 (단어 사이 간격이 글자 높이의 1/3 보다 클 때만 띄움)
      let s2 = '';
      kw.forEach((k, i) => {
        if (!parts[i]) return;
        const prev = kw[i - 1];
        const gap = prev ? k.bbox.x0 - prev.bbox.x1 : 0, hh = k.bbox.y1 - k.bbox.y0;
        s2 += (s2 && gap > hh * 0.35 ? ' ' : '') + parts[i];
      });
      return s2;
    };
    /** 금액 글자 색: 파란색이면 들어온 돈 */
    const isBlue = (l) => {
      const src = c.color; if (!src) return null;
      const bx = l.bbox, sx = Math.max(bx.x0, edge - 2), wd = bx.x1 - sx, ht = bx.y1 - bx.y0; // 로고 칸은 빼고
      if (wd < 4 || ht < 4) return null;
      const d = src.getContext('2d', { willReadFrequently: true }).getImageData(sx, bx.y0, wd, ht).data;
      let blue = 0, ink = 0;
      for (let i = 0; i < d.length; i += 4) {
        const r = d[i], g = d[i + 1], b = d[i + 2];
        const lum = r * 0.299 + g * 0.587 + b * 0.114;
        if (c.dark ? lum < 70 : lum > 200) continue; // 배경
        ink++;
        if (b > r + 50 && b > g + 20) blue++;
      }
      return ink > 20 ? blue / ink > 0.35 : null;
    };
    /** 금액 글자가 흐린 회색인지 (토스: 내 계좌 간 이체 등 '지출에서 뺀' 내역). 글자 중 가장 진한 쪽 30%의 밝기로 판단 */
    const isGrey = (l) => {
      const src = c.color; if (!src) return false;
      const bx = l.bbox, sx = Math.max(bx.x0, edge - 2), wd = bx.x1 - sx, ht = bx.y1 - bx.y0;
      if (wd < 4 || ht < 4) return false;
      const d = src.getContext('2d', { willReadFrequently: true }).getImageData(sx, bx.y0, wd, ht).data;
      const v = [];
      for (let i = 0; i < d.length; i += 4) {
        const lum = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
        if (c.dark ? lum > 70 : lum < 200) v.push(lum);
      }
      if (v.length < 40) return false;
      v.sort((a, b) => (c.dark ? b - a : a - b));
      const k = Math.max(5, Math.round(v.length * 0.3));
      let m = 0; for (let i = 0; i < k; i++) m += v[i]; m /= k;
      return c.dark ? m < 165 : m > 110; // 진한 글씨: 밝은 화면 ≈ 40~70, 어두운 화면 ≈ 220 이상
    };
    quiet = true;
    try {
      for (const l of lines) {
        let t = wonFix(l.text.replace(/\n$/, '')), conf = l.confidence;
        const ws = l.words || [];
        const inGutter = useEdge && ws.some((x) => x.bbox.x1 < edge - 2);
        const inText = !useEdge || ws.some((x) => x.bbox.x0 >= edge - 6);
        const x0 = inGutter ? Math.max(0, edge - 6) : Math.max(0, l.bbox.x0 - 6);
        let kw = null; // 한 줄로 다시 읽은 한글 단어들
        let blueSeen = null;
        // ① 로고가 섞인 줄: 로고 오른쪽만 한 줄로 다시 읽기
        if (inGutter && inText) {
          const cc = crop(x0, l);
          if (cc) {
            await w.setParameters({ tessedit_pageseg_mode: '7' });
            const r2 = await w.recognize(cc, {}, { blocks: true, text: true });
            let t2 = (r2.data.text || '').trim();
            if (t2) t2 = wonFix(t2);
            const tTxt = ws.filter((x) => x.bbox.x0 >= edge - 6).map((x) => x.text).join(' ');
            // 로고를 뺀 결과가 글자 칸 원래 결과보다 한글을 잃지 않았으면 채택
            if (t2 && (hangul(t2) >= hangul(tTxt) - 1 || /\d\s*원/.test(t2)) && jamoN(t2) <= jamoN(tTxt)) { t = t2; conf = r2.data.confidence; kw = { cc, words: wordsOf(r2) }; }
          }
        }
        // ② 금액이 아닌 줄에 미심쩍은 단어가 있으면(영문: TESLA, MY(K-패스)) 그 단어만 한글+영문 결과로
        if (inText && !/\d\s*원/.test(t) && !/^[+\-−–]?\d[\d,.]{2,}/.test(t.trim()) && t.trim().length >= 2 && (conf < 85 || jamo(t))) {
          try {
            if (!kw) {
              const cc = crop(x0, l);
              if (cc) {
                await w.setParameters({ tessedit_pageseg_mode: '7' });
                const r2 = await w.recognize(cc, {}, { blocks: true, text: true });
                kw = { cc, words: wordsOf(r2) };
              }
            }
            if (kw && kw.words.length) {
              const w2 = await worker2();
              const r3 = await w2.recognize(kw.cc, {}, { blocks: true, text: true });
              if (kw.words.some((k) => k.confidence < 75 || jamo(k.text))) {
                const f = fuse(kw.words, wordsOf(r3));
                if (f && f.trim() && hangul(f) >= hangul(t) * 0.8) t = wonFix(f); // 한글을 잃는 보정은 버림
              }
            }
          } catch (e) { /* 영문 데이터를 못 받으면 한글 결과 그대로 */ }
        }
        // ③ 날짜 줄인데 날짜 숫자를 놓침('일 평소보다많이씀'): 대비 처리 전 사본에서 그 줄만 다시 읽기
        if (/요일|평소보다|많이\s*씀|적게\s*씀/.test(t) && !/\d{1,2}\s*일/.test(t) && c.raw) {
          const y0 = Math.max(0, l.bbox.y0 - 8), ch = Math.min(c.height, l.bbox.y1 + 8) - y0;
          const cc = document.createElement('canvas'), pad = 12;
          cc.width = Math.min(W, l.bbox.x1 + 20) + pad * 2; cc.height = ch + pad * 2;
          const g = cc.getContext('2d');
          g.fillStyle = '#fff'; g.fillRect(0, 0, cc.width, cc.height);
          g.drawImage(c.raw, 0, y0, cc.width - pad * 2, ch, pad, pad, cc.width - pad * 2, ch);
          await w.setParameters({ tessedit_pageseg_mode: '7' });
          const r4 = await w.recognize(cc);
          const t4 = (r4.data.text || '').trim();
          if (/\d{1,2}\s*일/.test(t4)) t = t4;
        }
        // ④ 토스처럼 로고 칸이 있는 화면의 금액 줄: 글자 색으로 부호 확정 (파랑 = 들어온 돈, 나머지 = 나간 돈)
        // 왼쪽 끝에서 시작하는 글자(날짜 줄·'이번 달 쓴 금액' 합계): 글자 칸 경계를 가로지르거나, 왼쪽에서 시작해 경계를 넘는데 글자 칸 시작점에서 새로 시작하는 낱말이 없음
        const leftCol = useEdge && (ws.some((x) => x.bbox.x0 < edge - 20 && x.bbox.x1 > edge + 10)
          || (ws.some((x) => x.bbox.x0 < edge - 20 && x.bbox.x1 - x.bbox.x0 > 10) && !ws.some((x) => x.bbox.x0 >= edge - 8 && x.bbox.x0 <= edge + 30) && l.bbox.x1 > edge + 10));
        if (leftCol && /\d\s*원/.test(t) && !/[+\-−]\s*\d/.test(t)) t = '합계 ' + t; // 거래가 아님
        else if (useEdge && /\d\s*원/.test(t) && !/[가-힣]{2}/.test(t.replace(/원/g, ''))) {
          const blue = isBlue(l);
          blueSeen = blue;
          // 마지막 '…원' 금액만 남겨 깔끔하게: '-111 -1 4,466원' → -14,466원, '-44,999-22,609원' → -22,609원
          const all = [...t.matchAll(/(\d[\d,\s]*?\d|\d)\s*원/g)];
          const m = all[all.length - 1];
          const num = m ? m[1].replace(/\s/g, '') : '';
          if (m && !/^\d{1,3}(?:,\d{3})*$/.test(num) && c.raw) {
            // 쉼표 자리가 틀린 금액('260,8460원'): 대비 처리 전 사진을 2배로 키워 금액만 다시 읽기
            const tw = ws.filter((x) => x.bbox.x0 >= edge - 6);
            const bx = tw.length ? { x0: Math.min(...tw.map((x) => x.bbox.x0)), y0: Math.min(...tw.map((x) => x.bbox.y0)), x1: Math.max(...tw.map((x) => x.bbox.x1)), y1: Math.max(...tw.map((x) => x.bbox.y1)) } : l.bbox;
            const cw = bx.x1 - bx.x0 + 16, ch = bx.y1 - bx.y0 + 12;
            const cc = document.createElement('canvas'), pad = 16;
            cc.width = cw * 2 + pad * 2; cc.height = ch * 2 + pad * 2;
            const g = cc.getContext('2d');
            g.fillStyle = '#fff'; g.fillRect(0, 0, cc.width, cc.height);
            g.drawImage(c.raw, bx.x0 - 8, bx.y0 - 6, cw, ch, pad, pad, cw * 2, ch * 2);
            await w.setParameters({ tessedit_pageseg_mode: '7' });
            const r5 = await w.recognize(cc);
            const all5 = [...wonFix(String(r5.data.text || '')).matchAll(/(\d[\d,\s]*?\d|\d)\s*원/g)];
            const n5 = all5.length ? all5[all5.length - 1][1].replace(/\s/g, '') : '';
            if (/^\d{1,3}(?:,\d{3})*$/.test(n5)) { t = t.replace(m[0], n5 + '원'); }
            else { // 끝내 못 읽으면 쉼표 묶음을 3자리로 맞추고 '금액 확인' 표시
              const g3 = num.split(',').map((x, i) => (i ? x.slice(0, 3).padEnd(3, '0') : x)).join(',');
              t = t.replace(m[0], g3 + '원 [금액 확인]');
            }
          }
          const all2 = [...t.matchAll(/(\d[\d,\s]*?\d|\d)\s*원/g)];
          const m2 = all2[all2.length - 1];
          const num2 = m2 ? m2[1].replace(/\s/g, '') : '';
          if (blue !== null && /^\d{1,3}(?:,\d{3})*$/.test(num2)) {
            const num = num2;
            // 공백으로 쪼개진 앞자리('1 4,466')가 앞 잡음('-111 -1')에 붙어 있으면 위 정규식이 이미 합쳐 줌
            t = (blue ? '+' : '-') + num + '원';
          }
          if (!blue && isGrey(l)) t += ' [회색]';
        }
        const tw = ws.filter((x) => !useEdge || x.bbox.x0 >= edge - 6);
        const tb = tw.length ? { x0: Math.min(...tw.map((x) => x.bbox.x0)), y0: Math.min(...tw.map((x) => x.bbox.y0)), x1: Math.max(...tw.map((x) => x.bbox.x1)), y1: Math.max(...tw.map((x) => x.bbox.y1)) } : l.bbox;
        out.push({ t: t.replace(/\n/g, ' '), y: (l.bbox.y0 + l.bbox.y1) / 2, bbox: tb, blue: blueSeen, c, left: leftCol ? l.bbox : null, lb: l.bbox });
      }
      // ⑤ 토스 화면: 연한 회색 날짜 줄('12일 토요일')을 놓쳤을 수 있으니 대비 처리 전 사진으로 날짜 줄만 다시 찾아 끼워 넣기
      if (useEdge && c.raw) {
        await w.setParameters({ tessedit_pageseg_mode: '4' });
        const rr = await w.recognize(c.raw, {}, { blocks: true, text: true });
        const DH = /(\d{1,2})\s?일\s*(?:\S요일|평소|$)/;
        for (const b of rr.data.blocks || []) for (const p of b.paragraphs) for (const ln of p.lines) {
          const tx = ln.text.trim();
          const mm = DH.exec(tx);
          if (!mm || mm.index > 6 || /원/.test(tx)) continue;
          const y = (ln.bbox.y0 + ln.bbox.y1) / 2, hh = ln.bbox.y1 - ln.bbox.y0;
          const near = out.filter((o) => Math.abs(o.y - y) < Math.max(12, hh * 0.8));
          if (near.some((o) => DH.test(o.t) && /요일|평소/.test(o.t))) continue; // 이미 읽음
          if (near.some((o) => /\d\s*원/.test(o.t))) continue; // 금액 줄과 겹치면 날짜 줄 아님
          near.forEach((o) => { o.drop = true; }); // 같은 자리의 깨진 글자는 버리고
          out.push({ t: tx.replace(/\n/g, ' '), y, bbox: ln.bbox, blue: null, c });
        }
        out.sort((a, b) => a.y - b.y);
      }
      // ⑤-2 왼쪽 끝에서 시작하는 줄(토스의 날짜 줄 자리)인데 날짜로 읽히지 않으면: 원본으로 크게 다시 읽고, 그래도 안 되면 '날짜 줄 못 읽음' 표시
      const marks = useEdge ? rowMarks(c, edge) : [];
      if (useEdge && c.raw) {
        const DH2 = /(\d{1,2})\s?일\s*(?:\S요일|평소|$)/;
        const firstHdrY = Math.min(...out.filter((o) => /(\d{1,2})\s?일\s*\S요일/.test(o.t)).map((o) => o.y), Infinity); // 처음 읽힌 날짜 줄 (그 위는 달력·탭·요약 칸)
        for (const o of out) {
          // 날짜 줄 자리: 왼쪽 끝에서 시작해 글자 칸 근처까지 이어지고, 로고(거래 줄) 높이에 걸치지 않음
          if (!o.left && o.lb && o.lb.x0 < edge - 20 && o.lb.x1 > edge - 40 && !marks.some((m) => Math.min(m.y1, o.lb.y1) - Math.max(m.y0, o.lb.y0) > 0)) o.left = o.lb;
          if (o.left && (/[|→]/.test(o.t) || out.some((a) => /\d\s*원/.test(a.t) && a.y < o.y && o.y - a.y < (o.lb.y1 - o.lb.y0) * 2.2))) o.left = null; // 이름 줄(바로 위가 금액 줄, '|'·'→')은 날짜 줄이 아님
          if (!o.left || o.drop || DH2.test(o.t) || /\d\s*원/.test(o.t) || /금액|사용|내역|이번|지난/.test(o.t)) continue;
          const bx0 = o.left, cw = Math.min(W, bx0.x1 + 40);
          // 엔진이 준 상자가 글자보다 작을 때가 있어, 가운데에서 위아래로 빈 줄이 나올 때까지 넓힘
          const rg = c.raw.getContext('2d', { willReadFrequently: true });
          const blank = (y) => { if (y < 0 || y >= c.height) return true; const d = rg.getImageData(0, y, cw, 1).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114 < 200) n++; return n < 2; };
          let ya = Math.round((bx0.y0 + bx0.y1) / 2), yb = ya;
          while (ya > bx0.y0 - 60 && !blank(ya - 1)) ya--;
          while (yb < bx0.y1 + 60 && !blank(yb + 1)) yb++;
          const bx = { x0: 0, x1: bx0.x1, y0: Math.min(bx0.y0, ya), y1: Math.max(bx0.y1, yb) }, ch = bx.y1 - bx.y0 + 16;
          const cc = document.createElement('canvas'), pad = 16;
          cc.width = cw * 2 + pad * 2; cc.height = ch * 2 + pad * 2;
          const g = cc.getContext('2d');
          g.fillStyle = '#fff'; g.fillRect(0, 0, cc.width, cc.height);
          g.drawImage(c.raw, 26, bx.y0 - 8, cw - 26, ch, pad, pad, (cw - 26) * 2, ch * 2); // 가장자리 여백(다크 모드에선 검은 띠)은 빼고
          stretch(cc);
          await w.setParameters({ tessedit_pageseg_mode: '7' });
          const t7 = String((await w.recognize(cc)).data.text || '').trim();
          if (window.__ocrDbg) { (window.__crops = window.__crops || []).push(cc.toDataURL()); console.log('edge t7', t7); }
          const m7 = /(\d{1,2})\s?일\s*([월화수목금토일])\s?\S{0,2}\s*$/.exec(t7); // '16일 수요'처럼 끝이 잘린 날짜 줄
          if (/^\D{0,2}\d{1,2}\s?[:;.]\s?\d{2}(?!\d)/.test(t7) || /^\D{0,2}\d{1,2}\s?[:;]\s?\d{2}/.test(o.t) || /(?:혜택|토스페이|증권|전체)/.test(t7) || /\d\s*건|캐시백|받기|쿠폰|%/.test(o.t + ' ' + t7)) { o.left = null; continue; } // 상태 표시줄 시계('10:20')·탭 메뉴
          if (DH2.test(t7) && DH2.exec(t7).index <= 6) o.t = t7;
          else if (m7 && m7.index <= 6) o.t = m7[1] + '일 ' + m7[2] + '요일';
          // 못 읽은 날짜 줄로 남기는 건 '요일·N일'이 보이거나, 거래 줄들 사이(첫 로고 아래)의 짧은 줄일 때만 (위쪽 달력·탭·요약 칸은 제외)
          else if (/요일|^\S{0,3}\s*\d{1,2}\s*일(?:\s|$)/.test(o.t + ' ' + t7) || (o.lb.y0 > firstHdrY && hangul(o.t) <= 5 && !/\d{3}/.test(o.t))) o.t = '[날짜 줄 못 읽음]';
          else continue;
          // 같은 날짜 줄이 두 줄로 쪼개져 읽힌 나머지 조각은 버림
          for (const o2 of out) if (o2 !== o && !o2.drop && o2.y >= bx.y0 - 4 && o2.y <= bx.y1 + 4 && !/\d\s*원/.test(o2.t)) o2.drop = true;
        }
      }
      // ⑤-3 엔진이 통째로 놓친 날짜 줄: 왼쪽 끝 칸(로고가 없는 높이)에 글자가 있는데 날짜 줄로 읽힌 게 없으면 그 띠를 크게 다시 읽음
      //  (날짜 줄을 놓치면 아래 거래들이 위 날짜를 그대로 물려받아 '틀렸는데 맞아 보이는' 날짜가 됨)
      if (useEdge && c.raw) {
        const rg = c.raw.getContext('2d', { willReadFrequently: true });
        const gx0 = 30, gx1 = Math.max(gx0 + 10, edge - 12), gw = gx1 - gx0, H = c.height;
        const d = rg.getImageData(gx0, 0, gw, H).data;
        const logo = logoMask(c, edge);
        const inkr = new Int32Array(H);
        for (let y = 0; y < H; y++) for (let x = 0; x < gw; x++) { const i = (y * gw + x) * 4; if (d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114 < 200) inkr[y]++; }
        const bands = [];
        for (let y = 0, y0 = -1, gap = 0; y <= H; y++) {
          const on = y < H && inkr[y] >= 2 && !logo[y];
          if (on) { if (y0 < 0) y0 = y; gap = 0; continue; }
          if (y0 >= 0 && (y >= H || logo[y] || ++gap > 3)) { bands.push([y0, y - gap]); y0 = -1; gap = 0; }
        }
        const top = c.imgTop != null ? c.imgTop + 4 : 26, bot = c.imgBot != null ? c.imgBot - 4 : H - 26;
        if (window.__ocrDbg) console.log("edge bands", JSON.stringify(bands));
        const DH3 = /(\d{1,2})\s?일\s*(?:\S요일|평소|$)/;
        let added = false;
        for (const [b0, b1] of bands) {
          const bh = b1 - b0;
          if (bh < W * 0.015 || bh > W * 0.06 || b0 <= top || b1 >= bot) continue;
          const over = out.filter((o) => !o.drop && o.bbox && Math.min(o.bbox.y1, b1) - Math.max(o.bbox.y0, b0) > 0.4 * bh);
          if (over.some((o) => DH3.test(o.t) || /^\[날짜 줄 못 읽음\]$/.test(o.t) || /\d\s*원|[|→]|금액|사용|내역|합계|이번|지난|혜택|토스페이|증권|전체|^\D{0,2}\d{1,2}\s?[:;]\s?\d{2}/.test(o.t))) continue;
          if (out.some((o) => !o.drop && o.bbox && /\d\s*원/.test(o.t) && Math.min(o.bbox.y1, b1 + bh) - Math.max(o.bbox.y0, b0 - bh) > 0)) continue; // 금액 줄 바로 옆(로고 글자 등)
          const cw = Math.min(W, Math.round(edge + W * 0.35)), ch = bh + 16;
          const cc = document.createElement('canvas'), pad = 16;
          cc.width = cw * 2 + pad * 2; cc.height = ch * 2 + pad * 2;
          const g = cc.getContext('2d');
          g.fillStyle = '#fff'; g.fillRect(0, 0, cc.width, cc.height);
          g.drawImage(c.raw, 26, b0 - 8, cw - 26, ch, pad, pad, (cw - 26) * 2, ch * 2);
          stretch(cc);
          await w.setParameters({ tessedit_pageseg_mode: '7' });
          const t7 = String((await w.recognize(cc)).data.text || '').trim();
          if (window.__ocrDbg) console.log('edge t8', b0, b1, t7);
          const m7 = /(\d{1,2})\s?일\s*([월화수목금토일])\s?\S{0,2}\s*$/.exec(t7);
          let t = null;
          if (/^\D{0,2}\d{1,2}\s?[:;.]\s?\d{2}(?!\d)/.test(t7) || /혜택|토스페이|증권|전체|금액|사용|내역|합계|\d\s*건|캐시백|받기|쿠폰|%/.test(t7)) continue; // 시계·탭·알림 배너('11건 캐시백 가능한 내역')
          if (DH3.test(t7) && DH3.exec(t7).index <= 6) t = t7;
          else if (m7 && m7.index <= 6) t = m7[1] + '일 ' + m7[2] + '요일';
          else if (/요일|^\S{0,3}\s*\d{1,2}\s*일(?:\s|$)/.test(t7)) t = '[날짜 줄 못 읽음]';
          if (!t) continue;
          over.forEach((o) => { if (!/\d\s*원/.test(o.t)) o.drop = true; }); // 같은 자리의 깨진 조각('녀')은 버림
          out.push({ t, y: (b0 + b1) / 2, bbox: { x0: gx0, x1: cw, y0: b0, y1: b1 }, blue: null, c, hdr: true });
          added = true;
        }
        if (added) out.sort((a, b) => a.y - b.y);
      }
      // ⑥ 빠진 줄 찾기: 글자 칸에 잉크가 있는데 어떤 줄로도 읽히지 않은 띠(로고 옆 금액 줄을 엔진이 통째로 건너뛰는 일이 있음) → 그 띠만 한 줄로 다시 읽기
      {
        const X0 = useEdge ? Math.max(0, edge - 4) : 0, WW = W - X0;
        const d = c.getContext('2d', { willReadFrequently: true }).getImageData(X0, 0, WW, c.height).data;
        const ink = new Int32Array(c.height), right = new Int32Array(c.height);
        for (let y = 0; y < c.height; y++) for (let x = 0; x < WW; x++) if (d[(y * WW + x) * 4] < 140) { ink[y]++; right[y] = x; }
        const bands = [];
        for (let y = 0, y0 = -1, gap = 0; y <= c.height; y++) {
          if (y < c.height && ink[y] >= 2) { if (y0 < 0) y0 = y; gap = 0; continue; }
          if (y0 >= 0 && ++gap > 2) { bands.push([y0, y - gap + 1]); y0 = -1; gap = 0; }
        }
        const live = out.filter((o) => !o.drop);
        for (const [b0, b1] of bands) {
          const bh = b1 - b0;
          if (bh < 12) continue;
          if (b0 <= 26 || b1 >= c.height - 26) continue; // 사진 가장자리에서 잘린 줄은 읽지 않음
          const covered = live.some((o) => o.bbox.x1 > X0 + 20 && (/\d/.test(o.t) || hangul(o.t) >= 2) && Math.min(o.bbox.y1, b1) - Math.max(o.bbox.y0, b0) > 0.4 * Math.min(bh, o.bbox.y1 - o.bbox.y0));
          if (covered) continue;
          let rx = 0; for (let y = b0; y < b1; y++) rx = Math.max(rx, right[y]);
          const cw = rx + 16, ch = bh + 16, k = bh < 45 ? 2 : 1, pad = 16;
          const cc = document.createElement('canvas');
          cc.width = cw * k + pad * 2; cc.height = ch * k + pad * 2;
          const g = cc.getContext('2d');
          g.fillStyle = '#fff'; g.fillRect(0, 0, cc.width, cc.height);
          g.drawImage(c, X0, b0 - 8, cw, ch, pad, pad, cw * k, ch * k);
          await w.setParameters({ tessedit_pageseg_mode: bh > 110 ? '6' : '7' });
          const r6 = await w.recognize(cc);
          for (const t0 of String(r6.data.text || '').split('\n').map((x) => wonFix(x.trim())).filter(Boolean)) {
            if (!/\d/.test(t0) && hangul(t0) < 2) continue;
            let t = t0;
            const bb = { x0: X0, y0: b0, x1: X0 + rx, y1: b1 };
            let blue = null;
            if (useEdge && /\d\s*원/.test(t) && !/[가-힣]{2}/.test(t.replace(/원/g, ''))) {
              blue = isBlue({ bbox: bb });
              const all = [...t.matchAll(/(\d[\d,\s]*?\d|\d)\s*원/g)], m = all[all.length - 1];
              const num = m ? m[1].replace(/\s/g, '') : '';
              if (/^\d{1,3}(?:,\d{3})*$/.test(num) && blue !== null) t = (blue ? '+' : '-') + num + '원';
              else if (m) t = t + ' [금액 확인]';
            }
            out.push({ t, y: (b0 + b1) / 2, bbox: bb, blue, c, rescued: true });
          }
        }
        out.sort((a, b) => a.y - b.y);
      }
    } finally {
      quiet = false;
      await w.setParameters({ tessedit_pageseg_mode: '4' });
    }
    return finish(w, c, out, useEdge, edge);
  }

  /** 마무리(두 엔진 공통): 잘린 금액 줄 빼기, 글자 폭으로 자릿수 검산, 거래 로고 자리 */
  async function finish(w, c, out, useEdge, edge) {
    const W = c.width;
    // 화면 끝(탭 메뉴·사진 가장자리)에 걸려 반만 보이는 금액 줄: 다른 금액 줄보다 확연히 낮으면 버림 (잘린 숫자를 잘못 읽지 않게)
    const live = out.filter((o) => !o.drop);
    const amtL = live.filter((o) => /^[+\-][\d,.]+원/.test(o.t));
    if (amtL.length >= 2) {
      // 높이는 잉크로 잼 (엔진의 줄 상자는 로고 때문에 들쭉날쭉)
      const g = c.getContext('2d', { willReadFrequently: true });
      const inkH = (o) => {
        const x0 = Math.max(0, Math.round(o.bbox.x0)), x1 = Math.min(W, Math.round(o.bbox.x1)), y0 = Math.max(0, Math.round(o.bbox.y0) - 12), y1 = Math.min(c.height, Math.round(o.bbox.y1) + 12);
        if (x1 - x0 < 4 || y1 - y0 < 4) return 0;
        const d = g.getImageData(x0, y0, x1 - x0, y1 - y0).data, ww = x1 - x0;
        // 줄 가운데에서 이어지는 잉크 띠만 잼 (위아래 다른 줄 글자가 상자 안에 걸려도 섞이지 않게)
        const hh = y1 - y0, on = new Uint8Array(hh);
        // 잉크 기준은 그 줄의 가장 진한 색에 맞춤 (토스가 '지출 제외'로 흐리게 보여 주는 회색 금액도 높이를 제대로 재게)
        let lo = 255; for (let i = 0; i < d.length; i += 4) if (d[i] < lo) lo = d[i];
        const thr = lo < 90 ? 140 : Math.min(225, (lo + 255) / 2);
        for (let y = 0; y < hh; y++) { let n = 0; for (let x = 0; x < ww; x++) if (d[(y * ww + x) * 4] < thr) n++; on[y] = n >= 2 ? 1 : 0; }
        const mid = Math.round((o.bbox.y0 + o.bbox.y1) / 2) - y0;
        let seed = -1;
        for (let k = 0; k < hh && seed < 0; k++) { if (on[mid + k]) seed = mid + k; else if (mid - k >= 0 && on[mid - k]) seed = mid - k; }
        let top = -1, bot = -1;
        if (seed >= 0) {
          top = bot = seed;
          for (let gap = 0, y = seed - 1; y >= 0 && gap <= 3; y--) { if (on[y]) { top = y; gap = 0; } else gap++; }
          for (let gap = 0, y = seed + 1; y < hh && gap <= 3; y++) { if (on[y]) { bot = y; gap = 0; } else gap++; }
        }
        if (top >= 0 && ((c.imgTop != null && y0 + top <= c.imgTop + 2) || (c.imgBot != null && y0 + bot >= c.imgBot - 3))) o.edgeTouch = true; // 잉크가 사진 끝에 닿음 = 잘린 줄
        return top < 0 ? 0 : bot - top + 1;
      };
      amtL.forEach((o) => { o.inkH = inkH(o); });
      // 글자 폭 검산: 같은 사진의 금액 줄들로 '한 글자 폭'을 맞춘 뒤, 읽은 글자 수에 비해 상자가 넓거나 좁으면
      //  숫자를 빠뜨리거나 더 읽은 것('-7,300원' → '-300원') → 크게 다시 읽고, 그래도 안 맞으면 [금액 확인]
      const WT = { '1': 0.72, ',': 0.42, '-': 0.62, '+': 0.9, '원': 1.6 };
      const wOf = (t, o) => { const m = /^([+\-])([\d,]+)원/.exec(t); return m ? [...((o && o.fit && !o.fit.sign ? '' : m[1]) + m[2] + '원')].reduce((a, ch) => a + (WT[ch] || 1), 0) : 0; };
      const fit = amtL.map((o) => ({ o, wt: wOf(o.t, o), px: o.fit ? o.fit.px : o.bbox.x1 - o.bbox.x0 })).filter((x) => x.wt > 0 && x.px > 10);
      if (fit.length >= 3) {
        const ks = fit.map((x) => x.px / x.wt).sort((a, b) => a - b), k = ks[ks.length >> 1];
        if (window.__ocrDbg) console.log('edge wfit', k.toFixed(1), JSON.stringify(fit.map((x) => [x.o.t, (x.px / x.wt / k).toFixed(2)])));
        quiet = true;
        try {
          for (const x of fit) {
            const r = x.px / x.wt / k;
            if (r >= 0.86 && r <= 1.16) continue;
            const sign = x.o.t[0], tail = x.o.t.replace(/^[+\-][\d,]+원/, '');
            let best = null;
            for (const [src, sc] of w.pp ? [[c.color, 1], [c.color, 2], [c, 1]] : [[c.raw || c, 2], [c.raw || c, 3], [c, 2.5]]) {
              const b = x.o.bbox, cw = b.x1 - b.x0 + 20, ch = b.y1 - b.y0 + 14, pad = 16;
              const cc = document.createElement('canvas');
              cc.width = Math.round(cw * sc) + pad * 2; cc.height = Math.round(ch * sc) + pad * 2;
              const g2 = cc.getContext('2d');
              g2.fillStyle = '#fff'; g2.fillRect(0, 0, cc.width, cc.height);
              g2.drawImage(src, Math.max(0, b.x0 - 10), Math.max(0, b.y0 - 7), cw, ch, pad, pad, Math.round(cw * sc), Math.round(ch * sc));
              if (src === c.raw && !w.pp) stretch(cc);
              await w.setParameters({ tessedit_pageseg_mode: '7' });
              const rr = await w.recognize(cc);
              if (window.__ocrDbg) console.log("edge wre", sc, src === c.raw, JSON.stringify(rr.data.text));
              const ms = [...wonFix(String(rr.data.text || '')).matchAll(/(\d[\d,.\s]*?\d|\d)\s*원/g)];
              const num = ms.length ? ms[ms.length - 1][1].replace(/\s/g, '').replace(/[.,]+/g, ',') : ''; // '7,.300' · '7.300' → 7,300
              if (!/^\d{1,3}(?:,\d{3})*$/.test(num)) continue;
              const r2 = x.px / wOf(sign + num + '원', x.o) / k;
              if (r2 >= 0.86 && r2 <= 1.16 && (!best || Math.abs(r2 - 1) < Math.abs(best.r - 1))) best = { num, r: r2 };
            }
            if (best) { x.o.t = sign + best.num + '원' + tail; x.o.wfix = true; }
            else if (!/\[금액 확인\]/.test(x.o.t)) { x.o.t += ' [금액 확인]'; x.o.wbad = true; }
          }
        } finally { quiet = false; await w.setParameters({ tessedit_pageseg_mode: '4' }); }
      }
      const hs = amtL.map((o) => o.inkH).sort((a, b) => a - b), med = hs[hs.length >> 1];
      if (window.__ocrDbg) console.log("edge cut", med, JSON.stringify(amtL.map((o) => [o.t, o.inkH, !!o.edgeTouch, Math.round(o.bbox.x0), Math.round(o.bbox.x1)])));
      c.cuts = amtL.filter((o) => o.inkH < med * 0.75 || (o.edgeTouch && o.inkH < med * 0.97));
      // 아래 탭 메뉴('홈 혜택 토스페이 증권 전체')에 가려진 금액 줄: 바로 아래가 탭 메뉴면 잘린 것
      const NAVT = /^(?:(?:홈|혜택|토스페이|증권|전체|송금|주식|쇼핑|메뉴)\s*){3,}$/;
      for (const o of amtL) {
        const nx = live.filter((x) => x !== o && x.y > o.y).sort((a, b) => a.y - b.y)[0];
        if (nx && NAVT.test(nx.t.trim()) && o.inkH < med * 0.97 && !c.cuts.includes(o)) c.cuts.push(o); // 글자 높이가 온전하면 다 보이는 줄
      }
      c.cuts.forEach((o) => { o.cut = true; });
    }
    c.edge = useEdge ? edge : 0;
    // 화면 위 거르개 탭('전체 카드 입·출금 투자')의 눌린 칸은 로고가 아님
    c.rows = useEdge ? rowMarks(c, edge).filter((m) => !out.some((o) => /입\s*[ㆍ·.]?\s*출금|페이\s*[ㆍ·.]\s*기타/.test(o.t) && !/\d\s*원/.test(o.t) && Math.min(o.bbox.y1, m.y1) - Math.max(o.bbox.y0, m.y0) > 0)) : [];
    if (window.__ocrDbg) console.log('edge rows', JSON.stringify(c.rows));
    live.forEach((o) => { if (o.cut) { o.cutT = o.t; o.t = ''; } }); // 잘린 줄: 글자는 넘기지 않고 검증 화면에 그림으로만 보여줌
    return live;
  }

  /**
   * 거래 줄 표시(로고) 찾기: 토스는 거래마다 글자 칸 왼쪽에 네모난 로고가 있음 → 글자를 못 읽어도 거래 줄 개수와 자리를 앎
   * 반환: [{ y0, y1 }] (사진 위·아래 끝에 걸린 것은 뺌)
   */
  /** 흐린 회색 글씨 또렷하게: 밝기 범위를 0~255로 늘리고 가운데에서 흑백으로 */
  function stretch(cc) {
    const g = cc.getContext('2d', { willReadFrequently: true }), im = g.getImageData(0, 0, cc.width, cc.height), d = im.data;
    let lo = 255, hi = 0;
    for (let i = 0; i < d.length; i += 4) { const v = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; if (v < lo) lo = v; if (v > hi) hi = v; }
    if (hi - lo < 20) return;
    const mid = lo + (hi - lo) * 0.55;
    for (let i = 0; i < d.length; i += 4) { const v = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114; d[i] = d[i + 1] = d[i + 2] = v < mid ? 0 : 255; }
    g.putImageData(im, 0, 0);
  }

  /** '원'을 비슷한 글자로 읽은 것 고치기 ('94506왼', '244,932워', '500환') */
  function wonFix(t) {
    return String(t).replace(/(\d)\s*[윈웬뭔퀀환왼워웜](?=\s|$|\[)/g, '$1원')
      .replace(/((?:^|\s)[+\-−–]?\d{1,3}(?:,\d{3})+)\s*월(?=\s|$)/g, '$1원'); // '-94,506 월' (날짜의 '12월'은 쉼표가 없어 그대로)
  }

  /** 왼쪽 로고 칸에서 배경과 다른 색이 많은 높이(로고가 있는 줄) 표시 — 잘린 로고도 포함 */
  function logoMask(c, edge) {
    const src = c.color || c, W = c.width, H = c.height;
    const x0 = 24 + Math.round(W * 0.02), x1 = Math.max(x0 + 10, edge - Math.round(W * 0.015)), ww = x1 - x0;
    const d = src.getContext('2d', { willReadFrequently: true }).getImageData(x0, 0, ww, H).data;
    const bgd = src.getContext('2d', { willReadFrequently: true }).getImageData(26, 0, 6, H).data;
    const cnt = new Map();
    for (let i = 0; i < bgd.length; i += 16) { const k = (bgd[i] >> 3) + ',' + (bgd[i + 1] >> 3) + ',' + (bgd[i + 2] >> 3); cnt.set(k, (cnt.get(k) || 0) + 1); }
    const bk = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0][0].split(',').map((v) => v * 8 + 4);
    const m = new Uint8Array(H);
    for (let y = 0; y < H; y++) {
      let n = 0;
      for (let x = 0; x < ww; x++) { const i = (y * ww + x) * 4; if (Math.abs(d[i] - bk[0]) + Math.abs(d[i + 1] - bk[1]) + Math.abs(d[i + 2] - bk[2]) > 14) n++; }
      if (n / ww > 0.45) for (let k = Math.max(0, y - 4); k <= Math.min(H - 1, y + 4); k++) m[k] = 1;
    }
    return m;
  }

  function rowMarks(c, edge) {
    const src = c.color || c, W = c.width, H = c.height;
    const x0 = 24 + Math.round(W * 0.02), x1 = Math.max(x0 + 10, edge - Math.round(W * 0.015)), ww = x1 - x0;
    const d = src.getContext('2d', { willReadFrequently: true }).getImageData(x0, 0, ww, H).data;
    // 배경색: 왼쪽 여백 칸에서 가장 흔한 색
    const bgd = src.getContext('2d', { willReadFrequently: true }).getImageData(26, 0, 6, H).data;
    const cnt = new Map();
    for (let i = 0; i < bgd.length; i += 16) { const k = (bgd[i] >> 3) + ',' + (bgd[i + 1] >> 3) + ',' + (bgd[i + 2] >> 3); cnt.set(k, (cnt.get(k) || 0) + 1); }
    const bk = [...cnt.entries()].sort((a, b) => b[1] - a[1])[0][0].split(',').map((v) => v * 8 + 4);
    const fill = new Float32Array(H);
    for (let y = 0; y < H; y++) {
      let n = 0;
      for (let x = 0; x < ww; x++) { const i = (y * ww + x) * 4; if (Math.abs(d[i] - bk[0]) + Math.abs(d[i + 1] - bk[1]) + Math.abs(d[i + 2] - bk[2]) > 14) n++; }
      fill[y] = n / ww;
    }
    const L = W * 0.1, out = [];
    for (let y = 0, y0 = -1; y <= H; y++) {
      if (y < H && fill[y] > 0.25) { if (y0 < 0) y0 = y; continue; }
      if (y0 >= 0) {
        const h = y - y0;
        if (h >= L * 0.55 && h <= L * 1.5 && y0 > 26 && y < H - 26) out.push({ y0, y1: y });
        y0 = -1;
      }
    }
    return out;
  }

  /**
   * 사진들을 읽어 글자로 돌려줍니다.
   * @param {File[]} files
   * @param {(msg:string, ratio:number)=>void} progress
   */
  async function readImages(files, progress) {
    const say = progress || (() => {});
    say('글자 인식 준비 중… (처음 한 번은 몇 MB 받아요)', 0);
    let cur = 0, total = files.length;
    onProg = (m) => {
      if (quiet) return;
      if (m.status === 'recognizing text') say(`${total > 1 ? `${cur + 1}/${total}장 ` : ''}글자 읽는 중…`, (cur + m.progress) / total);
      else if (/loading|initializ/.test(m.status) && cur === 0) say('글자 인식 준비 중… (처음 한 번은 몇 MB 받아요)', 0);
    };
    ppProg = (r) => say(r < 1 ? `글자 인식 엔진 받는 중… ${Math.round(r * 100)}% (처음 한 번만, 약 20MB)` : '글자 인식 준비 중…', r * 0.1);
    let w = await engine();
    ppProg = null;
    const all = [], images = [], marks = [];
    for (; cur < files.length; cur++) {
      const f = files[cur];
      if (cur > 0) all.push({ t: `──── 사진 ${cur + 1} ────`, sep: true, img: cur }); // 사진 경계: 날짜는 사진마다 따로 맞춤
      const bmp = await loadBitmap(f);
      const parts = prepare(bmp);
      images.push({ name: f.name || `사진 ${cur + 1}`, type: f.type || '', bytes: f.size || 0, w: bmp.width, h: bmp.height, dark: !!(parts[0] && parts[0].dark) });
      for (const c of parts) {
        c.img = images.length - 1;
        const pi = parts.indexOf(c);
        let got;
        try { got = await (w.pp ? readCanvasPP(w, c, (r) => say(`${total > 1 ? `${cur + 1}/${total}장 ` : ''}글자 읽는 중…`, (cur + (pi + r) / parts.length) / total)) : readCanvas(w, c)); }
        catch (e) { // 새 엔진이 도중에 멈춤 → 예비 엔진으로 이 사진부터 이어서
          if (!w.pp) throw e;
          console.warn('새 엔진 중단 → 예비 엔진', e);
          ppDead = true; ppP = null; w = await worker(); got = await readCanvas(w, c);
        }
        for (const o of got) {
          const cy = o.bbox ? (o.bbox.y0 + o.bbox.y1) / 2 : o.y;
          if (cy < c.keep[0] || cy >= c.keep[1]) continue;
          o.img = images.length - 1;
          all.push(o);
        }
        for (const r of c.rows || []) { const cy = (r.y0 + r.y1) / 2; if (cy >= c.keep[0] && cy < c.keep[1]) marks.push({ c, img: images.length - 1, bbox: { x0: 0, x1: c.width, y0: r.y0, y1: r.y1 } }); }
      }
      if (bmp.close) bmp.close();
    }
    onProg = null;
    say('정리하는 중…', 1);
    last = { lines: all, images, marks };
    return all.map((o) => o.t).join('\n');
  }

  let last = null; // 마지막으로 읽은 사진들의 줄 정보 (검증용)

  /** 검증 ①: 금액 줄을 다른 두 방식(대비 처리 전 2배 / 처리 후 1.5배)으로 다시 읽어 금액 목록을 돌려줌 */
  async function rereadAmount(li) {
    const o = last && last.lines[li];
    if (!o) return [];
    const w = await engine();
    const res = [];
    if (w.pp) { // 자르는 폭·크기·대비를 바꿔 두 번
      const b = o.bbox;
      for (const [src, p, k] of [[o.c.color, 6, 2], [o.c, 2, 1.25]]) { const n = lastAmt(wonFix((await lineOf(w, src, { x0: b.x0 - p, y0: b.y0 - p, x1: b.x1 + p, y1: b.y1 + p }, k)).text)); res.push(n ? +n.replace(/,/g, '') : null); }
      return res;
    }
    quiet = true;
    try {
      for (const [src, k] of [[o.c.raw || o.c, 2], [o.c, 1.5]]) {
        const b = o.bbox, cw = b.x1 - b.x0 + 16, ch = b.y1 - b.y0 + 12, pad = 16;
        const cc = document.createElement('canvas');
        cc.width = Math.round(cw * k) + pad * 2; cc.height = Math.round(ch * k) + pad * 2;
        const g = cc.getContext('2d');
        g.fillStyle = '#fff'; g.fillRect(0, 0, cc.width, cc.height);
        g.drawImage(src, Math.max(0, b.x0 - 8), Math.max(0, b.y0 - 6), cw, ch, pad, pad, Math.round(cw * k), Math.round(ch * k));
        await w.setParameters({ tessedit_pageseg_mode: '7' });
        const r = await w.recognize(cc);
        const ms = [...String(r.data.text || '').matchAll(/(\d[\d,\s]*?\d|\d)\s*[원윈웬환&#%]/g)];
        const num = ms.length ? ms[ms.length - 1][1].replace(/\s/g, '') : '';
        res.push(/^\d{1,3}(?:,\d{3})*$/.test(num) ? +num.replace(/,/g, '') : null);
      }
    } finally { quiet = false; await w.setParameters({ tessedit_pageseg_mode: '4' }); }
    return res;
  }
  /** 검증 ②: 원본 캡처에서 그 줄들 부분을 잘라 미리보기 그림으로 */
  function thumb(lis) {
    const os = lis.map((i) => (i && typeof i === 'object' ? i : last && last.lines[i])).filter(Boolean);
    if (!os.length) return '';
    const c = os[0].c, src = c.color || c;
    const same = os.filter((o) => o.c === c);
    const y0 = Math.max(0, Math.min(...same.map((o) => o.bbox.y0)) - 22), y1 = Math.min(c.height, Math.max(...same.map((o) => o.bbox.y1)) + 24);
    const x1 = Math.min(c.width, Math.max(...same.map((o) => o.bbox.x1)) + 16);
    const k = Math.min(1, 560 / x1);
    const cc = document.createElement('canvas');
    cc.width = Math.round(x1 * k); cc.height = Math.round((y1 - y0) * k);
    cc.getContext('2d').drawImage(src, 0, y0, x1, y1 - y0, 0, 0, cc.width, cc.height);
    // 긴 data: 주소를 표에 그대로 박으면(줄마다 수십 KB 글자) iPhone 이 그리다 말기도 해서 Blob 주소로
    const du = cc.toDataURL('image/jpeg', 0.8);
    try {
      const b = atob(du.split(',')[1]), a = new Uint8Array(b.length);
      for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i);
      const u = URL.createObjectURL(new Blob([a], { type: 'image/jpeg' }));
      blobs.push(u);
      return u;
    } catch (e) { return du; }
  }
  const blobs = [];

  window.FreeOcr = { readImages, rereadAmount, thumb, get last() { return last; }, clear: () => { last = null; blobs.splice(0).forEach((u) => URL.revokeObjectURL(u)); }, warm: () => engine().catch(() => {}), get engine() { return ppP && !ppDead ? 'pp' : 'tess'; } };
})();

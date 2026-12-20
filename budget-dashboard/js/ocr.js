/* 캡처 사진 → 글자 (무료, 폰 안에서 처리)
   Tesseract.js 를 이 사이트에서 직접 내려받아 브라우저 안에서 돌립니다. 사진은 서버로 가지 않아요.
   처음 한 번은 약 5MB(인식 엔진 + 한글 학습 데이터)를 받고, 그다음부터는 기기에 저장된 것을 씁니다. */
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
      for (let i = 0; i < d.length; i += 4) {
        let v = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
        if (dark) v = 255 - v;
        v = (v - 128) * O.contrast + 128; // 대비
        if (v > O.white) v = 255; // 옅은 회색 배경·구분선 지우기
        d[i] = d[i + 1] = d[i + 2] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
      g.putImageData(im, P, P);
      c.raw = raw;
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
    // 글자 칸 시작점: 확신도 높은 줄들의 시작 x 중 가장 흔한 값
    const W = c.width, cnt = new Map();
    for (const l of lines) if (l.confidence >= 80) { const k = Math.round(l.bbox.x0 / 8); cnt.set(k, (cnt.get(k) || 0) + 1); }
    let edge = 0, best = 0;
    for (const [k, n] of cnt) if (n > best || (n === best && k * 8 < edge)) { best = n; edge = k * 8; }
    const useEdge = best >= 3 && edge > W * 0.08 && edge < W * 0.4;
    const out = [];
    const crop = (x0, l) => {
      const y0 = Math.max(0, l.bbox.y0 - 6);
      const cw = Math.min(W, l.bbox.x1 + 10) - x0, ch = Math.min(c.height, l.bbox.y1 + 6) - y0;
      if (cw <= 10 || ch <= 6) return null;
      const cc = document.createElement('canvas'), pad = 12;
      cc.width = cw + pad * 2; cc.height = ch + pad * 2;
      const g = cc.getContext('2d');
      g.fillStyle = '#fff'; g.fillRect(0, 0, cc.width, cc.height);
      g.drawImage(c, x0, y0, cw, ch, pad, pad, cw, ch);
      return cc;
    };
    quiet = true;
    try {
      for (const l of lines) {
        let t = l.text.replace(/\n$/, ''), conf = l.confidence;
        const ws = l.words || [];
        const inGutter = useEdge && ws.some((x) => x.bbox.x1 < edge - 2);
        const inText = !useEdge || ws.some((x) => x.bbox.x0 >= edge - 6);
        const x0 = inGutter ? Math.max(0, edge - 6) : Math.max(0, l.bbox.x0 - 6);
        // ① 로고가 섞인 줄: 로고 오른쪽만 한 줄로 다시 읽기
        if (inGutter && inText && conf < 90) {
          const cc = crop(x0, l);
          if (cc) {
            await w.setParameters({ tessedit_pageseg_mode: '7' });
            const r2 = await w.recognize(cc);
            const t2 = (r2.data.text || '').trim();
            if (t2 && r2.data.confidence >= conf) { t = t2; conf = r2.data.confidence; }
          }
        }
        // ② 금액이 아닌 이름 줄인데 확신이 낮으면(영문 섞임: TESLA, MY(K-패스)) 한글+영문으로 다시 읽기
        if (inText && conf < 85 && !/\d\s*원/.test(t) && t.trim().length >= 2) {
          const cc = crop(x0, l);
          if (cc) {
            try {
              const w2 = await worker2();
              const r3 = await w2.recognize(cc);
              const t3 = (r3.data.text || '').trim();
              if (t3 && r3.data.confidence > conf + 5) { t = t3; conf = r3.data.confidence; }
            } catch (e) { /* 영문 데이터를 못 받으면 한글 결과 그대로 */ }
          }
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
        out.push(t);
      }
    } finally {
      quiet = false;
      await w.setParameters({ tessedit_pageseg_mode: '4' });
    }
    return out.join('\n');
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
    const w = await worker();
    const texts = [];
    for (; cur < files.length; cur++) {
      const bmp = await loadBitmap(files[cur]);
      for (const c of prepare(bmp)) {
        texts.push(await readCanvas(w, c));
      }
      if (bmp.close) bmp.close();
    }
    onProg = null;
    say('정리하는 중…', 1);
    return texts.join('\n');
  }

  window.FreeOcr = { readImages, warm: () => worker().catch(() => {}) };
})();

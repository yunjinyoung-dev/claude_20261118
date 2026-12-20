/* 캡처 사진 → 글자 (무료, 폰 안에서 처리)
   Tesseract.js 를 이 사이트에서 직접 내려받아 브라우저 안에서 돌립니다. 사진은 서버로 가지 않아요.
   처음 한 번은 약 6~8MB(인식 엔진 + 한글·영문 학습 데이터)를 받고, 그다음부터는 기기에 저장된 것을 씁니다. */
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
  function worker() {
    if (!workerP) workerP = loadLib().then(() => window.Tesseract.createWorker(['kor', 'eng'], 1, {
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
      const c = document.createElement('canvas');
      c.width = w; c.height = y1 - y;
      const g = c.getContext('2d', { willReadFrequently: true });
      g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height);
      g.drawImage(bmp, 0, y / sc, w0, (y1 - y) / sc, 0, 0, w, y1 - y);
      const im = g.getImageData(0, 0, c.width, c.height), d = im.data;
      let sum = 0;
      for (let i = 0; i < d.length; i += 4) sum += d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
      const dark = sum / (d.length / 4) < 110;
      for (let i = 0; i < d.length; i += 4) {
        let v = d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114;
        if (dark) v = 255 - v;
        v = (v - 128) * O.contrast + 128; // 대비
        if (v > O.white) v = 255; // 옅은 회색 배경·구분선 지우기
        d[i] = d[i + 1] = d[i + 2] = v < 0 ? 0 : v > 255 ? 255 : v;
      }
      g.putImageData(im, 0, 0);
      parts.push(c);
      if (y1 >= h) break;
    }
    return parts;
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
      if (m.status === 'recognizing text') say(`${total > 1 ? `${cur + 1}/${total}장 ` : ''}글자 읽는 중…`, (cur + m.progress) / total);
      else if (/loading|initializ/.test(m.status) && cur === 0) say('글자 인식 준비 중… (처음 한 번은 몇 MB 받아요)', 0);
    };
    const w = await worker();
    const texts = [];
    for (; cur < files.length; cur++) {
      const bmp = await loadBitmap(files[cur]);
      for (const c of prepare(bmp)) {
        const r = await w.recognize(c);
        texts.push(r.data.text);
      }
      if (bmp.close) bmp.close();
    }
    onProg = null;
    say('정리하는 중…', 1);
    return texts.join('\n');
  }

  window.FreeOcr = { readImages, warm: () => worker().catch(() => {}) };
})();

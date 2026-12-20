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
    const useEdge = best >= 3 && edge > W * 0.08 && edge < W * 0.4;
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
    quiet = true;
    try {
      for (const l of lines) {
        let t = l.text.replace(/\n$/, ''), conf = l.confidence;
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
            const t2 = (r2.data.text || '').trim();
            const tTxt = ws.filter((x) => x.bbox.x0 >= edge - 6).map((x) => x.text).join(' ');
            // 로고를 뺀 결과가 글자 칸 원래 결과보다 한글을 잃지 않았으면 채택
            if (t2 && (hangul(t2) >= hangul(tTxt) - 1 || /\d\s*원/.test(t2)) && jamoN(t2) <= jamoN(tTxt)) { t = t2; conf = r2.data.confidence; kw = { cc, words: wordsOf(r2) }; }
          }
        }
        // ② 금액이 아닌 줄에 미심쩍은 단어가 있으면(영문: TESLA, MY(K-패스)) 그 단어만 한글+영문 결과로
        if (inText && !/\d\s*원/.test(t) && t.trim().length >= 2 && (conf < 85 || jamo(t))) {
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
                if (f && f.trim() && hangul(f) >= hangul(t) * 0.8) t = f; // 한글을 잃는 보정은 버림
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
        if (useEdge && /\d\s*원/.test(t) && !/[가-힣]{2}/.test(t.replace(/원/g, ''))) {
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
            const all5 = [...String(r5.data.text || '').matchAll(/(\d[\d,\s]*?\d|\d)\s*원/g)];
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
        }
        const tw = ws.filter((x) => !useEdge || x.bbox.x0 >= edge - 6);
        const tb = tw.length ? { x0: Math.min(...tw.map((x) => x.bbox.x0)), y0: Math.min(...tw.map((x) => x.bbox.y0)), x1: Math.max(...tw.map((x) => x.bbox.x1)), y1: Math.max(...tw.map((x) => x.bbox.y1)) } : l.bbox;
        out.push({ t: t.replace(/\n/g, ' '), y: (l.bbox.y0 + l.bbox.y1) / 2, bbox: tb, blue: blueSeen, c });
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
    } finally {
      quiet = false;
      await w.setParameters({ tessedit_pageseg_mode: '4' });
    }
    return out.filter((o) => !o.drop);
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
    const all = [], images = [];
    for (; cur < files.length; cur++) {
      const f = files[cur];
      const bmp = await loadBitmap(f);
      const parts = prepare(bmp);
      images.push({ name: f.name || `사진 ${cur + 1}`, type: f.type || '', bytes: f.size || 0, w: bmp.width, h: bmp.height, dark: !!(parts[0] && parts[0].dark) });
      for (const c of parts) {
        c.img = images.length - 1;
        for (const o of await readCanvas(w, c)) all.push(o);
      }
      if (bmp.close) bmp.close();
    }
    onProg = null;
    say('정리하는 중…', 1);
    last = { lines: all, images };
    return all.map((o) => o.t).join('\n');
  }

  let last = null; // 마지막으로 읽은 사진들의 줄 정보 (검증용)

  /** 검증 ①: 금액 줄을 다른 두 방식(대비 처리 전 2배 / 처리 후 1.5배)으로 다시 읽어 금액 목록을 돌려줌 */
  async function rereadAmount(li) {
    const o = last && last.lines[li];
    if (!o) return [];
    const w = await worker();
    const res = [];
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
    const os = lis.map((i) => last && last.lines[i]).filter(Boolean);
    if (!os.length) return '';
    const c = os[0].c, src = c.color || c;
    const same = os.filter((o) => o.c === c);
    const y0 = Math.max(0, Math.min(...same.map((o) => o.bbox.y0)) - 22), y1 = Math.min(c.height, Math.max(...same.map((o) => o.bbox.y1)) + 24);
    const x1 = Math.min(c.width, Math.max(...same.map((o) => o.bbox.x1)) + 16);
    const k = Math.min(1, 560 / x1);
    const cc = document.createElement('canvas');
    cc.width = Math.round(x1 * k); cc.height = Math.round((y1 - y0) * k);
    cc.getContext('2d').drawImage(src, 0, y0, x1, y1 - y0, 0, 0, cc.width, cc.height);
    return cc.toDataURL('image/jpeg', 0.8);
  }

  window.FreeOcr = { readImages, rereadAmount, thumb, get last() { return last; }, clear: () => { last = null; }, warm: () => worker().catch(() => {}) };
})();

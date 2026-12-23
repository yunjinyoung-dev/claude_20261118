/* 글자 인식 일꾼 (PaddleOCR 한국어 모델 + ONNX Runtime, 모두 폰 안에서 실행)
   init → 모델 준비,  page → 글자 줄 찾기 + 읽기,  line → 한 줄만 읽기 */
/* global ort */
'use strict';
const BASE = new URL('../vendor/ppocr/', self.location.href).href;
const VER = 'ppocr-1'; // 모델 파일이 바뀌면 올림
importScripts(BASE + 'ort.wasm.min.js');
let det = null, rec = null, chars = null;

/** 큰 파일은 기기에 저장해 두고 다음부터는 내려받지 않음 */
async function load(name, step) {
  const url = BASE + name + '?v=' + VER;
  let cache = null, r = null;
  try { cache = await caches.open(VER); r = await cache.match(url); } catch (e) { cache = null; }
  if (!r) {
    r = await fetch(url);
    if (!r.ok) throw new Error('모델을 받지 못했어요 (HTTP ' + r.status + ')');
    if (cache) { try { await cache.put(url, r.clone()); } catch (e) { /* 저장 공간 부족: 이번만 사용 */ } }
  }
  const total = +r.headers.get('content-length') || 0, rd = r.body.getReader(), parts = [];
  let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); n += value.length; step(n, total); }
  const b = new Blob(parts);
  if (!name.endsWith('.bin')) return b;
  return new Response(b.stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
}
async function init(id) {
  if (rec) return;
  const files = ['ort.bin', 'det.bin', 'rec-ko.bin', 'dict-ko.txt'], size = [3.8e6, 8e6, 8.4e6, 5e4], got = [0, 0, 0, 0];
  const all = size.reduce((a, b) => a + b);
  const [wasm, d, r, dict] = await Promise.all(files.map((f, i) => load(f, (n) => { got[i] = Math.min(size[i], n); self.postMessage({ id, prog: got.reduce((a, b) => a + b) / all }); })));
  ort.env.wasm.numThreads = 1;
  ort.env.wasm.wasmPaths = BASE;
  ort.env.wasm.wasmBinary = wasm;
  const opt = { executionProviders: ['wasm'], graphOptimizationLevel: 'all' };
  det = await ort.InferenceSession.create(new Uint8Array(d), opt);
  rec = await ort.InferenceSession.create(new Uint8Array(r), opt);
  chars = [''].concat((await dict.text()).split('\n'), ' ');
}
/** 사진의 한 부분을 W×H 로 줄여(키워) 모델 입력으로. 모델은 B,G,R 순서 */
function sample(im, x0, y0, w, h, W, H, out, OW, mean, std) {
  const d = im.d, iw = im.w, ih = im.h, P = OW * H;
  for (let y = 0; y < H; y++) {
    const fy = Math.min(ih - 1, Math.max(0, y0 + (y + 0.5) * h / H - 0.5)), ya = Math.floor(fy), yb = Math.min(ih - 1, ya + 1), wy = fy - ya;
    for (let x = 0; x < W; x++) {
      const fx = Math.min(iw - 1, Math.max(0, x0 + (x + 0.5) * w / W - 0.5)), xa = Math.floor(fx), xb = Math.min(iw - 1, xa + 1), wx = fx - xa;
      const a = (ya * iw + xa) * 4, b = (ya * iw + xb) * 4, c = (yb * iw + xa) * 4, e = (yb * iw + xb) * 4;
      for (let k = 0; k < 3; k++) {
        const s = 2 - k;
        const v = (d[a + s] * (1 - wx) + d[b + s] * wx) * (1 - wy) + (d[c + s] * (1 - wx) + d[e + s] * wx) * wy;
        out[k * P + y * OW + x] = (v / 255 - mean[k]) / std[k];
      }
    }
  }
}
const M1 = [0.485, 0.456, 0.406], S1 = [0.229, 0.224, 0.225], M2 = [0.5, 0.5, 0.5];
async function detect(im) {
  const boxes = [], sc = Math.min(1, 960 / im.w), SPAN = 1500, LAP = 200;
  for (let top = 0; ; top += SPAN - LAP) { // 긴 캡처는 겹치게 나눠서 (메모리 절약)
    const h = Math.min(SPAN, im.h - top), last = top + h >= im.h;
    const W = Math.max(32, Math.round(im.w * sc / 32) * 32), H = Math.max(32, Math.round(h * sc / 32) * 32);
    const x = new Float32Array(3 * W * H);
    sample(im, 0, top, im.w, h, W, H, x, W, M1, S1);
    const o = await det.run({ [det.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, H, W]) });
    const p = o[det.outputNames[0]].data, seen = new Uint8Array(W * H), st = [];
    for (let i = 0; i < W * H; i++) {
      if (seen[i] || p[i] <= 0.3) continue;
      let xa = W, xb = 0, ya = H, yb = 0, n = 0, s = 0;
      st.push(i); seen[i] = 1;
      while (st.length) {
        const q = st.pop(), qx = q % W, qy = (q - qx) / W;
        n++; s += p[q];
        if (qx < xa) xa = qx; if (qx > xb) xb = qx; if (qy < ya) ya = qy; if (qy > yb) yb = qy;
        for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
          const nx = qx + dx, ny = qy + dy;
          if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
          const r = ny * W + nx;
          if (!seen[r] && p[r] > 0.3) { seen[r] = 1; st.push(r); }
        }
      }
      const bw = xb - xa + 1, bh = yb - ya + 1;
      if (bw < 4 || bh < 4 || s / n < 0.5) continue;
      const g = n * 1.6 / (2 * (bw + bh)), kx = im.w / W, ky = h / H;
      const b = { x0: Math.max(0, (xa - g) * kx), x1: Math.min(im.w, (xb + 1 + g) * kx), y0: top + Math.max(0, (ya - g) * ky), y1: top + Math.min(h, (yb + 1 + g) * ky) };
      const cy = (b.y0 + b.y1) / 2;
      if ((top > 0 && cy < top + LAP / 2) || (!last && cy >= top + h - LAP / 2)) continue; // 겹친 부분은 한쪽에서만
      boxes.push(b);
    }
    if (last) break;
  }
  return boxes;
}
async function recognize(im, b) {
  const w = b.x1 - b.x0, h = b.y1 - b.y0, H = 48;
  const W = Math.max(24, Math.min(3200, Math.ceil(H * w / h))), OW = Math.max(320, Math.ceil(W / 8) * 8);
  const x = new Float32Array(3 * H * OW);
  sample(im, b.x0, b.y0, w, h, W, H, x, OW, M2, M2);
  const o = (await rec.run({ [rec.inputNames[0]]: new ort.Tensor('float32', x, [1, 3, H, OW]) }))[rec.outputNames[0]];
  const T = o.dims[1], C = o.dims[2], p = o.data, SP = C - 1;
  const cs = [];
  let prev = 0, space = 0;
  for (let t = 0; t < T; t++) {
    let k = 0, best = -1;
    for (let c = 0, i = t * C; c < C; c++, i++) if (p[i] > best) { best = p[i]; k = c; }
    if (k !== SP && p[t * C + SP] > space) space = p[t * C + SP];
    if (k === SP) space = 1;
    else if (k && k !== prev) {
      if (cs.length && space > 0.3) cs.push({ c: ' ', p: 1, x: 0 }); // 띄어쓰기는 확률이 낮아도 살림
      cs.push({ c: chars[k], p: best, x: b.x0 + (t + 0.5) / T * OW / W * w });
      space = 0;
    } else if (k && k === prev && best > cs[cs.length - 1].p) cs[cs.length - 1].p = best;
    prev = k;
  }
  return { x0: b.x0, y0: b.y0, x1: b.x1, y1: b.y1, text: cs.map((c) => c.c).join(''), cs };
}
let q = Promise.resolve();
self.onmessage = (e) => { q = q.then(async () => {
  const { id, op, im, box } = e.data;
  try {
    let res = null;
    if (op === 'init') await init(id);
    else if (op === 'line') res = await recognize(im, box || { x0: 0, y0: 0, x1: im.w, y1: im.h });
    else if (op === 'page') {
      const bs = await detect(im); res = [];
      for (let i = 0; i < bs.length; i++) { res.push(await recognize(im, bs[i])); self.postMessage({ id, prog: (i + 1) / bs.length }); }
    }
    self.postMessage({ id, res });
  } catch (err) { self.postMessage({ id, err: String((err && err.message) || err) }); }
}); };

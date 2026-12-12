/*
 * 가벼운 SVG 차트 (외부 라이브러리 없음)
 * - stackedBars: 월별 누적 막대 (+열 단위 툴팁)
 * - signedBars: 양수/음수 막대 + 기준선
 * - lineChart: 꺾은선 + 십자선 툴팁
 * - simpleBars: 단일 계열 세로 막대
 */
(function (global) {
  'use strict';

  const NS = 'http://www.w3.org/2000/svg';
  const el = (tag, attrs = {}, parent) => {
    const n = document.createElementNS(NS, tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /* ---------- 공통 툴팁 ---------- */
  let tip;
  function tooltip() {
    if (!tip) {
      tip = document.createElement('div');
      tip.className = 'viz-tip';
      tip.setAttribute('role', 'status');
      document.body.appendChild(tip);
    }
    return tip;
  }
  function showTip(html, x, y) {
    const t = tooltip();
    t.innerHTML = html;
    t.style.display = 'block';
    const w = t.offsetWidth, h = t.offsetHeight;
    let left = x + 14, top = y + 14;
    if (left + w > window.innerWidth - 8) left = x - w - 14;
    if (top + h > window.innerHeight - 8) top = y - h - 14;
    t.style.left = Math.max(8, left) + 'px';
    t.style.top = Math.max(8, top) + 'px';
  }
  function hideTip() { if (tip) tip.style.display = 'none'; }
  document.addEventListener('scroll', hideTip, { passive: true });

  /* ---------- 축 눈금 ---------- */
  function niceTicks(min, max, count = 4) {
    if (min === max) { max = min + 1; }
    const span = max - min;
    const raw = span / count;
    const mag = Math.pow(10, Math.floor(Math.log10(raw)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count + 0.5) || 10 * mag;
    const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
    const ticks = [];
    for (let v = lo; v <= hi + step / 2; v += step) ticks.push(Math.round(v * 1e6) / 1e6);
    return ticks;
  }

  function frame(container, height, margin) {
    container.innerHTML = '';
    const width = Math.max(280, container.clientWidth || 600);
    const svg = el('svg', { viewBox: `0 0 ${width} ${height}`, width, height, class: 'viz', role: 'img' }, container);
    return { svg, width, height, m: margin, iw: width - margin.l - margin.r, ih: height - margin.t - margin.b };
  }

  function yAxis(f, ticks, y, fmt) {
    const g = el('g', { class: 'axis' }, f.svg);
    for (const t of ticks) {
      const yy = y(t);
      el('line', { x1: f.m.l, x2: f.width - f.m.r, y1: yy, y2: yy, class: t === 0 ? 'grid zero' : 'grid' }, g);
      const tx = el('text', { x: f.m.l - 8, y: yy + 4, 'text-anchor': 'end', class: 'tick' }, g);
      tx.textContent = fmt(t);
    }
  }
  function xLabels(f, labels, xCenter, every) {
    const g = el('g', { class: 'axis' }, f.svg);
    labels.forEach((lab, i) => {
      const last = labels.length - 1;
      if (i % every !== 0 && i !== last) return;
      if (i === last && i % every !== 0 && last % every < every * 0.6) return; // 직전 눈금과 겹치면 마지막 생략
      const t = el('text', { x: xCenter(i), y: f.height - f.m.b + 18, 'text-anchor': 'middle', class: 'tick' }, g);
      t.textContent = lab;
    });
  }
  const labelEvery = (n, iw, minPx = 44) => Math.max(1, Math.ceil(n / Math.max(1, Math.floor(iw / minPx))));

  /** 위쪽만 둥근 막대 경로 (아래는 기준선에 붙음) */
  function barPath(x, y0, w, y1, r) {
    const top = Math.min(y0, y1), bottom = Math.max(y0, y1), h = bottom - top;
    r = Math.min(r, w / 2, h);
    if (h <= 0) return '';
    const up = y1 < y0; // 위로 자라는 막대
    if (up) return `M${x},${bottom}V${top + r}Q${x},${top} ${x + r},${top}H${x + w - r}Q${x + w},${top} ${x + w},${top + r}V${bottom}Z`;
    return `M${x},${top}V${bottom - r}Q${x},${bottom} ${x + r},${bottom}H${x + w - r}Q${x + w},${bottom} ${x + w},${bottom - r}V${top}Z`;
  }

  /**
   * 누적 막대
   * @param opts { labels:[], series:[{key,label,color,values:[]}], faded:[bool], fmtAxis, tipHtml(i) , onClick(i) }
   */
  function stackedBars(container, opts) {
    const f = frame(container, opts.height || 280, { t: 12, r: 8, b: 28, l: 52 });
    const n = opts.labels.length;
    const totals = opts.labels.map((_, i) => opts.series.reduce((s, se) => s + Math.max(0, se.values[i] || 0), 0));
    const ticks = niceTicks(0, Math.max(1, ...totals));
    const yMax = ticks[ticks.length - 1];
    const y = (v) => f.m.t + f.ih - (v / yMax) * f.ih;
    yAxis(f, ticks, y, opts.fmtAxis);
    const band = f.iw / n;
    const bw = Math.max(4, Math.min(36, band * 0.62));
    const xc = (i) => f.m.l + band * i + band / 2;
    const gap = 2; // 세그먼트 사이 표면색 간격
    for (let i = 0; i < n; i++) {
      const g = el('g', { class: 'col' + (opts.faded && opts.faded[i] ? ' faded' : '') }, f.svg);
      let acc = 0;
      const segs = opts.series.map((s) => Math.max(0, s.values[i] || 0)).map((v, k) => ({ v, k })).filter((s) => s.v > 0);
      segs.forEach((s, j) => {
        const y0 = y(acc), y1 = y(acc + s.v);
        const isTop = j === segs.length - 1;
        const top = y1 + (isTop ? 0 : gap / 2), bot = y0 - (j === 0 ? 0 : gap / 2);
        if (bot - top > 0.3) {
          if (isTop) el('path', { d: barPath(xc(i) - bw / 2, bot, bw, top, 4), fill: opts.series[s.k].color }, g);
          else el('rect', { x: xc(i) - bw / 2, y: top, width: bw, height: bot - top, fill: opts.series[s.k].color }, g);
        }
        acc += s.v;
      });
      const hit = el('rect', { x: f.m.l + band * i, y: f.m.t, width: band, height: f.ih, class: 'hit' }, f.svg);
      hit.addEventListener('mousemove', (e) => { g.classList.add('hover'); showTip(opts.tipHtml(i), e.clientX, e.clientY); });
      hit.addEventListener('mouseleave', () => { g.classList.remove('hover'); hideTip(); });
      if (opts.onClick) { hit.style.cursor = 'pointer'; hit.addEventListener('click', () => { hideTip(); opts.onClick(i); }); }
    }
    xLabels(f, opts.labels, xc, labelEvery(n, f.iw));
  }

  /**
   * 양/음 막대 (+선택적 기준선)
   * @param opts { labels, values, faded, ref:{value,label}, posColor, negColor, fmtAxis, tipHtml(i), onClick }
   */
  function signedBars(container, opts) {
    const f = frame(container, opts.height || 240, { t: 14, r: 8, b: 28, l: 52 });
    const n = opts.labels.length;
    const vals = opts.values;
    const lo = Math.min(0, ...vals, opts.ref ? opts.ref.value : 0), hi = Math.max(0, ...vals, opts.ref ? opts.ref.value : 0);
    const ticks = niceTicks(lo, hi);
    const tMin = ticks[0], tMax = ticks[ticks.length - 1];
    const y = (v) => f.m.t + f.ih - ((v - tMin) / (tMax - tMin)) * f.ih;
    yAxis(f, ticks, y, opts.fmtAxis);
    const band = f.iw / n, bw = Math.max(4, Math.min(30, band * 0.6));
    const xc = (i) => f.m.l + band * i + band / 2;
    for (let i = 0; i < n; i++) {
      const v = vals[i];
      const g = el('g', { class: 'col' + (opts.faded && opts.faded[i] ? ' faded' : '') }, f.svg);
      el('path', { d: barPath(xc(i) - bw / 2, y(0), bw, y(v), 4), fill: v >= 0 ? opts.posColor : opts.negColor }, g);
      const hit = el('rect', { x: f.m.l + band * i, y: f.m.t, width: band, height: f.ih, class: 'hit' }, f.svg);
      hit.addEventListener('mousemove', (e) => { g.classList.add('hover'); showTip(opts.tipHtml(i), e.clientX, e.clientY); });
      hit.addEventListener('mouseleave', () => { g.classList.remove('hover'); hideTip(); });
      if (opts.onClick) { hit.style.cursor = 'pointer'; hit.addEventListener('click', () => { hideTip(); opts.onClick(i); }); }
    }
    if (opts.ref) {
      const yy = y(opts.ref.value);
      el('line', { x1: f.m.l, x2: f.width - f.m.r, y1: yy, y2: yy, class: 'ref' }, f.svg);
      const t = el('text', { x: f.width - f.m.r, y: yy - 5, 'text-anchor': 'end', class: 'ref-label' }, f.svg);
      t.textContent = opts.ref.label;
    }
    xLabels(f, opts.labels, xc, labelEvery(n, f.iw));
  }

  /**
   * 꺾은선
   * @param opts { labels, series:[{label,color,values,dim}], fmtAxis, fmtVal, height }
   */
  function lineChart(container, opts) {
    const f = frame(container, opts.height || 240, { t: 14, r: opts.series.length > 1 ? 64 : 16, b: 28, l: 52 });
    const n = opts.labels.length;
    const all = opts.series.flatMap((s) => s.values.filter((v) => v !== null && v !== undefined));
    const ticks = niceTicks(Math.min(0, ...all), Math.max(1, ...all));
    const tMin = ticks[0], tMax = ticks[ticks.length - 1];
    const y = (v) => f.m.t + f.ih - ((v - tMin) / (tMax - tMin)) * f.ih;
    const x = (i) => f.m.l + (n === 1 ? f.iw / 2 : (f.iw * i) / (n - 1));
    yAxis(f, ticks, y, opts.fmtAxis);
    const ends = [];
    for (const s of opts.series) {
      let d = '', last = -1;
      s.values.forEach((v, i) => {
        if (v === null || v === undefined) return;
        d += (d ? 'L' : 'M') + x(i).toFixed(1) + ',' + y(v).toFixed(1);
        last = i;
      });
      el('path', { d, fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round', class: s.dim ? 'line dim' : 'line' }, f.svg);
      if (last >= 0) {
        el('circle', { cx: x(last), cy: y(s.values[last]), r: 4, fill: s.color, class: 'end-dot' }, f.svg);
        if (opts.series.length > 1) ends.push({ y: y(s.values[last]), x: x(last), label: s.label }); // 계열이 하나면 이름표 생략
      }
    }
    // 끝점 이름표 (겹치면 아래로 밀기)
    ends.sort((a, b) => a.y - b.y);
    for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 14) ends[i].y = ends[i - 1].y + 14;
    for (const e of ends) {
      const t = el('text', { x: e.x + 8, y: e.y + 4, class: 'end-label' }, f.svg);
      t.textContent = e.label;
    }
    xLabels(f, opts.labels, x, labelEvery(n, f.iw, 36));
    // 십자선
    const cross = el('line', { y1: f.m.t, y2: f.m.t + f.ih, class: 'crosshair' }, f.svg);
    cross.style.display = 'none';
    const dots = opts.series.map((s) => { const c = el('circle', { r: 4, fill: s.color, class: 'hover-dot' }, f.svg); c.style.display = 'none'; return c; });
    const hit = el('rect', { x: f.m.l, y: f.m.t, width: f.iw, height: f.ih, class: 'hit' }, f.svg);
    hit.addEventListener('mousemove', (e) => {
      const r = f.svg.getBoundingClientRect();
      const px = ((e.clientX - r.left) / r.width) * f.width;
      const i = Math.max(0, Math.min(n - 1, Math.round(((px - f.m.l) / f.iw) * (n - 1))));
      cross.setAttribute('x1', x(i)); cross.setAttribute('x2', x(i)); cross.style.display = '';
      const rows = [];
      opts.series.forEach((s, k) => {
        const v = s.values[i];
        if (v === null || v === undefined) { dots[k].style.display = 'none'; return; }
        dots[k].setAttribute('cx', x(i)); dots[k].setAttribute('cy', y(v)); dots[k].style.display = '';
        rows.push(`<div class="tip-row"><i style="background:${s.color}"></i><span>${esc(s.label)}</span><b>${opts.fmtVal(v)}</b></div>`);
      });
      showTip(`<div class="tip-title">${esc(opts.tipTitle ? opts.tipTitle(i) : opts.labels[i])}</div>${rows.join('')}`, e.clientX, e.clientY);
    });
    hit.addEventListener('mouseleave', () => { cross.style.display = 'none'; dots.forEach((d) => (d.style.display = 'none')); hideTip(); });
  }

  /** 단일 계열 세로 막대 */
  function simpleBars(container, opts) {
    const f = frame(container, opts.height || 200, { t: 12, r: 8, b: 28, l: 52 });
    const n = opts.labels.length;
    const ticks = niceTicks(0, Math.max(1, ...opts.values));
    const yMax = ticks[ticks.length - 1];
    const y = (v) => f.m.t + f.ih - (v / yMax) * f.ih;
    yAxis(f, ticks, y, opts.fmtAxis);
    const band = f.iw / n, bw = Math.max(4, Math.min(opts.maxBar || 40, band * 0.6));
    const xc = (i) => f.m.l + band * i + band / 2;
    for (let i = 0; i < n; i++) {
      const g = el('g', { class: 'col' + (opts.highlight !== undefined && opts.highlight !== i ? ' muted' : '') }, f.svg);
      el('path', { d: barPath(xc(i) - bw / 2, y(0), bw, y(opts.values[i]), 4), fill: opts.color }, g);
      const hit = el('rect', { x: f.m.l + band * i, y: f.m.t, width: band, height: f.ih, class: 'hit' }, f.svg);
      hit.addEventListener('mousemove', (e) => { g.classList.add('hover'); showTip(opts.tipHtml(i), e.clientX, e.clientY); });
      hit.addEventListener('mouseleave', () => { g.classList.remove('hover'); hideTip(); });
    }
    xLabels(f, opts.labels, xc, labelEvery(n, f.iw, 28));
  }

  global.Charts = { stackedBars, signedBars, lineChart, simpleBars, showTip, hideTip, esc };
})(window);

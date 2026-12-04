/* 연봉 인사이트 — 화면 로직 */
(function () {
  "use strict";
  const SNAP = window.SNAPSHOT;
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const SERIES = ["var(--s1)", "var(--s2)", "var(--s3)", "var(--s4)", "var(--s5)"];
  const DART_VIEW = "https://dart.fss.or.kr/dsaf001/main.do?rcpNo=";

  // ------------------------------------------------------------ 숫자 표기
  function won(v) {
    if (v === null || v === undefined || !isFinite(v)) return "-";
    const man = Math.round(v / 1e4);
    const eok = Math.floor(man / 1e4), rest = man % 1e4;
    if (!eok) return rest.toLocaleString() + "만 원";
    return eok + "억" + (rest ? " " + rest.toLocaleString() + "만" : "") + " 원";
  }
  const eok = (v) => (v === null || v === undefined ? "-" : (v / 1e8).toFixed(2) + "억");
  const man = (v) => (v === null || v === undefined ? "-" : Math.round(v / 1e4).toLocaleString() + "만");
  const pct = (v, d = 0) => (v === null || v === undefined || !isFinite(v) ? "-" : (v * 100).toFixed(d) + "%");
  const yrs = (v) => (v === null || v === undefined ? "-" : v.toFixed(1) + "년");
  const ppl = (v) => (v === null || v === undefined ? "-" : Math.round(v).toLocaleString() + "명");
  const big = (v) => {
    if (v === null || v === undefined) return "-";
    if (v >= 1e12) return (v / 1e12).toFixed(2) + "조 원";
    return Math.round(v / 1e8).toLocaleString() + "억 원";
  };
  function diffPct(a, b) {
    if (!a || !b) return "";
    const d = a / b - 1;
    const cls = d >= 0 ? "up" : "down";
    return `<span class="${cls}">${d >= 0 ? "+" : ""}${(d * 100).toFixed(1)}%</span>`;
  }

  // ------------------------------------------------------------ 데이터
  // 스냅샷은 용량을 줄이려고 행을 배열로 담아 둡니다 → DART 응답 형태로 되돌립니다
  const ROW_KEYS = ["sexdstn", "fo_bbm", "rgllbr_co", "cnttk_co", "sm", "avrg_cnwk_sdytrn", "fyer_salary_totamt", "jan_salary_am"];
  for (const c of SNAP.companies) if (!c.rows && c.r) c.rows = c.r.map((a) => Object.fromEntries(ROW_KEYS.map((k, i) => [k, a[i]])));
  const companies = SNAP.companies.map((c) => ({ ...c, key: c.corp_code, s: Calc.summarize(c.rows), source: "snapshot" }))
    .filter((c) => c.s.all.people > 0 && c.s.all.avg);
  // 임원 보수: [인원, 총액, 1인 평균] 공시 원본 단위 → 원 단위
  function exPay(a, cap) {
    if (!a) return null;
    const [n, total, avg] = a;
    if (!n) return null;
    const t = Calc.scaleTotal(total, n);
    const v = Calc.scaleAvg(avg), per = t !== null ? t / n : null;
    const ok = (x) => x !== null && x >= 1e7 && x <= cap;  // 1인 연 1천만 원 ~ 상한
    // 평균과 총액÷인원 중 현실적인 범위에 있는 값을 씁니다(한쪽만 단위를 잘못 적은 공시가 있음)
    if (ok(v)) return { n, total: t, avg: v, derived: false };
    if (ok(per)) return { n, total: t, avg: per, derived: true };
    const any = v !== null ? v : per;
    return any ? { n, total: t, avg: any, suspect: true } : null;
  }
  for (const c of companies) {
    if (!c.ex) continue;
    c.exec = { reg: exPay(c.ex.g, 1e11), unreg: exPay(c.ex.u, 5e9), top: (c.ex.t || []).map(([nm, pos, amt]) => ({ nm, pos, amt: Calc.scaleAvg(amt) })) };
    const u = c.exec.unreg;
    c.exec.ratio = u && !u.suspect && u.n >= 3 && c.s.all.avg && !c.s.suspect ? u.avg / c.s.all.avg : null;
  }
  const sizes = SNAP.sizes || [];
  const SIZE_LABEL = { "중견기업": "중견기업(추정)", "중소기업": "중소기업(추정)" };
  const sizeLabel = (z) => SIZE_LABEL[z] || z || "규모 미상";
  const byKey = new Map(companies.map((c) => [c.key, c]));
  const industries = SNAP.industries;
  const groups = SNAP.groups || [];
  // 직원 수가 아주 적은 법인(지주회사 본사 등)은 평균이 크게 튀어 업권·그룹 평균과 순위에서 뺍니다
  const SMALL = SNAP.small || 100;
  const eligible = (c) => c.s.all.people >= SMALL && !c.s.suspect;
  const indStats = new Map(industries.map((i) => [i, Calc.industryStats(companies.filter((c) => c.industry === i && eligible(c)))]));
  const grpStats = new Map(groups.map((g) => [g, Calc.industryStats(companies.filter((c) => c.group === g && eligible(c)))]));
  const allStats = Calc.industryStats(companies.filter(eligible));
  const sizeStats = new Map(sizes.map((z) => [z, Calc.industryStats(companies.filter((c) => c.size === z && eligible(c)))]));
  const BASIS = `${SNAP.fiscal_year}년 사업보고서(${SNAP.fiscal_year + 1}년 3월 공시) 기준`;
  const BASIS_SHORT = `${SNAP.fiscal_year}년 사업보고서 기준`;
  const liveCos = new Map();

  // ------------------------------------------------------------ 분기 실적 (data/fin.js, 단위 백만 원)
  // 용량이 커서 화면이 먼저 뜬 뒤 따로 불러옵니다
  let FIN = null, finState = "idle";
  const finWaiters = [];
  function loadFin(cb) {
    if (FIN) return cb && cb();
    if (cb) finWaiters.push(cb);
    if (finState !== "idle") return;
    finState = "loading";
    const sc = document.createElement("script");
    sc.src = "data/fin.js";
    sc.onload = () => { FIN = window.FIN || null; finState = FIN ? "ready" : "missing"; finWaiters.splice(0).forEach((f) => f()); };
    sc.onerror = () => { finState = "missing"; finWaiters.splice(0).forEach((f) => f()); };
    document.head.appendChild(sc);
  }
  // 고용 추이 (data/hist.js): 다른 시점의 직원 현황 원본 행
  let HIST = null, histState = "idle";
  const HIST_Y0 = SNAP.fiscal_year - 1, HIST_KEY0 = `${SNAP.fiscal_year - 1}A`;
  const histWaiters = [];
  function loadHist(cb) {
    if (HIST) return cb && cb();
    if (cb) histWaiters.push(cb);
    if (histState !== "idle") return;
    histState = "loading";
    const sc = document.createElement("script");
    sc.src = "data/hist.js";
    sc.onload = () => { HIST = window.HIST || null; histState = HIST ? "ready" : "missing"; histWaiters.splice(0).forEach((f) => f()); };
    sc.onerror = () => { histState = "missing"; histWaiters.splice(0).forEach((f) => f()); };
    document.head.appendChild(sc);
  }
  const histCache = new Map();
  function histSum(c, key) {
    if (!HIST || !HIST.c[c.corp_code] || !HIST.c[c.corp_code][key]) return null;
    const ck = c.corp_code + key;
    if (!histCache.has(ck)) histCache.set(ck, Calc.summarize(HIST.c[c.corp_code][key].map((a) => Object.fromEntries(ROW_KEYS.map((k, i) => [k, a[i]])))));
    return histCache.get(ck);
  }
  // 작년 사업보고서 → 올해 사업보고서 변화율 (people: 직원 수, avg: 1인 평균 급여)
  function histGrowth(c, what) {
    const h = histSum(c, HIST_KEY0);
    if (!h || c.s.suspect || h.suspect) return null;
    const a = h.all[what], b = c.s.all[what];
    if (!a || !b) return null;
    if (what === "people" && (a < SMALL || b < SMALL)) return null;
    // 연봉 인상률: 평균이 최저임금 수준 미만인 해가 있으면(단시간 근로자 비중·공시 오류 등) 비율이 부풀려져 뺍니다
    if (what === "avg" && (a < 2.5e7 || b < 2.5e7 || h.all.people < SMALL || c.s.all.people < SMALL)) return null;
    return (b - a) / a;
  }
  const sgn = (v) => (v === null || v === undefined || !isFinite(v) ? "-" : `<span class="${v >= 0 ? "up" : "down"}">${v >= 0 ? "+" : ""}${(v * 100).toFixed(1)}%</span>`);
  const fmtM = (v) => {  // 백만 원 → 조·억
    if (v === null || v === undefined || !isFinite(v)) return "-";
    if (v === 0) return "0";
    const a = Math.abs(v);
    if (a >= 1e6) return (v / 1e6).toFixed(a >= 1e7 ? 1 : 2) + "조";
    if (a >= 100) return Math.round(v / 100).toLocaleString() + "억";
    return (v / 100).toFixed(1) + "억";
  };
  const FIN_IDX = { rev: 0, op: 1, net: 2 };
  function finOf(co) {
    if (!FIN || !FIN.c[co.corp_code]) return null;
    const d = FIN.c[co.corp_code], P = FIN.periods;
    const at = (p) => d.q[P.indexOf(p)] || [null, null, null];
    return { d, P, at };
  }
  // 최근 사업연도(사업보고서 연도) 연간 실적
  function finFY(co, m) {
    const f = finOf(co);
    if (!f) return null;
    const v = f.at(`${SNAP.fiscal_year}FY`);
    if (m === "margin") return v[0] && v[1] !== null ? v[1] / v[0] : null;
    return v[FIN_IDX[m]];
  } // corp_code → 실시간으로 불러온 회사 (스냅샷에 없는 회사 포함)

  const state = {
    server: false, live: false,
    view: "lookup", current: null,
    compare: [],
    indBasis: "avgWeighted", indOpen: new Set(), statBy: "industry",
    rankSort: { key: "avg", dir: -1 },
  };
  try {
    const saved = JSON.parse(localStorage.getItem("si.compare") || "[]");
    if (Array.isArray(saved)) state.compare = saved.filter((k) => byKey.has(k)).slice(0, 5);
  } catch (e) { /* 저장소를 못 쓰면 기본값 */ }
  if (!state.compare.length) state.compare = ["00126380", "00164779", "00266961", "00386937"];
  function saveCompare() { try { localStorage.setItem("si.compare", JSON.stringify(state.compare)); } catch (e) { /* 무시 */ } }

  const getCo = (key) => liveCos.get(key) || byKey.get(key) || null;
  const norm = (s) => String(s || "").replace(/\(주\)|㈜|주식회사|\s/g, "").toLowerCase();
  const ALIAS = { "케이티": "KT", "엘지": "LG", "에스케이": "SK", "네이버": "NAVER", "현대차": "현대자동차", "엔씨": "엔씨소프트",
    "국민은행": "KB국민은행", "기업은행": "IBK기업은행", "에스오일": "S-Oil", "포스코": "POSCO", "삼성sds": "삼성에스디에스", "sds": "삼성에스디에스",
    "케이티앤지": "KT&G", "한전": "한국전력", "하이닉스": "SK하이닉스", "엘지전자": "LG전자" };

  function snapSearch(q) {
    let n = norm(q);
    if (!n) return [];
    for (const [a, b] of Object.entries(ALIAS)) if (n.includes(norm(a))) n = n.replace(norm(a), norm(b));
    return companies
      .map((c) => {
        if (c.stock_code === n || c.corp_code === n) return [0, c];
        let r = 9;
        for (const nm of [c.name, ...(c.aliases || [])].map(norm)) r = Math.min(r, nm === n ? 1 : nm.startsWith(n) ? 2 : nm.includes(n) ? 3 : 9);
        return [r, c];
      })
      .filter((x) => x[0] < 9)
      .sort((a, b) => a[0] - b[0])
      .map((x) => x[1]);
  }

  // ------------------------------------------------------------ 서버(실시간) 연결
  async function api(path, opt) {
    const r = await fetch(path, opt);
    const d = await r.json().catch(() => ({ error: "응답을 읽지 못했습니다" }));
    if (!r.ok || d.error) throw new Error(d.error || `오류 ${r.status}`);
    return d;
  }
  async function checkServer() {
    if (location.protocol === "file:") return;
    try {
      const d = await api("/api/status");
      state.server = !!d.server;
      state.live = !!d.live;
    } catch (e) { state.server = false; }
    renderLive();
  }
  function renderLive() {
    const b = $("#liveBtn");
    b.classList.toggle("on", state.live);
    $("#liveText").textContent = state.live ? "DART 실시간" : BASIS_SHORT;
    b.title = state.live ? "OpenDART에 연결되어 모든 공시 기업을 연도별로 조회합니다" : "수록된 " + companies.length + "곳, " + BASIS + " · 눌러서 실시간 조회 설정";
  }
  $("#liveBtn").addEventListener("click", () => {
    const dlg = $("#keyDlg");
    $("#keyErr").textContent = "";
    if (!state.server) {
      $("#keyMsg").innerHTML = "지금은 파일을 직접 열었거나 정적 호스팅으로 실행 중이라 수록된 <b>" + companies.length +
        "곳(" + BASIS + ")</b>만 보여 줍니다.<br><br>모든 공시 기업을 연도별로 조회하려면 폴더의 <code>server.py</code>를 실행하세요 (README 참고). OpenDART 인증키는 무료로 발급됩니다.";
      $("#keyInput").closest("label").hidden = true; $("#keySave").hidden = true;
    } else {
      $("#keyMsg").innerHTML = state.live ? "연결되어 있습니다. 다른 인증키로 바꾸려면 새로 입력하세요." :
        "OpenDART(opendart.fss.or.kr) 인증키를 넣으면 사업보고서를 내는 모든 회사의 연봉을 연도별로 조회합니다. 키는 이 컴퓨터의 <code>dart_api_key.txt</code>에만 저장됩니다.";
      $("#keyInput").closest("label").hidden = false; $("#keySave").hidden = false;
    }
    // 구형 사파리(15.4 미만)는 <dialog>를 지원하지 않아 속성으로 엽니다
    if (typeof dlg.showModal === "function") dlg.showModal(); else dlg.setAttribute("open", "");
  });
  function closeDlg() {
    const d = $("#keyDlg");
    if (typeof d.close === "function") d.close(); else d.removeAttribute("open");
  }
  $("#keyForm").addEventListener("click", (e) => {
    const b = e.target.closest("button[value=cancel]");
    if (b) { e.preventDefault(); closeDlg(); }
  });
  $("#keyForm").addEventListener("submit", async (e) => {
    if (e.submitter && e.submitter.value === "cancel") return;
    e.preventDefault();
    const key = $("#keyInput").value.trim();
    $("#keySave").disabled = true; $("#keyErr").textContent = "확인 중… (처음 연결 시 회사 목록을 받느라 몇 초 걸립니다)";
    try {
      await api("/api/key", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key }) });
      state.live = true; renderLive(); closeDlg();
      if (state.current) showCompany(state.current);
    } catch (err) { $("#keyErr").textContent = err.message; }
    finally { $("#keySave").disabled = false; }
  });

  // KSIC 업종코드 → 업권 (실시간으로 불러온 회사의 업권 비교용 추정)
  function industryFromKsic(code) {
    const c = String(code || "");
    const rules = [["5821", "게임"], ["2042", "유통·소비재"], ["2820", "2차전지"], ["26", "전자·반도체"], ["30", "자동차"], ["19", "정유·화학"], ["20", "정유·화학"],
      ["24", "중공업·철강·방산"], ["25", "중공업·철강·방산"], ["29", "중공업·철강·방산"], ["31", "중공업·철강·방산"], ["58", "IT·플랫폼"], ["62", "IT·플랫폼"], ["63", "IT·플랫폼"],
      ["61", "통신"], ["641", "은행"], ["6612", "증권"], ["661", "증권"], ["65", "보험"], ["10", "유통·소비재"], ["11", "유통·소비재"], ["12", "유통·소비재"],
      ["46", "유통·소비재"], ["47", "유통·소비재"], ["41", "건설"], ["42", "건설"], ["21", "제약·바이오"], ["49", "운송"], ["50", "운송"], ["51", "운송"], ["52", "운송"], ["35", "에너지·공기업"]];
    for (const [p, i] of rules) if (c.startsWith(p)) return i;
    return null;
  }

  async function loadLive(key, nameHint) {
    const yNow = new Date().getFullYear();
    const years = [];
    for (let y = yNow - 5; y <= yNow - 1; y++) years.push(y);
    const [emp, info] = await Promise.all([
      api(`/api/employees?corp_code=${key}&years=${years.join(",")}`),
      api(`/api/company?corp_code=${key}`).catch(() => null),
    ]);
    const series = {};
    let errors = [];
    for (const y of years) {
      const d = emp.years[String(y)];
      if (d && d.status === "000" && d.items.length) {
        series[y] = { s: Calc.summarize(d.items), rows: d.items, rcept_no: d.items[0].rcept_no };
      } else if (d && d.status !== "013") errors.push(`${y}: ${d.status_text || d.message}`);
    }
    const ys = Object.keys(series).map(Number).sort();
    const snap = byKey.get(key);
    const latest = ys.length ? ys[ys.length - 1] : null;
    const co = {
      key, corp_code: key,
      name: snap ? snap.name : (info && info.corp_name) || nameHint || key,
      stock_code: (info && info.stock_code) || (snap && snap.stock_code) || "",
      industry: snap ? snap.industry : industryFromKsic(info && info.induty_code),
      industryGuess: !snap,
      corp_cls: info && info.corp_cls,
      note: snap && snap.note,
      source: "live",
      series, years: ys, errors,
      year: latest,
      s: latest ? series[latest].s : null,
      rows: latest ? series[latest].rows : [],
      rcept_no: latest ? series[latest].rcept_no : null,
    };
    liveCos.set(key, co);
    return co;
  }

  // ------------------------------------------------------------ 툴팁
  const tip = $("#tip");
  function showTip(html, x, y) {
    tip.innerHTML = html; tip.hidden = false;
    const r = tip.getBoundingClientRect();
    let left = x + 14, top = y + 14;
    if (left + r.width > innerWidth - 8) left = x - r.width - 14;
    if (top + r.height > innerHeight - 8) top = y - r.height - 14;
    tip.style.left = Math.max(8, left) + "px"; tip.style.top = Math.max(8, top) + "px";
  }
  document.addEventListener("pointermove", (e) => {
    const t = e.target.closest && e.target.closest("[data-tip]");
    if (t) showTip(t.getAttribute("data-tip"), e.clientX, e.clientY);
    else tip.hidden = true;
  });
  document.addEventListener("scroll", () => (tip.hidden = true), true);

  // ------------------------------------------------------------ 차트 (HTML 막대 · SVG)
  /** items: [{label, value, color, tip, sel, key, valText}] */
  function hbars(items, opt = {}) {
    const max = Math.max(opt.max || 0, ...items.map((i) => i.value || 0), opt.ref ? opt.ref.value : 0, 1e-9);
    const ref = opt.ref ? `<div class="ref" style="left:${(opt.ref.value / max) * 100}%"></div>` : "";
    return `<div class="hbars">${items.map((i) => `
      <div class="hb${i.sel ? " sel" : ""}">
        <div class="lab${i.key ? " click" : ""}" ${i.key ? `data-go="${i.key}"` : ""} title="${esc(i.label)}">${esc(i.label)}</div>
        <div class="plot" data-tip="${esc(i.tip || "")}"><div class="bar" style="width:${Math.max(0, (i.value || 0) / max) * 100}%;background:${i.color || "var(--accent)"}"></div>${ref}</div>
        <div class="val">${i.valText ?? ""}</div>
      </div>`).join("")}</div>`;
  }

  function niceTicks(lo, hi, n = 5) {
    const span = hi - lo || 1;
    const step0 = span / n, mag = Math.pow(10, Math.floor(Math.log10(step0)));
    const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= n) || mag * 10;
    const t = [];
    const end = Math.ceil(hi / step - 1e-9) * step;
    for (let v = Math.floor(lo / step + 1e-9) * step; v <= end + step * 1e-6; v += step) t.push(+v.toFixed(10));
    return t;
  }

  /** 산점도: points [{x, y, label, key, on, tip}] */
  function scatter(points, o) {
    const W = 920, H = 420, m = { l: 56, r: 16, t: 12, b: 40 };
    const xs = points.map((p) => p.x), ys = points.map((p) => p.y);
    const x0 = 0, x1 = Math.ceil(Math.max(...xs, 1) / 5) * 5;
    const yTicks = niceTicks(Math.min(...ys) * 0.9, Math.max(...ys) * 1.03);
    const y0 = yTicks[0], y1 = yTicks[yTicks.length - 1];
    const X = (v) => m.l + ((v - x0) / (x1 - x0)) * (W - m.l - m.r);
    const Y = (v) => H - m.b - ((v - y0) / (y1 - y0)) * (H - m.t - m.b);
    const xt = niceTicks(x0, x1, 6);
    const pts = [...points].sort((a, b) => a.on - b.on);
    const lab = points.filter((p) => p.on).sort((a, b) => b.y - a.y);
    // 위에서부터 이름을 붙이되, 이미 붙인 이름과 겹치면 건너뜀 (나머지는 마우스를 올리면 보임)
    const placed = [], labelSet = new Set();
    for (const p of lab) {
      if (labelSet.size >= (o.labelTop || 6)) break;
      const px = X(p.x), py = Y(p.y), w = p.label.length * 11 + 10;
      if (placed.some((q) => Math.abs(q.y - py) < 15 && px < q.x + q.w && q.x < px + w)) continue;
      placed.push({ x: px, y: py, w }); labelSet.add(p.key);
    }
    return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.aria)}">
      <g class="axis">
        ${yTicks.map((t) => `<line class="gridl" x1="${m.l}" x2="${W - m.r}" y1="${Y(t)}" y2="${Y(t)}"/><text x="${m.l - 8}" y="${Y(t) + 4}" text-anchor="end">${(t / 1e8).toFixed(1)}억</text>`).join("")}
        ${xt.map((t) => `<text x="${X(t)}" y="${H - m.b + 18}" text-anchor="middle">${t}년</text>`).join("")}
        <line class="base" x1="${m.l}" x2="${W - m.r}" y1="${H - m.b}" y2="${H - m.b}"/>
        <text x="${W - m.r}" y="${H - 4}" text-anchor="end">평균 근속 →</text>
      </g>
      ${pts.map((p) => `<circle class="pt" cx="${X(p.x)}" cy="${Y(p.y)}" r="${p.on ? 6 : 4.5}" fill="${p.on ? "var(--accent)" : "var(--dim)"}" stroke="var(--surface)" stroke-width="2" data-go="${p.key}" data-tip="${esc(p.tip)}"/>`).join("")}
      ${points.filter((p) => labelSet.has(p.key)).map((p) => `<text class="lbl" x="${X(p.x) + 9}" y="${Y(p.y) + 4}">${esc(p.label)}</text>`).join("")}
    </svg></div>`;
  }

  /** 선 차트: years[], series [{name, color, values{year: v}}] */
  function lines(years, series, o = {}) {
    const W = 900, H = 300, m = { l: 56, r: 64, t: 14, b: 30 };
    const has = (v) => v !== null && v !== undefined && isFinite(v);
    const all = series.flatMap((s) => years.map((y) => s.values[y]).filter(has));
    if (!all.length) return "";
    const mn = Math.min(...all), mx = Math.max(...all);
    const yt = niceTicks(mn < 0 ? mn * 1.08 : mn * 0.92, mx < 0 ? mx * 0.92 : mx * 1.04, 4);
    const y0 = yt[0], y1 = yt[yt.length - 1];
    const X = (i) => m.l + (years.length === 1 ? (W - m.l - m.r) / 2 : (i / (years.length - 1)) * (W - m.l - m.r));
    const Y = (v) => H - m.b - ((v - y0) / (y1 - y0)) * (H - m.t - m.b);
    const fmt = o.fmt || eok;
    const paths = series.map((s) => {
      const pts = years.map((y, i) => (has(s.values[y]) ? [X(i), Y(s.values[y]), y, s.values[y]] : null)).filter(Boolean);
      const d = pts.map((p, i) => (i ? "L" : "M") + p[0].toFixed(1) + " " + p[1].toFixed(1)).join(" ");
      const last = pts[pts.length - 1];
      return `<path d="${d}" fill="none" stroke="${s.color}" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>
        ${pts.map((p) => `<circle cx="${p[0]}" cy="${p[1]}" r="4" fill="${s.color}" stroke="var(--surface)" stroke-width="2"/>`).join("")}
        ${last ? `<text class="lbl" x="${last[0] + 9}" y="${last[1] + 4}">${esc(s.name)}</text>` : ""}`;
    }).join("");
    const cols = years.map((y, i) => {
      const w = (W - m.l - m.r) / Math.max(1, years.length - 1);
      const body = series.map((s) => `${esc(s.name)} <b>${fmt(s.values[y])}</b>`).join("<br>");
      return `<rect x="${X(i) - w / 2}" y="${m.t}" width="${w}" height="${H - m.t - m.b}" fill="transparent" data-tip="${esc(`<b>FY${y}</b><br>${body}`)}"/>`;
    }).join("");
    return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(o.aria || "연도별 추이")}">
      <g class="axis">
        ${yt.map((t) => `<line class="gridl" x1="${m.l}" x2="${W - m.r}" y1="${Y(t)}" y2="${Y(t)}"/><text x="${m.l - 8}" y="${Y(t) + 4}" text-anchor="end">${fmt(t)}</text>`).join("")}
        ${years.map((y, i) => `<text x="${X(i)}" y="${H - 8}" text-anchor="middle">${y}</text>`).join("")}
      </g>${paths}${cols}</svg></div>`;
  }

  // ------------------------------------------------------------ 탭
  function setView(v) {
    state.view = v;
    $$(".tabs button").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.view === v)));
    $$(".view").forEach((s) => (s.hidden = s.id !== "view-" + v));
    if (v === "compare") renderCompare();
    if (v === "industry") renderIndustry();
    if (v === "ranking") renderRanking();
    if (v === "about") renderAbout();
    try { history.replaceState(null, "", "#" + v + (v === "lookup" && state.current ? "/" + state.current : "")); } catch (e) { /* 무시 */ }
    scrollTo({ top: 0 });
  }
  $$(".tabs button").forEach((b) => b.addEventListener("click", () => setView(b.dataset.view)));
  document.addEventListener("click", (e) => {
    const g = e.target.closest("[data-go]");
    if (g) { e.preventDefault(); openCompany(g.dataset.go); }
  });
  function openCompany(key, nameHint) {
    if (state.view !== "lookup") setView("lookup");
    showCompany(key, nameHint);
  }

  // ------------------------------------------------------------ 검색 상자 (조회·비교 공용)
  function bindSearch(input, list, onPick) {
    let items = [], idx = -1, seq = 0, timer = null;
    function draw() {
      if (!items.length) {
        list.innerHTML = `<li class="empty">${state.live ? "검색 결과가 없습니다" : "수록 기업 중 결과가 없습니다 · 실시간 조회를 켜면 모든 공시 기업을 찾을 수 있습니다"}</li>`;
      } else {
        list.innerHTML = items.map((it, i) => `<li role="option" aria-selected="${i === idx}" data-i="${i}">
          <span class="nm">${esc(it.name)}</span>
          ${it.snap ? `<span class="badge">${esc(it.snap.industry)}</span>` : `<span class="badge live">실시간</span>`}
          <span class="meta">${it.stock_code ? esc(it.stock_code) : "비상장"}${it.snap ? " · " + eok(it.snap.s.all.avg) : ""}</span></li>`).join("");
      }
      list.hidden = false;
    }
    async function update() {
      const q = input.value.trim();
      const my = ++seq;
      if (!q) { list.hidden = true; items = []; return; }
      const local = snapSearch(q).slice(0, 8).map((c) => ({ key: c.key, name: c.name, stock_code: c.stock_code, snap: c }));
      items = local; idx = items.length ? 0 : -1; draw();
      if (state.live) {
        clearTimeout(timer);
        timer = setTimeout(async () => {
          try {
            const d = await api("/api/search?q=" + encodeURIComponent(q));
            if (my !== seq) return;
            const have = new Set(items.map((i) => i.key));
            for (const r of d.results) if (!have.has(r.corp_code)) items.push({ key: r.corp_code, name: r.name, stock_code: r.stock_code, snap: byKey.get(r.corp_code) });
            items = items.slice(0, 14);
            if (idx < 0 && items.length) idx = 0;
            draw();
          } catch (e) { /* 실시간 검색 실패 시 스냅샷 결과만 */ }
        }, 180);
      }
    }
    function pick(i) {
      const it = items[i];
      if (!it) return;
      list.hidden = true; input.value = ""; items = [];
      onPick(it.key, it.name);
    }
    input.addEventListener("input", update);
    input.addEventListener("focus", () => input.value.trim() && update());
    input.addEventListener("keydown", (e) => {
      if (list.hidden) return;
      if (e.key === "ArrowDown") { idx = Math.min(items.length - 1, idx + 1); draw(); e.preventDefault(); }
      else if (e.key === "ArrowUp") { idx = Math.max(0, idx - 1); draw(); e.preventDefault(); }
      else if (e.key === "Enter") { pick(idx < 0 ? 0 : idx); e.preventDefault(); }
      else if (e.key === "Escape") list.hidden = true;
    });
    list.addEventListener("pointerdown", (e) => {
      const li = e.target.closest("li[data-i]");
      if (li) { e.preventDefault(); pick(+li.dataset.i); }
    });
    input.addEventListener("blur", () => setTimeout(() => (list.hidden = true), 120));
  }

  // ------------------------------------------------------------ 기업 조회
  const QUICK = ["삼성전자", "SK하이닉스", "현대자동차", "NAVER", "카카오", "KB국민은행", "삼성증권", "SK텔레콤", "LG에너지솔루션", "대한항공"];
  $("#quick").innerHTML = QUICK.map((n) => companies.find((c) => c.name === n)).filter(Boolean)
    .map((c) => `<button class="chip" data-go="${c.key}">${esc(c.name)}</button>`).join("");
  bindSearch($("#q"), $("#suggest"), (key, name) => showCompany(key, name));

  function rankIn(list, co, f) {
    const sorted = list.filter((c) => f(c) !== null && f(c) !== undefined).sort((a, b) => f(b) - f(a));
    const i = sorted.findIndex((c) => c.key === co.key);
    return i < 0 ? null : { rank: i + 1, of: sorted.length };
  }

  async function showCompany(key, nameHint) {
    state.current = key;
    try { history.replaceState(null, "", "#lookup/" + key); } catch (e) { /* 무시 */ }
    const box = $("#detail");
    const snap = byKey.get(key);
    if (state.live) {
      box.innerHTML = snap ? renderDetail(snap) + `<div class="loading">DART에서 연도별 추이를 불러오는 중…</div>` : `<div class="loading">DART에서 ${esc(nameHint || "")} 공시를 불러오는 중…</div>`;
      try {
        const co = liveCos.get(key) || (await loadLive(key, nameHint));
        if (state.current !== key) return;
        if (!co.s) {
          box.innerHTML = `<div class="panel empty-state"><strong>${esc(co.name)}</strong>최근 5개 사업연도의 사업보고서 「직원 현황」 공시가 없습니다.<br>
            사업보고서 제출 대상(상장사·일정 규모 이상 증권 발행 법인)이 아니면 DART에 연봉 정보가 없습니다.${co.errors.length ? `<br><span class="error">${esc(co.errors.join(" / "))}</span>` : ""}</div>`;
          return;
        }
        box.innerHTML = renderDetail(co);
      } catch (err) {
        box.innerHTML = (snap ? renderDetail(snap) : "") + `<div class="panel error">실시간 조회 실패: ${esc(err.message)}</div>`;
      }
    } else if (snap) {
      box.innerHTML = renderDetail(snap);
    } else {
      box.innerHTML = `<div class="panel empty-state"><strong>수록되지 않은 기업입니다</strong>오른쪽 위 버튼으로 실시간 조회를 켜면 DART의 모든 공시 기업을 찾을 수 있습니다.</div>`;
    }
    const btn = $("#addCmp");
    if (btn) btn.addEventListener("click", () => {
      if (!state.compare.includes(key)) {
        if (state.compare.length >= 5) state.compare.shift();
        state.compare.push(key); saveCompare();
      }
      setView("compare");
    });
  }

  const HAS_EXEC = companies.some((c) => c.ex);
  function execHtml(co) {
    if (!HAS_EXEC) return "";  // 임원 보수 자료를 아직 넣지 않은 배포
    const e = co.exec;
    if (!e || (!e.reg && !e.unreg)) return co.source === "snapshot" ? `<div class="panel"><h2>임원 vs 직원 보수</h2><p class="hint">사업보고서 「임원의 보수 등」에서 이 회사의 임원 보수 공시를 찾지 못했습니다.</p></div>` : "";
    const staff = co.s.all.avg;
    const x = (v) => (v && staff ? ` <em>직원의 ${(v / staff).toFixed(1)}배</em>` : "");
    const items = [{ label: "직원 평균", value: staff, color: "var(--bench)", valText: eok(staff), tip: `직원 1인 평균 ${won(staff)} · ${ppl(co.s.all.people)}` }];
    if (e.unreg) items.push({ label: "미등기임원 평균", value: e.unreg.avg, color: "var(--accent)", sel: true, valText: `${eok(e.unreg.avg)}${x(e.unreg.avg)}`, tip: `미등기임원 ${e.unreg.n.toLocaleString()}명 · 1인 평균 ${won(e.unreg.avg)}` });
    if (e.reg) items.push({ label: "등기임원 평균", value: e.reg.avg, color: "var(--s2)", valText: `${eok(e.reg.avg)}${x(e.reg.avg)}`, tip: `등기이사·감사 ${e.reg.n}명(사외이사 포함) · 1인 평균 ${won(e.reg.avg)}` });
    const top = e.top && e.top.length ? `<h3 style="margin:16px 0 6px;font-size:15px">보수 5억 원 이상 임원 <small>${e.top.length}명</small></h3>
      <div class="table-wrap"><table class="tbl"><thead><tr><th>이름</th><th class="l">직책</th><th>보수 총액</th><th>직원 평균의</th></tr></thead><tbody>
      ${e.top.map((t) => `<tr><td>${esc(t.nm)}</td><td class="l muted">${esc(t.pos)}</td><td>${won(t.amt)}</td><td>${t.amt && staff ? (t.amt / staff).toFixed(1) + "배" : "-"}</td></tr>`).join("")}</tbody></table></div>` : "";
    return `<div class="panel"><h2>임원 vs 직원 보수 <small>${co.year}년 사업보고서 「임원의 보수 등」</small></h2>
      <div class="legend"><span><i style="background:var(--bench)"></i>직원</span><span><i style="background:var(--accent)"></i>미등기임원</span><span><i style="background:var(--s2)"></i>등기임원(사외이사 포함)</span></div>
      ${hbars(items)}
      ${top}
      <div class="note"><b>미등기임원</b>은 등기하지 않은 상무·전무급 임원으로, 실무 임원 보수를 보기에 알맞습니다. <b>등기임원 평균</b>은 사내이사와 보수가 낮은 사외이사·감사위원이 섞인 평균입니다. 5억 원 이상 개인별 보수는 공시 의무가 있는 등기임원만 나옵니다(퇴직금이 포함된 경우가 있습니다).${(e.unreg && e.unreg.derived) || (e.reg && e.reg.derived) ? " 일부 평균은 공시된 1인 평균이 단위가 맞지 않아 총액 ÷ 인원으로 계산했습니다." : ""}${(e.unreg && e.unreg.suspect) || (e.reg && e.reg.suspect) ? ` <span class="error">공시된 임원 보수 금액이 비정상적으로 커서(단위 오기로 보임) 배율 순위에서 뺐습니다. DART 원문으로 확인하세요.</span>` : ""}</div></div>`;
  }

  function histHtml(co) {
    if (!HIST) {
      if (histState === "missing") return "";
      loadHist(() => { const b = $("#histBox"); if (b && finCo === co) b.innerHTML = histHtml(co); });
      return `<div class="panel"><h2>고용 추이</h2><p class="hint">고용 추이 자료를 불러오는 중…</p></div>`;
    }
    const pts = [];
    const add = (key, label, s, annual) => { if (s && s.all.people) pts.push({ key, label, s, annual }); };
    for (const p of HIST.periods.filter((x) => x.endsWith("A") && +x.slice(0, 4) < co.year)) add(p, `${p.slice(0, 4)}년 말`, histSum(co, p), true);
    add("cur", `${co.year}년 말`, co.s, true);
    for (const p of HIST.periods.filter((x) => x.endsWith("H") && +x.slice(0, 4) > co.year)) add(p, `${p.slice(0, 4)}년 6월 말`, histSum(co, p), false);
    if (pts.length < 2) return `<div class="panel"><h2>고용 추이</h2><p class="hint">다른 시점의 직원 현황 공시가 없어 추이를 보여 드릴 수 없습니다.</p></div>`;
    const ch = (a, b) => (a && b ? (b - a) / a : null);
    const chart = lines(pts.map((x) => x.label), [
      { name: "전체", color: "var(--s3)", values: Object.fromEntries(pts.map((x) => [x.label, x.s.all.people])) },
      { name: "남성", color: "var(--male)", values: Object.fromEntries(pts.map((x) => [x.label, x.s.male.people])) },
      { name: "여성", color: "var(--female)", values: Object.fromEntries(pts.map((x) => [x.label, x.s.female.people])) },
    ], { fmt: (v) => Math.round(v).toLocaleString() + "명", aria: "직원 수 추이" });
    const rowsH = pts.map((x, i) => {
      const prev = i ? pts[i - 1] : null;
      return `<tr><td>${x.label}${x.annual ? "" : ' <small class="muted">(반기)</small>'}</td><td>${x.s.all.people.toLocaleString()}</td><td>${prev ? sgn(ch(prev.s.all.people, x.s.all.people)) : "-"}</td>
        <td>${x.s.male.people.toLocaleString()}</td><td>${x.s.female.people.toLocaleString()}</td><td>${x.s.all.regular.toLocaleString()}</td><td>${x.s.all.contract.toLocaleString()}</td>
        <td>${pct(x.s.contractRatio, 1)}</td><td>${yrs(x.s.all.tenure)}</td>
        <td>${x.annual ? won(x.s.all.avg) : '<span class="muted">6개월 치라 제외</span>'}</td><td>${x.annual && prev && prev.annual ? sgn(ch(prev.s.all.avg, x.s.all.avg)) : "-"}</td></tr>`;
    }).join("");
    const first = pts[0], last = pts[pts.length - 1];
    return `<div class="panel"><h2>고용 추이 <small>사업보고서·반기보고서 「직원 등 현황」 · ${esc(HIST.collected)} 수집</small></h2>
      <div class="tiles fin-tiles">
        <div class="tile"><div class="k">직원 수 변화</div><div class="v">${sgn(ch(first.s.all.people, last.s.all.people))}</div><div class="d">${first.label} ${first.s.all.people.toLocaleString()}명 → ${last.label} ${last.s.all.people.toLocaleString()}명</div></div>
        <div class="tile"><div class="k">${first.label} → ${co.year}년 말 연봉 변화</div><div class="v">${first.annual ? sgn(ch(first.s.all.avg, co.s.all.avg)) : "-"}</div><div class="d">${eok(first.s.all.avg)} → ${eok(co.s.all.avg)} (1인 평균)</div></div>
        <div class="tile"><div class="k">여성 비율</div><div class="v">${pct(last.s.femaleRatio, 1)}</div><div class="d">${first.label} ${pct(first.s.femaleRatio, 1)}</div></div>
        <div class="tile"><div class="k">계약직 비율</div><div class="v">${pct(last.s.contractRatio, 1)}</div><div class="d">${first.label} ${pct(first.s.contractRatio, 1)}</div></div>
      </div>
      <div class="legend"><span><i style="background:var(--s3)"></i>전체</span><span><i style="background:var(--male)"></i>남성</span><span><i style="background:var(--female)"></i>여성</span></div>
      ${chart}
      <div class="table-wrap"><table class="tbl"><thead><tr><th>시점</th><th>직원 수</th><th>증감</th><th>남성</th><th>여성</th><th>정규직</th><th>계약직</th><th>계약직 비율</th><th>평균 근속</th><th>1인 평균 급여</th><th>연봉 변화</th></tr></thead><tbody>${rowsH}</tbody></table></div>
      <p class="hint" style="margin-top:8px">반기보고서 급여는 1~6월 6개월 치라 연봉 비교에서 뺐습니다. 분할·합병이 있으면 직원 수가 크게 바뀔 수 있습니다.</p></div>`;
  }

  let finMetric = "profit", finCo = null;
  function finHtml(co) {
    finCo = co;
    if (!FIN) {
      if (finState === "missing") return "";
      loadFin(() => { const b = $("#finBox"); if (b && finCo === co) b.innerHTML = finHtml(co); });
      return `<div class="panel"><h2>분기 실적</h2><p class="hint">실적 자료를 불러오는 중…</p></div>`;
    }
    const f = finOf(co);
    if (!f) return `<div class="panel"><h2>분기 실적</h2><p class="hint">DART 주요계정 공시에서 이 회사의 분기 실적을 찾지 못했습니다(주로 금융회사·비상장사는 주요계정 양식이 달라 빠질 수 있습니다).</p></div>`;
    const { d, P, at } = f;
    const qs = P.filter((p) => /Q\d$/.test(p));
    const fys = P.filter((p) => /FY$/.test(p));
    const y2 = qs[qs.length - 1].slice(0, 4);
    const ytd = [0, 1, 2].map((i) => { const vs = qs.filter((p) => p.startsWith(y2)).map((p) => at(p)[i]); return vs.every((v) => v !== null) ? vs.reduce((a, b) => a + b, 0) : null; });
    const fy = at(`${SNAP.fiscal_year}FY`);
    const margin = (r) => (r[0] && r[1] !== null ? r[1] / r[0] : null);
    const perHead = co.fin && co.fin.revenue != null && co.s.all.people ? (co.fin.revenue * 1e8) / co.s.all.people : null;
    const debt = d.bs && d.bs[2] > 0 ? d.bs[1] / d.bs[2] : null;
    const yoy = (p, i) => { const prev = `${+p.slice(0, 4) - 1}${p.slice(4)}`; const a = at(p)[i], b = P.includes(prev) ? at(prev)[i] : null; return a !== null && b ? (a - b) / Math.abs(b) : null; };
    const cell = (v, cls = "") => `<td class="${cls}${v !== null && v < 0 ? " down" : ""}">${fmtM(v)}</td>`;
    const qLabel = (p) => p.replace(/^(\d{4})Q(\d)$/, "$1<br>$2분기").replace(/^(\d{4})FY$/, "$1<br>연간");
    const table = `<div class="table-wrap"><table class="tbl fin-tbl"><thead><tr><th>구분</th>${qs.map((p) => `<th>${qLabel(p)}</th>`).join("")}${fys.map((p) => `<th class="fy">${qLabel(p)}</th>`).join("")}<th class="fy">${y2}<br>1~3분기</th></tr></thead><tbody>
      <tr><td>매출액</td>${qs.map((p) => cell(at(p)[0])).join("")}${fys.map((p) => cell(at(p)[0], "fy")).join("")}${cell(ytd[0], "fy")}</tr>
      <tr><td>영업이익</td>${qs.map((p) => cell(at(p)[1])).join("")}${fys.map((p) => cell(at(p)[1], "fy")).join("")}${cell(ytd[1], "fy")}</tr>
      <tr><td>영업이익률</td>${qs.concat(fys).map((p) => { const m = margin(at(p)); return `<td class="${fys.includes(p) ? "fy" : ""}${m !== null && m < 0 ? " down" : ""}">${pct(m, 1)}</td>`; }).join("")}<td class="fy">${pct(margin(ytd), 1)}</td></tr>
      <tr><td>당기순이익</td>${qs.map((p) => cell(at(p)[2])).join("")}${fys.map((p) => cell(at(p)[2], "fy")).join("")}${cell(ytd[2], "fy")}</tr>
      <tr><td>매출 성장률<br><small class="muted">전년 같은 분기 대비</small></td>${qs.concat(fys).map((p) => { const g = yoy(p, 0); return `<td class="${fys.includes(p) ? "fy" : ""}${g !== null ? (g >= 0 ? " up" : " down") : ""}">${g === null ? "-" : (g >= 0 ? "+" : "") + (g * 100).toFixed(1) + "%"}</td>`; }).join("")}<td class="fy">-</td></tr>
    </tbody></table></div>`;
    return `<div class="panel">
      <div class="row-between wrap"><h2>분기 실적 <small>${d.fs === "CFS" ? "연결" : "별도"} 기준 · DART 주요계정 · ${esc(FIN.collected)} 수집</small></h2>
        <div class="seg" id="finSeg">${[["profit", "영업이익·순이익"], ["rev", "매출액"], ["op", "영업이익"], ["net", "당기순이익"], ["margin", "영업이익률"]].map(([k, t]) => `<button data-fm="${k}" class="${k === finMetric ? "on" : ""}">${t}</button>`).join("")}</div></div>
      <div class="tiles fin-tiles">
        <div class="tile"><div class="k">${SNAP.fiscal_year}년 매출액</div><div class="v">${fmtM(fy[0])}</div><div class="d">전년 대비 ${(() => { const g = yoy(`${SNAP.fiscal_year}FY`, 0); return g === null ? "-" : `<span class="${g >= 0 ? "up" : "down"}">${g >= 0 ? "+" : ""}${(g * 100).toFixed(1)}%</span>`; })()}</div></div>
        <div class="tile"><div class="k">${SNAP.fiscal_year}년 영업이익</div><div class="v ${fy[1] < 0 ? "down" : ""}">${fmtM(fy[1])}</div><div class="d">영업이익률 ${pct(margin(fy), 1)}</div></div>
        <div class="tile"><div class="k">${SNAP.fiscal_year}년 당기순이익</div><div class="v ${fy[2] < 0 ? "down" : ""}">${fmtM(fy[2])}</div><div class="d">${y2}년 1~3분기 ${fmtM(ytd[2])}</div></div>
        <div class="tile"><div class="k">직원 1인당 매출</div><div class="v">${perHead ? eok(perHead) : "-"}</div><div class="d">${SNAP.fiscal_year}년 별도 매출 ÷ 직원 수${debt !== null ? ` · 부채비율 ${pct(debt, 0)}` : ""}</div></div>
      </div>
      <div id="finChart" class="fin-chart">${finChart(co)}</div>
      ${table}
      <p class="hint" style="margin-top:8px">4분기는 공시에 단독 값이 없어 '연간 − 3분기 누적'으로 계산했습니다. 작년 같은 분기 값은 올해 보고서에 다시 실린 수치(재작성 반영)를 썼습니다.</p>
    </div>`;
  }
  // 막대 위 숫자용 짧은 표기 (조는 소수 한 자리, 억은 정수)
  const fmtShort = (v) => (Math.abs(v) >= 1e6 ? (v / 1e6).toFixed(1) + "조" : Math.abs(v) >= 100 ? Math.round(v / 100).toLocaleString() + "억" : (v / 100).toFixed(1) + "억");
  // 분기마다 영업이익(파랑)과 당기순이익(주황)을 나란히
  function profitChart(f, qs) {
    const W = 900, H = 280, m = { l: 56, r: 12, t: 30, b: 44 };
    const op = qs.map((p) => f.at(p)[1]), net = qs.map((p) => f.at(p)[2]);
    const ok = op.concat(net).filter((v) => v !== null);
    if (!ok.length) return `<p class="hint">표시할 값이 없습니다.</p>`;
    const hi = Math.max(0, ...ok), lo = Math.min(0, ...ok);
    const ticks = niceTicks(lo, hi === lo ? lo + 1 : hi, 4);
    const t0 = ticks[0], t1 = ticks[ticks.length - 1];
    const Y = (v) => m.t + (1 - (v - t0) / (t1 - t0)) * (H - m.t - m.b);
    const bw = (W - m.l - m.r) / qs.length;
    const bar = (v, x, w, color, p, name) => {
      if (v === null) return "";
      const y = Math.min(Y(v), Y(0)), h = Math.max(1, Math.abs(Y(v) - Y(0)));
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="2" fill="${v < 0 ? "var(--bad)" : color}" data-tip="${esc(`<b>${p.slice(0, 4)}년 ${p.slice(5)}분기</b><br>${name} ${fmtM(v)}`)}"/>
        <text class="lbl" x="${x + w / 2}" y="${v < 0 ? y + h + 11 : y - 4}" text-anchor="middle" font-size="9">${fmtShort(v)}</text>`;
    };
    const bars = qs.map((p, i) => {
      const x0 = m.l + i * bw + bw * 0.1, w = bw * 0.38;
      return bar(op[i], x0, w, "var(--accent)", p, "영업이익") + bar(net[i], x0 + w + bw * 0.04, w, "var(--s2)", p, "당기순이익") +
        `<text class="lbl m" x="${m.l + i * bw + bw / 2}" y="${H - m.b + 16}" text-anchor="middle">${p.slice(5)}분기</text>` +
        (p.endsWith("Q1") || i === 0 ? `<text class="lbl m" x="${m.l + i * bw + bw / 2}" y="${H - m.b + 32}" text-anchor="middle">${p.slice(0, 4)}</text>` : "");
    }).join("");
    const seps = qs.map((p, i) => (p.endsWith("Q1") && i > 0 ? `<line class="gridl" x1="${m.l + i * bw}" x2="${m.l + i * bw}" y1="${m.t}" y2="${H - m.b + 34}"/>` : "")).join("");
    return `<div class="legend"><span><i style="background:var(--accent)"></i>영업이익</span><span><i style="background:var(--s2)"></i>당기순이익</span><span><i style="background:var(--bad)"></i>적자</span></div>
      <div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="분기별 영업이익과 당기순이익">
      <g class="axis">${ticks.map((t) => `<line class="gridl" x1="${m.l}" x2="${W - m.r}" y1="${Y(t)}" y2="${Y(t)}"/><text x="${m.l - 8}" y="${Y(t) + 4}" text-anchor="end">${fmtM(t)}</text>`).join("")}
      <line class="base" x1="${m.l}" x2="${W - m.r}" y1="${Y(0)}" y2="${Y(0)}"/></g>${seps}${bars}</svg></div>`;
  }
  function finChart(co) {
    const f = finOf(co);
    if (!f) return "";
    const qs = f.P.filter((p) => /Q\d$/.test(p));
    if (finMetric === "profit") return profitChart(f, qs);
    const vals = qs.map((p) => { const r = f.at(p); return finMetric === "margin" ? (r[0] && r[1] !== null ? r[1] / r[0] : null) : r[FIN_IDX[finMetric]]; });
    const fmt = finMetric === "margin" ? (v) => pct(v, 1) : fmtM;
    const W = 900, H = 260, m = { l: 56, r: 12, t: 22, b: 44 };
    const ok = vals.filter((v) => v !== null);
    if (!ok.length) return `<p class="hint">표시할 값이 없습니다.</p>`;
    const hi = Math.max(0, ...ok), lo = Math.min(0, ...ok);
    const ticks = niceTicks(lo, hi === lo ? lo + 1 : hi, 4);
    const t0 = ticks[0], t1 = ticks[ticks.length - 1];
    const Y = (v) => m.t + (1 - (v - t0) / (t1 - t0)) * (H - m.t - m.b);
    const bw = (W - m.l - m.r) / qs.length;
    const bars = qs.map((p, i) => {
      const v = vals[i];
      const x = m.l + i * bw + bw * 0.18, w = bw * 0.64;
      const yLab = `<text class="lbl m" x="${x + w / 2}" y="${H - m.b + 16}" text-anchor="middle">${p.slice(5)}분기</text>` +
        (p.endsWith("Q1") || i === 0 ? `<text class="lbl m" x="${x + w / 2}" y="${H - m.b + 32}" text-anchor="middle">${p.slice(0, 4)}</text>` : "");
      if (v === null) return yLab;
      const y = Math.min(Y(v), Y(0)), h = Math.max(1, Math.abs(Y(v) - Y(0)));
      return `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="3" fill="${v < 0 ? "var(--bad)" : "var(--accent)"}" data-tip="${esc(`<b>${p.slice(0, 4)}년 ${p.slice(5)}분기</b><br>${fmt(v)}`)}"/>
        <text class="lbl" x="${x + w / 2}" y="${v < 0 ? y + h + 12 : y - 5}" text-anchor="middle" font-size="10.5">${fmt(v)}</text>${yLab}`;
    }).join("");
    const seps = qs.map((p, i) => (p.endsWith("Q1") && i > 0 ? `<line class="gridl" x1="${m.l + i * bw}" x2="${m.l + i * bw}" y1="${m.t}" y2="${H - m.b + 34}"/>` : "")).join("");
    return `<div class="chart"><svg viewBox="0 0 ${W} ${H}" role="img" aria-label="분기별 실적">
      <g class="axis">${ticks.map((t) => `<line class="gridl" x1="${m.l}" x2="${W - m.r}" y1="${Y(t)}" y2="${Y(t)}"/><text x="${m.l - 8}" y="${Y(t) + 4}" text-anchor="end">${finMetric === "margin" ? (t * 100).toFixed(0) + "%" : fmtM(t)}</text>`).join("")}
      <line class="base" x1="${m.l}" x2="${W - m.r}" y1="${Y(0)}" y2="${Y(0)}"/></g>${seps}${bars}</svg></div>`;
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("#finSeg [data-fm]");
    if (!b || !finCo) return;
    finMetric = b.dataset.fm;
    $$("#finSeg button").forEach((x) => x.classList.toggle("on", x === b));
    $("#finChart").innerHTML = finChart(finCo);
  });

  function renderDetail(co) {
    const s = co.s;
    const ind = co.industry ? indStats.get(co.industry) : null;
    const peers = co.industry ? companies.filter((c) => c.industry === co.industry) : [];
    const small = !eligible(co);  // 소규모 법인이거나 공시값 확인이 필요한 회사
    const sameYear = co.source === "snapshot" || co.year === SNAP.fiscal_year;
    const pool = sameYear && !small ? [...companies.filter((c) => c.key !== co.key && eligible(c)), co] : null;
    const rAll = pool ? rankIn(pool, co, (c) => c.s.all.avg) : null;
    const rInd = pool && peers.length ? rankIn([...peers.filter((c) => c.key !== co.key && eligible(c)), co], co, (c) => c.s.all.avg) : null;
    const grp = co.group ? grpStats.get(co.group) : null;
    const gPeers = co.group ? companies.filter((c) => c.group === co.group) : [];
    const rGrp = pool && gPeers.length > 1 ? rankIn([...gPeers.filter((c) => c.key !== co.key && eligible(c)), co], co, (c) => c.s.all.avg) : null;
    const listed = co.stock_code ? "상장 · " + co.stock_code : "비상장";
    const yearTxt = co.year + "년 사업보고서";
    const other = s.all.other > 0;

    const tiles = `
      <div class="tiles">
        <div class="tile hero"><div class="k">1인 평균 급여 (전체)</div><div class="v">${won(s.all.avg)}</div>
          <div class="d">${small ? (co.s.suspect ? "공시값 확인이 필요해 순위·평균 비교에서 제외" : `직원 ${SMALL}명 미만이라 순위·평균 비교에서 제외`) : rAll ? `수록 기업 ${rAll.of}곳 중 ${rAll.rank}위` : ""}${rGrp ? ` · ${esc(co.group)} 계열 ${rGrp.of}곳 중 ${rGrp.rank}위` : ""}${ind && ind.avgWeighted ? ` · ${esc(co.industry)} 평균 대비 ${diffPct(s.all.avg, ind.avgWeighted)}` : ""}</div></div>
        <div class="tile"><div class="k"><i class="sw-dot" style="background:var(--male)"></i>남성 평균</div><div class="v">${eok(s.male.avg)}</div><div class="d">${ppl(s.male.people)} · 근속 ${yrs(s.male.tenure)}</div></div>
        <div class="tile"><div class="k"><i class="sw-dot" style="background:var(--female)"></i>여성 평균</div><div class="v">${eok(s.female.avg)}</div><div class="d">${ppl(s.female.people)} · 근속 ${yrs(s.female.tenure)}</div></div>
        <div class="tile"><div class="k">남녀 급여 격차</div><div class="v">${pct(s.gap, 1)}</div><div class="d">여성 평균이 남성보다 ${s.gap !== null ? man(s.male.avg - s.female.avg) + " 원 적음" : "-"}</div></div>
        <div class="tile"><div class="k">평균 근속</div><div class="v">${yrs(s.all.tenure)}</div><div class="d">${ind ? `${esc(co.industry)} 평균 ${yrs(ind.tenure)}` : ""}</div></div>
        <div class="tile"><div class="k">직원 수</div><div class="v">${Math.round(s.all.people).toLocaleString()}<small>명</small></div><div class="d">계약직 ${pct(s.contractRatio, 1)} · 여성 ${pct(s.femaleRatio, 0)}</div></div>
        <div class="tile"><div class="k">연간 급여 총액</div><div class="v">${big(s.all.total)}</div><div class="d">직원 급여 합계 (공시값)</div></div>
      </div>`;

    const benchItems = [
      { label: "남성", value: s.male.avg, color: "var(--male)", valText: `${eok(s.male.avg)} <em>${ppl(s.male.people)}</em>`, tip: `<b>남성</b> ${won(s.male.avg)}` },
      { label: "여성", value: s.female.avg, color: "var(--female)", valText: `${eok(s.female.avg)} <em>${ppl(s.female.people)}</em>`, tip: `<b>여성</b> ${won(s.female.avg)}` },
      { label: co.name + " 전체", value: s.all.avg, color: "var(--accent)", sel: true, valText: eok(s.all.avg), tip: `<b>${esc(co.name)}</b> ${won(s.all.avg)}` },
    ];
    if (ind && ind.n) benchItems.push({ label: co.industry + " 평균", value: ind.avgWeighted, color: "var(--bench)", valText: `${eok(ind.avgWeighted)} <em>${ind.n}곳</em>`, tip: `<b>${esc(co.industry)}</b> 인원 가중 평균 ${won(ind.avgWeighted)}<br>수록 ${ind.n}곳 · ${ppl(ind.people)}` });
    benchItems.push({ label: "수록 기업 전체", value: allStats.avgWeighted, color: "var(--bench)", valText: `${eok(allStats.avgWeighted)} <em>${allStats.n}곳</em>`, tip: `수록 ${allStats.n}곳 인원 가중 평균 ${won(allStats.avgWeighted)}` });

    const row = (label, g, cls = "") => `<tr class="${cls}"><td>${label}</td><td>${g.regular.toLocaleString()}</td><td>${g.contract.toLocaleString()}</td>
      ${other ? `<td>${g.other.toLocaleString()}</td>` : ""}<td>${g.people.toLocaleString()}</td><td>${pct(g.people ? g.contract / g.people : null, 1)}</td>
      <td>${yrs(g.tenure)}</td><td>${won(g.avg)}${g.derived ? " *" : ""}</td><td>${big(g.total)}</td></tr>`;
    const empTable = `<div class="table-wrap"><table class="tbl">
      <thead><tr><th>구분</th><th>정규직</th><th>계약직</th>${other ? "<th>단시간 등(별도)</th>" : ""}<th>합계</th><th>계약직 비율</th><th>평균 근속</th><th>1인 평균 급여</th><th>연간 급여 총액</th></tr></thead>
      <tbody>${row("남성", s.male)}${row("여성", s.female)}${row("전체", s.all, "total")}</tbody></table></div>`;

    let divHtml = "";
    if (s.divisions.length) {
      const hasPay = s.divisions.some((d) => d.all.avg);
      divHtml = `<div class="panel"><h2>사업부문별 <small>${hasPay ? "" : "이 회사는 부문별 급여를 공시하지 않습니다"}</small></h2>
        <div class="table-wrap"><table class="tbl"><thead><tr><th>부문</th><th>인원</th><th>정규직</th><th>계약직</th><th>평균 근속</th><th>남성 평균</th><th>여성 평균</th><th>부문 평균</th></tr></thead>
        <tbody>${s.divisions.map((d) => `<tr><td>${esc(d.name)}</td><td>${d.all.people.toLocaleString()}</td><td>${d.all.regular.toLocaleString()}</td><td>${d.all.contract.toLocaleString()}</td>
          <td>${yrs(d.all.tenure)}</td><td>${eok(d.male.avg)}</td><td>${eok(d.female.avg)}</td><td>${eok(d.all.avg)}</td></tr>`).join("")}</tbody></table></div></div>`;
    }

    let trend = "";
    if (co.source === "live" && co.years.length) {
      const ys = co.years;
      const v = (f) => Object.fromEntries(ys.map((y) => [y, f(co.series[y].s)]));
      const chart = ys.length > 1 ? lines(ys, [
        { name: "남성", color: "var(--male)", values: v((x) => x.male.avg) },
        { name: "전체", color: "var(--s3)", values: v((x) => x.all.avg) },
        { name: "여성", color: "var(--female)", values: v((x) => x.female.avg) },
      ], { aria: co.name + " 연도별 1인 평균 급여" }) : `<p class="hint">조회된 연도가 하나뿐이라 추이를 그릴 수 없습니다.</p>`;
      trend = `<div class="panel"><h2>연도별 추이 <small>DART 실시간 · 사업보고서 기준</small></h2>
        <div class="legend"><span><i style="background:var(--male)"></i>남성</span><span><i style="background:var(--s3)"></i>전체</span><span><i style="background:var(--female)"></i>여성</span></div>
        ${chart}
        <div class="table-wrap"><table class="tbl"><thead><tr><th>사업연도</th><th>전체 평균</th><th>전년 대비</th><th>남성</th><th>여성</th><th>직원 수</th><th>평균 근속</th><th>공시</th></tr></thead><tbody>
        ${ys.map((y, i) => { const x = co.series[y].s; const p = i ? co.series[ys[i - 1]].s.all.avg : null;
          return `<tr><td>FY${y}</td><td>${won(x.all.avg)}</td><td>${p ? diffPct(x.all.avg, p) : "-"}</td><td>${eok(x.male.avg)}</td><td>${eok(x.female.avg)}</td><td>${ppl(x.all.people)}</td><td>${yrs(x.all.tenure)}</td>
          <td><a href="${DART_VIEW + co.series[y].rcept_no}" target="_blank" rel="noopener">원문</a></td></tr>`; }).join("")}
        </tbody></table></div></div>`;
    }

    const peerPanel = (title, sub, list, ref, refLabel, rank, rankLabel) => {
      const rows = list.concat(!byKey.has(co.key) && co.year === SNAP.fiscal_year && !list.some((c) => c.key === co.key) ? [co] : []);
      return `<div class="panel"><h2>${title} <small>${sub}</small></h2>
      ${hbars(rows.sort((a, b) => b.s.all.avg - a.s.all.avg)
        .map((c) => ({ label: c.name + (eligible(c) ? "" : " *"), key: c.key === co.key ? null : c.key, value: c.s.all.avg, sel: c.key === co.key, color: c.key === co.key ? "var(--accent)" : "var(--bench)",
          valText: `${eok(c.s.all.avg)} <em>${esc(rankLabel === "그룹" ? c.industry : c.group || "")} · 근속 ${yrs(c.s.all.tenure)}</em>`,
          tip: `<b>${esc(c.name)}</b><br>평균 ${won(c.s.all.avg)}<br>남 ${eok(c.s.male.avg)} · 여 ${eok(c.s.female.avg)}<br>직원 ${ppl(c.s.all.people)}` })),
        { ref: ref ? { value: ref } : null })}
      <div class="legend" style="margin-top:10px"><span><i class="dash"></i>${refLabel} ${eok(ref)}</span>${rank ? `<span>${rankLabel} 내 ${rank.of}곳 중 ${rank.rank}위</span>` : ""}${rows.some((c) => !eligible(c)) ? `<span>* 직원 ${SMALL}명 미만(평균에서 제외)</span>` : ""}</div></div>`;
    };
    const peerHtml = (peers.length ? peerPanel(`${esc(co.industry)} 업권 내 비교`, `FY${SNAP.fiscal_year} 수록 기업${co.industryGuess ? " · 업종코드로 추정한 업권" : ""}`, peers, ind && ind.avgWeighted, "업권 인원 가중 평균", rInd, "업권") : "") +
      (gPeers.length > 1 ? peerPanel(`${esc(co.group)} 계열사 비교`, `FY${SNAP.fiscal_year} 수록 계열사 ${gPeers.length}곳`, gPeers, grp && grp.avgWeighted, "계열 인원 가중 평균", rGrp, "그룹") : "");

    const notes = [];
    notes.push(`<b>계산 방식</b> · 성별 값은 ${esc(s.method)}입니다. 회사 전체 평균은 남녀 평균을 인원으로 가중해 계산했습니다(사업보고서 본문의 전체 평균과 수십만~수백만 원 다를 수 있습니다).`);
    if (s.suspect) notes.push(`<span class="error"><b>공시값 확인 필요</b> · 연간 급여 총액과 1인 평균의 단위가 맞지 않거나(외화·단위 표기 불명), 평균이 정상 범위를 벗어납니다. 순위와 평균 계산에서 뺐습니다. DART 원문으로 확인하세요.</span>`);
    if (s.fixes && s.fixes.includes("monthly")) notes.push(`<b>보정</b> · 이 회사는 1인 평균 급여를 '월 급여'로 적어 공시했습니다(연간 총액 ÷ 인원이 공시 평균의 약 12배). 연간 급여 총액 ÷ 인원으로 연봉을 다시 계산했습니다.`);
    if (s.fixes && s.fixes.includes("total")) notes.push(`<b>참고</b> · 일부 행의 연간 급여 총액이 1인 평균 × 인원과 크게 다르게 공시돼 있습니다(총액 오기로 보임). 평균 급여는 공시된 1인 평균을 썼고, 연간 급여 총액 합계는 공시값 그대로라 실제와 다를 수 있습니다.`);
    if (s.fixes && s.fixes.includes("unit")) notes.push(`<b>보정</b> · 공시 금액이 단위를 1,000배로 적은 것으로 보여(1인 평균 수백억 원) 천 원 단위로 보고 되돌렸습니다.`);
    if (s.derived) notes.push(`<b>*</b> 1인 평균 급여를 공시하지 않아 연간 급여 총액 ÷ 인원으로 계산했습니다(평균 인원이 아니라 기말 인원 기준이라 실제보다 조금 낮거나 높을 수 있습니다).`);
    if (other) notes.push(`<b>단시간 등(별도)</b> · 이 회사는 단시간 근로자를 정규직·계약직과 따로 적어, 합계가 두 값의 합보다 큽니다.`);
    if (co.note) notes.push(`<b>참고</b> · ${esc(co.note)}`);
    if (co.auto) notes.push(`<b>분류</b> · 업권은 DART 업종코드(${esc(co.ksic || "-")})로 자동 분류했습니다. ` + (co.size === "대기업" ? "'대기업'은 대규모기업집단현황공시 제출 여부로 판단했습니다." : co.size === "중견기업" || co.size === "중소기업" ? `규모는 FY${SNAP.fiscal_year} 매출액·자산총계와 중소기업기본법 업종별 기준으로 추정했습니다.` : "규모는 판단 자료가 부족합니다."));
    if (co.fin && (co.fin.revenue != null || co.fin.assets != null)) notes.push(`<b>재무</b> · 매출액 ${co.fin.revenue != null ? co.fin.revenue.toLocaleString() + "억 원" : "-"} · 자산총계 ${co.fin.assets != null ? co.fin.assets.toLocaleString() + "억 원" : "-"} (FY${SNAP.fiscal_year} 개별 기준)`);
    if (co.errors && co.errors.length) notes.push(`<span class="error">일부 연도 조회 실패: ${esc(co.errors.join(" / "))}</span>`);

    return `
      <div class="co-head">
        <h2>${esc(co.name)}</h2>
        <div class="tags">${co.industry ? `<span class="badge">${esc(co.industry)}${co.industryGuess ? " (추정)" : ""}</span>` : ""}${co.group ? `<span class="badge">${esc(co.group)}${co.group.includes("미분류") || co.group.includes("공기업") ? "" : " 계열"}</span>` : ""}<span class="badge">${esc(listed)}</span><span class="badge">${yearTxt}</span>${co.size ? `<span class="badge">${esc(sizeLabel(co.size))}</span>` : ""}${small ? `<span class="badge">${co.s.suspect ? "공시값 확인 필요" : "소규모 법인"}</span>` : ""}
          ${co.source === "live" ? `<span class="badge live">DART 실시간</span>` : `<span class="badge">${SNAP.fiscal_year + 1}년 3월 공시</span>`}</div>
        <div class="acts">${co.rcept_no ? `<a class="btn small" href="${DART_VIEW + co.rcept_no}" target="_blank" rel="noopener">DART 원문 보기</a>` : ""}<button class="btn small primary" id="addCmp" type="button">비교에 추가</button></div>
      </div>
      ${tiles}
      <div id="finBox">${finHtml(co)}</div>
      <div id="histBox">${histHtml(co)}</div>
      ${execHtml(co)}
      <div class="stack">
        <div class="grid2">
          <div class="panel"><h2>성별·벤치마크 1인 평균 급여</h2>
            <div class="legend"><span><i style="background:var(--male)"></i>남성</span><span><i style="background:var(--female)"></i>여성</span><span><i style="background:var(--accent)"></i>회사 전체</span><span><i style="background:var(--bench)"></i>비교 기준</span></div>
            ${hbars(benchItems)}</div>
          <div class="panel"><h2>고용형태별 인원</h2>
            <p class="hint">DART는 고용형태(정규직·계약직)별 급여는 공시하지 않습니다. 인원과 비율만 보여 드립니다.</p>
            ${hbars([
              { label: "남성 정규직", value: s.male.regular, color: "var(--male)", valText: ppl(s.male.regular), tip: `남성 정규직 ${ppl(s.male.regular)}` },
              { label: "남성 계약직", value: s.male.contract, color: "var(--male)", valText: ppl(s.male.contract), tip: `남성 계약직 ${ppl(s.male.contract)}` },
              { label: "여성 정규직", value: s.female.regular, color: "var(--female)", valText: ppl(s.female.regular), tip: `여성 정규직 ${ppl(s.female.regular)}` },
              { label: "여성 계약직", value: s.female.contract, color: "var(--female)", valText: ppl(s.female.contract), tip: `여성 계약직 ${ppl(s.female.contract)}` },
            ])}</div>
        </div>
        <div class="panel"><h2>성별 × 고용형태 상세 <small>${yearTxt} 「직원 등 현황」</small></h2>${empTable}
          <div class="note">${notes.join("<br>")}</div></div>
        ${trend}
        ${divHtml}
        ${peerHtml}
      </div>`;
  }

  // ------------------------------------------------------------ 기업 비교
  const METRICS = [
    { k: "avg", t: "1인 평균 급여", f: (s) => s.all.avg, fmt: eok, long: won, hi: true },
    { k: "male", t: "남성 평균", f: (s) => s.male.avg, fmt: eok, long: won, hi: true },
    { k: "female", t: "여성 평균", f: (s) => s.female.avg, fmt: eok, long: won, hi: true },
    { k: "gap", t: "남녀 격차", f: (s) => s.gap, fmt: (v) => pct(v, 1), long: (v) => pct(v, 1), hi: false },
    { k: "tenure", t: "평균 근속", f: (s) => s.all.tenure, fmt: yrs, long: yrs, hi: true },
    { k: "people", t: "직원 수", f: (s) => s.all.people, fmt: ppl, long: ppl, hi: true },
    { k: "contract", t: "계약직 비율", f: (s) => s.contractRatio, fmt: (v) => pct(v, 1), long: (v) => pct(v, 1), hi: false },
    { k: "femaleRatio", t: "여성 비율", f: (s) => s.femaleRatio, fmt: (v) => pct(v, 0), long: (v) => pct(v, 1), hi: null },
    { k: "payroll", t: "연간 급여 총액", f: (s) => s.all.total, fmt: big, long: big, hi: true },
  ];
  let cmpMetric = "avg";
  bindSearch($("#cq"), $("#csuggest"), async (key, name) => {
    if (state.compare.includes(key)) return;
    if (state.compare.length >= 5) state.compare.shift();
    if (!byKey.has(key) && state.live && !liveCos.has(key)) {
      $("#cmpBody").innerHTML = `<div class="loading">DART에서 ${esc(name)} 공시를 불러오는 중…</div>`;
      try { await loadLive(key, name); } catch (e) { $("#cmpBody").innerHTML = `<div class="panel error">${esc(e.message)}</div>`; return; }
    }
    state.compare.push(key); saveCompare(); renderCompare();
  });
  $("#cmpClear").addEventListener("click", () => { state.compare = []; saveCompare(); renderCompare(); });
  const PRESETS = [
    ["반도체·전자", ["삼성전자", "SK하이닉스", "LG전자", "삼성전기"]],
    ["5대 은행", ["KB국민은행", "신한은행", "하나은행", "우리은행", "IBK기업은행"]],
    ["네카라 + α", ["NAVER", "카카오", "크래프톤", "엔씨소프트", "삼성에스디에스"]],
    ["통신 3사", ["SK텔레콤", "KT", "LG유플러스"]],
    ["증권 5사", ["한국투자증권", "NH투자증권", "삼성증권", "미래에셋증권", "키움증권"]],
    ["자동차", ["현대자동차", "기아", "현대모비스", "현대위아", "HL만도"]],
    ["카드 5사", ["삼성카드", "현대카드", "신한카드", "KB국민카드", "롯데카드"]],
    ["보험 5사", ["삼성생명", "삼성화재", "한화생명", "교보생명", "현대해상"]],
    ["정유 4사", ["SK에너지", "GS칼텍스", "S-Oil", "HD현대오일뱅크"]],
    ["조선 4사", ["HD현대중공업", "한화오션", "삼성중공업", "HD한국조선해양"]],
    // 그룹별: 직원 수가 많은 계열사 5곳
    ...["삼성", "SK", "현대자동차", "LG", "롯데", "한화", "HD현대", "CJ"].map((g) => [g + " 계열",
      companies.filter((c) => c.group === g && eligible(c)).sort((a, b) => b.s.all.people - a.s.all.people).slice(0, 5).map((c) => c.name)]),
  ];
  $("#cmpPresets").innerHTML = PRESETS.map((p, i) => `<button class="chip" data-preset="${i}">${esc(p[0])}</button>`).join("");
  $("#cmpPresets").addEventListener("click", (e) => {
    const b = e.target.closest("[data-preset]");
    if (!b) return;
    state.compare = PRESETS[+b.dataset.preset][1].map((n) => companies.find((c) => c.name === n)).filter(Boolean).map((c) => c.key).slice(0, 5);
    saveCompare(); renderCompare();
  });

  let cmpFinMetric = "rev";
  function cmpFinHtml(cos) {
    if (!FIN) {
      if (finState === "missing") return "";
      loadFin(() => { const b = $("#cmpFin"); if (b) b.innerHTML = cmpFinHtml(state.compare.map(getCo).filter((c) => c && c.s)); });
      return `<div class="panel"><h2>재무 비교</h2><p class="hint">실적 자료를 불러오는 중…</p></div>`;
    }
    const fy = SNAP.fiscal_year;
    const P = FIN.periods, qs = P.filter((p) => /Q\d$/.test(p));
    const y2 = qs[qs.length - 1].slice(0, 4);
    const rows = cos.map((c, i) => {
      const f = finOf(c);
      if (!f) return { c, i, f: null };
      const at = f.at, a = at(`${fy}FY`), b = at(`${fy - 1}FY`);
      const ytd = [0, 1, 2].map((k) => { const vs = qs.filter((p) => p.startsWith(y2)).map((p) => at(p)[k]); return vs.every((v) => v !== null) ? vs.reduce((x, y) => x + y, 0) : null; });
      const ytdPrev = [0, 1].map((k) => { const vs = qs.filter((p) => p.startsWith(y2)).map((p) => at(`${+y2 - 1}${p.slice(4)}`)[k]); return vs.every((v) => v !== null) ? vs.reduce((x, y) => x + y, 0) : null; });
      const d = f.d;
      return {
        c, i, f, fs: d.fs,
        rev: a[0], op: a[1], net: a[2],
        margin: a[0] && a[1] !== null ? a[1] / a[0] : null,
        netMargin: a[0] && a[2] !== null ? a[2] / a[0] : null,
        growth: a[0] !== null && b[0] ? (a[0] - b[0]) / Math.abs(b[0]) : null,
        opGrowth: a[1] !== null && b[1] ? (a[1] - b[1]) / Math.abs(b[1]) : null,
        ytdRev: ytd[0], ytdOp: ytd[1], ytdNet: ytd[2],
        ytdGrowth: ytd[0] !== null && ytdPrev[0] ? (ytd[0] - ytdPrev[0]) / Math.abs(ytdPrev[0]) : null,
        ytdMargin: ytd[0] && ytd[1] !== null ? ytd[1] / ytd[0] : null,
        assets: d.bs ? d.bs[0] : null, debt: d.bs && d.bs[2] > 0 ? d.bs[1] / d.bs[2] : null, equity: d.bs ? d.bs[2] : null,
        perHead: c.fin && c.fin.revenue != null && c.s.all.people ? (c.fin.revenue * 1e8) / c.s.all.people : null,
        payRatio: c.fin && c.fin.revenue && c.s.all.total ? c.s.all.total / (c.fin.revenue * 1e8) : null,
      };
    });
    const have = rows.filter((r) => r.f);
    if (!have.length) return `<div class="panel"><h2>재무 비교</h2><p class="hint">비교 중인 기업의 실적 공시를 찾지 못했습니다(금융회사·일부 비상장사는 주요계정 양식이 달라 빠질 수 있습니다).</p></div>`;
    const sg = (v) => (v === null || v === undefined ? "-" : `<span class="${v >= 0 ? "up" : "down"}">${v >= 0 ? "+" : ""}${(v * 100).toFixed(1)}%</span>`);
    const M = [
      [`${fy}년 매출액`, "rev", fmtM, true],
      [`${fy}년 영업이익`, "op", fmtM, true],
      [`${fy}년 당기순이익`, "net", fmtM, true],
      ["영업이익률", "margin", (v) => pct(v, 1), true],
      ["순이익률", "netMargin", (v) => pct(v, 1), true],
      [`매출 성장률 (${fy - 1}→${fy})`, "growth", sg, true],
      [`영업이익 증감률 (${fy - 1}→${fy})`, "opGrowth", sg, true],
      [`${y2}년 1~3분기 매출액`, "ytdRev", fmtM, true],
      [`${y2}년 1~3분기 영업이익`, "ytdOp", fmtM, true],
      [`${y2}년 1~3분기 당기순이익`, "ytdNet", fmtM, true],
      [`${y2}년 1~3분기 영업이익률`, "ytdMargin", (v) => pct(v, 1), true],
      [`${y2}년 1~3분기 매출 성장률`, "ytdGrowth", sg, true],
      ["자산총계 (최근 분기말)", "assets", fmtM, null],
      ["부채비율", "debt", (v) => pct(v, 0), false],
      ["직원 1인당 매출 (별도)", "perHead", (v) => (v ? eok(v) : "-"), true],
      ["매출 대비 직원 급여 비율 (별도)", "payRatio", (v) => pct(v, 1), null],
    ];
    const best = (k, hi) => {
      if (hi === null) return null;
      const vs = have.map((r) => r[k]).filter((v) => v !== null && v !== undefined && isFinite(v));
      return vs.length > 1 ? (hi ? Math.max(...vs) : Math.min(...vs)) : null;
    };
    const table = `<div class="table-wrap"><table class="tbl"><thead><tr><th>항목</th>${rows.map((r) => `<th><i class="sw-dot" style="background:${SERIES[r.i]}"></i> ${esc(r.c.name)}<br><small class="muted">${r.f ? (r.fs === "CFS" ? "연결" : "별도") : "실적 없음"}</small></th>`).join("")}</tr></thead><tbody>
      ${M.map(([t, k, fmt, hi]) => { const b = best(k, hi); return `<tr><td>${t}</td>${rows.map((r) => { const v = r.f ? r[k] : null; return `<td class="${v !== null && v === b ? "best" : ""}${typeof v === "number" && v < 0 && fmt === fmtM ? " down" : ""}">${r.f ? fmt(v) : "-"}</td>`; }).join("")}</tr>`; }).join("")}
    </tbody></table></div>`;
    const lab = (p) => `${p.slice(2, 4)}.${p.slice(5)}Q`;
    const series = have.map((r) => ({
      name: r.c.name, color: SERIES[r.i],
      values: Object.fromEntries(qs.map((p) => { const v = r.f.at(p); return [lab(p), cmpFinMetric === "margin" ? (v[0] && v[1] !== null ? v[1] / v[0] : null) : v[FIN_IDX[cmpFinMetric]]]; })),
    }));
    const chart = lines(qs.map(lab), series, { fmt: cmpFinMetric === "margin" ? (v) => pct(v, 1) : fmtM, aria: "분기별 실적 비교" });
    return `<div class="panel"><div class="row-between wrap"><h2>재무 비교 <small>DART 주요계정 · 연결 우선 · ${esc(FIN.collected)} 수집</small></h2>
        <div class="seg" id="cmpFinSeg">${[["rev", "매출액"], ["op", "영업이익"], ["net", "당기순이익"], ["margin", "영업이익률"]].map(([k, t]) => `<button data-cfm="${k}" class="${k === cmpFinMetric ? "on" : ""}">${t}</button>`).join("")}</div></div>
      <p class="hint">분기별 추이 (${lab(qs[0])} ~ ${lab(qs[qs.length - 1])}) · 회사 규모 차이가 크면 작은 회사의 선이 바닥에 붙어 보일 수 있어 아래 표와 함께 보세요.</p>
      <div class="legend">${have.map((r) => `<span><i style="background:${SERIES[r.i]}"></i>${esc(r.c.name)}</span>`).join("")}</div>
      <div class="fin-chart">${chart}</div>
      ${table}
      <p class="hint" style="margin-top:8px">굵은 파란 글씨가 가장 좋은 값(부채비율은 낮을수록). 4분기는 '연간 − 3분기 누적'으로 계산했습니다. 직원 1인당 매출·급여 비율은 직원 공시와 같은 별도 재무제표 기준입니다.</p></div>`;
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("#cmpFinSeg [data-cfm]");
    if (!b) return;
    cmpFinMetric = b.dataset.cfm;
    const box = $("#cmpFin");
    if (box) box.innerHTML = cmpFinHtml(state.compare.map(getCo).filter((c) => c && c.s));
  });

  function renderCompare() {
    const cos = state.compare.map(getCo).filter((c) => c && c.s);
    $("#cmpChips").innerHTML = cos.map((c, i) => `<button class="chip" data-rm="${c.key}" title="빼기"><i class="sw" style="background:${SERIES[i]}"></i>${esc(c.name)}<span class="x">×</span></button>`).join("");
    $$("#cmpChips [data-rm]").forEach((b) => b.addEventListener("click", () => {
      state.compare = state.compare.filter((k) => k !== b.dataset.rm); saveCompare(); renderCompare();
    }));
    const body = $("#cmpBody");
    if (cos.length < 2) {
      body.innerHTML = `<div class="panel empty-state"><strong>비교할 기업을 2곳 이상 고르세요</strong>위에서 검색하거나 예시 묶음을 눌러 보세요.</div>`;
      return;
    }
    const M = METRICS.find((m) => m.k === cmpMetric);
    const years = new Set(cos.map((c) => c.year));
    const chart = hbars(cos.map((c, i) => ({
      label: c.name, key: c.key, value: M.f(c.s), color: SERIES[i], valText: M.fmt(M.f(c.s)),
      tip: `<b>${esc(c.name)}</b> · FY${c.year}<br>${M.t} ${M.long(M.f(c.s))}`,
    })));
    const sexChart = `<div class="legend"><span><i style="background:var(--male)"></i>남성</span><span><i style="background:var(--female)"></i>여성</span></div>
      <div class="hbars pair">${cos.map((c) => {
        const mx = Math.max(...cos.flatMap((x) => [x.s.male.avg || 0, x.s.female.avg || 0]));
        return `<div class="lab click" data-go="${c.key}">${esc(c.name)}</div>
          <div class="hb" style="display:contents"><div class="plot" data-tip="<b>${esc(c.name)}</b> 남성 ${won(c.s.male.avg)}"><div class="bar" style="width:${(c.s.male.avg / mx) * 100}%;background:var(--male)"></div></div><div class="val">${eok(c.s.male.avg)}</div>
          <div class="plot" data-tip="<b>${esc(c.name)}</b> 여성 ${won(c.s.female.avg)}"><div class="bar" style="width:${(c.s.female.avg / mx) * 100}%;background:var(--female)"></div></div><div class="val">${eok(c.s.female.avg)} <em>격차 ${pct(c.s.gap, 0)}</em></div></div>`; }).join("")}</div>`;

    const best = (m) => {
      if (m.hi === null) return null;
      const vals = cos.map((c) => m.f(c.s)).filter((v) => v !== null && v !== undefined);
      return m.hi ? Math.max(...vals) : Math.min(...vals);
    };
    const table = `<div class="table-wrap"><table class="tbl"><thead><tr><th>항목</th>${cos.map((c, i) => `<th><i class="sw-dot" style="background:${SERIES[i]}"></i> ${esc(c.name)}</th>`).join("")}</tr></thead><tbody>
      <tr><td>업권</td>${cos.map((c) => `<td>${esc(c.industry || "-")}</td>`).join("")}</tr>
      <tr><td>기준 연도</td>${cos.map((c) => `<td>FY${c.year}</td>`).join("")}</tr>
      ${METRICS.map((m) => { const b = best(m); return `<tr><td>${m.t}</td>${cos.map((c) => { const v = m.f(c.s); return `<td class="${v === b && b !== null ? "best" : ""}">${m.fmt(v)}</td>`; }).join("")}</tr>`; }).join("")}
      <tr><td>미등기임원 평균</td>${cos.map((c) => `<td>${c.exec && c.exec.unreg ? eok(c.exec.unreg.avg) : "-"}</td>`).join("")}</tr>
      <tr><td>임원/직원 배율</td>${cos.map((c) => `<td>${c.exec && c.exec.ratio ? c.exec.ratio.toFixed(1) + "배" : "-"}</td>`).join("")}</tr>
      <tr><td>남성 근속</td>${cos.map((c) => `<td>${yrs(c.s.male.tenure)}</td>`).join("")}</tr>
      <tr><td>여성 근속</td>${cos.map((c) => `<td>${yrs(c.s.female.tenure)}</td>`).join("")}</tr>
      <tr><td>업권 평균 대비</td>${cos.map((c) => { const i = c.industry && indStats.get(c.industry); return `<td>${i ? diffPct(c.s.all.avg, i.avgWeighted) : "-"}</td>`; }).join("")}</tr>
      <tr><td>공시 원문</td>${cos.map((c) => `<td>${c.rcept_no ? `<a href="${DART_VIEW + c.rcept_no}" target="_blank" rel="noopener">DART</a>` : "-"}</td>`).join("")}</tr>
    </tbody></table></div>`;

    body.innerHTML = `
      <div class="panel">
        <div class="row-between wrap"><h2>${M.t}</h2>
          <div class="seg" id="cmpMetric">${METRICS.map((m) => `<button data-v="${m.k}" class="${m.k === cmpMetric ? "on" : ""}">${m.t}</button>`).join("")}</div></div>
        ${years.size > 1 ? `<p class="hint">기업마다 기준 연도가 달라 비교에 주의하세요: ${[...years].map((y) => "FY" + y).join(", ")}</p>` : `<p class="hint">FY${[...years][0]} 사업보고서 기준</p>`}
        ${chart}
      </div>
      <div class="grid2" style="margin-bottom:16px">
        <div class="panel"><h2>성별 1인 평균 급여</h2>${sexChart}</div>
        <div class="panel"><h2>평균 근속 vs 급여</h2>
          <p class="hint">근속이 길수록 급여가 높아지는 경향이 있어, 근속 1년당 급여로도 함께 보면 공정합니다.</p>
          ${hbars(cos.map((c, i) => ({ label: c.name, key: c.key, value: c.s.all.avg / c.s.all.tenure, color: SERIES[i],
            valText: `${man(c.s.all.avg / c.s.all.tenure)} 원/년 <em>근속 ${yrs(c.s.all.tenure)}</em>`, tip: `<b>${esc(c.name)}</b><br>평균 ${won(c.s.all.avg)} ÷ 근속 ${yrs(c.s.all.tenure)}` })))}
          <p class="hint" style="margin-top:8px">근속 1년당 급여 = 1인 평균 급여 ÷ 평균 근속연수 (참고 지표)</p></div>
      </div>
      <div class="panel"><h2>전체 항목 비교 <small>굵은 파란 글씨가 가장 좋은 값</small></h2>${table}</div>
      <div id="cmpFin">${cmpFinHtml(cos)}</div>`;
    $$("#cmpMetric button").forEach((b) => b.addEventListener("click", () => { cmpMetric = b.dataset.v; renderCompare(); }));
  }

  // ------------------------------------------------------------ 업권별 통계
  $$("#indBasis button").forEach((b) => b.addEventListener("click", () => {
    $$("#indBasis button").forEach((x) => x.classList.toggle("on", x === b));
    state.indBasis = b.dataset.v; renderIndustry();
  }));
  $$("#statBy button").forEach((b) => b.addEventListener("click", () => {
    $$("#statBy button").forEach((x) => x.classList.toggle("on", x === b));
    state.statBy = b.dataset.v; state.indOpen.clear(); renderIndustry();
  }));
  function renderIndustry() {
    const k = state.indBasis, byGroup = state.statBy === "group", bySize = state.statBy === "size";
    const field = byGroup ? "group" : bySize ? "size" : "industry", unit = byGroup ? "그룹" : bySize ? "규모" : "업권";
    const stats = byGroup ? grpStats : bySize ? sizeStats : indStats;
    const label = { avgWeighted: "인원 가중 평균", avgSimple: "기업 단순평균", male: "남성 인원 가중 평균", female: "여성 인원 가중 평균" }[k];
    $("#indTitle").textContent = `${unit}별 평균 연봉`;
    $("#indTitle2").innerHTML = `${unit}별 상세 <small>행을 누르면 소속 기업이 펼쳐집니다</small>`;
    $("#indHint").innerHTML = `FY${SNAP.fiscal_year} 수록 기업 ${companies.length}곳 · ${label}. <b>인원 가중</b>은 직원 한 명이 받는 평균에 가깝고, <b>단순평균</b>은 회사마다 같은 무게로 셉니다. ` +
      `직원 ${SMALL}명 미만 법인(지주회사 본사 등)은 평균에서 뺐습니다.` +
      (bySize ? ` <b>대기업</b>은 대규모기업집단현황공시를 내는 회사, <b>중견·중소</b>는 매출액·자산총계로 추정한 값입니다(3년 평균이 아닌 1년 값, 관계회사 합산 미반영).` : byGroup ? ` 계열사가 2곳 이상 수록된 그룹만 보여 줍니다. 그룹 평균은 수록된 계열사(주로 상장사와 사업보고서 제출 비상장사) 기준이며 그룹 전체 직원 평균이 아닙니다.` : ` 기업 수가 적은 업권은 해당 기업 값에 가깝습니다.`);
    const keys = byGroup ? groups.filter((g) => grpStats.get(g).n >= 2) : bySize ? sizes.filter((z) => sizeStats.get(z).n > 0) : industries.filter((i) => indStats.get(i).n > 0);
    const rows = keys.map((i) => ({ i, st: stats.get(i) })).sort((a, b) => b.st[k] - a.st[k]);
    $("#indChart").innerHTML = hbars(rows.map((r) => ({
      label: bySize ? sizeLabel(r.i) : r.i, value: r.st[k], color: k === "male" ? "var(--male)" : k === "female" ? "var(--female)" : "var(--accent)",
      valText: `${eok(r.st[k])} <em>${r.st.n}곳</em>`,
      tip: `<b>${esc(r.i)}</b> (${r.st.n}곳, ${ppl(r.st.people)})<br>인원 가중 ${won(r.st.avgWeighted)}<br>단순평균 ${won(r.st.avgSimple)}<br>남 ${eok(r.st.male)} · 여 ${eok(r.st.female)}<br>최고 ${esc(r.st.max.name)} ${eok(r.st.max.s.all.avg)}`,
    })), { ref: { value: allStats[k] } }) +
      `<div class="legend" style="margin-top:10px"><span><i class="dash"></i>수록 기업 전체 ${eok(allStats[k])}</span></div>`;

    const head = `<thead><tr><th>${unit}</th><th>기업 수</th><th>직원 수</th><th>인원 가중 평균</th><th>단순평균</th><th>남성</th><th>여성</th><th>남녀 격차</th><th>평균 근속</th><th>계약직 비율</th><th>최고 기업</th></tr></thead>`;
    let body = "";
    for (const r of rows) {
      const st = r.st, open = state.indOpen.has(r.i);
      body += `<tr class="click" data-ind="${esc(r.i)}"><td>${open ? "▾" : "▸"} ${esc(bySize ? sizeLabel(r.i) : r.i)}</td><td>${st.n}</td><td>${st.people.toLocaleString()}</td><td><b>${eok(st.avgWeighted)}</b></td><td>${eok(st.avgSimple)}</td>
        <td>${eok(st.male)}</td><td>${eok(st.female)}</td><td>${pct(st.gap, 0)}</td><td>${yrs(st.tenure)}</td><td>${pct(st.contractRatio, 1)}</td><td>${esc(st.max.name)}</td></tr>`;
      if (open) {
        const subs = companies.filter((c) => c[field] === r.i).sort((a, b) => b.s.all.avg - a.s.all.avg);
        if (subs.length > 60) body += `<tr class="sub"><td colspan="11" class="muted">상위 60곳만 보여 줍니다(전체 ${subs.length.toLocaleString()}곳). 나머지는 '전체 순위'에서 거르세요.</td></tr>`;
        subs.slice(0, 60).forEach((c) => {
          body += `<tr class="sub"><td><a class="co" href="#" data-go="${c.key}">${esc(c.name)}</a>${eligible(c) ? "" : ` <span class="muted">(평균 제외)</span>`}</td><td class="muted">${esc(byGroup || bySize ? c.industry : c.group || "")}</td><td>${c.s.all.people.toLocaleString()}</td><td>${eok(c.s.all.avg)}</td><td></td>
            <td>${eok(c.s.male.avg)}</td><td>${eok(c.s.female.avg)}</td><td>${pct(c.s.gap, 0)}</td><td>${yrs(c.s.all.tenure)}</td><td>${pct(c.s.contractRatio, 1)}</td><td>${diffPct(c.s.all.avg, st.avgWeighted)}</td></tr>`;
        });
      }
    }
    body += `<tr class="total"><td>수록 기업 전체</td><td>${allStats.n}</td><td>${allStats.people.toLocaleString()}</td><td>${eok(allStats.avgWeighted)}</td><td>${eok(allStats.avgSimple)}</td><td>${eok(allStats.male)}</td><td>${eok(allStats.female)}</td><td>${pct(allStats.gap, 0)}</td><td>${yrs(allStats.tenure)}</td><td>${pct(allStats.contractRatio, 1)}</td><td>${esc(allStats.max.name)}</td></tr>`;
    $("#indTable").innerHTML = head + "<tbody>" + body + "</tbody>";
    $$("#indTable tr[data-ind]").forEach((tr) => tr.addEventListener("click", () => {
      const i = tr.dataset.ind;
      state.indOpen.has(i) ? state.indOpen.delete(i) : state.indOpen.add(i);
      renderIndustry();
    }));
  }

  // ------------------------------------------------------------ 전체 순위
  $("#fInd").innerHTML = `<option value="">전체 업권</option>` + industries.map((i) => `<option>${esc(i)}</option>`).join("");
  $("#fGrp").innerHTML = `<option value="">전체 그룹</option>` + groups.filter((g) => companies.filter((c) => c.group === g).length > 1).map((g) => `<option>${esc(g)}</option>`).join("");
  $("#fSize").innerHTML = `<option value="">전체 규모</option>` + sizes.map((z) => `<option value="${esc(z)}">${esc(sizeLabel(z))}</option>`).join("");
  let rankLimit = 200;
  // 주제별 순위: 주제를 고르면 정렬 기준과 성별 기준이 함께 바뀝니다
  const TOPICS = [
    { id: "pay", t: "연봉", key: "avg", dir: -1, sex: "all" },
    { id: "male", t: "남성 연봉", key: "avg", dir: -1, sex: "male" },
    { id: "female", t: "여성 연봉", key: "avg", dir: -1, sex: "female" },
    { id: "tenure", t: "근속", key: "tenure", dir: -1, sex: "all" },
    { id: "perYear", t: "근속 1년당 연봉", key: "perYear", dir: -1, sex: "all" },
    { id: "gap", t: "남녀 격차 작은 순", title: "남녀 임금격차가 작은 회사", key: "gap", dir: 1, sex: "all" },
    { id: "contract", t: "계약직 비율 낮은 순", title: "계약직 비율이 낮은 회사", key: "contract", dir: 1, sex: "all" },
    { id: "people", t: "직원 수", key: "people", dir: -1, sex: "all" },
    ...(!companies.some((c) => c.ex) ? [] : [{ id: "exRatio", t: "임원/직원 보수 배율", title: "미등기임원 보수가 직원의 몇 배인 회사", key: "exRatio", dir: -1, sex: "all" },
    { id: "exU", t: "미등기임원 보수", title: "미등기임원 1인 평균 보수", key: "exU", dir: -1, sex: "all" }]),
    { id: "rev", t: "매출액", title: "매출액", key: "rev", dir: -1, sex: "all", fin: true },
    { id: "op", t: "영업이익", title: "영업이익", key: "op", dir: -1, sex: "all", fin: true },
    { id: "net", t: "당기순이익", title: "당기순이익", key: "net", dir: -1, sex: "all", fin: true },
    { id: "margin", t: "영업이익률", title: "영업이익률", key: "margin", dir: -1, sex: "all", fin: true },
    { id: "empGrowth", t: "직원 증가율", title: "직원 수가 늘어난 회사", key: "empGrowth", dir: -1, sex: "all", hist: true },
    { id: "payGrowth", t: "연봉 인상률", title: "1인 평균 급여가 오른 회사", key: "payGrowth", dir: -1, sex: "all", hist: true },
  ];
  let topic = "pay";
  $("#topicChips").innerHTML = TOPICS.map((x) => `<button class="chip${x.id === topic ? " on" : ""}" data-topic="${x.id}" role="radio">${esc(x.t)}</button>`).join("");
  $("#indChips").innerHTML = `<button class="chip on" data-ind="" role="radio">전체 업권</button>` +
    industries.filter((i) => indStats.get(i).n > 0).map((i) => `<button class="chip" data-ind="${esc(i)}" role="radio">${esc(i)}</button>`).join("");
  $("#topicChips").addEventListener("click", (e) => {
    const b = e.target.closest("[data-topic]");
    if (!b) return;
    const x = TOPICS.find((t) => t.id === b.dataset.topic);
    if (x.fin && !FIN) { loadFin(() => renderRanking()); }
    if (x.hist && !HIST) { loadHist(() => renderRanking()); }
    topic = x.id;
    state.rankSort = { key: x.key, dir: x.dir };
    $("#fSex").value = x.sex;
    rankLimit = 200;
    renderRanking();
  });
  $("#indChips").addEventListener("click", (e) => {
    const b = e.target.closest("[data-ind]");
    if (!b) return;
    $("#fInd").value = b.dataset.ind;
    rankLimit = 200;
    renderRanking();
  });
  ["#fInd", "#fGrp", "#fSize", "#fSex", "#fTen", "#fPeople", "#fHold"].forEach((id) => $(id).addEventListener("change", () => { rankLimit = 200; renderRanking(); }));
  function renderRanking() {
    const ind = $("#fInd").value, grpF = $("#fGrp").value, sizeF = $("#fSize").value, hold = $("#fHold").checked, sex = $("#fSex").value, ten = $("#fTen").value, minP = +$("#fPeople").value;
    const [t0, t1] = ten ? ten.split("-").map(Number) : [0, 99];
    const g = (c) => c.s[sex];
    const pass = (c) => (!ind || c.industry === ind) && (!grpF || c.group === grpF) && (!sizeF || c.size === sizeF) && (hold || ind === "지주회사" || c.industry !== "지주회사") && g(c).tenure !== null && g(c).tenure >= t0 && g(c).tenure < t1 && c.s.all.people >= minP;
    const sel = companies.filter(pass);
    const sexT = { all: "전체", male: "남성", female: "여성" }[sex];
    $("#scHint").textContent = `${sexT} 기준 · 조건에 맞는 ${sel.length}곳을 파란 점으로 표시 · 점을 누르면 상세`;
    $("#scatter").innerHTML = scatter(companies.map((c) => ({
      x: g(c).tenure, y: g(c).avg, key: c.key, label: c.name, on: pass(c),
      tip: `<b>${esc(c.name)}</b> · ${esc(c.industry)} · ${esc(c.group || sizeLabel(c.size))}<br>${sexT} 평균 ${won(g(c).avg)}<br>근속 ${yrs(g(c).tenure)} · 직원 ${ppl(g(c).people)}`,
    })).filter((p) => p.x !== null && p.y), { aria: "평균 근속과 1인 평균 급여 산점도", labelTop: sel.length > 300 ? 5 : 8 });

    const cols = [
      { k: "avg", t: sexT + " 평균 급여", f: (c) => g(c).avg, fmt: eok },
      { k: "exU", t: "미등기임원 평균", f: (c) => (c.exec && c.exec.unreg && !c.exec.unreg.suspect && c.exec.unreg.n >= 3 ? c.exec.unreg.avg : null), fmt: eok },
      { k: "exRatio", t: "임원/직원 배율", f: (c) => (c.exec ? c.exec.ratio : null), fmt: (v) => (v ? v.toFixed(1) + "배" : "-") },
      ...(HIST || ["empGrowth", "payGrowth"].includes(state.rankSort.key) ? [
        { k: "empGrowth", t: `직원 증감 (${HIST_Y0}→${SNAP.fiscal_year})`, f: (c) => histGrowth(c, "people"), fmt: (v) => sgn(v) },
        { k: "payGrowth", t: `연봉 인상률 (${HIST_Y0}→${SNAP.fiscal_year})`, f: (c) => histGrowth(c, "avg"), fmt: (v) => sgn(v) },
      ] : []),
      ...(FIN || ["rev", "op", "net", "margin"].includes(state.rankSort.key) ? [
        { k: "rev", t: `${SNAP.fiscal_year} 매출액`, f: (c) => finFY(c, "rev"), fmt: fmtM },
        { k: "op", t: `${SNAP.fiscal_year} 영업이익`, f: (c) => finFY(c, "op"), fmt: fmtM },
        { k: "net", t: `${SNAP.fiscal_year} 당기순이익`, f: (c) => finFY(c, "net"), fmt: fmtM },
        { k: "margin", t: "영업이익률", f: (c) => finFY(c, "margin"), fmt: (v) => pct(v, 1) },
      ] : []),
      { k: "gap", t: "남녀 격차", f: (c) => c.s.gap, fmt: (v) => pct(v, 0) },
      { k: "tenure", t: "평균 근속", f: (c) => g(c).tenure, fmt: yrs },
      { k: "perYear", t: "근속 1년당", f: (c) => g(c).avg / g(c).tenure, fmt: (v) => man(v) },
      { k: "people", t: "직원 수", f: (c) => g(c).people, fmt: (v) => v.toLocaleString() },
      { k: "contract", t: "계약직 비율", f: (c) => (g(c).people ? g(c).contract / g(c).people : null), fmt: (v) => pct(v, 1) },
      { k: "female", t: "여성 비율", f: (c) => c.s.femaleRatio, fmt: (v) => pct(v, 0) },
      { k: "vsInd", t: "업권 평균 대비", f: (c) => c.s.all.avg / indStats.get(c.industry).avgWeighted - 1, fmt: (v) => `<span class="${v >= 0 ? "up" : "down"}">${v >= 0 ? "+" : ""}${(v * 100).toFixed(1)}%</span>` },
    ];
    const S = state.rankSort, col = cols.find((c) => c.k === S.key) || cols[0];
    // 값이 없는 회사는 정렬 방향과 관계없이 맨 뒤로
    const val = (c) => { const v = col.f(c); return v === null || v === undefined || !isFinite(v) ? null : v; };
    const rows = [...sel].sort((a, b) => { const x = val(a), y = val(b); return x === null ? 1 : y === null ? -1 : (x - y) * S.dir; });
    $("#rankTable").innerHTML = `<thead><tr><th class="rk">#</th><th class="l">기업</th><th class="l">업권</th><th class="l">그룹·규모</th>${cols.map((c) => `<th class="sort${c.k === S.key ? " on" : ""}" data-k="${c.k}">${c.t}${c.k === S.key ? (S.dir < 0 ? " ↓" : " ↑") : ""}</th>`).join("")}</tr></thead>
      <tbody>${rows.slice(0, rankLimit).map((c, i) => `<tr><td class="rk">${i + 1}</td><td class="l"><a class="co" href="#" data-go="${c.key}">${esc(c.name)}</a></td><td class="l muted">${esc(c.industry)}</td><td class="l muted">${esc(c.group || sizeLabel(c.size))}</td>${cols.map((x) => `<td>${x.fmt(x.f(c))}</td>`).join("")}</tr>`).join("") ||
      `<tr><td colspan="${cols.length + 4}" class="muted" style="text-align:center;padding:24px">조건에 맞는 기업이 없습니다</td></tr>`}</tbody>`;
    // 주제 칩·업권 칩 상태를 현재 정렬·필터와 맞춤
    const tp = TOPICS.find((x) => x.key === S.key && x.dir === S.dir && x.sex === sex) || null;
    topic = tp ? tp.id : null;
    $$("#topicChips .chip").forEach((b) => b.classList.toggle("on", b.dataset.topic === topic));
    $$("#indChips .chip").forEach((b) => b.classList.toggle("on", b.dataset.ind === ind));
    const tTitle = tp ? tp.title || tp.t : col.t;
    const scope = [ind || "전체", grpF && grpF + " 계열", sizeF && sizeLabel(sizeF)].filter(Boolean).join(" · ");
    const top = rows.filter((c) => col.f(c) !== null && col.f(c) !== undefined && isFinite(col.f(c))).slice(0, 30);
    $("#rankTitle").textContent = `${SNAP.fiscal_year}년 ${tTitle} 순위 · ${scope}`;
    $("#rankSub").innerHTML = (["empGrowth", "payGrowth"].includes(col.k) ? (HIST ? `${HIST_Y0}년·${SNAP.fiscal_year}년 사업보고서 비교 · 양쪽 연도에 자료가 있는 회사` : "고용 추이 자료를 불러오는 중…") : ["rev", "op", "net", "margin"].includes(col.k) ? (FIN ? `${SNAP.fiscal_year}년 연간 실적(연결 우선, DART 주요계정) 기준` : "실적 자료를 불러오는 중…") : `${SNAP.fiscal_year + 1}년 공시된 사업보고서(${SNAP.fiscal_year}년 한 해 급여) 기준`) + ` · ${rows.length.toLocaleString()}곳 중 상위 ${top.length}곳` +
      (minP ? ` · 직원 ${minP.toLocaleString()}명 이상` : "") + (hold || ind === "지주회사" ? "" : " · 지주회사 본사 제외") + ` · 이름을 누르면 상세`;
    const isPct = ["gap", "contract", "female", "vsInd", "margin"].includes(col.k);
    const isSgn = ["empGrowth", "payGrowth"].includes(col.k);
    $("#rankChart").innerHTML = top.length ? hbars(top.map((c, i) => ({
      label: `${i + 1}. ${c.name}`, key: c.key, value: Math.max(0, col.f(c)), color: i < 3 ? "var(--accent)" : "var(--bench)",
      valText: `${isPct ? pct(col.f(c), 1) : col.k === "perYear" ? man(col.f(c)) + " 원/년" : col.k === "rev" || col.k === "op" || col.k === "net" ? fmtM(col.f(c)) : isSgn ? sgn(col.f(c)) + (col.k === "empGrowth" ? ` <em>${ppl(histSum(c, HIST_KEY0).all.people)}→${ppl(c.s.all.people)}</em>` : ` <em>${eok(histSum(c, HIST_KEY0).all.avg)}→${eok(c.s.all.avg)}</em>`) : col.k === "exRatio" ? col.f(c).toFixed(1) + "배 <em>미등기 " + eok(c.exec.unreg.avg) + "</em>" : col.k === "people" ? ppl(col.f(c)) : col.k === "tenure" ? yrs(col.f(c)) : eok(col.f(c))} <em>${esc(c.industry)}</em>`,
      tip: `<b>${esc(c.name)}</b> · ${esc(c.industry)}<br>${sexT} 평균 ${won(g(c).avg)}<br>근속 ${yrs(g(c).tenure)} · 직원 ${ppl(g(c).people)}`,
    }))) : `<p class="hint">조건에 맞는 기업이 없습니다.</p>`;
    if (rows.length > rankLimit) $("#rankTable tbody").insertAdjacentHTML("beforeend", `<tr><td colspan="${cols.length + 4}" style="text-align:center"><button class="btn small" id="rankMore" type="button">더 보기 (${rankLimit.toLocaleString()} / ${rows.length.toLocaleString()}곳)</button></td></tr>`);
    const more = $("#rankMore");
    if (more) more.addEventListener("click", () => { rankLimit += 300; renderRanking(); });
    $$("#rankTable th.sort").forEach((th) => th.addEventListener("click", () => {
      state.rankSort = { key: th.dataset.k, dir: S.key === th.dataset.k ? -S.dir : -1 };
      renderRanking();
    }));
  }

  // ------------------------------------------------------------ 데이터 기준
  function renderAbout() {
    $("#view-about").innerHTML = `
      <div class="panel"><h2>어디서 가져온 숫자인가요?</h2>
        <p>모든 값은 <b>금융감독원 전자공시시스템(DART)</b>에 회사가 직접 제출한 <b>사업보고서 「직원 등 현황」</b>(OpenDART <code>empSttus</code>)입니다.
        자본시장법에 따라 공시하는 법정 숫자라서, 익명 게시판이나 설문보다 정확합니다. 기업 상세 화면의 <b>DART 원문 보기</b>로 언제든 원문과 대조할 수 있습니다.</p>
        <ul>
          <li>수록 데이터: ${BASIS}, ${companies.length.toLocaleString()}곳, ${SNAP.collected} 수집 (정정 공시가 있으면 최신 정정본 기준). 1년 치 급여가 나오는 가장 최근 공시입니다. ${SNAP.fiscal_year + 1}년 반기보고서는 6개월 치 급여라 연봉 비교에 쓰지 않고, 분기보고서는 대부분 직원 현황을 생략합니다.</li>
          <li>범위: ${SNAP.fiscal_year}년 사업보고서를 낸 모든 회사(상장사와 사업보고서를 내는 비상장사)를 OpenDART에서 자동 수집했습니다. 직원 수나 평균 급여가 비어 있는 회사는 화면에서 뺐습니다.</li>
          <li>규모: <b>대기업</b>은 대규모기업집단현황공시를 내는 회사(공정위 지정 기업집단 소속)와 대형 금융그룹 계열, <b>중견·중소기업</b>은 ${SNAP.fiscal_year}년 개별 매출액·자산총계를 중소기업기본법 업종별 기준(자산 5천억 원, 업종별 매출 400억~1,500억 원)에 대 본 <b>추정</b>입니다. 3년 평균·관계회사 합산을 반영하지 않아 공식 확인서와 다를 수 있습니다. 매출·자산을 받지 못한 회사는 '규모 미상'입니다.</li>
          <li>업권: 직접 확인한 172곳은 수작업 분류, 나머지는 DART 업종코드(KSIC)로 자동 분류했습니다.</li>
          <li>실시간 조회(<code>server.py</code> + OpenDART 인증키): 사업보고서를 내는 모든 회사, 최근 5개 사업연도</li>
        </ul></div>
      <div class="panel"><h2>항목 정의</h2>
        <ul>
          <li><b>1인 평균 급여</b> · 회사가 공시한 연간 급여 총액 ÷ 평균 인원입니다. 상여·성과급이 포함되고, 퇴직금과 등기임원 보수는 빠집니다. 회사마다 계산법(중도 입·퇴사자 처리)이 조금씩 다릅니다.</li>
          <li><b>남성/여성</b> · 회사가 성별로 공시한 값 그대로입니다. 사업부문별로만 공시하면 부문 값을 인원으로 가중해 합쳤습니다.</li>
          <li><b>회사 전체 평균</b> · 남녀 평균을 인원으로 가중해 계산합니다. 사업보고서 본문의 전체 평균과 약간 다를 수 있습니다.</li>
          <li><b>정규직·계약직</b> · '기간의 정함이 없는 근로자'와 '기간제 근로자' 인원입니다. <b>DART는 고용형태별 급여를 공시하지 않아</b> 인원과 비율만 보여 드립니다.</li>
          <li><b>평균 근속</b> · 공시값입니다("6년 4개월"처럼 적은 값은 6.3년으로 바꿨습니다). 분할·합병으로 새로 생긴 법인은 짧게 나올 수 있습니다.</li>
          <li><b>남녀 격차</b> · (남성 평균 − 여성 평균) ÷ 남성 평균입니다. 직무·직급·근속 구성 차이가 섞여 있어, 같은 일을 하는 사람끼리의 임금 차이와는 다릅니다.</li>
          <li><b>업권·그룹 평균</b> · 이 앱이 업권과 그룹(공정거래위원회 기업집단 기준)을 직접 분류한 수록 기업들의 평균입니다. 인원 가중(직원 한 명 기준)과 단순평균(회사 한 곳 기준)을 함께 보여 줍니다. 직원 ${SMALL}명 미만 법인(지주회사 본사 등)은 소수 고연봉 인력 때문에 평균이 크게 튀어 평균과 순위에서 뺐습니다.</li>
        </ul></div>
      <div class="panel"><h2>주의할 점</h2>
        <ul>
          <li>본사(개별 법인) 기준입니다. 자회사와 해외법인은 빠집니다. 지주회사는 지주 본사 인력만 들어갑니다.</li>
          <li>평균이라 직급·직무별 연봉, 신입 초봉은 알 수 없습니다. 고연봉 임원급 미등기임원이 직원에 포함되는 회사도 있습니다.</li>
          <li>금액을 천원·백만원 단위로 적은 회사가 있어 원 단위로 자동 변환합니다. 변환 규칙은 <code>calc.js</code>에 있습니다.</li>
          <li>사업보고서를 내지 않는 계열사(비상장·감사보고서만 공시)는 DART에 직원 급여 공시가 없어 넣을 수 없습니다: ${(SNAP.skipped || []).map((x) => esc(x[0])).join(", ")} 등.</li>
          <li>블라인드 같은 익명 앱의 연봉 글은 로그인이 필요하고 자동 수집이 약관상 금지되어 있습니다. 또 표본이 치우친 자기 신고 값이라 정확도 기준에 맞지 않아 쓰지 않았습니다.</li>
        </ul></div>`;
  }

  // ------------------------------------------------------------ 시작
  $("#metaInfo").textContent = `수록 ${companies.length.toLocaleString()}곳 · ${SNAP.collected} 수집` + (SNAP.partial ? " · 업권·규모 분류 진행 중" : "");
  $("#metaInfo").title = SNAP.collected.length > 10 ? "DART에서 받아 온 시각(한국시간)" : "DART에서 받아 온 날짜";
  const collectedTxt = SNAP.collected + (SNAP.collected.length > 10 ? " (한국시간)" : "");
  $("#foot").innerHTML = `출처: ${esc(SNAP.source)} · ${esc(BASIS)} (${esc(collectedTxt)} 수집) · 공시값을 그대로 쓰며, 투자·채용 판단의 유일한 근거로 쓰지 마세요.` +
    `<div class="maker">만든 사람: 우주파파</div>`;
  const [hv, hk] = location.hash.replace("#", "").split("/");
  if (hv && ["lookup", "compare", "industry", "ranking", "about"].includes(hv)) setView(hv);
  showCompany(hk && /^\d{8}$/.test(hk) ? hk : "00126380");
  checkServer().then(() => { if (state.live && state.current) showCompany(state.current); });
})();

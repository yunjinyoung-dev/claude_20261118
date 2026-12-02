/* 연봉 인사이트 — DART 「직원 등 현황」 계산 모듈
 * 스냅샷 데이터와 실시간(OpenDART) 응답이 모두 이 한 곳을 거치므로 계산 방식이 항상 같습니다.
 * 원본 값은 바꾸지 않고, 회사마다 다른 표기(천원·백만원 단위, "6년 4개월" 같은 근속 표기)만 맞춥니다.
 */
(function (root) {
  "use strict";

  function num(s) {
    if (s === null || s === undefined) return null;
    const t = String(s).replace(/[,\s원명]/g, "");
    if (t === "" || t === "-") return null;
    const v = Number(t);
    return Number.isFinite(v) ? v : null;
  }

  // "14.0", "6년 4개월", "13년 6월", "3.3년", "15" → 년(소수)
  function tenure(s) {
    if (s === null || s === undefined) return null;
    const t = String(s).trim();
    if (!t || t === "-") return null;
    const y = t.match(/([\d.]+)\s*년/);
    const m = t.match(/([\d.]+)\s*(개월|월)/);
    if (y || m) return (y ? Number(y[1]) : 0) + (m ? Number(m[1]) / 12 : 0);
    return num(t);
  }

  // 1인 평균 급여: 원 단위가 대부분이지만 천원·백만원으로 적는 회사가 있습니다.
  function scaleAvg(v) {
    if (v === null || v <= 0) return null;
    if (v >= 1e6) return v;        // 원
    if (v >= 1e4) return v * 1e3;  // 천원 (예: 120,000 → 1.2억)
    return v * 1e6;                // 백만원 (예: 120 → 1.2억)
  }

  // 급여 총액: 1인당 금액이 상식적인 범위(100만~30억 원)가 되는 단위를 고릅니다.
  function scaleTotal(v, people) {
    if (v === null || v <= 0) return null;
    if (!people) return v;
    for (const s of [1, 1e3, 1e6]) {
      const per = (v * s) / people;
      if (per >= 1e6 && per <= 3e9) return v * s;
    }
    return v;
  }

  const TOTAL_ROW = /(합\s*계|총\s*계|^\s*계\s*$|^\s*합\s*$)/;

  function parseRow(r) {
    const rgl = num(r.rgllbr_co) || 0;
    const cnt = num(r.cnttk_co) || 0;
    const sm = num(r.sm) ?? rgl + cnt;
    let avg = scaleAvg(num(r.jan_salary_am));
    let tot = scaleTotal(num(r.fyer_salary_totamt), sm);
    let derived = false, fix = null, suspect = false;
    // 단위를 1,000배로 적은 공시 (예: 1인 평균 453억 원) → 천 원 단위로 보고 되돌립니다
    if (avg !== null && avg > 3e9 && (tot === null || (sm > 0 && tot / sm > 3e9))) {
      avg /= 1000;
      if (tot !== null) tot /= 1000;
      fix = "unit";
    }
    if (avg === null && tot !== null && sm > 0) {
      avg = tot / sm;
      derived = true;
    } else if (avg !== null && tot !== null && sm > 0) {
      const ratio = tot / sm / avg;
      if (ratio > 8 && ratio < 16 && avg < 1.5e7) {
        // 연간 총액 ÷ 인원이 평균의 약 12배이고 평균이 월급 수준 → 1인 평균을 '월' 기준으로 적은 공시
        avg = tot / sm;
        derived = true;
        fix = "monthly";
      } else if ((ratio < 0.2 || ratio > 5) && sm >= 10) {
        // 총액과 평균이 맞지 않음: 평균이 정상 범위면 공시 평균을 믿고(총액 오기), 아니면 단위 불명으로 봅니다
        if (avg >= 1.5e7 && avg <= 1.5e9) fix = "total";
        else suspect = true;
      }
    }
    const sex = String(r.sexdstn || "").includes("여") ? "F" : String(r.sexdstn || "").includes("남") ? "M" : "?";
    return {
      sex,
      div: String(r.fo_bbm || "").replace(/\s+/g, " ").trim() || "-",
      regular: rgl,
      contract: cnt,
      // 단시간 근로자 등을 정규직·계약직과 별도 칸으로 공시한 회사는 합계가 더 큽니다.
      other: Math.max(0, sm - rgl - cnt),
      people: sm,
      tenure: tenure(r.avrg_cnwk_sdytrn),
      total: tot,
      avg,
      derived,
      fix,
      suspect,
    };
  }

  function wavg(rows, key) {
    let s = 0, w = 0;
    for (const r of rows) {
      if (r[key] === null || r[key] === undefined || !r.people) continue;
      s += r[key] * r.people;
      w += r.people;
    }
    return w ? s / w : null;
  }

  function sumGroup(rows) {
    const g = { regular: 0, contract: 0, other: 0, people: 0, total: 0, hasTotal: false };
    for (const r of rows) {
      g.regular += r.regular;
      g.contract += r.contract;
      g.other += r.other;
      g.people += r.people;
      if (r.total !== null) { g.total += r.total; g.hasTotal = true; }
    }
    g.tenure = wavg(rows, "tenure");
    g.avg = wavg(rows, "avg");
    g.derived = rows.some((r) => r.derived);
    g.fixes = [...new Set(rows.map((r) => r.fix).filter(Boolean))];
    g.suspect = rows.some((r) => r.suspect);
    g.weighted = rows.length > 1;
    if (!g.hasTotal) g.total = null;
    return g;
  }

  /**
   * DART empSttus 행 목록 → 회사 요약
   *  male / female : 성별 공시값(부문이 여러 개면 인원 가중)
   *  all           : 남녀를 인원으로 가중한 회사 전체 값
   *  divisions     : 사업부문별 값
   */
  function summarize(items) {
    const rows = (items || []).map(parseRow).filter((r) => r.sex !== "?");
    const totals = rows.filter((r) => TOTAL_ROW.test(r.div));
    const divRows = rows.filter((r) => !TOTAL_ROW.test(r.div));
    const useTotals = totals.some((r) => r.sex === "M") && totals.some((r) => r.sex === "F");
    const basis = useTotals ? totals : divRows.length ? divRows : rows;

    const male = sumGroup(basis.filter((r) => r.sex === "M"));
    const female = sumGroup(basis.filter((r) => r.sex === "F"));
    const all = sumGroup(basis);
    // 회사 전체 평균 = 남녀(또는 부문) 평균을 인원으로 가중
    all.avg = wavg(basis, "avg");

    const divMap = new Map();
    for (const r of divRows) {
      if (!divMap.has(r.div)) divMap.set(r.div, []);
      divMap.get(r.div).push(r);
    }
    const divisions = divRows.length > 0 && (divMap.size > 1 || useTotals)
      ? [...divMap.entries()].map(([name, rs]) => ({
          name,
          all: sumGroup(rs),
          male: sumGroup(rs.filter((r) => r.sex === "M")),
          female: sumGroup(rs.filter((r) => r.sex === "F")),
        }))
      : [];

    const gap = male.avg && female.avg ? (male.avg - female.avg) / male.avg : null;
    // 공시값을 그대로 믿기 어려운 경우: 단위 불일치, 또는 정상 범위를 벗어난 평균(연 1,800만 원 미만, 15억 원 초과)
    const suspect = all.suspect || (all.avg !== null && (all.avg < 1.8e7 || (all.avg > 1.5e9 && all.people >= 100)));
    return {
      all, male, female, divisions,
      gap,
      femaleRatio: all.people ? female.people / all.people : null,
      contractRatio: all.people ? all.contract / all.people : null,
      method: useTotals ? "성별 합계 공시값" : basis.length > 2 ? "사업부문 값을 인원으로 가중" : "성별 공시값",
      derived: all.derived,
      fixes: all.fixes,
      suspect,
      rowCount: rows.length,
    };
  }

  // 업권 통계: 단순 평균(회사마다 같은 무게)과 인원 가중 평균을 함께 냅니다.
  function industryStats(list) {
    const ok = list.filter((c) => c.s.all.avg);
    const mean = (f) => {
      const v = ok.map(f).filter((x) => x !== null && x !== undefined);
      return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    };
    const wsum = (f, w) => {
      let s = 0, ww = 0;
      for (const c of ok) {
        const v = f(c), k = w(c);
        if (v === null || !k) continue;
        s += v * k; ww += k;
      }
      return ww ? s / ww : null;
    };
    const people = ok.reduce((a, c) => a + c.s.all.people, 0);
    return {
      n: ok.length,
      people,
      avgSimple: mean((c) => c.s.all.avg),
      avgWeighted: wsum((c) => c.s.all.avg, (c) => c.s.all.people),
      male: wsum((c) => c.s.male.avg, (c) => c.s.male.people),
      female: wsum((c) => c.s.female.avg, (c) => c.s.female.people),
      tenure: wsum((c) => c.s.all.tenure, (c) => c.s.all.people),
      contractRatio: people ? ok.reduce((a, c) => a + c.s.all.contract, 0) / people : null,
      gap: mean((c) => c.s.gap),
      max: ok.reduce((m, c) => (!m || c.s.all.avg > m.s.all.avg ? c : m), null),
      min: ok.reduce((m, c) => (!m || c.s.all.avg < m.s.all.avg ? c : m), null),
    };
  }

  const api = { num, tenure, scaleAvg, scaleTotal, parseRow, summarize, industryStats };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Calc = api;
})(typeof window !== "undefined" ? window : globalThis);

/*
 * 원본 가계부 엑셀에 웹 입력분을 끼워 넣어 내려받기
 * - 마지막으로 올린 원본 xlsx 를 그대로 두고, 해당 월 시트의 마지막 내역 아래에
 *   B 기준일자 · C 금액 · D 사유 · E 참고 · F 메모 를 이어서 적습니다.
 * - 서식(셀 스타일)은 그 시트의 내역 줄 것을 그대로 씁니다. 오른쪽 요약 수식은 건드리지 않습니다.
 * - 시트가 없는 달은 가장 최근 월 시트를 복사해(내역은 비우고 요약 수식만 남김) 새로 만듭니다.
 * - 엑셀·폴라리스가 열 때 수식을 다시 계산하도록 표시합니다.
 */
(function (global) {
  'use strict';
  const X = global.MiniXlsx;
  const { esc, unesc, colNum } = X;
  const MONTH_RE = /^(\d{6})(?:~(\d{6}))?$/;
  const SHEET_RE = /<sheet\b[^>]*?(?:\/>|>\s*<\/sheet>)/g;
  const ROW_RE = /<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g;
  const CELL_RE = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
  const attr = (s, n) => { const m = new RegExp('(?:^|\\s)' + n + '="([^"]*)"').exec(s); return m ? unesc(m[1]) : null; };
  const cellCol = (a) => { const m = /\br="([A-Z]+)\d+"/.exec(a); return m ? colNum(m[1]) : 0; };
  const hasValue = (inner) => !!inner && /<v>[\s\S]*?<\/v>|<is>/.test(inner);
  const B = 2, F = 6;

  /** 공유 문자열: 있는 건 재사용, 없는 건 뒤에 추가 */
  function sharedStrings(xml) {
    const map = new Map();
    let n = 0;
    for (const m of xml.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)) {
      const pm = m[1] && /^<t(?:\s[^>]*)?>([\s\S]*?)<\/t>$/.exec(m[1]);
      if (pm) { const s = unesc(pm[1]); if (!map.has(s)) map.set(s, n); }
      n++;
    }
    const added = [];
    return {
      idx(s) {
        if (!map.has(s)) { map.set(s, n++); added.push(s); }
        return map.get(s);
      },
      xml() {
        if (!added.length) return xml;
        const extra = added.map((s) => `<si><t xml:space="preserve">${esc(s)}</t></si>`).join('');
        return xml.replace(/<\/sst>\s*$/, extra + '</sst>')
          .replace(/(<sst\b[^>]*?\b)uniqueCount="\d+"/, `$1uniqueCount="${n}"`)
          .replace(/(<sst\b[^>]*?\b)count="(\d+)"/, (m0, a, c) => `${a}count="${+c + added.length}"`);
      },
    };
  }

  function parseRows(sheetXml) {
    const sd = /<sheetData\b[^>]*?(?:\/>|>([\s\S]*?)<\/sheetData>)/.exec(sheetXml);
    const rows = [];
    for (const rm of (sd && sd[1] ? sd[1] : '').matchAll(ROW_RE)) {
      const r = +attr(rm[1], 'r');
      const cells = [...(rm[2] || '').matchAll(CELL_RE)].map((cm) => ({ col: cellCol(cm[1]), attrs: cm[1], inner: cm[2] || '', xml: cm[0] }));
      rows.push({ r, attrs: rm[1], cells });
    }
    return { rows, sd };
  }
  const rowXml = (row) => `<row${row.attrs}>${row.cells.map((c) => c.xml).join('')}</row>`;

  /** 시트 XML 에 웹 입력분을 이어 적기 */
  function appendToSheet(sheetXml, list, sst) {
    const { rows, sd } = parseRows(sheetXml);
    if (!sd) throw new Error('시트 형식을 읽을 수 없어요');
    let last = 1, prevDate = '';
    const style = {};
    for (const row of rows) {
      const data = row.cells.filter((c) => c.col >= B && c.col <= 5 && hasValue(c.inner));
      if (row.r >= 2 && data.length) {
        last = Math.max(last, row.r);
        for (const c of row.cells) if (c.col >= B && c.col <= F && style[c.col] === undefined && attr(c.attrs, 's') !== null) style[c.col] = attr(c.attrs, 's');
        const b = row.cells.find((c) => c.col === B && hasValue(c.inner));
        if (b) { const v = /<v>([\s\S]*?)<\/v>/.exec(b.inner); if (v && /^\d{8}$/.test(v[1].trim())) prevDate = v[1].trim(); }
      }
    }
    for (const row of rows) { // 내역이 없는 새 시트: 서식만 있는 빈 칸에서 가져옴
      if (row.r < 2) continue;
      for (const c of row.cells) if (c.col >= B && c.col <= F && style[c.col] === undefined && attr(c.attrs, 's') !== null) style[c.col] = attr(c.attrs, 's');
    }
    if (style[F] === undefined) style[F] = style[4];
    const st = (col) => (style[col] !== undefined ? ` s="${style[col]}"` : '');
    const byR = new Map(rows.map((row) => [row.r, row]));
    let r = last;
    for (const t of list) {
      r++;
      const ymd = t.date.replace(/-/g, '');
      const add = [];
      if (ymd !== prevDate) add.push({ col: B, xml: `<c r="B${r}"${st(B)}><v>${ymd}</v></c>` });
      prevDate = ymd;
      add.push({ col: 3, xml: `<c r="C${r}"${st(3)}><v>${Math.round(t.amt)}</v></c>` });
      if (t.desc) add.push({ col: 4, xml: `<c r="D${r}"${st(4)} t="s"><v>${sst.idx(t.desc)}</v></c>` });
      const tag = t.tag || (t.cat && t.cat !== '일반' ? t.cat : '');
      if (tag) add.push({ col: 5, xml: `<c r="E${r}"${st(5)} t="s"><v>${sst.idx(tag)}</v></c>` });
      let row = byR.get(r);
      if (!row) { row = { r, attrs: ` r="${r}"`, cells: [] }; byR.set(r, row); rows.push(row); }
      const keepF = row.cells.some((c) => c.col === F && hasValue(c.inner));
      if (t.memo && !keepF) add.push({ col: F, xml: `<c r="F${r}"${st(F)} t="s"><v>${sst.idx(t.memo)}</v></c>` });
      // 그 줄의 빈 B~F 칸(서식만 있는 칸)은 새 값으로 바꿈
      row.cells = row.cells.filter((c) => !(c.col >= B && c.col <= F && !(c.col === F && keepF))).concat(add).sort((a, b) => a.col - b.col);
    }
    rows.sort((a, b) => a.r - b.r);
    let out = sheetXml.slice(0, sd.index) + '<sheetData>' + rows.map(rowXml).join('') + '</sheetData>' + sheetXml.slice(sd.index + sd[0].length);
    // 사용 범위·자동 필터 범위를 새 마지막 줄까지 넓힘
    const grow = (ref) => ref.replace(/^([A-Z]+\d+:[A-Z]+)(\d+)$/, (m0, a, n) => a + Math.max(+n, r));
    out = out.replace(/(<dimension\b[^>]*\bref=")([^"]+)"/, (m0, a, ref) => a + grow(ref) + '"')
      .replace(/(<autoFilter\b[^>]*\bref=")([^"]+)"/, (m0, a, ref) => a + grow(ref) + '"');
    return { xml: out, lastRow: r };
  }

  /** 가장 최근 월 시트를 복사해 빈 월 시트 만들기: 내역(B~F, 2행부터)과 수식의 캐시 값은 지움 */
  function blankFrom(templateXml) {
    const { rows, sd } = parseRows(templateXml);
    for (const row of rows) {
      if (row.r >= 2) row.cells = row.cells.map((c) => (c.col >= B && c.col <= F && hasValue(c.inner) ? { ...c, inner: '', xml: `<c${c.attrs.replace(/\s+t="[^"]*"/, '')}/>` } : c));
      row.cells = row.cells.map((c) => (/<f\b/.test(c.inner) ? { ...c, xml: c.xml.replace(/<v>[\s\S]*?<\/v>/, '') } : c));
    }
    let out = templateXml.slice(0, sd.index) + '<sheetData>' + rows.map(rowXml).join('') + '</sheetData>' + templateXml.slice(sd.index + sd[0].length);
    return out.replace(/\s+tabSelected="1"/g, '')
      .replace(/<autoFilter\b[\s\S]*?(?:\/>|<\/autoFilter>)/g, '')
      .replace(/<(legacyDrawing|drawing|picture)\b[^>]*\/>/g, '')
      .replace(/<(hyperlinks|tableParts)\b[\s\S]*?<\/\1>/g, '');
  }

  /**
   * buf: 원본 xlsx (ArrayBuffer), list: 넣을 거래 [{date, amt, desc, tag, cat, memo, order}]
   * 반환: { blob, sheets: [{name, count, created}] }
   */
  async function build(buf, list) {
    const z = X.unzip(buf);
    const names = z.names();
    const files = new Map();
    for (const n of names) files.set(n, await z.bytes(n));
    const dec = new TextDecoder();
    const text = (n) => (files.has(n) ? dec.decode(files.get(n)) : null);
    let wb = text('xl/workbook.xml');
    let rels = text('xl/_rels/workbook.xml.rels');
    let ct = text('[Content_Types].xml');
    if (!wb || !rels || !ct) throw new Error('원본 엑셀 구조를 읽을 수 없어요');
    let sstName = 'xl/sharedStrings.xml';
    let sstXml = text(sstName);
    if (sstXml === null) {
      sstXml = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="0" uniqueCount="0"></sst>';
      rels = rels.replace(/<\/Relationships>\s*$/, '<Relationship Id="rIdSst1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/sharedStrings" Target="sharedStrings.xml"/></Relationships>');
      ct = ct.replace(/<\/Types>\s*$/, '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>');
    }
    const sst = sharedStrings(sstXml);

    const relMap = {};
    for (const m of rels.matchAll(/<Relationship\b([^>]*)>/g)) relMap[attr(m[1], 'Id')] = attr(m[1], 'Target');
    const target = (t) => (t.startsWith('/') ? t.slice(1) : 'xl/' + t.replace(/^\.\//, ''));
    const sheets = [...wb.matchAll(SHEET_RE)].map((m) => {
      const rid = (/\br:id="([^"]*)"/.exec(m[0]) || [])[1];
      return { name: attr(m[0], 'name'), xmlTag: m[0], path: relMap[rid] ? target(relMap[rid]) : null };
    });
    const monthSheets = sheets.filter((s) => MONTH_RE.test(s.name) && s.path && files.has(s.path));
    const findSheet = (ym) => monthSheets.find((s) => { const m = MONTH_RE.exec(s.name); return m[2] ? m[1] <= ym && ym <= m[2] : m[1] === ym; });

    const groups = new Map();
    for (const t of list) { const ym = t.date.slice(0, 4) + t.date.slice(5, 7); if (!groups.has(ym)) groups.set(ym, []); groups.get(ym).push(t); }
    const report = [];
    let nextSheetNo = Math.max(0, ...names.map((n) => +((/^xl\/worksheets\/sheet(\d+)\.xml$/.exec(n) || [])[1] || 0))) + 1;
    let nextRid = Math.max(0, ...Object.keys(relMap).map((k) => +((/^rId(\d+)$/.exec(k) || [])[1] || 0))) + 1;
    let nextSheetId = Math.max(0, ...sheets.map((s) => +attr(s.xmlTag, 'sheetId') || 0)) + 1;
    const filterRows = {};

    for (const ym of [...groups.keys()].sort()) {
      const items = groups.get(ym).slice().sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.order || 0) - (b.order || 0)));
      let sh = findSheet(ym), created = false;
      if (!sh) {
        // 새 달: 가장 가까운 이전 월 시트(없으면 가장 최근 시트)를 복사
        const singles = monthSheets.filter((s) => /^\d{6}$/.test(s.name));
        if (!singles.length) throw new Error(`${ym} 시트를 만들 기준 시트가 없어요`);
        const before = singles.filter((s) => s.name < ym);
        const tpl = (before.length ? before : singles).reduce((a, b) => (a.name > b.name ? a : b));
        const path = `xl/worksheets/sheet${nextSheetNo++}.xml`;
        files.set(path, new TextEncoder().encode(blankFrom(text(tpl.path))));
        const rid = `rId${nextRid++}`;
        rels = rels.replace(/<\/Relationships>\s*$/, `<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${path.slice(3)}"/></Relationships>`);
        ct = ct.replace(/<\/Types>\s*$/, `<Override PartName="/${path}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`);
        // 시트 순서: 이 달보다 앞선 마지막 월 시트 바로 뒤
        const all = [...wb.matchAll(SHEET_RE)];
        let at = all.findIndex((m) => m[0] === tpl.xmlTag);
        for (let i = 0; i < all.length; i++) { const n = attr(all[i][0], 'name'); if (MONTH_RE.test(n) && n.slice(0, 6) < ym && i > at) at = i; }
        const tag = `<sheet name="${ym}" sheetId="${nextSheetId++}" r:id="${rid}"/>`;
        const after = all[at];
        wb = wb.slice(0, after.index + after[0].length) + tag + wb.slice(after.index + after[0].length);
        const pos = at + 1; // 새 시트의 순번 — 뒤쪽 시트를 가리키는 번호는 하나씩 밀림
        wb = wb.replace(/(\blocalSheetId=")(\d+)"/g, (m0, a, n) => a + (+n >= pos ? +n + 1 : +n) + '"')
          .replace(/(<workbookView\b[^>]*\b(?:activeTab|firstSheet)=")(\d+)"/g, (m0, a, n) => a + (+n >= pos ? +n + 1 : +n) + '"');
        sh = { name: ym, xmlTag: tag, path };
        monthSheets.push(sh);
        created = true;
      }
      const res = appendToSheet(text(sh.path), items, sst);
      files.set(sh.path, new TextEncoder().encode(res.xml));
      filterRows[sh.name] = res.lastRow;
      report.push({ name: sh.name, count: items.length, created });
    }

    // 바뀐 시트와, 그 시트를 참조하는 시트(결산 등)는 수식의 저장된 값을 지워 열 때 새로 계산되게 함
    const changed = Object.keys(filterRows);
    const refRe = new RegExp('<f\\b[^>]*>[^<]*(?:' + changed.map((n) => `'?${n.replace(/[~]/g, '\\$&')}'?!`).join('|') + ')');
    for (const s of sheets.concat(monthSheets)) {
      if (!s.path || !files.has(s.path)) continue;
      const xml = text(s.path);
      if (!changed.includes(s.name) && !(changed.length && refRe.test(xml))) continue;
      files.set(s.path, new TextEncoder().encode(xml.replace(/(<c\b[^>]*>)(<f\b[^>]*?(?:\/>|>[\s\S]*?<\/f>))<v>[\s\S]*?<\/v>/g, '$1$2')));
    }
    // 시트 자동 필터 범위(정의된 이름)도 함께 넓힘
    wb = wb.replace(/(<definedName\b[^>]*>'?)([^'!<]+)('?!\$[A-Z]+\$\d+:\$[A-Z]+\$)(\d+)(<\/definedName>)/g,
      (m0, a, name, b, n, c) => a + name + b + (filterRows[unesc(name)] ? Math.max(+n, filterRows[unesc(name)]) : n) + c);
    // 열 때 수식 다시 계산
    if (/<calcPr\b/.test(wb)) wb = wb.replace(/<calcPr\b([^>]*?)(\/?)>/, (m0, a, sl) => `<calcPr${a.replace(/\s+fullCalcOnLoad="[^"]*"/, '')} fullCalcOnLoad="1"${sl}>`);
    else wb = wb.replace(/<\/workbook>\s*$/, '<calcPr fullCalcOnLoad="1"/></workbook>');
    files.delete('xl/calcChain.xml');
    ct = ct.replace(/<Override\b[^>]*PartName="\/xl\/calcChain\.xml"[^>]*?(?:\/>|><\/Override>)/, '');
    rels = rels.replace(/<Relationship\b[^>]*Target="(?:\/xl\/)?calcChain\.xml"[^>]*?(?:\/>|><\/Relationship>)/, '');

    const enc = new TextEncoder();
    files.set('xl/workbook.xml', enc.encode(wb));
    files.set('xl/_rels/workbook.xml.rels', enc.encode(rels));
    files.set('[Content_Types].xml', enc.encode(ct));
    files.set(sstName, enc.encode(sst.xml()));
    const order = ['[Content_Types].xml', ...[...files.keys()].filter((n) => n !== '[Content_Types].xml')];
    const blob = await X.zip(order.map((n) => ({ name: n, data: files.get(n) })));
    return { blob, sheets: report };
  }

  global.OriginalExport = { build };
})(typeof window !== 'undefined' ? window : globalThis);

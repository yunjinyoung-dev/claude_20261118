// 가계부 데이터 저장소 (Vercel Blob, 비공개)
// GET  /api/data  → 저장된 데이터(JSON). If-None-Match 로 바뀌지 않았으면 304
// PUT  /api/data  → 앱에서 엑셀을 읽어 만든 JSON 을 저장 (모든 기기가 같은 데이터를 봄)
// POST /api/data  → 웹에서 입력한 거래 추가·수정·삭제 {op:'add'|'update'|'delete'|'addMany'|'revert', tx|id|txs}
//                   엑셀에서 온 줄도 고치거나 지울 수 있음: 원래 값은 data.xlEdits[id].orig 에 남겨
//                   원본 엑셀로 내보낼 때 그 칸만 바꾸고, 엑셀을 다시 올려도 고친 내용을 유지함
//                   서버의 최신본에 적용하므로 아이폰·아이패드에서 동시에 입력해도 서로 덮어쓰지 않음
// GET/PUT /api/data?original=1 → 마지막으로 올린 원본 엑셀(xlsx) 그대로. 내보낼 때 이 파일에 웹 입력분을 끼워 넣음
// 접근 제한: 비밀번호로 로그인한 쿠키가 있어야 합니다 (_auth.js).
import { get, put } from '@vercel/blob';
import { requireAuth } from './_auth.js';

const PATH = 'budget/data.json';
const ORIGINAL = 'budget/original.xlsx';
const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const MAX = 4 * 1024 * 1024;

const CATS = ['고정', '일반', '외식배달', '우주', '특수', '여행', '미분류', '입금'];
/** 앱이 메모에 적던 안내 문구(예전 버전) 지우기 — 직접 쓴 메모는 그대로 */
const SYS_MEMO = /^(?:예전에 고친 대로|이체·충전\?|본인 계좌 이체\?|사람 이름 이체\?|예전 참고가 갈림\(.*\)|취소된 결제 \(저장 안 함\)|내 계좌 간 이체|지출 아님 \(저장 안 함, 필요하면 체크\)|날짜 확인|금액 확인|겹친 사진에선 .*원으로 읽힘)$/;
const cleanMemo = (m) => String(m ?? '').split(' · ').filter((x) => !SYS_MEMO.test(x.trim())).join(' · ').trim();
function cleanTx(t) {
  if (!t || typeof t !== 'object') return null;
  const date = String(t.date || '');
  const amt = Math.round(Number(t.amt));
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !isFinite(amt) || amt === 0 || Math.abs(amt) > 1e10) return null;
  if (!CATS.includes(t.cat)) return null;
  const str = (v, n) => String(v ?? '').trim().slice(0, n);
  return {
    id: str(t.id, 60) || `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
    sheet: date.slice(0, 4) + date.slice(5, 7),
    month: date.slice(0, 7),
    date, amt,
    desc: str(t.desc, 100),
    tag: str(t.tag, 30),
    cat: t.cat,
    memo: str(cleanMemo(t.memo), 300),
    ...(t.raw ? { raw: str(t.raw, 200) } : {}), // 캡처 원문(다음 캡처 때 표기 학습에 씀)
    order: Number(t.order) || Date.now(),
    src: 'web',
    createdAt: str(t.createdAt, 40) || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
}
const sameRow = (a, b) => a.date === b.date && a.amt === b.amt && (a.desc || '') === (b.desc || '') && (a.cat || '') === (b.cat || '') && (a.memo || '') === (b.memo || '');
async function readCurrent() {
  const r = await get(PATH, { access: 'private', useCache: false });
  if (!r) return { data: null, etag: null };
  return { data: JSON.parse(await new Response(r.stream).text()), etag: r.blob.etag };
}

async function readRaw(req) {
  if (Buffer.isBuffer(req.body)) return req.body;
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX) throw Object.assign(new Error('too large'), { status: 413 });
    chunks.push(c);
  }
  return Buffer.concat(chunks);
}
async function readBody(req) {
  if (typeof req.body === 'string') return req.body;
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return JSON.stringify(req.body);
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX) throw Object.assign(new Error('too large'), { status: 413 });
    chunks.push(c);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!(await requireAuth(req, res))) return;
  try {
    const original = /[?&]original=1\b/.test(req.url || '');
    if (original && req.method === 'GET') {
      const r = await get(ORIGINAL, { access: 'private', useCache: false });
      if (!r) return res.status(404).json({ empty: true });
      const buf = Buffer.from(await new Response(r.stream).arrayBuffer());
      res.setHeader('Content-Type', XLSX);
      return res.status(200).send(buf);
    }
    if (original && req.method === 'PUT') {
      const buf = await readRaw(req);
      if (buf.length < 100 || buf[0] !== 0x50 || buf[1] !== 0x4b) return res.status(400).json({ error: 'not xlsx' });
      await put(ORIGINAL, buf, { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: XLSX });
      return res.status(200).json({ ok: true, size: buf.length });
    }
    if (req.method === 'GET') {
      const inm = req.headers['if-none-match'];
      const r = await get(PATH, { access: 'private', useCache: false, ...(inm ? { ifNoneMatch: inm } : {}) });
      if (!r) return res.status(404).json({ empty: true });
      res.setHeader('ETag', r.blob.etag);
      if (r.statusCode === 304) return res.status(304).end();
      const text = await new Response(r.stream).text();
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.status(200).send(text);
    }
    if (req.method === 'POST') {
      const body = JSON.parse(await readBody(req));
      const { data, etag: prevEtag } = await readCurrent();
      if (!data) return res.status(409).json({ error: 'no data' });
      let tx = null, txs = null;
      if (body.op === 'addMany') {
        if (!Array.isArray(body.txs) || !body.txs.length || body.txs.length > 200) return res.status(400).json({ error: 'invalid txs' });
        txs = body.txs.map((t, i) => cleanTx({ ...t, id: undefined, order: Date.now() + i }));
        if (txs.some((t) => !t)) return res.status(400).json({ error: 'invalid tx', index: txs.findIndex((t) => !t) });
        data.tx.push(...txs);
      } else if (body.op === 'add' || body.op === 'update') {
        tx = cleanTx(body.tx);
        if (!tx) return res.status(400).json({ error: 'invalid tx' });
        const i = data.tx.findIndex((x) => x.id === tx.id);
        if (body.op === 'update') {
          if (i < 0) return res.status(404).json({ error: 'not found' });
          const o = data.tx[i];
          if (o.src !== 'web') { // 엑셀 줄 수정
            const ed = (data.xlEdits ||= {});
            const orig = ed[o.id] ? ed[o.id].orig : { ...o };
            delete orig.edited;
            tx = { ...tx, id: o.id, sheet: o.sheet, order: o.order, src: undefined, createdAt: undefined, edited: true };
            delete tx.src; delete tx.createdAt; delete tx.raw;
            if (sameRow(tx, orig)) { delete ed[o.id]; tx = orig; } // 원래대로 돌아옴
            else ed[o.id] = { orig, now: { ...tx }, at: tx.updatedAt };
          }
          data.tx[i] = tx;
        } else if (i < 0) data.tx.push(tx);
      } else if (body.op === 'delete') {
        const i = data.tx.findIndex((x) => x.id === body.id);
        if (i >= 0) {
          const o = data.tx[i];
          if (o.src !== 'web') {
            const ed = (data.xlEdits ||= {});
            const orig = ed[o.id] ? ed[o.id].orig : { ...o };
            delete orig.edited;
            ed[o.id] = { orig, now: null, at: new Date().toISOString() };
          }
          data.tx.splice(i, 1);
        }
      } else if (body.op === 'revert') { // 엑셀 줄을 원래 값으로
        const ed = data.xlEdits || {};
        const e = ed[body.id];
        if (!e) return res.status(404).json({ error: 'not found' });
        const i = data.tx.findIndex((x) => x.id === body.id);
        if (i >= 0) data.tx[i] = e.orig; else data.tx.push(e.orig);
        data.tx.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : (a.order || 0) - (b.order || 0)));
        delete ed[body.id];
        tx = e.orig;
      } else return res.status(400).json({ error: 'op' });
      for (const t of data.tx) if (t.src === 'web' && t.memo) t.memo = cleanMemo(t.memo);
      data.meta.savedAt = new Date().toISOString();
      const out = await put(PATH, JSON.stringify(data), { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'application/json' });
      return res.status(200).json({ ok: true, tx, txs, prevEtag, etag: out.etag || null, savedAt: data.meta.savedAt });
    }
    if (req.method === 'PUT') {
      const text = await readBody(req);
      const data = JSON.parse(text);
      if (!data || !Array.isArray(data.tx) || !data.tx.length || !data.meta) return res.status(400).json({ error: 'invalid' });
      data.meta.savedAt = new Date().toISOString();
      const body = JSON.stringify(data);
      const out = await put(PATH, body, { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'application/json' });
      return res.status(200).json({ ok: true, savedAt: data.meta.savedAt, etag: out.etag || null, count: data.tx.length });
    }
    res.setHeader('Allow', 'GET, PUT, POST');
    return res.status(405).end();
  } catch (e) {
    console.error(e);
    return res.status(e.status || 500).json({ error: e.status === 413 ? 'too large' : 'server' });
  }
}

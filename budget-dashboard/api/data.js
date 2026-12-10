// 가계부 데이터 저장소 (Vercel Blob, 비공개)
// GET  /api/data  → 저장된 데이터(JSON). If-None-Match 로 바뀌지 않았으면 304
// PUT  /api/data  → 앱에서 엑셀을 읽어 만든 JSON 을 저장 (모든 기기가 같은 데이터를 봄)
// 접근 제한은 Vercel 배포 보호(Vercel 로그인)로 합니다. BUDGET_PASSCODE 가 설정돼 있으면 x-passcode 헤더도 확인합니다.
import { get, put } from '@vercel/blob';
import { readFile } from 'node:fs/promises';

const PATH = 'budget/data.json';
const MAX = 4 * 1024 * 1024;

function passOk(req) {
  const need = process.env.BUDGET_PASSCODE;
  return !need || req.headers['x-passcode'] === need;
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
  if (!passOk(req)) return res.status(401).json({ error: 'passcode' });
  try {
    if (req.method === 'GET') {
      const inm = req.headers['if-none-match'];
      const r = await get(PATH, { access: 'private', useCache: false, ...(inm ? { ifNoneMatch: inm } : {}) });
      if (!r) {
        // 첫 실행: 배포에 함께 넣은 초기 데이터(_seed.json, 저장소에는 커밋하지 않음)가 있으면 저장소로 옮김
        const seed = await readFile(new URL('./_seed.json', import.meta.url), 'utf8').catch(() => null);
        if (!seed) return res.status(404).json({ empty: true });
        const out = await put(PATH, seed, { access: 'private', allowOverwrite: false, addRandomSuffix: false, contentType: 'application/json' })
          .catch(() => null);
        if (out && out.etag) res.setHeader('ETag', out.etag);
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        return res.status(200).send(seed);
      }
      res.setHeader('ETag', r.blob.etag);
      if (r.statusCode === 304) return res.status(304).end();
      const text = await new Response(r.stream).text();
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      return res.status(200).send(text);
    }
    if (req.method === 'PUT' || req.method === 'POST') {
      const text = await readBody(req);
      const data = JSON.parse(text);
      if (!data || !Array.isArray(data.tx) || !data.tx.length || !data.meta) return res.status(400).json({ error: 'invalid' });
      data.meta.savedAt = new Date().toISOString();
      const body = JSON.stringify(data);
      const out = await put(PATH, body, { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'application/json' });
      return res.status(200).json({ ok: true, savedAt: data.meta.savedAt, etag: out.etag || null, count: data.tx.length });
    }
    res.setHeader('Allow', 'GET, PUT');
    return res.status(405).end();
  } catch (e) {
    console.error(e);
    return res.status(e.status || 500).json({ error: e.status === 413 ? 'too large' : 'server' });
  }
}

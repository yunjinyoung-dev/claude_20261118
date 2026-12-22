// GET /api/auth → { state: 'ok' | 'login' | 'setup' },  POST { op: 'login' | 'setup' | 'change' | 'logout', … }
import { authState, handleAuth } from './_auth.js';

async function readBody(req) {
  if (req.body !== undefined) return typeof req.body === 'object' && !Buffer.isBuffer(req.body) ? req.body || {} : JSON.parse(String(req.body) || '{}');
  let s = '';
  for await (const c of req) { s += c; if (s.length > 4096) throw Object.assign(new Error('too large'), { status: 413 }); }
  return JSON.parse(s || '{}');
}
export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  try {
    if (req.method === 'GET') return res.status(200).json({ state: await authState(req, true) });
    if (req.method !== 'POST') { res.setHeader('Allow', 'GET, POST'); return res.status(405).end(); }
    return await handleAuth(req, res, await readBody(req));
  } catch (e) {
    console.error(e);
    return res.status(e.status || 500).json({ error: 'server' });
  }
}

// 비밀번호 잠금 공용 코드 (밑줄로 시작하는 파일은 주소로 열리지 않음)
// - 비밀번호는 scrypt 해시로만 비공개 Blob(budget/auth.json)에 보관. 원문은 어디에도 남기지 않음
// - 로그인하면 HttpOnly 쿠키를 줌. 비밀번호를 바꾸면 secret 도 바뀌어 다른 기기는 모두 다시 로그인
// - 첫 설정·분실 재설정은 환경 변수 BUDGET_SETUP_CODE 로만 가능하고, 코드 하나는 한 번만 쓸 수 있음
import { get, put, head, BlobNotFoundError } from '@vercel/blob';
import { createHmac, createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptP = promisify(scrypt);
const AUTH = 'budget/auth.json', FAIL = 'budget/auth-fail-';
const COOKIE = 'budget_session';
const MAX_FAIL = 5, LOCK_MIN = [10, 60, 360, 1440];

const sha = (s) => createHash('sha256').update(String(s)).digest('hex');
const eq = (a, b) => { const x = Buffer.from(sha(a)), y = Buffer.from(sha(b)); return timingSafeEqual(x, y); };
async function readJson(path) {
  const r = await get(path, { access: 'private', useCache: false });
  return r ? JSON.parse(await new Response(r.stream).text()) : null;
}
const writeJson = (path, o) => put(path, JSON.stringify(o), { access: 'private', allowOverwrite: true, addRandomSuffix: false, contentType: 'application/json' });

let cached = null; // 매 요청마다 저장소를 읽지 않게 잠깐 기억
async function readAuth(fresh) {
  if (!fresh && cached && Date.now() - cached.at < 30000) return cached.v;
  const v = await readJson(AUTH);
  cached = v ? { v, at: Date.now() } : null;
  return v;
}
const token = (a) => createHmac('sha256', a.secret).update('session').digest('base64url');
function cookieOf(req) {
  for (const p of String(req.headers.cookie || '').split(';')) { const i = p.indexOf('='); if (p.slice(0, i).trim() === COOKIE) return p.slice(i + 1).trim(); }
  return '';
}
function giveCookie(res, v, age = 34560000) { res.setHeader('Set-Cookie', `${COOKIE}=${v}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${age}`); }

/** 'ok' | 'login'(비밀번호 필요) | 'setup'(아직 비밀번호를 안 정함) */
export async function authState(req, fresh) {
  const c = cookieOf(req);
  let a = await readAuth(fresh);
  if (a && c && !eq(c, token(a)) && !fresh) a = await readAuth(true); // 방금 비밀번호를 바꾼 경우
  if (!a) return 'setup';
  return c && eq(c, token(a)) ? 'ok' : 'login';
}
/** 통과하면 true, 아니면 401 을 보내고 false */
export async function requireAuth(req, res) {
  let s;
  try { s = await authState(req); } catch (e) { console.error(e); res.status(500).json({ error: 'server' }); return false; } // 확인하지 못하면 열지 않음
  if (s === 'ok') return true;
  res.status(401).json({ error: s, pin: isPin() });
  return false;
}

const isPin = () => !cached || !!cached.v.pin; // 예전에 정한 긴 비밀번호면 false → 글자 입력칸
async function hash(pw, salt) { return (await scryptP(String(pw), salt, 32)).toString('hex'); }
/**
 * 시도 횟수 제한. 4자리는 1만 가지뿐이라 5번 틀릴 때마다 10분 → 1시간 → 6시간 → 24시간씩 잠금 (하루 몇 번밖에 못 해 봄).
 * 확인하기 '전에' 횟수를 먼저 적고, 동시에 여러 번 보내도 한 번씩만 통과하도록 ETag 가 맞을 때만 씀.
 * 로그인과 설정 코드는 따로 세어, 로그인이 잠겨도 설정 코드로 되찾을 수 있음.
 */
async function guarded(kind, check) {
  const path = FAIL + kind + '.json';
  let f = null;
  for (let i = 0; i < 4 && !f; i++) {
    if (i) await new Promise((r) => setTimeout(r, 100 * i + Math.random() * 200));
    const h = await head(path).catch((e) => { if (e instanceof BlobNotFoundError) return null; throw e; });
    const cur = (h && (await readJson(path))) || { n: 0, level: 0, until: 0 };
    if (cur.until > Date.now()) return { status: 429, body: { error: 'locked', minutes: Math.ceil((cur.until - Date.now()) / 60000) } };
    const next = { ...cur, n: cur.n + 1, until: 0 };
    if (next.n >= MAX_FAIL) { next.until = Date.now() + LOCK_MIN[Math.min(next.level, LOCK_MIN.length - 1)] * 60000; next.level++; next.n = 0; }
    try {
      await put(path, JSON.stringify(next), { access: 'private', addRandomSuffix: false, contentType: 'application/json', ...(h ? { allowOverwrite: true, ifMatch: h.etag } : { allowOverwrite: false }) });
      f = next;
    } catch (e) { console.warn('시도 기록 충돌', e.name); }
  }
  if (!f) return { status: 429, body: { error: 'busy' } };
  if (await check()) { await writeJson(path, { n: 0, level: 0, until: 0 }); return null; }
  return f.until ? { status: 429, body: { error: 'locked', minutes: Math.ceil((f.until - Date.now()) / 60000) } } : { status: 403, body: { error: 'wrong', left: MAX_FAIL - f.n } };
}
const goodPw = (p) => typeof p === 'string' && /^\d{4}$/.test(p); // 숫자 4자리
async function setPassword(res, pw, usedCode) {
  const salt = randomBytes(16).toString('hex');
  const a = { salt, hash: await hash(pw, salt), secret: randomBytes(32).toString('hex'), usedCode, pin: true, at: new Date().toISOString() };
  await writeJson(AUTH, a);
  cached = { v: a, at: Date.now() };
  giveCookie(res, token(a));
  return res.status(200).json({ ok: true });
}

export async function handleAuth(req, res, body) {
  if (body.op === 'logout') { giveCookie(res, '', 0); return res.status(200).json({ ok: true }); }
  const a = await readAuth(true);
  if (body.op === 'login') {
    if (!a) return res.status(401).json({ error: 'setup' });
    const bad = await guarded('login', async () => eq(await hash(body.password || '', a.salt), a.hash));
    if (bad) return res.status(bad.status).json(bad.body);
    giveCookie(res, token(a));
    return res.status(200).json({ ok: true });
  }
  if (body.op === 'change') {
    if (!a || (await authState(req)) !== 'ok') return res.status(401).json({ error: a ? 'login' : 'setup' });
    if (!goodPw(body.next)) return res.status(400).json({ error: 'short' });
    const bad = await guarded('login', async () => eq(await hash(body.password || '', a.salt), a.hash));
    if (bad) return res.status(bad.status).json(bad.body);
    return setPassword(res, body.next, a.usedCode);
  }
  if (body.op === 'setup') {
    const code = process.env.BUDGET_SETUP_CODE || '';
    if (!code || (a && a.usedCode === sha(code))) return res.status(403).json({ error: 'used' });
    if (!goodPw(body.password)) return res.status(400).json({ error: 'short' });
    const bad = await guarded('setup', async () => eq(String(body.code || '').toUpperCase().replace(/[^A-Z0-9]/g, ''), code.replace(/[^A-Z0-9]/g, '')));
    if (bad) return res.status(bad.status).json(bad.body);
    return setPassword(res, body.password, sha(code));
  }
  return res.status(400).json({ error: 'op' });
}

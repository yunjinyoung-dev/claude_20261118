// 캡처(카드·은행 알림, 거래내역 화면, 영수증)를 읽어 가계부 내역으로 정리
// POST /api/scan  {images: [{data: base64, type: 'image/jpeg'|'image/png'|'image/webp'}]}
// → {transactions: [{date, amount, desc, tag, memo, raw}], note}
// Claude(Anthropic API)로 읽습니다. Vercel 환경 변수 ANTHROPIC_API_KEY 가 필요합니다.
// 사유·참고는 지금까지의 가계부(서버에 저장된 데이터)에서 자주 쓴 표기를 따르게 합니다.
import Anthropic from '@anthropic-ai/sdk';
import { get } from '@vercel/blob';

const PATH = 'budget/data.json';
const MAX = 4 * 1024 * 1024;
const TAGS = ['', '고정', '특수', '외식배달', '우주', '여행', '입금'];
const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['transactions', 'note'],
  properties: {
    transactions: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['date', 'amount', 'desc', 'tag', 'memo', 'raw'],
        properties: {
          date: { type: 'string', format: 'date', description: 'YYYY-MM-DD' },
          amount: { type: 'integer', description: '원 단위. 지출·입금 모두 양수, 결제 취소·환불은 음수' },
          desc: { type: 'string', description: '가계부 사유' },
          tag: { type: 'string', enum: TAGS, description: '가계부 참고' },
          memo: { type: 'string' },
          raw: { type: 'string', description: '캡처에 적힌 가맹점·내용 원문' },
        },
      },
    },
    note: { type: 'string' },
  },
};

async function readJson(req) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) return req.body;
  if (typeof req.body === 'string') return JSON.parse(req.body);
  const chunks = [];
  let size = 0;
  for await (const c of req) {
    size += c.length;
    if (size > MAX) throw Object.assign(new Error('too large'), { status: 413 });
    chunks.push(c);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

/** 지금까지의 가계부에서 사유별로 많이 쓴 참고·최근 금액을 뽑아 모델에게 알려 줌 */
async function vocabulary() {
  const r = await get(PATH, { access: 'private', useCache: false }).catch(() => null);
  if (!r) return '';
  const data = JSON.parse(await new Response(r.stream).text());
  const m = new Map();
  for (const t of data.tx || []) {
    const d = String(t.desc || '').trim();
    if (!d) continue;
    let e = m.get(d);
    if (!e) m.set(d, (e = { n: 0, tags: {}, amt: 0, date: '' }));
    e.n++;
    const tag = t.cat === '일반' ? '' : t.cat;
    e.tags[tag] = (e.tags[tag] || 0) + 1;
    if (t.date >= e.date) { e.date = t.date; e.amt = t.amt; }
  }
  return [...m.entries()]
    .filter(([, e]) => e.n >= 2 || e.date >= '2026-01-01')
    .sort((a, b) => b[1].n - a[1].n)
    .slice(0, 300)
    .map(([d, e]) => {
      const tag = Object.entries(e.tags).sort((a, b) => b[1] - a[1])[0][0];
      return `${d} | ${tag || '(없음)'} | ${e.n}회 | ${e.amt}`;
    })
    .join('\n');
}

function system(today, vocab) {
  return `너는 한 가정의 가계부 정리를 돕는다. 사용자가 올린 캡처(카드 결제 알림, 은행·카드 앱 거래내역, 영수증, 문자 등)에서 거래를 뽑아 이 가계부 형식으로 정리한다.

가계부 형식
- date: YYYY-MM-DD. 캡처에 연도가 없으면 오늘(${today})과 같거나 그 이전인 가장 가까운 날짜로 본다. 날짜가 전혀 없으면 오늘.
- amount: 원 단위 정수. 지출과 입금 모두 양수로 적는다. 승인 취소·환불은 원래 거래 사유 그대로 음수로 적는다.
- desc(사유): 짧은 이름. 아래 '자주 쓴 사유'에 같은 가맹점이나 같은 뜻의 항목이 있으면 그 표기를 그대로 쓴다(예: '쿠팡(주)', '쿠팡이츠 아닌 쿠팡 결제' → '쿠팡'). 없으면 가맹점명을 짧게 정리한다(㈜·주식회사, 지점명, 결제대행 접두어 제거).
- tag(참고): '' (일반 지출), '고정', '특수', '외식배달', '우주', '여행', '입금' 중 하나.
  · 같은 사유가 목록에 있으면 그 사유에 주로 쓴 참고를 따른다.
  · 목록에 없으면: 식당·카페·술집·배달앱 → '외식배달', 들어온 돈(급여, 받은 이체, 환급, 캐시백 입금) → '입금', 그 외 → ''.
  · '고정', '특수', '우주', '여행'은 목록에 근거가 있을 때만 쓴다.
- memo: 할부 개월, 해외 결제 통화처럼 나중에 참고할 짧은 정보만. 없으면 ''.
- raw: 캡처에 적힌 가맹점·내용 원문.

주의
- 잔액, 누적 사용액, 한도, 포인트, 결제 예정 금액처럼 거래가 아닌 숫자는 넣지 않는다.
- 같은 거래가 두 번 보이면(알림과 목록, 또는 이어 붙인 캡처의 겹친 부분) 한 번만 넣는다.
- 여러 장은 한 화면을 위에서부터 나눠 찍은 것일 수 있다.
- 읽을 수 있는 거래가 없으면 transactions 는 빈 배열로 두고 note 에 이유를 적는다.
- note: 사용자에게 보여 줄 한 줄(애매했던 점, 확인이 필요한 점). 없으면 ''.

자주 쓴 사유 (사유 | 주로 쓴 참고 | 횟수 | 최근 금액)
${vocab || '(아직 없음)'}`;
}

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') { res.setHeader('Allow', 'POST'); return res.status(405).end(); }
  if (process.env.BUDGET_PASSCODE && req.headers['x-passcode'] !== process.env.BUDGET_PASSCODE) return res.status(401).json({ error: 'passcode' });
  if (!process.env.ANTHROPIC_API_KEY) return res.status(503).json({ error: 'no-key', message: 'Vercel 환경 변수에 ANTHROPIC_API_KEY 가 없어요' });
  try {
    const body = await readJson(req);
    const images = Array.isArray(body.images) ? body.images : [];
    if (!images.length || images.length > 10) return res.status(400).json({ error: 'images', message: '사진은 1~10장까지 올릴 수 있어요' });
    for (const im of images) {
      if (!TYPES.includes(im.type) || typeof im.data !== 'string' || im.data.length > 2_500_000) return res.status(400).json({ error: 'image', message: '사진 형식을 읽을 수 없어요' });
    }
    const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10); // 한국 시간
    const vocab = await vocabulary();

    const client = new Anthropic();
    const msg = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default', // 안전 분류기가 거절하면 서버에서 다른 모델로 이어서 처리
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      system: system(today, vocab),
      messages: [{
        role: 'user',
        content: [
          ...images.map((im) => ({ type: 'image', source: { type: 'base64', media_type: im.type, data: im.data } })),
          { type: 'text', text: images.length > 1 ? `캡처 ${images.length}장입니다. 거래를 가계부 형식으로 정리해 주세요.` : '이 캡처의 거래를 가계부 형식으로 정리해 주세요.' },
        ],
      }],
    });

    if (msg.stop_reason === 'refusal') return res.status(422).json({ error: 'refusal', message: '이 사진은 읽지 못했어요. 다른 캡처로 시도해 주세요.' });
    if (msg.stop_reason === 'max_tokens') return res.status(422).json({ error: 'too-long', message: '거래가 너무 많아요. 캡처를 나눠서 올려 주세요.' });
    const text = msg.content.filter((b) => b.type === 'text').map((b) => b.text).join('');
    let out;
    try { out = JSON.parse(text); } catch (e) { return res.status(502).json({ error: 'parse', message: '결과를 읽지 못했어요. 다시 시도해 주세요.' }); }

    const str = (v, n) => String(v ?? '').trim().slice(0, n);
    const transactions = (Array.isArray(out.transactions) ? out.transactions : [])
      .map((t) => ({
        date: /^\d{4}-\d{2}-\d{2}$/.test(t.date) ? t.date : today,
        amount: Math.round(Number(t.amount)),
        desc: str(t.desc, 100),
        tag: TAGS.includes(t.tag) ? t.tag : '',
        memo: str(t.memo, 300),
        raw: str(t.raw, 200),
      }))
      .filter((t) => isFinite(t.amount) && t.amount !== 0)
      .slice(0, 200);
    return res.status(200).json({ transactions, note: str(out.note, 300), model: msg.model });
  } catch (e) {
    console.error(e);
    if (e.status === 413) return res.status(413).json({ error: 'too large', message: '사진이 너무 커요' });
    if (e instanceof Anthropic.AuthenticationError) return res.status(503).json({ error: 'bad-key', message: 'ANTHROPIC_API_KEY 가 올바르지 않아요' });
    if (e instanceof Anthropic.RateLimitError) return res.status(429).json({ error: 'rate', message: '요청이 많아요. 잠시 뒤 다시 시도해 주세요.' });
    if (e instanceof Anthropic.APIError) return res.status(502).json({ error: 'api', message: `AI 서버 오류 (${e.status ?? '연결'})` });
    return res.status(500).json({ error: 'server', message: '서버 오류' });
  }
}

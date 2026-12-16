// 캡처(카드·은행 알림, 거래내역 화면, 영수증)를 읽어 가계부 내역으로 정리
// POST /api/scan  {images: [{data: base64, type: 'image/jpeg'|'image/png'|'image/webp'}]}
// → {transactions: [{date, amount, desc, tag, memo, raw}], note}
// Claude(Anthropic API)로 읽습니다. Vercel 환경 변수 ANTHROPIC_API_KEY 가 필요합니다.
// 여러 해 가계부에서 뽑은 패턴(사유별 참고 비율·보통 금액·매달 반복·예전 캡처 원문)을 함께 보내
// 이 집 표기와 분류를 따르게 하고, 애매한 것은 '미분류'로 둡니다.
import Anthropic from '@anthropic-ai/sdk';
import { get } from '@vercel/blob';

const PATH = 'budget/data.json';
const MAX = 4 * 1024 * 1024;
const TAGS = ['', '고정', '특수', '외식배달', '우주', '여행', '미분류', '입금'];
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
          tag: { type: 'string', enum: TAGS, description: "가계부 참고. 분류가 애매하면 '미분류'" },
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

/** 지금까지의 가계부(여러 해)에서 패턴을 뽑아 모델에게 알려 줌 */
async function patterns() {
  const r = await get(PATH, { access: 'private', useCache: false }).catch(() => null);
  if (!r) return { vocab: '', recurring: '', learned: '' };
  const data = JSON.parse(await new Response(r.stream).text());
  const tx = data.tx || [];
  const tagOf = (t) => (t.cat === '일반' ? '' : t.cat);
  const lastMonth = tx.reduce((m, t) => (t.month > m ? t.month : m), '');
  const monthsAgo = (m) => { const [y1, m1] = lastMonth.split('-').map(Number), [y0, m0] = m.split('-').map(Number); return (y1 - y0) * 12 + m1 - m0; };
  const median = (a) => { const b = a.slice().sort((x, y) => x - y); return b[Math.floor(b.length / 2)]; };
  const man = (v) => (Math.abs(v) >= 10000 ? `${Math.round(v / 1000) / 10}만` : `${v.toLocaleString('ko-KR')}`);

  // 사유별: 횟수, 쓴 달 수, 참고 비율, 보통 금액·범위, 최근 날짜
  const m = new Map();
  for (const t of tx) {
    const d = String(t.desc || '').trim();
    if (!d) continue;
    let e = m.get(d);
    if (!e) m.set(d, (e = { n: 0, tags: {}, amts: [], months: new Set(), days: [], last: '' }));
    e.n++;
    e.tags[tagOf(t)] = (e.tags[tagOf(t)] || 0) + 1;
    e.amts.push(t.amt);
    e.months.add(t.month);
    e.days.push(+t.date.slice(8, 10));
    if (t.date > e.last) e.last = t.date;
  }
  const rows = [...m.entries()].filter(([, e]) => e.n >= 2 || e.last >= '2026-01-01')
    .sort((a, b) => b[1].n - a[1].n).slice(0, 350);
  const vocab = rows.map(([d, e]) => {
    const tags = Object.entries(e.tags).sort((a, b) => b[1] - a[1]).slice(0, 2)
      .map(([k, v]) => `${k || '없음'} ${Math.round((v / e.n) * 100)}%`).join(', ');
    const lo = Math.min(...e.amts), hi = Math.max(...e.amts);
    return `${d} | ${tags} | ${e.n}회·${e.months.size}개월 | 보통 ${man(median(e.amts))}${lo !== hi ? ` (${man(lo)}~${man(hi)})` : ''} | 최근 ${e.last}`;
  }).join('\n');

  // 매달 반복: 최근 12개월 중 6개월 이상 나온 사유 (날짜·금액이 비슷하면 '고정' 후보)
  // (한 달에 한 번꼴인 것만: 쿠팡처럼 자주 쓰는 사유는 제외)
  const recentN = (d) => tx.filter((t) => t.desc && t.desc.trim() === d && monthsAgo(t.month) < 12).length;
  const recurring = rows.filter(([d, e]) => { const k = [...e.months].filter((mm) => monthsAgo(mm) < 12).length; return k >= 6 && recentN(d) <= k * 1.3; })
    .slice(0, 60)
    .map(([d, e]) => `${d} | 매달 ${median(e.days)}일쯤 | ${man(median(e.amts))} | ${Object.entries(e.tags).sort((a, b) => b[1] - a[1])[0][0] || '없음'}`)
    .join('\n');

  // 예전 캡처에서 사용자가 확정한 '원문 → 사유·참고'
  const seen = new Set();
  const learned = tx.filter((t) => t.src === 'web' && t.raw).reverse()
    .filter((t) => (seen.has(t.raw) ? false : seen.add(t.raw)))
    .slice(0, 150)
    .map((t) => `${t.raw} → ${t.desc} | ${tagOf(t) || '없음'}`).join('\n');
  return { vocab, recurring, learned };
}

function system(today, p) {
  return `너는 한 가정의 가계부 정리를 돕는다. 사용자가 올린 캡처(주로 토스 거래내역 화면, 그 밖에 카드 결제 알림, 은행·카드 앱 화면, 영수증, 문자)에서 거래를 뽑아 이 집 가계부 형식으로 정리한다.
이 가계부는 여러 해 동안 써 온 것이다. 아래 '패턴'을 근거로 이 집이 실제로 쓰는 표기와 분류를 따른다.

가계부 형식 (엑셀 월 시트의 B~F열)
- date(B 기준일자): YYYY-MM-DD. 캡처에 연도가 없으면 오늘(${today})과 같거나 그 이전인 가장 가까운 날짜로 본다. 날짜가 전혀 없으면 오늘.
- amount(C 금액): 원 단위 정수. 지출과 입금 모두 양수로 적는다. 승인 취소·환불은 원래 거래 사유 그대로 음수로 적는다.
- desc(D 사유): 짧은 이름. 패턴 목록이나 '예전 캡처 원문'에 같은 가맹점·같은 뜻의 항목이 있으면 그 표기를 그대로 쓴다(예: '쿠팡(주)' → '쿠팡'). 없으면 가맹점명을 짧게 정리한다(㈜·주식회사, 지점명, 결제대행 접두어 제거).
- tag(E 참고): '' (일반 지출), '고정', '특수', '외식배달', '우주', '여행', '미분류', '입금' 중 하나.
  · 같은 사유가 목록에 있고 한 참고가 대부분(70% 이상)이면 그 참고를 쓴다.
  · 목록에 없어도 성격이 분명하면: 식당·카페·술집·배달앱·편의점 → '외식배달', 들어온 돈(급여, 받은 이체, 환급, 캐시백) → '입금', 마트·온라인쇼핑·생활용품처럼 이 집이 참고 없이 적는 생활비 → ''.
  · '매달 반복'에 있는 사유가 비슷한 날짜·금액으로 나오면 그 사유의 참고(대개 '고정')를 쓴다.
  · 분류하기 어려우면 반드시 '미분류'로 둔다. 예: 처음 보는 가맹점인데 업종을 알 수 없음, 사람 이름으로 보낸 이체, 목록에서 참고가 여러 가지로 갈리는 사유, 본인 계좌끼리 옮긴 돈(저축·적금·다른 통장으로 이체), 카드대금 출금. 억지로 맞추지 않는다.
- memo(F 메모): 할부 개월, 해외 결제 통화, '본인 계좌 이체'처럼 나중에 확인할 짧은 정보만. 없으면 ''.
- raw: 캡처에 적힌 가맹점·내용 원문 그대로.

토스 화면 읽는 법
- 날짜 머리글(예: '12월 14일 일요일') 아래 줄들이 그날 거래다. 줄마다 이름, 시각, 금액, 그 아래 잔액이 있다.
- 금액 앞 '-' 는 나간 돈(지출), '+' 는 들어온 돈('입금')이다. 아래 작은 글씨 잔액은 거래가 아니다.
- 이름이 '토스페이 ○○', '네이버페이 ○○' 처럼 결제수단이 붙어 있으면 실제 가맹점(○○)으로 사유를 정한다.

주의
- 잔액, 누적 사용액, 한도, 포인트, 결제 예정 금액처럼 거래가 아닌 숫자는 넣지 않는다.
- 같은 거래가 두 번 보이면(알림과 목록, 또는 이어 붙인 캡처의 겹친 부분) 한 번만 넣는다.
- 여러 장은 한 화면을 위에서부터 나눠 찍은 것일 수 있다.
- 읽을 수 있는 거래가 없으면 transactions 는 빈 배열로 두고 note 에 이유를 적는다.
- note: 사용자에게 보여 줄 한국어 한두 문장(미분류로 둔 이유, 확인이 필요한 점). 없으면 ''.

패턴 1. 자주 쓴 사유 (사유 | 참고 비율 | 횟수·쓴 달 수 | 보통 금액 (범위) | 최근)
${p.vocab || '(아직 없음)'}

패턴 2. 매달 반복 (최근 12개월 중 6개월 이상) (사유 | 날짜 | 금액 | 참고)
${p.recurring || '(없음)'}

패턴 3. 예전 캡처 원문 → 사용자가 확정한 사유 | 참고
${p.learned || '(아직 없음)'}`;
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
    const pat = await patterns();

    const client = new Anthropic();
    const msg = await client.beta.messages.create({
      model: 'claude-opus-5-5',
      max_tokens: 16000,
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default', // 안전 분류기가 거절하면 서버에서 다른 모델로 이어서 처리
      output_config: { effort: 'medium', format: { type: 'json_schema', schema: SCHEMA } },
      // 패턴이 긴 시스템 프롬프트는 캐시해서, 연달아 올릴 때 더 싸고 빠르게
      system: [{ type: 'text', text: system(today, pat), cache_control: { type: 'ephemeral' } }],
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

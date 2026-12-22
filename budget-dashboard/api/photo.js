// GET /api/photo → 제목 옆 사진. 로그인한 기기에만 내줌.
// 공개 저장소에 사진이 올라가지 않게 환경 변수 BUDGET_PHOTO(webp 를 base64 로)에 보관
import { requireAuth } from './_auth.js';

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (!(await requireAuth(req, res))) return;
  const b = process.env.BUDGET_PHOTO;
  if (!b) return res.status(404).json({ empty: true });
  res.setHeader('Content-Type', 'image/webp');
  return res.status(200).send(Buffer.from(b, 'base64'));
}

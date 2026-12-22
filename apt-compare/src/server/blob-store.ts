import "server-only";
import { get, put } from "@vercel/blob";

/**
 * Vercel Blob(비공개 저장소)에 JSON 보관.
 * 배포·서버 인스턴스가 바뀌어도 남아서, 오래 걸리는 계산 결과를 다시 받지 않아도 된다.
 * BLOB_READ_WRITE_TOKEN이 없으면(로컬 등) 아무것도 하지 않는다.
 */
export const blobEnabled = () => Boolean(process.env.BLOB_READ_WRITE_TOKEN);

export async function readJson<T>(path: string): Promise<T | null> {
  if (!blobEnabled()) return null;
  try {
    const res = await get(path, { access: "private", useCache: false });
    if (!res || res.statusCode !== 200) return null;
    return JSON.parse(await new Response(res.stream).text()) as T;
  } catch (e) {
    console.warn("[blob] read failed", path, (e as Error).message);
    return null;
  }
}

export async function writeJson(path: string, data: unknown): Promise<void> {
  if (!blobEnabled()) return;
  try {
    await put(path, JSON.stringify(data), {
      access: "private",
      addRandomSuffix: false,
      allowOverwrite: true,
      contentType: "application/json",
      cacheControlMaxAge: 60,
    });
  } catch (e) {
    console.warn("[blob] write failed", path, (e as Error).message);
  }
}

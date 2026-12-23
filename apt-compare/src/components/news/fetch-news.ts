import type { NewsDigest } from "@/domain/types";

const wait = (ms: number, signal: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal.addEventListener("abort", () => (clearTimeout(t), resolve()), { once: true });
  });

/** 뉴스를 받아 onData로 넘긴다. 저장해 둔 기사면 먼저 보여 주고, 서버가 새로 모은 뒤 한 번 더 받는다 */
export async function fetchNews(params: URLSearchParams, signal: AbortSignal, onData: (d: NewsDigest) => void) {
  const load = async () => (await (await fetch(`/api/news?${params}`, { signal })).json()) as NewsDigest;
  const first = await load();
  onData(first);
  if (!first.stale) return;
  await wait(12_000, signal);
  if (signal.aborted) return;
  const next = await load().catch(() => null);
  if (next?.status === "ok" && next.fetchedAt !== first.fetchedAt) onData(next);
}

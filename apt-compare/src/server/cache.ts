import "server-only";
import { addMonths, recentMonths } from "@/domain/dates";
import type { YearMonth } from "@/domain/types";

/**
 * 실거래 월별 캐시 정책.
 * 신고기한이 계약 후 30일이라 이번 달·지난달 데이터는 계속 늘어난다 → 6시간.
 * 그보다 이전 달은 사실상 확정 → 7일. (해제 신고 반영 정도만 늦어짐)
 */
export function ttlSecondsFor(ym: YearMonth, now: Date = new Date()): number {
  const current = recentMonths(1, now)[0];
  return ym >= addMonths(current, -1) ? 6 * 3600 : 7 * 24 * 3600;
}

type Entry<T> = { value: T; expires: number };
const store = new Map<string, Entry<unknown>>();
const inflight = new Map<string, Promise<unknown>>();
const MAX_ENTRIES = 3000;

/**
 * 프로세스 메모리 캐시 + 동시 요청 합치기.
 * Next의 fetch 캐시(revalidate)도 함께 쓰지만, 응답이 2MB를 넘으면 Next가 캐시하지 않으므로
 * 파싱된 결과를 여기에도 보관한다. 실패는 캐시하지 않는다.
 */
export async function cached<T>(key: string, ttlSeconds: number, load: () => Promise<T>): Promise<T> {
  const hit = store.get(key);
  if (hit && hit.expires > Date.now()) return hit.value as T;
  const running = inflight.get(key);
  if (running) return running as Promise<T>;

  const p = load()
    .then((value) => {
      if (store.size >= MAX_ENTRIES) store.delete(store.keys().next().value!);
      store.set(key, { value, expires: Date.now() + ttlSeconds * 1000 });
      return value;
    })
    .finally(() => inflight.delete(key));
  inflight.set(key, p);
  return p;
}

export function evict(key: string) {
  store.delete(key);
}

/** 외부 API 동시 호출 수 제한 (공공데이터 서버 부하·트래픽 보호) */
export function createLimiter(concurrency: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  const next = () => {
    if (active >= concurrency) return;
    const run = queue.shift();
    if (run) {
      active++;
      run();
    }
  };
  return function limit<T>(fn: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      queue.push(() =>
        fn()
          .then(resolve, reject)
          .finally(() => {
            active--;
            next();
          }),
      );
      next();
    });
  };
}

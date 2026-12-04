"use client";
import { useCallback, useSyncExternalStore } from "react";

/**
 * localStorage 기반 작은 저장소. 같은 탭(커스텀 이벤트)·다른 탭(storage 이벤트) 변경을 모두 구독한다.
 * 서버 렌더링 중에는 fallback 값을 돌려준다.
 */
const EVENT = "apt-local-change";
const snapshots = new Map<string, { raw: string | null; value: unknown }>();

export function readLocal<T>(key: string, fallback: T): T {
  if (typeof window === "undefined") return fallback;
  const raw = window.localStorage.getItem(key);
  const prev = snapshots.get(key);
  if (prev && prev.raw === raw) return prev.value as T; // 같은 참조 유지 (useSyncExternalStore 요구사항)
  let value: T = fallback;
  try {
    value = raw == null ? fallback : (JSON.parse(raw) as T);
  } catch {
    value = fallback;
  }
  snapshots.set(key, { raw, value });
  return value;
}

export function writeLocal<T>(key: string, value: T) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* 저장 공간 부족 / 사파리 개인정보 보호 모드 */
  }
  window.dispatchEvent(new CustomEvent(EVENT, { detail: key }));
}

function subscribe(cb: () => void) {
  window.addEventListener(EVENT, cb);
  window.addEventListener("storage", cb);
  return () => {
    window.removeEventListener(EVENT, cb);
    window.removeEventListener("storage", cb);
  };
}

export function useLocal<T>(key: string, fallback: T): [T, (updater: (prev: T) => T) => void] {
  const value = useSyncExternalStore(
    subscribe,
    () => readLocal(key, fallback),
    () => fallback,
  );
  const update = useCallback(
    (updater: (prev: T) => T) => writeLocal(key, updater(readLocal(key, fallback))),
    [key, fallback],
  );
  return [value, update];
}

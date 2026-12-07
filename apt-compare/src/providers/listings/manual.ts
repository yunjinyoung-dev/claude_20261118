"use client";
import { useMemo } from "react";
import type { ComplexId, Listing } from "@/domain/types";
import { readLocal, useLocal, writeLocal } from "@/store/local";
import type { ListingProvider } from "./types";

const KEY = "apt:listings:v1";
const EMPTY: Listing[] = [];

/**
 * 사용자가 직접 입력한 매물 호가. 브라우저(localStorage)에만 저장되고 서버로 보내지 않는다.
 * 다른 합법적 소스가 생기면 같은 ListingProvider 인터페이스로 교체.
 */
export class ManualListingProvider implements ListingProvider {
  readonly name = "manual";
  readonly editable = true;

  private all = () => readLocal<Listing[]>(KEY, EMPTY);

  async list(complexId: ComplexId, areaKey?: number) {
    return this.all().filter((l) => l.complexId === complexId && (areaKey == null || l.areaKey === areaKey));
  }

  async add(listing: Omit<Listing, "id">) {
    const item: Listing = { ...listing, id: crypto.randomUUID() };
    writeLocal(KEY, [...this.all(), item]);
    return item;
  }

  /** 붙여넣기로 가져온 매물 여러 건 저장. replaceSource면 그 단지의 같은 출처 매물을 먼저 지운다 */
  async addMany(listings: Omit<Listing, "id">[], replace?: { complexId: ComplexId; source: string }) {
    const kept = replace ? this.all().filter((l) => !(l.complexId === replace.complexId && l.source === replace.source)) : this.all();
    const items = listings.map((l) => ({ ...l, id: crypto.randomUUID() }));
    writeLocal(KEY, [...kept, ...items]);
    return items;
  }

  async update(id: string, patch: Partial<Omit<Listing, "id" | "complexId">>) {
    const next = this.all().map((l) => (l.id === id ? { ...l, ...patch } : l));
    writeLocal(KEY, next);
    return next.find((l) => l.id === id)!;
  }

  async remove(id: string) {
    writeLocal(KEY, this.all().filter((l) => l.id !== id));
  }
}

export const manualListingProvider = new ManualListingProvider();

/** 화면용: 해당 단지의 호가 목록을 구독 (입력·삭제 즉시 반영) */
export function useManualListings(complexId: ComplexId): Listing[] {
  const [all] = useLocal<Listing[]>(KEY, EMPTY);
  return useMemo(() => all.filter((l) => l.complexId === complexId), [all, complexId]);
}

/** 화면용: 모든 단지의 직접 입력 호가 (비교 표) */
export function useAllManualListings(): Listing[] {
  return useLocal<Listing[]>(KEY, EMPTY)[0];
}

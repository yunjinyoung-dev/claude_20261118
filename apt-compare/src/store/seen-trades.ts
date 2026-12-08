"use client";
import { useCallback } from "react";
import type { SeenRecord } from "@/domain/seen-trades";
import { useLocal } from "./local";

const KEY = "apt:seen-trades:v1";
const EMPTY: Record<string, SeenRecord> = {};

export function useSeenTrades() {
  const [all, update] = useLocal<Record<string, SeenRecord>>(KEY, EMPTY);
  const mark = useCallback((id: string, rec: SeenRecord) => update((prev) => ({ ...prev, [id]: rec })), [update]);
  return { all, mark };
}

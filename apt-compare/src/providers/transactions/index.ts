import "server-only";
import { serverEnv } from "@/server/env";
import { MolitTransactionProvider } from "./molit";
import { SampleTransactionProvider } from "./sample";
import type { TransactionProvider } from "./types";

let instance: TransactionProvider | undefined;

/** 키가 있으면 공공데이터, 없거나 USE_SAMPLE_DATA=1이면 예시 데이터 */
export function getTransactionProvider(): TransactionProvider {
  if (instance) return instance;
  const key = serverEnv.dataGoKrKey();
  instance =
    key && process.env.USE_SAMPLE_DATA !== "1"
      ? new MolitTransactionProvider(key)
      : new SampleTransactionProvider();
  return instance;
}

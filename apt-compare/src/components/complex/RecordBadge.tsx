import { formatManwon } from "@/domain/format";
import { RECORD_FORMULA, type RecordInfo } from "@/domain/metrics/neighborhood";

/** 최근 거래가 신고가/신저가면 작은 배지 */
export function RecordBadge({ record, short = false }: { record: RecordInfo | null | undefined; short?: boolean }) {
  if (!record) return null;
  const years = Math.max(1, Math.round((Date.parse(record.latest.date) - Date.parse(record.since)) / (365.25 * 86400_000)));
  const high = record.kind === "high";
  return (
    <span
      title={`${years}년 내 ${high ? "최고" : "최저"}가. 이전 ${high ? "최고" : "최저"} ${formatManwon(record.previous)} (${record.previousDate}). ${RECORD_FORMULA}`}
      className={`inline-block rounded px-1.5 py-0.5 align-middle text-[11px] font-semibold ${high ? "bg-rose-100 text-rose-700" : "bg-blue-100 text-blue-700"}`}
    >
      {short ? (high ? "신고가" : "신저가") : `${years}년 내 ${high ? "신고가" : "신저가"}`}
    </span>
  );
}

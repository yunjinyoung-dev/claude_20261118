import { validTrades, yearOverYear } from "@/domain/aggregate";
import { addMonths, ymOf } from "@/domain/dates";
import { askingGap, jeonseInfo, peakInfo, pyeongPriceMedian } from "@/domain/metrics/insights";
import type { TableColumn } from "./CompareTable";
import { priceHeat, type Overheat, type PeriodChange } from "@/domain/metrics/overheat";

export interface ColumnMetrics {
  id: string;
  name: string;
  color: string;
  pyeongPrice: number | null;
  age: number | null;
  /** 단지 전체 최근 12개월 매매 건수 */
  volume12: number | null;
  households: number | null;
  yoy: number | null;
  recovery: number | null;
  jeonseRatio: number | null;
  askingGap: number | null;
  changes: PeriodChange[];
  overheat: Overheat | null;
}

/** 비교 표·레이더·문장에서 같이 쓰는 단지별 지표 */
export function columnMetrics(c: TableColumn): ColumnMetrics | null {
  if (c.state?.status !== "ok") return null;
  const d = c.state.data;
  const current = d.months[d.months.length - 1];
  const areaKey = c.area?.key;
  return {
    id: c.id,
    name: d.complex.name,
    color: c.color,
    pyeongPrice: pyeongPriceMedian(d.trades, areaKey, current),
    age: d.complex.buildYear ? new Date().getFullYear() - d.complex.buildYear : null,
    volume12: validTrades(d.trades).filter((t) => ymOf(t.date) >= addMonths(current, -11)).length,
    households: c.households ?? null,
    yoy: yearOverYear(d.trades, areaKey, current)?.ratio ?? null,
    recovery: peakInfo(d.trades, areaKey, d.months)?.recovery ?? null,
    jeonseRatio: jeonseInfo(d.trades, d.rents, areaKey, current)?.ratio ?? null,
    askingGap: askingGap(d.trades, c.listings, areaKey, current)?.ratio ?? null,
    ...(({ changes, overheat }) => ({ changes, overheat }))(priceHeat(d, c.area)),
  };
}

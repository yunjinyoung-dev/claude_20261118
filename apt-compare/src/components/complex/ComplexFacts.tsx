import type { ComplexExtra, ComplexInfo } from "@/domain/api";

/** 비교 화면 등에서 쓰는 부가정보 꺼내기 */
export const extraOf = (info?: ComplexInfo): ComplexExtra | undefined => (info?.status === "ok" ? info.extra : undefined);
import { FormulaTip } from "@/components/ui/FormulaTip";
import { LAND_SHARE_FORMULA, landShare } from "@/domain/metrics/neighborhood";

export const FAR_FORMULA =
  "용적률 = 지상층 연면적 ÷ 대지면적 × 100. 높을수록 땅에 비해 건물이 빽빽하다는 뜻으로, 재건축 때 늘릴 여지가 적어요 (서울 3종 일반주거 법정 상한 300%). 건폐율 = 건축면적 ÷ 대지면적 × 100, 낮을수록 동 간 간격·조경이 넉넉해요. 출처: 건축물대장.";
export const PARKING_FORMULA = "세대당 주차 = (지상 + 지하 주차면 수) ÷ 세대수. 출처: 공동주택관리정보시스템(K-apt). 1.0대 미만이면 주차가 빠듯한 편이에요.";

const sqmLabel = (v: number) => `${Math.round(v).toLocaleString()}㎡ (${Math.round(v / 3.305785).toLocaleString()}평)`;

/** 단지 상세: 용적률·주차·교통 등 부가정보 */
export function ComplexFacts({ info, households }: { info?: ComplexInfo; households?: number }) {
  if (!info || info.status !== "ok" || !info.extra) return null;
  const e = info.extra;
  const b = e.building;

  const items: { label: string; value: React.ReactNode; sub?: string; formula?: string }[] = [];
  if (b?.status === "ok") {
    items.push({ label: "용적률", value: b.far != null ? `${b.far}%` : "-", sub: farLevel(b.far), formula: FAR_FORMULA });
    const share = landShare(b.siteArea, households ?? info.households);
    if (share) items.push({ label: "세대당 대지지분", value: `${share}㎡`, sub: `약 ${(share / 3.305785).toFixed(1)}평`, formula: LAND_SHARE_FORMULA });
    items.push({ label: "건폐율", value: b.bcr != null ? `${b.bcr}%` : "-", sub: b.siteArea ? `대지 ${sqmLabel(b.siteArea)}` : undefined, formula: FAR_FORMULA });
  }
  if (e.parking)
    items.push({
      label: "세대당 주차",
      value: e.parking.perHousehold != null ? `${e.parking.perHousehold.toFixed(2)}대` : `${e.parking.total}대`,
      sub: `총 ${e.parking.total.toLocaleString()}대${e.parking.underground ? ` (지하 ${e.parking.underground.toLocaleString()})` : ""}`,
      formula: PARKING_FORMULA,
    });
  if (e.subway) items.push({ label: "지하철", value: [e.subway.line, e.subway.station && `${e.subway.station}역`].filter(Boolean).join(" "), sub: e.subway.walk ? `도보 ${e.subway.walk}` : undefined });
  if (e.heating) items.push({ label: "난방", value: e.heating });
  if (e.hallType) items.push({ label: "복도", value: e.hallType });
  if (e.topFloor) items.push({ label: "층수", value: `최고 ${e.topFloor}층`, sub: e.baseFloor ? `지하 ${e.baseFloor}층` : undefined });
  if (info.dongCount) items.push({ label: "동 수", value: `${info.dongCount}개동` });
  if (e.builder) items.push({ label: "시공사", value: e.builder });
  if (e.saleType) items.push({ label: "분양 형태", value: e.saleType });
  if (e.evChargers) items.push({ label: "전기차 충전기", value: `${e.evChargers}대` });
  if (e.elevators) items.push({ label: "승강기", value: `${e.elevators}대` });
  if (e.management) items.push({ label: "관리 방식", value: e.management });

  const mix = e.areaMix;
  const mixTotal = mix ? mix.le60 + mix.le85 + mix.le135 + mix.gt135 : 0;

  return (
    <section className="space-y-3 rounded-xl bg-white p-4 ring-1 ring-slate-200">
      <h2 className="font-semibold">
        단지 정보 <span className="text-xs font-normal text-slate-500">공동주택관리정보시스템·건축물대장</span>
      </h2>
      {b && b.status !== "ok" && <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-500">용적률·건폐율: {b.message}</p>}
      <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {items.map((it) => (
          <div key={it.label} className="rounded-lg bg-slate-50 px-3 py-2">
            <dt className="flex items-center gap-1 text-xs text-slate-500">
              {it.label}
              {it.formula && <FormulaTip formula={it.formula} />}
            </dt>
            <dd className="font-semibold break-keep">{it.value}</dd>
            {it.sub && <dd className="text-[11px] text-slate-500">{it.sub}</dd>}
          </div>
        ))}
      </dl>

      {mix && mixTotal > 0 && (
        <div>
          <p className="mb-1 text-xs text-slate-500">평형 구성 (전용면적별 세대수)</p>
          <div className="flex h-3 overflow-hidden rounded-full bg-slate-100">
            {(
              [
                ["le60", "60㎡ 이하", "#93c5fd"],
                ["le85", "60~85㎡", "#3b82f6"],
                ["le135", "85~135㎡", "#1d4ed8"],
                ["gt135", "135㎡ 초과", "#1e3a8a"],
              ] as const
            ).map(([k, , c]) => (mix[k] > 0 ? <div key={k} style={{ width: `${(mix[k] / mixTotal) * 100}%`, background: c }} /> : null))}
          </div>
          <p className="mt-1 flex flex-wrap gap-x-3 text-[11px] text-slate-600">
            {(
              [
                ["le60", "60㎡ 이하"],
                ["le85", "60~85㎡"],
                ["le135", "85~135㎡"],
                ["gt135", "135㎡ 초과"],
              ] as const
            )
              .filter(([k]) => mix[k] > 0)
              .map(([k, l]) => (
                <span key={k}>
                  {l} {mix[k].toLocaleString()}세대 ({Math.round((mix[k] / mixTotal) * 100)}%)
                </span>
              ))}
          </p>
        </div>
      )}

      {(e.education || e.convenience || e.welfare?.length || e.busWalk) && (
        <dl className="space-y-1 text-sm">
          {e.education && <Line label="학교">{e.education}</Line>}
          {e.convenience && <Line label="편의시설">{e.convenience}</Line>}
          {e.welfare?.length ? <Line label="단지 내 시설">{e.welfare.join(", ")}</Line> : null}
          {e.busWalk && <Line label="버스정류장">도보 {e.busWalk}</Line>}
        </dl>
      )}
      <p className="text-[11px] text-slate-400">관리사무소가 신고한 정보라 실제와 다를 수 있어요.</p>
    </section>
  );
}

function Line({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="flex gap-2">
      <dt className="w-20 shrink-0 text-xs leading-5 text-slate-500">{label}</dt>
      <dd className="min-w-0 text-slate-700">{children}</dd>
    </div>
  );
}

export function farLevel(far?: number) {
  if (far == null) return undefined;
  if (far < 180) return "낮음 · 재건축 여유 큼";
  if (far < 250) return "보통";
  return "높음 · 고밀도";
}


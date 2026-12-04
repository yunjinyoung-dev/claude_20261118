"use client";
import { useState } from "react";
import { formatManwon, parseKoreanPrice } from "@/domain/format";
import { BUDGET_FORMULA, budget, regulatedCap } from "@/domain/metrics/insights";
import { InsightCard } from "./InsightCard";

type Zone = "regulated" | "normal";
const ZONES: Record<Zone, { label: string; ltv: number; stress: number; desc: string }> = {
  regulated: { label: "서울·규제지역", ltv: 0.4, stress: 0.03, desc: "LTV 40% · 주담대 최대 6억/4억/2억 · 스트레스 금리 +3%p" },
  normal: { label: "비규제지역", ltv: 0.7, stress: 0.015, desc: "LTV 70% · 최대한도 없음 · 스트레스 금리 +1.5%p" },
};

const BINDING_LABEL = { ltv: "LTV(집값 대비 한도)", dsr: "DSR(소득 대비 상환 부담)", cap: "주담대 최대한도" } as const;

/** 예산 → 필요 자기자본. 입력값은 이 화면에서만 쓰고 저장하지 않음 */
export function BudgetCalculator({ defaultPrice, className }: { defaultPrice?: number; className?: string }) {
  const [priceText, setPriceText] = useState(defaultPrice ? formatManwon(defaultPrice) : "");
  const [incomeText, setIncomeText] = useState("8000만");
  const [debtText, setDebtText] = useState("");
  const [rate, setRate] = useState(4.0);
  const [years, setYears] = useState(30);
  const [zone, setZone] = useState<Zone>("regulated");
  const [ltv, setLtv] = useState(ZONES.regulated.ltv);
  const [stress, setStress] = useState(ZONES.regulated.stress);

  const price = parseKoreanPrice(priceText);
  const income = parseKoreanPrice(incomeText);
  const debt = parseKoreanPrice(debtText) ?? 0;
  const result =
    price && income
      ? budget({ price, income, otherDebtPayment: debt, rate: rate / 100, stressRate: stress, years, ltv, dsr: 0.4, cap: zone === "regulated" ? regulatedCap(price) : null })
      : null;

  const pickZone = (z: Zone) => {
    setZone(z);
    setLtv(ZONES[z].ltv);
    setStress(ZONES[z].stress);
  };

  return (
    <InsightCard title="예산 계산기 · 필요 자기자본" formula={BUDGET_FORMULA} className={className}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-2 text-sm">
          <Field label="집값">
            <input value={priceText} onChange={(e) => setPriceText(e.target.value)} placeholder="예: 15억" className={input} aria-label="집값" />
          </Field>
          <Field label="연소득 (세전)">
            <input value={incomeText} onChange={(e) => setIncomeText(e.target.value)} placeholder="예: 8000만" className={input} aria-label="연소득" />
          </Field>
          <Field label="기존 대출 연 상환액">
            <input value={debtText} onChange={(e) => setDebtText(e.target.value)} placeholder="없으면 비움" className={input} aria-label="기존 대출 연 상환액" />
          </Field>
          <div className="flex gap-2">
            <Field label="금리 %">
              <input type="number" step="0.1" min="0" value={rate} onChange={(e) => setRate(Number(e.target.value))} className={input} aria-label="금리" />
            </Field>
            <Field label="만기">
              <select value={years} onChange={(e) => setYears(Number(e.target.value))} className={input} aria-label="만기">
                {[20, 30, 40].map((y) => (
                  <option key={y} value={y}>
                    {y}년
                  </option>
                ))}
              </select>
            </Field>
          </div>
          <div>
            <div className="flex rounded-lg bg-slate-100 p-0.5" role="radiogroup" aria-label="지역 규제">
              {(Object.keys(ZONES) as Zone[]).map((z) => (
                <button key={z} type="button" role="radio" aria-checked={zone === z} onClick={() => pickZone(z)} className={`flex-1 rounded-md px-2 py-1 text-xs ${zone === z ? "bg-white font-semibold shadow-sm" : "text-slate-500"}`}>
                  {ZONES[z].label}
                </button>
              ))}
            </div>
            <p className="mt-1 text-[11px] text-slate-500">{ZONES[zone].desc}</p>
            <div className="mt-1 flex gap-2 text-xs text-slate-600">
              <label className="flex items-center gap-1">
                LTV
                <input type="number" min="0" max="100" value={Math.round(ltv * 100)} onChange={(e) => setLtv(Number(e.target.value) / 100)} className="w-14 rounded border border-slate-300 px-1 py-0.5" />%
              </label>
              <label className="flex items-center gap-1">
                DSR 40% · 가산금리
                <input type="number" step="0.5" min="0" value={stress * 100} onChange={(e) => setStress(Number(e.target.value) / 100)} className="w-14 rounded border border-slate-300 px-1 py-0.5" />%p
              </label>
            </div>
          </div>
        </div>

        <div className="rounded-lg bg-slate-50 p-3 text-sm">
          {!result ? (
            <p className="text-slate-400">집값과 연소득을 입력하세요. (예: 15억, 8000만)</p>
          ) : (
            <>
              <p className="text-xs text-slate-500">필요한 현금 (자기자본 + 취득세)</p>
              <p className="text-2xl font-bold">{formatManwon(result.totalCash)}</p>
              <dl className="mt-2 space-y-1">
                <Row k="대출 가능액" v={<b>{formatManwon(result.loan)}</b>} />
                <Row k="자기자본 (집값 − 대출)" v={formatManwon(result.equity)} />
                <Row k="취득세 추정" v={formatManwon(result.acquisitionTax)} />
                <Row k="월 상환액 (원리금균등)" v={`약 ${formatManwon(result.monthlyPayment)}`} />
              </dl>
              <div className="mt-3 space-y-0.5 border-t border-slate-200 pt-2 text-xs text-slate-500">
                <Row k="LTV 한도" v={formatManwon(result.ltvLimit)} strong={result.binding === "ltv"} />
                <Row k="DSR 한도" v={formatManwon(result.dsrLimit)} strong={result.binding === "dsr"} />
                {result.cap != null && <Row k="주담대 최대한도" v={formatManwon(result.cap)} strong={result.binding === "cap"} />}
                <p className="pt-1">
                  대출은 <b className="text-slate-700">{BINDING_LABEL[result.binding]}</b>에 막혀요.
                </p>
              </div>
            </>
          )}
        </div>
      </div>
      <p className="mt-2 text-[11px] text-slate-400">
        단순 계산입니다. 실제 한도는 은행 심사·소득 증빙·생애최초 여부·정책 변경에 따라 달라요. 중개보수·등기비·농특세는 빠져 있어요.
      </p>
    </InsightCard>
  );
}

const input = "w-full rounded-lg border border-slate-300 bg-white px-2 py-1.5";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block flex-1">
      <span className="text-xs text-slate-500">{label}</span>
      {children}
    </label>
  );
}

function Row({ k, v, strong }: { k: string; v: React.ReactNode; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-2 ${strong ? "font-semibold text-slate-800" : ""}`}>
      <dt>
        {k}
        {strong ? " ◀" : ""}
      </dt>
      <dd>{v}</dd>
    </div>
  );
}

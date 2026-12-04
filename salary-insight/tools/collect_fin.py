#!/usr/bin/env python3
"""
분기 실적 일괄 수집 — 매출액·영업이익·당기순이익(분기별) + 자산·부채·자본(분기말)

  DART_API_KEY=발급키 python3 tools/collect_fin.py     (중단돼도 다시 실행하면 이어서 받음)

OpenDART 다중회사 주요계정(fnlttMultiAcnt)을 100곳씩 묶어 받습니다.
분·반기 보고서에는 '해당 분기 3개월(thstrm_amount)', '누적(thstrm_add_amount)', '작년 같은 분기(frmtrm_amount)'가
함께 있어서, 아래 보고서만 받으면 2년 전 1분기부터 올해 최신 분기까지 채울 수 있습니다.
  올해(Y)   1분기·반기·3분기          → Y Q1~Q3, 작년(Y-1) Q1~Q3
  작년(Y-1) 1분기·반기·3분기·사업보고서 → Y-1 Q1~Q3·연간, 재작년(Y-2) Q1~Q3·연간
  4분기 = 연간 − 3분기 누적 (공시에 4분기 단독 값이 없음)
연결재무제표(CFS)가 있으면 연결, 없으면 별도(OFS) 기준입니다.

결과: tools/bulk/fin_quarterly.json
"""
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import collect_all as ca  # noqa: E402  (캐시·재시도·요청 간격을 그대로 씁니다)

REPORTS = {"11013": "Q1", "11012": "Q2", "11014": "Q3", "11011": "FY"}
ACCOUNTS = {
    "revenue": ("매출액", "수익(매출액)", "영업수익", "매출"),
    "op": ("영업이익", "영업이익(손실)"),
    "net": ("당기순이익", "당기순이익(손실)", "분기순이익", "분기순이익(손실)", "반기순이익", "반기순이익(손실)"),
    "assets": ("자산총계",),
    "liab": ("부채총계",),
    "equity": ("자본총계",),
}


def amt(s):
    s = (s or "").replace(",", "").strip()
    return int(s) if re.fullmatch(r"-?\d+", s) else None


def which(acc):
    a = acc.replace(" ", "")
    for k, names in ACCOUNTS.items():
        if a in names:
            return k
    return None


def main():
    ca.KEY = os.environ.get("DART_API_KEY")
    if not ca.KEY:
        sys.exit("DART_API_KEY 가 없습니다.")
    bulk = json.load(open(os.path.join(ca.OUT_DIR, "collected.json"), encoding="utf-8"))
    y = bulk["fiscal_year"] + 1  # 올해 사업연도 (2026)
    codes = [c["corp_code"] for c in bulk["companies"]]
    jobs = [(y, r) for r in ("11013", "11012", "11014")] + [(y - 1, r) for r in ("11013", "11012", "11014", "11011")]

    # 연결 하나당 속도가 느려(초당 약 14KB) 20곳씩 나눠 8개 연결로 동시에 받습니다
    from concurrent.futures import ThreadPoolExecutor, as_completed
    tasks = []
    for year, rc in jobs:
        if rc == "11011":  # 사업보고서는 collect_all 이 100곳 묶음으로 이미 받아 둔 캐시를 씁니다
            for i in range(0, len(codes), 100):
                tasks.append((year, rc, f"fin/{year}/{i // 100}.json", codes[i:i + 100]))
        else:
            for i in range(0, len(codes), 20):
                tasks.append((year, rc, f"finq/{year}_{rc}/s{i // 20}.json", codes[i:i + 20]))

    def fetch(t):
        year, rc, name, chunk = t
        try:
            return t, [ca.api_json("fnlttMultiAcnt.json", name, corp_code=",".join(chunk), bsns_year=year, reprt_code=rc)]
        except ca.DartError as e:
            parts = []  # 100곳 묶음이던 사업보고서 캐시가 20곳씩 나뉘어 저장된 경우(_0~_4)
            for j in range(0, len(chunk), 20):
                try:
                    parts.append(ca.api_json("fnlttMultiAcnt.json", name.replace(".json", f"_{j // 20}.json"),
                                             corp_code=",".join(chunk[j:j + 20]), bsns_year=year, reprt_code=rc))
                except ca.DartError as e2:
                    print("  일부 실패(건너뜀):", name, e2, flush=True)
            return t, parts

    results = []
    done = 0
    with ThreadPoolExecutor(max_workers=8) as ex:
        for fut in as_completed([ex.submit(fetch, t) for t in tasks]):
            results.append(fut.result())
            done += 1
            if done % 50 == 0:
                print(f"   {done}/{len(tasks)} 묶음 (요청 {ca.CALLS['n']}건)", flush=True)

    # data[corp][fs][period] = {metric: value}; period 예: "2026Q1", "2025FY", "2025Q3cum"
    data = {}
    order = {t[2]: n for n, t in enumerate(tasks)}
    for (year, rc, name, chunk), parts in sorted(results, key=lambda r: order[r[0][2]]):
        tag = REPORTS[rc]
        for d in parts:
            for r in d.get("list", []):
                k = which(r.get("account_nm", ""))
                if not k:
                    continue
                fs = r.get("fs_div")
                slot = data.setdefault(r["corp_code"], {}).setdefault(fs, {})
                cur, prev = amt(r.get("thstrm_amount")), amt(r.get("frmtrm_amount"))
                if k in ("assets", "liab", "equity"):
                    # 재무상태표: 분기말 잔액. 작년 값(frmtrm)은 '작년 말' 이라 분기 비교용으로 쓰지 않음
                    slot.setdefault(f"{year}{tag}", {}).setdefault(k, cur)
                    continue
                if rc == "11011":
                    slot.setdefault(f"{year}FY", {}).setdefault(k, cur)
                    slot.setdefault(f"{year - 1}FY", {}).setdefault(k, prev)
                else:
                    slot.setdefault(f"{year}{tag}", {}).setdefault(k, cur)
                    slot.setdefault(f"{year - 1}{tag}", {}).setdefault(k, prev)
                    if rc == "11014":
                        slot.setdefault(f"{year}Q3cum", {}).setdefault(k, amt(r.get("thstrm_add_amount")))
                        slot.setdefault(f"{year - 1}Q3cum", {}).setdefault(k, amt(r.get("frmtrm_add_amount")))

    # 4분기 = 연간 − 3분기 누적
    out = {}
    for corp, fss in data.items():
        fs = "CFS" if "CFS" in fss else "OFS"
        p = fss[fs]
        for yy in (y - 2, y - 1):
            fy, cum = p.get(f"{yy}FY", {}), p.get(f"{yy}Q3cum", {})
            q4 = {k: fy[k] - cum[k] for k in ("revenue", "op", "net") if fy.get(k) is not None and cum.get(k) is not None}
            if q4:
                p.setdefault(f"{yy}Q4", {}).update(q4)
        out[corp] = {"fs": fs, "p": {k: v for k, v in p.items() if not k.endswith("cum")}}
    json.dump({"years": [y - 2, y - 1, y], "companies": out}, open(os.path.join(ca.OUT_DIR, "fin_quarterly.json"), "w", encoding="utf-8"), ensure_ascii=False)
    print(f"완료: {len(out)}곳, 요청 {ca.CALLS['n']}건 → tools/bulk/fin_quarterly.json", flush=True)


if __name__ == "__main__":
    try:
        main()
    except ca.DartError as e:
        sys.exit(f"중단: {e}")

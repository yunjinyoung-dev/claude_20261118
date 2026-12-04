#!/usr/bin/env python3
"""
고용 추이 수집 — 다른 시점의 「직원 등 현황」

  DART_API_KEY=발급키 python3 tools/collect_emp_hist.py [--periods 2024A,2026H]

기본 시점: 2024A(2024년 사업보고서, 2024년 말), 2026H(2026년 반기보고서, 2026년 6월 말).
2025년 사업보고서 값은 collect_all.py 결과(collected.json)를 그대로 씁니다.
반기보고서의 급여는 6개월 치라 연봉 비교에는 쓰지 않고, 인원·근속만 씁니다.

결과: tools/bulk/emp_hist.json
"""
import argparse
import json
import os
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import collect_all as ca  # noqa: E402

REPRT = {"A": "11011", "H": "11012", "Q1": "11013", "Q3": "11014"}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--periods", default="2024A,2026H")
    a = ap.parse_args()
    ca.KEY = os.environ.get("DART_API_KEY")
    if not ca.KEY:
        sys.exit("DART_API_KEY 가 없습니다.")
    bulk = json.load(open(os.path.join(ca.OUT_DIR, "collected.json"), encoding="utf-8"))
    codes = [c["corp_code"] for c in bulk["companies"]]
    periods = [(p[:4], p[4:]) for p in a.periods.split(",")]
    tasks = [(y, k, c) for (y, k) in periods for c in codes]
    stop = {"hit": False}

    def fetch(t):
        y, k, c = t
        if stop["hit"]:
            return t, None
        try:
            return t, ca.api_json("empSttus.json", f"emp/{y}{'' if k == 'A' else '_' + k}/{c}.json",
                                  corp_code=c, bsns_year=y, reprt_code=REPRT[k])
        except ca.DartError as e:
            if "한도" in str(e):
                stop["hit"] = True  # 하루 요청 한도: 나머지는 내일 다시 실행하면 이어서 받습니다
            print("  실패:", y, k, c, e, flush=True)
            return t, None

    out = {}
    done = 0
    with ThreadPoolExecutor(max_workers=4) as ex:
        for fut in as_completed([ex.submit(fetch, t) for t in tasks]):
            (y, k, c), d = fut.result()
            done += 1
            if d and d.get("status") == "000" and d.get("list"):
                out.setdefault(c, {})[f"{y}{k}"] = d["list"]
            if done % 1000 == 0:
                print(f"   {done}/{len(tasks)} (요청 {ca.CALLS['n']}건)", flush=True)
    json.dump({"periods": [f"{y}{k}" for y, k in periods], "companies": out},
              open(os.path.join(ca.OUT_DIR, "emp_hist.json"), "w", encoding="utf-8"), ensure_ascii=False)
    print(f"완료: {len(out)}곳, 요청 {ca.CALLS['n']}건{' (한도 도달, 일부 미수집)' if stop['hit'] else ''} → tools/bulk/emp_hist.json", flush=True)


if __name__ == "__main__":
    main()

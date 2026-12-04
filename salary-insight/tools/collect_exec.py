#!/usr/bin/env python3
"""
임원 보수 일괄 수집 — 사업보고서 「임원의 보수 등」

  DART_API_KEY=발급키 python3 tools/collect_exec.py     (중단돼도 다시 실행하면 이어서 받음)

회사마다 3가지를 받습니다(여러 회사를 한 번에 묻는 API가 없어 회사별로 요청).
  hmvAuditAllSttus       이사·감사 전체 보수: 인원, 보수 총액, 1인 평균 (사외이사·감사위원 포함)
  unrstExctvMendngSttus  미등기임원 보수: 인원, 연간 급여 총액, 1인 평균
  hmvAuditIndvdlBySttus  보수 5억 원 이상 등기임원 개인별 보수

결과: tools/bulk/exec.json
"""
import json
import os
import re
import sys
from concurrent.futures import ThreadPoolExecutor, as_completed

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import collect_all as ca  # noqa: E402

EPS = ("hmvAuditAllSttus", "unrstExctvMendngSttus", "hmvAuditIndvdlBySttus")


def amt(s):
    s = (s or "").replace(",", "").strip()
    return int(s) if re.fullmatch(r"-?\d+", s) else None


def main():
    ca.KEY = os.environ.get("DART_API_KEY")
    if not ca.KEY:
        sys.exit("DART_API_KEY 가 없습니다.")
    bulk = json.load(open(os.path.join(ca.OUT_DIR, "collected.json"), encoding="utf-8"))
    y = bulk["fiscal_year"]
    codes = [c["corp_code"] for c in bulk["companies"]]
    tasks = [(ep, c) for c in codes for ep in EPS]

    def fetch(t):
        ep, c = t
        try:
            return t, ca.api_json(f"{ep}.json", f"exec/{y}/{ep}/{c}.json", corp_code=c, bsns_year=y, reprt_code="11011")
        except ca.DartError as e:
            print("  실패:", ep, c, e, flush=True)
            return t, {}

    res = {}
    done = 0
    with ThreadPoolExecutor(max_workers=4) as ex:
        for fut in as_completed([ex.submit(fetch, t) for t in tasks]):
            (ep, c), d = fut.result()
            res[(ep, c)] = d.get("list", []) if d.get("status") == "000" else []
            done += 1
            if done % 1000 == 0:
                print(f"   {done}/{len(tasks)} (요청 {ca.CALLS['n']}건)", flush=True)

    out = {}
    for c in codes:
        e = {}
        allr = res.get(("hmvAuditAllSttus", c)) or []
        if allr:
            n = sum(amt(r.get("nmpr")) or 0 for r in allr)
            tot = sum(amt(r.get("mendng_totamt")) or 0 for r in allr)
            avg = amt(allr[0].get("jan_avrg_mendng_am")) if len(allr) == 1 else (tot / n if n else None)
            e["reg"] = {"n": n, "total": tot, "avg": avg, "rm": (allr[0].get("rm") or "").strip()[:120]}
        un = res.get(("unrstExctvMendngSttus", c)) or []
        if un:
            n = sum(amt(r.get("nmpr")) or 0 for r in un)
            tot = sum(amt(r.get("fyer_salary_totamt")) or 0 for r in un)
            avg = amt(un[0].get("jan_salary_am")) if len(un) == 1 else (tot / n if n else None)
            e["unreg"] = {"n": n, "total": tot, "avg": avg}
        top = res.get(("hmvAuditIndvdlBySttus", c)) or []
        if top:
            e["top"] = sorted(({"nm": (r.get("nm") or "").strip(), "pos": re.sub(r"\s+", "", r.get("ofcps") or ""),
                                "amt": amt(r.get("mendng_totamt"))} for r in top if amt(r.get("mendng_totamt"))),
                              key=lambda x: -x["amt"])
        if e:
            out[c] = e
    json.dump({"fiscal_year": y, "companies": out}, open(os.path.join(ca.OUT_DIR, "exec.json"), "w", encoding="utf-8"), ensure_ascii=False)
    print(f"완료: {len(out)}곳, 요청 {ca.CALLS['n']}건 → tools/bulk/exec.json", flush=True)


if __name__ == "__main__":
    main()

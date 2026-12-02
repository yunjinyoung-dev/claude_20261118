#!/usr/bin/env python3
"""
OpenDART 일괄 수집기 — 사업보고서를 낸 모든 회사의 「직원 등 현황」 + 대기업집단 소속 + 규모 판별 자료

  DART_API_KEY=발급키 python3 tools/collect_all.py            (중단돼도 다시 실행하면 이어서 받음)
  python3 tools/collect_all.py --key 발급키 --year 2025

결과: tools/bulk/collected.json  → tools/build_snapshot.py 가 읽어 앱 데이터로 만듭니다.
받은 응답은 tools/bulk/cache/ 에 그대로 저장해 같은 요청을 다시 보내지 않습니다(재현·검증용).

단계
 1. corpCode.xml            전체 회사 목록(corp_code ↔ 회사명·종목코드)
 2. list.json (A001)        해당 사업연도 사업보고서를 낸 회사 = 수집 대상 (상장 + 비상장 제출사)
 3. empSttus.json           회사별 직원 현황 (연봉·성별·고용형태·근속)
 4. list.json (J, 공정위)    '대규모기업집단현황공시' 제출 회사 = 대기업집단(공시대상기업집단) 소속
    document.xml            대표회사용 공시 원문에서 기업집단 이름과 소속회사 목록을 읽어 그룹 이름을 붙임
 5. company.json            업종코드(KSIC) — 업권 분류와 중소기업 업종별 매출 기준에 씀
 6. fnlttMultiAcnt.json     매출액·자산총계(개별 재무제표) — 중견/중소 추정에 씀
"""
import argparse
import io
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import xml.etree.ElementTree as ET
import zipfile
from datetime import date, timedelta

HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(HERE, "bulk")
CACHE = os.path.join(OUT_DIR, "cache")
BASE = os.environ.get("DART_BASE", "https://opendart.fss.or.kr/api/")

KEY = None
CALLS = {"n": 0}
SLEEP = 0.12  # 초당 약 8건 (OpenDART 하루 한도 2만 건 안쪽)


class DartError(Exception):
    pass


def http(url, timeout=60, tries=4):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": "salary-insight-collector/1.0"})
            with urllib.request.urlopen(req, timeout=timeout) as r:
                CALLS["n"] += 1
                time.sleep(SLEEP)
                return r.read()
        except (urllib.error.URLError, TimeoutError, ConnectionError) as e:
            if i == tries - 1:
                raise DartError(f"연결 실패: {e}") from e
            time.sleep(2 * (i + 1))


def cache_path(name):
    return os.path.join(CACHE, name)


OFFLINE = os.environ.get("OFFLINE") == "1"  # 받아 둔 캐시만으로 결과 파일을 만듭니다(수집 도중 미리 배포할 때)


def api_json(endpoint, cache_name=None, keep_013=True, **params):
    """JSON API 호출 + 캐시. 정상(000)과 자료없음(013)만 캐시합니다."""
    if cache_name:
        p = cache_path(cache_name)
        if os.path.exists(p):
            with open(p, encoding="utf-8") as f:
                return json.load(f)
    if OFFLINE:
        return {"status": "013", "offline_missing": True}
    params["crtfc_key"] = KEY
    for attempt in range(3):  # DART 가 가끔 빈 응답을 줍니다 → 잠시 뒤 다시 요청
        raw = http(BASE + endpoint + "?" + urllib.parse.urlencode(params))
        try:
            d = json.loads(raw.decode("utf-8"))
            break
        except (json.JSONDecodeError, UnicodeDecodeError):
            if attempt == 2:
                raise DartError(f"{endpoint} 응답을 읽지 못했습니다(빈 응답)")
            time.sleep(5 * (attempt + 1))
    st = d.get("status")
    if st == "020":
        raise DartError("오늘 요청 한도를 넘었습니다. 내일 다시 실행하면 이어서 받습니다.")
    if st in ("010", "011", "012", "901"):
        raise DartError(f"인증키 오류 {st}: {d.get('message')}")
    if st not in ("000", "013"):
        raise DartError(f"{endpoint} 오류 {st}: {d.get('message')}")
    if cache_name and (st == "000" or keep_013):
        os.makedirs(os.path.dirname(cache_path(cache_name)), exist_ok=True)
        tmp = cache_path(cache_name) + ".tmp"  # 다 쓴 뒤에 이름을 바꿔, 끊겨도 깨진 캐시가 남지 않게 합니다
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(d, f, ensure_ascii=False)
        os.replace(tmp, cache_path(cache_name))
    return d


def windows(start, end, days=89):
    """회사 지정 없이 list.json 을 부를 때는 검색 기간이 3개월 이내여야 합니다."""
    cur = start
    while cur <= end:
        nxt = min(cur + timedelta(days=days), end)
        yield cur, nxt
        cur = nxt + timedelta(days=1)


def list_all(tag, start, end, **params):
    out = []
    for a, b in windows(start, end):
        page = 1
        while True:
            d = api_json("list.json", f"list/{tag}_{a:%Y%m%d}_{b:%Y%m%d}_{page}.json",
                         bgn_de=f"{a:%Y%m%d}", end_de=f"{b:%Y%m%d}", page_no=page, page_count=100, **params)
            out.extend(d.get("list", []))
            if page >= int(d.get("total_page") or 1):
                break
            page += 1
    return out


# ---------------------------------------------------------------- 1. 회사 목록
def corp_list():
    p = cache_path("corpcode.json")
    if os.path.exists(p):
        return json.load(open(p, encoding="utf-8"))
    raw = http(BASE + "corpCode.xml?" + urllib.parse.urlencode({"crtfc_key": KEY}), timeout=120)
    if not raw.startswith(b"PK"):
        raise DartError("회사 목록을 받지 못했습니다: " + raw[:200].decode("utf-8", "replace"))
    xml = zipfile.ZipFile(io.BytesIO(raw)).read("CORPCODE.xml")
    corps = {}
    for el in ET.fromstring(xml).iter("list"):
        code = (el.findtext("corp_code") or "").strip()
        corps[code] = {"name": (el.findtext("corp_name") or "").strip(), "stock_code": (el.findtext("stock_code") or "").strip()}
    os.makedirs(CACHE, exist_ok=True)
    json.dump(corps, open(p, "w", encoding="utf-8"), ensure_ascii=False)
    return corps


# ---------------------------------------------------------------- 4. 대기업집단
# 원문은 "기업집단명 : 삼 성 기업집단 동일인 : …" 처럼 글자 사이를 띄어 쓰기도 해서, '동일인' 앞까지 읽고 공백을 지웁니다
GROUP_PAT = re.compile(r"기업집단\s*명\s*[:：]\s*(.{1,40}?)\s*(?:기업집단\s*)?동\s*일\s*인")


def document_text(rcept_no):
    p = cache_path(f"doc/{rcept_no}.txt")
    if os.path.exists(p):
        return open(p, encoding="utf-8").read()
    if OFFLINE:
        return ""
    raw = http(BASE + "document.xml?" + urllib.parse.urlencode({"crtfc_key": KEY, "rcept_no": rcept_no}), timeout=120)
    text = ""
    if raw.startswith(b"PK"):
        z = zipfile.ZipFile(io.BytesIO(raw))
        for n in z.namelist():
            b = z.read(n)
            for enc in ("utf-8", "euc-kr", "cp949"):
                try:
                    t = b.decode(enc)
                    break
                except UnicodeDecodeError:
                    continue
            else:
                t = b.decode("utf-8", "replace")
            text += re.sub(r"<[^>]+>", " ", t) + "\n"
    os.makedirs(os.path.dirname(p), exist_ok=True)
    text = re.sub(r"\s+", " ", text)[:20000]
    open(p, "w", encoding="utf-8").write(text)
    return text


def norm_name(s):
    return re.sub(r"\(주\)|㈜|주식회사|\s", "", s or "")


def big_groups(year):
    """'대규모기업집단현황공시' 제출 회사 = 대기업집단(공시대상기업집단) 소속. 회사별 최신 접수번호를 돌려줍니다."""
    # 연 1회 공시(5월 말 마감)가 몰리는 4~7월만 봐도 소속회사가 모두 나옵니다
    start, end = date(year + 1, 4, 1), min(date(year + 1, 7, 31), date.today())
    filings = list_all("J", start, end, pblntf_ty="J")
    latest = {}
    for f in filings:
        if "기업집단현황공시" not in f.get("report_nm", "").replace(" ", ""):
            continue
        if f["corp_code"] not in latest or f["rcept_no"] > latest[f["corp_code"]]:
            latest[f["corp_code"]] = f["rcept_no"]
    return latest


def group_name(rcept_no):
    """공시 원문 첫머리의 '기업집단명 : ○○' 을 읽습니다."""
    m = GROUP_PAT.search(document_text(rcept_no)[:20000])
    return re.sub(r"\s", "", m.group(1)) if m else None


# ---------------------------------------------------------------- main
def main():
    global KEY
    ap = argparse.ArgumentParser()
    ap.add_argument("--key", default=os.environ.get("DART_API_KEY"))
    ap.add_argument("--year", type=int, default=2025)
    ap.add_argument("--limit", type=int, default=0, help="시험용: 앞의 N개 회사만")
    a = ap.parse_args()
    KEY = a.key
    if not KEY and OFFLINE:
        KEY = "offline"
    if not KEY:
        sys.exit("OpenDART 인증키가 없습니다. DART_API_KEY 환경변수나 --key 로 주세요.")
    y = a.year
    os.makedirs(CACHE, exist_ok=True)

    corps = {}  # 회사명·종목코드는 사업보고서 공시 목록에서 가져옵니다(corpCode.xml 은 느려서 쓰지 않음)

    print(f"2) FY{y} 사업보고서 제출 회사")
    filed = list_all(f"A001_{y}", date(y + 1, 1, 1), min(date(y + 1, 12, 31), date.today()), pblntf_ty="A", pblntf_detail_ty="A001")
    targets = {}
    for f in filed:
        if f"({y}." in f.get("report_nm", "") or f"{y}.12" in f.get("report_nm", ""):
            # 정정 보고서가 있으면 가장 늦게 접수된 것을 기준으로 씁니다
            if f["corp_code"] not in targets or f["rcept_no"] > targets[f["corp_code"]]["rcept_no"]:
                targets[f["corp_code"]] = f
                corps[f["corp_code"]] = {"name": f["corp_name"], "stock_code": (f.get("stock_code") or "").strip()}
    codes = sorted(targets)
    if a.limit:
        codes = codes[: a.limit]
    print("  ", len(codes), "곳")

    print("3) 직원 현황")
    emp = {}
    for i, c in enumerate(codes, 1):
        d = api_json("empSttus.json", f"emp/{y}/{c}.json", corp_code=c, bsns_year=y, reprt_code="11011")
        if d.get("status") == "000" and d.get("list"):
            emp[c] = d["list"]
        if i % 200 == 0:
            print(f"   {i}/{len(codes)} (요청 {CALLS['n']}건)")
    print("  ", len(emp), "곳 자료 있음")

    print("4) 대기업집단 소속")
    members = big_groups(y)
    group_of, group_docs = {}, {}
    for c in emp:
        if c in members:
            try:
                group_of[c] = group_name(members[c])
            except DartError as e:
                print("  원문 실패", c, e)
            group_docs[c] = members[c]
    print("  ", len(members), "곳 공시 / 수집 대상 중", len(group_docs), "곳 소속 /", len(set(filter(None, group_of.values()))), "개 그룹")

    print("5) 업종코드")
    info = {}
    for i, c in enumerate(emp, 1):
        d = api_json("company.json", f"co/{c}.json", corp_code=c)
        if d.get("status") == "000":
            info[c] = {k: d.get(k) for k in ("corp_name", "corp_cls", "stock_code", "induty_code", "acc_mt", "est_dt")}

    print("6) 매출액·자산총계")
    fin = {}
    lst = list(emp)
    for i in range(0, len(lst), 100):
        chunk = lst[i:i + 100]
        try:
            parts = [api_json("fnlttMultiAcnt.json", f"fin/{y}/{i // 100}.json", corp_code=",".join(chunk), bsns_year=y, reprt_code="11011")]
        except DartError as e:
            # 100곳 묶음이 계속 실패하면 20곳씩 나눠 받습니다
            print("  묶음 실패, 나눠서 받음:", i // 100, e)
            parts = []
            for j in range(0, len(chunk), 20):
                try:
                    parts.append(api_json("fnlttMultiAcnt.json", f"fin/{y}/{i // 100}_{j // 20}.json", corp_code=",".join(chunk[j:j + 20]), bsns_year=y, reprt_code="11011"))
                except DartError as e2:
                    print("  일부 실패(건너뜀):", i // 100, j // 20, e2)
        for r in (x for d in parts for x in d.get("list", [])):
            if r.get("fs_div") != "OFS":
                continue
            acc = r.get("account_nm", "").replace(" ", "")
            key = "revenue" if acc in ("매출액", "수익(매출액)", "영업수익") else "assets" if acc == "자산총계" else None
            if key:
                v = (r.get("thstrm_amount") or "").replace(",", "")
                if re.fullmatch(r"-?\d+", v):
                    fin.setdefault(r["corp_code"], {})[key] = int(v)

    out = {
        "fiscal_year": y,
        "collected": date.today().isoformat(),
        "companies": [
            {"corp_code": c, "name": (info.get(c) or {}).get("corp_name") or corps.get(c, {}).get("name"),
             "stock_code": corps.get(c, {}).get("stock_code", ""), "rcept_no": emp[c][0].get("rcept_no"),
             "corp_cls": (info.get(c) or {}).get("corp_cls"), "induty_code": (info.get(c) or {}).get("induty_code"),
             "big_group_member": c in members, "group": group_of.get(c), "fin": fin.get(c, {}), "rows": emp[c]}
            for c in emp
        ],
        "group_docs": group_docs,
        "partial": OFFLINE and (len(info) < len(emp) or not fin),
    }
    json.dump(out, open(os.path.join(OUT_DIR, "collected.json"), "w", encoding="utf-8"), ensure_ascii=False)
    print(f"완료: {len(out['companies'])}곳, 요청 {CALLS['n']}건 → tools/bulk/collected.json")


if __name__ == "__main__":
    try:
        main()
    except DartError as e:
        sys.exit(f"중단: {e}")

#!/usr/bin/env python3
"""
연봉 인사이트 — 로컬 서버 (실시간 DART 조회용)

파이썬 표준 라이브러리만 씁니다. 설치할 패키지가 없습니다.
  python3 server.py                 → http://127.0.0.1:8788 (브라우저가 자동으로 열림)
  python3 server.py --lan           → 같은 와이파이의 휴대폰·아이패드에서도 접속
  python3 server.py --key 발급키     → OpenDART 인증키 지정 (화면에서 입력해도 됩니다)

인증키가 있으면 DART에 사업보고서를 내는 모든 회사(상장사 + 사업보고서 제출 비상장사)를
연도별로 실시간 조회합니다. 인증키가 없어도 수록된 스냅샷 데이터로 모든 화면이 동작합니다.
인증키 발급(무료): https://opendart.fss.or.kr → 인증키 신청/관리
"""
import argparse
import io
import json
import os
import re
import socket
import sys
import threading
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
import xml.etree.ElementTree as ET
from datetime import datetime
import zipfile
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

BASE = os.path.dirname(os.path.abspath(__file__))
STATIC = os.path.join(BASE, "static")
CACHE = os.path.join(BASE, "cache")
KEY_FILE = os.path.join(BASE, "dart_api_key.txt")
DART = os.environ.get("DART_BASE", "https://opendart.fss.or.kr/api/")  # 테스트용으로만 바꿉니다

DART_STATUS = {
    "000": "정상",
    "010": "등록되지 않은 인증키입니다",
    "011": "사용할 수 없는 인증키입니다",
    "012": "접근할 수 없는 IP입니다",
    "013": "조회된 데이터가 없습니다",
    "020": "오늘 요청 한도(약 2만 건)를 넘었습니다",
    "100": "요청 값이 올바르지 않습니다",
    "800": "DART 시스템 점검 중입니다",
    "900": "DART 응답 오류입니다",
    "901": "개인정보 보유기간이 지난 인증키입니다",
}

state = {"key": None, "corps": None}
lock = threading.Lock()


class Upstream(Exception):
    pass


def http_get(url, timeout=30):
    req = urllib.request.Request(url, headers={"User-Agent": "salary-insight/1.0"})
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.read()
    except urllib.error.HTTPError as e:
        raise Upstream(f"DART 응답 오류 {e.code}") from e
    except (urllib.error.URLError, socket.timeout, TimeoutError) as e:
        raise Upstream("DART(opendart.fss.or.kr)에 연결하지 못했습니다") from e


def dart_json(endpoint, **params):
    if not state["key"]:
        raise Upstream("OpenDART 인증키가 없습니다")
    params["crtfc_key"] = state["key"]
    data = json.loads(http_get(DART + endpoint + "?" + urllib.parse.urlencode(params)).decode("utf-8"))
    return data


# ---------------------------------------------------------------- 회사 목록 (corpCode.xml)
def corp_cache_path():
    return os.path.join(CACHE, "corpcode.json")


def load_corps(force=False):
    with lock:
        if state["corps"] is not None and not force:
            return state["corps"]
        path = corp_cache_path()
        if not force and os.path.exists(path):
            with open(path, encoding="utf-8") as f:
                state["corps"] = json.load(f)
            return state["corps"]
        raw = http_get(DART + "corpCode.xml?" + urllib.parse.urlencode({"crtfc_key": state["key"]}), timeout=90)
        if not raw.startswith(b"PK"):
            # 오류일 때는 zip 대신 XML/JSON 상태 메시지가 옵니다
            m = re.search(rb"<status>(\d+)</status>", raw) or re.search(rb'"status"\s*:\s*"(\d+)"', raw)
            code = m.group(1).decode() if m else "900"
            raise Upstream(DART_STATUS.get(code, f"DART 오류 {code}"))
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            xml = z.read(z.namelist()[0])
        corps = []
        for el in ET.fromstring(xml).iter("list"):
            corps.append({
                "corp_code": (el.findtext("corp_code") or "").strip(),
                "name": (el.findtext("corp_name") or "").strip(),
                "stock_code": (el.findtext("stock_code") or "").strip(),
                "modify_date": (el.findtext("modify_date") or "").strip(),
            })
        os.makedirs(CACHE, exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(corps, f, ensure_ascii=False)
        state["corps"] = corps
        return corps


def norm(s):
    s = re.sub(r"\(주\)|㈜|주식회사|\s", "", s or "").lower()
    return s


def search_corps(q, limit=20):
    corps = load_corps()
    nq = norm(q)
    if not nq:
        return []
    hits = []
    for c in corps:
        n = norm(c["name"])
        if nq == c["stock_code"] or nq == c["corp_code"]:
            rank = 0
        elif n == nq:
            rank = 1
        elif n.startswith(nq):
            rank = 2
        elif nq in n:
            rank = 3
        else:
            continue
        # 상장사(종목코드 있음)를 먼저, 그다음 최근 갱신 순
        hits.append((rank, 0 if c["stock_code"] else 1, len(n), c))
    hits.sort(key=lambda h: (h[0], h[1], h[2]))
    return [h[3] for h in hits[:limit]]


# ---------------------------------------------------------------- 직원 현황 / 기업 개황
def cached(name, fetch, keep=True):
    path = os.path.join(CACHE, name)
    if keep and os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    data = fetch()
    if keep:
        os.makedirs(CACHE, exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False)
    return data


def employees(corp_code, year):
    """사업보고서(reprt_code 11011) 직원 현황. 정상 응답과 확정된 '자료 없음'만 디스크에 보관합니다."""
    path = os.path.join(CACHE, f"emp_{corp_code}_{year}.json")
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            return json.load(f)
    d = dart_json("empSttus.json", corp_code=corp_code, bsns_year=str(year), reprt_code="11011")
    data = {"status": d.get("status"), "message": d.get("message"), "items": d.get("list", [])}
    # 올해·작년 보고서는 아직 안 나왔을 수 있으니 '자료 없음'은 보관하지 않습니다
    if data["status"] == "000" or (data["status"] == "013" and year <= datetime.now().year - 2):
        os.makedirs(CACHE, exist_ok=True)
        with open(path, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False)
    return data


def company(corp_code):
    def fetch():
        d = dart_json("company.json", corp_code=corp_code)
        if d.get("status") != "000":
            raise Upstream(DART_STATUS.get(d.get("status"), d.get("message", "DART 오류")))
        keep = ("corp_name", "corp_cls", "stock_code", "induty_code", "acc_mt", "ceo_nm", "est_dt", "hm_url")
        return {k: d.get(k) for k in keep}

    return cached(f"co_{corp_code}.json", fetch)


# ---------------------------------------------------------------- HTTP
class Handler(SimpleHTTPRequestHandler):
    def __init__(self, *a, **kw):
        super().__init__(*a, directory=STATIC, **kw)

    def log_message(self, fmt, *args):
        pass

    def send_json(self, obj, code=200):
        body = json.dumps(obj, ensure_ascii=False).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        u = urllib.parse.urlsplit(self.path)
        if not u.path.startswith("/api/"):
            return super().do_GET()
        q = dict(urllib.parse.parse_qsl(u.query))
        try:
            if u.path == "/api/status":
                return self.send_json({"server": True, "live": bool(state["key"])})
            if not state["key"]:
                return self.send_json({"error": "OpenDART 인증키가 없습니다"}, 400)
            if u.path == "/api/search":
                return self.send_json({"results": search_corps(q.get("q", ""))})
            if u.path == "/api/employees":
                code = q.get("corp_code", "")
                if not re.fullmatch(r"\d{8}", code):
                    return self.send_json({"error": "corp_code 가 올바르지 않습니다"}, 400)
                years = [int(y) for y in re.findall(r"\d{4}", q.get("years", q.get("year", "")))][:11]
                out = {}
                for y in years:
                    d = employees(code, y)
                    d["status_text"] = DART_STATUS.get(d.get("status"), d.get("message"))
                    out[str(y)] = d
                return self.send_json({"corp_code": code, "years": out})
            if u.path == "/api/company":
                code = q.get("corp_code", "")
                if not re.fullmatch(r"\d{8}", code):
                    return self.send_json({"error": "corp_code 가 올바르지 않습니다"}, 400)
                return self.send_json(company(code))
            return self.send_json({"error": "없는 주소입니다"}, 404)
        except Upstream as e:
            return self.send_json({"error": str(e)}, 502)
        except Exception as e:  # noqa: BLE001
            return self.send_json({"error": f"서버 오류: {e}"}, 500)

    def do_POST(self):
        if self.path != "/api/key":
            return self.send_json({"error": "없는 주소입니다"}, 404)
        try:
            n = int(self.headers.get("Content-Length", "0"))
            key = json.loads(self.rfile.read(n) or b"{}").get("key", "").strip()
        except (ValueError, json.JSONDecodeError):
            key = ""
        if not re.fullmatch(r"[0-9a-fA-F]{40}", key):
            return self.send_json({"error": "인증키는 40자리 영문·숫자입니다"}, 400)
        old = state["key"]
        state["key"] = key
        try:
            d = dart_json("company.json", corp_code="00126380")
            if d.get("status") != "000":
                raise Upstream(DART_STATUS.get(d.get("status"), d.get("message", "DART 오류")))
            load_corps()
        except Exception as e:  # noqa: BLE001  (연결 실패·형식 오류 모두 이전 키로 되돌림)
            state["key"] = old
            return self.send_json({"error": str(e) if isinstance(e, Upstream) else f"확인 실패: {e}"}, 400)
        with open(KEY_FILE, "w", encoding="utf-8") as f:
            f.write(key)
        return self.send_json({"ok": True, "live": True})


def lan_ip():
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        return s.getsockname()[0]
    except OSError:
        return "127.0.0.1"
    finally:
        s.close()


def main():
    ap = argparse.ArgumentParser(description="연봉 인사이트 로컬 서버")
    ap.add_argument("--port", type=int, default=8788)
    ap.add_argument("--lan", action="store_true", help="같은 네트워크의 다른 기기에서도 접속 허용")
    ap.add_argument("--key", help="OpenDART 인증키 (40자리)")
    ap.add_argument("--no-browser", action="store_true")
    a = ap.parse_args()

    key = a.key or os.environ.get("DART_API_KEY")
    if not key and os.path.exists(KEY_FILE):
        key = open(KEY_FILE, encoding="utf-8").read().strip()
    state["key"] = key or None

    host = "0.0.0.0" if a.lan else "127.0.0.1"
    srv = ThreadingHTTPServer((host, a.port), Handler)
    url = f"http://127.0.0.1:{a.port}"
    print("연봉 인사이트 실행 중 →", url)
    if a.lan:
        print("다른 기기에서 접속:", f"http://{lan_ip()}:{a.port}")
    print("실시간 DART 조회:", "켜짐" if state["key"] else "꺼짐 (화면 오른쪽 위 '스냅샷' 버튼을 눌러 인증키를 넣으세요)")
    print("끝내려면 이 창을 닫거나 Ctrl+C")
    if not a.no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        srv.serve_forever()
    except KeyboardInterrupt:
        pass


if __name__ == "__main__":
    sys.exit(main())

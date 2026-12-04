#!/usr/bin/env python3
"""tools/raw/*.tsv (DART 사업보고서 '직원 등 현황' 원본 값) → static/data/snapshot.js

TSV 열: 회사, corp_code, 종목코드, 접수번호, 성별, 사업부문, 정규직, 계약직, 합계, 평균근속, 연간급여총액, 1인평균급여
값은 DART 응답 문자열을 그대로 옮겼습니다(가공은 앱의 calc.js 에서 한 번만 합니다).
"""
import csv, glob, json, os, re
from datetime import datetime, timedelta, timezone

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "static", "data", "snapshot.js")

INDUSTRY = {
    "전자·반도체": ["삼성전자", "SK하이닉스", "LG전자", "삼성전기", "LG디스플레이", "LG이노텍", "한화비전", "DB하이텍"],
    "2차전지": ["삼성SDI", "LG에너지솔루션", "SK온", "SK아이이테크놀로지", "롯데에너지머티리얼즈", "포스코퓨처엠", "에코프로비엠"],
    "자동차": ["현대자동차", "기아", "현대모비스", "현대위아", "HL만도", "한국타이어앤테크놀로지"],
    "정유·화학": ["SK이노베이션", "S-Oil", "LG화학", "SK에너지", "GS칼텍스", "HD현대오일뱅크", "SKC", "SK케미칼", "롯데케미칼", "롯데정밀화학",
               "한화솔루션", "효성티앤씨", "코오롱인더스트리", "금호석유화학", "KCC", "태광산업"],
    "중공업·철강·방산": ["POSCO홀딩스", "현대제철", "HD현대중공업", "한화에어로스페이스", "삼성중공업", "한화오션", "HD한국조선해양", "HD현대일렉트릭",
                   "HD건설기계", "HD현대마린솔루션", "한화시스템", "한화엔진", "현대로템", "현대비앤지스틸", "두산에너빌리티", "두산밥캣",
                   "두산로보틱스", "LS ELECTRIC", "효성중공업", "고려아연", "SK오션플랜트"],
    "IT·플랫폼": ["NAVER", "카카오", "삼성에스디에스", "LG씨엔에스", "현대오토에버", "포스코DX", "롯데이노베이트", "카카오페이"],
    "게임": ["엔씨소프트", "크래프톤", "넷마블", "카카오게임즈"],
    "통신": ["SK텔레콤", "KT", "LG유플러스", "LG헬로비전", "KT스카이라이프"],
    "은행": ["KB국민은행", "신한은행", "하나은행", "우리은행", "IBK기업은행", "카카오뱅크"],
    "증권": ["미래에셋증권", "NH투자증권", "삼성증권", "키움증권", "한국투자증권", "KB증권", "신한투자증권", "하나증권", "한화투자증권"],
    "보험": ["삼성생명", "삼성화재", "DB손해보험", "한화생명", "한화손해보험", "교보생명", "미래에셋생명", "현대해상"],
    "카드·캐피탈": ["삼성카드", "현대카드", "현대캐피탈", "신한카드", "KB국민카드", "롯데카드"],
    "유통·소비재": ["이마트", "CJ제일제당", "KT&G", "아모레퍼시픽", "롯데쇼핑", "롯데칠성음료", "롯데웰푸드", "롯데하이마트", "LG생활건강", "GS리테일",
                "신세계", "신세계인터내셔날", "신세계푸드", "CJ프레시웨이", "호텔신라", "SK네트웍스", "포스코인터내셔널", "현대백화점", "한섬"],
    "건설": ["현대건설", "삼성물산", "삼성E&A", "GS건설", "DL이앤씨", "대우건설", "HDC현대산업개발"],
    "제약·바이오": ["삼성바이오로직스", "셀트리온", "셀트리온제약", "SK바이오사이언스", "SK바이오팜"],
    "운송": ["대한항공", "HMM", "현대글로비스", "CJ대한통운", "한진", "진에어", "아시아나항공"],
    "미디어·엔터": ["제일기획", "이노션", "CJ ENM", "CJ CGV", "스튜디오드래곤", "하이브"],
    "에너지·공기업": ["한국전력", "SK가스"],
    "서비스·기타": ["에스원", "멀티캠퍼스", "롯데렌탈"],
    "지주회사": ["SK", "SK스퀘어", "SK디스커버리", "LG", "롯데지주", "한화", "HD현대", "GS", "CJ", "두산", "LS", "한진칼", "DL", "효성", "OCI홀딩스",
             "KB금융", "신한지주", "하나금융지주", "우리금융지주"],
}

# 기업집단(그룹). 공정거래위원회 기업집단 기준으로, 소속이 분명한 회사만 묶었습니다.
GROUP = {
    "삼성": ["삼성전자", "삼성전기", "삼성SDI", "삼성에스디에스", "삼성바이오로직스", "삼성생명", "삼성화재", "삼성증권", "삼성물산", "삼성카드",
           "삼성중공업", "삼성E&A", "에스원", "제일기획", "호텔신라", "멀티캠퍼스"],
    "SK": ["SK하이닉스", "SK이노베이션", "SK텔레콤", "SK", "SK스퀘어", "SKC", "SK케미칼", "SK바이오사이언스", "SK바이오팜", "SK네트웍스", "SK가스",
           "SK디스커버리", "SK아이이테크놀로지", "SK오션플랜트", "SK에너지", "SK온"],
    "현대자동차": ["현대자동차", "기아", "현대모비스", "현대제철", "현대건설", "현대글로비스", "현대로템", "현대위아", "현대오토에버", "현대비앤지스틸",
              "이노션", "현대캐피탈", "현대카드"],
    "LG": ["LG전자", "LG에너지솔루션", "LG화학", "LG유플러스", "LG", "LG디스플레이", "LG이노텍", "LG생활건강", "LG헬로비전", "LG씨엔에스"],
    "롯데": ["롯데지주", "롯데쇼핑", "롯데케미칼", "롯데칠성음료", "롯데웰푸드", "롯데정밀화학", "롯데에너지머티리얼즈", "롯데이노베이트", "롯데렌탈",
           "롯데하이마트", "롯데카드"],
    "한화": ["한화에어로스페이스", "한화", "한화솔루션", "한화오션", "한화생명", "한화손해보험", "한화시스템", "한화투자증권", "한화엔진", "한화비전"],
    "HD현대": ["HD현대중공업", "HD현대", "HD한국조선해양", "HD현대일렉트릭", "HD건설기계", "HD현대마린솔루션", "HD현대오일뱅크"],
    "GS": ["GS", "GS건설", "GS리테일", "GS칼텍스"],
    "신세계": ["이마트", "신세계", "신세계인터내셔날", "신세계푸드"],
    "CJ": ["CJ", "CJ제일제당", "CJ대한통운", "CJ ENM", "CJ CGV", "스튜디오드래곤", "CJ프레시웨이"],
    "KT": ["KT", "KT스카이라이프"],
    "포스코": ["POSCO홀딩스", "포스코인터내셔널", "포스코퓨처엠", "포스코DX"],
    "카카오": ["카카오", "카카오뱅크", "카카오페이", "카카오게임즈"],
    "네이버": ["NAVER"],
    "두산": ["두산", "두산에너빌리티", "두산밥캣", "두산로보틱스"],
    "LS": ["LS", "LS ELECTRIC"],
    "한진": ["한진칼", "대한항공", "한진", "진에어", "아시아나항공"],
    "DL": ["DL", "DL이앤씨"],
    "효성": ["효성", "효성중공업", "효성티앤씨"],
    "미래에셋": ["미래에셋증권", "미래에셋생명"],
    "셀트리온": ["셀트리온", "셀트리온제약"],
    "DB": ["DB손해보험", "DB하이텍"],
    "현대백화점": ["현대백화점", "한섬"],
    "KB금융": ["KB금융", "KB국민은행", "KB증권", "KB국민카드"],
    "신한금융": ["신한지주", "신한은행", "신한카드", "신한투자증권"],
    "하나금융": ["하나금융지주", "하나은행", "하나증권"],
    "우리금융": ["우리금융지주", "우리은행"],
    "농협": ["NH투자증권"],
    "한국투자금융": ["한국투자증권"],
    "교보생명보험": ["교보생명"],
    "영풍": ["고려아연"],
    "HL": ["HL만도"],
    "코오롱": ["코오롱인더스트리"],
    "OCI": ["OCI홀딩스"],
    "금호석유화학": ["금호석유화학"],
    "HDC": ["HDC현대산업개발"],
    "KCC": ["KCC"],
    "중흥건설": ["대우건설"],
    "에쓰오일": ["S-Oil"],
    "아모레퍼시픽": ["아모레퍼시픽"],
    "크래프톤": ["크래프톤"],
    "넷마블": ["넷마블"],
    "HMM": ["HMM"],
    "에코프로": ["에코프로비엠"],
    "한국앤컴퍼니": ["한국타이어앤테크놀로지"],
    "하이브": ["하이브"],
    "현대해상": ["현대해상"],
    "태광": ["태광산업"],
    "KT&G": ["KT&G"],
    "다우키움": ["키움증권"],
    "그룹 미분류": ["엔씨소프트"],
    "공기업·국책": ["한국전력", "IBK기업은행"],
}

NOTES = {
    "POSCO홀딩스": "지주회사 본사 인력만 집계됩니다. 철강 사업회사 (주)포스코는 비상장이고 사업보고서를 내지 않아 수록하지 못했습니다.",
    "HD현대중공업": "1인 평균 급여를 따로 공시하지 않아, 연간 급여 총액을 인원으로 나눠 계산했습니다. 2019년 물적분할로 새로 생긴 법인이라 평균 근속이 짧게 공시된 것으로 보입니다.",
    "이마트": "정규직 안에 단시간 근로자가 포함돼 있습니다(여성 1,685명, 남성 163명). 그래서 여성 평균 급여가 낮게 나옵니다.",
    "롯데쇼핑": "정규직 안에 단시간 근로자가 많이 포함돼 있습니다(할인점 여성 5,251명 등). 그래서 여성 평균 급여가 낮게 나옵니다.",
    "CJ CGV": "단시간 근로자가 많습니다(정규직 중 1,808명, 계약직 중 1,249명). 1인 평균 급여는 회사가 공시한 값이며 급여 총액 ÷ 인원과 크게 다릅니다.",
    "GS리테일": "수퍼 부문 여성의 연간 급여 총액이 35억 원으로 공시돼 1인 평균(4,100만 원)과 맞지 않습니다. 공시 오기로 보이며, 평균 급여는 공시된 1인 평균을 썼습니다.",
    "SK이노베이션": "2024년 11월 SK E&S 합병 이후 E&S CIC를 따로 공시합니다.",
    "삼성전자": "사업부문(DX·DS)별 급여는 공시하지 않고 성별 합계만 공시합니다.",
    "LG전자": "사업부문별 급여는 공시하지 않고 성별 합계만 공시합니다.",
    "삼성전기": "사업부문별 급여는 공시하지 않고 성별 합계만 공시합니다.",
    "삼성물산": "사업부문별 급여는 공시하지 않고 성별 합계만 공시합니다.",
    "삼성E&A": "공시 원문에 '기타' 부문 두 행이 모두 '남'으로 적혀 있습니다(두 번째 행은 여성으로 보입니다). 공시값 그대로 반영해 여성 값은 화공·비화공 부문만으로 계산됩니다.",
    "한화생명": "공시된 합계(남 1,464명, 여 1,330명)가 정규직+계약직 합과 다릅니다. 공시값 그대로 둡니다.",
    "한국전력": "공기업입니다. 정규직 중 단시간 근로자 1,165명이 포함돼 있습니다.",
    "KB국민은행": "비상장 법인이지만 채권 발행으로 사업보고서를 제출합니다. 지주회사(KB금융)가 아니라 은행 법인 기준입니다.",
    "신한은행": "비상장 법인(은행 법인 기준)입니다.",
    "하나은행": "비상장 법인(은행 법인 기준)입니다.",
    "우리은행": "비상장 법인(은행 법인 기준)입니다.",
    "한국투자증권": "비상장 법인(증권사 법인 기준)입니다.",
    "키움증권": "위탁매매 부문 남성 평균(3.9억 원)은 인원 72명의 소규모 부문 값입니다.",
    "CJ": "지주회사 본사 인력 64명입니다. 남성 1인 평균 9.4억 원은 공시값 그대로이며, 고액 보수자가 포함된 소수 인력의 평균이라 일반 직원 연봉으로 보기 어렵습니다.",
    "SK스퀘어": "공시 비고: 미등기임원 9명(남 8, 여 1)이 직원 수에 포함돼 평균이 높게 나옵니다.",
    "GS": "공시 비고: 미등기임원 포함 값입니다. 미등기임원을 빼면 평균 급여는 1억 1,900만 원입니다.",
    "KT스카이라이프": "공시 비고: 미등기임원 9명이 포함된 값입니다.",
    "KCC": "공시 원문에서 여성 행의 부문명이 '-'로 적혀 있어, 바로 위 남성 행의 부문(영업·생산·관리·연구) 순서대로 맞췄습니다.",
    "태광산업": "공시 원문에서 여성 행의 부문명이 따옴표(\")로 적혀 있어, 바로 위 남성 행의 부문에 맞췄습니다.",
    "KB금융": "평균 근속은 지주 근속이며, 괄호 안 값은 공시에 함께 적힌 그룹 내 통산 근속입니다.",
    "신한지주": "평균 근속은 지주 근속이며, 괄호 안 값은 공시에 함께 적힌 그룹 내 통산 근속입니다.",
    "우리금융지주": "평균 근속은 지주 근속이며, 괄호 안 값은 공시에 함께 적힌 그룹 내 통산 근속입니다.",
    "신세계푸드": "DART 기준 현재 비상장 법인으로 분류돼 있습니다.",
    "HD건설기계": "옛 HD현대건설기계입니다. DART에 HD건설기계로 등록돼 있습니다.",
    "HDC현대산업개발": "DART 등록 사명은 IPARK현대산업개발입니다.",
    "두산밥캣": "국내 본사 인력만 집계됩니다. 인력 대부분은 해외 종속회사에 있습니다.",
    "에코프로비엠": "운영직 여성 행은 공시값이 비어 있어 제외했습니다.",
    "SK온": "비상장 법인이지만 사업보고서를 제출합니다.",
    "SK에너지": "비상장 법인(SK이노베이션 자회사)이지만 사업보고서를 제출합니다.",
    "GS칼텍스": "비상장 법인이지만 사업보고서를 제출합니다.",
    "HD현대오일뱅크": "비상장 법인이지만 사업보고서를 제출합니다.",
}
ALIASES = {
    "HDC현대산업개발": ["IPARK현대산업개발", "현대산업개발", "아이파크"],
    "HD건설기계": ["HD현대건설기계", "현대건설기계"],
    "LG씨엔에스": ["LG CNS", "엘지씨엔에스"],
    "삼성에스디에스": ["삼성SDS"],
    "KT": ["케이티"],
    "KT&G": ["케이티앤지"],
    "S-Oil": ["에쓰오일", "에스오일"],
    "엔씨소프트": ["NC", "엔씨"],
    "LS ELECTRIC": ["LS일렉트릭", "엘에스일렉트릭"],
    "코오롱인더스트리": ["코오롱인더"],
    "SK바이오팜": ["에스케이바이오팜"],
    "SK온": ["에스케이온"],
    "KB증권": ["케이비증권"],
    "KB국민카드": ["케이비국민카드"],
    "교보생명": ["교보생명보험"],
    "HD현대오일뱅크": ["에이치디현대오일뱅크", "현대오일뱅크"],
    "삼성화재": ["삼성화재해상보험"],
    "한국전력": ["한국전력공사", "한전"],
    "KB국민은행": ["국민은행"],
    "IBK기업은행": ["기업은행"],
}
SMALL = 100  # 직원 수가 이보다 적으면 업권·그룹 평균에서 뺍니다 (지주회사 본사 등)

companies = {}
for f in sorted(glob.glob(os.path.join(HERE, "raw", "b*.tsv"))):
    for r in csv.reader(open(f, encoding="utf-8"), delimiter="\t"):
        if not r or r[0].startswith("#"):
            continue
        name, code, stock, rcept, sex, div, rgl, cnt, sm, ten, tot, avg = r
        c = companies.setdefault(name, {"name": name, "corp_code": code, "stock_code": stock,
                                        "rcept_no": rcept, "year": 2025, "rows": []})
        c["rows"].append({"sexdstn": sex, "fo_bbm": div, "rgllbr_co": rgl, "cnttk_co": cnt, "sm": sm,
                          "avrg_cnwk_sdytrn": ten, "fyer_salary_totamt": tot, "jan_salary_am": avg})

ind_of = {n: k for k, v in INDUSTRY.items() for n in v}
grp_of = {n: k for k, v in GROUP.items() for n in v}
for label, m in (("업권", ind_of), ("그룹", grp_of)):
    missing = set(companies) - set(m)
    extra = set(m) - set(companies)
    assert not missing and not extra, (label, missing, extra)
assert set(NOTES) <= set(companies), set(NOTES) - set(companies)
for n, c in companies.items():
    c["industry"] = ind_of[n]
    c["group"] = grp_of[n]
    if n in NOTES:
        c["note"] = NOTES[n]
    if n in ALIASES:
        c["aliases"] = ALIASES[n]

# ---------------------------------------------------------------- 일괄 수집 결과 합치기 (tools/bulk/collected.json)
# 손으로 옮긴 172곳은 업권·그룹·주석을 그대로 쓰고, 행 값은 API 원본으로 바꿉니다(옮겨 적기 오류 제거).
# 나머지 회사는 업종코드(KSIC)로 업권을, 대규모기업집단현황공시로 그룹을, 매출·자산으로 규모를 정합니다.

KSIC_INDUSTRY = [  # 앞자리가 긴 것부터 맞춥니다
    ("64992", "지주회사"), ("2820", "2차전지"), ("2042", "유통·소비재"), ("5821", "게임"),
    ("641", "은행"), ("6612", "증권"), ("661", "증권"), ("649", "카드·캐피탈"), ("65", "보험"), ("66", "증권"), ("64", "카드·캐피탈"),
    ("26", "전자·반도체"), ("30", "자동차"), ("19", "정유·화학"), ("20", "정유·화학"), ("22", "정유·화학"),
    ("24", "중공업·철강·방산"), ("25", "중공업·철강·방산"), ("27", "중공업·철강·방산"), ("28", "중공업·철강·방산"),
    ("29", "중공업·철강·방산"), ("31", "중공업·철강·방산"), ("21", "제약·바이오"),
    ("58", "IT·플랫폼"), ("62", "IT·플랫폼"), ("63", "IT·플랫폼"), ("61", "통신"),
    ("59", "미디어·엔터"), ("60", "미디어·엔터"), ("713", "미디어·엔터"), ("90", "미디어·엔터"),
    ("10", "유통·소비재"), ("11", "유통·소비재"), ("12", "유통·소비재"), ("13", "유통·소비재"), ("14", "유통·소비재"),
    ("15", "유통·소비재"), ("45", "유통·소비재"), ("46", "유통·소비재"), ("47", "유통·소비재"), ("55", "유통·소비재"), ("56", "유통·소비재"),
    ("41", "건설"), ("42", "건설"), ("49", "운송"), ("50", "운송"), ("51", "운송"), ("52", "운송"),
    ("35", "에너지·공기업"), ("36", "에너지·공기업"),
    ("16", "기타 제조"), ("17", "기타 제조"), ("18", "기타 제조"), ("23", "기타 제조"), ("32", "기타 제조"), ("33", "기타 제조"), ("34", "기타 제조"),
]


def industry_from_ksic(code):
    code = str(code or "")
    for pre, ind in KSIC_INDUSTRY:
        if code.startswith(pre):
            return ind
    return "서비스·기타"


# 중소기업기본법 시행령 별표 1: 업종별 평균매출액 기준(억 원). 2자리 KSIC 중분류 기준
SME_LIMIT = {}
for codes, lim in (
    ("14 15 17 24 28 32 35", 1500),
    ("01 02 03 05 06 07 08 10 12 13 16 19 20 22 25 26 29 30 31 41 42 45 46 47", 1000),
    ("11 18 21 23 27 33 36 37 38 39 49 50 51 52 58 59 60 61 62 63", 800),
    ("34 70 71 72 73 74 75 86 87 90 91 94 95 96", 600),
    ("55 56 64 65 66 68 76 85", 400),
):
    for c in codes.split():
        SME_LIMIT[c] = lim

# 공공기관(중견·중소 기준이 적용되지 않음)
PUBLIC = {"한국전력공사", "한국가스공사", "한국지역난방공사", "한전KPS", "한국전력기술", "강원랜드", "기업은행", "그랜드코리아레저", "한국전력", "IBK기업은행"}


def size_class(c):
    if c.get("big_group_member"):
        return "대기업"
    if c["name"] in PUBLIC or c.get("dart_name") in PUBLIC:
        return "공공기관"
    fin = c.get("fin") or {}
    rev, assets = fin.get("revenue"), fin.get("assets")
    if rev is None and assets is None:
        return "규모 미상"
    lim = SME_LIMIT.get(str(c.get("induty_code") or "")[:2], 1000) * 1e8
    if (assets or 0) >= 5000e8 or (rev or 0) >= lim:
        return "중견기업"
    return "중소기업"


def compact(rows):
    keys = ("sexdstn", "fo_bbm", "rgllbr_co", "cnttk_co", "sm", "avrg_cnwk_sdytrn", "fyer_salary_totamt", "jan_salary_am")
    return [[str(r.get(k) or "").strip() for k in keys] for r in rows]


def num(s):
    s = str(s or "").replace(",", "").strip()
    return None if s in ("", "-") else float(s) if re.fullmatch(r"-?[\d.]+", s) else None


bulk_path = os.path.join(HERE, "bulk", "collected.json")
PARTIAL = False
verify = []
by_code = {c["corp_code"]: c for c in companies.values()}
for c in companies.values():
    c["size"] = "대기업" if c["group"] not in ("공기업·국책", "그룹 미분류") else ("공공기관" if c["group"] == "공기업·국책" else None)
    c["curated"] = True
final = list(companies.values())

if os.path.exists(bulk_path):
    bulk = json.load(open(bulk_path, encoding="utf-8"))
    PARTIAL = bool(bulk.get("partial"))
    GROUP_RENAME = json.load(open(os.path.join(HERE, "group_rename.json"), encoding="utf-8")) if os.path.exists(os.path.join(HERE, "group_rename.json")) else {}
    final = []
    seen = set()
    for b in bulk["companies"]:
        if not b.get("rows"):
            continue
        cur = by_code.get(b["corp_code"])
        if cur:
            # 손으로 옮긴 값과 API 원본 대조
            mine = ((r["sexdstn"], r["fo_bbm"].replace(" ", ""), num(r["sm"]), num(r["jan_salary_am"])) for r in cur["rows"])
            api = ((r.get("sexdstn"), str(r.get("fo_bbm") or "").replace(" ", "").replace("\n", ""), num(r.get("sm")), num(r.get("jan_salary_am"))) for r in b["rows"])
            m_s = {(x[0], x[2], x[3]) for x in mine}
            a_s = {(x[0], x[2], x[3]) for x in api}
            if not m_s <= a_s:
                verify.append(f"{cur['name']}: 수기 {sorted(m_s - a_s, key=str)} / API {sorted(a_s - m_s, key=str)[:6]}")
            c = dict(cur)
            c["rows"] = b["rows"] if cur["name"] not in ("KCC", "태광산업", "에코프로비엠", "삼성E&A") else cur["rows"]
            c["rcept_no"] = b.get("rcept_no") or cur["rcept_no"]
            c["size"] = "대기업" if b.get("big_group_member") else (cur["size"] or size_class({**b, "name": cur["name"]}))
            seen.add(b["corp_code"])
        else:
            name = re.sub(r"\(주\)|㈜|주식회사", "", b.get("name") or "").strip()
            g = b.get("group")
            g = GROUP_RENAME.get(g, g) if g else None
            c = {"name": name, "corp_code": b["corp_code"], "stock_code": b.get("stock_code") or "", "rcept_no": b.get("rcept_no"),
                 "year": bulk["fiscal_year"], "rows": b["rows"],
                 "industry": industry_from_ksic(b.get("induty_code")) if b.get("induty_code") else ("분류 중" if PARTIAL else "서비스·기타"),
                 "group": g or ("대기업집단(이름 미확인)" if b.get("big_group_member") else None),
                 "size": size_class({**b, "name": name}), "auto": True}
            if PARTIAL and c["size"] == "규모 미상":
                c["size"] = "분류 중"
        c["ksic"] = b.get("induty_code")
        fin = b.get("fin") or {}
        if fin:
            c["fin"] = {k: round(v / 1e8) for k, v in fin.items()}  # 억 원
        final.append(c)
    for c in companies.values():  # API 에 없던 수기 회사는 그대로 유지
        if c["corp_code"] not in seen:
            final.append(c)
    with open(os.path.join(HERE, "bulk", "verify.txt"), "w", encoding="utf-8") as f:
        f.write("\n".join(verify) or "수기 입력값이 모두 API 원본과 일치합니다.\n")
    print("수기 대조 불일치:", len(verify))

# 임원 보수 (tools/bulk/exec.json): 금액은 공시 원본 단위 그대로 두고 앱(calc.js)에서 원 단위로 맞춥니다
ex_path = os.path.join(HERE, "bulk", "exec.json")
if os.path.exists(ex_path):
    ex = json.load(open(ex_path, encoding="utf-8"))["companies"]
    for c in final:
        e = ex.get(c["corp_code"])
        if not e:
            continue
        o = {}
        if e.get("reg"):
            o["g"] = [e["reg"]["n"], e["reg"]["total"], e["reg"]["avg"]]
        if e.get("unreg"):
            o["u"] = [e["unreg"]["n"], e["unreg"]["total"], e["unreg"]["avg"]]
        if e.get("top"):
            o["t"] = [[x["nm"], x["pos"], x["amt"]] for x in e["top"][:10]]
        if o:
            c["ex"] = o

for c in final:
    c["r"] = compact(c.pop("rows"))
    c.pop("curated", None)

INDUSTRIES_ALL = list(INDUSTRY) + ["기타 제조"] + (["분류 중"] if PARTIAL else [])
groups_all = list(GROUP) + sorted({c["group"] for c in final if c.get("group") and c["group"] not in GROUP})
data = {
    "source": "금융감독원 전자공시시스템(DART) 사업보고서 「직원 등 현황」 (OpenDART empSttus)",
    "fiscal_year": 2025,
    # 일괄 수집 결과가 있으면 수집이 끝난 시각(collected.json 저장 시각)을 한국시간으로 적습니다
    "collected": (datetime.fromtimestamp(os.path.getmtime(bulk_path), timezone(timedelta(hours=9))).strftime("%Y-%m-%d %H:%M")
                  if os.path.exists(bulk_path) else "2026-11-30"),
    "industries": INDUSTRIES_ALL,
    "groups": groups_all,
    "sizes": ["대기업", "중견기업", "중소기업", "공공기관", "규모 미상"] + (["분류 중"] if PARTIAL else []),
    "partial": PARTIAL,
    "small": SMALL,
    "skipped": [l.rstrip("\n").split("\t") for l in open(os.path.join(HERE, "skipped.tsv"), encoding="utf-8") if l.strip()],
    "companies": sorted(final, key=lambda c: (INDUSTRIES_ALL.index(c["industry"]) if c["industry"] in INDUSTRIES_ALL else 99, c["name"])),
}
with open(OUT, "w", encoding="utf-8") as fp:
    fp.write("// 자동 생성 파일: tools/build_snapshot.py 로 다시 만드세요.\n")
    fp.write("window.SNAPSHOT = " + json.dumps(data, ensure_ascii=False, separators=(",", ":")) + ";\n")
print(len(final), "companies →", os.path.relpath(OUT), f"{os.path.getsize(OUT) / 1e6:.1f}MB")

# ---------------------------------------------------------------- 분기 실적 (tools/bulk/fin_quarterly.json → static/data/fin.js)
fq_path = os.path.join(HERE, "bulk", "fin_quarterly.json")
if os.path.exists(fq_path):
    fq = json.load(open(fq_path, encoding="utf-8"))
    y0, y1, y2 = fq["years"]
    periods = [f"{yy}Q{q}" for yy in (y0, y1) for q in (1, 2, 3, 4)] + [f"{y2}Q{q}" for q in (1, 2, 3)]
    fy = [f"{y0}FY", f"{y1}FY"]
    mm = lambda v: None if v is None else round(v / 1e6)  # 백만 원
    keep = {c["corp_code"] for c in final}
    out = {}
    for corp, d in fq["companies"].items():
        if corp not in keep:
            continue
        p = d["p"]
        q = [[mm(p.get(k, {}).get(m)) for m in ("revenue", "op", "net")] for k in periods + fy]
        if not any(v is not None for row in q for v in row):
            continue
        last_bs = next((k for k in reversed([f"{y1}FY"] + [f"{y2}Q{i}" for i in (1, 2, 3)]) if p.get(k, {}).get("assets") is not None), None)
        bs = [mm(p[last_bs].get(m)) for m in ("assets", "liab", "equity")] if last_bs else None
        out[corp] = {"fs": d["fs"], "q": q, "bs": bs, "bsAt": last_bs}
    FOUT = os.path.join(os.path.dirname(OUT), "fin.js")
    with open(FOUT, "w", encoding="utf-8") as fp:
        fp.write("// 자동 생성 파일: tools/build_snapshot.py 로 다시 만드세요. 단위: 백만 원\n")
        fp.write("window.FIN = " + json.dumps({"periods": periods + fy, "collected": datetime.fromtimestamp(os.path.getmtime(fq_path), timezone(timedelta(hours=9))).strftime("%Y-%m-%d %H:%M"),
                                              "c": out}, ensure_ascii=False, separators=(",", ":")) + ";\n")
    print(len(out), "companies →", os.path.relpath(FOUT), f"{os.path.getsize(FOUT) / 1e6:.1f}MB")

# ---------------------------------------------------------------- 고용 추이 (tools/bulk/emp_hist.json → static/data/hist.js)
eh_path = os.path.join(HERE, "bulk", "emp_hist.json")
if os.path.exists(eh_path):
    eh = json.load(open(eh_path, encoding="utf-8"))
    keep = {c["corp_code"] for c in final}
    out = {corp: {p: compact(rows) for p, rows in d.items()} for corp, d in eh["companies"].items() if corp in keep}
    HOUT = os.path.join(os.path.dirname(OUT), "hist.js")
    with open(HOUT, "w", encoding="utf-8") as fp:
        fp.write("// 자동 생성 파일: tools/build_snapshot.py 로 다시 만드세요.\n")
        fp.write("window.HIST = " + json.dumps({"periods": eh["periods"],
                                               "collected": datetime.fromtimestamp(os.path.getmtime(eh_path), timezone(timedelta(hours=9))).strftime("%Y-%m-%d %H:%M"),
                                               "c": out}, ensure_ascii=False, separators=(",", ":")) + ";\n")
    print(len(out), "companies →", os.path.relpath(HOUT), f"{os.path.getsize(HOUT) / 1e6:.1f}MB")

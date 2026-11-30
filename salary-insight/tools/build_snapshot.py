#!/usr/bin/env python3
"""tools/raw/*.tsv (DART 사업보고서 '직원 등 현황' 원본 값) → static/data/snapshot.js

TSV 열: 회사, corp_code, 종목코드, 접수번호, 성별, 사업부문, 정규직, 계약직, 합계, 평균근속, 연간급여총액, 1인평균급여
값은 DART 응답 문자열을 그대로 옮겼습니다(가공은 앱의 calc.js 에서 한 번만 합니다).
"""
import csv, glob, json, os

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "static", "data", "snapshot.js")

INDUSTRY = {
    "전자·반도체": ["삼성전자", "SK하이닉스", "LG전자", "삼성전기"],
    "2차전지": ["삼성SDI", "LG에너지솔루션"],
    "자동차": ["현대자동차", "기아", "현대모비스"],
    "정유·화학": ["SK이노베이션", "S-Oil", "LG화학"],
    "중공업·철강·방산": ["POSCO홀딩스", "현대제철", "HD현대중공업", "한화에어로스페이스"],
    "IT·플랫폼": ["NAVER", "카카오", "삼성에스디에스"],
    "게임": ["엔씨소프트", "크래프톤", "넷마블"],
    "통신": ["SK텔레콤", "KT", "LG유플러스"],
    "은행": ["KB국민은행", "신한은행", "하나은행", "우리은행", "IBK기업은행", "카카오뱅크"],
    "증권": ["미래에셋증권", "NH투자증권", "삼성증권", "키움증권", "한국투자증권"],
    "보험": ["삼성생명", "삼성화재", "DB손해보험"],
    "유통·소비재": ["이마트", "CJ제일제당", "KT&G", "아모레퍼시픽"],
    "건설": ["현대건설"],
    "제약·바이오": ["삼성바이오로직스", "셀트리온"],
    "운송": ["대한항공", "HMM"],
    "에너지·공기업": ["한국전력"],
}
NOTES = {
    "POSCO홀딩스": "지주회사 본사 인력만 집계됩니다. 철강 사업회사 (주)포스코는 별도 법인입니다.",
    "HD현대중공업": "1인 평균 급여를 따로 공시하지 않아, 연간 급여 총액을 인원으로 나눠 계산했습니다. 2019년 물적분할로 새로 생긴 법인이라 평균 근속이 짧게 공시된 것으로 보입니다.",
    "이마트": "정규직 안에 단시간 근로자가 포함돼 있습니다(여성 1,685명, 남성 163명). 그래서 여성 평균 급여가 낮게 나옵니다.",
    "SK이노베이션": "2024년 11월 SK E&S 합병 이후 E&S CIC를 따로 공시합니다.",
    "삼성전자": "사업부문(DX·DS)별 급여는 공시하지 않고 성별 합계만 공시합니다.",
    "LG전자": "사업부문별 급여는 공시하지 않고 성별 합계만 공시합니다.",
    "삼성전기": "사업부문별 급여는 공시하지 않고 성별 합계만 공시합니다.",
    "한국전력": "공기업입니다. 정규직 중 단시간 근로자 1,165명이 포함돼 있습니다.",
    "KB국민은행": "비상장 법인이지만 채권 발행으로 사업보고서를 제출합니다. 지주회사(KB금융)가 아니라 은행 법인 기준입니다.",
    "신한은행": "비상장 법인(은행 법인 기준)입니다.",
    "하나은행": "비상장 법인(은행 법인 기준)입니다.",
    "우리은행": "비상장 법인(은행 법인 기준)입니다.",
    "한국투자증권": "비상장 법인(증권사 법인 기준)입니다.",
    "키움증권": "위탁매매 부문 남성 평균(3.9억 원)은 인원 72명의 소규모 부문 값입니다.",
}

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
missing = set(companies) - set(ind_of)
assert not missing, missing
for n, c in companies.items():
    c["industry"] = ind_of[n]
    if n in NOTES:
        c["note"] = NOTES[n]

data = {
    "source": "금융감독원 전자공시시스템(DART) 사업보고서 「직원 등 현황」 (OpenDART empSttus)",
    "fiscal_year": 2025,
    "collected": "2026-11-30",
    "industries": list(INDUSTRY),
    "companies": sorted(companies.values(), key=lambda c: (list(INDUSTRY).index(c["industry"]), c["name"])),
}
with open(OUT, "w", encoding="utf-8") as fp:
    fp.write("// 자동 생성 파일: tools/build_snapshot.py 로 다시 만드세요.\n")
    fp.write("window.SNAPSHOT = " + json.dumps(data, ensure_ascii=False, indent=1) + ";\n")
print(len(companies), "companies →", os.path.relpath(OUT))

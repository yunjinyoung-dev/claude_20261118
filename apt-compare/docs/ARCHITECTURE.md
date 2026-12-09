# 아파트 비교 웹앱 — 구조 설계 (1단계)

## 1. 폴더 구조

`✅` = 구현됨, 나머지는 해당 단계에서 추가.

```
apt-compare/
├─ .env.example                  ✅ 키 목록 (복사해서 .env.local)
├─ docs/ARCHITECTURE.md          ✅ 이 문서
└─ src/
   ├─ app/                       ── 화면 + Route Handler (Next.js App Router)
   │  ├─ layout.tsx, globals.css ✅
   │  ├─ page.tsx                ✅ 메인 대시보드 (검색 → 뉴스 → 최근 본 단지)
   │  ├─ complex/[id]/page.tsx  ✅ 단지 상세 (?years=1|3|5&area=85)
   │  ├─ compare/page.tsx        ✅ 비교 (?c=단지ID~평형~색,...&area=85&years=3&metric=pyeong)
   │  └─ api/                    ── 외부 API는 전부 여기서만 호출 (키 노출 없음)
   │     ├─ complexes/route.ts   ✅ 단지 검색 ?q=마포 래미안[&lawdCd=11440]
   │     ├─ complexes/[id]/route.ts ✅ 단지 정보 + 매매·전월세 거래 (?years=1~5)
   │     └─ news/route.ts        ✅ 뉴스 다이제스트 ?interest=마포구,마포&word=재건축
   ├─ domain/                    ── 순수 로직 (React·fetch 없음 → 단위 테스트 쉬움)
   │  ├─ types.ts                ✅ 핵심 모델
   │  ├─ format.ts               ✅ 억/만원, %, "n분 전"
   │  ├─ area.ts                 ✅ 전용면적 → 평형 그룹
   │  ├─ aggregate.ts            ✅ 월별 중위가·최근가·1년 전 대비
   │  ├─ regions.ts              ✅ 검색어 → 시군구·법정동·단지명 분해
   │  ├─ dates.ts, api.ts        ✅ 날짜 유틸, API 응답 타입
   │  ├─ compare.ts, palette.ts  ✅ 비교 URL 형식, 가까운 평형, 단지 색
   │  └─ metrics/                ✅ floor.ts(층별 시세), insights.ts(호가 괴리율·전고점·전세가율·거래량·층 보정·가성비·예산·비교 문장)
   ├─ providers/                 ── 외부 데이터 소스 (인터페이스 + 구현)
   │  ├─ transactions/types.ts   ✅ TransactionProvider
   │  │  ├─ molit.ts, parse.ts   ✅ 국토부 실거래 (매매·전월세, XML/JSON)
   │  │  └─ sample.ts            ✅ 키 없을 때 예시 데이터
   │  ├─ complex/types.ts        ✅ ComplexProvider, ComplexInfoEnricher
   │  │  (단지 목록은 server/complex-service.ts에서 거래 데이터로 생성)
   │  ├─ listings/types.ts       ✅ ListingProvider + 네이버부동산 검색 링크
   │  │  └─ manual.ts            ✅ ManualListingProvider (localStorage) — 직접 입력 + 붙여넣기(domain/listing-paste.ts: 사용자가 복사한 매물 글자를 브라우저에서 정리, 서버 전송·자동 수집 없음)
   │  └─ news/
   │     ├─ types.ts             ✅ NewsProvider
   │     ├─ keywords.ts          ✅ 검색어·탭·카테고리 규칙
   │     ├─ naver.ts             ✅ NaverNewsProvider (최대 1,000건/검색어, 어제 0시까지)
   │     ├─ rss.ts               ✅ RssNewsProvider (기본 꺼짐, NEWS_RSS_FEEDS로 켬)
   │     ├─ sample.ts            ✅ 예시 기사 (USE_SAMPLE_DATA=1 + 키 없음)
   │     ├─ press.ts             ✅ 원문 도메인 → 언론사명
   │     (병렬 수집·10분 캐시: server/news-service.ts, 중복 제거·분류·키워드: domain/news.ts)
   ├─ server/
   │  ├─ env.ts                  ✅ 서버 전용 키 접근 (server-only)
   │  ├─ cache.ts                ✅ 월 단위 캐시 정책 + 동시 호출 제한
   │  ├─ regions.ts              ✅ 시군구 표 (src/data/regions.json)
   │  └─ complex-service.ts      ✅ 검색·상세 조립, 오류 → HTTP 응답
   ├─ store/                     ── 클라이언트 상태 (localStorage)
   │     ✅ local.ts, recent.ts(최근 본 단지), complex-meta.ts(세대수 직접 입력) · compare.ts(비교함, 최대 5개, 색 고정)
   └─ components/
      ├─ ui/                        Skeleton, Toast, FormulaTip(계산식 툴팁), Empty/ErrorState, Delta(▲▼)
      ├─ search/  complex/  news/  compare/  insights/(✅ 인사이트 카드·예산 계산기)
```

## 2. 데이터 흐름

```
[브라우저]                             [Next 서버 Route Handler]               [외부]
검색창 ─ /api/complexes?q= ──────────▶ ComplexProvider ─▶ TransactionProvider ─▶ 국토부 API
단지 상세 ─ /api/complexes/[id] ─────▶   (시군구×월 단위 조회, 캐시)
뉴스 ─ /api/news ────────────────────▶ NewsAggregator ─▶ NaverNewsProvider ───▶ 네이버 검색 API
                                                    └▶ RssNewsProvider(확장) ─▶ 언론사 RSS
매물 호가 ◀─▶ ManualListingProvider (localStorage, 서버 안 거침)
비교 바구니·최근 본 단지 ◀─▶ localStorage + URL 쿼리
```

인사이트 계산(`domain/metrics`)은 서버가 내려준 월별 집계 + 클라이언트의 매물 호가를 합쳐 **브라우저에서** 계산합니다.
(호가가 브라우저에만 있으므로)

## 3. 주요 설계 결정

| 항목 | 결정 | 이유 |
|---|---|---|
| 금액 단위 | 만원 정수 | 공공데이터 원본 단위. 포맷은 화면에서만 |
| 단지 ID | 실거래 API의 `aptSeq` (예: `11440-123`) | 매매·전월세를 묶는 공식 키. 앞 5자리 = 조회용 시군구 코드 |
| 조회 단위 | 시군구(LAWD_CD 5자리) × 계약년월 | API가 이 단위만 지원. "법정동코드"의 앞 5자리 |
| 캐싱 | 지난 2개월 이전: 7일 / 최근 2개월: 6시간 / 뉴스: 10분 | 실거래 신고기한이 30일이라 최근 달은 계속 늘어남 |
| 평형 | 전용면적 반올림 정수로 그룹 (84.97·84.99 → 85) | 같은 평형 비교 기준 |
| 시세 대표값 | 월별 **중위가**, 해제 거래 제외 | 평균은 저층·특이거래에 흔들림 |
| 전세/월세 | 월세금 0 → 전세. 전세가율은 전세만 사용 | |
| 매물 | ListingProvider 인터페이스, 지금은 직접 입력만 | 크롤링 금지. 제휴 API 생기면 구현체만 교체 |
| 뉴스 | NewsProvider 인터페이스, `Promise.allSettled` | 키워드 하나가 실패해도 나머지 표시, 전체 실패해도 대시보드 동작 |
| 키 보안 | `server/env.ts`에 `server-only` | 클라이언트에서 import하면 빌드 실패 |

## 4. 미리 알려드리는 제약 (확인 부탁)

1. **세대수**: 실거래가 API에는 세대수가 없습니다. MVP에서는 비어 있거나 직접 입력하고,
   원하시면 *공동주택관리정보시스템(K-apt) 기본정보 API*를 `ComplexInfoEnricher`로 붙입니다
   (공공데이터포털에서 별도 활용신청 필요, 단지명 매칭이 100% 정확하지는 않음).
2. **단지 검색**: 전국 단지명 검색 API가 공식적으로 없어, 국토부 실거래(상세) 자료로 **전국 단지 목록**
   `src/data/complex-index.json`을 만들어 앱에 내장합니다 (최근 12개월 매매가 있었던 단지, 약 3만 곳).
   - "헬리오시티", "래미안"처럼 **단지명만** 쳐도 전국에서 찾습니다. "서초 래미안"처럼 지역을 붙이면 좁혀집니다.
   - 도로명주소("방화대로45길 32")·지번("방화동 875")으로도 찾습니다. 흔히 부르는 이름("동부센트레빌2단지")과 실거래 표기("방화동동부센트레빌(875번지)")가 다를 때 유용.
   - "송파", "잠실"처럼 **지역만** 치면 그 구·동의 단지 목록, "강서"처럼 여러 곳이면 지역 선택 칩.
   - 목록에 없는 신축 등은 "지역 + 단지명"으로 검색하면 해당 구의 실시간 거래에서 찾습니다.
   - 목록 갱신: `node scripts/build-complex-index.mjs` (처음 약 3,100회 호출, 10분 안팎). 받은 달은 `scripts/.cache/rtms/`에
     저장해 두고 다시 돌리면 최근 2개월과 실패한 달만 새로 받는다. 같은 실행에서 조건 검색용 `src/data/complex-market.json`
     (단지별 법정동코드, 평형별 12개월 중위가·거래 수·최근 거래가)도 만든다.
   - 세대수: `node scripts/build-households.mjs` — 건축물대장 총괄표제부를 법정동 단위로 받아 지번으로 맞춰
     `src/data/complex-households.json`을 만든다. 동이 하나뿐인 단지는 지번별 표제부를 하루 `SINGLE_LIMIT`(기본 3,000)건까지
     조회하고, 다시 돌리면 캐시(`scripts/.cache/ledger/`)를 이어 쓴다.
   - **조건으로 찾기** (`/finder`, `/api/finder`): 위 세 파일을 합쳐 지역(시군구 다중)·가격대·평형·세대수·연식으로 거른다.
     같은 항목 안은 "또는", 항목끼리는 "그리고". 가격·평형은 같은 평형에서 함께 맞아야 한다.
3. **언론사명**: 네이버 뉴스 검색 API 응답에는 언론사명이 없어 원문 링크 도메인으로 매핑합니다
   (모르는 도메인은 도메인을 그대로 표시).
4. **어제 대비 기사 수**: 검색 API는 키워드당 최근 최대 100건(페이지 넘기면 1,000건)까지라,
   "수집된 기사 중 오늘/어제 발행 건수"로 계산합니다. 전체 기사 수가 아닌 추세 지표입니다.
5. **5년 차트**: 단지 5개가 서로 다른 구라면 5개 구 × 60개월 × 매매·전월세 = 최대 600회 호출입니다.
   월 단위 캐시로 두 번째부터는 빠르지만 첫 로딩이 느릴 수 있어, 기본 기간은 **3년**으로 두고 5년은 눌렀을 때 불러옵니다.
   (공공데이터 개발계정 일일 트래픽 1만 건 기준)
6. **층별 시세**: 저층(1~5층) / 중층 / 고층(단지 내 최고층 상위 1/3)으로 나눕니다. 단지 최고층은 거래 데이터에서 관측된 최고층으로 추정합니다.

## 5. 지역표 갱신

`src/data/regions.json`은 행정표준코드관리시스템의 「법정동코드 전체자료」(txt)로 만듭니다.
행정구역이 바뀌면 새 파일을 받아 `node scripts/build-regions.mjs <파일>`로 다시 생성하세요.
(하위 구가 있는 시는 구 단위로만 들어갑니다. 최근 구가 새로 생긴 화성시·부천시 등은 개편 전 거래가 옛 코드로 조회될 수 있습니다.)

## 6. 실행 / 테스트

```bash
cd apt-compare
npm install
cp .env.example .env.local   # DATA_GO_KR_SERVICE_KEY에 공공데이터 Decoding 키 (없으면 예시 데이터로 동작)
npm run dev                  # http://localhost:3000
npm test                     # 단위 테스트 (금액 포맷·응답 파싱·지역 검색·집계)
npm run typecheck
```

키가 있어도 예시 데이터로 보고 싶으면 `.env.local`에 `USE_SAMPLE_DATA=1`.

## 7. 배포 (Vercel)

현재 배포 주소: https://apt-compare-ten.vercel.app (Vercel CLI + 배포 토큰으로 배포)

CLI로 다시 배포: `cd apt-compare && vercel deploy --prod` (Vercel 프로젝트 `apt-compare`, 키는 프로젝트 환경변수에 저장됨)

GitHub 연동으로 바꾸고 싶다면 아래 순서:

1. vercel.com 에 GitHub 계정으로 가입 → **Add New… → Project** → `claude_20261118` 저장소 **Import**
2. **Root Directory**를 `apt-compare`로 지정 (Framework는 Next.js 자동 인식)
3. **Environment Variables**에 `DATA_GO_KR_SERVICE_KEY` (뉴스: `NAVER_APIHUB_KEY_ID`, `NAVER_APIHUB_KEY` — 네이버클라우드 NAVER API HUB 키. 예전 개발자센터 키라면 `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET`) 추가 → Deploy
4. 앱이 개발 브랜치에 있으므로 **Settings → Environments → Production → Branch Tracking**을 개발 브랜치로 바꾸고 다시 배포
5. 이후 그 브랜치에 push하면 자동으로 다시 배포됩니다.

`vercel.json`에서 서버 함수 지역을 서울(`icn1`)로 고정했습니다 (국내 공공 API 응답 속도·접속 차단 대비).

## 지수 띠 (기본 야후 파이낸스 · 한투 키가 있으면 한투 · 토스는 MARKET_PROVIDER=toss)

- 야후: `src/providers/market/yahoo.ts`, 키 없음·비공식(개인용). `v8/finance/chart/{^KS11,^KQ11,^GSPC,^IXIC,^DJI,KRW=X}?interval=5m&range=1d`의 meta.regularMarketPrice / previousClose

- 토스증권은 허용 IP 등록이 필수라 Vercel(나가는 IP가 바뀜)에서는 `ip-not-allowed`로 막힌다. KIS 키가 있으면 KIS를 쓴다.

- 토스증권: `TOSS_CLIENT_ID`, `TOSS_CLIENT_SECRET` → `src/providers/market/toss.ts` (스펙 v1.2.32)
  - 토큰 `POST /oauth2/token`(form). client당 유효 토큰 1개라 재발급하면 이전 토큰이 즉시 무효 → 발급을 한 번으로 합치고(인스턴스 내),
    데이터 캐시로 인스턴스 간 공유, 401이면 이미 바뀐 토큰을 쓰거나 한 번만 재발급
  - 코스피·코스닥·국고채 3년: `GET /api/v1/market-indicators/prices` (심볼 카탈로그 8종, 해외 지수 없음)
  - 미국: 지수 API가 없어 추종 ETF `SPY·QQQ·DIA` 현재가 `GET /api/v1/prices` (화면에 ETF 표시)
  - 전일 대비: 일봉 2개 중 두 번째 봉 종가(30분 캐시). 원/달러: `GET /api/v1/exchange-rate` 매매기준율, 24시간 전 대비

### 한국투자증권 KIS (기본)

- 키: `KIS_APP_KEY`, `KIS_APP_SECRET` (서버 환경변수만, `.env.local` / Vercel Environment Variables)
- `src/providers/market/kis.ts`: 접근토큰(`/oauth2/tokenP`, 1분당 1회 발급 제한 → 12시간 단위로 데이터 캐시에 보관해 재사용),
  국내 지수 `FHPUP02100000`(코스피 0001 · 코스닥 1001), 해외 지수·환율 `FHKST03030100`(SPX · COMP · .DJI · FX@KRW)
- `src/server/market-service.ts`: 장중 15초 / 장 마감 5분 서버 캐시, `/api/market`
- `src/components/home/IndexTicker.tsx`: 화면이 보일 때만 장중 15초마다 갱신. 키가 없으면 띠를 숨긴다

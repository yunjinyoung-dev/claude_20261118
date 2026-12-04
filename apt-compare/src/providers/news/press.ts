/** 원문 링크 도메인 → 언론사명. 네이버 검색 API 응답에 언론사명이 없어 도메인으로 판별한다. */
const PRESS: Record<string, string> = {
  "hankyung.com": "한국경제", "mk.co.kr": "매일경제", "biz.chosun.com": "조선비즈", "chosun.com": "조선일보",
  "joongang.co.kr": "중앙일보", "joins.com": "중앙일보", "donga.com": "동아일보", "hani.co.kr": "한겨레",
  "khan.co.kr": "경향신문", "kmib.co.kr": "국민일보", "seoul.co.kr": "서울신문", "segye.com": "세계일보",
  "munhwa.com": "문화일보", "hankookilbo.com": "한국일보", "yna.co.kr": "연합뉴스", "yonhapnewstv.co.kr": "연합뉴스TV",
  "newsis.com": "뉴시스", "news1.kr": "뉴스1", "edaily.co.kr": "이데일리", "mt.co.kr": "머니투데이",
  "sedaily.com": "서울경제", "fnnews.com": "파이낸셜뉴스", "asiae.co.kr": "아시아경제", "heraldcorp.com": "헤럴드경제",
  "ajunews.com": "아주경제", "etoday.co.kr": "이투데이", "newspim.com": "뉴스핌", "dailian.co.kr": "데일리안",
  "inews24.com": "아이뉴스24", "etnews.com": "전자신문", "bizwatch.co.kr": "비즈니스워치", "businesspost.co.kr": "비즈니스포스트",
  "kbs.co.kr": "KBS", "imbc.com": "MBC", "biz.sbs.co.kr": "SBS Biz", "sbs.co.kr": "SBS", "jtbc.co.kr": "JTBC",
  "ytn.co.kr": "YTN", "mbn.co.kr": "MBN", "ichannela.com": "채널A", "tvchosun.com": "TV조선", "wowtv.co.kr": "한국경제TV",
  "nocutnews.co.kr": "노컷뉴스", "ohmynews.com": "오마이뉴스", "pressian.com": "프레시안", "sisajournal.com": "시사저널",
  "ebn.co.kr": "EBN", "metroseoul.co.kr": "메트로신문", "viva100.com": "브릿지경제", "enewstoday.co.kr": "이뉴스투데이",
  "newdaily.co.kr": "뉴데일리", "dt.co.kr": "디지털타임스", "kukinews.com": "쿠키뉴스", "nspna.com": "NSP통신",
  "joseilbo.com": "조세일보", "cnbnews.com": "CNB뉴스", "thebell.co.kr": "더벨", "newsway.co.kr": "뉴스웨이",
  "ddaily.co.kr": "디지털데일리", "econovill.com": "이코노믹리뷰", "ekn.kr": "에너지경제", "g-enews.com": "글로벌이코노믹",
  "busan.com": "부산일보", "kookje.co.kr": "국제신문", "imaeil.com": "매일신문", "yeongnam.com": "영남일보",
  "kwnews.co.kr": "강원일보", "jjan.kr": "전북일보", "kyeonggi.com": "경기일보", "kgnews.co.kr": "경기신문",
  "incheonilbo.com": "인천일보", "joongdo.co.kr": "중도일보", "daejonilbo.com": "대전일보", "ksilbo.co.kr": "경상일보",
  "knnews.co.kr": "경남신문", "ihalla.com": "한라일보", "kyongbuk.co.kr": "경북일보", "news.naver.com": "네이버뉴스",
};
const DOMAINS = Object.keys(PRESS).sort((a, b) => b.length - a.length);

export function pressFromUrl(url: string): string {
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase();
  } catch {
    return "알 수 없음";
  }
  const d = DOMAINS.find((dom) => host === dom || host.endsWith(`.${dom}`));
  return d ? PRESS[d] : host.replace(/^(www|m|news)\./, "");
}

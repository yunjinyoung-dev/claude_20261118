import "server-only";

/** 서버 전용 환경변수 접근. 클라이언트 번들에 import되면 빌드 에러가 난다(server-only). */
function read(name: string): string | undefined {
  const v = process.env[name];
  return v && v.trim() ? v.trim() : undefined;
}

export const serverEnv = {
  dataGoKrKey: () => read("DATA_GO_KR_SERVICE_KEY"),
  naverClientId: () => read("NAVER_CLIENT_ID"),
  naverClientSecret: () => read("NAVER_CLIENT_SECRET"),
  // 2026-07 이후 신규 발급: 네이버클라우드 NAVER API HUB
  naverHubKeyId: () => read("NAVER_APIHUB_KEY_ID"),
  naverHubKey: () => read("NAVER_APIHUB_KEY"),
  // 토스증권 Open API (지수 시세, 우선 사용)
  tossClientId: () => read("TOSS_CLIENT_ID"),
  tossClientSecret: () => read("TOSS_CLIENT_SECRET"),
  // 한국투자증권 KIS Developers (지수 시세, 토스 키가 없을 때)
  kisAppKey: () => read("KIS_APP_KEY"),
  kisAppSecret: () => read("KIS_APP_SECRET"),
};

export function configStatus() {
  return {
    molit: Boolean(serverEnv.dataGoKrKey()) && process.env.USE_SAMPLE_DATA !== "1",
    naverNews:
      Boolean(serverEnv.naverHubKeyId() && serverEnv.naverHubKey()) ||
      Boolean(serverEnv.naverClientId() && serverEnv.naverClientSecret()),
    /** 무료 RSS(구글 뉴스·국토부)는 키 없이 동작 */
    market: Boolean(serverEnv.tossClientId() && serverEnv.tossClientSecret()) || Boolean(serverEnv.kisAppKey() && serverEnv.kisAppSecret()),
    news: process.env.NEWS_FREE_SOURCES !== "0" && process.env.USE_SAMPLE_DATA !== "1",
  };
}

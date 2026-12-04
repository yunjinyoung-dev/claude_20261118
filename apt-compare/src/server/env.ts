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
};

export function configStatus() {
  return {
    molit: Boolean(serverEnv.dataGoKrKey()) && process.env.USE_SAMPLE_DATA !== "1",
    naverNews: Boolean(serverEnv.naverClientId() && serverEnv.naverClientSecret()),
  };
}

import type { MetadataRoute } from "next";

/** 홈 화면에 추가하면 주소창 없이 앱처럼 열리도록 */
export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "아파트 비교",
    short_name: "아파트비교",
    description: "실거래가 기반 아파트 비교와 부동산·경제 뉴스",
    start_url: "/",
    display: "standalone",
    background_color: "#f2f4f6",
    theme_color: "#f2f4f6",
    lang: "ko",
    icons: [
      { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
      { src: "/icon-maskable.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}

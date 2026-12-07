import { compressToEncodedURIComponent, decompressFromEncodedURIComponent } from "lz-string";

/**
 * 네이버부동산 단지 링크 다루기.
 * 네이버 내부 단지번호는 공공데이터에 없어 자동으로 알 수 없으므로,
 * 사용자가 네이버부동산에서 단지 페이지 주소를 한 번 복사해 붙여넣으면 번호를 꺼내 저장한다.
 *
 * 인식하는 주소:
 *  - fin.land.naver.com/map?layer=…  (layer = lz-string 압축 JSON: [{"id":"complex_detail","params":{"complexId":8959},…}])
 *  - fin.land.naver.com/complexes/8959
 *  - new.land.naver.com/complexes/8959
 *  - m.land.naver.com/complex/info/8959
 */
export function parseNaverComplexNo(input: string): string | null {
  const text = input.trim();
  let url: URL;
  try {
    url = new URL(text.startsWith("http") ? text : `https://${text}`);
  } catch {
    return /^\d{2,9}$/.test(text) ? text : null;
  }
  if (!/(^|\.)land\.naver\.com$/.test(url.hostname)) return null;
  const path = url.pathname.match(/\/complex(?:es)?\/(?:info\/)?(\d+)/);
  if (path) return path[1];
  const layer = url.searchParams.get("layer");
  if (layer) {
    try {
      const json = JSON.parse(decompressFromEncodedURIComponent(layer) ?? "null");
      const found = (Array.isArray(json) ? json : []).find((l: { params?: { complexId?: unknown } }) => l?.params?.complexId != null);
      if (found) return String(found.params.complexId);
    } catch {
      /* 형식이 다르면 아래로 */
    }
  }
  const q = url.searchParams.get("complexNo") ?? url.searchParams.get("complexId");
  return q && /^\d+$/.test(q) ? q : null;
}

/** 단지번호 → 네이버부동산(fin.land) 단지 화면. tab: article(매물) | transaction(실거래) */
export function naverComplexUrl(complexNo: string, tab: "article" | "transaction" = "article"): string {
  const layer = compressToEncodedURIComponent(JSON.stringify([{ id: "complex_detail", params: { complexId: Number(complexNo) }, searchParams: { tab } }]));
  return `https://fin.land.naver.com/map?layer=${layer}`;
}

/** 단지번호를 아직 모를 때: 네이버 통합검색 (부동산 단지 정보 상자에서 네이버부동산으로 이동) */
export function naverSearchUrl(query: string): string {
  return `https://search.naver.com/search.naver?query=${encodeURIComponent(query)}`;
}

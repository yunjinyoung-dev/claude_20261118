import { describe, expect, it } from "vitest";
import { jibunFromKaptAddr, splitJibun, toBuildingRatios, toComplexExtra } from "./complex-extra";

describe("toComplexExtra", () => {
  it("K-apt 기본·상세정보를 정리한다", () => {
    const e = toComplexExtra(
      { codeHeatNm: "개별난방", codeHallNm: "계단식", kaptBcompany: "동부건설(주)", kaptTopFloor: "16", kaptBaseFloor: "2", kaptMparea60: "5.0", kaptMparea85: "278.0", kaptMparea135: "124.0", kaptMparea136: "0.0", kaptTarea: "68326.65" },
      { kaptdPcnt: "19", kaptdPcntu: "521", kaptdEcnt: "26", subwayLine: "5호선", subwayStation: "방화", kaptdWtimesub: "5~10분이내", welfareFacility: "관리사무소, 노인정, 어린이놀이터", groundElChargerCnt: "0", undergroundElChargerCnt: "13" },
      407,
    );
    expect(e.parking).toEqual({ total: 540, ground: 19, underground: 521, perHousehold: 1.33 });
    expect(e.areaMix).toEqual({ le60: 5, le85: 278, le135: 124, gt135: 0 });
    expect(e.subway).toEqual({ line: "5호선", station: "방화", walk: "5~10분이내" });
    expect(e.welfare).toEqual(["관리사무소", "노인정", "어린이놀이터"]);
    expect(e.evChargers).toBe(13);
    expect(e.topFloor).toBe(16);
  });
  it("빈 괄호·역 이름 정리", () => {
    const e = toComplexExtra({}, { subwayStation: "송파역", convenientFacility: "관공서() 병원() 대형상가(하나로마트) 공원()", educationFacility: "초등학교(치현) 고등학교(강서공)", welfareFacility: "노인정, 기타" }, 1);
    expect(e.subway?.station).toBe("송파");
    expect(e.convenience).toBe("관공서 · 병원 · 대형상가(하나로마트) · 공원");
    expect(e.education).toBe("초등학교(치현) · 고등학교(강서공)");
    expect(e.welfare).toEqual(["노인정"]);
  });
  it("상세정보가 없어도 동작", () => {
    const e = toComplexExtra({ codeHeatNm: "지역난방" }, undefined, 100);
    expect(e.heating).toBe("지역난방");
    expect(e.parking).toBeUndefined();
    expect(e.subway).toBeUndefined();
  });
});

describe("지번", () => {
  it("번·지 4자리", () => {
    expect(splitJibun("875")).toEqual({ bun: "0875", ji: "0000", mountain: false });
    expect(splitJibun("479-12")).toEqual({ bun: "0479", ji: "0012", mountain: false });
    expect(splitJibun("방화동")).toBeNull();
  });
  it("K-apt 주소에서", () => {
    expect(jibunFromKaptAddr("서울특별시 강서구 방화동 875 방화동부센트레빌")).toBe("875");
    expect(jibunFromKaptAddr("서울특별시 송파구 가락동 479-1 헬리오시티아파트")).toBe("479-1");
  });
});

describe("toBuildingRatios", () => {
  it("총괄표제부 우선", () => {
    expect(toBuildingRatios([{ vlRat: "285.43", bcRat: "19.9", platArea: "336000" }], [{ vlRat: "100" }])).toMatchObject({ status: "ok", far: 285.4, bcr: 19.9, siteArea: 336000 });
  });
  it("없으면 표제부", () => {
    expect(toBuildingRatios([], [{ vlRat: "0" }, { vlRat: "249.9", bcRat: "17" }])).toMatchObject({ far: 249.9, bcr: 17 });
    expect(toBuildingRatios([], []).status).toBe("not_found");
  });
  it("같은 지번의 부속 건물보다 공동주택 우선", () => {
    const r = toBuildingRatios([], [
      { vlRat: "143.09", mainPurpsCdNm: "노유자시설", hhldCnt: "1" },
      { vlRat: "255.1", mainPurpsCdNm: "공동주택", hhldCnt: "60" },
    ]);
    expect(r).toMatchObject({ far: 255.1 });
  });
});

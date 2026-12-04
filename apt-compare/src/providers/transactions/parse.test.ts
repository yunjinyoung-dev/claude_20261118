import { describe, expect, it } from "vitest";
import { parseResponse, toRentRow, toTradeRow } from "./parse";

const TRADE_XML = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<response><header><resultCode>000</resultCode><resultMsg>OK</resultMsg></header>
<body><items>
<item><aptDong> </aptDong><aptNm>테스트아파트</aptNm><aptSeq>11440-123</aptSeq><buildYear>2014</buildYear>
<cdealDay> </cdealDay><cdealType> </cdealType><dealAmount>    145,000</dealAmount><dealDay>7</dealDay>
<dealMonth>10</dealMonth><dealYear>2024</dealYear><dealingGbn>중개거래</dealingGbn><excluUseAr>84.97</excluUseAr>
<floor>12</floor><jibun>123</jibun><roadNm>마포대로</roadNm><sggCd>11440</sggCd><umdNm>아현동</umdNm></item>
<item><aptNm>테스트아파트</aptNm><aptSeq>11440-123</aptSeq><cdealDay>24.10.20</cdealDay><cdealType>O</cdealType>
<dealAmount>150,000</dealAmount><dealDay>15</dealDay><dealMonth>10</dealMonth><dealYear>2024</dealYear>
<excluUseAr>59.99</excluUseAr><floor>3</floor><umdNm>아현동</umdNm><jibun>123</jibun></item>
</items><numOfRows>1000</numOfRows><pageNo>1</pageNo><totalCount>2</totalCount></body></response>`;

const AUTH_ERROR = `<OpenAPI_ServiceResponse><cmmMsgHeader><errMsg>SERVICE ERROR</errMsg>
<returnAuthMsg>SERVICE_KEY_IS_NOT_REGISTERED_ERROR</returnAuthMsg><returnReasonCode>30</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>`;

describe("parseResponse", () => {
  it("매매 XML", () => {
    const p = parseResponse(TRADE_XML);
    expect(p.error).toBeNull();
    expect(p.totalCount).toBe(2);
    const [a, b] = p.items.map((it) => toTradeRow(it, "11440")!);
    expect(a).toMatchObject({ complexId: "11440-123", date: "2024-10-07", price: 145000, areaKey: 85, floor: 12, canceled: false, buildYear: 2014, dong: undefined });
    expect(b).toMatchObject({ canceled: true, canceledDate: "2024-10-20", areaKey: 60 });
  });

  it("인증키 오류", () => {
    expect(parseResponse(AUTH_ERROR).error).toEqual(["30", "SERVICE_KEY_IS_NOT_REGISTERED_ERROR"]);
  });

  it("JSON 응답 + 단일 item 객체", () => {
    const json = JSON.stringify({
      response: {
        header: { resultCode: "000", resultMsg: "OK" },
        body: { totalCount: 1, items: { item: { aptNm: "전세단지", umdNm: "공덕동", jibun: "1", dealYear: 2024, dealMonth: 3, dealDay: 2, deposit: "50,000", monthlyRent: 0, excluUseAr: 59.9, floor: 5, contractType: "갱신" } } },
      },
    });
    const p = parseResponse(json);
    const r = toRentRow(p.items[0], "11440")!;
    expect(r).toMatchObject({ kind: "jeonse", deposit: 50000, monthlyRent: 0, contractType: "갱신", date: "2024-03-02" });
    // aptSeq가 없으면 대체 ID
    expect(r.complexId.startsWith("11440-x")).toBe(true);
  });
});

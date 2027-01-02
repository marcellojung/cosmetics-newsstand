import { deepStrictEqual as eq, ok as assert, throws } from "node:assert";
import {
  collect,
  detail,
  hosts,
  mergeSanctions,
  parseNews,
  parsePage,
} from "./functions/newsstand-seoul/index.ts";
function sample(id = "1", total = 1, category = "C") {
  return `<select name="searchTypeCode"><option selected value="${category}">화장품</option></select>
총 ${total}건 <table><tbody><tr><td>1</td><td><span class="s-th">업체명</span>
<a href="getItem?searchTypeCode=C&amp;dispsApplySeq=${id}">예시</a></td>
<td></td><td>광고 &lt;제한&gt; A&amp;B</td><td>2027-01-01</td><td>2027-02-01</td></tr></tbody></table>`;
}
Deno.test("literal punctuation and filter validation", () => {
  const { rows } = parsePage(sample());
  eq((rows[0] as Record<string, unknown>).action, "광고 <제한> A&B");
  throws(() => parsePage(sample("2", 1, "A")));
  throws(() => parsePage(sample().replace("02-01", "02-31")));
  throws(() => detail("<table><tr><td>업체명</td><td>다른 회사</td></tr></table>", rows[0], "now"));
});
Deno.test("missing and returned preserve detail history and do not duplicate events", () => {
  const old = {
    ...parsePage(sample()).rows[0],
    revision: "old",
    first: "old",
    lastSeen: "old",
    details: [{ revision: "old" }],
  };
  const fresh = parsePage(sample("2")).rows[0];
  const previous = { records: { "1": old }, changes: [], last: "old" };
  const next = mergeSanctions(previous, new Map([["2", fresh]]), "t1");
  const again = mergeSanctions(next, new Map([["2", fresh]]), "t2");
  const back = mergeSanctions(again, new Map([["1", parsePage(sample()).rows[0]], ["2", fresh]]), "t3");
  eq(back.changes.map((c: { event: string }) => c.event), ["new", "missing", "returned"]);
  eq(back.records["1"].details, old.details);
  eq(back.records["1"].first, "old");
});
Deno.test("retry skips healthy feeds and refuses duplicate notice pages", async () => {
  const date = new Date(Date.now() + 32400000).toISOString().slice(0, 10);
  const status = Object.fromEntries(Object.keys(hosts).map((k) => [k, { last: date, error: "" }]));
  const prior = { records: { 1: { first: "old" } }, last: "old", error: "Timeout", changes: [] };
  const data = { news: { status, editions: {} }, sanctions: prior };
  const urls: string[] = [];
  const res = await collect(data, async (u: string) => {
    urls.push(u);
    return sample("1", 2);
  }, true);
  eq(urls.length, 2);
  eq(res.sanctions.error, "Duplicate");
  eq(res.sanctions.last, "old");
  eq(res.sanctions.records, prior.records);
  eq(res.sanctions.changes, []);
});
Deno.test("KCII only publishes public B01 links, with Korean dates", () => {
  const json = JSON.stringify([{
    ID: 123,
    TITLE: "공고 테스트",
    BOARD_CD: "B01",
    REGDATE: "2027-01-01T20:00:00Z",
  }, { ID: 124, TITLE: "숨김", BOARD_CD: "B01", OPEN_YN: "N" }]);
  const rows = parseNews("kcii", "<script>var list = " + JSON.stringify(json) + ";</script>");
  eq(rows.length, 1);
  eq(rows[0].date, "2027-01-02");
  assert(rows[0].url.includes("/123?"));
});

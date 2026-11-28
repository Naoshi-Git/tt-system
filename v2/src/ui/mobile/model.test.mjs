import { test } from "node:test";
import assert from "node:assert/strict";
import { formatMinute, matchesEntry, timetableRows, chronologicalAppearances, collectWarnings, previewIsCurrent } from "./model.ts";

const team = { id: "team-1", name: "北摂大学お祭りダンスサークル　ＡＢＣ", region: "大阪府" };
const entry = { id: "entry-1", eventId: "event", teamId: team.id, block: "B", memberCount: 40, mainJudging: "", parade: "", sub: "", eligibleVenueIds: ["v0", "v1", "v2"], note: "下段のみ", remarks: "移動時間" };
const appearance = (venueId, slotId, minute) => ({ venueId, slotId, minute });
const warning = { code: "interval", entryId: entry.id, slotIds: ["s1", "s2"], message: "出演間隔不足", severity: "warning" };
const view = { team, entry, appearances: [appearance("v0","s2",605),appearance("v2","s1",570),appearance("v1","s3",650)], intervals: [35,45], warnings: [warning] };
const slot = (id, venueId, minute, occupancy = {kind:"empty"}) => ({ id, venueId, minute, occupancy });
const snapshot = { revision: 3, event: { id: "event" }, entries: [view], warnings: [warning, {code:"global",message:"イベント警告",severity:"error"}] };

test("default search returns all; normalized long name and region/note/remarks", () => {
  assert.equal(matchesEntry(view,"",""),true);
  assert.equal(matchesEntry(view,"abc 大阪","B"),true);
  assert.equal(matchesEntry(view,"下段のみ 移動時間",""),true);
  assert.equal(matchesEntry(view,"abc","A"),false);
  assert.equal(matchesEntry(view,"存在しない",""),false);
});
test("actual irregular times, independent venues, multiple slots at same minute", () => {
  const a = slot("s1","v2",570,{kind:"entry",entryId:entry.id});
  const b = slot("s2","v0",605,{kind:"special",label:"休憩",locked:true});
  const c = slot("s3","v1",570);
  const d = slot("s4","v2",570);
  const rows = timetableRows([b,a,c,d,slot("invalid","other",999)],["v0","v1","v2"]);
  assert.deepEqual(rows.map(r=>r.minute),[570,605]);
  assert.deepEqual(rows[0].cells.get("v2"),[a,d]);
  assert.deepEqual(rows[0].cells.get("v1"),[c]);
  assert.equal(rows[0].cells.has("v0"),false);
  assert.equal(rows[1].cells.get("v0")[0].occupancy.label,"休憩");
  assert.equal(formatMinute(570),"09:30");
  assert.equal(formatMinute(605),"10:05");
});
test("appearance order independent of venue and source not mutated", () => {
  assert.deepEqual(chronologicalAppearances(view).map(a=>a.minute),[570,605,650]);
  assert.deepEqual(view.appearances.map(a=>a.minute),[605,570,650]);
});
test("warnings deduplicated and event-level retained", () => {
  const warnings = collectWarnings(snapshot);
  assert.equal(warnings.length,2);
  assert.equal(warnings[1].code,"global");
  const withUnattributed = {...snapshot,entries:[{...view,warnings:[{...warning,entryId:undefined,slotIds:["s2","s1"]}]}]};
  assert.equal(collectWarnings(withUnattributed).length,2);
});
test("import preview must match revision AND event identity", () => {
  assert.equal(previewIsCurrent({revision:3},"event",snapshot),true);
  assert.equal(previewIsCurrent({revision:2},"event",snapshot),false);
  assert.equal(previewIsCurrent({revision:3},"other",snapshot),false);
});

test("shared search covers participation and judging with normalized multi-term AND",()=>{const v={...view,entry:{...entry,mainJudging:"希望する",parade:"参加する【審査あり】",sub:"参加する"}};assert.equal(matchesEntry(v,"希望する 審査あり 大阪","B"),true);assert.equal(matchesEntry(v,"参加する",""),true);assert.equal(matchesEntry(v,"希望しない",""),false);});

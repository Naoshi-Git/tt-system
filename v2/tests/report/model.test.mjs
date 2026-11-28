import test from 'node:test';
import assert from 'node:assert/strict';
import {fixture} from './fixture.mjs';
import {renderReport, reportSummary, publicNeedsConfirmation, suggestedFilename} from '../../src/report/model.ts';
test('public projection excludes private fields, other event and wholly unplaced team',()=>{
  const s=fixture();
  for(const mode of ['venue-public','team-public']){
    const html=renderReport(s,mode,true);
    for(const bad of ['内部地域','内部配慮','内部備考','内部審査','内部編集者','内部変更メモ','内部警告','他イベント非表示','合成チーム083','12345678-1234','abcdef0123456789']) assert.ok(!html.includes(bad),bad);
    for(const ok of ['合成祭典','第 007 版','12345678','abcdef012345','09:07','合成チーム000']) assert.ok(html.includes(ok),ok);
  }
  assert.match(renderReport(s,'team-public'),/調整中/);
  assert.match(renderReport(s,'team-public'),/不参加/);
  assert.match(renderReport(s,'venue-public'),/開会式/);
  assert.ok(publicNeedsConfirmation(s));
});
test('internal totals, full stamp, notes and escaped input; source unchanged',()=>{
  const s=fixture(), before=JSON.stringify(s), html=renderReport(s,'operations-internal',true), sum=reportSummary(s.snapshot);
  assert.equal(sum.teams,84);
  assert.equal(sum.placements,s.stamp.edition.counts.placements);
  assert.equal(sum.waiting,Object.values(s.snapshot.waiting).flat().length);
  assert.equal(sum.warnings,s.snapshot.warnings.length);
  for(const x of ['内部編集者','内部配慮','内部警告','合成チーム083','未配置','12345678-1234-4321-8234-123456789abc',s.stamp.edition.snapshotSha256]) assert.ok(html.includes(x),x);
  assert.ok(!html.includes('<script>'));
  assert.ok(!renderReport(s,'operations-internal').includes('内部編集者'));
  assert.equal(JSON.stringify(s),before);
  assert.equal(suggestedFilename(s,'team-public'),'007_合成版_12345678_team-public.pdf');
});
test('draft and event mismatch fail closed',()=>{
  const s=fixture();
  const draft={snapshot:s.snapshot,stamp:{kind:'draft',createdAt:'2026-11-28T00:00:00Z',sourceRevision:42,snapshotSha256:'a'.repeat(64)}};
  assert.match(renderReport(draft,'team-public'),/草案 revision 42/);
  assert.throws(()=>renderReport({...draft,stamp:{...draft.stamp,sourceRevision:41}},'team-public'));
  s.stamp.edition.eventId='wrong';
  assert.throws(()=>renderReport(s,'team-public'));
});

test('combined internal report orders venue, team, then dense details with colors',()=>{
  const html=renderReport(fixture(),'operations-internal');
  const venue=html.indexOf('<h1>合成祭典・日本語印刷検証 タイムテーブル</h1>');
  const team=html.indexOf('<h1>合成祭典・日本語印刷検証 タイムテーブル［チーム別］</h1>');
  const detail=html.indexOf('<h1>合成祭典・日本語印刷検証 運営用TT・配置検証</h1>');
  assert.ok(venue>=0 && venue<team && team<detail);
  assert.ok(!html.slice(venue,detail).includes('内部配慮'));
  assert.ok(html.slice(detail).includes('内部配慮'));
  assert.match(html,/<td class="short">0:01<\/td>/);
  assert.match(html,/<td class="opening">開会式<\/td>/);
});

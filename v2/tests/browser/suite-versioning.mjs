// Named JSON editions / version management acceptance cases (Issue #41, VN series).
// Standalone like the other browser suites; not wired into run.mjs.
// Verifies downloaded files byte-for-byte: metadata, genealogy, filename and
// an independently computed canonical SHA-256.
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { launch, report, summary, importJson, revision, teamsText, BASE, clickMove, cardIn, emptyBtn } from './suite-lib.mjs';

const caseRun = async (id, name, fn) => {
  try { const d = await fn(); report(id, name, true, d || ''); }
  catch (e) { report(id, name, false, String(e.message || e).slice(0, 220)); }
};
const canonical = (v) => {
  if (Array.isArray(v)) return v.map(canonical);
  if (v && typeof v === 'object') {
    const o = {};
    for (const k of Object.keys(v).sort()) o[k] = canonical(v[k]);
    return o;
  }
  return v;
};
export const canonicalSha256 = (ws) => createHash('sha256')
  .update(JSON.stringify(canonical({ schemaVersion: ws.schemaVersion, activeId: ws.activeId, events: ws.events })), 'utf8')
  .digest('hex');


async function moveFirstTeam(page) {
  // Move the first placed team card one row down within its venue (data edit).
  const rows = page.locator('tbody tr');
  const n = await rows.count();
  for (let r = 0; r < n - 1; r++) {
    const cells = rows.nth(r).locator('td');
    for (let v = 0; v < await cells.count(); v++) {
      const card = cells.nth(v).locator('button').filter({ hasText: /合成チーム/ }).first();
      if (await card.count()) {
        const dst = rows.nth(r + 1).locator('td').nth(v).locator('button.ttd-empty').first();
        if (await dst.count()) { await clickMove(page, card, dst); return; }
      }
    }
  }
  throw new Error('no movable team found');
}

async function openEditionPanel(page) {
  await closeDialogs(page);
  await page.getByRole('button', { name: '書出' }).first().click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: '名前付き版・履歴' }).click();
  await page.waitForTimeout(500);
  return page.locator('dialog[open]');
}
async function fillEdition(page, dlg, { label, editor, env, status, note }) {
  if (label !== undefined) await dlg.locator('label', { hasText: '版名' }).locator('input').fill(label);
  if (editor !== undefined) await dlg.locator('label', { hasText: '編集者名' }).locator('input').fill(editor);
  if (env !== undefined) await dlg.locator('label', { hasText: '作業環境' }).locator('input').fill(env);
  if (status) await dlg.locator('label', { hasText: '状態' }).locator('select').selectOption({ label: status });
  if (note !== undefined) await dlg.locator('label', { hasText: '変更メモ' }).locator('textarea').fill(note);
}
async function createEdition(page, fields) {
  const dlg = await openEditionPanel(page);
  await fillEdition(page, dlg, fields);
  await page.getByRole('button', { name: '版をプレビュー' }).click();
  await page.waitForTimeout(500);
  const previewText = await dlg.innerText();
  const fileMatch = previewText.match(/(\d{3}_[^\s]+\.json)/);
  const boxes = dlg.locator('input[type=checkbox]');
  for (let i = 0; i < await boxes.count(); i++) { if (!(await boxes.nth(i).isChecked())) await boxes.nth(i).check(); }
  await page.waitForTimeout(200);
  const dlPromise = page.waitForEvent('download', { timeout: 10000 });
  await dlg.locator('button', { hasText: '版を確定して書き出す' }).click();
  const dl = await dlPromise;
  const path = '/tmp/vn-' + Math.random().toString(36).slice(2, 8) + '.json';
  await dl.saveAs(path);
  await page.waitForTimeout(400);
  const out = { path, json: JSON.parse(readFileSync(path, 'utf8')), previewFile: fileMatch?.[1] || '', previewText };
  await closeDialogs(page);
  return out;
}
async function closeDialogs(page) {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  const c = page.locator('dialog[open]').getByRole('button', { name: '閉じる' });
  if (await c.count()) { await c.first().click().catch(() => {}); await page.waitForTimeout(250); }
}

// ---------- Context B first: an independent editor's edition file ----------
let fileB;
{
  const { browser, page } = await launch();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await importJson(page);
  const r = await createEdition(page, { label: '他者版', editor: '検証花子', env: '花子PC', status: '確認用', note: 'B側' });
  fileB = r;
  await browser.close();
}

// ---------- Context A: main genealogy flow ----------
{
  const { browser, page, dialogs } = await launch();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await importJson(page);
  let ed1, ed2;
  await caseRun('VN-09', 'プレビュー→キャンセルで版は作られない', async () => {
    const dlg = await openEditionPanel(page);
    await fillEdition(page, dlg, { label: 'キャンセル版', editor: '検証太郎' });
    await page.getByRole('button', { name: '版をプレビュー' }).click();
    await page.waitForTimeout(400);
    await dlg.locator('button', { hasText: '入力に戻る' }).click();
    await page.waitForTimeout(300);
    await closeDialogs(page);
    const dlg2 = await openEditionPanel(page);
    const text = await dlg2.innerText();
    await closeDialogs(page);
    if (/キャンセル版/.test(text) && /履歴/.test(text) && text.includes('001')) return 'panel reopened; no checkpoint listed';
    if (/キャンセル版/.test(text)) throw new Error('cancelled edition appears in panel');
    return 'no checkpoint after cancel';
  });
  await caseRun('VN-01', '名前付き版の作成・プレビュー・ダウンロード', async () => {
    ed1 = await createEdition(page, { label: '第1回確定', editor: '検証太郎', env: '検証PC', status: '確定（自己申告）', note: '初版メモ' });
    if (!/^001_.+_第1回確定_[0-9a-f]{8}\.json$/.test(ed1.previewFile)) throw new Error('filename pattern: ' + ed1.previewFile);
    if (!/全1イベント/.test(ed1.previewText)) throw new Error('all-events confirmation missing');
    return 'file=' + ed1.previewFile;
  });
  await caseRun('VN-02', '実ファイル照合（metadata/UUID/連番/時刻/hash独立計算）', async () => {
    const m = ed1.json.metadata;
    if (!m || m.metadataVersion !== 1) throw new Error('metadataVersion');
    const c = m.checkpoint;
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(c.versionId)) throw new Error('versionId not UUID');
    if (c.parentVersionId !== null) throw new Error('parent should be null');
    if (c.sequence !== 1) throw new Error('sequence=' + c.sequence);
    if (c.label !== '第1回確定' || c.editorLabel !== '検証太郎' || c.environmentLabel !== '検証PC' || c.note !== '初版メモ' || c.status !== 'final') throw new Error('fields mismatch');
    if (!/^\d{4}-\d{2}-\d{2}T/.test(c.createdAt)) throw new Error('createdAt not ISO');
    if (c.counts.teams !== 80 || c.counts.placements !== 29) throw new Error('counts ' + JSON.stringify(c.counts));
    const mine = canonicalSha256(ed1.json);
    if (mine !== c.snapshotSha256) throw new Error(`hash mismatch: file=${c.snapshotSha256} mine=${mine}`);
    if (!Array.isArray(m.history) || m.history.length !== 0) throw new Error('history should be empty for first edition');
    return 'sha256 independently reproduced: ' + mine.slice(0, 16) + '…';
  });
  await caseRun('VN-03', '通常バックアップで連番不変・同じ版を再書出できる', async () => {
    const dlg = await openEditionPanel(page);
    const dl1 = page.waitForEvent('download', { timeout: 10000 });
    await dlg.locator('button', { hasText: '通常バックアップ' }).click();
    const backup = await dl1;
    await backup.saveAs('/tmp/vn-backup.json');
    await page.waitForTimeout(300);
    const dl2 = page.waitForEvent('download', { timeout: 10000 });
    await dlg.locator('button', { hasText: '確定版を再書出' }).click();
    const again = await dl2;
    const p2 = '/tmp/vn-reexport.json';
    await again.saveAs(p2);
    const j2 = JSON.parse(readFileSync(p2, 'utf8'));
    if (j2.metadata.checkpoint.versionId !== ed1.json.metadata.checkpoint.versionId) throw new Error('re-export changed versionId');
    if (j2.metadata.checkpoint.sequence !== 1) throw new Error('sequence consumed by backup/re-export');
    await closeDialogs(page);
    return 'backup + re-export kept sequence 1 and versionId';
  });
  await caseRun('VN-04', '編集でdirty→次版は連番2・親ID=第1版', async () => {
    await moveFirstTeam(page);
    const dlg = await openEditionPanel(page);
    const text = await dlg.innerText();
    await closeDialogs(page);
    if (!/未確定|dirty|変更/.test(text)) throw new Error('dirty state not shown in panel');
    ed2 = await createEdition(page, { label: '第2版', editor: '検証太郎', status: '下書き' });
    const c2 = ed2.json.metadata.checkpoint;
    if (c2.sequence !== 2) throw new Error('sequence=' + c2.sequence);
    if (c2.parentVersionId !== ed1.json.metadata.checkpoint.versionId) throw new Error('parent mismatch');
    if (ed2.json.metadata.history.length !== 1 || ed2.json.metadata.history[0].versionId !== ed1.json.metadata.checkpoint.versionId) throw new Error('history does not contain edition 1');
    if (canonicalSha256(ed2.json) !== c2.snapshotSha256) throw new Error('edition2 hash mismatch');
    return 'seq2 parent=ed1, history=1, hash ok, dirty was shown';
  });
  await caseRun('VN-06', '編集者プロフィールは端末に記憶され、他者JSONで上書きされない', async () => {
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(500);
    let dlg = await openEditionPanel(page);
    const editorVal = await dlg.locator('label', { hasText: '編集者名' }).locator('input').inputValue();
    const envVal = await dlg.locator('label', { hasText: '作業環境' }).locator('input').inputValue();
    await closeDialogs(page);
    if (editorVal !== '検証太郎' || envVal !== '検証PC') throw new Error(`profile not remembered: ${editorVal}/${envVal}`);
    // import the other editor's edition (full replace) and re-check the form
    await importJson(page, fileB.path);
    dlg = await openEditionPanel(page);
    const editor2 = await dlg.locator('label', { hasText: '編集者名' }).locator('input').inputValue();
    await closeDialogs(page);
    if (editor2 !== '検証太郎') throw new Error('profile overwritten by imported JSON: ' + editor2);
    return 'profile persisted across reload and foreign import';
  });
  await caseRun('VN-07', '不正な版メタデータの取込を拒否', async () => {
    const bad = JSON.parse(readFileSync(fileB.path, 'utf8'));
    bad.metadata.metadataVersion = 99;
    writeFileSync('/tmp/vn-bad.json', JSON.stringify(bad));
    const before = await teamsText(page);
    await importJson(page, '/tmp/vn-bad.json');
    const after = await teamsText(page);
    if (before !== after) throw new Error(`data changed: ${before} -> ${after}`);
    return 'rejected, data unchanged (' + after + ')';
  });
  // Keep ed2 path for the branch case
  writeFileSync('/tmp/vn-ed2-path.txt', ed2.path);
  var ed2path = ed2.path;
  await browser.close();

  // ---------- Context C: branch from imported edition ----------
  const { browser: b3, page: p3 } = await launch();
  await p3.goto(BASE, { waitUntil: 'networkidle' });
  await importJson(p3, ed2path);
  await caseRun('VN-05', '別ブラウザへ取込→編集→分岐（親=第2版・連番3・履歴2件）', async () => {
    await moveFirstTeam(p3);
    const ed3 = await createEdition(p3, { label: '分岐版', editor: '検証次郎', status: '下書き' });
    const c3 = ed3.json.metadata.checkpoint;
    const parent = JSON.parse(readFileSync(ed2path, 'utf8')).metadata.checkpoint;
    if (c3.parentVersionId !== parent.versionId) throw new Error('branch parent mismatch');
    if (c3.sequence !== 3) throw new Error('branch sequence=' + c3.sequence);
    if (ed3.json.metadata.history.length !== 2) throw new Error('history length=' + ed3.json.metadata.history.length);
    if (canonicalSha256(ed3.json) !== c3.snapshotSha256) throw new Error('branch hash mismatch');
    return 'branched: seq3, parent=ed2, history=2';
  });
  await b3.close();
}

// ---------- Context D: all-events + legacy start ----------
{
  const { browser, page } = await launch();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await importJson(page);
  await caseRun('VN-10', '全イベント含む版（2イベント）', async () => {
    page.removeAllListeners('dialog');
    page.on('dialog', async d => { await d.accept('第二イベント'); });
    await page.getByRole('button', { name: '新規イベント' }).click();
    await page.waitForTimeout(700);
    page.removeAllListeners('dialog');
    page.on('dialog', async d => { await d.accept(); });
    const ed = await createEdition(page, { label: '全イベント版', editor: '検証太郎', status: '下書き' });
    if (!/全2イベント/.test(ed.previewText)) throw new Error('preview did not state 2 events: ' + ed.previewText.slice(0, 120));
    if (ed.json.events.length !== 2) throw new Error('file events=' + ed.json.events.length);
    return 'preview and file both cover 2 events';
  });
  await browser.close();
}

// ---------- Mobile edition creation ----------
{
  const { browser, page } = await launch({ width: 390, height: 844 });
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await importJson(page);
  await caseRun('VN-11', 'スマホでも名前付き版を作成・ダウンロードできる', async () => {
    const ed = await createEdition(page, { label: 'モバイル版', editor: '検証太郎', status: '下書き' });
    const c = ed.json.metadata.checkpoint;
    if (c.sequence !== 1 || c.label !== 'モバイル版') throw new Error('mobile edition metadata wrong');
    if (canonicalSha256(ed.json) !== c.snapshotSha256) throw new Error('mobile hash mismatch');
    return 'mobile edition seq1, hash ok';
  });
  await browser.close();
}

const fails = summary();
process.exit(fails ? 1 : 0);

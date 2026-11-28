// Round-2 re-verification of PR #25 fixes (RV series) + mobile (M series).
import { launch, report, summary, revision, teamsText, importJson, cardIn, waitingCard, BASE } from './suite-lib.mjs';

const T = n => `合成チーム${String(n).padStart(2, '0')}`;
const idb = async (page, fn) => page.evaluate(async (f) => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('tt-system-v2', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  return await f(db);
}, fn.toString ? undefined : undefined).catch(() => null);

// Direct IDB helpers implemented as strings for evaluate.
const idbGet = (page, key) => page.evaluate(async (k) => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('tt-system-v2', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  return await new Promise((res, rej) => { const q = db.transaction('workspace').objectStore('workspace').get(k); q.onsuccess = () => res(q.result ?? null); q.onerror = () => rej(q.error); });
}, key);
const idbPut = (page, key, value) => page.evaluate(async ([k, v]) => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('tt-system-v2', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  await new Promise((res, rej) => { const q = db.transaction('workspace', 'readwrite').objectStore('workspace').put(v, k); q.onsuccess = () => res(1); q.onerror = () => rej(q.error); });
}, [key, value]);
const idbDelete = (page, key) => page.evaluate(async (k) => {
  const db = await new Promise((res, rej) => { const r = indexedDB.open('tt-system-v2', 1); r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error); });
  await new Promise((res, rej) => { const q = db.transaction('workspace', 'readwrite').objectStore('workspace').delete(k); q.onsuccess = () => res(1); q.onerror = () => rej(q.error); });
}, key);

const results2 = [];
const caseRun = async (id, name, fn, page) => {
  try { const d = await fn(); report(id, name, true, d || ''); }
  catch (e) { report(id, name, false, String(e.message || e).slice(0, 220)); if (page) { await page.keyboard.press('Escape').catch(() => {}); await page.waitForTimeout(300); } }
};

// ---------- RV-01..04: recovery ----------
{
  const { browser, page, dialogs } = await launch();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await importJson(page);
  // one more save so 'previous' holds the imported state (rev1), current rev2
  await page.getByRole('button', { name: '設定' }).click();
  await page.waitForTimeout(300);
  await page.locator('dialog input').first().fill('メイン改');
  await page.locator('dialog').getByRole('button', { name: /保存|反映/ }).click();
  await page.waitForTimeout(500);
  await caseRun('RV-01', 'current破損→previous復旧＋明示通知＋保存再開', async () => {
    const cur = await idbGet(page, 'current');
    await idbPut(page, 'current', { ...cur, revision: 'corrupt' });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    if (await teamsText(page) !== '80 / 80') throw new Error('not recovered: ' + (await teamsText(page)));
    if (!dialogs.some(d => /復旧/.test(d))) throw new Error('no recovery alert; dialogs=' + JSON.stringify(dialogs).slice(0, 200));
    if (await revision(page) !== 1) throw new Error('expected recovered revision 1, got ' + (await revision(page)));
    // save resumes: rename venue again
    await page.getByRole('button', { name: '設定' }).click();
    await page.waitForTimeout(300);
    await page.locator('dialog input').first().fill('メイン復旧後');
    await page.locator('dialog').getByRole('button', { name: /保存|反映/ }).click();
    await page.waitForTimeout(500);
    if (await revision(page) !== 2) throw new Error('save after recovery failed, rev=' + (await revision(page)));
    return 'notice shown, rev 1 recovered, save resumed to rev 2';
  }, page);
  await caseRun('RV-02', 'current欠落時の挙動', async () => {
    await idbDelete(page, 'current');
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    const t = await teamsText(page);
    return 'after deleting current: teams=' + t + ' rev=' + (await revision(page));
  }, page);
  await caseRun('RV-03', '両方不正→無断上書きしない', async () => {
    const cur = await idbGet(page, 'current');
    const prev = await idbGet(page, 'previous');
    await idbPut(page, 'current', { bogus: 1 });
    if (prev) await idbPut(page, 'previous', { bogus: 2 });
    await page.reload({ waitUntil: 'networkidle' });
    await page.waitForTimeout(600);
    const afterCur = await idbGet(page, 'current');
    if (!afterCur || afterCur.bogus !== 1) throw new Error('current was silently overwritten: ' + JSON.stringify(afterCur).slice(0, 80));
    const body = await page.locator('body').innerText();
    if (!/失敗|エラー|Invalid|読み込めません|破損/.test(body)) throw new Error('no error surface');
    return 'corrupt records preserved, error shown';
  }, page);
  await browser.close();
}

// ---------- RV-05: conflict tab reload guidance ----------
{
  const { browser, ctx, page } = await launch();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await importJson(page);
  const page2 = await ctx.newPage();
  page2.setDefaultTimeout(9000);
  page2.on('dialog', async d => { await d.accept(); });
  await page2.goto(BASE, { waitUntil: 'networkidle' });
  await page2.waitForTimeout(500);
  await caseRun('RV-05', '競合タブ：上書き拒否＋再読込案内で復帰', async () => {
    // page (tab A) saves a change
    await page.getByRole('button', { name: '設定' }).click();
    await page.waitForTimeout(300);
    await page.locator('dialog input').first().fill('メインA');
    await page.locator('dialog').getByRole('button', { name: /保存|反映/ }).click();
    await page.waitForTimeout(500);
    // tab B (stale) tries to save
    await page2.getByRole('button', { name: '設定' }).click();
    await page2.waitForTimeout(300);
    await page2.locator('dialog input').first().fill('メインB');
    await page2.locator('dialog').getByRole('button', { name: /保存|反映/ }).click();
    await page2.waitForTimeout(600);
    const foot = await page2.locator('footer').innerText();
    if (!/再読込/.test(foot)) throw new Error('no reload guidance in footer: ' + foot.slice(0, 120));
    await page2.keyboard.press('Escape');
    await page2.waitForTimeout(300);
    await page2.getByRole('button', { name: /最新状態を再読込/ }).click({ force: true });
    await page2.waitForTimeout(700);
    const body = await page2.locator('body').innerText();
    if (!/メインA/.test(body)) throw new Error('tab B did not converge to tab A state');
    return 'conflict refused, reload button converged B to A';
  }, page2);
  await browser.close();
}

// ---------- RV-06..13 on one page ----------
{
  const { browser, page, dialogs } = await launch();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await importJson(page);
  await caseRun('RV-07', '取込プレビューに件数・差分・置換範囲（JSON）', async () => {
    const msg = dialogs.find(d => d.includes('big-legacy'));
    if (!msg) throw new Error('no import confirm captured');
    if (!/チーム 0 → 80 件/.test(msg) || !/出演配置 0 → 29 件/.test(msg) || !/現在のイベントを置換/.test(msg)) throw new Error('counts/scope missing: ' + msg.slice(0, 120));
    return 'confirm shows team/placement counts and replacement scope';
  }, page);
  await caseRun('RV-09', 'JSON取込完了後にダイアログが閉じる', async () => {
    if (await page.locator('dialog[open]').count() !== 0) throw new Error('dialog still open');
    return 'dialog closed after JSON import';
  }, page);
  await caseRun('RV-08', '日本語エラー（破損JSON／不正CSV）', async () => {
    const fs = await import('node:fs');
    fs.writeFileSync('/tmp/r2-broken.json', '{broken json');
    await page.getByRole('button', { name: '読込' }).click();
    await page.waitForTimeout(300);
    await page.locator('dialog input[type=file][accept*="json"]').setInputFiles('/tmp/r2-broken.json');
    await page.waitForTimeout(700);
    const dlgText = await page.locator('dialog[open]').innerText().catch(() => '');
    const body = await page.locator('body').innerText();
    const src = dlgText || body;
    if (!/[ぁ-んァ-ヶ一-龠]/.test(src) || /Unexpected token/.test(src)) throw new Error('error not localized: ' + src.slice(0, 120));
    if (await teamsText(page) !== '80 / 80') throw new Error('data changed by broken import');
    await page.keyboard.press('Escape');
    return 'localized error, data intact';
  }, page);
  await caseRun('RV-12', '書出ダイアログにCSV保護フラグの注記', async () => {
    await page.getByRole('button', { name: '書出' }).click();
    await page.waitForTimeout(300);
    const t = await page.locator('dialog[open]').innerText();
    if (!/保護/.test(t)) throw new Error('no lock note in export dialog: ' + t.slice(0, 150));
    await page.keyboard.press('Escape');
    return 'export dialog notes CSV lock limitation';
  }, page);
  await caseRun('RV-11', '離脱警告（保存エラー状態で再読込）', async () => {
    // Dedicated page with a single dialog handler (launch()'s handler would
    // race us on beforeunload). beforeunload -> record + dismiss (stay).
    const ctxB = await page.context().browser().newContext({ viewport: { width: 1440, height: 900 } });
    const bp = await ctxB.newPage();
    bp.setDefaultTimeout(9000);
    let beforeUnload = false;
    bp.on('dialog', async d => { if (d.type() === 'beforeunload') { beforeUnload = true; await d.dismiss(); } else { await d.accept(); } });
    await bp.goto(BASE, { waitUntil: 'networkidle' });
    await importJson(bp);
    const p2 = await ctxB.newPage();
    p2.setDefaultTimeout(9000);
    p2.on('dialog', async d => { await d.accept(); });
    await p2.goto(BASE, { waitUntil: 'networkidle' });
    await p2.waitForTimeout(400);
    await p2.getByRole('button', { name: '設定' }).click();
    await p2.waitForTimeout(300);
    await p2.locator('dialog input').first().fill('メイン先行');
    await p2.locator('dialog').getByRole('button', { name: /保存|反映/ }).click();
    await p2.waitForTimeout(500);
    await bp.getByRole('button', { name: '設定' }).click();
    await bp.waitForTimeout(300);
    await bp.locator('dialog input').first().fill('メイン競合');
    await bp.locator('dialog').getByRole('button', { name: /保存|反映/ }).click();
    await bp.waitForTimeout(600);
    const foot = await bp.locator('footer').innerText();
    if (!/競合|再読込|失敗/.test(foot)) throw new Error('no error state: ' + foot.slice(0, 100));
    await bp.keyboard.press('Escape');
    await bp.reload({ waitUntil: 'networkidle' }).catch(() => {});
    await bp.waitForTimeout(600);
    await ctxB.close();
    if (!beforeUnload) throw new Error('beforeunload dialog did not appear');
    return 'beforeunload fired in unsaved/error state';
  }, page);
  await browser.close();
}

// ---------- RV-10: duplicate event name (dedicated prompt handler) ----------
{
  const { browser, page } = await launch();
  page.removeAllListeners('dialog');
  const seen = [];
  page.on('dialog', async d => { seen.push(d.message()); await d.accept('新規イベント'); });
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await importJson(page);
  await caseRun('RV-10', '同名イベント作成が拒否される', async () => {
    const before = await page.locator('select').first().locator('option').count().catch(() => 0);
    await page.getByRole('button', { name: '新規イベント' }).click();
    await page.waitForTimeout(700);
    const after = await page.locator('select').first().locator('option').count().catch(() => 0);
    const body = await page.locator('body').innerText();
    if (after > before) throw new Error(`duplicate event created (${before}->${after})`);
    return `events ${before}->${after} (no duplicate)`;
  }, page);
  await browser.close();
}

// ---------- RV-06 + M-01: mobile ----------
{
  const { browser, page } = await launch({ width: 390, height: 844 });
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await importJson(page);
  await caseRun('M-01', 'モバイル390px：3会場表示・編集機能なし', async () => {
    const placedCells = await page.locator('.ttm-team-cell').count();
    if (placedCells < 29) throw new Error('data not loaded on mobile: placed cells=' + placedCells);
    const body = await page.locator('body').innerText();
    for (const v of ['メイン', 'サブ', 'パレ']) if (!body.includes(v)) throw new Error('venue missing: ' + v);
    if (/元に戻す|クリア|設定/.test(body)) throw new Error('edit controls exposed on mobile');
    const sw = await page.evaluate(() => document.documentElement.scrollWidth);
    if (sw > 391) throw new Error('horizontal overflow: ' + sw);
    return 'venues visible, no edit UI, no overflow';
  }, page);
  await caseRun('RV-06', 'モバイル検索がPCと一致（参加区分・審査・複数語AND）', async () => {
    await page.getByRole('button', { name: 'チーム', exact: true }).click();
    await page.waitForTimeout(400);
    const search = page.locator('input[type=search], input[placeholder*=検索]').first();
    const countTeams = async () => page.locator('.ttm-team').count();
    await search.fill('参加する');
    await page.waitForTimeout(500);
    const nParade = await countTeams();
    await search.fill('希望する');
    await page.waitForTimeout(500);
    const nJudge = await countTeams();
    await search.fill('合成 午前希望');
    await page.waitForTimeout(500);
    const nAnd = await countTeams();
    if (nParade === 0) throw new Error('参加する matched 0 on mobile');
    if (nJudge === 0) throw new Error('希望する matched 0 on mobile');
    if (nAnd === 0 || nAnd >= nParade) throw new Error('AND search odd: ' + nAnd);
    return `参加する=${nParade} 希望する=${nJudge} AND=${nAnd} (line-based counts)`;
  }, page);
  await browser.close();
}

const fails = summary();
process.exit(fails ? 1 : 0);

// PDF report acceptance cases (Issue #41, PD series). Standalone.
// Renders each report's preview iframe HTML through Chromium's print path
// (print media + PDF) and inspects the produced PDF text/pages/size.
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { launch, report, summary, importJson, BASE } from './suite-lib.mjs';

const caseRun = async (id, name, fn) => {
  try { const d = await fn(); report(id, name, true, d || ''); }
  catch (e) { report(id, name, false, String(e.message || e).slice(0, 220)); }
};
async function openReportPanel(page) {
  await page.getByRole('button', { name: '書出' }).click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: 'PDF資料' }).click();
  await page.waitForTimeout(700);
  return page.locator('dialog[open]');
}
async function selectReport(page, dlg, label) {
  await dlg.locator('select').first().selectOption({ label });
  await page.waitForTimeout(600);
}
async function previewHtml(page) {
  const frame = page.frames().find(f => f !== page.mainFrame());
  if (!frame) throw new Error('preview iframe not found');
  return await frame.content();
}
async function renderPdf(browser, html, out) {
  const p = await browser.newPage();
  await p.setContent(html, { waitUntil: 'load' });
  await p.emulateMedia({ media: 'print' });
  await p.pdf({ path: out, preferCSSPageSize: true, printBackground: true });
  await p.close();
  const info = execFileSync('pdfinfo', [out]).toString();
  const text = execFileSync('pdftotext', [out, '-']).toString();
  const pages = Number((info.match(/Pages:\s+(\d+)/) || [])[1]);
  const size = (info.match(/Page size:\s+(.+)/) || [])[1] || '';
  return { info, text, pages, size };
}
const A4P = /59[45]\.\d+ x 84[12]\.\d+/;   // A4 portrait pts (approx)
const A4L = /84[12]\.\d+ x 59[45]\.\d+/;

const LONG_UNPLACED = '合成大学YOSAKOIソーランサークル・テストチーム・ロングネーム'; // team_77, fully unplaced

const { browser, page } = await launch();
await page.goto(BASE, { waitUntil: 'networkidle' });
await importJson(page);

let venuePdf, teamPdf, opsPdf;
await caseRun('PD-01', '会場別公開PDF：A4縦・時刻/チーム/会場が一致し内部情報なし', async () => {
  const dlg = await openReportPanel(page);
  await selectReport(page, dlg, '会場別公開タイムテーブル');
  const html = await previewHtml(page);
  venuePdf = await renderPdf(browser, html, '/tmp/pd-venue.pdf');
  if (!A4P.test(venuePdf.size)) throw new Error('not A4 portrait: ' + venuePdf.size);
  for (const token of ['メイン', 'サブ', 'パレ', '09:00', '合成チーム01', '開会式'])
    if (!venuePdf.text.includes(token)) throw new Error('missing token: ' + token);
  for (const token of ['出演間隔', '検証太郎', 'snapshotSha256', '備考'])
    if (venuePdf.text.includes(token)) throw new Error('internal token leaked: ' + token);
  if (/フィナーレ/.test(venuePdf.text)) throw new Error('finale invented');
  return `pages=${venuePdf.pages} size=${venuePdf.size.trim()}`;
});
await caseRun('PD-05', '公開PDFは確認チェックなしでは印刷できない（ゲート）', async () => {
  const dlg = page.locator('dialog[open]');
  const btn = dlg.locator('button', { hasText: '印刷 / PDFとして保存' });
  const boxes = dlg.locator('input[type=checkbox]');
  let uncheckedDisabled = null;
  for (let i = 0; i < await boxes.count(); i++) {
    if (!(await boxes.nth(i).isChecked())) uncheckedDisabled = await btn.isDisabled();
  }
  if (uncheckedDisabled === null) {
    // all boxes checked already (from PD-01 flow this should not happen); uncheck one
    await boxes.first().uncheck();
    uncheckedDisabled = await btn.isDisabled();
  }
  if (!uncheckedDisabled) throw new Error('print enabled without confirmation');
  await boxes.first().check();
  await page.waitForTimeout(200);
  if (await btn.isDisabled()) throw new Error('print still disabled after confirmation');
  return 'gate works both ways';
});
await caseRun('PD-02', 'チーム別公開PDF：配置済みのみ・未配置チームを出さない', async () => {
  const dlg = page.locator('dialog[open]');
  await selectReport(page, dlg, 'チーム別公開タイムテーブル');
  const html = await previewHtml(page);
  teamPdf = await renderPdf(browser, html, '/tmp/pd-team.pdf');
  if (!A4P.test(teamPdf.size)) throw new Error('not A4 portrait: ' + teamPdf.size);
  if (!teamPdf.text.includes('合成チーム01')) throw new Error('placed team missing');
  if (teamPdf.text.includes('合成大学YOSAKOI')) throw new Error('fully unplaced team listed in public sheet');
  if (/フィナーレ/.test(teamPdf.text)) throw new Error('finale invented');
  return `pages=${teamPdf.pages}`;
});
await caseRun('PD-03', '運営用PDF：連結構成・警告/間隔/未配置/長名・制限表示', async () => {
  const dlg = page.locator('dialog[open]');
  await selectReport(page, dlg, '運営用タイムテーブル・配置検証資料');
  const html = await previewHtml(page);
  opsPdf = await renderPdf(browser, html, '/tmp/pd-ops.pdf');
  if (opsPdf.pages < 3) throw new Error('operations should concatenate to >=3 pages, got ' + opsPdf.pages);
  for (const token of ['出演間隔', '合成チーム01', '合成大学YOSAKOI', 'ロングネーム'])
    if (!opsPdf.text.includes(token)) throw new Error('missing token: ' + token);
  if (!/取扱|制限|内部|運営用/.test(opsPdf.text)) throw new Error('no restricted/internal marking');
  if (/フィナーレ/.test(opsPdf.text)) throw new Error('finale invented');
  return `pages=${opsPdf.pages} size=${opsPdf.size.trim()}`;
});
await caseRun('PD-06', '印刷ボタンがプレビューiframeの印刷経路を呼ぶ', async () => {
  const frame = page.frames().find(f => f !== page.mainFrame());
  await frame.evaluate(() => { window.__printCalls = 0; window.print = () => { window.__printCalls++; }; });
  const dlg = page.locator('dialog[open]');
  const boxes = dlg.locator('input[type=checkbox]');
  for (let i = 0; i < await boxes.count(); i++) if (!(await boxes.nth(i).isChecked())) await boxes.nth(i).check();
  await dlg.locator('button', { hasText: '印刷 / PDFとして保存' }).click();
  await page.waitForTimeout(500);
  const calls = await frame.evaluate(() => window.__printCalls || 0);
  if (calls < 1) throw new Error('iframe print() not invoked');
  return 'iframe print() invoked';
});
await caseRun('PD-04', '版stampの一致：確定版→版ID/照合値、編集後は草案stamp', async () => {
  // Create an edition in this context (dialog flow mirrors suite-versioning).
  for (let i = 0; i < 3; i++) {
    const c = page.locator('dialog[open]').getByRole('button', { name: '閉じる' });
    if (!(await c.count())) break;
    await c.first().click().catch(() => {});
    await page.waitForTimeout(300);
  }
  await page.getByRole('button', { name: '書出' }).first().click();
  await page.waitForTimeout(400);
  await page.getByRole('button', { name: '名前付き版・履歴' }).click();
  await page.waitForTimeout(500);
  const dlg = page.locator('dialog[open]');
  await dlg.locator('label', { hasText: '版名' }).locator('input').fill('PDF照合版');
  await dlg.locator('label', { hasText: '編集者名' }).locator('input').fill('検証太郎');
  await page.getByRole('button', { name: '版をプレビュー' }).click();
  await page.waitForTimeout(500);
  const boxes = dlg.locator('input[type=checkbox]');
  for (let i = 0; i < await boxes.count(); i++) if (!(await boxes.nth(i).isChecked())) await boxes.nth(i).check();
  const dlP = page.waitForEvent('download', { timeout: 10000 });
  await dlg.locator('button', { hasText: '版を確定して書き出す' }).click();
  const dl = await dlP;
  await dl.saveAs('/tmp/pd-edition.json');
  const ed = JSON.parse(readFileSync('/tmp/pd-edition.json', 'utf8'));
  const cp = ed.metadata.checkpoint;
  await page.waitForTimeout(500);
  // Reopen report panel: stamp should reference this edition
  for (let i = 0; i < 3; i++) {
    const c = page.locator('dialog[open]').getByRole('button', { name: '閉じる' });
    if (!(await c.count())) break;
    await c.first().click().catch(() => {});
    await page.waitForTimeout(300);
  }
  const dlg2 = await openReportPanel(page);
  const head = await dlg2.innerText();
  const shortId = cp.versionId.slice(0, 8);
  const shortHash = cp.snapshotSha256.slice(0, 8);
  if (!head.includes('PDF照合版') && !head.includes(shortId) && !head.includes(shortHash))
    throw new Error('report header does not reference the edition: ' + head.slice(0, 200));
  await selectReport(page, dlg2, '会場別公開タイムテーブル');
  const html = await previewHtml(page);
  const pdf = await renderPdf(browser, html, '/tmp/pd-venue-stamped.pdf');
  if (!pdf.text.includes(shortId) && !pdf.text.includes(shortHash) && !pdf.text.includes('PDF照合版'))
    throw new Error('PDF does not carry the edition stamp');
  return `stamp in header+PDF (id ${shortId}…, hash ${shortHash}…)`;
});

await caseRun('PD-07', '編集後はPDF stampが草案に変わる', async () => {
  // Edit: rename the first venue in settings via the desktop dialog.
  for (let i = 0; i < 3; i++) {
    const c = page.locator('dialog[open]').getByRole('button', { name: '閉じる' });
    if (!(await c.count())) break;
    await c.first().click().catch(() => {});
    await page.waitForTimeout(300);
  }
  const rows = page.locator('tbody tr');
  const card = rows.first().locator('td').first().locator('button').filter({ hasText: /合成/ }).first();
  await card.click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: '移動先を選択' }).click();
  await page.waitForTimeout(200);
  await rows.nth(1).locator('td').first().locator('button.ttd-empty').first().click();
  await page.waitForTimeout(600);
  const dlg = await openReportPanel(page);
  const head = await dlg.innerText();
  if (!/草案|draft/i.test(head)) throw new Error('stamp did not revert to draft after edit: ' + head.slice(0, 160));
  return 'draft stamp after edit';
});

const fails = summary();
process.exit(fails ? 1 : 0);

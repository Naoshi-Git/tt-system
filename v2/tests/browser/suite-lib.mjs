// Shared browser regression helpers. Use npm ci and npm run test:browser.
import { chromium } from 'playwright-core';
import http from 'node:http';
import { existsSync } from 'node:fs';
import { readFile, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(here, '../../..');
const v2Dist = path.resolve(here, '../../dist');

export const CHROME = chromium.executablePath();
const require = createRequire(import.meta.url);
const papaPath = require.resolve('papaparse/papaparse.min.js');
const temp = await mkdtemp(path.join(os.tmpdir(), 'tt-browser-'));
export const tempFile = name => path.join(temp, name);
const artifacts = path.resolve(process.env.TT_ARTIFACT_DIR || 'test-results/browser', process.argv[1].split(/[\\/]/).pop().replace(/\.mjs$/, ''));
await mkdir(artifacts, { recursive: true });
const browsers = new Set();
let server;
let failed = false;
let traceSerial = 0;
export const FIXTURE = process.env.TT_FIXTURE || path.join(here, 'fixtures/big-legacy.json');

let BASE = process.env.TT_BASE_URL;
if (!BASE) {
  const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.csv': 'text/csv', '.png': 'image/png' };
  server = http.createServer(async (req, res) => {
    try {
      const url = decodeURIComponent(new URL(req.url, 'http://x').pathname);
      const file = url.startsWith('/v2dist/') ? path.join(v2Dist, url.slice(8)) : path.join(repoRoot, url);
      const data = await readFile(file);
      res.writeHead(200, { 'content-type': types[path.extname(file)] || 'application/octet-stream' });
      res.end(data);
    } catch { res.writeHead(404); res.end('not found'); }
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  BASE = `http://127.0.0.1:${server.address().port}/v2dist/index.html`;
}
export { BASE };
export const LEGACY_URL = process.env.TT_LEGACY_URL || new URL(existsSync(path.join(repoRoot,'tt-legacy.html')) ? '/tt-legacy.html' : '/tt.html', BASE).href;

export const results = [];
export function report(id, name, ok, detail = '') {
  if (!ok) failed = true;
  results.push({ id, name, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'} ${id} ${name}${detail ? ' :: ' + detail : ''}`);
}
export function summary() {
  const fail = results.filter(r => !r.ok);
  console.log(`\n== ${results.length - fail.length}/${results.length} passed ==`);
  if (fail.length) console.log('failed:', fail.map(f => f.id).join(', '));
  return fail.length;
}

export async function launch(viewport = { width: 1440, height: 900 }) {
  const browser = await chromium.launch({ timeout: 30000 });
  browsers.add(browser);
  const ctx = await browser.newContext({ viewport, acceptDownloads: true });
  await ctx.route('https://cdnjs.cloudflare.com/ajax/libs/PapaParse/5.4.1/papaparse.min.js', route => route.fulfill({ path: papaPath, contentType: 'text/javascript' }));
  await ctx.tracing.start({ screenshots: true, snapshots: true, sources: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(9000);
  page.setDefaultNavigationTimeout(15000);
  const dialogs = [];
  page.on('dialog', async d => { dialogs.push(d.message()); await d.accept(); });
  return { browser, ctx, page, dialogs };
}

export const footerText = page => page.locator('footer').innerText();
export async function revision(page) {
  const m = (await footerText(page)).match(/revision (\d+)/);
  return m ? Number(m[1]) : -1;
}
export const teamsText = page => page.locator('body').innerText().then(t => (t.match(/\d+ \/ \d+/) || [''])[0]);

export async function importJson(page, fixture = FIXTURE) {
  // Desktop: choosing a JSON file asks via native confirm (scope/counts),
  // then imports and closes the dialog. Mobile: in-dialog preview with a
  // 「確認して読み込む」 button, and the dialog stays open afterwards.
  // The harness auto-accepts native confirms via launch().
  await page.getByRole('button', { name: '読込' }).click();
  await page.locator('dialog input[type=file][accept*="json"]').setInputFiles(fixture);
  await page.waitForTimeout(700);
  const confirmBtn = page.getByRole('button', { name: /確認して読み込む/ });
  if (await confirmBtn.count()) { await confirmBtn.click(); await page.waitForTimeout(700); }
  const closeBtn = page.locator('dialog[open]').getByRole('button', { name: '閉じる' });
  if (await closeBtn.count()) { await closeBtn.click().catch(() => {}); await page.waitForTimeout(300); }
}

export function rowAt(page, time) {
  const [h, m] = time.split(':');
  const label = String(Number(h)).padStart(2, '0') + ':' + m; // UI renders zero-padded "09:00"
  return page.locator('tbody tr').filter({ has: page.locator('th', { hasText: new RegExp('^' + label.replace(':', '\\:') + '$') }) }).first();
}
export const cellAt = (page, time, venue) => rowAt(page, time).locator('td').nth(venue);
export const cardIn = (page, time, venue, name) => cellAt(page, time, venue).locator('button', { hasText: name }).first();
export const emptyBtn = (page, time, venue) => cellAt(page, time, venue).locator('button.ttd-empty').first();
export const specialIn = (page, time, venue, label) => cellAt(page, time, venue).locator('button.ttd-special', { hasText: label }).first();

export function waitingSection(page, venueName) {
  return page.locator('section.ttd-queue').filter({ has: page.locator('h3', { hasText: venueName }) }).first();
}
export async function waitingCount(page, venueName) {
  const t = await waitingSection(page, venueName).locator('h3').innerText();
  const m = t.match(/\((\d+)\)/);
  return m ? Number(m[1]) : -1;
}
export const waitingCard = (page, venueName, team) => waitingSection(page, venueName).locator('button', { hasText: team }).first();

export async function html5Drag(page, src, dst) {
  const dt = await page.evaluateHandle(() => {
    const d = new DataTransfer();
    d.setData = () => {}; d.getData = () => '';
    return d;
  });
  const handle = await src.elementHandle();
  if (!handle) throw Error('Drag source missing');
  await handle.dispatchEvent('dragstart', { dataTransfer: dt });
  await dst.dispatchEvent('dragover', { dataTransfer: dt });
  await dst.dispatchEvent('drop', { dataTransfer: dt });
  await handle.dispatchEvent('dragend', { dataTransfer: dt });
  await handle.dispose();
  await page.waitForTimeout(350);
}

// Click-move (current UI): click source to select, press 「移動先を選択」
// in the selection bar to enter targeting mode, then click destination.
export async function clickMove(page, srcLocator, dstLocator) {
  await srcLocator.click();
  await page.waitForTimeout(250);
  await page.getByRole('button', { name: '移動先を選択' }).click();
  await page.waitForTimeout(250);
  await dstLocator.click();
  await page.waitForTimeout(450);
}
export async function returnToWaiting(page, venueName) {
  await page.getByRole('button', { name: '移動先を選択' }).click();
  await page.waitForTimeout(250);
  await waitingSection(page, venueName).getByRole('button', { name: 'ここへ戻す' }).click();
  await page.waitForTimeout(450);
}

export async function openWarnings(page) {
  await page.getByRole('button', { name: /警告/ }).click({ force: true });
  await page.waitForTimeout(300);
  const dlg = page.locator('dialog, [role=dialog]').last();
  const text = await dlg.innerText();
  return { dlg, text };
}
export async function closeDialog(page) {
  await page.keyboard.press('Escape');
  await page.waitForTimeout(200);
  const btn = page.locator('dialog button, [role=dialog] button').filter({ hasText: /閉じる|キャンセル/ }).first();
  if (await btn.count()) { await btn.click().catch(() => {}); await page.waitForTimeout(200); }
}

export async function runCase(id, name, fn, page) {
  console.log('START ' + id + ' ' + name);
  let timer;
  try {
    const detail = await Promise.race([Promise.resolve().then(fn), new Promise((_, reject) => {
      timer = setTimeout(() => reject(new Error('CASE_TIMEOUT ' + id)), 45000);
    })]);
    report(id, name, true, detail || '');
  } catch (e) {
    report(id, name, false, String(e.message || e));
    if (page && !page.isClosed()) {
      await page.screenshot({ path: path.join(artifacts, id + '.png'), timeout: 5000 }).catch(() => {});
      await page.keyboard.press('Escape').catch(() => {});
    }
    // Do not allow a timed-out callback to race later stateful cases.
    if (String(e.message).startsWith('CASE_TIMEOUT')) throw e;
  } finally { clearTimeout(timer); }
}
export async function closeBrowser(browser) {
  try {
    for (const ctx of browser.contexts()) {
      if (failed) {
        for (const page of ctx.pages()) await page.screenshot({ path: path.join(artifacts, 'failure-' + (++traceSerial) + '.png'), timeout: 3000 }).catch(() => {});
      }
      await ctx.tracing.stop(failed ? { path: path.join(artifacts, 'trace-' + (++traceSerial) + '.zip') } : {}).catch(() => {});
    }
  } finally { await browser.close(); browsers.delete(browser); }
}
export async function finish(expected) {
  try {
    if (expected !== undefined && results.length !== expected) {
      report('COVERAGE', 'expected ' + expected + ' cases, got ' + results.length, false);
    }
    process.exitCode = summary() ? 1 : 0;
    await writeFile(path.join(artifacts, 'results.json'), JSON.stringify(results, null, 2));
  } finally {
    try { for (const browser of browsers) await closeBrowser(browser); }
    finally {
      if (server) { server.closeAllConnections(); await new Promise(resolve => server.close(resolve)); }
      await rm(temp, { recursive: true, force: true });
    }
  }
}
export async function snapshotUI(page) {
  return page.evaluate(() => ({
    placements: [...document.querySelectorAll('.ttd-tt tbody tr')].flatMap(tr =>
      [...tr.querySelectorAll('td')].map((td, venue) => {
        const card = td.querySelector('.ttd-card');
        return card ? [tr.querySelector('th').textContent.trim(), venue, card.title, card.innerText, card.getAttribute('draggable'), card.classList.contains('ttd-haswarn')] : null;
      }).filter(Boolean)),
    waiting: [...document.querySelectorAll('.ttd-queue')].map(q =>
      [...q.querySelectorAll('.ttd-card')].map(c => [c.title, c.innerText, c.classList.contains('ttd-haswarn')]).sort()),
  }));
}
export async function assertRoundtrip(page, page2) {
  assert.deepEqual(await snapshotUI(page2), await snapshotUI(page), 'all placements, special locks, waiting and card warnings must match');
  const a = await openWarnings(page); const b = await openWarnings(page2);
  try { assert.deepEqual(await b.dlg.locator('.ttd-warninglist li').allInnerTexts(), await a.dlg.locator('.ttd-warninglist li').allInnerTexts(), 'warning list differs'); }
  finally { await closeDialog(page); await closeDialog(page2); }
}

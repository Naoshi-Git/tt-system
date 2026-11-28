// RV-13: information density with the filled 80-team fixture, v2 vs legacy.
import { chromium } from 'playwright-core';
import { CHROME, FIXTURE, BASE, LEGACY_URL } from './suite-lib.mjs';

const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox'] });
async function measure(url, viewport, importer) {
  const ctx = await browser.newContext({ viewport });
  const page = await ctx.newPage();
  page.setDefaultTimeout(9000);
  page.on('dialog', async d => { await d.accept(); });
  await page.goto(url, { waitUntil: 'networkidle' });
  await importer(page);
  await page.waitForTimeout(600);
  const m = await page.evaluate(() => {
    // Find the TT table: the table whose first column headers are times.
    const tables = [...document.querySelectorAll('table')];
    let tt = null, db = null;
    for (const t of tables) {
      const head = t.querySelector('thead')?.innerText || '';
      const firstCell = t.querySelector('tbody tr td, tbody tr th')?.innerText || '';
      if (/メイン/.test(head) && /^\d{1,2}:\d{2}/.test(firstCell.trim())) tt = t;
      if (/名前|チーム名/.test(head) || (head.includes('ブロック') && head.includes('地域'))) db = t;
    }
    const fullyVisibleRows = (table) => {
      if (!table) return -1;
      let scroller = table.closest('div');
      while (scroller && !(scroller.scrollHeight > scroller.clientHeight + 4)) scroller = scroller.parentElement;
      const box = (scroller || table).getBoundingClientRect();
      let n = 0;
      for (const r of table.querySelectorAll('tbody tr')) {
        const b = r.getBoundingClientRect();
        if (b.top >= box.top - 1 && b.bottom <= box.bottom + 1 && b.height > 0) n++;
      }
      return n;
    };
    const visibleCols = (table) => {
      if (!table) return -1;
      let scroller = table.closest('div');
      while (scroller && !(scroller.scrollWidth > scroller.clientWidth + 4)) scroller = scroller.parentElement;
      const box = (scroller || table).getBoundingClientRect();
      const ths = table.querySelectorAll('thead th');
      let n = 0;
      ths.forEach(th => { const b = th.getBoundingClientRect(); if (b.left >= box.left - 1 && b.right <= box.right + 1) n++; });
      return { visible: n, total: ths.length };
    };
    let legacyRows = -1;
    if (!tt) {
      const cont = document.querySelector('.tt-container');
      const cells = document.querySelectorAll('.tt-time-cell');
      if (cont && cells.length) {
        const box = cont.getBoundingClientRect();
        legacyRows = 0;
        cells.forEach(c => { const b = c.getBoundingClientRect(); if (b.top >= box.top - 1 && b.bottom <= box.bottom + 1 && b.height > 0) legacyRows++; });
      }
    }
    return { ttRows: tt ? fullyVisibleRows(tt) : legacyRows, dbCols: visibleCols(db), ttFound: !!tt || legacyRows >= 0, dbFound: !!db };
  });
  await ctx.close();
  return m;
}
const importV2 = async (page) => {
  await page.getByRole('button', { name: '読込' }).click();
  await page.locator('dialog input[type=file][accept*="json"]').setInputFiles(FIXTURE);
  await page.waitForTimeout(900);
};
const importLegacy = async (page) => {
  const input = page.locator('input[type=file]').first();
  await input.setInputFiles(FIXTURE);
  await page.waitForTimeout(700);
  const btn = page.locator('button').filter({ hasText: /読み込|取込|OK|実行/ }).last();
  if (await btn.count()) { await btn.click().catch(() => {}); await page.waitForTimeout(700); }
};
for (const vp of [{ width: 1280, height: 720 }, { width: 1440, height: 900 }]) {
  const v2 = await measure(BASE, vp, importV2);
  const legacy = await measure(LEGACY_URL, vp, importLegacy);
  console.log(`${vp.width}x${vp.height} v2:`, JSON.stringify(v2), ' legacy:', JSON.stringify(legacy));
}
await browser.close();

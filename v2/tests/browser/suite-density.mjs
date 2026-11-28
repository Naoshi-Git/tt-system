// RV-13: information density with the filled 80-team fixture, v2 vs legacy.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { launch, closeBrowser, finish, runCase, importJson, FIXTURE, BASE, LEGACY_URL } from './suite-lib.mjs';
const fixture = JSON.parse(await readFile(FIXTURE, 'utf8'));
const placed = Object.values(fixture.timetable).flatMap(Object.values).filter(v => !v.startsWith('special:')).length;
async function measure(url, viewport, importer) {
  const { browser, page } = await launch(viewport);
  try {
  await page.goto(url, { waitUntil: 'networkidle' });
  await importer(page);
  const isLegacy = url === LEGACY_URL;
  const teamSelector = isLegacy ? '#db-table-body tr' : '.ttd-db tbody tr';
  const placementSelector = isLegacy ? '.tt-cell .team-card:not(.special)' : '.ttd-tt td .ttd-card:not(.ttd-special)';
  await page.waitForFunction(({teamSelector, placementSelector, teams, placed}) =>
    document.querySelectorAll(teamSelector).length === teams && document.querySelectorAll(placementSelector).length === placed,
    { teamSelector, placementSelector, teams: fixture.teams.length, placed }, { timeout: 10000 });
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
      const headerBottom = table.querySelector('thead')?.getBoundingClientRect().bottom ?? box.top;
      let n = 0;
      for (const r of table.querySelectorAll('tbody tr')) {
        const b = r.getBoundingClientRect();
        if (b.top >= Math.max(box.top, headerBottom) - 1 && b.bottom <= box.bottom + 1 && b.height > 0) n++;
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
  assert(m.ttFound && m.dbFound && m.ttRows > 0 && m.dbCols.visible > 0, JSON.stringify(m));
  return m;
  } finally { /* browser remains registered until finish; failure artifacts retained */ }
}
const importV2 = page => importJson(page, FIXTURE);
const importLegacy = async page => {
  await page.locator('#btn-import').click();
  await page.locator('#file-input-json').setInputFiles(FIXTURE);
};
try {
for (const vp of [{ width: 1280, height: 720 }, { width: 1440, height: 900 }]) {
  await runCase('RV-13-' + vp.width, 'loaded density comparison', async () => {
    const v2 = await measure(BASE, vp, importV2);
    const legacy = await measure(LEGACY_URL, vp, importLegacy);
    return JSON.stringify({ viewport: vp, teams: fixture.teams.length, placed, v2, legacy });
  });
}
} finally { await finish(2); }

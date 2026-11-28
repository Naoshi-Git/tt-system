import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { launch, finish, runCase, importJson, BASE, cardIn, emptyBtn, teamsText, snapshotUI, revision, tempFile, closeDialog, assertRoundtrip } from './suite-lib.mjs';
const fixture = fileURLToPath(new URL('./fixtures/high-density.json', import.meta.url));
const expected = JSON.parse(await readFile(fixture, 'utf8'));
try {
  const { page, browser } = await launch();
  await page.goto(BASE, { waitUntil: 'networkidle' });
  await importJson(page, fixture);
  const run = (id, name, fn) => runCase(id, name, fn, page);
  await run('HD-01', '80 teams and all three venues loaded', async () => {
    assert.equal(await teamsText(page), '80 / 80');
    const data = await snapshotUI(page);
    const count = Object.values(expected.timetable).flatMap(Object.values).length;
    assert.equal(data.placements.length, count);
    assert(count >= 120);
    assert.deepEqual([...new Set(data.placements.map(p => p[1]))].sort(), [0,1,2]);
    return count + ' occupied slots';
  });
  await run('HD-02', 'physical wheel scroll and real mouse drag', async () => {
    const scroller = page.locator('.ttd-ttscroll');
    await scroller.hover();
    await page.mouse.wheel(0, 600);
    await page.waitForFunction(() => document.querySelector('.ttd-ttscroll').scrollTop > 0);
    await page.mouse.wheel(0, -2000);
    await page.waitForFunction(() => document.querySelector('.ttd-ttscroll').scrollTop === 0);
    const src = cardIn(page, '9:00', 0, '合成チーム01');
    const dst = emptyBtn(page, '9:05', 0);
    const rev = await revision(page);
    await src.dragTo(dst);
    await cardIn(page, '9:05', 0, '合成チーム01').waitFor({state:'visible'});
    assert.equal(await src.count(), 0);
    assert(await revision(page) > rev);
  });
  await run('HD-03', 'JSON full roundtrip on dense fixture', async () => {
    await page.getByRole('button', { name:'書出' }).click();
    const downloaded = page.waitForEvent('download');
    await page.locator('dialog, [role=dialog]').last().locator('button').filter({hasText:'JSON'}).first().click();
    const p = tempFile('high-density-export.json');
    await (await downloaded).saveAs(p);
    await closeDialog(page);
    const ctx = await browser.newContext({viewport:{width:1440,height:900}});
    try {
      const other = await ctx.newPage();
      other.on('dialog', async d => { await d.accept(); });
      other.setDefaultTimeout(9000);
      await other.goto(BASE, {waitUntil:'networkidle'});
      await importJson(other,p);
      await assertRoundtrip(page, other);
    } finally { await ctx.close(); }
  });
} finally { await finish(3); }

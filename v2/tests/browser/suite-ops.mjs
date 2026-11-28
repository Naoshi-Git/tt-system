// TT slot basic operations — GUI acceptance cases (Issue #26, OP series).
// Stateful sequence on one page; each case is isolated in try/catch.
import { launch, report, summary, revision, teamsText, importJson, cellAt, cardIn, emptyBtn, specialIn, waitingCount, waitingCard, html5Drag, clickMove, returnToWaiting, openWarnings, closeDialog, BASE } from './suite-lib.mjs';

const T = n => `合成チーム${String(n).padStart(2, '0')}`;
const { browser, page, dialogs } = await launch();
let rev0;
const caseRun = async (id, name, fn) => {
  try { const d = await fn(); report(id, name, true, d || ''); }
  catch (e) { report(id, name, false, String(e.message || e).slice(0, 220)); await page.keyboard.press('Escape').catch(() => {}); await page.waitForTimeout(300); }
};

await page.goto(BASE, { waitUntil: 'networkidle' });
await importJson(page);

await caseRun('OP-00', '大規模データ読込（80チーム）', async () => {
  const t = await teamsText(page);
  if (t !== '80 / 80') throw new Error('teams=' + t);
  const w = await waitingCount(page, 'メイン');
  if (w < 50) throw new Error('main waiting=' + w);
  return `main waiting=${w}, rev=${await revision(page)}`;
});

// --- special slot lifecycle ---
await caseRun('OP-01', '空き枠クリック→特殊枠作成', async () => {
  rev0 = await revision(page);
  await emptyBtn(page, '15:00', 0).click();
  await page.waitForTimeout(300);
  await page.locator('dialog label', { hasText: '名称' }).locator('input').fill('テスト休憩');
  await page.getByRole('button', { name: '保存' }).click();
  await page.waitForTimeout(400);
  if (await specialIn(page, '15:00', 0, 'テスト休憩').count() === 0) throw new Error('special not placed');
  if (await revision(page) <= rev0) throw new Error('revision did not advance');
  return 'rev ' + rev0 + '->' + (await revision(page));
});
await caseRun('OP-02', '特殊枠の名称変更', async () => {
  await specialIn(page, '9:00', 1, '開会式').click();
  await page.waitForTimeout(300);
  await page.locator('dialog label', { hasText: '名称' }).locator('input').fill('開会式・改');
  await page.getByRole('button', { name: '保存' }).click();
  await page.waitForTimeout(400);
  if (await specialIn(page, '9:00', 1, '開会式・改').count() === 0) throw new Error('renamed special missing');
});
await caseRun('OP-03', '特殊枠の保護ON→移動/削除が拒否される', async () => {
  await emptyBtn(page, '15:30', 0).click();
  await page.waitForTimeout(300);
  await page.locator('dialog label', { hasText: '名称' }).locator('input').fill('テスト保護枠');
  await page.locator('dialog label', { hasText: '保護' }).locator('input[type=checkbox]').check();
  await page.getByRole('button', { name: '保存' }).click();
  await page.waitForTimeout(400);
  const sp = specialIn(page, '15:30', 0, 'テスト保護枠');
  if (await sp.count() === 0) throw new Error('locked special not placed');
  if (await sp.getAttribute('draggable') !== 'false') throw new Error('locked special is draggable');
  await sp.click();
  await page.waitForTimeout(300);
  const del = page.getByRole('button', { name: '削除' });
  const mv = page.getByRole('button', { name: '移動先を選択' });
  if (!(await del.isDisabled())) throw new Error('delete enabled on locked special');
  if (!(await mv.isDisabled())) throw new Error('move enabled on locked special');
  await page.keyboard.press('Escape');
  return 'draggable=false, delete/move disabled';
});
await caseRun('OP-04', '保護OFF→特殊枠を削除できる', async () => {
  await specialIn(page, '15:00', 0, 'テスト休憩').click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: '削除' }).click();
  await page.waitForTimeout(500);
  if (await specialIn(page, '15:00', 0, 'テスト休憩').count() !== 0) throw new Error('special still present');
  if (await emptyBtn(page, '15:00', 0).count() === 0) throw new Error('slot not empty after delete');
});

// --- single moves ---
await caseRun('OP-06', '待機→空き枠（クリック移動）＋Undo/Redo', async () => {
  const w0 = await waitingCount(page, 'メイン');
  await clickMove(page, waitingCard(page, 'メイン', T(21)), emptyBtn(page, '15:05', 0));
  if (await cardIn(page, '15:05', 0, T(21)).count() === 0) throw new Error('team not placed');
  if (await waitingCount(page, 'メイン') !== w0 - 1) throw new Error('waiting count did not decrease');
  await page.getByRole('button', { name: '元に戻す' }).click();
  await page.waitForTimeout(400);
  if (await cardIn(page, '15:05', 0, T(21)).count() !== 0) throw new Error('undo did not unplace');
  await page.getByRole('button', { name: 'やり直す' }).click();
  await page.waitForTimeout(400);
  if (await cardIn(page, '15:05', 0, T(21)).count() === 0) throw new Error('redo did not replace');
  return 'undo/redo round-trip ok';
});
await caseRun('OP-07', 'TT→空き枠（クリック移動）', async () => {
  await clickMove(page, cardIn(page, '12:10', 0, T(20)), emptyBtn(page, '15:10', 0));
  if (await cardIn(page, '15:10', 0, T(20)).count() === 0) throw new Error('not moved');
  if (await cardIn(page, '12:10', 0, T(20)).count() !== 0) throw new Error('still at source');
});
await caseRun('OP-08', 'TT→占有済み枠で入替', async () => {
  await clickMove(page, cardIn(page, '12:00', 0, T(19)), cardIn(page, '15:10', 0, T(20)));
  if (await cardIn(page, '15:10', 0, T(19)).count() === 0) throw new Error('t19 not at target');
  if (await cardIn(page, '12:00', 0, T(20)).count() === 0) throw new Error('t20 not swapped back');
});
await caseRun('OP-09', '待機→占有済み枠で入替（既存は同一会場の待機へ）', async () => {
  const w0 = await waitingCount(page, 'メイン');
  await clickMove(page, waitingCard(page, 'メイン', T(22)), cardIn(page, '11:50', 0, T(18)));
  if (await cardIn(page, '11:50', 0, T(22)).count() === 0) throw new Error('t22 not placed');
  if (await waitingCount(page, 'メイン') !== w0) throw new Error('waiting count changed: ' + w0 + '->' + (await waitingCount(page, 'メイン')));
  if (await waitingCard(page, 'メイン', T(18)).count() === 0) throw new Error('displaced t18 not in main waiting');
});
await caseRun('OP-10', 'TT→待機へ戻す', async () => {
  const w0 = await waitingCount(page, 'メイン');
  await cardIn(page, '11:40', 0, T(17)).click();
  await page.waitForTimeout(250);
  await returnToWaiting(page, 'メイン');
  if (await waitingCount(page, 'メイン') !== w0 + 1) throw new Error('waiting did not increase');
  if (await waitingCard(page, 'メイン', T(17)).count() === 0) throw new Error('t17 not in waiting');
});

// --- multi selection ---
await caseRun('OP-11', '複数選択（Ctrl）→相対配置で一括移動', async () => {
  await page.keyboard.down('Control');
  await cardIn(page, '11:20', 0, T(15)).click();
  await cardIn(page, '11:30', 0, T(16)).click();
  await page.keyboard.up('Control');
  await page.waitForTimeout(250);
  const body = await page.locator('body').innerText();
  if (!/2件選択/.test(body)) throw new Error('selection label missing');
  await page.getByRole('button', { name: '移動先を選択' }).click();
  await page.waitForTimeout(250);
  await emptyBtn(page, '16:00', 0).click();
  await page.waitForTimeout(450);
  if (await cardIn(page, '16:00', 0, T(15)).count() === 0) throw new Error('t15 not at 16:00');
  if (await cardIn(page, '16:10', 0, T(16)).count() === 0) throw new Error('t16 not at 16:10 (relative offset)');
});
await caseRun('OP-12', '選択解除（Esc／通常クリック／再クリック）', async () => {
  await page.keyboard.down('Control');
  await cardIn(page, '16:00', 0, T(15)).click();
  await cardIn(page, '16:10', 0, T(16)).click();
  await page.keyboard.up('Control');
  await page.keyboard.press('Escape');
  await page.waitForTimeout(250);
  let body = await page.locator('body').innerText();
  if (/2件選択/.test(body)) throw new Error('Esc did not clear');
  await cardIn(page, '16:00', 0, T(15)).click();
  await page.waitForTimeout(200);
  await page.keyboard.down('Control');
  await cardIn(page, '16:10', 0, T(16)).click();
  await page.keyboard.up('Control');
  await page.waitForTimeout(200);
  body = await page.locator('body').innerText();
  if (!/2件選択/.test(body)) throw new Error('ctrl+click did not add');
  await page.keyboard.down('Control');
  await cardIn(page, '16:10', 0, T(16)).click();
  await page.keyboard.up('Control');
  await page.waitForTimeout(200);
  body = await page.locator('body').innerText();
  if (/2件選択/.test(body)) throw new Error('ctrl re-click did not toggle off');
  await page.keyboard.press('Escape');
});
await caseRun('OP-13', '複数待機→一括配置', async () => {
  await page.keyboard.down('Control');
  await waitingCard(page, 'メイン', T(23)).click();
  await waitingCard(page, 'メイン', T(24)).click();
  await page.keyboard.up('Control');
  await page.waitForTimeout(250);
  await page.getByRole('button', { name: '移動先を選択' }).click();
  await page.waitForTimeout(250);
  await emptyBtn(page, '17:00', 0).click();
  await page.waitForTimeout(450);
  const a = await cardIn(page, '17:00', 0, T(23)).count();
  const b = await cardIn(page, '17:05', 0, T(24)).count() || await cardIn(page, '17:05', 0, T(23)).count();
  if (!a && !b) throw new Error('neither placed at 17:00/17:05');
  return `t23@17:00=${a > 0}, consecutive=${b > 0}`;
});
await caseRun('OP-14', '複数TT→一括で待機へ戻す', async () => {
  const w0 = await waitingCount(page, 'メイン');
  await page.keyboard.down('Control');
  await cardIn(page, '11:00', 0, T(13)).click();
  await cardIn(page, '11:10', 0, T(14)).click();
  await page.keyboard.up('Control');
  await page.waitForTimeout(250);
  await returnToWaiting(page, 'メイン');
  if (await waitingCount(page, 'メイン') !== w0 + 2) throw new Error('waiting +2 expected, got ' + (await waitingCount(page, 'メイン')));
});
await caseRun('OP-15a', '拒否：複数移動→保護特殊枠（状態維持）', async () => {
  await page.keyboard.down('Control');
  await cardIn(page, '16:00', 0, T(15)).click();
  await cardIn(page, '16:10', 0, T(16)).click();
  await page.keyboard.up('Control');
  await page.waitForTimeout(250);
  rev0 = await revision(page);
  await page.getByRole('button', { name: '移動先を選択' }).click();
  await page.waitForTimeout(250);
  await specialIn(page, '15:30', 0, 'テスト保護枠').click();
  await page.waitForTimeout(450);
  if (await revision(page) !== rev0) throw new Error('revision changed on rejected move');
  if (await cardIn(page, '16:00', 0, T(15)).count() === 0) throw new Error('t15 moved despite rejection');
  const body = await page.locator('body').innerText();
  if (!/2件選択/.test(body)) throw new Error('selection lost after rejection');
  await page.keyboard.press('Escape');
});
await caseRun('OP-15b', '拒否：別会場への移動', async () => {
  rev0 = await revision(page);
  await clickMove(page, cardIn(page, '16:00', 0, T(15)), emptyBtn(page, '18:00', 1));
  if (await revision(page) !== rev0) throw new Error('revision changed');
  if (await cardIn(page, '16:00', 0, T(15)).count() === 0) throw new Error('moved cross-venue');
  await page.keyboard.press('Escape');
});
await caseRun('OP-15c', '拒否：範囲外への複数移動', async () => {
  await page.keyboard.down('Control');
  await cardIn(page, '16:00', 0, T(15)).click();
  await cardIn(page, '16:10', 0, T(16)).click();
  await page.keyboard.up('Control');
  await page.waitForTimeout(250);
  rev0 = await revision(page);
  await page.getByRole('button', { name: '移動先を選択' }).click();
  await page.waitForTimeout(250);
  await emptyBtn(page, '21:55', 0).click();
  await page.waitForTimeout(450);
  if (await cardIn(page, '16:00', 0, T(15)).count() === 0 || await cardIn(page, '16:10', 0, T(16)).count() === 0) throw new Error('moved despite out-of-range');
  if (await revision(page) !== rev0) throw new Error('revision changed');
  await page.keyboard.press('Escape');
});
await caseRun('OP-15d', 'ドロップキャンセルで状態不変', async () => {
  rev0 = await revision(page);
  const src = cardIn(page, '16:00', 0, T(15));
  const dt = await page.evaluateHandle(() => { const d = new DataTransfer(); d.setData = () => {}; d.getData = () => ''; return d; });
  await src.dispatchEvent('dragstart', { dataTransfer: dt });
  await src.dispatchEvent('dragend', { dataTransfer: dt });
  await page.waitForTimeout(300);
  if (await revision(page) !== rev0) throw new Error('revision changed on cancel');
});

// --- special moves ---
await caseRun('OP-16', '特殊枠の単独移動（ドラッグ）', async () => {
  await html5Drag(page, specialIn(page, '10:00', 0, '休憩'), cellAt(page, '13:00', 0));
  if (await specialIn(page, '13:00', 0, '休憩').count() === 0) throw new Error('special not moved');
});
await caseRun('OP-05', '特殊枠→チーム枠で入替（上書きで消えない）', async () => {
  await specialIn(page, '13:00', 0, '休憩').click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: '移動先を選択' }).click();
  await page.waitForTimeout(250);
  await cardIn(page, '10:40', 0, T(11)).click();
  await page.waitForTimeout(450);
  if (await specialIn(page, '10:40', 0, '休憩').count() === 0) throw new Error('special not swapped in');
  if (await cardIn(page, '13:00', 0, T(11)).count() === 0) throw new Error('team did not take special slot');
});
await caseRun('OP-17', '特殊枠↔チーム入替（ドラッグ、サブ会場）', async () => {
  await html5Drag(page, specialIn(page, '9:00', 1, '開会式・改'), cellAt(page, '9:50', 1));
  if (await specialIn(page, '9:50', 1, '開会式・改').count() === 0) throw new Error('special not at 9:50');
  if (await cardIn(page, '9:00', 1, T(3)).count() === 0) throw new Error('team not swapped to 9:00');
});
await caseRun('OP-18', '同じ枠へのドロップは無変更', async () => {
  rev0 = await revision(page);
  await html5Drag(page, cardIn(page, '12:00', 0, T(20)), cellAt(page, '12:00', 0));
  if (await revision(page) !== rev0) throw new Error('revision changed on same-slot drop');
});

// --- linkage: warnings / save state ---
await caseRun('OP-23', '警告の連動（間隔を広げると警告が消える）', async () => {
  const before = await openWarnings(page);
  const n0 = (before.text.match(/分|同時/g) || []).length;
  await closeDialog(page);
  await clickMove(page, cardIn(page, '9:35', 1, T(1)), emptyBtn(page, '12:35', 1));
  const after = await openWarnings(page);
  const n1 = (after.text.match(/分|同時/g) || []).length;
  await closeDialog(page);
  if (!(n1 < n0)) throw new Error(`warning entries did not decrease (${n0}->${n1})`);
  return `warning lines ${n0}->${n1}`;
});
await caseRun('OP-22', 'ドラッグ中のドロップ可視表示', async () => {
  const src = cardIn(page, '16:00', 0, T(15));
  const dst = cellAt(page, '18:30', 0);
  const dt = await page.evaluateHandle(() => { const d = new DataTransfer(); d.setData = () => {}; d.getData = () => ''; return d; });
  await src.dispatchEvent('dragstart', { dataTransfer: dt });
  await dst.dispatchEvent('dragover', { dataTransfer: dt });
  await page.waitForTimeout(150);
  const cls = await dst.getAttribute('class');
  await src.dispatchEvent('dragend', { dataTransfer: dt });
  if (!/ttd-drop/.test(cls || '')) throw new Error('no ttd-drop highlight, class=' + cls);
});

await caseRun('OP-24', '同時出演は拒否でなく0分警告になる', async () => {
  // team_2: main 9:10 and parade 11:00. Move the parade appearance to 9:10
  // (same minute as its main appearance; parade 9:50 is occupied by a special
  // after OP-17, so use the parade venue for this case).
  await clickMove(page, cardIn(page, '11:00', 2, T(2)), emptyBtn(page, '9:10', 2));
  if (await cardIn(page, '9:10', 2, T(2)).count() === 0) throw new Error('simultaneous placement was rejected');
  const w = await openWarnings(page);
  await closeDialog(page);
  if (!/0 分/.test(w.text)) throw new Error('no 0-minute warning: ' + w.text.slice(0, 120));
  return 'placed, 0-minute warning shown';
});

// --- JSON roundtrip incl lock (OP-20) ---
await caseRun('OP-20', 'JSON往復で配置と保護状態が一致', async () => {
  const dlPromise = page.waitForEvent('download');
  await page.getByRole('button', { name: '書出' }).click();
  await page.waitForTimeout(300);
  await page.locator('dialog, [role=dialog]').last().locator('button').filter({ hasText: 'JSON' }).first().click();
  const dl = await dlPromise;
  const p = '/tmp/r2-export.json';
  await dl.saveAs(p);
  await closeDialog(page);
  const page2 = await page.context().browser().newContext({ viewport: { width: 1440, height: 900 } }).then(c => c.newPage());
  page2.setDefaultTimeout(9000);
  page2.on('dialog', async d => { await d.accept(); });
  await page2.goto(BASE, { waitUntil: 'networkidle' });
  await importJson(page2, p);
  const t = await teamsText(page2);
  if (t !== '80 / 80') throw new Error('roundtrip teams=' + t);
  const sp = specialIn(page2, '15:30', 0, 'テスト保護枠');
  if (await sp.count() === 0) throw new Error('locked special missing after roundtrip');
  if (await sp.getAttribute('draggable') !== 'false') throw new Error('lock lost after roundtrip');
  await page2.close();
  return 'teams 80/80, locked special preserved';
});

// --- irregular times via TT CSV (OP-21), last because it replaces the TT ---
await caseRun('OP-21', '不規則時刻（9:07）のTT CSV取込と行順', async () => {
  // The TT replacement must refuse while a locked special exists (verified in
  // the dialog message); unlock and delete the OP-03 special first.
  await specialIn(page, '15:30', 0, 'テスト保護枠').click();
  await page.waitForTimeout(300);
  await page.locator('dialog label', { hasText: '保護' }).locator('input[type=checkbox]').uncheck();
  await page.getByRole('button', { name: '保存' }).click();
  await page.waitForTimeout(400);
  await specialIn(page, '15:30', 0, 'テスト保護枠').click();
  await page.waitForTimeout(300);
  await page.getByRole('button', { name: '削除' }).click();
  await page.waitForTimeout(500);
  const fs = await import('node:fs');
  fs.writeFileSync('/tmp/r2-tt.csv', '﻿,メイン,,サブ,,パレ,\n9:07,合成チーム30,9:07,,9:07,\n9:05,合成チーム31,9:05,,9:05,\n');
  await page.getByRole('button', { name: '読込' }).click();
  await page.waitForTimeout(300);
  const csvInputs = page.locator('dialog input[type=file][accept*="csv"]');
  await csvInputs.nth(1).setInputFiles('/tmp/r2-tt.csv');
  await page.waitForTimeout(1000);

  const rows = await page.locator('tbody tr th').allInnerTexts();
  const i07 = rows.findIndex(x => x.trim() === '09:07');
  const i05 = rows.findIndex(x => x.trim() === '09:05');
  if (i07 < 0) throw new Error('9:07 row missing');
  if (!(i05 < i07)) throw new Error('row order wrong: 9:05 idx ' + i05 + ', 9:07 idx ' + i07);
  if (await cardIn(page, '9:07', 0, T(30)).count() === 0) throw new Error('team30 not at 9:07');
  return 'rows ordered 9:05 < 9:07';
});

console.log('\nnative dialogs seen:', JSON.stringify(dialogs.slice(0, 5)));
const fails = summary();
await browser.close();
process.exit(fails ? 1 : 0);

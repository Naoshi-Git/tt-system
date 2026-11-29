// Issue #30: measured density and TT/wait geometry. Synthetic fixtures only.
import assert from 'node:assert/strict';
import { readFile, mkdir } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { chromium } from 'playwright-core';
import { CHROME, BASE, LEGACY_URL, FIXTURE, importJson } from './suite-lib.mjs';

const source = JSON.parse(await readFile(FIXTURE, 'utf8'));
assert.equal(source.teams.length, 80);
const dense = structuredClone(source);
dense.timetable = {};
// Fill early rows with eligible teams; one appearance per team per venue.
const eligible = [dense.teams, dense.teams.filter(t => t.sub === '参加する'),
  dense.teams.filter(t => t.parade === '参加する')];
for (let v = 0; v < 3; v++) {
  for (const [i, team] of eligible[v].slice(0, 35).entries()) {
    const minute = 540 + i * 5;
    const time = Math.floor(minute / 60) + ':' + String(minute % 60).padStart(2, '0');
    (dense.timetable[time] ??= {})[v] = team.id;
  }
}
const sparse = structuredClone(source);
sparse.settings.endTime = '9:10';
sparse.timetable = { '9:00': { '0': source.teams[0].id } };
const datasets = [
  {name:'80-team', data:source, rows:157, placed:29},
  {name:'dense', data:dense, rows:157, placed:Object.values(dense.timetable).flatMap(Object.values).length},
  {name:'no-overflow', data:sparse, rows:3, placed:1}
];
assert.ok(datasets[1].placed > 80);
const out = process.env.TT_DENSITY_SCREENSHOTS || path.join(tmpdir(), 'tt-density-followup');
await mkdir(out, {recursive:true});
const before = process.env.TT_DENSITY_BEFORE_URL;
const viewports = [{width:1280,height:720},{width:1440,height:900}];
let failures = before ? 0 : 1; // missing pre-change screenshots are an incomplete acceptance run
function check(name, fn) {
  try { fn(); console.log('PASS',name); } catch(e) { failures++; console.error('FAIL',name,e.message); }
}
const browser = await chromium.launch({executablePath:CHROME,args:['--no-sandbox','--disable-features=OverlayScrollbar']});
const buffer = ({name,data}) => ({name:name+'.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(data))});
async function open(url, vp, dataset, legacy=false) {
  const ctx = await browser.newContext({viewport:vp});
  const page = await ctx.newPage();
  page.setDefaultTimeout(10000);
  page.on('dialog', d=>d.accept());
  try {
    await page.goto(url,{waitUntil:'networkidle'});
    if(legacy) await page.locator('#file-input-json').setInputFiles(buffer(dataset));
    else await importJson(page,buffer(dataset));
    await page.waitForFunction(({rows,placed,legacy})=>{
      if(legacy) return document.querySelectorAll('#db-table-body tr').length===80 &&
        document.querySelectorAll('.tt-time-cell').length===rows &&
        document.querySelectorAll('.tt-cell .team-card[data-team-id]').length===placed;
      return document.querySelectorAll('.ttd-db tbody tr').length===80 &&
        document.querySelectorAll('.ttd-tt tbody tr').length===rows &&
        document.querySelectorAll('.ttd-tt tbody .ttd-card:not(.ttd-special)').length===placed;
    },{rows:dataset.rows,placed:dataset.placed,legacy});
    // Dismiss success message so it does not consume initial workspace area.
    if(!legacy && await page.locator('.ttd-message button').count()) await page.locator('.ttd-message button').click();
    return {ctx,page};
  } catch(e) {await ctx.close(); throw e;}
}
async function measure(page, legacy=false) {
  return page.evaluate(legacy=>{
    const tt=document.querySelector(legacy?'.tt-container':'.ttd-ttscroll');
    const db=document.querySelector(legacy?'.db-container':'.ttd-db').closest(legacy?'.db-container':'.ttd-scroll');
    const rows=[...tt.querySelectorAll(legacy?'.tt-time-cell':'tbody tr')];
    const cols=[...db.querySelectorAll('thead th')];
    const rect=e=>e.getBoundingClientRect();
    const tr=rect(tt), dr=rect(db);
    const heights=rows.map(e=>rect(e).height).sort((a,b)=>a-b);
    const head=tt.querySelector('thead');
    const top=head?Math.max(tr.top,rect(head).bottom):tr.top;
    return {rows:rows.length,dbColumns:cols.length,visibleRows:rows.filter(e=>rect(e).top>=top-1&&rect(e).bottom<=tr.top+tt.clientHeight+1).length,
      visibleCols:cols.filter(e=>rect(e).left>=dr.left-1&&rect(e).right<=dr.left+db.clientWidth+1).length,
      medianRow:heights[Math.floor(heights.length/2)],ttWidth:tt.clientWidth,dbWidth:db.clientWidth,
      ttHeight:tt.clientHeight,overflow:tt.scrollHeight>tt.clientHeight+1,gutter:tt.offsetWidth-tt.clientWidth};
  },legacy);
}
async function align(page) {
  return page.evaluate(()=>{
    const rect=e=>e.getBoundingClientRect();
    const tt=[...document.querySelectorAll('.ttd-tt thead th')];
    const wait=[...document.querySelectorAll('.ttd-waitgrid > *')];
    return tt.map((el,i)=>({col:i,left:Math.abs(rect(el).left-rect(wait[i]).left),
      right:Math.abs(rect(el).right-rect(wait[i]).right)}));
  });
}
async function assertAlignment(page,label) {
  await page.waitForTimeout(100);
  const deltas=await align(page);
  console.log('ALIGN',label,JSON.stringify(deltas));
  check(label,()=>{assert.equal(deltas.length,4);for(const d of deltas){assert.ok(d.left<=1&&d.right<=1,JSON.stringify(d));}});
}
async function moveTo(page, value) {
  const sep=page.getByRole('separator',{name:'TTとDBの幅'});
  await sep.focus();
  for(let i=0;i<30 && Number(await sep.getAttribute('aria-valuenow'))!==value;i++)
    await sep.press(Number(await sep.getAttribute('aria-valuenow'))>value?'ArrowLeft':'ArrowRight');
  assert.equal(Number(await sep.getAttribute('aria-valuenow')),value);
}
try {
 for(const vp of viewports) {
  for(const dataset of datasets) {
   const key=vp.width+'x'+vp.height+'-'+dataset.name;
   try {
    let legacyMetrics, beforeMetrics;
    if(dataset.name!=='no-overflow') {
      try {
        const old=await open(LEGACY_URL,vp,dataset,true);
        try {legacyMetrics=await measure(old.page,true);await old.page.screenshot({path:path.join(out,key+'-legacy.png')});}
        finally {await old.ctx.close();}
      } catch(e) {failures++;console.error('FAIL',key,'legacy import/measurement',e.message);}
    }
    if(before) {
      try {
        const old=await open(before,vp,dataset);
        try {beforeMetrics=await measure(old.page);await old.page.screenshot({path:path.join(out,key+'-before.png')});}
        finally {await old.ctx.close();}
      } catch(e) {failures++;console.error('FAIL',key,'before import/measurement',e.message);}
    }
    const current=await open(BASE,vp,dataset);
    const {page}=current;
    try {
      const after=await measure(page);
      console.log('DENSITY',key,JSON.stringify({legacy:legacyMetrics,before:beforeMetrics,after}));
      await page.screenshot({path:path.join(out,key+'-after.png')});
      check(key+' data',()=>{assert.equal(after.rows,dataset.rows);assert.equal(after.dbColumns,14);
        assert.equal(after.overflow,dataset.name!=='no-overflow');});
      if(legacyMetrics) check(key+' legacy density target',()=>{
        assert.ok(after.visibleRows>=legacyMetrics.visibleRows,'TT '+after.visibleRows+' < '+legacyMetrics.visibleRows);
        assert.ok(after.visibleCols>=legacyMetrics.visibleCols,'DB '+after.visibleCols+' < '+legacyMetrics.visibleCols);
      });
      if(dataset.name==='80-team') check(key+' Muse density target',()=>{
        assert.ok(after.visibleRows>=(vp.width===1280?14:21),'TT rows='+after.visibleRows);
        assert.ok(after.visibleCols>=(vp.width===1280?9:10),'DB cols='+after.visibleCols);
      });
      await assertAlignment(page,key+' initial');
      for(const width of [25,75,45]) {
        await moveTo(page,width);
        await assertAlignment(page,key+' width '+width);
      }
      const h=page.getByRole('separator',{name:'待機エリアの高さ'});
      await h.focus();await h.press('ArrowUp');await assertAlignment(page,key+' wait resized');
      await page.getByRole('button',{name:'待機を折畳'}).click();
      assert.equal(await page.locator('.ttd-wait').count(),0);
      await page.getByRole('button',{name:'待機を展開'}).click();
      await assertAlignment(page,key+' restored');
      const sticky=await page.evaluate(()=>{
        const table=document.querySelector('.ttd-db'), sc=table.closest('.ttd-scroll');
        sc.scrollLeft=0;const cell=table.querySelector('tbody td:first-child');
        const x=cell.getBoundingClientRect().left;
        sc.scrollLeft=sc.scrollWidth;
        const result={delta:Math.abs(cell.getBoundingClientRect().left-x),scroll:sc.scrollLeft};
        sc.scrollLeft=0;return result;
      });
      check(key+' sticky name',()=>{assert.ok(sticky.scroll>0);assert.ok(sticky.delta<=1,JSON.stringify(sticky));});
      const name=dataset.data.teams[76].name;
      const longName=page.locator('.ttd-dbname').filter({hasText:name});
      assert.equal(await longName.count(),1);
      const nameFits=await longName.evaluate(el=>el.scrollWidth<=el.clientWidth+1&&el.scrollHeight<=el.clientHeight+1&&getComputedStyle(el).whiteSpace!=='nowrap');
      assert.ok(nameFits,'long team name is clipped');
      assert.ok(await page.locator('.ttd-tt .ttd-tag,.ttd-queue .ttd-tag').count()>0);
    } finally {await current.ctx.close();}
   } catch(e) {failures++;console.error('FAIL',key,e.stack||e);}
  }
 }
} finally {await browser.close();}
console.log('Screenshots:',out,'; before URL:',before||'NOT PROVIDED','; failures:',failures);
if(!before) console.warn('Pre-change v2 screenshots not captured: set TT_DENSITY_BEFORE_URL to a locally served base build.');
process.exit(failures?1:0);

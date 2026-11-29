import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,stat} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {chromium} from 'playwright-core';
const root=path.resolve(fileURLToPath(new URL('../../..',import.meta.url)));
const mime={'.html':'text/html;charset=utf-8','.js':'text/javascript','.css':'text/css','.json':'application/json'};
const server=createServer(async(req,res)=>{try{let rel=decodeURIComponent(new URL(req.url,'http://localhost').pathname).replace(/^\/tt-system\//,'');let file=path.resolve(root,rel);if(file!==root&&!file.startsWith(root+path.sep))throw Error('bad path');if((await stat(file)).isDirectory())file=path.join(file,'index.html');res.writeHead(200,{'content-type':mime[path.extname(file)]||'application/octet-stream'});res.end(await readFile(file));}catch{res.writeHead(404);res.end('not found');}});
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const base='http://127.0.0.1:'+server.address().port+'/tt-system/';
let browser;
try{
  const app=await readFile(path.join(root,'app/index.html'),'utf8');
  const preview=await readFile(path.join(root,'preview/v2/index.html'),'utf8');
  for(const src of [...app.matchAll(/(?:src|href)="(\.\/assets\/[^"]+)"/g)].map(m=>m[1])){
    assert(preview.includes(src));assert.deepEqual(await readFile(path.join(root,'app',src)),await readFile(path.join(root,'preview/v2',src)));assert.deepEqual(await readFile(path.join(root,'app',src)),await readFile(path.join(root,'v2/dist',src)));
  }
  assert(!app.includes('noindex'));
  browser=await chromium.launch();const ctx=await browser.newContext({viewport:{width:1440,height:900}});
  const page=await ctx.newPage();page.setDefaultTimeout(15000);page.on('dialog',d=>d.accept());
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.goto(base);await page.waitForURL(base+'app/index.html');await page.getByRole('button',{name:'書出',exact:true}).waitFor();
  assert.equal(await page.locator('a[href*="presenter"]').count(),0);
  const manual=await page.getByRole('link',{name:'Manual'}).evaluate(a=>a.href);assert.equal(manual,base+'manual.html');
  const fixture=path.join(root,'v2/tests/browser/fixtures/big-legacy.json');
  await page.getByRole('button',{name:'読込',exact:true}).click();await page.locator('dialog input[type=file][accept*="json"]').setInputFiles(fixture);
  await page.waitForFunction(()=>document.querySelectorAll('.ttd-db tbody tr').length===80);
  await page.goto(base+'tt.html');await page.waitForURL(base+'app/index.html');await page.waitForFunction(()=>document.querySelectorAll('.ttd-db tbody tr').length===80);
  await page.goto(base+'preview/v2/index.html');await page.waitForFunction(()=>document.querySelectorAll('.ttd-db tbody tr').length===80);
  assert.equal(errors.length,0,errors.join('\n'));
  assert.equal((await ctx.request.get(base+'manual.html')).status(),200);assert.equal((await ctx.request.get(base+'tt-legacy.html')).status(),200);
  console.log('PASS production/legacy routes, exact reviewed assets, guide, shared IndexedDB and import');
}finally{await browser?.close();server.closeAllConnections();await new Promise(resolve=>server.close(resolve));}

// Separate processes: a stuck case cannot block subsequent suites.
import { spawn } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
const dir = path.resolve(process.env.TT_ARTIFACT_DIR || 'test-results/browser');
await mkdir(dir, {recursive:true});
const suites = ['suite-ops.mjs','suite-rv.mjs','suite-density.mjs','suite-interaction.mjs'];
const results = [];
for (const suite of suites) {
  console.log('SUITE START ' + suite);
  const child = spawn(process.execPath, [new URL(suite, import.meta.url).pathname], {
    stdio:'inherit', env:{...process.env, TT_ARTIFACT_DIR:dir}, detached:process.platform !== 'win32'
  });
  const kill = signal => { try { if(process.platform === 'win32') child.kill(signal); else process.kill(-child.pid,signal); } catch {} };
  const result = await new Promise(resolve => {
    let timedOut=false, escalation;
    const timer=setTimeout(() => {
      timedOut=true; console.error('SUITE TIMEOUT ' + suite);
      kill('SIGTERM'); escalation=setTimeout(()=>kill('SIGKILL'), 5000);
    }, 180000);
    child.once('error', e=>{clearTimeout(timer);clearTimeout(escalation);resolve({suite,error:String(e),code:1});});
    child.once('exit',(code,signal)=>{clearTimeout(timer);clearTimeout(escalation);kill('SIGKILL');resolve({suite,code:timedOut?124:(code??1),signal,timedOut});});
  });
  results.push(result); console.log('SUITE END ' + JSON.stringify(result));
}
await writeFile(path.join(dir,'suite-results.json'),JSON.stringify(results,null,2));
process.exitCode=results.some(r=>r.code!==0)?1:0;

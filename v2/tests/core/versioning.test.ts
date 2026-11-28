import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import 'fake-indexeddb/auto';
import {createController,initializeController} from '../../src/controller';
import {active,newWorkspace,validate,type Workspace} from '../../src/domain';
import {migrate} from '../../src/io';
import {MemoryRepository,openRepository} from '../../src/persistence';
import {canonicalJson,createMetadata,editionFilename,readProfile,saveProfile,snapshotHash,validateMetadata} from '../../src/versioning';
import type {VersionController} from '../../src/contract';
import type {EditionInput} from '../../src/version-report-contract';
const input:EditionInput={label:'審査配置調整',editorLabel:'合成編集者',environmentLabel:'PC',note:'合成データ',status:'review'};
const parse=(bytes:Uint8Array):Workspace=>JSON.parse(new TextDecoder().decode(bytes));
const bytes=(x:unknown)=>new TextEncoder().encode(JSON.stringify(x));
const rev=(c:VersionController)=>c.getSnapshot().revision;
async function create(c:VersionController, data=input){
  const result=await c.createEdition(data,rev(c));if(!result.ok)throw Error(result.error);return result.file;
}
async function importJson(c:VersionController,data:Uint8Array){
  const p=await c.previewImport('json',data,rev(c));assert.equal(p.valid,true,JSON.stringify(p.warnings));
  assert.deepEqual(await c.commitPreview(p.token,rev(c)),{ok:true});return p;
}
async function edit(c:VersionController,label='合成特殊枠'){
  const p=await c.previewCommand({kind:'setSpecial',slotId:c.getSnapshot().slots[0].id,label,locked:false},rev(c));assert.equal(p.valid,true);
  assert.deepEqual(await c.commitPreview(p.token,rev(c)),{ok:true});
}
test('canonical SHA-256 excludes root metadata/revision, sorts objects and preserves array order',async()=>{
  const simple={schemaVersion:2,revision:99,activeId:'x',events:[]} as Workspace;
  const expected=createHash('sha256').update('{"activeId":"x","events":[],"schemaVersion":2}').digest('hex');
  assert.equal(await snapshotHash(simple),expected);
  assert.equal(canonicalJson({z:[2,1],a:{d:1,b:'日本語'}}),'{"a":{"b":"日本語","d":1},"z":[2,1]}');
  assert.notEqual(canonicalJson([1,2]),canonicalJson([2,1]));
  assert.throws(()=>canonicalJson({a:undefined}));assert.throws(()=>canonicalJson(NaN));
  const w=newWorkspace();assert.equal(await snapshotHash(w),await snapshotHash({...w,revision:200}));
  assert.notEqual(await snapshotHash(w),await snapshotHash({...w,activeId:'different'}));
});
test('named preview, confirm, stable re-export and report stamp; normal backup does not allocate',async()=>{
  const repo=new MemoryRepository(),c=await initializeController(repo);
  const before=rev(c),preview=await c.previewEdition(input,before);
  assert.equal(preview.sequence,1);assert.equal(rev(c),before);assert.equal((await c.getEditionState()).metadata,undefined);
  assert.equal(parse((await c.exportFile('json')).bytes).metadata,undefined);
  const file=await create(c);assert.equal(file.filename,preview.filename);
  const w=parse(file.bytes),m=w.metadata!;assert.equal(m.checkpoint.sequence,1);assert.equal(m.checkpoint.parentVersionId,null);
  assert.equal(m.checkpoint.sourceRevision,before);assert.equal(m.checkpoint.snapshotSha256,await snapshotHash(w));
  assert.deepEqual(repo.value,w);assert.deepEqual(await c.exportEdition(rev(c)),file);
  const report=await c.getReportSource(rev(c));assert.equal(report.stamp.kind,'edition');
  if(report.stamp.kind==='edition')assert.deepEqual(report.stamp.edition,m.checkpoint);
  await c.exportFile('json');assert.equal((await c.getEditionState()).nextSequence,2);
  assert.equal(rev(c),before+1);
});
test('edits, undo and redo keep checkpoint metadata; dirty report uses current hash',async()=>{
  const c=await initializeController(new MemoryRepository());await edit(c);
  const first=parse((await create(c)).bytes).metadata!.checkpoint;
  assert.equal(c.getSnapshot().canUndo,true);
  assert.deepEqual(await c.undo(rev(c)),{ok:true});assert.equal((await c.getEditionState()).dirty,true);
  assert.equal((await c.getEditionState()).metadata!.checkpoint.versionId,first.versionId);
  await assert.rejects(c.exportEdition(rev(c)));
  const report=await c.getReportSource(rev(c));assert.equal(report.stamp.kind,'draft');
  if(report.stamp.kind==='draft')assert.notEqual(report.stamp.snapshotSha256,first.snapshotSha256);
  assert.deepEqual(await c.redo(rev(c)),{ok:true});assert.equal((await c.getEditionState()).dirty,false);
  assert.equal((await c.exportEdition(rev(c))).filename,editionFilename(c.getSnapshot().event.name,first));
  const second=parse((await create(c)).bytes).metadata!;assert.equal(second.checkpoint.sequence,2);assert.equal(second.checkpoint.parentVersionId,first.versionId);
});
test('imported parent branches on two devices; ordinary dirty backup preserves ancestry and warns',async()=>{
  const origin=await initializeController(new MemoryRepository());const parent=await create(origin);
  const a=await initializeController(new MemoryRepository()),b=await initializeController(new MemoryRepository());
  await edit(a);await importJson(a,parent.bytes);await importJson(b,parent.bytes);
  assert.equal(a.getSnapshot().canUndo,false);await edit(a,'A');await edit(b,'B');
  const af=await create(a),bf=await create(b),am=parse(af.bytes).metadata!,bm=parse(bf.bytes).metadata!;
  assert.equal(am.checkpoint.sequence,2);assert.equal(bm.checkpoint.sequence,2);
  assert.equal(am.checkpoint.parentVersionId,bm.checkpoint.parentVersionId);
  assert.notEqual(am.checkpoint.versionId,bm.checkpoint.versionId);assert.notEqual(af.filename,bf.filename);
  await edit(a,'dirty');const backup=await a.exportFile('json');const p=await importJson(b,backup.bytes);
  assert.ok(p.warnings.some(w=>w.message.includes('確定版と現在の内容が異なります')));
  assert.equal((await b.getEditionState()).dirty,true);assert.equal((await b.getEditionState()).metadata!.checkpoint.versionId,am.checkpoint.versionId);
  assert.equal(b.getSnapshot().canUndo,false);assert.equal(b.getSnapshot().canRedo,false);
});
test('failure and cancellation never publish an edition; retry uses exactly the proposed ID',async()=>{
  const repo=new MemoryRepository(),c=await initializeController(repo);
  const before=rev(c),p=await c.previewEdition(input,before);
  repo.fail=true;const failed=await c.createEdition(input,before);
  assert.equal(failed.ok,false);assert.equal(rev(c),before);assert.equal(repo.value!.metadata,undefined);
  assert.equal((await c.getEditionState()).metadata,undefined);
  await assert.rejects(c.exportEdition(before));
  repo.fail=false;assert.deepEqual(await c.retrySave(),{ok:true});
  assert.equal((await c.exportEdition(rev(c))).filename,p.filename);
  repo.fail=true;assert.equal((await c.createEdition(input,rev(c))).ok,false);
  assert.deepEqual(await c.discardPending(),{ok:true});repo.fail=false;
  assert.equal((await c.getEditionState()).nextSequence,2);
  assert.equal((await c.getEditionState()).metadata!.checkpoint.sequence,1);
});
test('two tabs using IndexedDB CAS cannot both confirm stale edition',async()=>{
  const name='tt-edition-test-'+crypto.randomUUID();
  const a=await initializeController(await openRepository(name)),b=await initializeController(await openRepository(name));
  const results=await Promise.all([a.createEdition(input,rev(a)),b.createEdition(input,rev(b))]);
  assert.equal(results.filter(r=>r.ok).length,1);
  const loser=results[0].ok?b:a;assert.equal((await loser.getEditionState()).metadata,undefined);
  assert.equal((await loser.retrySave()).ok,false);
  const fresh=await initializeController(await openRepository(name));
  assert.equal((await fresh.getEditionState()).metadata!.checkpoint.sequence,1);
});
test('legacy/v2 without metadata accepted; malformed or unsupported extension rejected before replacing',async()=>{
  const legacy={schemaVersion:1,settings:{venues:['メイン','サブ','パレ'],slotDuration:5,startTime:'9:00',endTime:'9:10'},teams:[],timetable:{},waitingArea:{}};
  assert.equal(migrate(legacy).metadata,undefined);assert.equal(migrate(newWorkspace()).metadata,undefined);
  assert.throws(()=>migrate({...legacy,metadata:{metadataVersion:9}}));
  assert.throws(()=>migrate({...newWorkspace(),metadata:null}));
  const c=await initializeController(new MemoryRepository());const w=parse((await create(c)).bytes);
  const bad={...w,metadata:{...w.metadata,metadataVersion:9}};
  assert.equal((await c.previewImport('json',bytes(bad),rev(c))).valid,false);
  const duplicate=structuredClone(w);duplicate.metadata!.history=[duplicate.metadata!.checkpoint];
  assert.throws(()=>validate(duplicate));
  assert.equal((await c.getEditionState()).metadata!.checkpoint.versionId,w.metadata!.checkpoint.versionId);
  const p=await importJson(c,bytes(legacy));assert.equal(p.valid,true);
  assert.equal((await c.getEditionState()).metadata!.checkpoint.versionId,w.metadata!.checkpoint.versionId);
  assert.equal((await c.getEditionState()).dirty,true);
  await importJson(c,bytes(newWorkspace()));assert.equal((await c.getEditionState()).metadata,undefined);
  assert.equal(c.getSnapshot().canUndo,false);
});
test('bounded history preserves newest 100 ancestors, omission count, monotonic IDs and safe filenames',async()=>{
  const w=newWorkspace(),c=createController(new MemoryRepository(),w);
  for(let i=0;i<105;i++)w.metadata=await createMetadata(w,c.getSnapshot(),input);
  const m=w.metadata!;validateMetadata(m);
  assert.equal(m.checkpoint.sequence,105);assert.equal(m.history.length,100);assert.equal(m.history[0].sequence,5);assert.equal(m.omittedHistoryCount,4);
  assert.equal(m.checkpoint.parentVersionId,m.history.at(-1)!.versionId);
  const name=editionFilename('日本/\\:*?"<>|'+ '祭'.repeat(100),{...m.checkpoint,label:'../'+ '🎉'.repeat(100)});
  assert.ok(name.startsWith('105_'));assert.ok(name.endsWith('_'+m.checkpoint.versionId.slice(0,8)+'.json'));
  assert.doesNotMatch(name,/[\\/:*?"<>|]/);assert.ok(new TextEncoder().encode(name).length<255);
});
test('local profile is separate from imported editor name',async()=>{
  const storage=new Map<string,string>(),prior=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:(k:string)=>storage.get(k)??null,setItem:(k:string,v:string)=>storage.set(k,v)}});
  try{
    saveProfile({editorLabel:'端末利用者',environmentLabel:'スマホ'});assert.deepEqual(readProfile(),{editorLabel:'端末利用者',environmentLabel:'スマホ'});
    const c=await initializeController(new MemoryRepository()),origin=await initializeController(new MemoryRepository());await importJson(c,(await create(origin)).bytes);
    assert.deepEqual(c.getEditorProfile(),{editorLabel:'端末利用者',environmentLabel:'スマホ'});
    assert.equal((await c.getEditionState()).metadata!.checkpoint.editorLabel,input.editorLabel);
  }finally{if(prior)Object.defineProperty(globalThis,'localStorage',prior);else Reflect.deleteProperty(globalThis,'localStorage');}
});

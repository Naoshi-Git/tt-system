import type {Command,ExportKind,ImportKind,Preview,Result,Snapshot,VersionController} from '../contract';
import {active,applyCommand,clone,derive,id,newWorkspace,validate,type Workspace} from '../domain';
import {exportData,importData,migrate} from '../io';
import {openRepository,type Repository} from '../persistence';
import {createMetadata,editionFilename,namedFile,nextSequence,normalizeInput,readProfile,reportSource,saveProfile,snapshotHash} from '../versioning';
import type {EditionInput,EditionMetadata} from '../version-report-contract';
const error=(e:unknown)=>e instanceof Error?e.message:String(e);
const fail=(e:unknown):Result=>({ok:false,error:error(e)});
type Pending={next:Workspace;undo:Workspace[];redo:Workspace[]};
export function createController(repository:Repository,initial:Workspace,recoveryNotice?:string):VersionController {
let current=clone(validate(initial)),undoStack:Workspace[]=[],redoStack:Workspace[]=[],status:Snapshot['saveStatus']='saved',saveError:string|undefined,pending:Pending|undefined,busy=false;
const listeners=new Set<()=>void>(),previews=new Map<string,{revision:number;next:Workspace;resetHistory:boolean}>();
let editionCandidate:{revision:number;input:string;metadata:EditionMetadata}|undefined;
function makeSnapshot():Snapshot{const d=active(current);return clone({schemaVersion:2,revision:current.revision,event:d.event,events:current.events.map(e=>({id:e.event.id,name:e.event.name})),teams:d.teams,...derive(d),slots:d.slots,canUndo:undoStack.length>0,canRedo:redoStack.length>0,saveStatus:status,saveError,recoveryNotice});}
let snapshot=makeSnapshot();
function publish(){snapshot=makeSnapshot();for(const f of listeners){try{f();}catch(e){console.error(e);}}}
function check(revision:number){if(busy||pending)throw Error('Save pending; retry before editing');if(revision!==current.revision)throw Error('Stale revision');}
function preview(revision:number,work:()=>{next:Workspace;notes:string[];resetHistory?:boolean}):Preview{const token=id();try{check(revision);const {next,notes,resetHistory=false}=work();validate(next);previews.clear();previews.set(token,{revision,next,resetHistory});return {token,revision,valid:true,warnings:[...derive(active(next)).warnings.filter(w=>!derive(active(current)).warnings.some(old=>old.code===w.code&&old.entryId===w.entryId&&old.message===w.message&&JSON.stringify(old.slotIds)===JSON.stringify(w.slotIds))),...notes.filter(message=>message.startsWith('要確認')||message.startsWith('DB未一致')).map(message=>({code:'import-review',message,severity:'warning' as const}))],changes:notes};}catch(e){return {token,revision,valid:false,warnings:[{code:'invalid',message:error(e),severity:'error'}],changes:[]};}}
async function persist(p:Pending):Promise<Result>{if(busy)return fail('Save in progress');busy=true;pending=p;status='saving';saveError=undefined;publish();try{await repository.save(p.next,current.revision);current=p.next;undoStack=p.undo;redoStack=p.redo;pending=undefined;previews.clear();editionCandidate=undefined;status='saved';return {ok:true};}catch(e){status='error';saveError=error(e);return fail(e);}finally{busy=false;publish();}}
function nextRevision(w:Workspace){const n=clone(w);n.revision=current.revision+1;return validate(n);}
function undoRevision(w:Workspace){const n=clone(w);if(current.metadata)n.metadata=clone(current.metadata);else delete n.metadata;return nextRevision(n);}
async function candidate(input:EditionInput,revision:number){check(revision);const key=JSON.stringify(normalizeInput(input));if(editionCandidate?.revision===revision&&editionCandidate.input===key)return editionCandidate.metadata;const w=clone(current),view=clone(snapshot);const metadata=await createMetadata(w,view,input);check(revision);editionCandidate={revision,input:key,metadata};return metadata;}
return {getSnapshot:()=>snapshot,subscribe:f=>{listeners.add(f);return ()=>{listeners.delete(f);};},
async previewCommand(command:Command,expectedRevision:number){return preview(expectedRevision,()=>({next:applyCommand(current,command),notes:({move:['配置を変更'],setSpecial:['特殊枠を設定'],clearSlot:['枠を空にする'],settings:['設定を変更'],renameTeam:['チーム名を変更'],deleteTeam:['チームを削除'],createEvent:['新規イベントを作成'],clearEvent:['現在のイベントの全データを初期化']} satisfies Record<Command['kind'],string[]>)[command.kind]}));},
async previewImport(kind:ImportKind,bytes:Uint8Array,expectedRevision:number){
try{check(expectedRevision);const r=importData(current,kind,bytes);const whole=kind==='json'&&r.notes.some(n=>n.startsWith('JSON：'));
const resetHistory=whole&&Boolean(current.metadata||r.workspace.metadata);
if(resetHistory)r.notes.push('版の系譜を置換するため、Undo/Redo履歴を初期化します');
if(whole&&r.workspace.metadata){const e=r.workspace.metadata.checkpoint;
if(e.snapshotSha256!==await snapshotHash(r.workspace))r.notes.push('要確認：確定版と現在の内容が異なります（編集済みバックアップ、または内容変更）。元の版情報は保持します。');
}
return preview(expectedRevision,()=>({next:r.workspace,notes:r.notes.length?r.notes:['Import '+kind],resetHistory}));
}catch(e){return preview(expectedRevision,()=>{throw e;});}},
async commitPreview(token,revision){try{check(revision);const p=previews.get(token);if(!p||p.revision!==revision)throw Error('Invalid or stale preview');previews.delete(token);return await persist({next:nextRevision(p.next),undo:p.resetHistory?[]:[...undoStack,current].slice(-50),redo:[]});}catch(e){return fail(e);}},
async undo(revision){try{check(revision);const prev=undoStack.at(-1);if(!prev)throw Error('Nothing to undo');return await persist({next:undoRevision(prev),undo:undoStack.slice(0,-1),redo:[...redoStack,current]});}catch(e){return fail(e);}},
async redo(revision){try{check(revision);const next=redoStack.at(-1);if(!next)throw Error('Nothing to redo');return await persist({next:undoRevision(next),undo:[...undoStack,current],redo:redoStack.slice(0,-1)});}catch(e){return fail(e);}},
async retrySave(){return pending?persist(pending):{ok:true};},
async discardPending(){if(busy)return fail('Save in progress');pending=undefined;previews.clear();editionCandidate=undefined;status='saved';saveError=undefined;publish();return {ok:true};},
async exportFile(kind:ExportKind){return exportData(current,kind);},
async getEditionState(){const w=clone(current),e=w.metadata;return {metadata:e,dirty:!e||e.checkpoint.snapshotSha256!==await snapshotHash(w),nextSequence:nextSequence(e),revision:w.revision,eventName:active(w).event.name,eventCount:w.events.length};},
async previewEdition(input,revision){const metadata=await candidate(input,revision);check(revision);return {filename:editionFilename(active(current).event.name,metadata.checkpoint),sequence:metadata.checkpoint.sequence,eventCount:current.events.length};},
async createEdition(input,revision){try{const metadata=await candidate(input,revision);check(revision);const n=nextRevision({...clone(current),metadata});const file=await namedFile(n);check(revision);const result=await persist({next:n,undo:undoStack,redo:redoStack});return result.ok?{ok:true,file}:result;}catch(e){return {ok:false,error:error(e)};}},
async exportEdition(revision){check(revision);const file=await namedFile(clone(current));check(revision);return file;},
async getReportSource(revision){check(revision);const source=await reportSource(clone(current),clone(snapshot));check(revision);return source;},
getEditorProfile:readProfile,setEditorProfile:saveProfile,
async selectEvent(eventId){try{check(current.revision);if(eventId===current.activeId)return {ok:true};const n=clone(current);n.activeId=eventId;return await persist({next:nextRevision(n),undo:[],redo:[]});}catch(e){return fail(e);}}};
}
export async function initializeController(repository?:Repository):Promise<VersionController>{const repo=repository??await openRepository();const stored=await repo.load();if(stored!==null){const w=migrate(stored);if((stored as Workspace).schemaVersion!==2)await repo.save(w,(stored as Workspace).revision??null);return createController(repo,w,repo.recoveryNotice);} // Do not auto-import or delete legacy localStorage; explicit preview is required.
const w=newWorkspace();await repo.save(w,null);return createController(repo,w);}
export const initController=initializeController;
export function readLegacyBackup():Uint8Array|null{const raw=localStorage.getItem('tt-system-state');return raw===null?null:new TextEncoder().encode(raw);}

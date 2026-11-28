import {clone,validate,type Workspace} from '../domain';
import {migrate} from '../io';
import {validateMetadata} from '../versioning';
export interface Repository {load():Promise<unknown|null>;save(value:Workspace,expectedRevision:number|null):Promise<void>;recoveryNotice?:string}
export class MemoryRepository implements Repository {value:Workspace|null=null;fail=false;async load(){return clone(this.value);}async save(value:Workspace,expectedRevision:number|null){if(this.fail)throw Error('Simulated save failure');if((this.value?.revision??null)!==expectedRevision)throw Error('Storage revision conflict');this.value=clone(validate(value));}}
type RecordState='absent'|'valid'|'corrupt'|'unsupported';
function classify(value:unknown):RecordState{
  if(value===undefined)return 'absent';
  if(value===null||typeof value!=='object')return 'corrupt';
  const schema=(value as {schemaVersion?:unknown}).schemaVersion;
  if(schema!==undefined&&schema!==1&&schema!==2)return 'unsupported';
  if(Object.prototype.hasOwnProperty.call(value,'metadata')){try{if(schema!==2)return 'unsupported';validateMetadata((value as Workspace).metadata);}catch{return 'unsupported';}}
  try{migrate(value);return 'valid';}catch{return 'corrupt';}
}
const revisionOf=(value:unknown):number|null=>(value as {revision?:number}|undefined)?.revision??null;
export async function openRepository(name='tt-system-v2'):Promise<Repository>{
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{const req=indexedDB.open(name,1);req.onupgradeneeded=()=>{if(!req.result.objectStoreNames.contains('workspace'))req.result.createObjectStore('workspace');};req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);req.onblocked=()=>reject(Error('Database upgrade blocked'));});
  db.onversionchange=()=>db.close();
  const repo:Repository={
    load:()=>new Promise((resolve,reject)=>{
      const tx=db.transaction('workspace','readonly'),store=tx.objectStore('workspace');const q=store.get('current'),p=store.get('previous');
      tx.oncomplete=()=>{
        repo.recoveryNotice=undefined;
        const a=classify(q.result),b=classify(p.result);
        if(a==='valid'){resolve(clone(q.result));return;}
        if(a==='unsupported'){reject(Error('Unsupported storage schema'));return;}
        if(b==='valid'){repo.recoveryNotice='現在の保存データに異常があったため、前回の保存状態から復旧しました。直近の変更が失われている可能性があります。内容を確認し、JSONを保存してください。';resolve(clone(p.result));return;}
        if(a==='absent'&&b==='absent'){resolve(null);return;}
        reject(Error(b==='unsupported'?'Unsupported storage schema':'No valid storage backup'));
      };
      tx.onabort=tx.onerror=()=>reject(tx.error??Error('Read failed'));
    }),
    save:(value,expected)=>new Promise<void>((resolve,reject)=>{
      validate(value);const tx=db.transaction('workspace','readwrite'),store=tx.objectStore('workspace');let error:Error|undefined;
      const q=store.get('current'),p=store.get('previous');let ready=0;
      const abort=(message:string)=>{error=Error(message);tx.abort();};
      const write=()=>{
        if(++ready!==2)return;
        const a=classify(q.result),b=classify(p.result);
        if(a==='unsupported'||(a!=='valid'&&b==='unsupported')){abort('Unsupported storage schema');return;}
        const existing=a==='valid'?q.result:b==='valid'?p.result:undefined;
        if(existing===undefined&&(a!=='absent'||b!=='absent')){abort('No valid storage backup');return;}
        if(revisionOf(existing)!==expected){abort('Storage revision conflict: reload or export before retry');return;}
        if(a==='valid')store.put(q.result,'previous');
        store.put(clone(value),'current');
      };
      q.onsuccess=write;p.onsuccess=write;
      tx.oncomplete=()=>resolve();tx.onabort=tx.onerror=()=>reject(error??tx.error??Error('Save failed'));
    })
  };
  return repo;
}

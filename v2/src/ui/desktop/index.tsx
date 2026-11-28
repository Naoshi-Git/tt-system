import { useEffect, useMemo, useRef, useState } from 'react';
import type { DragEvent, KeyboardEvent, PointerEvent, ReactNode } from 'react';
import type { ViewProps, EntryView, Slot, Source, Destination, Command, Preview, Result, ImportKind, ExportKind, EventSettings, TagKey, VenueId } from '../../contract';
import {matchesEntry,errorText,isStorageConflict,reloadLatest} from '../shared';
import {AdvancedExport} from '../advanced-export';
import {supportsVersioning} from '../../contract';
import '../tokens.css';
import './desktop.css';

const tagNames: Record<TagKey, string> = {block:'ブロック',region:'地域',members:'人数',judging:'メイン審査',parade:'パレード',note:'TT配慮項目',remarks:'備考'};
const tagKeys = Object.keys(tagNames) as TagKey[];
const exports: [ExportKind,string][] = [['json','JSON バックアップ'],['db-csv','Database CSV'],['tt-csv','Timetable CSV'],['db-template','Database テンプレート'],['tt-template','TT テンプレート']];
const imports: [ImportKind,string][] = [['db-csv','① Database CSV'],['tt-csv','② Timetable CSV'],['json','JSON バックアップ']];
const clock = (m: number) => String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');
const sourceKey = (s: Source) => s.kind==='slot' ? JSON.stringify(['slot',s.slotId]) : JSON.stringify(['waiting',s.venueId,s.entryId]);
const clamp = (n:number,min:number,max:number) => Math.max(min,Math.min(max,n));
type Modal = 'import'|'export'|'settings'|'warnings'|'detail'|'special'|'clear'|null;
type Value = string|number|null;
const compare = (a:Value,b:Value) => a===null ? (b===null?0:1) : b===null ? -1 : typeof a==='number' && typeof b==='number' ? a-b : String(a).localeCompare(String(b),'ja',{numeric:true});
const blockClass = (v:string) => /^[ABCD]$/.test(v) ? ' ttd-block-'+v.toLowerCase() : '';
function Tag({children,block,warning=false}:{children:ReactNode;block?:string;warning?:boolean}) {
  return <span className={'ttd-tag'+(block?blockClass(block):'')+(warning?' ttd-warn':'')}>{children}</span>;
}
function Dialog({title,children,onClose,busy}:{title:string;children:ReactNode;onClose:()=>void;busy:boolean}) {
  const ref=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const node=ref.current;node?.showModal();return()=>{node?.close();};},[]);
  return <dialog ref={ref} className="ttd-dialog" aria-label={title} onCancel={e=>{e.preventDefault();if(!busy)onClose();}}>
    <header><h2>{title}</h2><button type="button" disabled={busy} onClick={onClose}>閉じる</button></header>{children}
  </dialog>;
}

export function DesktopView({snapshot,controller}:ViewProps) {
  const {event,entries,slots,waiting,revision}=snapshot;
  const venues=event.venues;
  const [query,setQuery]=useState('');
  const [block,setBlock]=useState('');
  const [sort,setSort]=useState({col:0,asc:true});
  const [width,setWidth]=useState(45);
  const [waitHeight,setWaitHeight]=useState(112);
  const [fold,setFold]=useState(false);
  const [selection,setSelection]=useState<Source[]>([]);
  const [targeting,setTargeting]=useState(false);
  const [hover,setHover]=useState('');
  const drag=useRef<Source[]|null>(null);
  const dragRevision=useRef<number|null>(null);
  const [modal,setModal]=useState<Modal>(null);
  const modalRevision=useRef(revision);
  const [detailId,setDetailId]=useState('');
  const [specialId,setSpecialId]=useState('');
  const [specialLabel,setSpecialLabel]=useState('');
  const [specialLocked,setSpecialLocked]=useState(false);
  const [names,setNames]=useState<[string,string,string]>(['','','']);
  const [settings,setSettings]=useState<EventSettings>(event.settings);
  const [busy,setBusy]=useState(false);
  const locked=useRef(false);
  const [message,setMessage]=useState('');
  const [failed,setFailed]=useState(false);
  const workspace=useRef<HTMLDivElement>(null);
  const leftPane=useRef<HTMLElement>(null);
  const ttScroll=useRef<HTMLDivElement>(null);
  // Use the actual TT scrollbar gutter, including overlay-scrollbar environments.
  useEffect(()=>{
    const pane=leftPane.current, scroll=ttScroll.current;
    if(!pane||!scroll)return;
    const sync=()=>pane.style.setProperty('--ttd-scroll-gutter',Math.max(0,scroll.offsetWidth-scroll.clientWidth)+'px');
    sync();
    const observer=new ResizeObserver(sync);
    observer.observe(scroll);
    return()=>observer.disconnect();
  },[]);
  const byId=useMemo(()=>new Map(entries.map(e=>[e.entry.id,e])),[entries]);
  const slotById=useMemo(()=>new Map(slots.map(s=>[s.id,s])),[slots]);
  const rows=useMemo(()=>{
    const map=new Map<number,Map<VenueId,Slot>>();
    for(const s of slots){let row=map.get(s.minute);if(!row){row=new Map();map.set(s.minute,row);}row.set(s.venueId,s);}
    return [...map.entries()].sort((a,b)=>a[0]-b[0]);
  },[slots]);
  const blocks=useMemo(()=>[...new Set(entries.map(e=>e.entry.block).filter(Boolean))].sort(),[entries]);
  const matches=(e:EntryView)=>matchesEntry(e,query,block);
  const values=(e:EntryView):Value[]=>[e.team.name,e.entry.block,e.team.region,e.entry.mainJudging,e.entry.parade,e.entry.sub,e.entry.memberCount,...venues.map(v=>e.appearances.find(a=>a.venueId===v.id)?.minute??null),e.intervals[0]??null,e.intervals[1]??null,e.entry.note,e.entry.remarks];
  const labels=['チーム名','ブロック','地域','メイン審査','パレード','サブ','人数',...venues.map(v=>v.name),'1→2','2→3','TT配慮','備考'];
  const db=entries.filter(matches).map(e=>({e,v:values(e)})).sort((a,b)=>(sort.asc?1:-1)*compare(a.v[sort.col]??null,b.v[sort.col]??null)||a.e.entry.id.localeCompare(b.e.entry.id));
  const detail=byId.get(detailId);
  const special=slotById.get(specialId);
  const countWaiting=venues.reduce((n,v)=>n+(waiting[v.id]?.length??0),0);
  const selectedKeys=new Set(selection.map(sourceKey));
  const clearSelection=()=>{setSelection([]);setTargeting(false);};
  const report=(text:string,isError=false)=>{setMessage(text);setFailed(isError);};
  useEffect(()=>{setSelection([]);setTargeting(false);drag.current=null;dragRevision.current=null;setHover('');},[revision,event.id]);
  useEffect(()=>{if(block && !blocks.includes(block))setBlock('');},[block,blocks]);
  const run=async (fn:()=>Promise<boolean>)=>{
    if(locked.current)return false;
    locked.current=true;setBusy(true);report('');
    try{return await fn();}catch(e){report(errorText(e),true);return false;}finally{locked.current=false;setBusy(false);}
  };
  const checkResult=(res:Result,success:string)=>{
    if(!res.ok){report(errorText(res.error),true);return false;}
    report(success);return true;
  };
  const applyPreview=async(p:Preview,expected:number,confirmLabel?:string)=>{
    const lines=[...p.changes,...p.warnings.map(w=>errorText(w.message))];
    if(!p.valid || p.revision!==expected || controller.getSnapshot().revision!==expected){report(lines.join(' / ')||'操作を実行できません。再試行してください。',true);return false;}
    if(confirmLabel || p.warnings.length){
      if(!window.confirm([confirmLabel||'警告を確認して操作を続けますか？',...lines].join('\n')))return false;
    }
    const ok=checkResult(await controller.commitPreview(p.token,expected),'変更を反映しました');
    if(ok && p.warnings.length)report(p.warnings.map(w=>w.message).join(' / '));
    return ok;
  };
  const command=(cmd:Command,confirmLabel?:string,expected=revision)=>run(async()=>applyPreview(await controller.previewCommand(cmd,expected),expected,confirmLabel));
  const history=(kind:'undo'|'redo')=>run(async()=>checkResult(await controller[kind](revision),kind==='undo'?'元に戻しました':'やり直しました'));
  const retry=()=>run(async()=>checkResult(await controller.retrySave(),'保存を再試行しました'));
  const discard=()=>run(async()=>window.confirm('保存に失敗した変更を破棄し、保存済み状態を維持しますか？')?checkResult(await controller.discardPending(),'未保存の変更を破棄しました'):false);
  useEffect(()=>{
    const key=(e:globalThis.KeyboardEvent)=>{
      const el=e.target as HTMLElement|null;
      if(modal||el?.closest('input,textarea,select,[contenteditable=true]'))return;
      if(e.key==='Escape'){clearSelection();return;}
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='z'){e.preventDefault();if(e.shiftKey?snapshot.canRedo:snapshot.canUndo)void history(e.shiftKey?'redo':'undo');}
      if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='y'){e.preventDefault();if(snapshot.canRedo)void history('redo');}
    };
    window.addEventListener('keydown',key);return()=>window.removeEventListener('keydown',key);
  });
  const venueOf=(s:Source)=>s.kind==='waiting'?s.venueId:slotById.get(s.slotId)?.venueId;
  const select=(s:Source,multi:boolean)=>{
    if(busy)return;
    if(!multi){setSelection([s]);return;}
    setSelection(old=>{
      if(old.some(a=>sourceKey(a)===sourceKey(s)))return old.filter(a=>sourceKey(a)!==sourceKey(s));
      if(old.some(a=>a.kind!==s.kind||venueOf(a)!==venueOf(s)))return [s];
      if(s.kind==='slot'&&(slotById.get(s.slotId)?.occupancy.kind==='special'||old.some(a=>a.kind==='slot'&&slotById.get(a.slotId)?.occupancy.kind==='special')))return [s];
      return [...old,s];
    });
  };
  const startDrag=(e:DragEvent,s:Source)=>{
    if(busy){e.preventDefault();return;}
    const group=selectedKeys.has(sourceKey(s))?selection:[s];
    // TT first source is the dragged anchor; waiting uses selection order as in legacy.
    drag.current=s.kind==='waiting'?group:[s,...group.filter(a=>sourceKey(a)!==sourceKey(s))];dragRevision.current=revision;
    e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',sourceKey(s));
  };
  const endDrag=()=>{drag.current=null;dragRevision.current=null;setHover('');};
  const move=async (sources:Source[],destination:Destination,expected=revision)=>{
    if(!sources.length||busy)return;
    const destVenue=destination.kind==='waiting'?destination.venueId:slotById.get(destination.slotId)?.venueId;
    if(sources.some(s=>venueOf(s)!==destVenue)){report('同じ会場内で移動してください。',true);return;}
    if(destination.kind==='waiting'&&sources.some(s=>s.kind!=='slot'||slotById.get(s.slotId)?.occupancy.kind!=='entry')){report('待機に戻せるのは配置済みチームのみです。',true);return;}
    if(sources.length===1&&sources[0]?.kind==='slot'&&destination.kind==='slot'&&sources[0].slotId===destination.slotId)return;
    if(await command({kind:'move',sources,destination},undefined,expected))clearSelection();
  };
  const dropProps=(destination:Destination,key:string)=>({
    onDragOver:(e:DragEvent)=>{if(!drag.current||busy)return;e.preventDefault();e.dataTransfer.dropEffect='move';setHover(key);},
    onDragLeave:(e:DragEvent)=>{if(!(e.relatedTarget instanceof Node)||!e.currentTarget.contains(e.relatedTarget))setHover(old=>old===key?'':old);},
    onDrop:(e:DragEvent)=>{e.preventDefault();const s=drag.current;const expected=dragRevision.current;endDrag();if(s&&expected!==null)void move(s,destination,expected);}
  });
  const showDetail=(id:string)=>{modalRevision.current=revision;setDetailId(id);setModal('detail');};
  const showSpecial=(s:Slot)=>{modalRevision.current=revision;setSpecialId(s.id);setSpecialLabel(s.occupancy.kind==='special'?s.occupancy.label:'');setSpecialLocked(s.occupancy.kind==='special'&&s.occupancy.locked);setModal('special');};
  const openSettings=()=>{modalRevision.current=revision;setNames([venues[0].name,venues[1].name,venues[2].name]);setSettings({...event.settings,thresholds:[...event.settings.thresholds],tagVisibility:{...event.settings.tagVisibility}});setModal('settings');};
  const close=()=>setModal(null);
  const importFile=(kind:ImportKind,file:File)=>run(async()=>{
    const bytes=new Uint8Array(await file.arrayBuffer());
    const ok=await applyPreview(await controller.previewImport(kind,bytes,revision),revision,'「'+file.name+'」を読み込みます。変更内容を確認してください。');if(ok&&kind==='json')setModal(null);return ok;
  });
  const download=(kind:ExportKind)=>run(async()=>{
    const file=await controller.exportFile(kind);
    const bytes=new Uint8Array(file.bytes.byteLength);bytes.set(file.bytes);
    const url=URL.createObjectURL(new Blob([bytes.buffer],{type:file.mime}));
    try{const a=document.createElement('a');a.href=url;a.download=file.filename;document.body.appendChild(a);a.click();a.remove();}finally{window.setTimeout(()=>URL.revokeObjectURL(url),1000);}
    report(file.filename+' を書き出しました');return true;
  });
  const resize=(e:PointerEvent<HTMLDivElement>,axis:'x'|'y')=>{
    if(e.button!==0)return;e.preventDefault();const el=e.currentTarget;el.setPointerCapture(e.pointerId);
    const rect=workspace.current?.getBoundingClientRect();const pane=leftPane.current?.getBoundingClientRect();
    const initial=e.clientY,initialH=waitHeight;
    const onMove=(p:globalThis.PointerEvent)=>{if(axis==='x'&&rect)setWidth(clamp((p.clientX-rect.left)/rect.width*100,25,75));if(axis==='y')setWaitHeight(clamp(initialH+initial-p.clientY,60,Math.min(500,(pane?.height??600)-90)));};
    const end=()=>{el.removeEventListener('pointermove',onMove);el.removeEventListener('lostpointercapture',end);};
    el.addEventListener('pointermove',onMove);el.addEventListener('lostpointercapture',end);
  };
  const resizeKey=(e:KeyboardEvent<HTMLDivElement>,axis:'x'|'y')=>{
    const delta=axis==='x'?(e.key==='ArrowLeft'?-2:e.key==='ArrowRight'?2:0):(e.key==='ArrowUp'?16:e.key==='ArrowDown'?-16:0);
    if(!delta)return;e.preventDefault();if(axis==='x')setWidth(n=>clamp(n+delta,25,75));else setWaitHeight(n=>clamp(n+delta,60,Math.min(500,(leftPane.current?.clientHeight??600)-90)));
  };
  const card=(e:EntryView,s:Source)=>{
    const vis=event.settings.tagVisibility;
    const tags:Record<TagKey,string>={block:e.entry.block,region:e.team.region,members:String(e.entry.memberCount)+'人',judging:e.entry.mainJudging,parade:e.entry.parade,note:e.entry.note,remarks:e.entry.remarks};
    return <button type="button" draggable={!busy} aria-pressed={selectedKeys.has(sourceKey(s))} title={e.team.name+'（ダブルクリックで詳細）'} className={'ttd-card'+(selectedKeys.has(sourceKey(s))?' ttd-selected':'')+(e.warnings.length?' ttd-haswarn':'')+(!matches(e)?' ttd-dim':'')}
      onDragStart={ev=>startDrag(ev,s)} onDragEnd={endDrag} onClick={ev=>{ev.stopPropagation();if(targeting&&s.kind==='slot'){void move(selection,{kind:'slot',slotId:s.slotId});return;}select(s,ev.ctrlKey||ev.metaKey);}} onDoubleClick={ev=>{ev.stopPropagation();showDetail(e.entry.id);}} onKeyDown={ev=>{if(ev.key==='Enter'&&!ev.ctrlKey&&!ev.metaKey&&!targeting){ev.preventDefault();showDetail(e.entry.id);}}}>
      <strong>{e.team.name}</strong><span className="ttd-tags">{tagKeys.filter(k=>vis[k]&&tags[k]).map(k=><Tag key={k} block={k==='block'?tags[k]:undefined}>{tags[k]}</Tag>)}{e.warnings.length>0&&<Tag warning>⚠ {e.warnings.length}</Tag>}</span>
    </button>;
  };
  const status={saved:'保存済み',saving:'保存中…',unsaved:'未保存',error:'保存エラー'}[snapshot.saveStatus];
  const cellValue=(v:Value,i:number,e:EntryView)=>{
    if(v===null||v==='')return '—';
    if(i===1)return <Tag block={String(v)}>{v}</Tag>;
    if(i>=7&&i<=9)return clock(Number(v));
    if(i===10||i===11)return <span className={e.warnings.length&&Number(v)<event.settings.thresholds[i-10]!?'ttd-warn':''}>{v}分</span>;
    if(i>=2&&i<=5)return <Tag>{v}</Tag>;
    return v;
  };
  return <div className="ttd-shell" aria-busy={busy}>
    <header className="ttd-header"><h1>TT-System</h1><span className="ttd-muted">{event.name}</span>
      {snapshot.events.length>1&&<select aria-label="イベント選択" disabled={busy} value={event.id} onChange={e=>{const id=e.target.value;void run(async()=>checkResult(await controller.selectEvent(id),'イベントを切り替えました'));}}>{snapshot.events.map(x=><option key={x.id} value={x.id}>{x.name}</option>)}</select>}
      <span className="ttd-spacer"/><button disabled={busy} onClick={()=>{const name=window.prompt("新しいイベント名");if(name?.trim())void command({kind:"createEvent",name});}}>新規イベント</button><button disabled={busy} onClick={()=>setModal('import')}>読込</button><button disabled={busy} onClick={()=>setModal('export')}>書出</button><button disabled={busy} onClick={openSettings}>設定</button><button disabled={busy} onClick={()=>{modalRevision.current=revision;setModal('clear');}}>クリア</button><a href={window.location.pathname.includes("/preview/v2/")?"../../manual.html":"../manual.html"} target="_blank" rel="noreferrer">Manual</a>
    </header>
    <div className="ttd-toolbar"><input type="search" aria-label="チーム検索" placeholder="チーム名・地域・配慮項目" value={query} onChange={e=>setQuery(e.target.value)}/>
      <select aria-label="ブロック絞込" value={block} onChange={e=>setBlock(e.target.value)}><option value="">全ブロック</option>{blocks.map(b=><option key={b}>{b}</option>)}</select>
      <span className="ttd-spacer"/>
      <button disabled={busy||!snapshot.canUndo} onClick={()=>void history('undo')}>元に戻す</button><button disabled={busy||!snapshot.canRedo} onClick={()=>void history('redo')}>やり直す</button>
      <button className={snapshot.warnings.length?'ttd-warn':''} onClick={()=>setModal('warnings')}>警告 {snapshot.warnings.length}</button><button onClick={()=>setFold(v=>!v)}>{fold?'待機を展開':'待機を折畳'}</button>
    </div>
    <main ref={workspace} className="ttd-work" style={{gridTemplateColumns:'minmax(0,'+width+'fr) 6px minmax(0,'+(100-width)+'fr)'}}>
      <section className="ttd-pane" ref={leftPane}><header className="ttd-panelhead"><h2>タイムテーブル · 全3会場</h2><span className="ttd-muted">{slots.filter(s=>s.occupancy.kind==='entry').length} 配置</span></header>
        <div className="ttd-scroll ttd-ttscroll" ref={ttScroll}><table className="ttd-table ttd-tt"><colgroup><col className="ttd-timecol"/>{venues.map(v=><col key={v.id}/>)}</colgroup><thead><tr><th scope="col">時刻</th>{venues.map(v=><th key={v.id} scope="col">{v.name}</th>)}</tr></thead>
          <tbody>{rows.map(([minute,row])=><tr key={minute} className={minute%60===0?'ttd-hour':''}><th scope="row">{clock(minute)}</th>{venues.map(v=>{
            const s=row.get(v.id);if(!s)return <td key={v.id} className="ttd-missing" aria-label="枠なし">—</td>;
            const key='slot:'+s.id;const source:Source={kind:'slot',slotId:s.id};const dest:Destination=source;
            const occ=s.occupancy;const entry=occ.kind==='entry'?byId.get(occ.entryId):undefined;
            return <td key={v.id} className={hover===key?'ttd-drop':''} {...dropProps(dest,key)} onContextMenu={ev=>{if(occ.kind!=='entry'&&!busy){ev.preventDefault();showSpecial(s);}}}>
              {entry?card(entry,source):occ.kind==='special'?<button type="button" className={'ttd-card ttd-special'+(selectedKeys.has(sourceKey(source))?' ttd-selected':'')} draggable={!occ.locked&&!busy} aria-pressed={selectedKeys.has(sourceKey(source))} onDragStart={ev=>startDrag(ev,source)} onDragEnd={endDrag} onClick={()=>targeting?void move(selection,dest):showSpecial(s)} title="特殊枠を編集">{occ.locked?'🔒 ':''}{occ.label}</button>:occ.kind==='entry'?<span className="ttd-warn">不明なチーム</span>:<button type="button" className="ttd-empty" disabled={busy} aria-label={clock(minute)+' '+v.name+(targeting?' に移動':' 特殊枠を作成')} onClick={()=>targeting?void move(selection,dest):showSpecial(s)}>＋</button>}
            </td>;
          })}</tr>)}</tbody></table>{!rows.length&&<p className="ttd-muted ttd-pad">TT CSV または JSON を読み込んでください。</p>}</div>
        {!fold&&<section className="ttd-wait" aria-label="会場別待機" style={{height:waitHeight}}><div role="separator" tabIndex={0} aria-label="待機エリアの高さ" aria-orientation="horizontal" aria-valuemin={60} aria-valuemax={500} aria-valuenow={waitHeight} className="ttd-divider ttd-divider-y" onPointerDown={e=>resize(e,'y')} onKeyDown={e=>resizeKey(e,'y')}/>
          <div className="ttd-waitgrid"><div className="ttd-waitlabel"><span>待機</span><span className="ttd-muted">{countWaiting}件</span></div>{venues.map(v=>{const key='wait:'+v.id;const ids=waiting[v.id]??[];const dest:Destination={kind:'waiting',venueId:v.id};return <section key={v.id} className={'ttd-queue'+(hover===key?' ttd-drop':'')} {...dropProps(dest,key)}><h3>{v.name} ({ids.length}) {targeting&&<button onClick={()=>void move(selection,dest)}>ここへ戻す</button>}</h3>{ids.map(id=>{const e=byId.get(id);return e?<div key={id} className="ttd-queueitem">{card(e,{kind:'waiting',venueId:v.id,entryId:id})}</div>:<div key={id} className="ttd-warn">不明なチーム</div>;})}</section>;})}</div>
        </section>}
      </section>
      <div role="separator" tabIndex={0} aria-label="TTとDBの幅" aria-orientation="vertical" aria-valuemin={25} aria-valuemax={75} aria-valuenow={Math.round(width)} className="ttd-divider" onPointerDown={e=>resize(e,'x')} onKeyDown={e=>resizeKey(e,'x')}/>
      <section className="ttd-pane"><header className="ttd-panelhead"><h2>チームデータベース</h2><span className="ttd-muted">{db.length} / {entries.length}件</span></header>
        <div className="ttd-scroll"><table className="ttd-table ttd-db"><colgroup>{labels.map((_,i)=><col key={i}/>)}</colgroup><thead><tr>{labels.map((l,i)=><th key={i} scope="col" aria-sort={sort.col===i?(sort.asc?'ascending':'descending'):'none'}><button onClick={()=>setSort(old=>({col:i,asc:old.col===i?!old.asc:true}))}>{l} {sort.col===i?(sort.asc?'↑':'↓'):'↕'}</button></th>)}</tr></thead><tbody>{db.map(({e,v})=><tr key={e.entry.id}>{v.map((x,i)=><td key={i} title={String(x??'')}>{i===0?<button className="ttd-dbname" onClick={()=>showDetail(e.entry.id)}>{e.team.name}{e.warnings.length>0&&<Tag warning>⚠ {e.warnings.length}</Tag>}</button>:cellValue(x,i,e)}</td>)}</tr>)}</tbody></table>{!db.length&&<p className="ttd-muted ttd-pad">該当チームなし</p>}</div>
      </section>
    </main>
    {!!selection.length&&<div className="ttd-selection"><strong>{selection.length}件選択</strong><button disabled={busy} aria-pressed={targeting} onClick={()=>setTargeting(t=>!t)}>移動先を選択</button><button disabled={busy} onClick={clearSelection}>解除</button><span>{targeting?'移動先のTT枠または待機を選択':'Ctrl / Command で複数選択 · ドラッグで移動'}</span></div>}
    <footer className="ttd-status"><strong className={snapshot.saveStatus==='error'||snapshot.saveStatus==='unsaved'?'ttd-warn':''}>{status}</strong>{(snapshot.saveStatus==='error'||snapshot.saveStatus==='unsaved')&&<>{isStorageConflict(snapshot.saveError)?<button disabled={busy} onClick={reloadLatest}>最新状態を再読込</button>:<><button disabled={busy} onClick={()=>void retry()}>保存を再試行</button><button disabled={busy} onClick={()=>void discard()}>未保存変更を破棄</button></>}</>}<span role="status">{snapshot.saveError&&errorText(snapshot.saveError)}</span><span className="ttd-spacer"/><span>revision {revision}</span></footer>
    {message&&<div className={'ttd-message'+(failed?' ttd-warn':'')} role={failed?'alert':'status'}>{message}<button onClick={()=>report('')}>閉じる</button></div>}
    {modal&&<Dialog title={{import:'データ読込',export:'データ書出',settings:'設定',warnings:'出演間隔・警告',detail:'チーム詳細',special:'特殊枠',clear:'全データクリア'}[modal]} onClose={close} busy={busy}>
      {message&&<p role={failed?'alert':'status'} className={failed?'ttd-warn':''}>{message}</p>}
      {modal==='import'&&<><p>Database CSV → Timetable CSV の順、または JSON で復元。変更前に確認します。</p>{imports.map(([kind,label])=><label key={kind} className="ttd-file" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const f=e.dataTransfer.files[0];if(f&&!busy)void importFile(kind,f);}}>{label}<input type="file" disabled={busy} accept={kind==='json'?'.json':'.csv'} onChange={e=>{const f=e.target.files?.[0];e.target.value='';if(f)void importFile(kind,f);}}/></label>)}</>}
      {modal==='export'&&<><p>JSONは全イベント・保護枠を保持します。旧版への移行はDB CSVとTT CSVを使用してください（CSVでは保護フラグが失われます）。</p><div className="ttd-actions">{exports.map(([k,label])=><button key={k} disabled={busy} onClick={()=>void download(k)}>{label}</button>)}</div>{supportsVersioning(controller)&&<AdvancedExport controller={controller}/>}</>}
      {modal==='settings'&&<form onSubmit={async e=>{e.preventDefault();if(await command({kind:'settings',venueNames:names,settings},undefined,modalRevision.current))close();}}>
        <fieldset disabled={busy}><legend>会場名</legend>{names.map((n,i)=><label key={i}>会場 {i+1}<input required value={n} onChange={e=>setNames(old=>old.map((x,j)=>i===j?e.target.value:x) as [string,string,string])}/></label>)}</fieldset>
        <fieldset disabled={busy}><legend>出演間隔（分）</legend>{settings.thresholds.map((n,i)=><label key={i}>{i+1}→{i+2}<input type="number" required min={0} step={1} value={Number.isFinite(n)?n:''} onChange={e=>setSettings(old=>({...old,thresholds:old.thresholds.map((x,j)=>i===j?e.target.valueAsNumber:x) as [number,number]}))}/></label>)}</fieldset>
        <fieldset disabled={busy}><legend>カードタグ表示</legend>{tagKeys.map(k=><label key={k}><input type="checkbox" checked={settings.tagVisibility[k]} onChange={e=>setSettings(old=>({...old,tagVisibility:{...old.tagVisibility,[k]:e.target.checked}}))}/>{tagNames[k]}</label>)}</fieldset>
        <button className="ttd-primary" disabled={busy}>設定を保存</button></form>}
      {modal==='detail'&&(detail?<><h3>{detail.team.name}</h3><dl className="ttd-details">{values(detail).map((v,i)=><div key={i}><dt>{labels[i]}</dt><dd>{cellValue(v,i,detail)}</dd></div>)}</dl><div className="ttd-actions"><button disabled={busy} onClick={async()=>{const name=window.prompt("チーム名",detail.team.name);if(name?.trim()&&name.trim()!==detail.team.name&&await command({kind:"renameTeam",entryId:detail.entry.id,name},"チーム名を変更しますか？",modalRevision.current))close();}}>名称変更</button><button disabled={busy} onClick={async()=>{if(await command({kind:"deleteTeam",entryId:detail.entry.id},"このチームと全出演配置を削除しますか？",modalRevision.current))close();}}>チーム削除</button></div><p>出演可能会場：{venues.filter(v=>detail.entry.eligibleVenueIds.includes(v.id)).map(v=>v.name).join('、')||'なし'}</p>{detail.warnings.map((w,i)=><p className="ttd-warn" key={i}>{w.message}</p>)}<div className="ttd-actions">{detail.appearances.map(a=><button key={a.slotId} onClick={()=>{setSelection([{kind:'slot',slotId:a.slotId}]);close();}}>{venues.find(v=>v.id===a.venueId)?.name} {clock(a.minute)} を選択</button>)}{venues.filter(v=>waiting[v.id]?.includes(detail.entry.id)).map(v=><button key={v.id} onClick={()=>{setSelection([{kind:'waiting',venueId:v.id,entryId:detail.entry.id}]);close();}}>{v.name} 待機を選択</button>)}</div></>:<p>チームが見つかりません。</p>)}
      {modal==='warnings'&&(!snapshot.warnings.length?<p>警告はありません。</p>:<ul className="ttd-warninglist">{snapshot.warnings.map((w,i)=><li key={i}><Tag warning>{w.severity==='error'?'エラー':'警告'}</Tag> {w.message} {w.entryId&&byId.has(w.entryId)&&<button onClick={()=>showDetail(w.entryId!)}>{byId.get(w.entryId)?.team.name}</button>}</li>)}</ul>)}
      {modal==='special'&&special&&<form onSubmit={async e=>{e.preventDefault();if(await command({kind:'setSpecial',slotId:special.id,label:specialLabel.trim(),locked:specialLocked},undefined,modalRevision.current))close();}}><p>{clock(special.minute)} · {venues.find(v=>v.id===special.venueId)?.name}</p><label>名称<input required value={specialLabel} onChange={e=>setSpecialLabel(e.target.value)}/></label><label><input type="checkbox" checked={specialLocked} onChange={e=>setSpecialLocked(e.target.checked)}/>保護</label><div className="ttd-actions"><button className="ttd-primary" disabled={busy||!specialLabel.trim()}>保存</button>{special.occupancy.kind==='special'&&<><button type="button" disabled={busy||special.occupancy.locked} onClick={()=>{setSelection([{kind:'slot',slotId:special.id}]);setTargeting(true);close();}}>移動先を選択</button><button type="button" disabled={busy||special.occupancy.locked} onClick={async()=>{if(await command({kind:'clearSlot',slotId:special.id},'特殊枠を削除しますか？',modalRevision.current))close();}}>削除</button></>}</div></form>}
      {modal==='clear'&&<><p>現在のイベント「{event.name}」のデータをクリアします。先にJSONバックアップを保存することを推奨します。</p><div className="ttd-actions"><button disabled={busy} onClick={()=>void download('json')}>バックアップを保存</button><button disabled={busy} className="ttd-danger" onClick={async()=>{if(await command({kind:'clearEvent'},'現在のイベントの全データをクリアしますか？',modalRevision.current))close();}}>全データクリア</button></div></>}
    </Dialog>}
  </div>;
}

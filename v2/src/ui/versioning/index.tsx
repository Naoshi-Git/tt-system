import {useEffect,useState} from 'react';
import type {EditionState,ExportFile,VersionController} from '../../contract';
import type {EditionInput,EditionStatus} from '../../version-report-contract';
import './versioning.css';

export interface ExportDialogProps {
  controller: VersionController;
  /** Parent owns the dialog shell, focus management and opening/closing. */
  onClose: () => void;
  /** Optional host download handler. Throw on initiation failure, not OS save completion. */
  onDownload?: (file: ExportFile) => void | Promise<void>;
}
function download(file:ExportFile) {
  const bytes=new Uint8Array(file.bytes);
  const url=URL.createObjectURL(new Blob([bytes],{type:file.mime}));
  const a=document.createElement('a');a.href=url;a.download=file.filename;document.body.append(a);
  try{a.click();}finally{a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);}
}
const message=(e:unknown)=>e instanceof Error?e.message:String(e);
const statusLabel={draft:'下書き',review:'確認用',final:'確定（自己申告）'};
const fmt=(time:string)=>new Date(time).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})+' JST';

export function ExportDialog({controller,onClose,onDownload=download}:ExportDialogProps){
  const [profile]=useState(()=>controller.getEditorProfile());
  const [label,setLabel]=useState(''),[editorLabel,setEditor]=useState(profile.editorLabel),[environmentLabel,setEnvironment]=useState(profile.environmentLabel??''),[note,setNote]=useState('');
  const [status,setStatus]=useState<EditionStatus>('draft');
  const [state,setState]=useState<EditionState>(),[saveStatus,setSaveStatus]=useState(controller.getSnapshot().saveStatus);
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
  const [preview,setPreview]=useState<{filename:string;sequence:number;eventCount:number;revision:number;input:EditionInput}>();
  const [ack,setAck]=useState(false);
  useEffect(()=>{
    let alive=true, generation=0;
    const update=()=>{const n=++generation;setSaveStatus(controller.getSnapshot().saveStatus);controller.getEditionState().then(s=>{if(alive&&n===generation){setState(s);setPreview(p=>p&&p.revision===s.revision?p:undefined);}}).catch(e=>{if(alive&&n===generation)setError(message(e));});};
    const unsub=controller.subscribe(update);update();return()=>{alive=false;unsub();};
  },[controller]);
  const reset=()=>{setPreview(undefined);setAck(false);setError('');};
  const run=async (task:()=>Promise<void>)=>{setBusy(true);setError('');setNotice('');try{await task();}catch(e){setError(message(e));}finally{setBusy(false);}};
  const input:EditionInput={label,editorLabel,environmentLabel,note,status};
  const blocked=busy||saveStatus!=='saved'||!state;
  const start=()=>run(async()=>{if(!state)return;const p=await controller.previewEdition(input,state.revision);setPreview({...p,revision:state.revision,input});setAck(false);});
  const commit=()=>run(async()=>{
    if(!preview||!ack)return;
    controller.setEditorProfile(preview.input);
    const result=await controller.createEdition(preview.input,preview.revision);
    if(!result.ok)throw Error(result.error+'。確定前の状態を維持しています。保存の再試行または破棄を行ってください。');
    setPreview(undefined);setAck(false);
    setNotice('版を確定しました。ダウンロードを開始します。');
    try{await onDownload(result.file);setNotice('版を確定し、ダウンロードを開始しました。端末への保存完了はブラウザで確認してください。');}
    catch(e){throw Error('版は確定済みです。ダウンロード開始に失敗しました。「確定版を再書出」で再試行してください：'+message(e));}
  });
  const current=state?.metadata?.checkpoint;
  return <section className="tt-version-export" aria-label="JSON書き出しと版管理">
    <header><h2>JSON書き出し</h2><button type="button" onClick={onClose} disabled={busy}>閉じる</button></header>
    <p className="tt-version-warning">JSONには現在のイベントだけでなく、全イベント（{state?.eventCount??'…'}件）のデータが含まれます。共有先を確認してください。</p>
    <div className="tt-version-actions">
      <button type="button" disabled={busy} onClick={()=>void run(async()=>{await onDownload(await controller.exportFile('json'));setNotice('保存済み内容の通常バックアップのダウンロードを開始しました。版番号は変わりません。');})}>通常バックアップ</button>
      <button type="button" disabled={blocked||!current||state?.dirty} onClick={()=>void run(async()=>{if(!state)return;await onDownload(await controller.exportEdition(state.revision));setNotice('同じ版のダウンロードを開始しました。');})}>確定版を再書出</button>
    </div>
    {current&&<p>現在の版：{String(current.sequence).padStart(3,'0')} {current.label} ／ {state?.dirty?'確定後に変更あり':'確定版と一致'} ／ {current.versionId.slice(0,8)}</p>}
    <h3>新しい名前付き版（次の連番：{state?.nextSequence??'…'}）</h3>
    <p>編集者名・環境は自己申告です。本人認証ではありません。照合用ハッシュは改竄不能性を保証しません。</p>
    <fieldset disabled={blocked||Boolean(preview)}>
      <label>版名（必須）<input value={label} maxLength={80} onChange={e=>{setLabel(e.target.value);reset();}} /></label>
      <label>編集者名（必須）<input value={editorLabel} maxLength={60} onChange={e=>{setEditor(e.target.value);reset();}} /></label>
      <label>作業環境（任意・端末に記憶）<input value={environmentLabel} maxLength={60} onChange={e=>{setEnvironment(e.target.value);reset();}} /></label>
      <label>状態<select value={status} onChange={e=>{setStatus(e.target.value as EditionStatus);reset();}}>{Object.entries(statusLabel).map(([k,v])=><option key={k} value={k}>{v}</option>)}</select></label>
      <label>変更メモ（任意）<textarea value={note} maxLength={500} rows={3} onChange={e=>{setNote(e.target.value);reset();}} /></label>
    </fieldset>
    {!preview?<button type="button" disabled={blocked||!label.trim()||!editorLabel.trim()} onClick={()=>void start()}>版をプレビュー</button>:<div className="tt-version-preview">
      <strong>書き出しファイル名</strong><code>{preview.filename}</code>
      <label className="tt-version-check"><input type="checkbox" checked={ack} onChange={e=>setAck(e.target.checked)} />全{preview.eventCount}イベントを含むことを確認しました</label>
      <div className="tt-version-actions"><button type="button" disabled={busy} onClick={reset}>入力に戻る</button><button type="button" disabled={blocked||!ack} onClick={()=>void commit()}>版を確定して書き出す</button></div>
    </div>}
    {saveStatus==='error'&&<div className="tt-version-actions">
      <button type="button" disabled={busy} onClick={()=>void run(async()=>{const r=await controller.retrySave();if(!r.ok)throw Error(r.error);setPreview(undefined);setAck(false);setNotice('保存を再試行しました。現在の版の状態を確認してください。');})}>保存を再試行</button>
      <button type="button" disabled={busy} onClick={()=>void run(async()=>{if(!window.confirm('未確定の変更を破棄しますか？'))return;const r=await controller.discardPending();if(!r.ok)throw Error(r.error);reset();})}>未確定の変更を破棄</button>
    </div>}
    {error&&<p role="alert">{error}</p>}{notice&&<p role="status">{notice}</p>}
    {current&&<details><summary>版履歴（{state!.metadata!.history.length+1}件）</summary>
      {state!.metadata!.omittedHistoryCount>0&&<p>古い履歴 {state!.metadata!.omittedHistoryCount}件を省略しています。</p>}
      <ol className="tt-version-history">{[...state!.metadata!.history,current].reverse().map(e=><li key={e.versionId}>
        <strong>{String(e.sequence).padStart(3,'0')} {e.label}</strong> ／ {statusLabel[e.status]}<div>{fmt(e.createdAt)} ／ {e.editorLabel}{e.environmentLabel?' ／ '+e.environmentLabel:''}</div>
        <div>チーム {e.counts.teams}・配置 {e.counts.placements}・警告 {e.counts.warnings}</div>
        <div>対象イベント ID：{e.eventId}</div><div>版ID：{e.versionId} ／ 親版：{e.parentVersionId??'なし'}</div>
        <div>SHA-256：<code>{e.snapshotSha256}</code></div>{e.note&&<div>{e.note}</div>}
      </li>)}</ol>
    </details>}
  </section>;
}

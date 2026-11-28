import {useState,useSyncExternalStore} from 'react';
import type {VersionController} from '../contract';
import type {ReportSource} from '../version-report-contract';
import {ExportDialog} from './versioning';
import {ReportPanel} from './report';
import {errorText} from './shared';
export function AdvancedExport({controller}:{controller:VersionController}){
  const snapshot=useSyncExternalStore(controller.subscribe,controller.getSnapshot);
  const [panel,setPanel]=useState<'edition'|'report'|null>(null);
  const [source,setSource]=useState<ReportSource>();const [busy,setBusy]=useState(false);const [error,setError]=useState('');
  async function openReport(){setBusy(true);setError('');try{const value=await controller.getReportSource(snapshot.revision);setSource(value);setPanel('report');}catch(e){setError(errorText(e));}finally{setBusy(false);}}
  const close=()=>{setPanel(null);setSource(undefined);setError('');};
  return <section aria-label="版管理・PDF資料" style={{marginTop:12,borderTop:'1px solid #aaa',paddingTop:8}}>
    {!panel&&<><h3>版管理・PDF資料</h3><div style={{display:'flex',flexWrap:'wrap',gap:6}}><button type="button" disabled={busy} onClick={()=>{setPanel('edition');setError('');}}>名前付き版・履歴</button><button type="button" disabled={busy||snapshot.saveStatus!=='saved'} onClick={()=>void openReport()}>PDF資料</button></div></>}
    {panel==='edition'&&<ExportDialog controller={controller} onClose={close}/>}
    {panel==='report'&&source&&<><button type="button" onClick={close}>資料選択に戻る</button><p>{source.stamp.kind==='edition'?'確定済みスナップショット':'現在の内容（草案）'} · {source.snapshot.event.name}</p>{source.snapshot.revision!==snapshot.revision&&<p role="alert">表示中の資料は取得時点のスナップショットです。最新内容は再取得してください。<button disabled={busy} onClick={()=>void openReport()}>再取得</button></p>}<ReportPanel source={source}/></>}
    {error&&<p role="alert">{error}</p>}
  </section>;
}

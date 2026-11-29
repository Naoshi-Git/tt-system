import {useEffect,useSyncExternalStore} from 'react';
import {createRoot} from 'react-dom/client';
import type {TTController} from './contract';
import {initializeController,readLegacyBackup} from './controller';
import {DesktopView} from './ui/desktop';
import {MobileView} from './ui/mobile';
import {errorText} from './ui/shared';
import './ui/tokens.css';
const root=createRoot(document.getElementById('root')!);
const mq=window.matchMedia('(max-width:1023px)');
const subscribeWidth=(notify:()=>void)=>{mq.addEventListener('change',notify);return ()=>mq.removeEventListener('change',notify);};
function App({controller}:{controller:TTController}){const snapshot=useSyncExternalStore(controller.subscribe,controller.getSnapshot);const mobile=useSyncExternalStore(subscribeWidth,()=>mq.matches);useEffect(()=>{if(snapshot.saveStatus==='saved')return;const warn=(e:BeforeUnloadEvent)=>{e.preventDefault();e.returnValue='';};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn);},[snapshot.saveStatus]);return mobile?<MobileView snapshot={snapshot} controller={controller}/>:<DesktopView snapshot={snapshot} controller={controller}/>;}
async function start(){const controller=await initializeController();const s=controller.getSnapshot();if(s.recoveryNotice)window.alert(s.recoveryNotice);let legacy:Uint8Array|null=null;try{legacy=readLegacyBackup();}catch(e){console.warn('Legacy storage unavailable',e);}if(!s.recoveryNotice&&legacy&&s.revision===0&&s.entries.length===0&&window.confirm('このブラウザに旧TTの保存データがあります。コピーしてv2へ読み込みますか？ 元データは変更しません。')){const p=await controller.previewImport('json',legacy,s.revision);if(!p.valid)window.alert('旧データを移行できません：'+p.warnings.map(w=>w.message).join(' / '));else if(window.confirm('旧データを読み込みます。'+p.changes.join(' / '))){const result=await controller.commitPreview(p.token,s.revision);if(!result.ok)window.alert(result.error);}}root.render(<App controller={controller}/>);}
start().catch(e=>root.render(<main role="alert">初期化失敗：{errorText(e)}。既存データは削除していません。</main>));

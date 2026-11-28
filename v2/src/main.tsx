import React,{useSyncExternalStore} from 'react';
import {createRoot} from 'react-dom/client';
import type {TTController} from './contract';
import {initializeController} from './controller';
import './ui/tokens.css';
const root=createRoot(document.getElementById('root')!);
function Smoke({controller}:{controller:TTController}){const s=useSyncExternalStore(controller.subscribe,controller.getSnapshot);return <main><h1>TT-System v2 — Core smoke</h1><p>{s.event.name} / revision {s.revision} / {s.saveStatus}</p><p>{s.slots.length} slots</p>{s.saveError&&<p role="alert">{s.saveError}</p>}</main>;}
initializeController().then(controller=>root.render(<Smoke controller={controller}/>)).catch(e=>root.render(<main role="alert">初期化失敗：{String(e)}。既存データは削除していません。</main>));

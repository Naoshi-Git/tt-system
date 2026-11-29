import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { EntryView, EntryId, ExportKind, ImportKind, Preview, Snapshot, ViewProps, Warning } from "../../contract";
import { chronologicalAppearances, collectWarnings, formatMinute, matchesEntry, previewIsCurrent, timetableRows, warningKey } from "./model";
import {errorText,isStorageConflict,reloadLatest} from "../shared";
import {AdvancedExport} from "../advanced-export";
import {supportsVersioning} from "../../contract";
import "../tokens.css";
import "./mobile.css";

type Page = "tt" | "teams" | "waiting" | "warnings";
type ModalState = { kind: "detail"; id: EntryId } | { kind: "import" } | { kind: "export" };
type PendingImport = { preview: Preview; eventId: string; filename: string; expectedRevision: number };
const pages: { id: Page; label: string }[] = [
  { id: "tt", label: "TT" }, { id: "teams", label: "チーム" },
  { id: "waiting", label: "待機" }, { id: "warnings", label: "警告" },
];
const imports: { id: ImportKind; label: string; accept: string }[] = [
  { id: "json", label: "JSON バックアップ", accept: ".json,application/json" },
  { id: "db-csv", label: "チーム DB CSV", accept: ".csv,text/csv" },
  { id: "tt-csv", label: "タイムテーブル CSV", accept: ".csv,text/csv" },
];
const exports: { id: ExportKind; label: string }[] = [
  { id: "json", label: "JSON バックアップ" }, { id: "db-csv", label: "チーム DB CSV" },
  { id: "tt-csv", label: "タイムテーブル CSV" }, { id: "db-template", label: "DB CSV テンプレート" },
  { id: "tt-template", label: "TT CSV テンプレート" },
];
const venueName = (snapshot: Snapshot, id: string) => snapshot.event.venues.find(v => v.id === id)?.name ?? id;

function Tags({ view, snapshot, compact = false, hasWarning = false }: { view: EntryView; snapshot: Snapshot; compact?: boolean; hasWarning?: boolean }) {
  const { entry, team } = view;
  const visibility = snapshot.event.settings.tagVisibility;
  const block = entry.block.toUpperCase();
  return <span className="ttm-tags">
    {visibility.block && entry.block && <span className="ttm-tag" data-block={block}>{entry.block}</span>}
    {!compact && visibility.region && team.region && <span className="ttm-tag">{team.region}</span>}
    {!compact && visibility.members && <span className="ttm-tag">{entry.memberCount}人</span>}
    {!compact && visibility.judging && entry.mainJudging && <span className="ttm-tag">{entry.mainJudging}</span>}
    {!compact && visibility.parade && entry.parade && <span className="ttm-tag">{entry.parade}</span>}
    {visibility.note && entry.note && <span className="ttm-tag ttm-alert-tag">配慮</span>}
    {!compact && visibility.remarks && entry.remarks && <span className="ttm-tag">備考</span>}
    {(hasWarning || view.warnings.length > 0) && <span className="ttm-tag ttm-alert-tag">警告</span>}
  </span>;
}

function TeamButton({ view, snapshot, compact = false, hasWarning, onOpen }: { view: EntryView; snapshot: Snapshot; compact?: boolean; hasWarning: boolean; onOpen: (id: EntryId) => void }) {
  return <button className={compact ? "ttm-team ttm-team-cell" : "ttm-team"} type="button" onClick={() => onOpen(view.entry.id)} aria-label={view.team.name + " 詳細"}>
    <span className="ttm-name">{view.team.name}</span>
    <Tags view={view} snapshot={snapshot} compact={compact} hasWarning={hasWarning} />
    {!compact && <span className="ttm-times">{[...snapshot.event.venues].sort((a,b) => a.order-b.order).map(v => {
      const times = chronologicalAppearances(view).filter(a => a.venueId === v.id).map(a => formatMinute(a.minute));
      return <span key={v.id}>{v.name} {times.join(" / ") || (view.entry.eligibleVenueIds.includes(v.id) ? "未配置" : "対象外")}</span>;
    })}</span>}
  </button>;
}

function Modal({ title, busy, onClose, children }: { title: string; busy: boolean; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleRef = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const dialog = ref.current;
    const previous = document.activeElement;
    if (dialog && !dialog.open) dialog.showModal();
    titleRef.current?.focus();
    return () => {
      if (dialog?.open) dialog.close();
      if (previous instanceof HTMLElement && previous.isConnected) previous.focus();
    };
  }, []);
  return <dialog ref={ref} className="ttm-dialog" aria-label={title}
    onCancel={event => { event.preventDefault(); if (!busy) onClose(); }}>
    <header className="ttm-dialog-header"><h2 ref={titleRef} tabIndex={-1}>{title}</h2><button type="button" disabled={busy} onClick={onClose}>閉じる</button></header>
    <div className="ttm-dialog-body">{children}</div>
  </dialog>;
}

function TeamDetail({ view, snapshot, warnings }: { view: EntryView; snapshot: Snapshot; warnings: Warning[] }) {
  const { entry, team } = view;
  const appearances = chronologicalAppearances(view);
  const values: [string, string | number][] = [
    ["ブロック", entry.block], ["地域", team.region], ["人数", entry.memberCount],
    ["メイン審査", entry.mainJudging], ["パレード", entry.parade], ["サブ", entry.sub],
    ["TT配慮事項", entry.note], ["備考", entry.remarks],
  ];
  return <>
    <dl className="ttm-detail-fields">{values.map(([label, value]) => <div key={label}><dt>{label}</dt><dd>{value === "" ? "—" : value}</dd></div>)}</dl>
    <h3>出演時刻（時刻順）</h3>
    {appearances.length ? <table className="ttm-detail-table"><thead><tr><th scope="col">時刻</th><th scope="col">会場</th><th scope="col">前回から</th></tr></thead><tbody>
      {appearances.map((a, i) => <tr key={a.slotId}><td>{formatMinute(a.minute)}</td><td>{venueName(snapshot, a.venueId)}</td><td>{i === 0 || view.intervals[i - 1] == null ? "—" : view.intervals[i - 1] + "分"}</td></tr>)}
    </tbody></table> : <p>出演時刻なし</p>}
    <h3>会場別配置状況</h3>
    <dl className="ttm-detail-fields">{[...snapshot.event.venues].sort((a,b)=>a.order-b.order).map(v => {
      const times = appearances.filter(a => a.venueId === v.id).map(a => formatMinute(a.minute));
      return <div key={v.id}><dt>{v.name}</dt><dd>{times.join(" / ") || (entry.eligibleVenueIds.includes(v.id) ? "未配置" : "対象外")}</dd></div>;
    })}</dl>
    <h3>出演間隔・警告</h3>
    <p>基準：{snapshot.event.settings.thresholds.join(" / ")}分</p>
    {warnings.length ? <ul className="ttm-messages">{warnings.map(w => <li key={warningKey(w)}>{w.severity === "error" ? "エラー" : "警告"}：{errorText(w.message)}</li>)}</ul> : <p>警告なし</p>}
  </>;
}

/** Read-only mobile UI. The parent supplies and subscribes to the authoritative snapshot. */
export function MobileView({ snapshot, controller }: ViewProps) {
  const [page, setPage] = useState<Page>("tt");
  const [query, setQuery] = useState("");
  const [block, setBlock] = useState("");
  const [modal, setModal] = useState<ModalState | null>(null);
  const [pending, setPending] = useState<PendingImport | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const scroll = useRef<HTMLElement>(null);
  const positions = useRef<Record<Page, number>>({ tt: 0, teams: 0, waiting: 0, warnings: 0 });
  const venues = useMemo(() => [...snapshot.event.venues].sort((a, b) => a.order - b.order), [snapshot.event.venues]);
  const blocks = useMemo(() => [...new Set(snapshot.entries.map(v => v.entry.block).filter(Boolean))].sort((a,b)=>a.localeCompare(b,"ja")), [snapshot.entries]);
  const activeBlock = blocks.includes(block) ? block : "";
  const entryMap = useMemo(() => new Map(snapshot.entries.map(v => [v.entry.id, v])), [snapshot.entries]);
  const filtered = useMemo(() => snapshot.entries.filter(v => matchesEntry(v, query, activeBlock)), [snapshot.entries, query, activeBlock]);
  const matching = useMemo(() => new Set(filtered.map(v => v.entry.id)), [filtered]);
  const rows = useMemo(() => timetableRows(snapshot.slots, venues.map(v => v.id)), [snapshot.slots, venues]);
  const warnings = useMemo(() => collectWarnings(snapshot), [snapshot]);
  const slotsById = useMemo(() => new Map(snapshot.slots.map(s => [s.id, s])), [snapshot.slots]);
  const warningEntries = (w: Warning): EntryId[] => {
    if (w.entryId) return [w.entryId];
    const ids = (w.slotIds ?? []).flatMap(id => {
      const occupancy = slotsById.get(id)?.occupancy;
      return occupancy?.kind === "entry" ? [occupancy.entryId] : [];
    });
    return [...new Set(ids)];
  };
  const visibleWarnings = warnings.filter(w => {
    const ids = warningEntries(w);
    return !ids.length || ids.some(id => matching.has(id) || !entryMap.has(id));
  });
  const warned = new Set(warnings.flatMap(warningEntries));
  const waitingCount = venues.reduce((count,v)=> count + (snapshot.waiting[v.id] ?? []).filter(id => matching.has(id) || !entryMap.has(id)).length, 0);
  const activeDetail = modal?.kind === "detail" ? entryMap.get(modal.id) : undefined;
  const pendingCurrent = pending && pending.expectedRevision === pending.preview.revision && previewIsCurrent(pending.preview, pending.eventId, snapshot);
  const pendingValid = pending && pending.preview.valid && !pending.preview.warnings.some(w => w.severity === "error");
  const switchPage = (next: Page) => {
    if (next === page) return;
    positions.current[page] = scroll.current?.scrollTop ?? 0;
    setPage(next);
  };
  useEffect(() => { if (scroll.current) scroll.current.scrollTop = positions.current[page]; }, [page]);
  useEffect(() => {
    positions.current = { tt: 0, teams: 0, waiting: 0, warnings: 0 };
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [query, activeBlock, snapshot.event.id]);
  const open = (next: ModalState) => { setError(""); setMessage(""); setPending(null); setModal(next); };
  const close = () => { if (!busy) { setModal(null); setPending(null); setError(""); setMessage(""); } };
  const openTeam = (id: EntryId) => open({ kind: "detail", id });
  const teamButton = (view: EntryView, compact = false) => <TeamButton view={view} snapshot={snapshot} compact={compact} hasWarning={warned.has(view.entry.id)} onOpen={openTeam} />;

  async function prepareImport(kind: ImportKind, file: File) {
    const eventId = snapshot.event.id;
    const revision = snapshot.revision;
    setBusy(true); setPending(null); setError(""); setMessage("");
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const preview = await controller.previewImport(kind, bytes, revision);
      setPending({ preview, eventId, filename: file.name, expectedRevision: revision });
      if (!preview.valid || preview.warnings.some(w => w.severity === "error")) setError("データに問題があるため読み込めません。現在のデータは変更されていません。");
      else if (preview.revision !== revision) setError("確認対象のデータが変わりました。もう一度ファイルを選択してください。");
    } catch (cause) { setError("読込確認に失敗しました：" + errorText(cause)); }
    finally { setBusy(false); }
  }
  async function commitImport() {
    if (!pending || !pendingValid || busy) return;
    if (pending.expectedRevision !== pending.preview.revision || !previewIsCurrent(pending.preview, pending.eventId, controller.getSnapshot())) {
      setError("確認後にデータが更新されました。ファイルを再選択してください。"); setPending(null); return;
    }
    setBusy(true); setError(""); setMessage("");
    try {
      const result = await controller.commitPreview(pending.preview.token, pending.preview.revision);
      setPending(null);
      if (result.ok) { setMessage("読み込みが完了しました。"); setPage("tt"); setQuery(""); setBlock(""); }
      else setError("読み込みに失敗しました：" + errorText(result.error) + "。再度ファイルを選択してください。");
    } catch (cause) { setPending(null); setError("読み込みに失敗しました：" + errorText(cause)); }
    finally { setBusy(false); }
  }
  async function download(kind: ExportKind) {
    setBusy(true); setError(""); setMessage("");
    let url: string | undefined;
    try {
      const file = await controller.exportFile(kind);
      const bytes = new Uint8Array(file.bytes.length);
      bytes.set(file.bytes);
      url = URL.createObjectURL(new Blob([bytes.buffer], { type: file.mime }));
      const link = document.createElement("a");
      link.href = url; link.download = file.filename;
      document.body.appendChild(link);
      try { link.click(); } finally { link.remove(); }
      setMessage("書き出しを開始しました：" + file.filename);
    } catch (cause) { setError("書き出しに失敗しました：" + errorText(cause)); }
    finally {
      if (url) { const objectUrl = url; window.setTimeout(() => URL.revokeObjectURL(objectUrl), 30000); }
      setBusy(false);
    }
  }
  async function discardPending() {
    if (!window.confirm("保存に失敗した読込を破棄しますか？")) return;
    setBusy(true); try { const result=await controller.discardPending(); if(!result.ok)setError(errorText(result.error));else {setPending(null);setError("");setMessage("未保存の変更を破棄しました。");} } catch(cause){setError(errorText(cause));} finally{setBusy(false);}
  }
  async function retrySave() {
    setBusy(true); setError(""); setMessage("");
    try { const result = await controller.retrySave(); if (!result.ok) setError(errorText(result.error)); }
    catch (cause) { setError(errorText(cause)); }
    finally { setBusy(false); }
  }

  return <div className="ttm-shell">
    <header className="ttm-header">
      <div className="ttm-brand"><strong>TT-System</strong><span>{snapshot.event.name}</span></div>
      <button type="button" disabled={busy} onClick={() => open({ kind: "import" })}>読込</button>
      <button type="button" disabled={busy} onClick={() => open({ kind: "export" })}>書出</button>
    </header>
    <div className="ttm-tools">
      <input type="search" aria-label="チーム検索" placeholder="チーム名・地域・配慮事項" value={query} onChange={e=>setQuery(e.target.value)} />
      <select aria-label="ブロック絞込" value={activeBlock} onChange={e=>setBlock(e.target.value)}>
        <option value="">全ブロック</option>{blocks.map(b=><option value={b} key={b}>{b}</option>)}
      </select>
    </div>
    <div className="ttm-panelhead">
      <h1>{page === "tt" ? "タイムテーブル · 全3会場" : page === "teams" ? "チーム" : page === "waiting" ? "会場別待機" : "出演間隔・警告"}</h1>
      <span>{page === "tt" ? rows.length + "時間枠 · " : page === "waiting" ? waitingCount + "枠 · " : page === "warnings" ? visibleWarnings.length + "件 · " : ""}{filtered.length}/{snapshot.entries.length}チーム</span>
    </div>
    {snapshot.saveStatus !== "saved" && <div className="ttm-save" role="status">
      {snapshot.saveStatus === "saving" ? "保存中…" : snapshot.saveStatus === "error" ? "保存エラー" : "未保存"}
      {snapshot.saveError && <span>：{errorText(snapshot.saveError)}</span>}
      {(snapshot.saveStatus === "error" || snapshot.saveStatus === "unsaved") && <>{isStorageConflict(snapshot.saveError)?<button type="button" disabled={busy} onClick={reloadLatest}>最新状態を再読込</button>:<><button type="button" disabled={busy} onClick={()=>void retrySave()}>再試行</button><button type="button" disabled={busy} onClick={()=>void discardPending()}>破棄</button></>}</>}
    </div>}
    {!modal && error && <p role="alert" className="ttm-error">{error}</p>}
    <main ref={scroll} className="ttm-scroll" aria-label={pages.find(p=>p.id===page)?.label}>
      {page === "tt" && <>
        <table className="ttm-timetable" aria-label="全3会場タイムテーブル">
          <colgroup><col className="ttm-time-col"/>{venues.map(v=><col key={v.id}/>)}</colgroup>
          <thead><tr><th scope="col">時刻</th>{venues.map(v=><th scope="col" key={v.id}>{v.name}</th>)}</tr></thead>
          <tbody>{rows.map(row=><tr key={row.minute}><th scope="row">{formatMinute(row.minute)}</th>
            {venues.map(v=><td key={v.id}>{(row.cells.get(v.id) ?? []).map(slot=>{
              const occupancy=slot.occupancy;
              if (occupancy.kind === "special") return <div className="ttm-special" key={slot.id}>{occupancy.label}{occupancy.locked && <small>（固定）</small>}</div>;
              if (occupancy.kind === "empty") return <span key={slot.id} className="ttm-empty-cell" aria-label="空き">—</span>;
              const view=entryMap.get(occupancy.entryId);
              return <div key={slot.id}>{!view ? <span className="ttm-error">不明なチーム</span> : matching.has(view.entry.id) ? teamButton(view,true) : <span className="ttm-filtered-cell" aria-label="絞込対象外">·</span>}</div>;
            })}</td>)}
          </tr>)}</tbody>
        </table>
        {!rows.length && <p className="ttm-empty">時間枠がありません。</p>}
        {filtered.length === 0 && snapshot.entries.length > 0 && <p className="ttm-empty">検索条件に一致するチームがありません。</p>}
      </>}
      {page === "teams" && <ul className="ttm-list">
        {[...filtered].sort((a,b)=>a.team.name.localeCompare(b.team.name,"ja") || a.entry.id.localeCompare(b.entry.id)).map(v=><li key={v.entry.id}>{teamButton(v)}</li>)}
        {!filtered.length && <li className="ttm-empty">該当チームなし</li>}
      </ul>}
      {page === "waiting" && venues.map(v=>{
        const ids=(snapshot.waiting[v.id] ?? []).filter(id=>matching.has(id) || !entryMap.has(id));
        return <section className="ttm-queue" key={v.id}><h2>{v.name}（{ids.length}）</h2><ul className="ttm-list">
          {ids.map((id,i)=>{const view=entryMap.get(id);return <li key={id+":"+i}>{view ? teamButton(view) : <span className="ttm-error">不明なチーム</span>}</li>;})}
          {!ids.length && <li className="ttm-empty">待機なし</li>}
        </ul></section>;
      })}
      {page === "warnings" && <ul className="ttm-list">{visibleWarnings.map(w=><li className="ttm-warning-item" key={warningKey(w)}>
        <span className="ttm-tag ttm-alert-tag">{w.severity === "error" ? "エラー" : "警告"}</span> <span>{w.message}</span>
        {!!w.slotIds?.length && <div className="ttm-times">{w.slotIds.map(id=>{const slot=slotsById.get(id);return <span key={id}>{slot ? venueName(snapshot,slot.venueId)+" "+formatMinute(slot.minute) : "不明な時間枠"}</span>;})}</div>}
        {warningEntries(w).map(id=>{const view=entryMap.get(id);return view && matching.has(id) ? <div key={id}>{teamButton(view)}<span className="ttm-times">出演間隔：{view.intervals.map(x=>x==null?"—":x+"分").join(" / ") || "—"}</span></div> : null;})}
      </li>)}{!visibleWarnings.length && <li className="ttm-empty">警告なし</li>}</ul>}
    </main>
    <nav className="ttm-nav" aria-label="画面切替">{pages.map(p=><button type="button" key={p.id} aria-pressed={p.id===page} onClick={()=>switchPage(p.id)}>{p.label}</button>)}</nav>
    {modal && <Modal key={modal.kind} title={modal.kind==="detail" ? activeDetail?.team.name ?? "チーム詳細" : modal.kind==="import" ? "データ読込" : "データ書出"} busy={busy} onClose={close}>
      {modal.kind === "detail" && (activeDetail ? <TeamDetail view={activeDetail} snapshot={snapshot} warnings={warnings.filter(w=>warningEntries(w).includes(activeDetail.entry.id))}/> : <p>このチームは現在のデータにありません。</p>)}
      {modal.kind === "import" && <>
        <p>現在のイベント：{snapshot.event.name}。JSONで復元、またはDB CSV → TT CSVの順で読み込んでください。確認するまでデータは変更されません。</p>
        {imports.map(kind=><label className="ttm-file" key={kind.id}><span>{kind.label}</span><input type="file" accept={kind.accept} disabled={busy} onChange={e=>{const file=e.currentTarget.files?.[0];e.currentTarget.value="";if(file)void prepareImport(kind.id,file);}}/></label>)}
        {pending && <section className="ttm-preview" aria-label="取込内容の確認">
          <h3>取込確認：{pending.filename}</h3>
          {pending.preview.changes.length ? <ul className="ttm-messages">{pending.preview.changes.map((change,i)=><li key={i}>{change}</li>)}</ul> : <p>変更内容の詳細なし</p>}
          {!!pending.preview.warnings.length && <ul className="ttm-messages">{pending.preview.warnings.map((w,i)=><li key={i}>{w.severity==="error"?"エラー":"警告"}：{errorText(w.message)}</li>)}</ul>}
          {!pendingCurrent && <p role="alert" className="ttm-error">確認後にデータが変わりました。再選択してください。</p>}
          {pendingValid && <p>現在のデータに変更・置換を適用します。内容を確認してください。</p>}
          <div className="ttm-actions"><button type="button" disabled={busy} onClick={()=>{setPending(null);setError("");}}>取消</button><button className="ttm-primary" type="button" disabled={busy || !pendingValid || !pendingCurrent} onClick={()=>void commitImport()}>確認して読み込む</button></div>
        </section>}
      </>}
      {modal.kind === "export" && <><p>JSONは全イベント・保護枠を保持します。CSVでは保護フラグが失われます。旧版への移行はDB CSVとTT CSVを使用してください。</p>{exports.map(kind=><button className="ttm-export" type="button" key={kind.id} disabled={busy} onClick={()=>void download(kind.id)}>{kind.label}</button>)}{supportsVersioning(controller)&&<AdvancedExport controller={controller}/>}</>}
      {busy && <p role="status">処理中…</p>}
      {error && <p role="alert" className="ttm-error">{error}</p>}
      {message && <p role="status">{message}</p>}
    </Modal>}
  </div>;
}

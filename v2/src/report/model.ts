import type { EntryView, Snapshot } from '../contract';
import type { ReportMode, ReportSource } from '../version-report-contract';

export const reportTitles: Record<ReportMode, string> = {
  'venue-public': '会場別公開タイムテーブル',
  'team-public': 'チーム別公開タイムテーブル',
  'operations-internal': '運営用タイムテーブル・配置検証資料',
};
const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]!));
export const clock = (m: number) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
const order = (s: Snapshot) => [...s.event.venues].sort((a,b) => a.order-b.order);
const appearance = (e: EntryView, v: string) => e.appearances.filter(a => a.venueId === v).map(a => clock(a.minute)).join(' / ');
const cell = (e: EntryView, v: string, internal: boolean) => appearance(e,v) || (e.entry.eligibleVenueIds.includes(v) ? (internal ? '未配置' : '調整中') : '不参加');
const eligible = (e: EntryView, v: string) => e.entry.eligibleVenueIds.includes(v);
const editionNumber = (n: number) => String(n).padStart(3,'0');
const localDate = (d: string) => new Intl.DateTimeFormat('ja-JP', { timeZone:'Asia/Tokyo', year:'numeric', month:'2-digit', day:'2-digit', hour:'2-digit', minute:'2-digit', second:'2-digit', hourCycle:'h23' }).format(new Date(d)) + ' JST';

export function validateReportSource(source: ReportSource) {
  const {snapshot:s,stamp} = source;
  const digest = stamp.kind === 'edition' ? stamp.edition.snapshotSha256 : stamp.snapshotSha256;
  if (!/^[a-f0-9]{64}$/i.test(digest)) throw new Error('照合ハッシュが不正です');
  if (stamp.kind === 'edition' && stamp.edition.eventId !== s.event.id) throw new Error('版と対象イベントが一致しません');
  if (stamp.kind === 'draft' && stamp.sourceRevision !== s.revision) throw new Error('草案とリビジョンが一致しません');
  if (s.entries.some(e => e.entry.eventId !== s.event.id)) throw new Error('対象イベント外のエントリーが含まれています');
  // An edition's sourceRevision can precede the checkpoint commit. The producer
  // guarantees snapshot/digest identity; a derived Snapshot cannot rehash a workspace.
}

export function reportSummary(s: Snapshot) {
  const venues = order(s).map(v => {
    const entries = s.entries.filter(e => eligible(e,v.id));
    const placed = entries.filter(e => e.appearances.some(a => a.venueId === v.id)).length;
    return {name:v.name, eligible:entries.length, placed, waiting:entries.length-placed};
  });
  return {venues, teams:s.entries.length, placements:s.slots.filter(x=>x.occupancy.kind==='entry').length,
    waiting:venues.reduce((n,v)=>n+v.waiting,0), warnings:s.warnings.length};
}
export function publicNeedsConfirmation(source: ReportSource) {
  return source.stamp.kind === 'draft' || source.stamp.edition.status !== 'final' ||
    reportSummary(source.snapshot).waiting > 0 || source.snapshot.warnings.length > 0;
}
export function suggestedFilename(source: ReportSource, mode: ReportMode) {
  const s = source.stamp;
  const prefix = s.kind === 'edition' ? editionNumber(s.edition.sequence)+'_'+s.edition.label+'_'+s.edition.versionId.slice(0,8) : 'draft-r'+s.sourceRevision;
  const safe = (x:string) => Array.from(x.replace(/[<>:"/\\|?*\u0000-\u001f]/g,'_').replace(/[. ]+$/g,'')).slice(0,100).join('') || 'TT';
  return safe(prefix)+'_'+mode+'.pdf';
}
type ReportCell = { text: unknown; cls?: string };
const rc = (text:unknown, cls=''):ReportCell=>({text,cls});
function table(headers:string[],rows:ReportCell[][], widths:number[], cls='') {
  return '<table class="'+cls+'"><colgroup>'+widths.map(w=>'<col style="width:'+w+'%">').join('')+'</colgroup><thead><tr>'+headers.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+ (rows.length?rows.map(row=>'<tr>'+row.map(c=>'<td class="'+(c.cls??'')+'">'+esc(c.text)+'</td>').join('')+'</tr>').join(''):'<tr><td colspan="'+headers.length+'">該当なし</td></tr>')+'</tbody></table>';
}
function byMain(s:Snapshot) {
  const main=order(s)[0].id;
  const time=(e:EntryView)=>e.appearances.find(a=>a.venueId===main)?.minute??Infinity;
  return [...s.entries].sort((a,b)=>time(a)-time(b)||a.team.name.localeCompare(b.team.name,'ja'));
}
function panels(rows:ReportCell[][], headers:string[], widths:number[], cls:string, maxSingle:number) {
  if(rows.length<=maxSingle || rows.length>maxSingle*2) return table(headers,rows,widths,cls);
  const half=Math.ceil(rows.length/2);
  return '<div class="panels'+(cls==='team'&&rows.length<=110?' roomy':'')+'">'+table(headers,rows.slice(0,half),widths,cls)+table(headers,rows.slice(half),widths,cls)+'</div>';
}
function specialClass(label:string) {return /オープニング|開会/.test(label)?'opening':/総踊り/.test(label)?'dance':/休憩/.test(label)?'rest':'special';}
function venueTable(s:Snapshot) {
  const names=new Map(s.entries.map(e=>[e.entry.id,e.team.name]));
  const slots=new Map(s.slots.map(x=>[x.venueId+'@'+x.minute,x]));
  const venues=order(s),minutes=[...new Set(s.slots.map(x=>x.minute))].sort((a,b)=>a-b);
  const rows=minutes.map(m=>venues.flatMap(v=>{
    const o=slots.get(v.id+'@'+m)?.occupancy;
    return [rc(clock(m),'time'),o?.kind==='entry'?rc(names.get(o.entryId)??'—'):o?.kind==='special'?rc(o.label,specialClass(o.label)):rc('')];
  }));
  return panels(rows,venues.flatMap(v=>['時刻',v.name]),[7,26.33,7,26.34,7,26.33],'venue',80);
}
function teamTable(s:Snapshot) {
  const v=order(s),rows=byMain(s).filter(e=>e.appearances.length>0).map(e=>[rc(e.team.name,'name'),...v.map(x=>rc(appearance(e,x.id)||(eligible(e,x.id)?'調整中':'—')))]);
  return panels(rows,['チーム名',...v.map(x=>x.name)],[52,16,16,16],'team',75);
}
function operations(s:Snapshot) {
  const v=order(s),sum=reportSummary(s),slotMap=new Map(s.slots.map(x=>[x.id,x])),venueNames=new Map(v.map(x=>[x.id,x.name]));
  const warningText=(w:Snapshot['warnings'][number])=> (w.severity==='error'?'エラー':'警告')+' '+w.message+(w.slotIds?.length?' ['+w.slotIds.map(id=>{const x=slotMap.get(id);return x?(venueNames.get(x.venueId)??'参照不明')+' '+clock(x.minute):'参照不明';}).join(' / ')+']':'');
  const interval=(n:number|null|undefined,i:number)=>rc(n==null?'—':Math.floor(n/60)+':'+String(n%60).padStart(2,'0'),n!=null&&n<s.event.settings.thresholds[i]?'short':'');
  const rows=byMain(s).map(e=>{
    const missing=v.filter(x=>eligible(e,x.id)&&!appearance(e,x.id)).map(x=>x.name);
    const warnings=s.warnings.filter(w=>w.entryId===e.entry.id).map(w=>warningText(w));
    return [rc(e.team.name,'name'),rc(e.team.region),rc(e.entry.memberCount),rc(e.entry.mainJudging),rc(e.entry.parade),rc(e.entry.sub),rc(e.entry.block,/^[A-D]$/.test(e.entry.block)?'block-'+e.entry.block:''),rc(v.filter(x=>eligible(e,x.id)).map(x=>x.order+1).join('/')||'—'),...v.map(x=>rc(cell(e,x.id,true),eligible(e,x.id)&&!appearance(e,x.id)?'missing':'')),interval(e.intervals[0],0),interval(e.intervals[1],1),rc(e.entry.note),rc(e.entry.remarks),rc([...missing.map(x=>'未配置 '+x),...warnings].join('\n'))];
  });
  const general=s.warnings.filter(w=>!w.entryId||!s.entries.some(e=>e.entry.id===w.entryId));
  return '<p class="summary">チーム '+sum.teams+' ／ 配置 '+sum.placements+' ／ 未配置 '+sum.waiting+' ／ 警告 '+sum.warnings+'　｜　出演間隔閾値：1→2 '+esc(s.event.settings.thresholds[0])+'分 / 2→3 '+esc(s.event.settings.thresholds[1])+'分</p><p class="legend">'+sum.venues.map(x=>esc(x.name)+' '+x.placed+'/'+x.eligible+'（未配置 '+x.waiting+'）').join(' ／ ')+'　｜　資格 1/2/3＝会場順、間隔＝開始時刻差、黄色＝閾値未満</p>'+table(['チーム名','地域','人数','メイン審査','パレード区分','サブ区分','BK','資格',...v.map(x=>x.name),'1>2','2>3','配慮事項','備考','未配置・警告一覧'],rows,[14,4,3,5,5,5,3,4,5,5,5,4,4,9,8,17],'details')+(general.length?'<h2>全体警告</h2><p>'+general.map(w=>esc(warningText(w))).join('<br>')+'</p>':'');
}
export function renderReport(source:ReportSource,mode:ReportMode,includeInternalProvenance=false):string {
  validateReportSource(source);
  const {snapshot:s,stamp}=source,internal=mode==='operations-internal';
  const status=stamp.kind==='edition'?({draft:'草案',review:'確認中',final:'確定'}[stamp.edition.status]):'草案';
  const version=stamp.kind==='edition'?'第 '+editionNumber(stamp.edition.sequence)+' 版':'草案 revision '+stamp.sourceRevision;
  const id=stamp.kind==='edition'?stamp.edition.versionId:'—',digest=stamp.kind==='edition'?stamp.edition.snapshotSha256:stamp.snapshotSha256;
  const date=localDate(stamp.kind==='edition'?stamp.edition.createdAt:stamp.createdAt);
  const provenance=internal&&includeInternalProvenance&&stamp.kind==='edition'?'<p>版名：'+esc(stamp.edition.label)+' ／ 編集者：'+esc(stamp.edition.editorLabel)+' ／ 作業環境：'+esc(stamp.edition.environmentLabel??'—')+' ／ 変更メモ：'+esc(stamp.edition.note??'—')+'</p>':'';
  const head=(title:string,details=false)=>'<header><h1>'+esc(s.event.name+' '+title)+'</h1><p class="stamp">最終更新日：'+esc(date+' '+version+' ／ '+status)+' ／ 版ID '+esc(details?id:id.slice(0,8))+' ／ 照合 '+esc(details?digest:digest.slice(0,12))+'</p>'+ (internal?'<p class="restricted">運営限定・外部配布禁止</p>':publicNeedsConfirmation(source)?'<p class="restricted">公開用・未確定または要確認（配布前に確認）</p>':'')+(details?provenance:'')+'</header>';
  const venue='<section class="sheet public-sheet">'+head('タイムテーブル')+venueTable(s)+'</section>';
  const team='<section class="sheet public-sheet">'+head('タイムテーブル［チーム別］')+'<p class="legend">—＝不参加、調整中＝出演時刻未確定</p>'+teamTable(s)+'</section>';
  const detail='<section class="sheet detail-sheet">'+head('運営用TT・配置検証',true)+operations(s)+'</section>';
  return '<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>'+esc(s.event.name+' '+version+' '+reportTitles[mode])+'</title><style>'+`
@page portrait{size:A4 portrait;margin:5mm 5mm 7mm;@bottom-right{content:counter(page) " / " counter(pages);font-size:7pt}}
@page internal-portrait{size:A4 portrait;margin:5mm 5mm 7mm;@bottom-left{content:"運営限定・外部配布禁止";font-size:7pt}@bottom-right{content:counter(page) " / " counter(pages);font-size:7pt}}
@page landscape{size:A4 landscape;margin:5mm 5mm 7mm;@bottom-left{content:"運営限定・外部配布禁止";font-size:7pt}@bottom-right{content:counter(page) " / " counter(pages);font-size:7pt}}
*{box-sizing:border-box}body{margin:0;color:#111;background:#fff;font:8pt/1.15 "Noto Sans CJK JP","Yu Gothic",Meiryo,sans-serif;overflow-wrap:anywhere}header{text-align:center;margin:0 0 1mm;break-inside:avoid}h1{font-size:12pt;line-height:1.15;font-weight:600;margin:0 0 .5mm}h2{font-size:9pt;margin:2mm 0 1mm}p{margin:.4mm 0}.stamp{font-size:7pt;overflow-wrap:anywhere}.restricted{font-size:7pt;font-weight:bold}.legend,.summary{font-size:7pt;margin:1mm 0}.summary{font-weight:bold}table{border-collapse:collapse;table-layout:fixed;width:100%;font-size:8pt;line-height:1.08}th,td{border:.4pt solid #777;text-align:center;vertical-align:middle;padding:.15mm .55mm;overflow-wrap:anywhere;white-space:pre-wrap}th{background:#f1f1f1;font-weight:600}thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}.name{text-align:left}.time{background:#ffc05a;font-variant-numeric:tabular-nums}.opening{background:#fff49b;font-weight:bold}.rest{background:#cfdef3}.dance{background:#f3c4c5}.special{background:#eee}.block-A{background:#f6c7c7}.block-B{background:#c5def4}.block-C{background:#f6e0a5}.block-D{background:#cce8d5}.short{background:#fff08c;font-weight:bold}.missing{background:#f4ded9;font-weight:bold}.details{font-size:7pt}.details td{padding:.13mm .4mm}.details tr:nth-child(even) td:not([class]),.details tr:nth-child(even) td[class=""]{background:#f4f4f4}.details td:last-child,.details td:nth-last-child(2),.details td:nth-last-child(3){text-align:left}.panels{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:2mm;align-items:start}.panels table{font-size:6.8pt;line-height:1.1}.panels th,.panels td{padding:.12mm .2mm}.panels.roomy .team{font-size:9pt;line-height:1.12}.panels.roomy .team th,.panels.roomy .team td{padding:.2mm .3mm}.panels .venue .time{font-size:6pt;white-space:nowrap}.public-sheet{page:portrait}.internal .public-sheet{page:internal-portrait}.detail-sheet{page:landscape}.sheet+.sheet{break-before:page}html{-webkit-print-color-adjust:exact;print-color-adjust:exact}@media screen{body{padding:5mm;background:#eee}.sheet{background:#fff;margin:0 auto 5mm;padding:5mm;max-width:210mm}.detail-sheet{max-width:297mm}}@media print{body{padding:0}.sheet{margin:0;padding:0}}
`+'</style></head><body class="'+(internal?'internal':'public')+'">'+ (mode==='venue-public'?venue:mode==='team-public'?team:venue+team+detail)+'</body></html>';
}

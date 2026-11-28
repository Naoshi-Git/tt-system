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
function table(headers: string[], rows: unknown[][], widths?: number[]) {
  return '<table>'+ (widths ? '<colgroup>'+widths.map(w=>'<col style="width:'+w+'%">').join('')+'</colgroup>' : '')+
    '<thead><tr>'+headers.map(h=>'<th scope="col">'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+
    (rows.length ? rows.map(row=>'<tr>'+row.map(c=>'<td>'+esc(c)+'</td>').join('')+'</tr>').join('') : '<tr><td colspan="'+headers.length+'">該当なし</td></tr>')+'</tbody></table>';
}
function section(title: string, body: string) { return '<section><h2>'+esc(title)+'</h2>'+body+'</section>'; }

function venueTable(s: Snapshot, internal: boolean) {
  const names = new Map(s.entries.map(e=>[e.entry.id,e.team.name]));
  const slots = new Map(s.slots.map(x=>[x.venueId+'@'+x.minute,x]));
  const venues = order(s);
  const minutes = [...new Set(s.slots.map(x=>x.minute))].sort((a,b)=>a-b);
  return table(['時刻',...venues.map(v=>v.name)],minutes.map(m=>[clock(m),...venues.map(v=>{
    const o=slots.get(v.id+'@'+m)?.occupancy;
    if (!o || o.kind==='empty') return '—';
    if (o.kind==='special') return o.label;
    return names.get(o.entryId) ?? (internal ? '参照不明' : '—');
  })]),[10,30,30,30]);
}

function teamTable(s: Snapshot) {
  const venues=order(s);
  // Wholly unplaced teams are not published. Partial schedules distinguish
  // adjustment from nonparticipation without exposing waiting lists or reasons.
  return table(['チーム名',...venues.map(v=>v.name)],s.entries.filter(e=>e.appearances.length>0).map(e=>[
    e.team.name,...venues.map(v=>cell(e,v.id,false))
  ]),[40,20,20,20]);
}

function operations(s: Snapshot) {
  const v=order(s), sum=reportSummary(s), names=new Map(s.entries.map(e=>[e.entry.id,e.team.name]));
  const missing=s.entries.flatMap(e=>v.filter(x=>eligible(e,x.id)&&!appearance(e,x.id)).map(x=>[e.team.name,x.name]));
  const rows=s.entries.map(e=>[e.team.name,e.team.region,e.entry.memberCount,e.entry.block,e.entry.mainJudging,e.entry.parade,e.entry.sub,
    v.filter(x=>eligible(e,x.id)).map(x=>String(x.order+1)).join(' / ') || 'なし',
    ...v.map(x=>cell(e,x.id,true)),e.intervals[0]??'—',e.intervals[1]??'—']);
  const details=s.entries.filter(e=>e.entry.note||e.entry.remarks).map(e=>[e.team.name,e.entry.note,e.entry.remarks]);
  const slotMap=new Map(s.slots.map(x=>[x.id,x]));
  const venueNames=new Map(v.map(x=>[x.id,x.name]));
  return section('配置集計', '<p>チーム '+sum.teams+' ／ 配置 '+sum.placements+' ／ 未配置 '+sum.waiting+' ／ 警告 '+sum.warnings+'</p>'+
    '<p>出演間隔の設定閾値：1→2 '+esc(s.event.settings.thresholds[0])+' 分、2→3 '+esc(s.event.settings.thresholds[1])+' 分（開始時刻差）</p>'+
    table(['会場','参加資格あり','配置済','未配置'],sum.venues.map(x=>[x.name,x.eligible,x.placed,x.waiting])))+
    section('会場別配置',venueTable(s,true))+
    section('チーム別配置・参加資格・審査区分', '<p>資格欄の会場番号：'+v.map(x=>esc(String(x.order+1)+': '+x.name)).join(' ／ ')+'。間隔は出演時刻の昇順、未算出は —（0分と区別）。</p>'+
      table(['チーム名','地域','人数','ブロック','本審査','パレード','サブ','資格',...v.map(x=>x.name),'1→2 分','2→3 分'],rows,[17,7,4,6,6,6,6,5,10,10,10,6.5,6.5]))+
    section('配慮事項・備考',table(['チーム名','配慮事項・Note','備考'],details,[28,36,36]))+
    section('未配置一覧',table(['チーム名','参加資格のある未配置会場'],missing,[50,50]))+
    section('警告一覧',table(['重要度','チーム名','対象枠','内容'],s.warnings.map(w=>[
      w.severity==='error'?'エラー':'警告',w.entryId?names.get(w.entryId)??'参照不明':'—',
      (w.slotIds??[]).map(id=>{const x=slotMap.get(id);return x?(venueNames.get(x.venueId)??'参照不明')+' '+clock(x.minute):'参照不明';}).join(' / '),w.message
    ]),[9,25,31,35]));
}

export function renderReport(source: ReportSource, mode: ReportMode, includeInternalProvenance=false): string {
  validateReportSource(source);
  const {snapshot:s,stamp}=source, internal=mode==='operations-internal';
  const title=reportTitles[mode];
  const status=stamp.kind==='edition'?({draft:'草案',review:'確認中',final:'確定'}[stamp.edition.status]):'草案';
  const version=stamp.kind==='edition'?'第 '+editionNumber(stamp.edition.sequence)+' 版':'草案 revision '+stamp.sourceRevision;
  const id=stamp.kind==='edition'?(internal?stamp.edition.versionId:stamp.edition.versionId.slice(0,8)):'—';
  const digest=stamp.kind==='edition'?stamp.edition.snapshotSha256:stamp.snapshotSha256;
  const date=localDate(stamp.kind==='edition'?stamp.edition.createdAt:stamp.createdAt);
  const provenance=internal&&includeInternalProvenance&&stamp.kind==='edition'?
    '<p>版名：'+esc(stamp.edition.label)+' ／ 編集者：'+esc(stamp.edition.editorLabel)+' ／ 作業環境：'+esc(stamp.edition.environmentLabel??'—')+'</p><p>変更メモ：'+esc(stamp.edition.note??'—')+'</p>':'';
  const paper=mode==='team-public'?'portrait':'landscape';
  const banner=internal?'運営限定・外部配布禁止':publicNeedsConfirmation(source)?'公開用・未確定または要確認（配布前に確認）':'公開用';
  return '<!doctype html><html lang="ja"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>'+esc(s.event.name+' '+version+' '+title)+'</title><style>'+
    '@page {size:A4 '+paper+';margin:12mm 10mm 14mm;@top-left{content:"'+(internal?'運営限定':'公開用')+'";font-size:9pt;}@bottom-right{content:counter(page) " / " counter(pages);font-size:9pt;}}'+
    '*{box-sizing:border-box}body{margin:0;color:#111;background:#fff;font:10pt/1.35 "Noto Sans CJK JP","Yu Gothic",Meiryo,sans-serif;overflow-wrap:anywhere}h1{font-size:18pt;margin:0 0 4mm}h2{font-size:12pt;margin:5mm 0 2mm;break-after:avoid}p{margin:1mm 0 2mm}header{border-bottom:1.5pt solid #222;padding-bottom:3mm;break-inside:avoid}.banner{font-weight:bold;border:1px solid #222;padding:1mm 2mm;display:inline-block;margin-bottom:2mm}.stamp{font-size:9pt;word-break:break-all}table{width:100%;border-collapse:collapse;table-layout:fixed;font-size:9pt;margin-bottom:3mm}th,td{border:0.6pt solid #777;text-align:left;vertical-align:top;padding:1.1mm;overflow-wrap:anywhere;white-space:pre-wrap;word-break:normal}th{background:#eee;font-weight:bold}thead{display:table-header-group}tr{break-inside:avoid;page-break-inside:avoid}section{break-inside:auto}@media screen{body{padding:12mm;max-width:'+(paper==='portrait'?'210mm':'297mm')+';margin:auto}}@media print{html,body{width:auto;min-width:0}th{print-color-adjust:exact;-webkit-print-color-adjust:exact}}'+
    '</style></head><body><header><div class="banner">'+esc(banner)+'</div><h1>'+esc(s.event.name)+'</h1><h2>'+esc(title)+'</h2><p class="stamp">'+esc(version+' ／ '+status+' ／ 更新日時 '+date)+'</p><p class="stamp">版ID '+esc(id)+' ／ 照合 '+esc(internal?digest:digest.slice(0,12))+'</p>'+provenance+'</header>'+
    (mode==='venue-public'?section('会場別出演時刻',venueTable(s,false)):mode==='team-public'?section('チーム別出演時刻', '<p>調整中＝出演予定時刻未確定、不参加＝当該会場への参加なし。</p>'+teamTable(s)):operations(s))+
    '</body></html>';
}

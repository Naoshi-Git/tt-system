// Synthetic data only, no real event/team records.
export function fixture() {
  const venues = ['合成メイン会場・非常に長い名称を使用した検証用ステージ','合成サブ会場','合成パレード会場'].map((name,order)=>({id:'v'+order,name,order}));
  const event={id:'synthetic-event',name:'合成祭典・日本語印刷検証',venues,settings:{slotDuration:5,startMinute:540,endMinute:1097,thresholds:[15,20],tagVisibility:{}}};
  const entries=Array.from({length:84},(_,i)=>{
    const id='e'+i, team={id:'t'+i,name:'合成チーム'+String(i).padStart(3,'0')+(i===0?'・非常に長い日本語のチーム名称を折り返して印刷できるか確認するためのテスト名称'.repeat(2):''),region:'内部地域'};
    const eligibleVenueIds=i%4===0?['v0','v1']:['v0','v1','v2'];
    const appearances=i===83?[]:eligibleVenueIds.filter(v=>!(i===82&&v==='v1')).map((venueId,j)=>({venueId,slotId:id+'-'+venueId,minute:547+i*5+j}));
    const intervals=[0,1].map(j=>appearances[j+1]?appearances[j+1].minute-appearances[j].minute:null);
    const warnings=intervals.flatMap((n,j)=>n===null||n>=event.settings.thresholds[j]?[]:[{code:'short',entryId:id,slotIds:[appearances[j].slotId,appearances[j+1].slotId],message:'内部警告 '+n+'分',severity:'warning'}]);
    return {team,entry:{id,teamId:team.id,eventId:event.id,block:'内部ブロック',memberCount:30,mainJudging:'内部審査',parade:'内部パレード区分',sub:'内部サブ区分',eligibleVenueIds,note:'内部配慮 <script>禁止</script>',remarks:'内部備考'},appearances,intervals,warnings};
  });
  const placed=entries.flatMap(e=>e.appearances.map(a=>({id:a.slotId,venueId:a.venueId,minute:a.minute,occupancy:{kind:'entry',entryId:e.entry.id}})));
  const special={id:'special',venueId:'v0',minute:540,occupancy:{kind:'special',label:'開会式',locked:true}};
  const occupied=[special,...placed];
  const minutes=[...new Set(occupied.map(s=>s.minute))];
  const slots=minutes.flatMap(minute=>venues.map(v=>occupied.find(s=>s.minute===minute&&s.venueId===v.id)??{id:'empty-'+minute+'-'+v.id,venueId:v.id,minute,occupancy:{kind:'empty'}}));
  const warnings=entries.flatMap(e=>e.warnings);
  const waiting=Object.fromEntries(venues.map(v=>[v.id,entries.filter(e=>e.entry.eligibleVenueIds.includes(v.id)&&!e.appearances.some(a=>a.venueId===v.id)).map(e=>e.entry.id)]));
  return {snapshot:{schemaVersion:2,revision:42,event,events:[{id:event.id,name:event.name},{id:'other',name:'他イベント非表示'}],teams:entries.map(e=>e.team),entries,slots,waiting,warnings,canUndo:false,canRedo:false,saveStatus:'saved'},stamp:{kind:'edition',edition:{versionId:'12345678-1234-4321-8234-123456789abc',parentVersionId:null,sequence:7,label:'合成版',editorLabel:'内部編集者',environmentLabel:'内部環境',note:'内部変更メモ',status:'review',createdAt:'2026-11-28T00:00:00Z',eventId:event.id,sourceRevision:42,snapshotSha256:'abcdef0123456789'.repeat(4),counts:{teams:entries.length,placements:placed.length,warnings:warnings.length}}}};
}

// Wave 0 regression suite. All new fixture data is synthetic.
// npm install --no-save --no-package-lock papaparse@5.4.1
// node tests/wave0-regression.cjs
async function run({load,loadBytes,Papa,encode,Decoder,Bytes,nativeBytes=true,log=()=>{}}) {
  const [ds,is,ps,ts]=await Promise.all(['js/data.js','js/import-export.js','presenter/app.js','js/timetable.js'].map(load));
  let count=0;
  const ok=(v,n)=>{if(!v)throw Error('FAIL: '+n);count++;log('PASS: '+n)};
  const rejects=async(f,n)=>{let rejected=false;try{await f()}catch(e){rejected=true}ok(rejected,n)};
  const quiet={warn(){},error(){}};
  function setup(){
    const TT={},files=[],output={value:''},store=new Map();let failed=false;
    const localStorage={getItem:k=>store.get(k)??null,setItem(k,v){if(failed)throw Error('quota');store.set(k,v)},removeItem:k=>store.delete(k)};
    const document={addEventListener(){},querySelectorAll(){return []},getElementById(){return output},createElement(){return {click(){}}},body:{appendChild(){},removeChild(){}}};
    class Reader{readAsArrayBuffer(file){this.result=file;this.onload()}}
    class BlobMock{constructor(parts){this.content=parts.join('')}}
    const URL={createObjectURL(blob){files.push(blob.content.replace(/^\uFEFF/,''));return 'blob:test'},revokeObjectURL(){}};
    const window={TT,alert(){}};
    new Function('window','TT','localStorage','console',ds)(window,TT,localStorage,quiet);
    new Function('window','TT','Papa','FileReader','TextDecoder','Uint8Array','Blob','URL','document',is)(window,TT,Papa,Reader,Decoder,Bytes,BlobMock,URL,document);
    const exposed = ts.replace('return { init, render','return { onCardClick, onCardDragStart, onCellDrop, onWaitingDrop, getSelection:()=>selection, init, render');
    new Function('window','TT','document',exposed)(window,TT,document);
    return {d:TT.Data,io:TT.ImportExport,tt:TT.Timetable,files,store,localStorage,document,window,output,fail(v){failed=v}};
  }
  const a=setup(),{d,io}=a;
  await io.importDatabaseCSV(encode('name,sub,parade\nTeam A,参加する,参加する【審査あり】\nTeam B,不参加,参加しない'));
  ok(d.teams.length===2,'DB CSV import');
  ok(!d.getVenueParticipation(d.getTeamByName('Team B'),1)&&!d.getVenueParticipation(d.getTeamByName('Team B'),2),'negative participation');
  ok(d.getVenueParticipation(d.getTeamByName('Team A'),2),'qualified participation');
  const id=d.getTeamByName('Team A').id;
  await io.importTimetableCSV(encode(',Main,,Sub,,Parade\n09:00,Team A,9:00,休憩,09:00,\n09:05,,09:05,,09:05,'));
  ok(d.getCard('9:00',0)===id&&d.getCard('9:00',1)==='special:休憩','normalized time and special');
  await io.importDatabaseCSV(encode('name,sub,parade\nTeam B,不参加,参加しない\nTeam A,参加する,参加する【審査あり】\nTeam C,参加する,参加しない'));
  const c=d.getTeamByName('Team C').id;
  ok(d.getTeamByName('Team A').id===id&&d.getCard('9:00',0)===id,'stable identity');
  ok(d.waitingArea[0].includes(c),'new team waiting');
  let before=JSON.stringify(d.state);
  for(const [csv,n] of [['name\nTeam A\nTeam A','duplicate team'],['name,name\nTeam A,Other','duplicate header'],['name\nTeam A','missing former team']])
    await rejects(()=>io.importDatabaseCSV(encode(csv)),n);
  await rejects(()=>io.importDatabaseCSV(encode('name\nTeam A\nTeam B\nTeam C'),()=>false),'preview cancellation');
  ok(JSON.stringify(d.state)===before,'DB rollback');
  for(const [csv,n] of [[',Main,,Sub\n9:00,Team A,9:05,','mismatched venue times'],[',Main\n9:00,Team A\n09:00,Team B','duplicate canonical time'],[',Main\n9:00,Team A\n9:05,Team A','duplicate team/venue'],[',Main\n8:55,Team A','out-of-range time']])
    await rejects(()=>io.importTimetableCSV(encode(csv)),n);
  ok(JSON.stringify(d.state)===before,'TT rollback');
  ok(d.moveFromWaiting(c,'9:00',1)===false&&d.getCard('9:00',1)==='special:休憩','special protected');
  ok(d.moveMultipleFromWaiting([c,c],['9:05','9:10'],0)===false,'duplicate multi-waiting rejected');
  d.placeCard('9:05',0,'special:休憩');before=JSON.stringify(d.state);
  ok(d.moveMultipleCards([{fromTime:'9:00',toTime:'9:05'}],0)===false&&JSON.stringify(d.state)===before,'atomic collision');
  ok(d.timeToMinutes('9:99')===null&&d.timeToMinutes('09:00')===540,'strict time parser');
  a.fail(true);
  await rejects(()=>io.importDatabaseCSV(encode('name\nTeam A\nTeam B\nTeam C\nTeam D'),()=>true,true),'failed persistence rejected');
  ok(JSON.stringify(d.state)===before,'failed persistence rollback');
  a.fail(false);ok(d.saveToStorage()===true,'save success');
  const b=setup();b.store.set('tt-system-state',a.store.get('tt-system-state'));
  ok(b.d.loadFromStorage()&&b.d.getTeamByName('Team A').id===id&&b.d.getCard('9:05',0)==='special:休憩','storage restore');
  io.exportJSON();const j=JSON.parse(a.files.at(-1));
  ok(j.schemaVersion===1,'JSON version');
  await b.io.importJSON(encode(JSON.stringify(j)));
  ok(JSON.stringify(b.d.timetable)===JSON.stringify(d.timetable),'JSON roundtrip');
  before=JSON.stringify(b.d.state);
  await rejects(()=>b.io.importJSON(encode(JSON.stringify({...j,schemaVersion:999}))),'unknown schema');
  await rejects(()=>b.io.importJSON(encode(JSON.stringify({...j,timetable:{'9:00':{0:'team_999999'}}}))),'dangling reference');
  ok(JSON.stringify(b.d.state)===before,'JSON rollback');
  const g=setup();g.d.settings.venues=['Main'];g.d.settings.startTime='9:00';g.d.settings.endTime='9:05';
  g.d.loadDatabase([{name:'Team A'}]);g.d.placeCard('9:00',0,g.d.teams[0].id);g.d.recalcAllTeams();g.io.exportTimetableCSV();
  ok(g.files.at(-1)===',Main,\r\n9:00,Team A\r\n9:05,','regular TT CSV golden');
  g.io.exportDatabaseCSV();ok(g.files.at(-1)==='チーム名,ブロック,地域,メイン審査,パレード,サブ,人数,Main,1>2,2>3,TT配慮項目,備考\r\nTeam A,,,,,,0,9:00,,,,','DB CSV golden');
  const f=setup();f.d.loadDatabase([{name:'=1+1',note:'@test'}]);f.io.exportDatabaseCSV();
  ok(f.files.at(-1).includes("\"'=1+1\"")&&f.files.at(-1).includes("\"'@test\""),'formula escape');
  const p=setup();const presenter=new Function('document','window','localStorage','console',ps+'\nreturn {escapeMarkup,generateOutputText,setState(x){state=x}};')(p.document,p.window,p.localStorage,quiet);
  presenter.setState({teams:['Team A','Team B'],selections:{'finale-A-1':'Team A','special-A-1':'Team B'},startTime:'17:45',interval:5,finaleOrder:['Team A'],prizes:[{id:'prize-1',key:'第1位',label:'賞',value:'Team A'}]});presenter.generateOutputText();
  ok(p.output.value===['フィナーレ進出チーム','','【Aブロック】','1位 Team A 様','--------------------','特別賞','','【Aブロック】','Team B 様','--------------------','フィナーレ演舞順','','①Team A 様','--------------------','フィナーレ演舞時間','','17:45~ Team A 様','--------------------','結果発表','','【賞】','Team A 様'].join('\n'),'Presenter golden');
  ok(presenter.escapeMarkup('"<x>&'+"'")==='&quot;&lt;x&gt;&amp;&#39;','markup escaping');
  // Read tracked samples only; never print or copy their contents.
  const fixture=async p=>loadBytes ? await loadBytes(p) : encode(await load(p));
  const l=setup();const db=await l.io.importDatabaseCSV(await fixture('DataOrientation/database-sample.csv'));
  const tt=await l.io.importTimetableCSV(await fixture('DataOrientation/tt-sample.csv'));
  ok(db.count===65&&tt.slotCount===145&&tt.placedCount===172&&tt.specialCount===82,'legacy CSV counts');
  l.io.exportTimetableCSV();const rt=await l.io.importTimetableCSV(encode(l.files.at(-1)));
  ok(rt.slotCount===145&&rt.placedCount===172&&rt.specialCount===82,'legacy irregular TT roundtrip');
  const restored=await l.io.importJSON(await fixture('DataOrientation/tt-system_backup.json'));
  ok(restored.teamCount===65&&restored.slotCount===145&&l.d.generateTimeSlots().includes('16:36'),'unversioned JSON restoration');
  // Semantic snapshot: every visible slot and venue, including empty and special cells.
  const placements = data => JSON.stringify({
    venues:data.settings.venues,
    rows:data.generateTimeSlots().map(time => [time,...data.settings.venues.map((_,vi)=>{
      const card=data.getCard(time,vi);
      return data.isTeamCard(card)?['team',data.getTeamById(card).name]:card?['special',card]:null;
    })])
  });
  const legacyBefore=placements(l.d);
  l.io.exportTimetableCSV();
  const legacyCSV=l.files.at(-1);
  l.io.exportJSON(); const legacyJSON=l.files.at(-1);
  await l.io.importTimetableCSV(encode(legacyCSV));
  ok(placements(l.d)===legacyBefore,'legacy CSV exact time/venue/content');
  await l.io.importJSON(encode(legacyJSON));
  ok(placements(l.d)===legacyBefore,'legacy JSON exact time/venue/content');
  const fresh=setup();
  l.io.exportDatabaseCSV();
  await fresh.io.importDatabaseCSV(encode(l.files.at(-1)));
  await fresh.io.importTimetableCSV(encode(legacyCSV));
  ok(placements(fresh.d)===legacyBefore,'DB+TT CSV exact placement in independent state');

  const e=setup(), x=e.d;
  await e.io.importDatabaseCSV(encode('name,sub,parade,memberCount\nA,参加,参加,12\nB,不参加,不参加,0'));
  const aid=x.teams[0].id, bid=x.teams[1].id;
  await e.io.importTimetableCSV(encode(',Main,,Sub,,Parade\n9:00,A,9:00,A,9:00,A'),()=>true,true);
  let original=JSON.stringify(x.state), stored=e.store.get('tt-system-state');
  const unchanged = label => ok(JSON.stringify(x.state)===original&&e.store.get('tt-system-state')===stored,label);
  for (const n of ['-1','1.5','12x','NaN','1e3','9007199254740992']) {
    await rejects(()=>e.io.importDatabaseCSV(encode('name,memberCount\nA,'+n+'\nB,0'),()=>true,true),'invalid CSV member '+n);
    unchanged('invalid member leaves state and storage');
  }
  await rejects(()=>e.io.importDatabaseCSV(encode('name,sub,parade\nA,不参加,参加\nB,不参加,不参加'),()=>true,true),'DB eligibility change rejects occupied venue');
  unchanged('DB eligibility rollback');
  await rejects(()=>e.io.importTimetableCSV(encode(',Main,,Sub,,Parade\n9:00,A,9:00,B,9:00,A'),()=>true,true),'CSV ineligible placement');
  unchanged('TT eligibility rollback');
  const invalid=JSON.parse(original);
  invalid.timetable['9:00'][1]=bid;
  await rejects(()=>e.io.importJSON(encode(JSON.stringify(invalid)),()=>true,true),'JSON ineligible placement');
  unchanged('JSON placement rollback');
  const invalidWaiting=JSON.parse(original);
  invalidWaiting.waitingArea[1].push(bid);
  await rejects(()=>e.io.importJSON(encode(JSON.stringify(invalidWaiting)),()=>true,true),'JSON ineligible waiting reference');
  unchanged('JSON waiting rollback');
  const invalidMember=JSON.parse(original);invalidMember.teams[0].memberCount=1.5;
  await rejects(()=>e.io.importJSON(encode(JSON.stringify(invalidMember)),()=>true,true),'JSON fractional members');
  unchanged('JSON member rollback');
  ok(x.editTeam(aid,'A renamed',()=>false)===false,'rename cancellation');
  unchanged('rename cancel no mutation');
  await rejects(()=>x.editTeam(aid,'B',()=>true),'duplicate rename rejected');
  unchanged('duplicate rename no mutation');
  e.fail(true);
  await rejects(()=>x.editTeam(aid,'A renamed',()=>true),'rename persistence failure');
  unchanged('rename save failure rollback');
  await rejects(()=>x.editTeam(aid,null,()=>true),'deletion persistence failure');
  unchanged('delete save failure rollback');
  await rejects(()=>e.io.importJSON(encode(original),()=>true,true),'JSON save failure');
  unchanged('JSON save failure rollback');
  await rejects(()=>e.io.importTimetableCSV(encode(',Main,,Sub,,Parade\n9:05,A,9:05,A,9:05,A'),()=>true,true),'TT save failure');
  unchanged('TT save failure rollback');
  e.fail(false);
  ok(x.editTeam(aid,'A renamed',()=>true)&&x.getCard('9:00',1)===aid&&x.getTeamById(aid).name==='A renamed','rename keeps ID and all placements');
  ok(x.editTeam(aid,null,()=>true)&&!x.getTeamById(aid)&&x.settings.venues.every((_,vi)=>!x.getCard('9:00',vi)&&!x.waitingArea[vi].includes(aid)),'confirmed deletion removes only own references');
  ok(x.getTeamById(bid)!==null&&x.waitingArea[0].includes(bid),'deletion preserves other team');
  x.placeCard('9:00',0,'special:break');
  const beforeMove=JSON.stringify(x.state);
  ok(x.moveMultipleToWaiting(['9:00'],0)===false&&JSON.stringify(x.state)===beforeMove,'special cannot be removed by batch waiting move');
  const storedBefore=e.store.get('tt-system-state');
  const card={dataset:{source:'waiting',venue:'0',teamId:bid},classList:{add(){}}};
  const drop={preventDefault(){},currentTarget:{dataset:{time:'9:00',venue:'0'},classList:{remove(){}}}};
  e.tt.onCardClick({ctrlKey:true,currentTarget:card,preventDefault(){},stopPropagation(){}});
  e.tt.onCardDragStart({currentTarget:card,dataTransfer:{setData(){}}});
  e.tt.onCellDrop(drop);
  ok(e.tt.getSelection().waitingIds.includes(bid)&&JSON.stringify(x.state)===beforeMove&&e.store.get('tt-system-state')===storedBefore,'rejected UI drop keeps selection and storage');
  e.fail(true);
  ok(x.saveToStorage()===false&&x.saveStatus==='unsaved','persistent unsaved status');
  e.fail(false);
  ok(x.saveToStorage()===true&&x.saveStatus==='saved','retry succeeds');
  const savedState=JSON.stringify(x.state);
  x.removeCard('9:00',0);
  ok(x.loadFromStorage()&&JSON.stringify(x.state)===savedState,'explicit restore saved state');
  const corrupt=setup();corrupt.store.set('tt-system-state','{invalid');
  ok(!corrupt.d.loadFromStorage()&&corrupt.d.saveStatus==='restore-error','restore failure status');
  ok(!corrupt.d.saveToStorage()&&corrupt.store.get('tt-system-state')==='{invalid','corrupt storage cannot be silently overwritten');

  const m=setup(), md=m.d;
  md.loadDatabase([{name:'A',sub:'参加',parade:'参加'},{name:'B'},{name:'C'}]);
  const [ma,mb,mc]=md.teams.map(t=>t.id);
  md.restoreBackup({...md.state,timetable:{'9:00':{0:ma,2:ma},'9:06':{0:mb},'9:11':{1:ma},'9:16':{0:'special:break'},'9:21':{}},waitingArea:{}});
  ok(md.getTeamById(ma).intervals['1>2']===0&&md.getTeamById(ma).intervals['2>3']===11,'chronological intervals and simultaneous appearances');
  ok(md.getThresholdViolations().some(v=>v.teamId===ma&&v['1>2']&&v['2>3']),'interval warnings preserved');
  const event=(dataset)=>({ctrlKey:true,currentTarget:{dataset,classList:{add(){}}},preventDefault(){},stopPropagation(){},dataTransfer:{setData(){}}});
  const first=event({source:'tt',venue:'0',time:'9:00',teamId:ma}), second=event({source:'tt',venue:'0',time:'9:06',teamId:mb});
  m.tt.onCardClick(first);m.tt.onCardClick(second);m.tt.onCardDragStart(first);
  m.tt.onCellDrop({preventDefault(){},currentTarget:{dataset:{time:'9:06',venue:'0'},classList:{remove(){}}}});
  ok(md.getCard('9:06',0)===ma&&md.getCard('9:11',0)===mb&&m.tt.getSelection().cells.map(c=>c.time).join(',')==='9:06,9:11','irregular slot multi-move preserves offset and updates selection');
  const unselected=event({source:'waiting',venue:'0',teamId:mc});
  m.tt.onCardDragStart(unselected);
  m.tt.onCellDrop({preventDefault(){},currentTarget:{dataset:{time:'9:16',venue:'0'},classList:{remove(){}}}});
  ok(m.tt.getSelection().cells.map(c=>c.time).join(',')==='9:06,9:11'&&md.getCard('9:16',0)==='special:break','unselected rejected drag preserves existing selection');
  ok(md.moveMultipleToWaiting(['9:06','9:11'],0)===true&&md.waitingArea[0].includes(ma)&&md.waitingArea[0].includes(mb),'valid multiple return to waiting');
  ok(md.moveMultipleFromWaiting([ma,mb],['9:00','9:06'],0)===true&&md.getCard('9:00',0)===ma&&md.getCard('9:06',0)===mb,'valid multiple waiting placement');
  ok(md.moveSpecial('9:16',0,'9:21',0)===true&&md.getCard('9:21',0)==='special:break','special move retains content');
  md.saveToStorage();const stable=JSON.stringify(md.state), persisted=m.store.get('tt-system-state');
  await rejects(()=>md.updateSettings({...md.settings,venues:['Main','Main','Parade']}),'duplicate venue settings');
  ok(JSON.stringify(md.state)===stable&&m.store.get('tt-system-state')===persisted,'invalid settings rollback');
  m.fail(true);
  await rejects(()=>md.updateSettings({...md.settings,thresholds:{'1>2':0,'2>3':0}}),'settings save failure');
  ok(JSON.stringify(md.state)===stable&&m.store.get('tt-system-state')===persisted,'settings persistence rollback');
  m.fail(false);
  ok(md.updateSettings({...md.settings,thresholds:{'1>2':0,'2>3':0}})&&md.settings.thresholds['1>2']===0,'zero warning threshold retained');

  if (nativeBytes) {
    // Hard-coded actual bytes, not pre-decoded Japanese strings.
    const utf = new Bytes([0xef,0xbb,0xbf,0x6e,0x61,0x6d,0x65,0x0a,0xe3,0x81,0x82]).buffer;
    const sjis = new Bytes([0x6e,0x61,0x6d,0x65,0x0a,0x82,0xa0]).buffer;
    const u=setup(), v=setup();
    await u.io.importDatabaseCSV(utf);
    await v.io.importDatabaseCSV(sjis);
    ok(u.d.teams[0].name==='あ'&&v.d.teams[0].name==='あ','native UTF-8 BOM and Shift-JIS byte imports');
    const beforeBad=JSON.stringify(v.d.state);
    await rejects(()=>v.io.importDatabaseCSV(new Bytes([0x6e,0x61,0x6d,0x65,0x0a,0x82]).buffer),'malformed encoding rejected');
    ok(JSON.stringify(v.d.state)===beforeBad,'malformed byte rollback');
  } else log('SKIP: native byte decoding (runtime has no TextDecoder)');
  return count;
}
module.exports=run;
if(typeof require!=='undefined'&&require.main===module){
  const fs=require('node:fs'),path=require('node:path');
  run({load:p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8'),loadBytes:p=>Uint8Array.from(fs.readFileSync(path.join(__dirname,'..',p))).buffer,Papa:require('papaparse'),encode:s=>new TextEncoder().encode(s).buffer,Decoder:TextDecoder,Bytes:Uint8Array,log:console.log})
    .then(n=>console.log(n+' assertions passed')).catch(e=>{console.error(e);process.exitCode=1});
}

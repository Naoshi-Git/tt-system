// Wave 0 regression suite. All new fixture data is synthetic.
// npm install --no-save --no-package-lock papaparse@5.4.1
// node tests/wave0-regression.cjs
async function run({load,Papa,encode,Decoder,Bytes,log=()=>{}}) {
  const [ds,is,ps]=await Promise.all(['js/data.js','js/import-export.js','presenter/app.js'].map(load));
  let count=0;
  const ok=(v,n)=>{if(!v)throw Error('FAIL: '+n);count++;log('PASS: '+n)};
  const rejects=async(f,n)=>{let rejected=false;try{await f()}catch(e){rejected=true}ok(rejected,n)};
  const quiet={warn(){},error(){}};
  function setup(){
    const TT={},files=[],output={value:''},store=new Map();let failed=false;
    const localStorage={getItem:k=>store.get(k)??null,setItem(k,v){if(failed)throw Error('quota');store.set(k,v)},removeItem:k=>store.delete(k)};
    const document={addEventListener(){},getElementById(){return output},createElement(){return {click(){}}},body:{appendChild(){},removeChild(){}}};
    class Reader{readAsArrayBuffer(file){this.result=file;this.onload()}}
    class BlobMock{constructor(parts){this.content=parts.join('')}}
    const URL={createObjectURL(blob){files.push(blob.content.replace(/^\uFEFF/,''));return 'blob:test'},revokeObjectURL(){}};
    const window={TT,alert(){}};
    new Function('window','TT','localStorage','console',ds)(window,TT,localStorage,quiet);
    new Function('window','TT','Papa','FileReader','TextDecoder','Uint8Array','Blob','URL','document',is)(window,TT,Papa,Reader,Decoder,Bytes,BlobMock,URL,document);
    return {d:TT.Data,io:TT.ImportExport,files,store,localStorage,document,window,output,fail(v){failed=v}};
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
  const l=setup();const db=await l.io.importDatabaseCSV(encode(await load('DataOrientation/database-sample.csv')));
  const tt=await l.io.importTimetableCSV(encode(await load('DataOrientation/tt-sample.csv')));
  ok(db.count===65&&tt.slotCount===145&&tt.placedCount===172&&tt.specialCount===82,'legacy CSV counts');
  l.io.exportTimetableCSV();const rt=await l.io.importTimetableCSV(encode(l.files.at(-1)));
  ok(rt.slotCount===145&&rt.placedCount===172&&rt.specialCount===82,'legacy irregular TT roundtrip');
  const restored=await l.io.importJSON(encode(await load('DataOrientation/tt-system_backup.json')));
  ok(restored.teamCount===65&&restored.slotCount===145&&l.d.generateTimeSlots().includes('16:36'),'unversioned JSON restoration');
  return count;
}
module.exports=run;
if(typeof require!=='undefined'&&require.main===module){
  const fs=require('node:fs'),path=require('node:path');
  run({load:p=>fs.readFileSync(path.join(__dirname,'..',p),'utf8'),Papa:require('papaparse'),encode:s=>new TextEncoder().encode(s).buffer,Decoder:TextDecoder,Bytes:Uint8Array,log:console.log})
    .then(n=>console.log(n+' assertions passed')).catch(e=>{console.error(e);process.exitCode=1});
}

import type {EntryView} from '../contract';
export function matchesEntry(view:EntryView,query:string,block:string):boolean{
  const {team,entry}=view;
  const normalize=(s:string)=>s.normalize('NFKC').toLocaleLowerCase('ja');
  const haystack=normalize([team.name,team.region,entry.block,entry.note,entry.remarks,entry.mainJudging,entry.parade,entry.sub].join(' '));
  return (!block||entry.block===block)&&normalize(query).trim().split(/\s+/).every(word=>haystack.includes(word));
}
export const isStorageConflict=(message?:string)=>!!message&&message.includes('Storage revision conflict');
export function errorText(error:unknown):string{
  const raw=error instanceof Error?error.message:String(error);
  if(isStorageConflict(raw))return '別のタブでデータが更新されています。上書きは行っていません。最新状態を再読込してください。';
  const translations:[RegExp,string][]=[
    [/Unsupported storage schema/,'未対応の保存形式です。データは上書きしていません。'],
    [/No valid storage backup/,'正常な保存データを復元できません。既存データは上書きしていません。'],
    [/Unexpected (token|end)|not valid JSON|JSON.parse|Expected .*JSON/,'JSONの形式が不正です。'],
    [/Invalid legacy backup|Invalid workspace/,'バックアップの形式または内容が不正です。'],
    [/Duplicate event name/,'同名のイベントが既に存在します。'],
    [/Missing or duplicate name|Duplicate or invalid team name/,'チーム名が空欄、または重複しています。'],
    [/Invalid member count/,'人数が不正です。0以上の整数を入力してください。'],
    [/DB import omits existing names/,'既存チームがDBから欠落しています。名称変更・削除は先に明示的に実施してください。'],
    [/Invalid.*placement|Invalid entry/,'出演資格または配置の整合性に問題があります。'],
    [/Locked special slot|Locked target|Import would replace locked slot/,'保護された特殊枠は変更できません。'],
    [/Invalid source|Invalid waiting source|Mixed sources|Unknown venue/,'移動元または会場が不正です。'],
    [/Occupied target/,'移動先に既存の配置があります。'],
    [/Move out of range/,'移動先が時間枠の範囲外です。'],
    [/Stale revision|Invalid or stale preview/,'確認後にデータが変更されました。操作をやり直してください。'],
    [/Save pending|Save in progress/,'保存処理中、または未保存の変更があります。'],
    [/Invalid time|TT time mismatch|Invalid TT row|Invalid TT header|Invalid TT columns/,'タイムテーブルの時刻または列構成が不正です。'],
    [/CSV has no data|Missing name header|Duplicate metadata header|CSV column count mismatch|Unexpected CSV quote|Unclosed CSV quote|Unexpected text after CSV quote/,'CSVのヘッダーまたはデータ形式が不正です。'],
    [/Invalid settings|Invalid venues|Invalid tag settings|Settings would remove occupied slot/,'設定値が不正、または変更により出演枠が失われます。'],
    [/QuotaExceeded|Save failed|Simulated save failure/,'保存できませんでした。保存容量やブラウザの設定を確認してください。'],
  ];
  return translations.find(([pattern])=>pattern.test(raw))?.[1]??raw;
}
export function reloadLatest(){if(window.confirm('未保存の変更は破棄されます。最新の保存データを読み込みますか？'))window.location.reload();}

# TT v2: 名前付きJSON版管理 (#31)

共通正本: [versioning-report-contract.md](versioning-report-contract.md) / `v2/src/version-report-contract.ts`。共通型自体は変更していない。

## 使い方・連携

- 通常の `exportFile('json')` は従来同様、全ワークスペースのバックアップ。確定版情報がある場合も保持し、採番しない。
- `supportsVersioning(controller)` で独立拡張 `VersionController` を確認する。既存 `TTController` の契約はそのまま。
- `getEditionState()` で履歴・省略件数・dirty・次の連番・イベント件数を取得。非同期結果の revision を現在の画面と照合する。
- `previewEdition(input, expectedRevision)` は候補名・次番号・全イベント数を返すだけで永続化しない。同じ入力とrevisionで確定した場合は同じ候補UUIDを使用する。
- `createEdition(input, expectedRevision)` は現在の業務データ・版メタ・次の保存revisionを一つのCAS保存で確定し、成功後のみ ExportFile を返す。呼び出し側がダウンロードを開始する。確定とダウンロード開始、OSへの保存完了は別である。
- `exportEdition(expectedRevision)` は現行業務ハッシュが確定版と一致する場合のみ、同じ版IDとファイル名で再書き出しできる。保存revisionは変化し得る。編集後の旧版の全内容は保持しないため、新しい版を確定するか、手元の旧版JSONを使う。
- `getReportSource(expectedRevision)` は同一のワークスペースから取得した active event の独立したスナップショットと stamp を返す。dirty時は旧版stampではなく現在のハッシュ・revisionを使う draft stamp。
- `getEditorProfile()` / `setEditorProfile(profile)` は端末内の localStorage（専用キー）で管理する。輸入JSONの編集者情報と独立。環境は入力任意、名前は必須（明示的な匿名名も可）。自動収集なし。
- 独立コンポーネント `v2/src/ui/versioning/index.tsx` の `ExportDialog` は controller / onClose / 任意の onDownload を受け取る。PC/スマホ本体・モーダルのフォーカス管理・起動ボタンは統合担当の所有範囲。CSSはコンポーネント内に限定。通常バックアップは保存失敗時にも最後に確定した内容で出力できる。

## 保存形式と系譜

schemaVersion: 2 を維持し、任意の metadataVersion: 1 拡張を使用。metadata.checkpoint と history（祖先、古い順、最大100件）、omittedHistoryCount を保持する。版番号は祖先履歴の最大値+1。ローカルで別枝の親を再取込した場合も枝として扱い、横断的な版台帳は導入しない。同じ番号はあり得るためUUIDを同一性の正本とする。ファイル名の連番は3桁以上、イベント名24文字・版名26文字（Unicodeコードポイント）まで、禁止文字置換、8桁UUID接尾辞。実際の同名保存はブラウザ/OSが管理し、自動上書きのAPIは使用しない。

SHA-256はUTF-8の決定的JSON。rootの schemaVersion / activeId / events のみ、オブジェクトキーを再帰的にUTF-16順にソート、配列順序維持、非JSON値拒否。metadata・revision除外。対象は全イベントであり、reportは同じワークスペースのactive eventを表示する。SHA-256と自己申告名は認証・電子署名ではない。

v2 JSON全置換時は、元または先のいずれかに版情報がある場合にUndo/Redoを初期化し、プレビューに明記する（枝の混合防止）。旧JSONの現在イベント置換とCSV取込は通常編集として元のメタを保持する。通常編集、Undo/Redo、イベント切替は採番しない。版確定はUndo操作として追加しない。メタのない旧JSON/v2は従来通り受け入れる。未対応・不正なメタ形式は取込拒否。保存済み未知メタも復旧で黙って上書きしない。ハッシュ不一致は編集済みバックアップでも生じるため、版情報を保持したdirtyとしてプレビューで警告する（真正性判定ではない）。

同一タブでは保存中・未確定保存時に別の版確定を拒否。IndexedDBの既存CASで複数タブの競合を検出する。失敗時は確定前のデータを維持し、再試行は同じ候補、破棄は候補も消去する。再試行で競合が解消しない場合は別タブの保存内容を再読込する。外部同期や自動マージなし。

## 検証と残件

専用テスト: `v2/tests/core/versioning.test.ts`（9 cases: canonical hash、preview/再書出、Undo/Redo/dirty report、端末分岐、保存失敗/再試行、IndexedDB CAS、旧形式/不正メタ、履歴上限/ファイル名、ローカルプロフィール）。
実行コマンド（v2ディレクトリ）: `npm ci`、`npm run typecheck`、`npm test`、`npm run build`。単独: `npx tsx --test tests/core/versioning.test.ts`。
この作業環境はGitHubへのgit接続がDNSエラー（Could not resolve host: github.com）となり、リポジトリのチェックアウト・依存インストール・テスト/型検査/ビルド実行は未実施。GitHub connectorによるコミット作成のみ。統合時のローカル実行、実ブラウザUI/ダウンロード確認（スマホSafari含む）、#32とのPDF stamp照合が必要。CI/package、本体UI、共通型、公開成果物は変更していない。

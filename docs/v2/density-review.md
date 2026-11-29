# Issue #30 — PC情報密度・待機列整列
対象起点: 5370100f708b7dab6933f6f9075743a4857718a3（Issue #30追記、PR #29・#34統合済み）。自己merge/deployなし。所有範囲4ファイルのみ。

## 変更と判断
- 初期TT:DB 56:44 → 45:55、待機160 → 112px。初期状態では展開したまま、横/縦リサイズ、折畳/復帰を保持。
- ヘッダー・ツールバー・パネル見出し・余白を縮小。重複チーム数表示と独立待機ヘッダーを整理し、件数はDB見出し/46px待機見出しに残す。
- 時刻列46pxを維持。TTスクローラ実寸のoffsetWidth-clientWidthをResizeObserverで待機側右パディングへ同期。待機側の独自gutterを廃止し二重予約を避ける。
- TTの空き枠行高28→25px、名前・タグはフォントを縮小せず折返し、短い場合は同じ行に流す。長名や複数タグに応じて行高は増える。
- DBは14列、固定列幅合計992px（以前min-width 1100px＋auto）。チーム名144px、ブロック48、地域88、審査80、パレード72、サブ64、人数44、3会場各56、間隔各52、配慮/備考各90。長名/タグ/備考は折返し、先頭列stickyを維持。
- 45:55と112pxは仮選定。DB視認範囲を拡げる代わりに狭いTTでタグ・長名の折返しが増える可能性がある。待機領域には表示可能カード数とのトレードオフがあり、リサイズを保持。実測で再評価必須。

## 密度の比較（PR #28の既存実測）
| viewport | 現行 TT行 / DB列 | 変更前v2 TT行 / DB列 | 変更後v2 |
|---|---:|---:|---|
| 1280×720 | 14 / 9 | 11 / 5 | 未測定 |
| 1440×900 | 21 / 10 | 16 / 6 | 未測定 |
PR #28の行高中央値28px。上記を本PRの合格値とみなさない。

## 実行済みの限定検証
Chromium（ローカルの /usr/bin/chromium、Python Playwright、--disable-features=OverlayScrollbar）で変更CSSの関連規則・同じcolgroup/theadと待機grid構造を抽出した独立HTMLを使った幾何学検証。React本体、実際のデータ取込、D&D、スタイル全体の再現ではない。
- 1280×720 / 1440×900 × 3/157行（縦overflowなし/あり） × TT幅25/45/75% × 待機112/160px/折畳相当のdisplay復帰 = 36条件
- 時刻列・待機見出しと3会場それぞれ左右端の差の最大値 0.015625 CSS px（1440px、TT25%）。その他の幅は0 CSS px。全条件1px以内。classic scrollbar予約幅15px。
- これは孤立レイアウトの参考結果であって、受入基準の実アプリ検証の代替ではない。

## 未検証・再現手順
GitHub Contents APIでcommitを作成。実行コンテナのgit ls-remoteは Could not resolve host: github.com で失敗。clone/build済みアプリがないため以下は未実行。実アプリの前後スクリーンショットも未取得。合格扱い禁止、draft PRで共有する。
別worktreeに起点5370100をcheckoutし、v2でnpm ci / npm run buildを実行しdistを別ポートで静的配信する。候補ブランチのv2で以下を実行:
```sh
npm ci
npm run typecheck
npm test
npm run build
npm install --no-save --package-lock=false playwright-core
TT_CHROME=/path/to/chromium TT_DENSITY_BEFORE_URL=http://127.0.0.1:8765/index.html \
  node tests/browser/suite-density-followup.mjs
TT_CHROME=/path/to/chromium node tests/browser/suite-ops.mjs
TT_CHROME=/path/to/chromium node tests/browser/suite-rv.mjs
cd ..
node tests/wave0-regression.cjs
```
suite-density-followup.mjsは80チーム/29配置、合成高密度配置、3行の無overflow条件を生成し、実際のDOM件数をassertする。現行/変更前/変更後の可視行・列数、中央値、ペイン寸法と、各幅・待機高さ変更/折畳復帰の境界差を出力。DB先頭列sticky、長名、タグを検査し、PNGをTT_DENSITY_SCREENSHOTS（未指定ならOSの一時ディレクトリ）に保存。変更前URLなしでは不完全として非zero終了。実アプリで不合格なら寸法調整、再計測を要する。

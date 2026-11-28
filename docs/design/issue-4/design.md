# TT-System v2 — 高密度 DADS-informed 設計契約（提案）
2026-11-28 / #1 #4 / 基準 main 9556e9c935be451b80a7eaafd0a3f2d9b6a38322

**設計レビュー用・未統合。** このディレクトリのみを変更。正式DADS準拠、現行比の密度達成、ブラウザ実測、API合意を主張しない。実データを含めない。モックは同階層の [mock.html](mock.html) をローカルで開く（外部通信なし、保存なし）。既存公開版・CSV/JSON・Presenter出力は変更しない。

## 1. 現行コード監査
|根拠（基準コミット）|保持する価値|課題・対応|
|---|---|---|
|tt.html / css/style.css|左右TT/DBと下部会場別待機、分割幅・待機高さ調整、時刻列/見出し固定|左min400、右min320、分割5、body overflow:hidden; 320–430pxに不適。既定60%を維持し、狭い幅は画面切替。navbar52/status32/waiting160。|
|css/style.css .tt-cell/.team-card/.tag|空セルmin28、padding 1px 3px、カード3px 6px、タグ0.6rem、時刻列56、会場幅token160|空セルは新案より小さい。実際の行高はタグ/備考で増える。小さな文字・色のみの警告・省略に依存しない。時刻とチーム名を優先、タグは一行/詳細へ。|
|tt.html / js/database.js|14列（名称、ブロック、地域、メイン審査、パレード、サブ、人数、3会場、2間隔、配慮、備考）、ソート、ブロック絞込|名称max140、備考max200で省略、クリックth中心。検索、列表示設定、名称固定、ヘッダー内button、aria-sort、詳細で全値。列を消さず初期優先度のみ。|
|js/timetable.js|会場内/待機からのD&D、複数選択・移動、特殊枠、閾値警告|ドラッグ依存、マウスresize、Esc解除。移動先選択と差分確認で代替、複数選択の既存制約を維持。警告は文字とアイコン。|
|tt.html / js/import-export.js|DB CSV→TT CSV、JSON復元、両CSV/JSON出力、テンプレート|入力ステップ、検証結果、失敗時既存データ保持をUIで表現。シリアライザは#2/#3。|
|presenter/index.html / style.css / app.js|4工程（チーム入力、一次選択A–D/パレード、順序・時刻、賞名割当）、検索モーダル、出力コピー、上下44pxボタン|カードpadding16、grid gap16、accordion trigger18/20、操作52px、PC入力/出力比1.2:0.8。PCは密な表＋固定出力、スマホは工程別リスト。候補資格・重複・未確定は明示。既存入力/出力を保全。|
|index.html / manual.html|2機能への入口と手順|ポータルは簡潔な機能一覧、ヘルプはリンクで維持。|

## 2. 画面構成
- PC ≥1024px: 上部44px（製品名、イベント、TT/Presenter、保存状態、操作メニュー）、操作帯44px（検索、フィルタ、密度、件数）、下部24px状態。余白8px、分割6px、左右約60:40、可変幅。TTグリッド（時刻56px固定、会場min144px）、見出し32px固定、下部待機初期128px/折畳・resize、DBは独立スクロール。5会場が収まらなければTT内のみ横スクロール＋会場数表示。DB詳細は横ペインまたはダイアログ、全14列の閲覧可能性を保持。フィルタを切替えても選択はID単位で維持、隠れた選択数を表示。キーボードでペイン幅を変更できるボタンまたはseparator（矢印、Home/End、aria-valuenow）。
- 768–1023px: 単一主画面+任意詳細、比較表は内部スクロール。1024px未満のペイン強制分割禁止。
- スマホ320/360/390/430px: 上部44px＋会場/検索帯44px、下部ナビ56px+safe-area。標準は会場別時系列、時刻・チーム名・状態・主要操作。全会場比較（時刻固定）、チーム一覧、待機、警告を切替。空きはまとめ表示も選べるが元の時刻へアクセス可能。チーム詳細で全文/全会場時間/配慮/備考。選択→移動先→差分確認→確定（同じ操作モデルをPC/キーボードにも提供）。複数選択はチェックボックスと件数、移動先で不適格理由を表示。破壊的操作は別確認。キーボード表示時は下部固定部を隠すか縮小しフォーカスを露出。ページ自体の横スクロール禁止。
- Presenter PC: 工程ナビを水平4項目、左側の審査表は行=ブロック/賞枠、列=選択枠またはチーム・状態。順序は時刻/チーム/上下、賞は名称と割当。右側に読み取り専用プレビュー、未確定/警告とコピー可否を常時表示。スマホは工程別1画面、候補は検索付きダイアログ、プレビューは独立画面。資格/重複の理由を示し、誤公開を防ぐ。実際の検証規則は#6/#3。
- 例外状態: 初回/0件/絞込0件/読込中/保存失敗/復元失敗/競合/未確定/権限なし（将来）を区別。操作可能な次手を表示、待機中はデータを消さず、再試行/バックアップ/取消を提供。画面に明示した操作以外で永続化・公開しない。

## 3. トークン（ローカル提案、DADS公式値とは区別）
|役割|値|
|---|---|
|surface / subtle / hover|#FFFFFF / #F5F5F5 / #E8E8E8|
|text / secondary|#1A1A1A / #595959|
|border strong / control|#1A1A1A / #767676（意味のある境界）|
|decorative divider|#D1D1D1（情報伝達に単独使用しない）|
|primary|#1A1A1A on #FFFFFF; filled #FFFFFF on #1A1A1A|
|focus|3px #005FCC 外枠 + 2px 白の間隔、切れ/重なり禁止|
|selected|#E8F1FF + #004B91 境界 + 選択済ラベル/チェック|
|warning/error/success|#663C00 on #FFF3D6 / #8D1B18 on #FDE8E7 / #14532D on #DCFCE7|
|block A/B/C/D/なし|#143D80 on #E4EEFF / #14532D on #DCFCE7 / #78350F on #FFEDD5 / #581C87 on #F3E8FF / #404040 on #EEEEEE|
|region|ブロックと別ラベル「地域: …」、同じ明度/コントラスト規則で6分類。色は補助、意味は文字。追加分類はレビュー必須。|
|spacing|2/4/8/12/16/24px。画面8–16、セル横4–8。|
|type|日本語system sans（Noto Sans JP利用可能なら優先）、数値tabular-nums。PC本文14px/20、補足・タグ12px/16、見出し16–20px。スマホ本文14–16、入力16px以上。rem換算し拡大を妨げない。|
|radius / shadow / motion|0px原則、影なし、動き原則なし。必要な遷移のみ≤150ms、reduced-motionで停止。|
|density|PC compact32 / standard40px（行min、折返しで伸びる）、スマホ compact44 / standard56px。タッチ入力では独立操作44×44以上、間隔4px以上を初期目標。PCでも24×24以上かWCAG例外条件、モバイル・粗ポインタは44。|

色は背景と文字の組で定義。状態と分類は別名前空間。CSS候補 --tt-color-surface, --tt-color-text, --tt-row-min, --tt-space-2 等。密度切替は表示のみ、イベントデータに混ぜない。タグ非表示設定も情報へのアクセス手段を残す。

## 4. コンポーネント契約案
|名前|責務・操作・状態|
|---|---|
|AppShell / ViewNav|イベント名・現在位置・保存状態、PC/モバイルナビ。aria-current、スキップリンク。イベント変更時未保存確認。|
|Toolbar / FilterBar|ラベル付き検索、フィルタ、解除、件数、密度。検索/絞込は表示だけ。|
|DataTable|native table/caption/th scope、sort button/aria-sort、固定列、列選択。選択はID、空状態・ページング/仮想化は性能検証後。|
|ScheduleGrid / SlotCell|時刻・会場の見出しを持つ表、team/special/empty別表示。操作はbuttonまたは明示キーボードモデル、D&Dは補助。セル名に時刻/会場/チーム/状態。|
|TeamRow / TeamDetail / Tag|名前省略時もタップ・キーボードで全文、色に加えて種別/値。警告は理由。|
|SplitPane / WaitingList|会場別件数、resize代替、折畳、選択、未配置への移動。|
|SelectionBar / MoveDialog|選択数、解除、移動先、差分/制約、取消、確定。フォーカス復帰、同じcommandへ。|
|StepNav / CandidatePicker / OrderList / PrizeTable|Presenter工程、検索と資格理由、上下操作、賞枠状態。選択確定/取消、フォーカス維持。|
|OutputPreview / ImportExportDialog|出力形式に手を加えない、検証と件数、コピー結果/失敗、未確定明示、取込前確認。|
|Button / Input / Dialog / Status / EmptyState|disabled理由、label/error紐付け、フォーカス復帰、ライブ通知、retry。ダイアログは背景inert相当、Esc取消。|

## 5. 密度比較（設計計算・未実測）
基準: ブラウザviewport CSS px、zoom100%、同一合成fixture・表示タグ/検索条件/待機の有無・フォント。旧TT固定高さ 52+32+160、仮にpane/header=40+32 → TT有効H=H-316。新案 44+44+24+128+32+16 → H-288。旧空セル28pxはコード由来の下限、旧配置済み行は可変で実測必須。新32/40はminで、実行時の実高さを測る。DBは旧navbar/status/headerを除く仮定 H-156、新H-160（ヘッダー含む）。旧DBの実測行高未取得。下表は上限見積り（端数切捨て）。
|viewport|旧TT空行上限|新compact TT|新standard TT|新compact DB|新standard DB|会場数新 compact（144min、時刻56、左60%、余白16・divider6、スクロールバー差分を除く）|
|---|---:|---:|---:|---:|---:|---|
|1280×720|14|13|10|17|14|4/5（3は全て）|
|1440×900|20|19|15|23|18|5/5|
|390×844|旧TTは左右最小幅超過・比較不可|会場リスト15行 (844-44-44-56-32)/44|11行 (同/56)|同左|同左|1標準、全会場比較は内部横スクロール|
スマホ行数はsafe-area等32を仮定、端末実測で補正。モックはTT/DB各行minを指定するが文字折返しで増える。**旧空行上限には劣る可能性**。旧と新の配置済み同一データで比較するまでは密度達成未判定。32を割り込む調整ではなく、ヘッダー/待機の縮小、補足情報の詳細移動、表示列調整を優先。目標はPC Compactで旧の完全表示配置済み行数・同時会場数以上、DBの完全表示件数以上（同条件）。達成不可なら原因・差分を明記しユーザー承認を得る。
実測手順: 旧版とモック/統合版を同じfixture（100/200チーム、3/5会場、長名、特殊枠、未配置、警告、タグ）で実行。旧版が5会場を扱えない場合はN/A、3会場で直接比較。PC1280×720/1440×900、スマホ320/360/390/430×844、実機iOS Safari/Android Chrome。スクショと矩形計測（上下が完全にスクロール領域内の行/列のみ）、同時表示のDB列数、全体横スクロール、待機件数、操作ステップ、時間を記録。旧TTのD&Dは1操作として、代替移動は選択→移動先→確認→確定（4操作）を上限目標、選択解除・誤操作率も測る。100/200で初回描画と検索/移動応答p95を記録し、目標≤200msの操作応答（端末・ブラウザ・測定法併記、未検証）。現モックの合成データは配置・DB密度用で旧CSV/JSON fixtureとは未接続。#2/#3とのfixture契約後に同データ比較。

## 6. アクセシビリティ受入（未検証・リリースゲート）
|ID|テスト/合格基準|
|---|---|
|A1|全テキスト4.5:1以上（大文字もTT独自目標）、意味のある枠/アイコン3:1以上、全タグ組とhover/selected/error/disabledを測定。色を無効にしても識別可。|
|A2|Tab/Shift+Tabで全操作、Enter/Space、Escで閉じる、フォーカス可視・遮蔽なし、ダイアログ復帰、ドラッグなしで全移動/順序変更。WCAG 2.1.1, 2.4.7, 2.4.11, 2.5.7。|
|A3|320–430pxと粗ポインタで主要操作44×44 CSS px以上、隣接誤タップ防止。PC 24×24以上（2.5.8例外適用時は根拠）。|
|A4|320 CSS px/400%拡大でページ横スクロールなし（必要な二次元表内のみ）、200%文字拡大/1.4.12テキスト間隔で欠落なし。長名は展開/詳細で全文。|
|A5|NVDA/ChromeまたはFirefox、VoiceOver/Safari、TalkBack/Chromeで表見出し・フォームラベル・状態・選択数・エラー・移動先を読上げ。名前/役割/値を確認。aria-liveは重複通知しない。|
|A6|prefers-reduced-motion: reduceで不要動作停止、フォーカス順と視覚順一致。固定ヘッダー/下部ナビ/ソフトキーボードでフォーカスが隠れない。|
|A7|読込失敗/保存失敗/未配置/警告/未確定で文言と次手が表示、確定前に差分/破壊的操作確認。取消で元に戻る。|
|A8|自動axe等でcritical/serious 0を目標、手動チェック全項目合格・例外の記録。自動検査のみで準拠宣言しない。|
参照: [DADS ローカルデザインシステム](https://design.digital.go.jp/dads/guidance/local-design-system/)、[テーブル](https://design.digital.go.jp/dads/components/table/usage/)、[テーブルのアクセシビリティ](https://design.digital.go.jp/dads/components/table/accessibility/)、[カラー](https://design.digital.go.jp/dads/foundations/color/)、[タイポグラフィ](https://design.digital.go.jp/dads/foundations/typography/)、[アクセシビリティ](https://design.digital.go.jp/dads/guidance/accessibility/)、[WCAG 2.2](https://www.w3.org/TR/WCAG22/) 。DADSのアクセス骨格を保ち、白黒・角丸0・密度はローカルスタイル差分。公式コンポーネント完全一致ではない。

## 7. 統合前合意（#3/#4/#5/#6、未承認）
- #3所有候補: package/lock/Vite/tsconfig、src/domain、src/repository、src/adapters、永続化、schema migration、command/Undo/Redo、CI共通設定。#4所有候補: src/ui/tokens.css、src/ui/primitives、src/ui/shell（ファイル名は未確定）。#5/#6は各feature画面とアダプタ利用。共有entrypoint/routingは#3/#4で責任者を一人に決める。このPRの所有は docs/design/issue-4/ のみ。
- UIは読み取りview modelを受ける: eventId, venueId/name, entryId/teamId/name, slotId/time/kind, tags[], warnings[], revision, saveStatus。UI選択は安定ID。順番/文字列/indexを永続IDにしない。表示からドメイン規則を推測しない。提案境界：querySchedule/queryEntries/queryResults; previewMove(selectionIds,destination,revision)→差分/警告/可否; commitMove(previewToken,expectedRevision)→結果/新revision; importPreview/commitImport; export(kind); undo/redo。名前、型、エラー、非同期、revision競合は#3合意まで固定しない。Presenter出力は#6契約。密度や検索、選択状態はUI内で分離。
- 合意ゲート: #2の既存出力・互換テスト受入→#3が型、fixture、command、ファイル所有、package/entrypointを提示→#4と合意を記録→統合PR→#5/#6接続→#7 QA。共同ファイルへの無断編集禁止。デプロイ/merge/Issue closeはしない。

## 8. 検証状況
GitHub上で現行コードと公式DADS資料を読み、設計計算と隔離モックを作成。ブラウザ実行、キャプチャ、旧版同fixture比較、実機、axe、性能計測、回帰テスト、物理worktree作成はこのチャット実行環境では行っていない。既存ソース無変更をPR差分で確認する。合成データ以外の投入なし。モックは実際の業務機能ではなくUI案で、移動/保存/取込/出力/審査のドメイン処理は未実装。設計数値はレビューで調整する。


## 9. ユーザーレビュー反映（2026-11-28・先行節より優先）
- スマホは閲覧特化。会場別・全会場・チーム別・未配置・警告、検索、詳細表示、JSON/CSV読み込み・書き出しを許容。TT配置・移動・選択モード・一括編集・設定編集はPCのみ。画面を狭くしただけの編集UIは不要。小型端末に編集操作を誤露出しない。タブレット/外部入力の扱いは別途検討。
- スマホ一覧からチェックボックスと選択バーを廃止。PCでは必要な選択コントロールのみ、視覚サイズ14–16pxを目安、操作領域は別に確保。クリック範囲とアイコンの見た目を混同しない。行全体を詳細のタップ領域とし高密度を維持する。
- Presenterは今回の改修対象外。モック上も導線を隠す。既存公開版は保全。
- モックの入出力ボタンは配置確認のみ（disabled）。実際の入出力は本体接続後。スマホで編集できないこと・閲覧情報を欠落させないことを受入条件とする。

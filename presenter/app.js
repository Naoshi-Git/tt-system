/**
 * YOSAKOI Presenter - Main Control Logic
 */

// ==========================================================================
// 1. Initial State & Constant Definition
// ==========================================================================

const DEFAULT_TEAMS = `有閑踊り子一座 飛舞人
大阪大学お祭りダンスサークル祭楽人
よさこいチームかざみどり
関学よさこい連　炎流
神戸学生よさこいチーム湊
近畿大学洗心
祭会
京炎そでふれ！Tacchi
粲華
煙陣
勢笑
輝 〜ルミナス〜
京炎そでふれ！咲産華
ゐちぺぃじ
天晴れ
泉台よさこいチーム
嘉們-KAMON-
京都よさこい連心粋
一華 -Ikka-
同志社大学よさこいサークル『よさ朗』
龍谷大学華舞龍
銀杏連
京炎 そでふれ！彩京前線
逢坂夢帆
京都文教大学 風竜舞伝
京都チーム『櫻嵐洛』
京炎そでふれ！縁想來
京炎そでふれ！おどりっつ
絆百祭
調
岡山うらじゃ連  灯歌
京炎 そでふれ！普及チーム
岐阜聖徳学園大学 柳
夜宵
岡山うらじゃ連蓮雫
破天荒
滋賀大学よさこいサークル椛
京炎そでふれ！華羅紅
八雲一座
天狗ぅ
笑舞
福井大学よっしゃこい
佛教大学よさこいサークル紫踊屋
岡山うらじゃ連楽鬼
関西大学学生チーム"漢舞"
縁紀゛
環温
大阪公立大学チーム朱蘭
NEPPA
岡山うらじゃ連 四季
なるたか
半布里
kagura
岡山うらじゃ連　旭
今、ひとたび
舞幻×朔空
二代目よさこいそうらんほたる
和歌山大学よさこいサークル和歌乱
名古屋大学"快踊乱舞"
信州大学YOSAKOI祭りサークル和っしょい
桃山学院大学よさこい連真輝
京炎 そでふれ！志舞踊`;

// 審査ブロックの定義 (キーと表示名)
const BLOCKS = {
    'A': 'Aブロック',
    'B': 'Bブロック',
    'C': 'Cブロック',
    'D': 'Dブロック',
    'Parade': 'パレード'
};

// 最終結果（賞）の初期構造
const DEFAULT_PRIZES = [
    { id: 'prize-1', key: '大賞', label: '大賞/Sailing KOBE大賞/神戸市長賞', value: '' },
    { id: 'prize-2', key: '準大賞', label: '準大賞/株式会社　亀井堂総本店賞', value: '' },
    { id: 'prize-3', key: '準大賞', label: '準大賞/株式会社　亀井堂総本店賞', value: '' },
    { id: 'prize-4', key: '第4位', label: '第4位', value: '' },
    { id: 'prize-5', key: '第5位', label: '第5位', value: '' },
    { id: 'prize-6', key: '第6位', label: '第6位', value: '' },
    { id: 'prize-7', key: '第7位', label: '第7位', value: '' },
    { id: 'prize-8', key: '第8位', label: '第8位', value: '' },
    { id: 'prize-9', key: '第9位', label: '第9位', value: '' },
    { id: 'prize-10', key: '第10位', label: '第10位', value: '' }
];

// アプリケーションの状態
let state = {
    teams: [],            // チーム名の配列
    selections: {},       // 各ブロックの選択結果 { 'finale-A-1': 'チーム名', ... }
    startTime: '17:45',   // フィナーレ演舞開始時間
    interval: 5,          // 演舞インターバル（分）
    finaleOrder: [],      // フィナーレ進出チームの順序付き配列（チーム名）
    prizes: []            // 賞の割り当て配列
};

// localStorage キャッシュ用の遅延保存用タイマー (デバウンス)
let saveTimeout = null;
let cacheSaveFailed = false;

function escapeMarkup(value) {
    return String(value).replace(/[&<>"']/g, c => ({
        '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'
    })[c]);
}

// 現在モーダルで編集中の対象項目（ID）
let currentTargetId = null;

// ==========================================================================
// 2. Initialization & Cache Recovery
// ==========================================================================

document.addEventListener('DOMContentLoaded', () => {
    initApp();
});

function initApp() {
    loadCache();
    setupDOMEvents();
    renderAllUI();
    generateOutputText();
}

/**
 * localStorage から状態を復元する
 */
function loadCache() {
    try {
        const cachedState = localStorage.getItem('yosakoi_presenter_state');
        if (cachedState) {
            const parsed = JSON.parse(cachedState);
            state = { ...state, ...parsed };
        } else {
            // 初回起動時はデフォルト値をセット
            resetToDefault(false);
        }
    } catch (e) {
        console.error('Failed to load cache:', e);
        resetToDefault(false);
    }
}

/**
 * 状態をデフォルトにリセットする
 * @param {boolean} reload - 画面をリロードするかどうか
 */
function resetToDefault(reload = true) {
    // 既存の入力チーム名はキープする
    const currentTeams = state.teams && state.teams.length > 0 ? state.teams : DEFAULT_TEAMS.split('\n').map(t => t.trim()).filter(t => t !== '');
    
    state.teams = currentTeams;
    state.selections = {};
    state.startTime = '17:45';
    state.interval = 5;
    state.finaleOrder = [];
    state.prizes = JSON.parse(JSON.stringify(DEFAULT_PRIZES)); // value は空文字列で初期化されます

    saveToCacheImmediate();

    if (reload) {
        window.location.reload();
    }
}

/**
 * 状態をキャッシュにデバウンス（遅延）保存する
 */
function saveCacheDebounced() {
    if (saveTimeout) {
        clearTimeout(saveTimeout);
    }
    saveTimeout = setTimeout(() => {
        saveToCacheImmediate();
    }, 300);
}

/**
 * 即時にキャッシュに保存する
 */
function saveToCacheImmediate() {
    try {
        localStorage.setItem('yosakoi_presenter_state', JSON.stringify(state));
        cacheSaveFailed = false;
    } catch (e) {
        console.error('Cache save error:', e);
        if (!cacheSaveFailed) window.alert('保存に失敗しました。ページを閉じる前に発表テキストと入力内容を控えてください。');
        cacheSaveFailed = true;
    }
}

// ==========================================================================
// 3. UI Rendering & DOM Synchronization
// ==========================================================================

function setupDOMEvents() {
    // 1. アコーディオンの開閉制御
    document.querySelectorAll('.accordion-trigger').forEach(trigger => {
        trigger.addEventListener('click', (e) => {
            const currentItem = e.currentTarget.closest('.accordion-item');
            const isExpanded = e.currentTarget.getAttribute('aria-expanded') === 'true';
            
            // 一度全てを閉じる
            document.querySelectorAll('.accordion-item').forEach(item => {
                item.classList.remove('active');
                item.querySelector('.accordion-trigger').setAttribute('aria-expanded', 'false');
            });

            // 閉じていた場合は開く
            if (!isExpanded) {
                currentItem.classList.add('active');
                e.currentTarget.setAttribute('aria-expanded', 'true');
            }
        });
    });

    // 2. チーム名一括入力の変更イベント
    const teamsInput = document.getElementById('teams-input');
    teamsInput.value = state.teams.join('\n');
    teamsInput.addEventListener('input', (e) => {
        state.teams = e.target.value.split('\n').map(t => t.trim()).filter(t => t !== '');
        document.getElementById('teams-count').textContent = state.teams.length;
        saveCacheDebounced();
    });
    document.getElementById('teams-count').textContent = state.teams.length;

    // 3. モーダルイベント
    const modal = document.getElementById('search-modal');
    const closeBtn = modal.querySelector('.modal-close-btn');
    const searchInput = document.getElementById('modal-search-input');
    const clearSearchBtn = document.getElementById('modal-clear-search-btn');

    // 選択肢ボタンのセットアップ
    document.addEventListener('click', (e) => {
        if (e.target.classList.contains('custom-select-btn')) {
            openSearchModal(e.target);
        }
    });

    closeBtn.addEventListener('click', closeSearchModal);
    modal.addEventListener('click', (e) => {
        if (e.target === modal) closeSearchModal();
    });

    // リアルタイム絞り込み
    searchInput.addEventListener('input', (e) => {
        const query = e.target.value.toLowerCase().trim();
        clearSearchBtn.style.display = query ? 'flex' : 'none';
        renderModalResults(query);
    });

    clearSearchBtn.addEventListener('click', () => {
        searchInput.value = '';
        clearSearchBtn.style.display = 'none';
        searchInput.focus();
        renderModalResults('');
    });

    // 4. スケジュール基本設定の同期
    const startTimeInput = document.getElementById('start-time');
    const intervalInput = document.getElementById('interval');

    startTimeInput.value = state.startTime;
    intervalInput.value = state.interval;

    startTimeInput.addEventListener('change', (e) => {
        state.startTime = e.target.value;
        saveCacheDebounced();
        updateTimeCalculation();
        generateOutputText();
    });

    intervalInput.addEventListener('change', (e) => {
        state.interval = parseInt(e.target.value, 10) || 5;
        saveCacheDebounced();
        updateTimeCalculation();
        generateOutputText();
    });

    // 5. アクションボタン (コピー・クリア)
    document.getElementById('copy-btn').addEventListener('click', copyToClipboard);
    document.getElementById('reset-btn').addEventListener('click', () => {
        if (confirm('すべての入力内容と選択を消去し、デフォルト状態に戻しますか？')) {
            resetToDefault(true);
        }
    });

    // 6. スマホキーボード対策 (入力中に下部 Sticky パネルの不透明度を下げる)
    const stickyPanel = document.querySelector('.output-panel');
    const handleFocus = () => {
        if (window.innerWidth < 1024) {
            document.body.classList.add('hide-sticky-on-keyboard');
        }
    };
    const handleBlur = () => {
        document.body.classList.remove('hide-sticky-on-keyboard');
    };

    document.querySelectorAll('textarea, input').forEach(el => {
        el.addEventListener('focus', handleFocus);
        el.addEventListener('blur', handleBlur);
    });
}

/**
 * 画面上のすべてのUI項目を現在の state に同期させる
 */
function renderAllUI() {
    // 1. 各ブロックの選択ボタンテキスト復元
    document.querySelectorAll('.custom-select-btn').forEach(btn => {
        const targetId = btn.dataset.target;
        if (targetId && !targetId.startsWith('prize-')) {
            const val = state.selections[targetId];
            if (val) {
                btn.textContent = val + ' 様';
                btn.classList.add('has-value');
            } else {
                btn.textContent = '選択してください...';
                btn.classList.remove('has-value');
            }
        }
    });

    // 2. フィナーレ進出チームリストの再構成
    updateFinaleOrderList();

    // 3. 最終結果割り当てコンテナのレンダリング
    renderPrizesContainer();
}

// ==========================================================================
// 4. Custom Filter-Select Sheet (Modal) Logic
// ==========================================================================

function openSearchModal(btnEl) {
    currentTargetId = btnEl.dataset.target;
    const modal = document.getElementById('search-modal');
    const searchInput = document.getElementById('modal-search-input');
    const modalTitle = document.getElementById('modal-title');
    
    if (currentTargetId.startsWith('prize-')) {
        const prizeIndex = state.prizes.findIndex(p => p.id === currentTargetId);
        modalTitle.textContent = `${state.prizes[prizeIndex].key} のチームを選択`;
    } else {
        const [type, block, rank] = currentTargetId.split('-');
        const blockName = BLOCKS[block] || block;
        const typeName = type === 'finale' ? 'フィナーレ進出' : '特別賞';
        modalTitle.textContent = `${blockName} ${typeName} ${rank}位`;
    }

    modal.classList.add('open');
    modal.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden'; // 背面スクロールロック
    searchInput.value = '';
    document.getElementById('modal-clear-search-btn').style.display = 'none';
    
    renderModalResults('');

    setTimeout(() => {
        searchInput.focus();
    }, 100);
}

function closeSearchModal() {
    const modal = document.getElementById('search-modal');
    modal.classList.remove('open');
    modal.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = ''; // 背面スクロールロック解除
    currentTargetId = null;
}

/**
 * 検索クエリに基づき選択肢リストをレンダリングする
 * @param {string} query
 */
function renderModalResults(query = '') {
    const listContainer = document.getElementById('modal-results-list');
    listContainer.innerHTML = '';

    const selectedFinaleTeams = new Set();
    Object.keys(state.selections).forEach(key => {
        if (key.startsWith('finale-') && state.selections[key]) {
            selectedFinaleTeams.add(state.selections[key]);
        }
    });

    // 2. 重複防止判定用のセットをターゲットタイプに応じて分離して取得
    const allSelectedValues = new Set();
    if (currentTargetId && currentTargetId.startsWith('prize-')) {
        // 【アワード選択の場合】
        // 他のアワード（賞）で既に選択されているチームのみを重複としてロックする
        state.prizes.forEach(p => {
            if (p.id !== currentTargetId && p.value) {
                allSelectedValues.add(p.value);
            }
        });
    } else {
        // 【ブロック選択の場合】
        // 他のブロック選択スロットで既に選ばれているチームのみを重複としてロックする
        Object.keys(state.selections).forEach(key => {
            if (key !== currentTargetId && state.selections[key]) {
                allSelectedValues.add(state.selections[key]);
            }
        });
    }

    // 3. 「クリア（未選択にする）」オプションを先頭に追加
    const clearLi = document.createElement('li');
    clearLi.textContent = '-- 選択をクリア --';
    clearLi.style.color = 'var(--danger-color)';
    clearLi.style.fontWeight = '600';
    clearLi.addEventListener('click', () => selectTeam(''));
    listContainer.appendChild(clearLi);

    // 4. クエリでチーム名を絞り込み
    // 賞の割り当てターゲットの場合は、選択肢をフィナーレ進出チームのみに制限する
    const sourceTeams = currentTargetId && currentTargetId.startsWith('prize-') ? state.finaleOrder : state.teams;
    const filteredTeams = sourceTeams.filter(team => 
        team.toLowerCase().includes(query)
    );

    if (filteredTeams.length === 0) {
        const noMatchLi = document.createElement('li');
        noMatchLi.textContent = '一致するチームが見つかりません';
        noMatchLi.className = 'no-matches';
        listContainer.appendChild(noMatchLi);
        return;
    }

    filteredTeams.forEach(teamName => {
        const li = document.createElement('li');
        li.textContent = teamName;

        let isUnselectable = false;

        if (currentTargetId && currentTargetId.startsWith('special-') && selectedFinaleTeams.has(teamName)) {
            isUnselectable = true;
        }

        if (allSelectedValues.has(teamName)) {
            isUnselectable = true;
        }

        if (isUnselectable) {
            li.classList.add('unselectable');
        } else {
            li.addEventListener('click', () => selectTeam(teamName));
        }

        listContainer.appendChild(li);
    });
}

/**
 * チーム決定処理
 * @param {string} teamName
 */
function selectTeam(teamName) {
    if (!currentTargetId) return;

    const selectBtn = document.querySelector(`[data-target="${currentTargetId}"]`);
    
    if (currentTargetId.startsWith('prize-')) {
        const prizeIndex = state.prizes.findIndex(p => p.id === currentTargetId);
        if (prizeIndex !== -1) {
            state.prizes[prizeIndex].value = teamName;
        }
    } else {
        if (teamName) {
            state.selections[currentTargetId] = teamName;
        } else {
            delete state.selections[currentTargetId];
        }
    }

    if (selectBtn) {
        if (teamName) {
            selectBtn.textContent = teamName + ' 様';
            selectBtn.classList.add('has-value');
        } else {
            selectBtn.textContent = '選択してください...';
            selectBtn.classList.remove('has-value');
        }
    }

    saveToCacheImmediate();
    syncFinaleTeams();
    generateOutputText();
    closeSearchModal();
}

// ==========================================================================
// 5. Finale Scheduling & Order Logic (Step 3)
// ==========================================================================

/**
 * 各ブロックで選ばれたフィナーレ進出チームを取得し、演舞順配列を同期する
 */
function syncFinaleTeams() {
    const currentFinaleSelections = [];
    const keys = [
        'finale-A-1', 'finale-A-2',
        'finale-B-1', 'finale-B-2',
        'finale-C-1', 'finale-C-2',
        'finale-D-1', 'finale-D-2',
        'finale-Parade-1', 'finale-Parade-2'
    ];

    keys.forEach(key => {
        const team = state.selections[key];
        if (team && !currentFinaleSelections.includes(team)) {
            currentFinaleSelections.push(team);
        }
    });

    const newOrder = state.finaleOrder.filter(team => currentFinaleSelections.includes(team));
    
    currentFinaleSelections.forEach(team => {
        if (!newOrder.includes(team)) {
            newOrder.push(team);
        }
    });

    state.finaleOrder = newOrder;

    state.prizes.forEach(prize => {
        if (prize.value && !state.finaleOrder.includes(prize.value)) {
            prize.value = '';
        }
    });

    saveToCacheImmediate();
    updateFinaleOrderList();
    renderPrizesContainer();
}

/**
 * フィナーレ進出チームの並び替えリストを表示
 */
function updateFinaleOrderList() {
    const listEl = document.getElementById('finale-order-list');
    listEl.innerHTML = '';

    if (state.finaleOrder.length === 0) {
        const emptyLi = document.createElement('li');
        emptyLi.className = 'empty-list-message';
        emptyLi.textContent = 'ステップ2でフィナーレ進出チームを選択すると、ここにリストが表示されます。';
        listEl.appendChild(emptyLi);
        return;
    }

    let [hours, minutes] = state.startTime.split(':').map(Number);

    state.finaleOrder.forEach((teamName, index) => {
        // 開始時間フォーマット
        const hhStart = String(hours).padStart(2, '0');
        const mmStart = String(minutes).padStart(2, '0');
        
        // 終了時間の計算
        let endHours = hours;
        let endMinutes = minutes + state.interval;
        if (endMinutes >= 60) {
            endHours += Math.floor(endMinutes / 60);
            endMinutes = endMinutes % 60;
            endHours = endHours % 24;
        }
        const hhEnd = String(endHours).padStart(2, '0');
        const mmEnd = String(endMinutes).padStart(2, '0');
        
        const timeRangeText = `${hhStart}:${mmStart}~${hhEnd}:${mmEnd}`;

        const li = document.createElement('li');
        li.className = 'order-item';
        
        li.innerHTML = `
            <div class="order-item-main">
                <span class="order-item-num">${getCircledNumber(index + 1)}</span>
                <span class="order-item-time" style="font-family: monospace; font-weight: 500; color: var(--color-text-muted); margin-right: 8px;">[${timeRangeText}]</span>
                <span class="order-item-name" title="${escapeMarkup(teamName)}">${escapeMarkup(teamName)} 様</span>
            </div>
            <div class="reorder-actions">
                <button type="button" class="reorder-btn btn-up" data-index="${index}" aria-label="上へ移動" ${index === 0 ? 'disabled' : ''}>▲</button>
                <button type="button" class="reorder-btn btn-down" data-index="${index}" aria-label="下へ移動" ${index === state.finaleOrder.length - 1 ? 'disabled' : ''}>▼</button>
            </div>
        `;

        // 時刻を進める
        hours = endHours;
        minutes = endMinutes;

        li.querySelector('.btn-up').addEventListener('click', (e) => {
            const idx = parseInt(e.target.dataset.index, 10);
            swapFinaleOrder(idx, idx - 1);
        });

        li.querySelector('.btn-down').addEventListener('click', (e) => {
            const idx = parseInt(e.target.dataset.index, 10);
            swapFinaleOrder(idx, idx + 1);
        });

        listEl.appendChild(li);
    });

    updateTimeCalculation();
}

/**
 * 演舞順の入れ替え処理
 */
function swapFinaleOrder(fromIndex, toIndex) {
    if (fromIndex < 0 || fromIndex >= state.finaleOrder.length || toIndex < 0 || toIndex >= state.finaleOrder.length) return;

    const temp = state.finaleOrder[fromIndex];
    state.finaleOrder[fromIndex] = state.finaleOrder[toIndex];
    state.finaleOrder[toIndex] = temp;

    saveToCacheImmediate();
    updateFinaleOrderList();
    generateOutputText();
}

function updateTimeCalculation() {
    // 描画同期のみ
}

/**
 * 丸付き数字を取得する（①〜⑩）
 */
function getCircledNumber(num) {
    const circled = ['①', '②', '③', '④', '⑤', '⑥', '⑦', '⑧', '⑨', '⑩'];
    return circled[num - 1] || `${num}`;
}

// ==========================================================================
// 6. Prize Allocation Logic (Step 4)
// ==========================================================================

/**
 * 最終結果の賞リスト（大賞〜第10位）をレンダリングする
 */
function renderPrizesContainer() {
    const container = document.getElementById('prizes-assignment-container');
    container.innerHTML = '';

    const activePrizesCount = Math.min(state.prizes.length, state.finaleOrder.length);

    if (activePrizesCount === 0) {
        container.innerHTML = '<p class="empty-list-message">フィナーレ進出チームがいないため、結果発表の割り当てはありません。</p>';
        return;
    }

    for (let i = 0; i < activePrizesCount; i++) {
        const prize = state.prizes[i];
        
        if (!prize.label) {
            prize.label = DEFAULT_PRIZES[i] ? DEFAULT_PRIZES[i].label : `第${i+1}位`;
        }

        const row = document.createElement('div');
        row.className = 'prize-row';
        row.innerHTML = `
            <div class="prize-meta">
                <span class="prize-rank-name">${escapeMarkup(prize.key)} (${i + 1}枠目)</span>
                <input type="text" class="prize-input-field" value="${escapeMarkup(prize.label)}" data-prize-id="${escapeMarkup(prize.id)}" placeholder="賞の名前を入力...">
            </div>
            <div class="form-group compact" style="justify-content: flex-end;">
                <label>受賞チーム</label>
                <button type="button" class="custom-select-btn" data-target="${escapeMarkup(prize.id)}">選択してください...</button>
            </div>
        `;

        const inputField = row.querySelector('.prize-input-field');
        inputField.addEventListener('input', (e) => {
            const pId = e.target.dataset.prizeId;
            const pIdx = state.prizes.findIndex(p => p.id === pId);
            if (pIdx !== -1) {
                state.prizes[pIdx].label = e.target.value;
                saveCacheDebounced();
                generateOutputText();
            }
        });

        const selectBtn = row.querySelector('.custom-select-btn');
        if (prize.value) {
            selectBtn.textContent = prize.value + ' 様';
            selectBtn.classList.add('has-value');
        }

        container.appendChild(row);
    }
}

// ==========================================================================
// 7. Output Text Generation & Clipboard (Step 5)
// ==========================================================================

/**
 * 登録されている選択状態から、指定のフォーマットのテキストを組み立てる
 */
function generateOutputText() {
    const outputTextarea = document.getElementById('output-text');
    
    const activeBlocks = [];
    Object.keys(BLOCKS).forEach(blockKey => {
        const f1 = state.selections[`finale-${blockKey}-1`];
        const f2 = state.selections[`finale-${blockKey}-2`];
        const s1 = state.selections[`special-${blockKey}-1`];
        const s2 = state.selections[`special-${blockKey}-2`];

        if (f1 || f2 || s1 || s2) {
            activeBlocks.push(blockKey);
        }
    });

    if (activeBlocks.length === 0 && state.finaleOrder.length === 0) {
        outputTextarea.value = '';
        return;
    }

    let textParts = [];

    // --- 1. フィナーレ進出チーム ---
    textParts.push('フィナーレ進出チーム');
    textParts.push('');
    activeBlocks.forEach(blockKey => {
        const blockName = BLOCKS[blockKey];
        textParts.push(`【${blockName}】`);
        
        const f1 = state.selections[`finale-${blockKey}-1`];
        if (f1) textParts.push(`1位 ${f1} 様`);
        
        const f2 = state.selections[`finale-${blockKey}-2`];
        if (f2) textParts.push(`2位 ${f2} 様`);
        
        textParts.push('');
    });
    if (textParts[textParts.length - 1] === '') textParts.pop();
    textParts.push('--------------------');

    // --- 2. 特別賞 ---
    textParts.push('特別賞');
    textParts.push('');
    activeBlocks.forEach(blockKey => {
        const blockName = BLOCKS[blockKey];
        textParts.push(`【${blockName}】`);
        
        const s1 = state.selections[`special-${blockKey}-1`];
        if (s1) textParts.push(`${s1} 様`);
        
        const s2 = state.selections[`special-${blockKey}-2`];
        if (s2) textParts.push(`${s2} 様`);
        
        textParts.push('');
    });
    if (textParts[textParts.length - 1] === '') textParts.pop();
    textParts.push('--------------------');

    // --- 3. フィナーレ演舞順 ---
    textParts.push('フィナーレ演舞順');
    textParts.push('');
    state.finaleOrder.forEach((team, index) => {
        textParts.push(`${getCircledNumber(index + 1)}${team} 様`);
    });
    textParts.push('--------------------');

    // --- 4. フィナーレ演舞時間 ---
    textParts.push('フィナーレ演舞時間');
    textParts.push('');
    
    let [hours, minutes] = state.startTime.split(':').map(Number);
    
    state.finaleOrder.forEach((team, index) => {
        const hh = String(hours).padStart(2, '0');
        const mm = String(minutes).padStart(2, '0');
        textParts.push(`${hh}:${mm}~ ${team} 様`);

        minutes += state.interval;
        if (minutes >= 60) {
            hours += Math.floor(minutes / 60);
            minutes = minutes % 60;
            hours = hours % 24;
        }
    });
    textParts.push('--------------------');

    // --- 5. 結果発表 ---
    textParts.push('結果発表');
    textParts.push('');

    const activePrizesCount = Math.min(state.prizes.length, state.finaleOrder.length);
    for (let i = 0; i < activePrizesCount; i++) {
        const prize = state.prizes[i];
        textParts.push(`【${prize.label}】`);
        if (prize.value) {
            textParts.push(`${prize.value} 様`);
        } else {
            textParts.push('(未選択)');
        }
        textParts.push('');
    }
    if (textParts[textParts.length - 1] === '') textParts.pop();

    outputTextarea.value = textParts.join('\n');
}

/**
 * 生成されたテキストをクリップボードにコピーする
 */
function copyToClipboard() {
    const outputTextarea = document.getElementById('output-text');
    if (!outputTextarea.value) {
        alert('コピーするテキストがありません。審査結果を入力してください。');
        return;
    }

    navigator.clipboard.writeText(outputTextarea.value)
        .then(() => {
            showToast();
        })
        .catch(err => {
            console.error('Failed to copy text: ', err);
            outputTextarea.select();
            document.execCommand('copy');
            showToast();
        });
}

function showToast() {
    const toast = document.getElementById('toast-notification');
    toast.classList.add('show');
    
    setTimeout(() => {
        toast.classList.remove('show');
    }, 2000);
}

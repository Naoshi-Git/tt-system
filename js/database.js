/**
 * TT-System Database Panel Module
 * データベーステーブル描画 + リアルタイム連動
 */
window.TT = window.TT || {};

TT.Database = (function () {
  'use strict';

  const Data = TT.Data;
  let tableBodyEl, teamCountEl;
  let sortColumn = null;
  let sortAsc = true;
  let filterBlock = '';

  // --- 初期化 ---
  function init() {
    tableBodyEl = document.getElementById('db-table-body');
    teamCountEl = document.getElementById('db-team-count');

    // イベント
    Data.on('timetable-loaded', render);
    Data.on('database-loaded', render);
    Data.on('timetable-changed', render);
    Data.on('settings-changed', render);
    Data.on('state-cleared', render);

    // フィルタ
    const filterEl = document.getElementById('db-filter-block');
    if (filterEl) {
      filterEl.addEventListener('change', (e) => {
        filterBlock = e.target.value;
        render();
      });
    }

    // ソートヘッダー
    document.querySelectorAll('[data-sort]').forEach(th => {
      th.addEventListener('click', () => {
        const col = th.dataset.sort;
        if (sortColumn === col) {
          sortAsc = !sortAsc;
        } else {
          sortColumn = col;
          sortAsc = true;
        }
        render();
      });
    });

    render();
  }

  // --- テーブル描画 ---
  function render() {
    if (!tableBodyEl) return;

    const venues = Data.settings.venues;
    const violations = Data.getThresholdViolations();
    const violationMap = {};
    violations.forEach(v => { violationMap[v.teamId] = v; });

    // ヘッダーの会場名更新
    const venueHeaders = document.querySelectorAll('.db-venue-header');
    venueHeaders.forEach((el, i) => {
      if (venues[i]) el.textContent = venues[i];
    });

    // チーム一覧の取得とフィルタリング
    let teams = [...Data.teams];

    if (filterBlock) {
      teams = teams.filter(t => t.block === filterBlock);
    }

    // ソート
    if (sortColumn) {
      teams.sort((a, b) => {
        let va = getSortValue(a, sortColumn);
        let vb = getSortValue(b, sortColumn);
        if (typeof va === 'string') va = va.toLowerCase();
        if (typeof vb === 'string') vb = vb.toLowerCase();
        if (va < vb) return sortAsc ? -1 : 1;
        if (va > vb) return sortAsc ? 1 : -1;
        return 0;
      });
    }

    // カウント更新
    if (teamCountEl) teamCountEl.textContent = teams.length;

    // フィルタセレクト更新
    updateFilterOptions();

    // テーブルボディ
    tableBodyEl.innerHTML = '';

    teams.forEach(team => {
      const tr = document.createElement('tr');
      const v = violationMap[team.id] || {};

      // チーム名
      tr.innerHTML = '<td class="cell-team-name" title="' + escapeAttr(team.name) + '">' + escapeHTML(team.name) + '</td>';

      // ブロック
      tr.innerHTML += '<td><span class="tag ' + getBlockClass(team.block) + '">' + escapeHTML(team.block || '-') + '</span></td>';

      // 地域
      const regionNum = team.region ? team.region.charAt(0) : '';
      const regionLabel = team.region ? (team.region.split('.')[1] || team.region) : '-';
      tr.innerHTML += '<td><span class="tag tag-region-' + regionNum + '">' + escapeHTML(regionLabel) + '</span></td>';

      // メイン審査
      tr.innerHTML += '<td>' + Data.buildDynamicTag(team.mainJudging) + '</td>';

      // パレード
      tr.innerHTML += '<td>' + Data.buildDynamicTag(team.parade) + '</td>';

      // サブ
      tr.innerHTML += '<td>' + Data.buildDynamicTag(team.sub) + '</td>';

      // 人数
      tr.innerHTML += '<td style="text-align:right;">' + (team.memberCount || '-') + '</td>';

      // 各会場の出演時間
      venues.forEach((_, vi) => {
        const time = team.slots[vi] || '-';
        tr.innerHTML += '<td class="cell-time">' + time + '</td>';
      });

      // 1>2
      const i12 = team.intervals['1>2'];
      const i12Str = i12 != null ? Data.minutesToTime(i12) : '-';
      const i12Warn = v['1>2'] ? ' cell-warning' : '';
      tr.innerHTML += '<td class="cell-interval' + i12Warn + '">' + i12Str + '</td>';

      // 2>3
      const i23 = team.intervals['2>3'];
      const i23Str = i23 != null ? Data.minutesToTime(i23) : '-';
      const i23Warn = v['2>3'] ? ' cell-warning' : '';
      tr.innerHTML += '<td class="cell-interval' + i23Warn + '">' + i23Str + '</td>';

      // TT配慮項目 (アイコン)
      const noteHtml = team.note
        ? '<span style="color:var(--accent-gold);" title="' + escapeAttr(team.note) + '">\u{1f4dd}</span>'
        : '';
      tr.innerHTML += '<td style="text-align:center;">' + noteHtml + '</td>';

      // 備考
      tr.innerHTML += '<td class="cell-note" title="' + escapeAttr(team.remarks) + '">' + escapeHTML(team.remarks || '-') + '</td>';

      const edit = document.createElement('button');
      edit.type = 'button';
      edit.textContent = '編集';
      edit.title = 'チーム名変更・削除';
      edit.addEventListener('click', () => {
        const name = window.prompt('新しいチーム名を入力してください。削除する場合は空欄にしてください。', team.name);
        if (name === null) return;
        try {
          Data.editTeam(team.id, name.trim() || null, summary => window.confirm(summary.deleting
            ? '「' + summary.name + '」を削除し、' + summary.placements + '件の配置と待機登録を解除しますか？'
            : '「' + summary.name + '」を「' + summary.newName + '」に変更しますか？ IDと配置は維持します。'));
        } catch (error) { Data.emit('operation-error', '変更失敗：' + error.message); }
      });
      tr.firstElementChild.appendChild(edit);
      tableBodyEl.appendChild(tr);
    });
  }


  // --- フィルタオプション更新 ---
  function updateFilterOptions() {
    const filterEl = document.getElementById('db-filter-block');
    if (!filterEl) return;

    const blocks = new Set(Data.teams.map(t => t.block).filter(Boolean));
    const currentVal = filterEl.value;

    filterEl.innerHTML = '<option value="">\u5168\u30d6\u30ed\u30c3\u30af</option>';
    [...blocks].sort().forEach(b => {
      const opt = document.createElement('option');
      opt.value = b;
      opt.textContent = '\u30d6\u30ed\u30c3\u30af ' + b;
      filterEl.appendChild(opt);
    });
    filterEl.value = currentVal;
  }

  // --- ソート値取得 ---
  function getSortValue(team, col) {
    switch (col) {
      case 'name': return team.name;
      case 'block': return team.block;
      case 'region': return team.region;
      case 'mainJudging': return team.mainJudging;
      case 'parade': return team.parade;
      case 'sub': return team.sub;
      case 'members': return team.memberCount || 0;
      case 'venue0': return Data.timeToMinutes(team.slots[0]) ?? 9999;
      case 'venue1': return Data.timeToMinutes(team.slots[1]) ?? 9999;
      case 'venue2': return Data.timeToMinutes(team.slots[2]) ?? 9999;
      case '1>2': return team.intervals['1>2'] ?? 9999;
      case '2>3': return team.intervals['2>3'] ?? 9999;
      case 'note': return team.note;
      case 'remarks': return team.remarks;
      default: return '';
    }
  }

  function getBlockClass(block) {
    const map = { 'A': 'tag-block-A', 'B': 'tag-block-B', 'C': 'tag-block-C', 'D': 'tag-block-D' };
    return map[block] || 'tag-block-none';
  }

  function escapeHTML(str) {
    const d = document.createElement('div');
    d.textContent = str;
    return d.innerHTML;
  }

  function escapeAttr(str) {
    return str.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/'/g, '&#39;').replace(/</g, '&lt;');
  }

  return { init, render };
})();

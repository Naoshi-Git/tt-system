/**
 * TT-System Main App Module
 * \u30e1\u30a4\u30f3\u30aa\u30fc\u30b1\u30b9\u30c8\u30ec\u30fc\u30b7\u30e7\u30f3
 */
window.TT = window.TT || {};

TT.App = (function () {
  'use strict';

  const Data = TT.Data;
  const IO = TT.ImportExport;
  let retrySaveButton, restoreButton, backupButton;

  function init() {
    // --- \u30e2\u30b8\u30e5\u30fc\u30eb\u521d\u671f\u5316 ---
    TT.Timetable.init();
    TT.Database.init();
    TT.Settings.init();

    // --- \u30b9\u30d7\u30ea\u30c3\u30c8\u30da\u30a4\u30f3 ---
    initSplitPane();

    // --- Import\u30dc\u30bf\u30f3 ---
    document.getElementById('btn-import').addEventListener('click', openImportModal);
    document.getElementById('import-close').addEventListener('click', closeImportModal);
    document.getElementById('import-overlay').addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeImportModal();
    });

    // Database CSV Import
    const dbDropZone = document.getElementById('drop-zone-db');
    const dbFileInput = document.getElementById('file-input-db');
    setupDropZone(dbDropZone, dbFileInput, handleDatabaseFile);

    // TT CSV Import
    const ttDropZone = document.getElementById('drop-zone-tt');
    const ttFileInput = document.getElementById('file-input-tt');
    setupDropZone(ttDropZone, ttFileInput, handleTimetableFile);

    // JSON Import
    const jsonDropZone = document.getElementById('drop-zone-json');
    const jsonFileInput = document.getElementById('file-input-json');
    setupDropZone(jsonDropZone, jsonFileInput, handleJSONFile);

    // --- Export\u30dc\u30bf\u30f3 ---
    document.getElementById('btn-export').addEventListener('click', openExportModal);
    document.getElementById('export-close').addEventListener('click', closeExportModal);
    document.getElementById('export-overlay').addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeExportModal();
    });

    document.getElementById('btn-export-db').addEventListener('click', () => { IO.exportDatabaseCSV(); });
    document.getElementById('btn-export-tt').addEventListener('click', () => { IO.exportTimetableCSV(); });
    document.getElementById('btn-export-json').addEventListener('click', () => { IO.exportJSON(); });
    document.getElementById('btn-dl-template-db').addEventListener('click', () => { IO.downloadDatabaseTemplate(); });
    document.getElementById('btn-dl-template-tt').addEventListener('click', () => { IO.downloadTimetableTemplate(); });

    // --- Clear ---
    document.getElementById('btn-clear').addEventListener('click', () => {
      if (confirm('\u5168\u30c7\u30fc\u30bf\u3092\u30af\u30ea\u30a2\u3057\u307e\u3059\u304b\uff1f')) {
        Data.clearStorage();
      }
    });

    // --- \u30b9\u30c6\u30fc\u30bf\u30b9\u30d0\u30fc ---
    Data.on('stats-updated', updateStatusBar);
    Data.on('timetable-changed', updateStatusBar);
    Data.on('timetable-loaded', updateStatusBar);
    Data.on('database-loaded', updateStatusBar);
    Data.on('operation-error', message => {
      const el = document.getElementById('status-text');
      if (el) el.textContent = message;
      window.alert(message);
    });

    Data.on('save-status', updateStatusBar);
    Data.on('state-cleared', updateStatusBar);
    const status = document.getElementById('status-text');
    if (status) {
      const add = (label, fn) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.textContent = label;
        button.hidden = true;
        button.addEventListener('click', fn);
        status.parentElement.appendChild(button);
        return button;
      };
      retrySaveButton = add('保存再試行', () => Data.saveToStorage());
      restoreButton = add('保存済み状態を復元', () => {
        if (window.confirm('未保存の編集を破棄して、保存済み状態の復元を試みますか？')) {
          if (!Data.loadFromStorage()) window.alert('復元できませんでした。現在の状態は維持されています。');
        }
      });
      backupButton = add('JSON退避', () => IO.exportJSON());
    }
    window.addEventListener('beforeunload', e => {
      if (Data.saveStatus === 'unsaved' || Data.saveStatus === 'restore-error') {
        e.preventDefault();
        e.returnValue = '';
      }
    });

    // --- \u30ed\u30fc\u30ab\u30eb\u30b9\u30c8\u30ec\u30fc\u30b8\u304b\u3089\u5fa9\u5143 ---
    const loaded = Data.loadFromStorage();
    if (loaded) {
      Data.emit('timetable-loaded');
      Data.emit('database-loaded');
    }

    updateStatusBar();
  }

  // --- Split Pane ---
  function initSplitPane() {
    const divider = document.getElementById('split-divider');
    const paneLeft = document.getElementById('pane-left');
    let isDragging = false;

    divider.addEventListener('mousedown', (e) => {
      isDragging = true;
      divider.classList.add('active');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      e.preventDefault();
    });

    document.addEventListener('mousemove', (e) => {
      if (!isDragging) return;
      const container = document.getElementById('main-content');
      const rect = container.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const pct = Math.max(25, Math.min(75, (x / rect.width) * 100));
      paneLeft.style.width = pct + '%';
    });

    document.addEventListener('mouseup', () => {
      if (isDragging) {
        isDragging = false;
        divider.classList.remove('active');
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
      }
    });
  }

  // --- File Drop Zone \u30d8\u30eb\u30d1\u30fc ---
  function setupDropZone(zoneEl, inputEl, handler) {
    if (!zoneEl || !inputEl) return;

    zoneEl.addEventListener('click', () => inputEl.click());
    zoneEl.addEventListener('dragover', (e) => {
      e.preventDefault();
      zoneEl.classList.add('dragover');
    });
    zoneEl.addEventListener('dragleave', () => zoneEl.classList.remove('dragover'));
    zoneEl.addEventListener('drop', (e) => {
      e.preventDefault();
      zoneEl.classList.remove('dragover');
      const file = e.dataTransfer.files[0];
      if (file) handler(file, zoneEl);
    });
    inputEl.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (file) handler(file, zoneEl);
      inputEl.value = '';
    });
  }

  // --- Import Handlers ---
  async function handleDatabaseFile(file, zoneEl) {
    try {
      const result = await IO.importDatabaseCSV(file, summary => window.confirm(
        'DB取込: ' + summary.count + 'チーム（既存 ' + summary.retained + ' / 新規 ' + summary.added + ' / 更新 ' + summary.changed + '）。既存ID・配置を維持して反映しますか？'), true);
      showDropSuccess(zoneEl, result.count + ' teams loaded');
    } catch (err) {
      showDropError(zoneEl, 'Error: ' + err.message);
    }
  }

  async function handleTimetableFile(file, zoneEl) {
    if (Data.teams.length === 0) {
      showDropError(zoneEl, 'Import Database first');
      return;
    }
    try {
      const result = await IO.importTimetableCSV(file, summary => window.confirm(
        'TT取込: ' + summary.venueNames.join(' / ') + '、' + summary.slotCount + '枠、' +
        summary.placedCount + '配置、特殊枠（DB未一致）' + summary.specialCount +
        '件。\n未一致名: ' + (summary.specialNames.join(' / ') || 'なし') +
        '\n未一致名がチームの誤記ではないか確認し、現在のTTを置換しますか？'), true);
      showDropSuccess(zoneEl, result.slotCount + ' slots, ' + result.placedCount + ' placed');
    } catch (err) {
      showDropError(zoneEl, 'Error: ' + err.message);
    }
  }

  async function handleJSONFile(file, zoneEl) {
    try {
      const result = await IO.importJSON(file, summary => window.confirm(
        'JSON復元: ' + summary.teamCount + 'チーム、' + summary.slotCount + '時刻。現在の状態を置換しますか？'), true);
      showDropSuccess(zoneEl, result.teamCount + ' teams restored');
    } catch (err) {
      showDropError(zoneEl, 'Error: ' + err.message);
    }
  }

  function showDropSuccess(zoneEl, msg) {
    const p = zoneEl.querySelector('p');
    if (p) {
      p.textContent = '\u2705 ' + msg;
      p.style.color = 'var(--accent-teal)';
      setTimeout(() => { p.style.color = ''; }, 3000);
    }
  }

  function showDropError(zoneEl, msg) {
    const p = zoneEl.querySelector('p');
    if (p) {
      p.textContent = '\u274c ' + msg;
      p.style.color = 'var(--accent-red)';
      setTimeout(() => { p.style.color = ''; }, 3000);
    }
  }

  // --- Import/Export \u30e2\u30fc\u30c0\u30eb ---
  function openImportModal() {
    document.getElementById('import-overlay').classList.add('active');
  }
  function closeImportModal() {
    document.getElementById('import-overlay').classList.remove('active');
  }
  function openExportModal() {
    document.getElementById('export-overlay').classList.add('active');
  }
  function closeExportModal() {
    document.getElementById('export-overlay').classList.remove('active');
  }

  // --- \u30b9\u30c6\u30fc\u30bf\u30b9\u30d0\u30fc ---
  function updateStatusBar() {
    const stats = Data.getStats();
    const el = document.getElementById('status-text');
    if (el) {
      el.textContent =
        'Teams: ' + stats.totalTeams +
        ' | Placed: ' + stats.placedCount +
        ' | Waiting: ' + stats.waitingCount +
        ' | Warnings: ' + stats.violationCount + ' | ' + ({saved:'保存済み', unsaved:'未保存：保存失敗', 'restore-error':'復元失敗：元データ保護中', 'not-saved':'未保存'}[Data.saveStatus] || '');
    }

    const failed = Data.saveStatus === 'unsaved' || Data.saveStatus === 'restore-error';
    if (retrySaveButton) retrySaveButton.hidden = Data.saveStatus !== 'unsaved';
    if (restoreButton) restoreButton.hidden = !failed;
    if (backupButton) backupButton.hidden = !failed;
    const dot = document.getElementById('status-dot');
    if (dot) {
      dot.className = 'status-dot' + (stats.violationCount > 0 || failed ? ' warning' : '');
    }
  }

  // --- Start ---
  document.addEventListener('DOMContentLoaded', init);
})();

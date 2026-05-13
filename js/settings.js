/**
 * TT-System Settings Module
 * \u8a2d\u5b9a\u7ba1\u7406\uff08\u4f1a\u5834\u540d\u3001\u95be\u5024\u3001\u30bf\u30b0\u8868\u793a\uff09
 */
window.TT = window.TT || {};

TT.Settings = (function () {
  'use strict';

  const Data = TT.Data;

  function init() {
    // \u8a2d\u5b9a\u30e2\u30fc\u30c0\u30eb\u3092\u958b\u304f
    document.getElementById('btn-settings').addEventListener('click', openModal);
    document.getElementById('settings-close').addEventListener('click', closeModal);
    document.getElementById('settings-cancel').addEventListener('click', closeModal);
    document.getElementById('settings-save').addEventListener('click', saveSettings);

    // \u30e2\u30fc\u30c0\u30eb\u80cc\u666f\u30af\u30ea\u30c3\u30af\u3067\u9589\u3058\u308b
    document.getElementById('settings-overlay').addEventListener('click', (e) => {
      if (e.target === e.currentTarget) closeModal();
    });
  }

  function openModal() {
    const s = Data.settings;

    // \u4f1a\u5834\u540d
    document.getElementById('set-venue-0').value = s.venues[0] || '';
    document.getElementById('set-venue-1').value = s.venues[1] || '';
    document.getElementById('set-venue-2').value = s.venues[2] || '';

    // \u95be\u5024
    document.getElementById('set-threshold-12').value = s.thresholds['1>2'] || 60;
    document.getElementById('set-threshold-23').value = s.thresholds['2>3'] || 60;

    // \u30bf\u30b0\u8868\u793a
    document.getElementById('set-tag-block').checked = s.tagVisibility.block;
    document.getElementById('set-tag-region').checked = s.tagVisibility.region;
    document.getElementById('set-tag-members').checked = s.tagVisibility.members;
    document.getElementById('set-tag-judging').checked = s.tagVisibility.judging;
    document.getElementById('set-tag-parade').checked = s.tagVisibility.parade;
    document.getElementById('set-tag-note').checked = s.tagVisibility.note;
    document.getElementById('set-tag-remarks').checked = s.tagVisibility.remarks;

    document.getElementById('settings-overlay').classList.add('active');
  }

  function closeModal() {
    document.getElementById('settings-overlay').classList.remove('active');
  }

  function saveSettings() {
    const s = Data.settings;

    s.venues[0] = document.getElementById('set-venue-0').value.trim() || '\u30e1\u30a4\u30f3';
    s.venues[1] = document.getElementById('set-venue-1').value.trim() || '\u30b5\u30d6';
    s.venues[2] = document.getElementById('set-venue-2').value.trim() || '\u30d1\u30ec';

    s.thresholds['1>2'] = parseInt(document.getElementById('set-threshold-12').value, 10) || 60;
    s.thresholds['2>3'] = parseInt(document.getElementById('set-threshold-23').value, 10) || 60;

    s.tagVisibility.block = document.getElementById('set-tag-block').checked;
    s.tagVisibility.region = document.getElementById('set-tag-region').checked;
    s.tagVisibility.members = document.getElementById('set-tag-members').checked;
    s.tagVisibility.judging = document.getElementById('set-tag-judging').checked;
    s.tagVisibility.parade = document.getElementById('set-tag-parade').checked;
    s.tagVisibility.note = document.getElementById('set-tag-note').checked;
    s.tagVisibility.remarks = document.getElementById('set-tag-remarks').checked;

    Data.saveToStorage();
    closeModal();
    Data.emit('settings-changed');
  }

  return { init, openModal };
})();

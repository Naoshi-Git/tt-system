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
    document.getElementById('set-threshold-12').value = s.thresholds['1>2'] ?? 60;
    document.getElementById('set-threshold-23').value = s.thresholds['2>3'] ?? 60;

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
    const s = JSON.parse(JSON.stringify(Data.settings));
    try {
      s.venues[0] = document.getElementById('set-venue-0').value.trim() || 'メイン';
      s.venues[1] = document.getElementById('set-venue-1').value.trim() || 'サブ';
      s.venues[2] = document.getElementById('set-venue-2').value.trim() || 'パレ';
      for (const [key, id] of [['1>2','set-threshold-12'], ['2>3','set-threshold-23']]) {
        const raw = document.getElementById(id).value.trim();
        const n = raw === '' ? 60 : Number(raw);
        if (!Number.isSafeInteger(n) || n < 0) throw new Error('警告閾値は0以上の整数で指定してください。');
        s.thresholds[key] = n;
      }
      for (const key of ['block','region','members','judging','parade','note','remarks'])
        s.tagVisibility[key] = document.getElementById('set-tag-'+key).checked;
      Data.updateSettings(s);
      closeModal();
    } catch (error) {
      Data.emit('operation-error', '設定を保存できません：'+error.message);
    }
  }

  return { init, openModal };
})();

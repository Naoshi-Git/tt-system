/**
 * TT-System Database Panel Module
 * \u30c7\u30fc\u30bf\u30d9\u30fc\u30b9\u30c6\u30fc\u30d6\u30eb\u63cf\u753b + \u30ea\u30a2\u30eb\u30bf\u30a4\u30e0\u9023\u52d5
 */
window.TT = window.TT || {};

TT.Database = (function () {
  'use strict';

  const Data = TT.Data;
  let tableBodyEl, teamCountEl;
  let sortColumn = null;
  let sortAsc = true;
  let filterBlock = '';

  // --- \u521d\u671f\u5316 ---
  function init() {
    tableBodyEl = document.getElementById('db-table-body');
    teamCountEl = document.getElementById('db-team-count');

    // \u30a4\u30d9\u30f3\u30c8
    Data.on('timetable-loaded', render);
    Data.on('database-loaded', render);
    Data.on('timetable-changed', render);
    Data.on('settings-changed', render);
    Data.on('state-cleared', render);

    // \u30d5\u30a3\u30eb\u30bf\u30fc
    const filterEl = document.getElementById('db-filter-block');
    if (filterEl) {
      filterEl.addEventListener('change', (e) => {
        filterBlock = e.target.value;
        render();
      });
    }

    // \u30bd\u30fc\u30c8\u30d8\u30c3\u30c0\u30fc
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

  // --- \u30c6\u30fc\u30d6\u30eb\u63cf\u753b ---
  function render() {
    if (!tableBodyEl) return;

    const venues = Data.settings.venues;
    const thresholds = Data.settings.thresholds;
    const violations = Data.getThresholdViolations();
    const violationMap = {};
    violations.forEach(v => { violationMap[v.teamId] = v; });

    // \u30d8\u30c3\u30c0\u30fc\u306e\u4f1a\u5834\u540d\u66f4\u65b0
    const venueHeaders = document.querySelectorAll('.db-venue-header');
    venueHeaders.forEach((el, i) => {
      if (venues[i]) el.textContent = venues[i];
    });

    // \u30c1\u30fc\u30e0\u4e00\u89a7\u306e\u53d6\u5f97\u3068\u30d5\u30a3\u30eb\u30bf\u30ea\u30f3\u30b0
    let teams = [...Data.teams];

    if (filterBlock) {
      teams = teams.filter(t => t.block === filterBlock);
    }

    // \u30bd\u30fc\u30c8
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

    // \u30ab\u30a6\u30f3\u30c8\u66f4\u65b0
    if (teamCountEl) teamCountEl.textContent = teams.length;

    // \u30d5\u30a3\u30eb\u30bf\u30fc\u30bb\u30ec\u30af\u30c8\u66f4\u65b0
    updateFilterOptions();

    // \u30c6\u30fc\u30d6\u30eb\u30dc\u30c7\u30a3
    tableBodyEl.innerHTML = '';

    teams.forEach(team => {
      const tr = document.createElement('tr');
      const v = violationMap[team.id] || {};

      // \u30c1\u30fc\u30e0\u540d
      tr.innerHTML = '<td class="cell-team-name" title="' + escapeAttr(team.name) + '">' + escapeHTML(team.name) + '</td>';

      // \u30d6\u30ed\u30c3\u30af
      tr.innerHTML += '<td><span class="tag ' + getBlockClass(team.block) + '">' + escapeHTML(team.block || '-') + '</span></td>';

      // \u5730\u57df
      const regionNum = team.region ? team.region.charAt(0) : '';
      const regionLabel = team.region ? (team.region.split('.')[1] || team.region) : '-';
      tr.innerHTML += '<td><span class="tag tag-region-' + regionNum + '">' + escapeHTML(regionLabel) + '</span></td>';

      // \u4eba\u6570
      tr.innerHTML += '<td style="text-align:right;">' + (team.memberCount || '-') + '</td>';

      // \u5404\u4f1a\u5834\u306e\u51fa\u6f14\u6642\u9593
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

      // TT\u914d\u616e\u9805\u76ee
      const noteHtml = team.note
        ? '<span style="color:var(--accent-gold);" title="' + escapeAttr(team.note) + '">\u{1f4dd}</span>'
        : '';
      tr.innerHTML += '<td>' + noteHtml + '</td>';

      tableBodyEl.appendChild(tr);
    });
  }

  // --- \u30d5\u30a3\u30eb\u30bf\u30fc\u30aa\u30d7\u30b7\u30e7\u30f3\u66f4\u65b0 ---
  function updateFilterOptions() {
    const filterEl = document.getElementById('db-filter-block');
    if (!filterEl) return;

    const blocks = new Set(Data.teams.map(t => t.block).filter(Boolean));
    const currentVal = filterEl.value;

    // \u65e2\u5b58\u30aa\u30d7\u30b7\u30e7\u30f3\u3092\u4fdd\u6301\u3057\u3064\u3064\u66f4\u65b0
    filterEl.innerHTML = '<option value="">\u5168\u30d6\u30ed\u30c3\u30af</option>';
    [...blocks].sort().forEach(b => {
      const opt = document.createElement('option');
      opt.value = b;
      opt.textContent = '\u30d6\u30ed\u30c3\u30af ' + b;
      filterEl.appendChild(opt);
    });
    filterEl.value = currentVal;
  }

  // --- \u30bd\u30fc\u30c8\u5024\u53d6\u5f97 ---
  function getSortValue(team, col) {
    switch (col) {
      case 'name': return team.name;
      case 'block': return team.block;
      case 'region': return team.region;
      case 'members': return team.memberCount || 0;
      case 'venue0': return Data.timeToMinutes(team.slots[0]) || 9999;
      case 'venue1': return Data.timeToMinutes(team.slots[1]) || 9999;
      case 'venue2': return Data.timeToMinutes(team.slots[2]) || 9999;
      case '1>2': return team.intervals['1>2'] || 9999;
      case '2>3': return team.intervals['2>3'] || 9999;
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

  // --- Public API ---
  return { init, render };
})();

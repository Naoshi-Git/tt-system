/**
 * TT-System Timetable Module
 * TT\u30b0\u30ea\u30c3\u30c9\u63cf\u753b + Drag & Drop + \u8907\u6570\u9078\u629e\u30fb\u8907\u6570\u79fb\u52d5
 */
window.TT = window.TT || {};

TT.Timetable = (function () {
  'use strict';

  const Data = TT.Data;
  let containerEl;
  let dragState = null;

  // --- \u8907\u6570\u9078\u629e\u72b6\u614b ---
  let selection = {
    cells: [],       // [{time, venueIdx}] TT\u4e0a\u306e\u9078\u629e\u30bb\u30eb
    waitingIds: [],  // [teamId] \u5f85\u6a5f\u30a8\u30ea\u30a2\u306e\u9078\u629e\u30ab\u30fc\u30c9
    venueIdx: null,  // \u9078\u629e\u4e2d\u306e\u4f1a\u5834
    source: null     // 'tt' | 'waiting'
  };

  function clearSelection() {
    selection = { cells: [], waitingIds: [], venueIdx: null, source: null };
    updateSelectionVisuals();
  }

  // --- \u521d\u671f\u5316 ---
  function init() {
    containerEl = document.getElementById('tt-grid-body');

    Data.on('timetable-loaded', () => { clearSelection(); render(); });
    Data.on('database-loaded', () => { clearSelection(); render(); });
    Data.on('timetable-changed', render);
    Data.on('settings-changed', render);
    Data.on('state-cleared', () => { clearSelection(); render(); });

    // Esc\u3067\u9078\u629e\u89e3\u9664
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') clearSelection();
    });

    initWaitingResize();
    render();
  }

  // --- \u30b0\u30ea\u30c3\u30c9\u63cf\u753b ---
  function render() {
    if (!containerEl) return;
    const venues = Data.settings.venues;
    const slots = Data.generateTimeSlots();

    const headerRow = document.getElementById('tt-header-row');
    if (headerRow) {
      headerRow.innerHTML = '<div class="tt-header-cell" style="position:sticky;left:0;z-index:6;">\u6642\u9593</div>';
      venues.forEach(v => { headerRow.innerHTML += '<div class="tt-header-cell">' + escapeHTML(v) + '</div>'; });
    }

    const grid = document.getElementById('tt-grid');
    if (grid) grid.style.gridTemplateColumns = 'var(--tt-time-col-w) ' + venues.map(() => '1fr').join(' ');

    containerEl.innerHTML = '';

    slots.forEach(time => {
      const mins = Data.timeToMinutes(time);
      const isHour = mins % 60 === 0;

      const timeCell = document.createElement('div');
      timeCell.className = 'tt-time-cell' + (isHour ? ' hour-mark' : '');
      timeCell.textContent = time;
      containerEl.appendChild(timeCell);

      venues.forEach((_, vi) => {
        const cell = document.createElement('div');
        cell.className = 'tt-cell' + (isHour ? ' hour-mark' : '');
        cell.dataset.time = time;
        cell.dataset.venue = vi;
        cell.addEventListener('dragover', onCellDragOver);
        cell.addEventListener('dragleave', onCellDragLeave);
        cell.addEventListener('drop', onCellDrop);

        const content = Data.getCard(time, vi);
        if (content) cell.appendChild(buildCard(content, time, vi));

        containerEl.appendChild(cell);
      });
    });

    renderWaitingArea();
    updateSelectionVisuals();
    Data.emit('stats-updated');
  }

  // --- \u30ab\u30fc\u30c9\u69cb\u7bc9 ---
  function buildCard(content, time, venueIdx) {
    const card = document.createElement('div');
    card.className = 'team-card';
    card.draggable = true;

    if (Data.isTeamCard(content)) {
      const team = Data.getTeamById(content);
      if (!team) return card;
      card.dataset.teamId = team.id;
      card.dataset.source = 'tt';
      card.dataset.time = time;
      card.dataset.venue = venueIdx;

      const violations = Data.getThresholdViolations();
      if (violations.find(v => v.teamId === team.id)) card.classList.add('warning');

      const nameEl = document.createElement('div');
      nameEl.className = 'card-name';
      nameEl.textContent = team.name;
      nameEl.title = team.name;
      card.appendChild(nameEl);

      const tagsEl = document.createElement('div');
      tagsEl.className = 'card-tags';
      const vis = Data.settings.tagVisibility;
      if (vis.block && team.block) tagsEl.appendChild(buildTag(team.block, getBlockClass(team.block)));
      if (vis.region && team.region) {
        const rn = team.region.charAt(0);
        tagsEl.appendChild(buildTag(team.region.split('.')[1] || team.region, 'tag-region-' + rn));
      }
      if (vis.members && team.memberCount) tagsEl.appendChild(buildTag(team.memberCount + '\u4eba', 'tag-members'));
      if (vis.judging && team.mainJudging) {
        tagsEl.insertAdjacentHTML('beforeend', Data.buildDynamicTag(team.mainJudging));
      }
      if (vis.parade && team.parade) {
        tagsEl.insertAdjacentHTML('beforeend', Data.buildDynamicTag(team.parade));
      }
      if (tagsEl.children.length > 0) card.appendChild(tagsEl);

      if (vis.note && team.note) {
        const noteEl = document.createElement('div');
        noteEl.className = 'card-note';
        noteEl.textContent = '\u{1f4dd} ' + team.note;
        noteEl.title = team.note;
        card.appendChild(noteEl);
      }
      if (vis.remarks && team.remarks) {
        const remEl = document.createElement('div');
        remEl.className = 'card-note';
        remEl.style.color = 'var(--text-secondary)';
        remEl.textContent = '\u5099\u8003: ' + team.remarks;
        remEl.title = team.remarks;
        card.appendChild(remEl);
      }
    } else {
      card.classList.add('special');
      card.dataset.source = 'tt';
      card.dataset.time = time;
      card.dataset.venue = venueIdx;
      card.dataset.specialName = content;
      card.textContent = content.startsWith('special:') ? content.substring(8) : content;
    }

    card.addEventListener('dragstart', onCardDragStart);
    card.addEventListener('dragend', onCardDragEnd);
    card.addEventListener('click', onCardClick);
    return card;
  }

  function buildTag(text, cls) {
    const t = document.createElement('span');
    t.className = 'tag ' + cls;
    t.textContent = text;
    return t;
  }

  function getBlockClass(b) {
    return { 'A': 'tag-block-A', 'B': 'tag-block-B', 'C': 'tag-block-C', 'D': 'tag-block-D' }[b] || 'tag-block-none';
  }

  // --- \u5f85\u6a5f\u30a8\u30ea\u30a2\u63cf\u753b ---
  function renderWaitingArea() {
    const venues = Data.settings.venues;
    let total = 0;
    venues.forEach((vn, vi) => {
      const el = document.getElementById('waiting-content-' + vi);
      const lbl = document.getElementById('waiting-venue-label-' + vi);
      if (!el) return;
      const items = Data.waitingArea[vi] || [];
      total += items.length;
      if (lbl) lbl.textContent = vn + ' (' + items.length + ')';
      el.innerHTML = '';
      items.forEach(teamId => {
        const team = Data.getTeamById(teamId);
        if (!team) return;
        const card = document.createElement('div');
        card.className = 'team-card';
        card.draggable = true;
        card.dataset.teamId = teamId;
        card.dataset.source = 'waiting';
        card.dataset.venue = vi;
        const nm = document.createElement('div');
        nm.className = 'card-name'; nm.textContent = team.name; nm.title = team.name;
        card.appendChild(nm);
        const tg = document.createElement('div');
        tg.className = 'card-tags';
        const vis = Data.settings.tagVisibility;
        if (vis.block && team.block) tg.appendChild(buildTag(team.block, getBlockClass(team.block)));
        if (vis.members && team.memberCount) tg.appendChild(buildTag(team.memberCount + '\u4eba', 'tag-members'));
        if (vis.judging && team.mainJudging) tg.insertAdjacentHTML('beforeend', Data.buildDynamicTag(team.mainJudging));
        if (vis.parade && team.parade) tg.insertAdjacentHTML('beforeend', Data.buildDynamicTag(team.parade));
        if (tg.children.length > 0) card.appendChild(tg);
        
        if (vis.note && team.note) {
          const noteEl = document.createElement('div');
          noteEl.className = 'card-note';
          noteEl.textContent = '\u{1f4dd} ' + team.note;
          card.appendChild(noteEl);
        }
        if (vis.remarks && team.remarks) {
          const remEl = document.createElement('div');
          remEl.className = 'card-note';
          remEl.style.color = 'var(--text-secondary)';
          remEl.textContent = '\u5099\u8003: ' + team.remarks;
          card.appendChild(remEl);
        }
        card.addEventListener('dragstart', onCardDragStart);
        card.addEventListener('dragend', onCardDragEnd);
        card.addEventListener('click', onCardClick);
        el.appendChild(card);
      });
      el.addEventListener('dragover', onWaitingDragOver);
      el.addEventListener('dragleave', onWaitingDragLeave);
      el.addEventListener('drop', onWaitingDrop);
    });
    const badge = document.getElementById('waiting-badge');
    if (badge) badge.textContent = total;
  }

  // --- \u9078\u629e\u64cd\u4f5c (Ctrl+Click) ---
  function onCardClick(e) {
    if (!e.ctrlKey && !e.metaKey) {
      clearSelection();
      return;
    }
    e.preventDefault();
    e.stopPropagation();

    const card = e.currentTarget;
    const vi = parseInt(card.dataset.venue, 10);
    const src = card.dataset.source;

    // \u7570\u306a\u308b\u4f1a\u5834\u307e\u305f\u306f\u30bd\u30fc\u30b9\u304c\u5909\u308f\u3063\u305f\u3089\u30ea\u30bb\u30c3\u30c8
    if (selection.venueIdx !== null && (selection.venueIdx !== vi || selection.source !== src)) {
      clearSelection();
    }
    selection.venueIdx = vi;
    selection.source = src;

    if (src === 'tt') {
      const time = card.dataset.time;
      const idx = selection.cells.findIndex(s => s.time === time && s.venueIdx === vi);
      if (idx >= 0) {
        selection.cells.splice(idx, 1);
      } else {
        selection.cells.push({ time, venueIdx: vi });
      }
      selection.cells.sort((a, b) => Data.timeToMinutes(a.time) - Data.timeToMinutes(b.time));
    } else if (src === 'waiting') {
      const tid = card.dataset.teamId;
      const idx = selection.waitingIds.indexOf(tid);
      if (idx >= 0) selection.waitingIds.splice(idx, 1);
      else selection.waitingIds.push(tid);
    }

    updateSelectionVisuals();
  }

  function updateSelectionVisuals() {
    // TT\u30ab\u30fc\u30c9
    document.querySelectorAll('.tt-cell .team-card').forEach(card => {
      const t = card.dataset.time;
      const v = parseInt(card.dataset.venue, 10);
      const isSel = selection.source === 'tt' &&
        selection.cells.some(s => s.time === t && s.venueIdx === v);
      card.classList.toggle('selected', isSel);
    });
    // \u5f85\u6a5f\u30a8\u30ea\u30a2
    document.querySelectorAll('.waiting-venue-content .team-card').forEach(card => {
      const isSel = selection.source === 'waiting' &&
        selection.waitingIds.includes(card.dataset.teamId);
      card.classList.toggle('selected', isSel);
    });
  }

  // --- \u8907\u6570\u79fb\u52d5\u8a08\u7b97 ---
  function calcMultiTargets(draggedTime, dropTime) {
    const slots = Data.generateTimeSlots();
    const from = slots.indexOf(draggedTime), to = slots.indexOf(dropTime);
    if (from < 0 || to < 0) return null;
    const offset = to - from;
    const targets = [];
    for (const cell of selection.cells) {
      const index = slots.indexOf(cell.time);
      const target = index + offset;
      if (index < 0 || target < 0 || target >= slots.length) return null;
      targets.push({ fromTime: cell.time, toTime: slots[target] });
    }
    return targets;
  }

  function canMultiMove(targets, venueIdx) {
    if (!targets) return false;
    const selTimes = new Set(selection.cells.map(c => c.time));
    for (const t of targets) {
      const content = Data.getCard(t.toTime, venueIdx);
      if (content && !selTimes.has(t.toTime)) return false;
    }
    return true;
  }

  function calcWaitingTargets(dropTime, venueIdx) {
    const slots = Data.generateTimeSlots();
    const start = slots.indexOf(dropTime);
    if (start < 0 || start + selection.waitingIds.length > slots.length) return null;
    const times = slots.slice(start, start + selection.waitingIds.length);
    if (times.some(t => Data.getCard(t, venueIdx))) return null;
    return times;
  }

  // --- Drag & Drop ---
  function onCardDragStart(e) {
    const card = e.currentTarget;
    const vi = parseInt(card.dataset.venue, 10);
    const src = card.dataset.source;

    // \u9078\u629e\u4e2d\u306e\u30ab\u30fc\u30c9\u3092\u30c9\u30e9\u30c3\u30b0 -> \u8907\u6570\u79fb\u52d5
    const isSelected = src === 'tt'
      ? selection.cells.some(s => s.time === card.dataset.time && s.venueIdx === vi)
      : selection.waitingIds.includes(card.dataset.teamId);

    // Keep existing selection until an actual move succeeds. An unselected card
    // is still a single-card drag, even while another selection remains visible.
    const selectedDrag = isSelected && selection.venueIdx === vi && selection.source === src;
    card.classList.add('dragging');
    const isMulti = selectedDrag && ((src === 'tt' && selection.cells.length > 1) ||
                    (src === 'waiting' && selection.waitingIds.length > 1));

    if (src === 'waiting') {
      dragState = {
        type: 'team', id: card.dataset.teamId,
        fromWaiting: true, venueIdx: vi, multi: isMulti
      };
    } else if (card.dataset.teamId) {
      dragState = {
        type: 'team', id: card.dataset.teamId,
        fromTime: card.dataset.time, fromVi: vi,
        fromWaiting: false, venueIdx: vi, multi: isMulti
      };
    } else if (card.dataset.specialName) {
      dragState = {
        type: 'special', id: card.dataset.specialName,
        fromTime: card.dataset.time, fromVi: vi,
        fromWaiting: false, venueIdx: vi, multi: false
      };
    }

    e.dataTransfer.effectAllowed = 'move';
    e.dataTransfer.setData('text/plain', '');
  }

  function onCardDragEnd(e) {
    e.currentTarget.classList.remove('dragging');
    dragState = null;
    document.querySelectorAll('.drop-target,.drop-blocked').forEach(el => {
      el.classList.remove('drop-target', 'drop-blocked');
    });
  }

  function onCellDragOver(e) {
    if (!dragState) return;
    const toVi = parseInt(e.currentTarget.dataset.venue, 10);
    if (dragState.venueIdx !== toVi) {
      e.currentTarget.classList.add('drop-blocked');
      e.dataTransfer.dropEffect = 'none';
      return;
    }

    // \u8907\u6570\u79fb\u52d5\u6642\u306e\u6709\u52b9\u6027\u30c1\u30a7\u30c3\u30af
    if (dragState.multi && selection.source === 'tt') {
      const targets = calcMultiTargets(dragState.fromTime, e.currentTarget.dataset.time);
      if (!canMultiMove(targets, toVi)) {
        e.currentTarget.classList.add('drop-blocked');
        e.dataTransfer.dropEffect = 'none';
        return;
      }
    }

    if (dragState.multi && selection.source === 'waiting') {
      const targets = calcWaitingTargets(e.currentTarget.dataset.time, toVi);
      if (!targets) {
        e.currentTarget.classList.add('drop-blocked');
        e.dataTransfer.dropEffect = 'none';
        return;
      }
    }

    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    e.currentTarget.classList.remove('drop-blocked');
    e.currentTarget.classList.add('drop-target');
  }

  function onCellDragLeave(e) {
    e.currentTarget.classList.remove('drop-target', 'drop-blocked');
  }

  function onCellDrop(e) {
    e.preventDefault();
    e.currentTarget.classList.remove('drop-target', 'drop-blocked');
    if (!dragState) return;

    const toTime = e.currentTarget.dataset.time;
    const toVi = parseInt(e.currentTarget.dataset.venue, 10);
    if (dragState.venueIdx !== toVi) return;

    // --- \u8907\u6570\u79fb\u52d5: TT -> TT ---
    if (dragState.multi && selection.source === 'tt' && !dragState.fromWaiting) {
      const targets = calcMultiTargets(dragState.fromTime, toTime);
      if (canMultiMove(targets, toVi)) {
        if (!Data.moveMultipleCards(targets, toVi)) { dragState = null; return; }
        // \u9078\u629e\u3092\u65b0\u4f4d\u7f6e\u306b\u66f4\u65b0
        selection.cells = targets.map(t => ({ time: t.toTime, venueIdx: toVi }));
        updateSelectionVisuals();
        Data.saveToStorage();
      }
      dragState = null;
      return;
    }

    // --- \u8907\u6570\u79fb\u52d5: Waiting -> TT ---
    if (dragState.multi && selection.source === 'waiting' && dragState.fromWaiting) {
      const targetTimes = calcWaitingTargets(toTime, toVi);
      if (targetTimes) {
        if (!Data.moveMultipleFromWaiting(selection.waitingIds, targetTimes, toVi)) { dragState = null; return; }
        clearSelection();
        Data.saveToStorage();
      }
      dragState = null;
      return;
    }

    // --- \u5358\u4e00\u79fb\u52d5 ---
    const drag = dragState;
    dragState = null;
    if (!drag.fromWaiting && drag.fromTime === toTime && drag.fromVi === toVi) return;
    const moved = drag.fromWaiting
      ? Data.moveFromWaiting(drag.id, toTime, toVi)
      : Data.moveCard(drag.fromTime, drag.fromVi, toTime, toVi);
    if (moved) {
      clearSelection();
      Data.saveToStorage();
    }
  }

  function onWaitingDragOver(e) {
    if (!dragState) return;
    const targetVi = parseInt(e.currentTarget.dataset.venue, 10);
    if (dragState.venueIdx !== targetVi) { e.dataTransfer.dropEffect = 'none'; return; }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'move';
    e.currentTarget.classList.add('drop-target');
  }

  function onWaitingDragLeave(e) { e.currentTarget.classList.remove('drop-target'); }

  function onWaitingDrop(e) {
    e.preventDefault();
    e.currentTarget.classList.remove('drop-target');
    if (!dragState) return;
    const targetVi = parseInt(e.currentTarget.dataset.venue, 10);
    if (dragState.venueIdx !== targetVi) return;

    // \u8907\u6570: TT -> Waiting
    if (dragState.multi && selection.source === 'tt' && !dragState.fromWaiting) {
      const times = selection.cells.map(c => c.time);
      if (!Data.moveMultipleToWaiting(times, targetVi)) { dragState = null; return; }
      clearSelection();
      Data.saveToStorage();
      dragState = null;
      return;
    }

    // \u5358\u4e00: TT -> Waiting
    if (!dragState.fromWaiting && dragState.type === 'team') {
      if (!Data.moveToWaiting(dragState.fromTime, dragState.fromVi)) { dragState = null; return; }
      clearSelection();
      Data.saveToStorage();
    }
    dragState = null;
  }

  // --- \u30ea\u30b5\u30a4\u30ba ---
  function initWaitingResize() {
    const handle = document.getElementById('waiting-resize');
    const area = document.getElementById('waiting-area');
    if (!handle || !area) return;
    let resizing = false, startY = 0, startH = 0;
    handle.addEventListener('mousedown', (e) => {
      resizing = true; startY = e.clientY; startH = area.offsetHeight;
      document.body.style.cursor = 'row-resize';
      document.body.style.userSelect = 'none';
      e.preventDefault();
    });
    document.addEventListener('mousemove', (e) => {
      if (!resizing) return;
      area.style.height = Math.max(60, Math.min(500, startH + startY - e.clientY)) + 'px';
    });
    document.addEventListener('mouseup', () => {
      if (resizing) { resizing = false; document.body.style.cursor = ''; document.body.style.userSelect = ''; }
    });
  }

  function escapeHTML(s) { const d = document.createElement('div'); d.textContent = s; return d.innerHTML; }

  return { init, render, clearSelection };
})();

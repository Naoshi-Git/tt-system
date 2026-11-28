/**
 * TT-System Data Module
 * 状態管理・データモデル・計算エンジン
 */
window.TT = window.TT || {};

TT.Data = (function () {
  'use strict';

  // --- イベントバス ---
  const _listeners = {};

  function on(event, fn) {
    (_listeners[event] = _listeners[event] || []).push(fn);
  }

  function emit(event, payload) {
    (_listeners[event] || []).forEach(fn => fn(payload));
  }

  // --- デフォルト設定 ---
  const DEFAULT_SETTINGS = {
    venues: ['\u30e1\u30a4\u30f3', '\u30b5\u30d6', '\u30d1\u30ec'],
    slotDuration: 5,
    startTime: '9:00',
    endTime: '22:00',
    thresholds: { '1>2': 60, '2>3': 60 },
    tagVisibility: {
      block: true,
      region: true,
      members: true,
      judging: false,
      parade: false,
      note: true,
      remarks: false
    }
  };

  // --- アプリケーション状態 ---
  let state = {
    settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
    teams: [],
    timetable: {},      // { "9:00": { 0: "team_id"|"特殊名", 1: null, 2: null } }
    waitingArea: {},     // { venueIdx: [teamId, ...] } 会場別待機エリア
    specialEvents: []    // 特殊イベント名のリスト
  };

  // --- ユーティリティ: 時間操作 ---

  /** "H:MM" or "HH:MM" を分に変換 */
  function timeToMinutes(timeStr) {
    if (typeof timeStr !== 'string') return null;
    const m = /^(\d{1,2}):(\d{2})$/.exec(timeStr.trim());
    if (!m || Number(m[1]) > 24 || Number(m[2]) > 59 || (Number(m[1]) === 24 && Number(m[2]) !== 0)) return null;
    return Number(m[1]) * 60 + Number(m[2]);
  }

  /** 分を "H:MM" に変換 */
  function minutesToTime(mins) {
    if (mins == null) return '-';
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return h + ':' + String(m).padStart(2, '0');
  }

  /** 2つの時間文字列の差分（分）を計算 */
  function timeDiffMinutes(t1, t2) {
    const m1 = timeToMinutes(t1);
    const m2 = timeToMinutes(t2);
    if (m1 == null || m2 == null) return null;
    return Math.abs(m2 - m1);
  }

  /** 文字列から動的にタグHTMLを生成 */
  function buildDynamicTag(text) {
    if (!text || text === '-') return '-';
    // escape HTML
    const d = document.createElement('div');
    d.textContent = text;
    const escaped = d.innerHTML;

    const hash = Array.from(text).reduce((acc, char) => acc + char.charCodeAt(0), 0);
    const hue = hash % 360;
    const saturation = 60 + (hash % 20);
    const lightness = 40 + (hash % 10);
    const style = `background-color: hsla(${hue}, ${saturation}%, ${lightness}%, 0.15); color: hsl(${hue}, ${saturation}%, ${lightness + 20}%); border: 1px solid hsla(${hue}, ${saturation}%, ${lightness}%, 0.3);`;
    
    return `<span class="tag" style="${style}">${escaped}</span>`;
  }


  // --- タイムスロット生成 ---
  function generateTimeSlots() {
    const start = timeToMinutes(state.settings.startTime);
    const end = timeToMinutes(state.settings.endTime);
    const step = state.settings.slotDuration;
    const slots = [];
    if (start == null || end == null || start > end || !Number.isInteger(step) || step <= 0) return slots;
    for (let m = start; m <= end; m += step) {
      slots.push(minutesToTime(m));
    }
    // An irregular legacy schedule defines its own slot sequence; do not insert phantom rows.
    const imported = Object.keys(state.timetable).filter(t => {
      const m = timeToMinutes(t); return m !== null && m >= start && m <= end;
    }).sort((a,b) => timeToMinutes(a)-timeToMinutes(b));
    return imported.some(t => !slots.includes(t)) ? imported : slots;
  }

  // --- チーム管理 ---
  let _teamIdCounter = 0;

  function parseMemberCount(value) {
    if (value == null || (typeof value === 'string' && !value.trim())) return 0;
    if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value.trim())))
      throw new Error('Invalid member count');
    const n = Number(value);
    if (!Number.isSafeInteger(n) || n < 0) throw new Error('Invalid member count');
    return n;
  }

  function createTeam(data) {
    const memberCount = parseMemberCount(data.memberCount);
    _teamIdCounter++;
    return {
      id: 'team_' + _teamIdCounter,
      name: data.name || '',
      block: data.block || '',
      region: data.region || '',
      mainJudging: data.mainJudging || '',
      parade: data.parade || '',
      sub: data.sub || '',
      memberCount,
      note: data.note || '',
      remarks: data.remarks || '',
      // 以下はTTから計算される
      slots: {},    // { venueIndex: timeString }
      intervals: {} // { "1>2": minutes, "2>3": minutes }
    };
  }

  function getTeamById(id) {
    return state.teams.find(t => t.id === id) || null;
  }

  function getTeamByName(name) {
    if (!name) return null;
    return state.teams.find(t => t.name === name) || null;
  }

  /** チームが指定会場に参加するかどうか */
  function getVenueParticipation(team, venueIdx) {
    if (venueIdx === 0) return true; // メイン: 全チーム
    if (venueIdx === 1) { // サブ
      const value = (team.sub || '').trim();
      return !value || /^(?:参加|参加する)(?:[【（(].*[】）)])?$/.test(value);
    }
    if (venueIdx === 2) { // パレ
      const value = (team.parade || '').trim();
      return /^(?:参加|参加する)(?:[【（(].*[】）)])?$/.test(value);
    }
    return true;
  }

  // --- タイムテーブル操作 ---

  /** TTにカードを配置 */
  function placeCard(time, venueIdx, content) {
    if (!state.timetable[time]) {
      state.timetable[time] = {};
    }
    state.timetable[time][venueIdx] = content;
  }

  /** TTからカードを除去 */
  function removeCard(time, venueIdx) {
    if (state.timetable[time]) {
      state.timetable[time][venueIdx] = null;
    }
  }

  /** TTの特定セルの内容を取得 */
  function getCard(time, venueIdx) {
    if (!state.timetable[time]) return null;
    return state.timetable[time][venueIdx] || null;
  }

  /** カードがチームかどうか */
  function isTeamCard(content) {
    return typeof content === 'string' && content.startsWith('team_');
  }

  /** チームIDからTT上の位置を検索 */
  function findTeamPosition(teamId) {
    for (const time of Object.keys(state.timetable)) {
      const row = state.timetable[time];
      for (const vi of Object.keys(row)) {
        if (row[vi] === teamId) {
          return { time, venueIdx: parseInt(vi, 10) };
        }
      }
    }
    return null;
  }

  /** 特殊イベント名からTT上の位置(複数可)を検索 */
  function findSpecialPositions(name) {
    const positions = [];
    for (const time of Object.keys(state.timetable)) {
      const row = state.timetable[time];
      for (const vi of Object.keys(row)) {
        if (row[vi] === name && !isTeamCard(name)) {
          positions.push({ time, venueIdx: parseInt(vi, 10) });
        }
      }
    }
    return positions;
  }

  /** 2つのセルの内容を入れ替え */
  function swapCards(time1, vi1, time2, vi2) {
    const card1 = getCard(time1, vi1);
    const card2 = getCard(time2, vi2);
    placeCard(time1, vi1, card2);
    placeCard(time2, vi2, card1);
  }

  function validSlot(time, venueIdx) {
    return Number.isInteger(venueIdx) && venueIdx >= 0 && venueIdx < state.settings.venues.length &&
      generateTimeSlots().includes(time);
  }

  function rejectMove(message) {
    emit('operation-error', message);
    return false;
  }

  /** カードを移動（元の場所をクリアして新しい場所に配置） */
  function moveCard(fromTime, fromVi, toTime, toVi) {
    if (fromVi !== toVi || !validSlot(fromTime, fromVi) || !validSlot(toTime, toVi)) return rejectMove('Invalid move');
    if (fromTime === toTime) return true;
    const existing = getCard(toTime, toVi);
    const moving = getCard(fromTime, fromVi);
    if (!moving) return rejectMove('Source slot is empty');

    if (existing) {
      // 入れ替え
      swapCards(fromTime, fromVi, toTime, toVi);
    } else {
      // 単純移動
      placeCard(toTime, toVi, moving);
      removeCard(fromTime, fromVi);
    }
    recalcAllTeams();
    emit('timetable-changed');
    return true;
  }

  /** 待機エリアからTTへ移動（同一会場のみ） */
  function moveFromWaiting(teamId, toTime, toVi) {
    if (!validSlot(toTime, toVi) || !getTeamById(teamId) || !getVenueParticipation(getTeamById(teamId), toVi) || !(state.waitingArea[toVi] || []).includes(teamId))
      return rejectMove('Invalid waiting team or destination');
    const existing = getCard(toTime, toVi);
    if (existing && !isTeamCard(existing)) return rejectMove('Special event cannot be overwritten');
    if (existing) {
      // 入れ替え：既存を同一会場のwaitingへ
      if (isTeamCard(existing)) {
        if (!state.waitingArea[toVi]) state.waitingArea[toVi] = [];
        if (!state.waitingArea[toVi].includes(existing)) state.waitingArea[toVi].push(existing);
      }
    }
    // 同一会場のwaitingから除去
    if (state.waitingArea[toVi]) {
      state.waitingArea[toVi] = state.waitingArea[toVi].filter(id => id !== teamId);
    }
    placeCard(toTime, toVi, teamId);
    recalcAllTeams();
    emit('timetable-changed');
    return true;
  }

  /** TTから待機エリアへ移動（同一会場の待機エリアへ） */
  function moveToWaiting(time, venueIdx) {
    const content = getCard(time, venueIdx);
    if (!validSlot(time, venueIdx) || !isTeamCard(content) || !getTeamById(content) || !getVenueParticipation(getTeamById(content), venueIdx)) return rejectMove('Invalid waiting move');
    if (content && isTeamCard(content)) {
      if (!state.waitingArea[venueIdx]) state.waitingArea[venueIdx] = [];
      if (!state.waitingArea[venueIdx].includes(content)) state.waitingArea[venueIdx].push(content);
      removeCard(time, venueIdx);
      recalcAllTeams();
      emit('timetable-changed');
      return true;
    }
    return false;
  }

  /** 特殊イベントをTT内で移動（同一会場のみ） */
  function moveSpecial(fromTime, fromVi, toTime, toVi) {
    if (fromVi !== toVi) return rejectMove('Invalid move'); // 会場間移動禁止
    return moveCard(fromTime, fromVi, toTime, toVi);
  }

  /** 複数カードを一括移動（同一会場内のみ） */
  function moveMultipleCards(moves, venueIdx) {
    // moves = [{ fromTime, toTime }]
    // 1. Collect all content
    const contents = moves.map(m => ({
      from: m.fromTime,
      to: m.toTime,
      content: getCard(m.fromTime, venueIdx)
    }));
    const sources = new Set(contents.map(c => c.from));
    const targets = new Set(contents.map(c => c.to));
    if (!contents.length || sources.size !== contents.length || targets.size !== contents.length ||
      contents.some(c => !c.content || !validSlot(c.from, venueIdx) || !validSlot(c.to, venueIdx) ||
        (getCard(c.to, venueIdx) && !sources.has(c.to)))) return rejectMove('Multiple move collision or invalid slot');
    // 2. Clear all source positions
    contents.forEach(c => removeCard(c.from, venueIdx));
    // 3. Place at new positions
    contents.forEach(c => {
      if (c.content) placeCard(c.to, venueIdx, c.content);
    });
    recalcAllTeams();
    emit('timetable-changed');
    return true;
  }

  /** 複数カードを一括で待機エリアへ */
  function moveMultipleToWaiting(times, venueIdx) {
    if (!times.length || new Set(times).size !== times.length || times.some(time => {
      const team = getTeamById(getCard(time, venueIdx));
      return !validSlot(time, venueIdx) || !team || !getVenueParticipation(team, venueIdx);
    })) return rejectMove('Invalid multiple waiting move');
    if (!state.waitingArea[venueIdx]) state.waitingArea[venueIdx] = [];
    times.forEach(time => {
      const content = getCard(time, venueIdx);
      if (content && isTeamCard(content)) {
        if (!state.waitingArea[venueIdx].includes(content)) state.waitingArea[venueIdx].push(content);
        removeCard(time, venueIdx);
      }
    });
    recalcAllTeams();
    emit('timetable-changed');
    return true;
  }

  /** 複数カードを待機エリアからTTへ一括配置 */
  function moveMultipleFromWaiting(teamIds, targetTimes, venueIdx) {
    const waiting = state.waitingArea[venueIdx] || [];
    if (!teamIds.length || teamIds.length !== targetTimes.length || new Set(teamIds).size !== teamIds.length ||
      new Set(targetTimes).size !== targetTimes.length ||
      teamIds.some(id => !getTeamById(id) || !getVenueParticipation(getTeamById(id), venueIdx) || !waiting.includes(id)) ||
      targetTimes.some(t => !validSlot(t, venueIdx) || getCard(t, venueIdx)))
      return rejectMove('Multiple waiting move collision or invalid slot');
    teamIds.forEach((teamId, i) => {
      if (i < targetTimes.length) {
        state.waitingArea[venueIdx] = state.waitingArea[venueIdx].filter(id => id !== teamId);
        placeCard(targetTimes[i], venueIdx, teamId);
      }
    });
    recalcAllTeams();
    emit('timetable-changed');
    return true;
  }

  // --- 計算エンジン ---

  /** 1チームの出演時間と間隔を再計算 */
  function recalcTeam(team) {
    team.slots = {};
    // TT上でこのチームの全出演を探す
    const appearances = [];
    for (const time of Object.keys(state.timetable)) {
      const row = state.timetable[time];
      for (const vi of Object.keys(row)) {
        if (row[vi] === team.id) {
          const venueIdx = parseInt(vi, 10);
          team.slots[venueIdx] = time;
          appearances.push({ venueIdx, time, minutes: timeToMinutes(time) });
        }
      }
    }

    // 時間順ソート
    appearances.sort((a, b) => a.minutes - b.minutes);

    // 間隔計算
    team.intervals = {};
    if (appearances.length >= 2) {
      team.intervals['1>2'] = appearances[1].minutes - appearances[0].minutes;
    }
    if (appearances.length >= 3) {
      team.intervals['2>3'] = appearances[2].minutes - appearances[1].minutes;
    }
  }

  /** 全チームの出演時間と間隔を再計算 */
  function recalcAllTeams() {
    state.teams.forEach(recalcTeam);
  }

  /** 閾値チェック: 違反しているチームIDのリストを返す */
  function getThresholdViolations() {
    const violations = [];
    const th = state.settings.thresholds;
    state.teams.forEach(team => {
      const v = {};
      if (team.intervals['1>2'] != null && team.intervals['1>2'] < th['1>2']) {
        v['1>2'] = true;
      }
      if (team.intervals['2>3'] != null && team.intervals['2>3'] < th['2>3']) {
        v['2>3'] = true;
      }
      if (v['1>2'] || v['2>3']) {
        violations.push({ teamId: team.id, ...v });
      }
    });
    return violations;
  }

  // --- データ読み込み ---

  /** DatabaseのCSVデータを読み込み */
  function loadDatabase(rows, preview, persist = false) {
    if (!Array.isArray(rows) || !rows.length) throw new Error('Database is empty');
    const previous = new Map();
    for (const team of state.teams) {
      const name = team.name.trim();
      if (!name || previous.has(name)) throw new Error('Existing database has ambiguous team names');
      previous.set(name, team);
    }
    const seen = new Set();
    let nextId = Math.max(_teamIdCounter, ...state.teams.map(t => Number(/^team_(\d+)$/.exec(t.id)?.[1] || 0)));
    const candidates = [];
    rows.forEach(row => {
      // ヘッダー列名の取得（柔軟に対応）
      const name = row['\u30c1\u30fc\u30e0\u540d'] || row['name'] || '';
      if (typeof name !== 'string' || !name.trim()) throw new Error('Missing team name');
      if (seen.has(name.trim())) throw new Error('Duplicate team name: ' + name.trim());
      seen.add(name.trim());
      const team = {
        name: name.trim(),
        block: (row['\u30d6\u30ed\u30c3\u30af'] || row['block'] || '').trim(),
        region: (row['\u5730\u57df'] || row['region'] || '').trim(),
        mainJudging: (row['\u30e1\u30a4\u30f3\u5be9\u67fb'] || row['mainJudging'] || '').trim(),
        parade: (row['\u30d1\u30ec\u30fc\u30c9'] || row['parade'] || '').trim(),
        sub: (row['\u30b5\u30d6'] || row['sub'] || '').trim(),
        memberCount: row['\u4eba\u6570'] ?? row['memberCount'] ?? 0,
        note: (row['TT\u914d\u616e\u9805\u76ee'] || row['note'] || '').trim(),
        remarks: (row['\u5099\u8003'] || row['remarks'] || '').trim(),
        slots: {}, intervals: {}
      };
      team.memberCount = parseMemberCount(team.memberCount);
      team.id = previous.get(team.name)?.id || 'team_' + (++nextId);
      candidates.push(team);
    });
    const removed = [...previous.keys()].filter(name => !seen.has(name));
    if (removed.length) throw new Error('Missing existing teams; possible rename/removal. Keep current data: ' + removed.join(', '));
    const ids = new Set(candidates.map(t => t.id));
    for (const row of Object.values(state.timetable)) {
      for (const card of Object.values(row)) {
        if (isTeamCard(card) && !ids.has(card)) throw new Error('Unresolved existing timetable reference');
      }
    }
    validateEligibility(candidates, state.timetable);
    const waiting = buildWaiting(candidates, state.timetable, state.settings.venues);
    const changed = candidates.filter(t => previous.has(t.name) &&
      ['block','region','mainJudging','parade','sub','memberCount','note','remarks'].some(k => (previous.get(t.name)[k] ?? '') !== t[k])).length;
    const summary = {count: candidates.length, added: candidates.length - previous.size, retained: previous.size, changed};
    if (preview && !preview(summary)) throw new Error('Import cancelled');
    commitCandidate({...state, teams:candidates, waitingArea:waiting}, nextId, persist);
    emit('database-loaded');
    return summary;
  }

  function validateEligibility(teams, timetable) {
    const byId = new Map(teams.map(t => [t.id, t]));
    for (const row of Object.values(timetable)) {
      for (const [vi, card] of Object.entries(row)) {
        if (isTeamCard(card) && (!byId.has(card) || !getVenueParticipation(byId.get(card), Number(vi))))
          throw new Error('Team is not eligible for its assigned venue');
      }
    }
  }

  // Name edits retain identity; deletion removes only references to the chosen ID.
  // Both require an explicit confirmation callback and atomic persistence.
  function editTeam(id, newName, confirmChange) {
    const team = getTeamById(id);
    if (!team) throw new Error('Unknown team');
    const deleting = newName === null;
    const name = deleting ? null : (typeof newName === 'string' ? newName.trim() : '');
    if (!deleting && (!name || state.teams.some(t => t.id !== id && t.name.trim() === name)))
      throw new Error('Missing or duplicate team name');
    if (!deleting && name === team.name) return false;
    const placements = Object.values(state.timetable).reduce((n,row) => n + Object.values(row).filter(c => c === id).length, 0);
    if (typeof confirmChange !== 'function' || !confirmChange({name:team.name,newName:name,placements,deleting})) return false;
    const teams = state.teams.filter(t => !deleting || t.id !== id).map(t => ({...t, name:t.id === id ? name : t.name}));
    const timetable = Object.fromEntries(Object.entries(state.timetable).map(([time,row]) =>
      [time,Object.fromEntries(Object.entries(row).map(([vi,card]) => [vi,deleting && card === id ? null : card]))]));
    const waitingArea = Object.fromEntries(Object.entries(state.waitingArea).map(([vi,arr]) =>
      [vi,arr.filter(x => !deleting || x !== id)]));
    commitCandidate({...state,teams,timetable,waitingArea}, _teamIdCounter, true);
    emit('database-loaded');
    return true;
  }

  function buildWaiting(teams, timetable, venues) {
    const waiting = {};
    venues.forEach((_, vi) => {
      const placed = new Set(Object.values(timetable).map(row => row[vi]));
      waiting[vi] = teams.filter(t => getVenueParticipation(t, vi) && !placed.has(t.id)).map(t => t.id);
    });
    return waiting;
  }

  /** TTのCSVデータを読み込み */
  function loadTimetable(rows, venueNames) {
    state.timetable = {};

    // 会場名の更新（CSVヘッダーから検出）
    if (venueNames && venueNames.length > 0) {
      state.settings.venues = venueNames;
    }

    rows.forEach(row => {
      // 最初の列（または空列の前）が時間
      const values = Object.values(row);
      const keys = Object.keys(row);

      // tt-sample.csvの構造: 時間, メイン会場名, 時間, サブ会場名, 時間, パレ会場名
      // keys[0] = 最初の空名（時間列）, keys[1] = メイン, keys[2] = 空名2(時間), keys[3] = サブ ...
      // Papa Parseのヘッダー処理に依存するので、生の行データから処理する方が安全

      // ここではheader: falseで読み込まれた前提
      // row = [時間, チーム名/空, 時間, チーム名/空, 時間, チーム名/空]
    });

    // TTの読み込みは import-export.js で行うため、ここでは低レベルAPI提供
    emit('timetable-loaded');
  }

  /** TTデータを直接セット（import-export.jsから呼ばれる） */
  function setTimetable(ttData) {
    state.timetable = ttData;
    recalcAllTeams();
    emit('timetable-loaded');
  }

  // Validate complete legacy backups and version 1 before touching live state.
  function prepareBackup(data) {
    const record = x => x !== null && typeof x === 'object' && !Array.isArray(x);
    if (!record(data) || (data.schemaVersion !== undefined && data.schemaVersion !== 1) ||
      !record(data.settings) || !Array.isArray(data.teams) || !record(data.timetable) || !record(data.waitingArea))
      throw new Error('Invalid or unsupported backup schema');
    const settings = { ...DEFAULT_SETTINGS, ...data.settings,
      thresholds: {...DEFAULT_SETTINGS.thresholds, ...data.settings.thresholds},
      tagVisibility: {...DEFAULT_SETTINGS.tagVisibility, ...data.settings.tagVisibility} };
    const {venues, slotDuration} = settings;
    const start = timeToMinutes(settings.startTime), end = timeToMinutes(settings.endTime);
    if (!Array.isArray(venues) || !venues.length || venues.some(v => typeof v !== 'string' || !v.trim()) ||
      new Set(venues).size !== venues.length || !Number.isInteger(slotDuration) || slotDuration <= 0 ||
      start === null || end === null || start > end ||
      Object.values(settings.thresholds).some(v => !Number.isFinite(v) || v < 0))
      throw new Error('Invalid backup settings');
    settings.startTime = minutesToTime(start);
    settings.endTime = minutesToTime(end);
    const ids = new Set(), names = new Set();
    const fields = ['block','region','mainJudging','parade','sub','note','remarks'];
    const teams = data.teams.map(t => {
      if (!record(t) || typeof t.id !== 'string' || !/^team_\d+$/.test(t.id) ||
        typeof t.name !== 'string' || !t.name.trim() || ids.has(t.id) || names.has(t.name.trim()) ||
        fields.some(k => t[k] != null && typeof t[k] !== 'string') ||
        !Number.isSafeInteger(t.memberCount) || t.memberCount < 0)
        throw new Error('Invalid or duplicate team in backup');
      ids.add(t.id); names.add(t.name.trim());
      return {...Object.fromEntries(fields.map(k => [k, t[k] || ''])), id:t.id, name:t.name,
        memberCount:t.memberCount, slots:{}, intervals:{}};
    });
    const timetable = {}, placed = new Set();
    for (const [time,row] of Object.entries(data.timetable)) {
      const m = timeToMinutes(time), canonical = minutesToTime(m);
      if (m === null || m < start || m > end || !record(row) ||
        Object.prototype.hasOwnProperty.call(timetable, canonical)) throw new Error('Invalid or duplicate timetable time');
      timetable[canonical] = {};
      for (const [vi,card] of Object.entries(row)) {
        if (!/^(0|[1-9]\d*)$/.test(vi) || Number(vi) >= venues.length ||
          (card !== null && (typeof card !== 'string' || (!ids.has(card) && !card.startsWith('special:')))))
          throw new Error('Invalid timetable reference');
        if (ids.has(card)) {
          const key = vi + ':' + card;
          if (placed.has(key)) throw new Error('Duplicate team in venue');
          placed.add(key);
        }
        timetable[canonical][vi] = card;
      }
    }
    validateEligibility(teams, timetable);
    const waitingArea = {};
    const expected = buildWaiting(teams, timetable, venues);
    for (const [vi,arr] of Object.entries(data.waitingArea)) {
      if (!/^(0|[1-9]\d*)$/.test(vi) || Number(vi) >= venues.length || !Array.isArray(arr) ||
        new Set(arr).size !== arr.length || arr.some(id => !ids.has(id) || placed.has(vi+':'+id) || !expected[vi].includes(id)))
        throw new Error('Invalid waiting reference');
      waitingArea[vi] = arr.slice();
    }
    for (const [vi,arr] of Object.entries(expected)) {
      waitingArea[vi] = [...new Set([...(waitingArea[vi] || []), ...arr])];
    }
    return {settings, teams, timetable, waitingArea, specialEvents: [],
      counter: Math.max(Number(data._teamIdCounter) || 0, ...teams.map(t => Number(t.id.slice(5))))};
  }

  function updateSettings(settings) {
    const {counter, ...next} = prepareBackup({...state, settings, _teamIdCounter});
    commitCandidate(next, counter, true);
    emit('settings-changed');
    return true;
  }

  function restoreBackup(data, preview, persist = false) {
    const candidate = prepareBackup(data);
    const summary = {teamCount: candidate.teams.length, slotCount: Object.keys(candidate.timetable).length};
    if (preview && !preview(summary)) throw new Error('Import cancelled');
    const {counter, ...next} = candidate;
    commitCandidate(next, counter, persist);
    emit('timetable-loaded');
    emit('database-loaded');
    return summary;
  }

  function commitCandidate(next, counter, persist) {
    const prior = state, priorCounter = _teamIdCounter;
    // Isolate derived fields too, so a failed candidate cannot mutate prior teams.
    state = JSON.parse(JSON.stringify(next));
    _teamIdCounter = counter;
    try {
      recalcAllTeams();
      if (persist) {
        if (saveStatus === 'restore-error') throw new Error('Restore or explicitly clear unreadable storage first');
        localStorage.setItem(STORAGE_KEY, serializeState());
      }
    } catch (error) {
      state = prior;
      _teamIdCounter = priorCounter;
      throw error;
    }
    if (persist) setSaveStatus('saved');
  }

  // --- 永続化 ---
  const STORAGE_KEY = 'tt-system-state';

  let saveStatus = 'not-saved';
  function setSaveStatus(value) {
    saveStatus = value;
    emit('save-status', value);
  }
  function serializeState() {
    return JSON.stringify({schemaVersion:1, settings:state.settings, teams:state.teams,
      timetable:state.timetable, waitingArea:state.waitingArea, _teamIdCounter});
  }
  function saveToStorage() {
    if (saveStatus === 'restore-error') {
      emit('operation-error', 'Unreadable stored data retained. Retry restore or export JSON before explicitly clearing.');
      return false;
    }
    try {
      localStorage.setItem(STORAGE_KEY, serializeState());
    } catch (e) {
      console.warn('Failed to save state:', e);
      setSaveStatus('unsaved');
      emit('operation-error', 'Save failed. Retry save or export JSON before closing.');
      return false;
    }
    setSaveStatus('saved');
    return true;
  }

  function loadFromStorage() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return false;
      restoreBackup(JSON.parse(raw));
      setSaveStatus('saved');
      return true;
    } catch (e) {
      console.warn('Failed to load state:', e);
      setSaveStatus('restore-error');
      emit('operation-error', 'Stored data could not be restored. Original storage retained.');
      return false;
    }
  }

  function clearStorage() {
    try { localStorage.removeItem(STORAGE_KEY); }
    catch (e) { emit('operation-error', 'Clear failed; current state retained.'); return false; }
    state = {
      settings: JSON.parse(JSON.stringify(DEFAULT_SETTINGS)),
      teams: [],
      timetable: {},
      waitingArea: {},
      specialEvents: []
    };
    _teamIdCounter = 0;
    setSaveStatus('not-saved');
    emit('state-cleared');
    return true;
  }

  // --- 統計 ---
  function getStats() {
    const totalTeams = state.teams.length;
    let placedCount = 0;
    state.teams.forEach(t => {
      if (Object.keys(t.slots).length > 0) placedCount++;
    });
    const violations = getThresholdViolations();
    let waitingCount = 0;
    Object.values(state.waitingArea).forEach(arr => {
      if (Array.isArray(arr)) waitingCount += arr.length;
    });
    return {
      totalTeams,
      placedCount,
      waitingCount,
      violationCount: violations.length
    };
  }

  // --- Public API ---
  return {
    // イベント
    on, emit,
    // 状態
    get state() { return state; },
    get settings() { return state.settings; },
    get teams() { return state.teams; },
    get timetable() { return state.timetable; },
    get waitingArea() { return state.waitingArea; },
    // ユーティリティ
    timeToMinutes, minutesToTime, timeDiffMinutes,
    generateTimeSlots, buildDynamicTag,
    // チーム
    createTeam, getTeamById, getTeamByName, editTeam,
    // タイムテーブル
    placeCard, removeCard, getCard, isTeamCard,
    findTeamPosition, findSpecialPositions,
    swapCards, moveCard, moveFromWaiting, moveToWaiting, moveSpecial,
    moveMultipleCards, moveMultipleToWaiting, moveMultipleFromWaiting,
    getVenueParticipation,
    // 計算
    recalcTeam, recalcAllTeams, getThresholdViolations,
    // データ
    loadDatabase, setTimetable, buildWaiting, restoreBackup, updateSettings,
    // 永続化
    saveToStorage, loadFromStorage, clearStorage,
    get saveStatus() { return saveStatus; },
    // 統計
    getStats,
    // 定数
    DEFAULT_SETTINGS
  };
})();

/**
 * TT-System Import/Export Module
 * CSV Import/Export + テンプレート生成
 */
window.TT = window.TT || {};

TT.ImportExport = (function () {
  'use strict';

  const Data = TT.Data;

  // --- エンコーディング検出 ---
  function detectEncoding(buffer) {
    const arr = new Uint8Array(buffer);
    // BOM check
    if (arr[0] === 0xEF && arr[1] === 0xBB && arr[2] === 0xBF) return 'UTF-8';
    try { new TextDecoder('utf-8', {fatal:true}).decode(buffer); return 'UTF-8'; }
    catch (_) { return 'Shift_JIS'; }
  }

  // --- ファイル読み込み ---
  function readFileAsText(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = function () {
        try {
          const buffer = reader.result;
          const encoding = detectEncoding(buffer);
          const decoder = new TextDecoder(encoding, {fatal:true});
          resolve(decoder.decode(buffer));
        } catch (error) { reject(new Error('Invalid UTF-8 / Shift-JIS file encoding')); }
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(file);
    });
  }

  // --- Database CSV Import ---
  async function importDatabaseCSV(file, preview, persist = false) {
    const text = await readFileAsText(file);
    // Parse positional rows so Papa Parse version-specific duplicate-header behavior
    // cannot overwrite the participation column with the later venue-time column.
    const firstLine = text.replace(/^\uFEFF/,'').split(/\r?\n/,1)[0];
    const delimiter = firstLine.includes('\t') ? '\t' : ',';
    const results = Papa.parse(text, {header:false, delimiter, skipEmptyLines:'greedy'});
    if (results.errors.some(e => e.code !== 'UndetectableDelimiter'))
      throw new Error('Invalid database CSV structure');
    const [rawHeader, ...rawRows] = results.data;
    if (!rawHeader || !rawRows.length) throw new Error('Database is empty');
    const fields = rawHeader.map(h => h.trim());
    const duplicateHeaders = fields.filter((h,i) => fields.indexOf(h) !== i);
    const legacySub = duplicateHeaders.length === 1 && duplicateHeaders[0] === 'サブ' &&
      fields.indexOf('人数') >= 0 && fields.indexOf('サブ') < fields.indexOf('人数') &&
      fields.lastIndexOf('サブ') > fields.indexOf('人数');
    if ((duplicateHeaders.length && !legacySub) ||
        fields.filter(f => f === 'チーム名' || f === 'name').length !== 1)
      throw new Error('Missing or duplicate database header (columns='+fields.length+', duplicate count='+duplicateHeaders.length+', recognized name columns='+fields.filter(f=>f==='チーム名'||f==='name').length+')');
    const rows = rawRows.map(raw => {
      if (raw.length !== fields.length) throw new Error('Invalid database CSV structure');
      return Object.fromEntries(fields.flatMap((field,i) => fields.indexOf(field) === i ? [[field,raw[i]]] : []));
    });
    return {...Data.loadDatabase(rows, preview, persist), fields};
  }

  // --- Timetable CSV Import ---
  async function importTimetableCSV(file, preview, persist = false) {
    const text = await readFileAsText(file);
    const results = Papa.parse(text, {header:false, skipEmptyLines:'greedy'});
    if (results.errors.length) throw new Error('Invalid timetable CSV structure');
    const rows = results.data;
    if (rows.length < 2 || !Data.teams.length) throw new Error('Import database first / empty timetable');
    const header = rows[0].map(v => v.trim());
    if (header.length % 2 === 1 && header.at(-1) === '') header.pop();
    if (header.length < 2 || header.length % 2 !== 0) throw new Error('Invalid timetable header');
    const venueNames = header.filter((_, i) => i % 2 === 1);
    if (venueNames.some(v => !v) || new Set(venueNames).size !== venueNames.length)
      throw new Error('Missing or duplicate venue header');
    if (new Set(Data.teams.map(t => t.name)).size !== Data.teams.length) throw new Error('Ambiguous team name');
    const ttData = {}, seen = new Set();
    const min = Data.timeToMinutes(Data.settings.startTime), max = Data.timeToMinutes(Data.settings.endTime);
    let placedCount = 0, specialCount = 0;
    const specialNames = new Set();
    for (const raw of rows.slice(1)) {
      const row = raw.map(v => v.trim());
      if (row.length === header.length+1 && row.at(-1) === '') row.pop();
      if (row.length !== header.length) throw new Error('Inconsistent timetable columns');
      const m = Data.timeToMinutes(row[0]), time = Data.minutesToTime(m);
      if (m === null || m < min || m > max || Object.prototype.hasOwnProperty.call(ttData,time))
        throw new Error('Invalid, duplicate or out-of-range timetable time');
      ttData[time] = {};
      for (let vi=0; vi<venueNames.length; vi++) {
        if (row[vi*2] && Data.timeToMinutes(row[vi*2]) !== m) throw new Error('Venue time columns disagree');
        const value = row[vi*2+1];
        if (!value) continue;
        const team = Data.getTeamByName(value);
        if (team) {
          if (!Data.getVenueParticipation(team, vi)) throw new Error('Team is not eligible for its assigned venue: '+value);
          const key = vi+':'+team.id;
          if (seen.has(key)) throw new Error('Duplicate team in venue: '+value);
          seen.add(key); placedCount++;
          ttData[time][vi] = team.id;
        } else {
          specialCount++;
          specialNames.add(value);
          ttData[time][vi] = 'special:'+value;
        }
      }
    }
    const summary = {venueNames, slotCount:Object.keys(ttData).length, placedCount, specialCount, specialNames:[...specialNames]};
    // Legacy CSV cannot distinguish unknown team names from special events; preview must say so.
    Data.restoreBackup({settings:{...Data.settings,venues:venueNames},teams:Data.teams,
      timetable:ttData,waitingArea:Data.buildWaiting(Data.teams,ttData,venueNames)}, () => !preview || preview(summary), persist);
    return summary;
  }

  // Protect spreadsheet cells, while keeping the legacy '-' missing-value sentinel.
  const CSV_OPTIONS = {escapeFormulae: /^[=+@\t\r\n]|^-(?!$)|^\s+[=+@-]/};

  // --- Database CSV Export ---
  function exportDatabaseCSV() {
    const venues = Data.settings.venues;
    const header = [
      '\u30c1\u30fc\u30e0\u540d', '\u30d6\u30ed\u30c3\u30af', '\u5730\u57df',
      '\u30e1\u30a4\u30f3\u5be9\u67fb', '\u30d1\u30ec\u30fc\u30c9', '\u30b5\u30d6', '\u4eba\u6570',
      ...venues, '1>2', '2>3', 'TT\u914d\u616e\u9805\u76ee', '\u5099\u8003'
    ];

    const rows = Data.teams.map(team => {
      const slotTimes = venues.map((_, vi) => team.slots[vi] || '-');
      return [
        team.name, team.block, team.region,
        team.mainJudging, team.parade, team.sub, team.memberCount,
        ...slotTimes,
        team.intervals['1>2'] != null ? Data.minutesToTime(team.intervals['1>2']) : '',
        team.intervals['2>3'] != null ? Data.minutesToTime(team.intervals['2>3']) : '',
        team.note,
        team.remarks
      ];
    });

    const csv = Papa.unparse({ fields: header, data: rows }, CSV_OPTIONS);
    downloadFile(csv, 'database_export.csv', 'text/csv;charset=utf-8');
  }

  // --- Timetable CSV Export ---
  function exportTimetableCSV() {
    const venues = Data.settings.venues;
    const slots = Data.generateTimeSlots();

    // ヘッダー: [空, 会場1名, 空, 会場2名, 空, 会場3名]
    const header = [];
    header.push('');
    venues.forEach(v => { header.push(v); header.push(''); });

    const rows = [header];

    slots.forEach(time => {
      const row = [];
      row.push(time);
      venues.forEach((_, vi) => {
        const content = Data.getCard(time, vi);
        let displayName = '';
        if (content) {
          if (Data.isTeamCard(content)) {
            const team = Data.getTeamById(content);
            displayName = team ? team.name : '';
          } else if (content.startsWith('special:')) {
            displayName = content.substring(8);
          }
        }
        row.push(displayName);
        row.push(time); // 繰り返し時間列
      });
      // 最後の余分な時間列を除去
      row.pop();
      rows.push(row);
    });

    const csv = Papa.unparse(rows, CSV_OPTIONS);
    downloadFile(csv, 'timetable_export.csv', 'text/csv;charset=utf-8');
  }

  // --- JSON Export ---
  function exportJSON() {
    const data = {
      schemaVersion: 1,
      exportDate: new Date().toISOString(),
      settings: Data.settings,
      teams: Data.teams,
      timetable: Data.timetable,
      waitingArea: Data.waitingArea
    };
    const json = JSON.stringify(data, null, 2);
    downloadFile(json, 'tt-system_backup.json', 'application/json;charset=utf-8');
  }

  // --- JSON Import ---
  async function importJSON(file, preview, persist = false) {
    const text = await readFileAsText(file);
    return Data.restoreBackup(JSON.parse(text.replace(/^\uFEFF/, '')), preview, persist);
  }

  // --- テンプレート CSV ---
  function downloadDatabaseTemplate() {
    const header = [
      '\u30c1\u30fc\u30e0\u540d', '\u30d6\u30ed\u30c3\u30af', '\u5730\u57df',
      '\u30e1\u30a4\u30f3\u5be9\u67fb', '\u30d1\u30ec\u30fc\u30c9', '\u30b5\u30d6',
      '\u4eba\u6570', 'TT\u914d\u616e\u9805\u76ee', '\u5099\u8003'
    ];
    const csv = Papa.unparse({ fields: header, data: [] });
    downloadFile(csv, 'database_template.csv', 'text/csv;charset=utf-8');
  }

  function downloadTimetableTemplate() {
    const venues = Data.settings.venues;
    const header = [''];
    venues.forEach(v => { header.push(v); header.push(''); });

    const slots = Data.generateTimeSlots();
    const rows = [header];
    slots.forEach(time => {
      const row = [time];
      venues.forEach(() => { row.push(''); row.push(time); });
      row.pop();
      rows.push(row);
    });

    const csv = Papa.unparse(rows, CSV_OPTIONS);
    downloadFile(csv, 'timetable_template.csv', 'text/csv;charset=utf-8');
  }

  // --- ダウンロードヘルパー ---
  function downloadFile(content, filename, mimeType) {
    const BOM = '\uFEFF';
    const blob = new Blob([BOM + content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  }

  // --- Public API ---
  return {
    importDatabaseCSV,
    importTimetableCSV,
    exportDatabaseCSV,
    exportTimetableCSV,
    exportJSON,
    importJSON,
    downloadDatabaseTemplate,
    downloadTimetableTemplate
  };
})();

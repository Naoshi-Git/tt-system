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
    // Shift-JIS heuristic: 0x81-0x9F or 0xE0-0xFC for first byte
    let sjisScore = 0, utf8Score = 0;
    for (let i = 0; i < Math.min(arr.length, 2000); i++) {
      if (arr[i] >= 0x81 && arr[i] <= 0x9F) sjisScore++;
      if (arr[i] >= 0xE0 && arr[i] <= 0xFC) sjisScore++;
      if (arr[i] >= 0xC0 && arr[i] <= 0xDF && i + 1 < arr.length && arr[i + 1] >= 0x80) utf8Score++;
      if (arr[i] >= 0xE0 && arr[i] <= 0xEF && i + 2 < arr.length) utf8Score++;
    }
    return utf8Score > sjisScore ? 'UTF-8' : 'Shift_JIS';
  }

  // --- ファイル読み込み ---
  function readFileAsText(file) {
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = function () {
        const buffer = reader.result;
        const encoding = detectEncoding(buffer);
        const decoder = new TextDecoder(encoding);
        resolve(decoder.decode(buffer));
      };
      reader.onerror = () => reject(reader.error);
      reader.readAsArrayBuffer(file);
    });
  }

  // --- Database CSV Import ---
  async function importDatabaseCSV(file) {
    const text = await readFileAsText(file);
    return new Promise((resolve, reject) => {
      Papa.parse(text, {
        header: true,
        skipEmptyLines: true,
        complete: function (results) {
          if (results.errors.length > 0) {
            console.warn('CSV parse warnings:', results.errors);
          }
          Data.loadDatabase(results.data);
          resolve({
            count: results.data.length,
            fields: results.meta.fields
          });
        },
        error: function (err) {
          reject(err);
        }
      });
    });
  }

  // --- Timetable CSV Import ---
  async function importTimetableCSV(file) {
    const text = await readFileAsText(file);
    return new Promise((resolve, reject) => {
      Papa.parse(text, {
        header: false,
        skipEmptyLines: true,
        complete: function (results) {
          const rows = results.data;
          if (rows.length < 2) {
            reject(new Error('TT CSV has too few rows'));
            return;
          }

          // ヘッダー行から会場名を抽出
          // 構造: [空, メイン, 空, サブ, 空, パレ]
          const headerRow = rows[0];
          const venueNames = [];
          for (let i = 1; i < headerRow.length; i += 2) {
            const name = (headerRow[i] || '').trim();
            if (name) venueNames.push(name);
          }

          if (venueNames.length === 0) {
            venueNames.push('\u30e1\u30a4\u30f3', '\u30b5\u30d6', '\u30d1\u30ec');
          }

          // 会場名を設定に反映
          Data.settings.venues = venueNames;

          // データ行をパース
          const ttData = {};
          const teamNames = Data.teams.map(t => t.name);
          let slotCount = 0;

          for (let r = 1; r < rows.length; r++) {
            const row = rows[r];
            const time = (row[0] || '').trim();
            if (!time || !time.match(/^\d{1,2}:\d{2}$/)) continue;

            ttData[time] = {};
            slotCount++;

            for (let v = 0; v < venueNames.length; v++) {
              const colIdx = v * 2 + 1; // チーム名は奇数インデックス
              const cellValue = (row[colIdx] || '').trim();
              if (!cellValue) continue;

              // チーム名とマッチするか確認
              const team = Data.getTeamByName(cellValue);
              if (team) {
                ttData[time][v] = team.id;
              } else {
                // 特殊イベント
                ttData[time][v] = 'special:' + cellValue;
              }
            }
          }

          Data.setTimetable(ttData);

          // waitingArea: 会場別に未配置チームを振り分け
          const placedByVenue = {};
          for (let vi = 0; vi < venueNames.length; vi++) placedByVenue[vi] = new Set();
          Object.values(ttData).forEach(row => {
            for (const vi of Object.keys(row)) {
              const val = row[vi];
              if (val && Data.isTeamCard(val)) {
                placedByVenue[parseInt(vi, 10)].add(val);
              }
            }
          });

          const waitingByVenue = {};
          let totalPlaced = 0;
          for (let vi = 0; vi < venueNames.length; vi++) {
            waitingByVenue[vi] = Data.teams
              .filter(t => Data.getVenueParticipation(t, vi) && !placedByVenue[vi].has(t.id))
              .map(t => t.id);
            totalPlaced += placedByVenue[vi].size;
          }
          Data.state.waitingArea = waitingByVenue;

          resolve({
            venueNames,
            slotCount,
            placedCount: totalPlaced
          });
        },
        error: function (err) { reject(err); }
      });
    });
  }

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

    const csv = Papa.unparse({ fields: header, data: rows });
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

    const csv = Papa.unparse(rows);
    downloadFile(csv, 'timetable_export.csv', 'text/csv;charset=utf-8');
  }

  // --- JSON Export ---
  function exportJSON() {
    const data = {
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
  async function importJSON(file) {
    const text = await readFileAsText(file);
    const data = JSON.parse(text);

    if (data.settings) Data.state.settings = { ...Data.DEFAULT_SETTINGS, ...data.settings };
    if (data.teams) Data.state.teams = data.teams;
    if (data.timetable) Data.state.timetable = data.timetable;
    if (data.waitingArea) Data.state.waitingArea = data.waitingArea;

    Data.recalcAllTeams();
    Data.emit('timetable-loaded');
    Data.emit('database-loaded');

    return { teamCount: (data.teams || []).length };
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

    const csv = Papa.unparse(rows);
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

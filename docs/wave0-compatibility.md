# Wave 0 compatibility contract / Issue #2

## Scope
Existing static TT builder and Result Presenter only; no Wave 1 UI or new architecture, data migration, deployment or merge. Use the original files on main as the reference.

## Retained contracts
- DB CSV/TSV accepts Japanese and English team-name headers and existing metadata; IDs remain stable across reordering and additions. With no external stable ID, trimmed exact unique name is the legacy matching key. Duplicate/missing former names stop import; renames/removals require deliberate migration rather than guessing. The historic second サブ column after 人数 is the venue time, not the participation field.
- TT CSV retains the alternating time/venue columns and legacy trailing empty header column. Time is normalized to H:MM, venue time columns must agree, duplicates/out-of-range rows stop import. Legacy irregular intervals use the imported slot sequence; regular-grid exports retain the old shape. Unknown names are still special events, but are explicitly listed in the preview for operator confirmation.
- Existing versionless complete JSON backups remain accepted; new export/storage adds schemaVersion: 1 without replacing the existing fields. Invalid references, duplicate teams/slots, and unsupported versions reject before state replacement. Missing waiting entries for eligible unplaced teams are reconstructed. New imports confirm the preview and persist before reporting success; save failure restores prior in-memory state. Existing editing save errors are surfaced; export JSON before closing if persistence fails.
- CSV exports escape spreadsheet formulas, preserving the single hyphen sentinel. A leading apostrophe may intentionally alter formula-like fields in spreadsheet-safe CSV; use JSON for lossless backup. Presenter generated output wording and ordering are unchanged for the tested synthetic case. Untrusted interpolated HTML is escaped.
- Attendance flags are exact recognized affirmative values (参加 / 参加する, optionally with a bracketed qualifier); empty Sub retains the old default. Existing sample values are covered. Other historical variants need operator confirmation before extending the mapping.

## Verification
Regression suite: tests/wave0-regression.cjs. Local reproduction (Node 18+):
```sh
npm install --no-save --no-package-lock papaparse@5.4.1
node tests/wave0-regression.cjs
```
37 assertions passed using the committed source and actual Papa Parse 5.4.1 in an isolated JS runtime with mock DOM, FileReader, storage and decoded text. Existing sample DB: 65 teams; TT: 145 slots, 172 placements and 82 special cells; round-trip retains counts; versionless JSON restored. Regular CSV and Presenter goldens use only synthetic fixtures. On main, reordering DB rows reproduced assignment of the previous ID to the wrong team.

## Remaining gates
- Local Node command and real browser interaction (drag/drop, preview cancellation, layout, downloads, actual localStorage quota) not executed in this environment. Native UTF-8/Shift-JIS decoding, particularly ambiguous encodings and malformed bytes, requires browser testing; the isolated harness received decoded text.
- Existing published DataOrientation samples and Presenter default data contain operational-looking team data; confirm publication authorization and inspect history separately. No sample contents were copied or modified.
- Legacy CSV has no explicit special-event type or durable external team identifier; human confirmation is necessary for unmatched names and name changes.
- No CI workflow or npm manifest was added to avoid overlapping Wave 1 build ownership. Integrator should run the test and add CI in the agreed build foundation.
- Full end-to-end regression and compatibility across historical files beyond the tracked samples remain required before merge/release.

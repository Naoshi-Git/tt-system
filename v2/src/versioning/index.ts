import type { EditionInput, EditionMetadata, EditionRecord, EditorProfile, ReportSource } from '../version-report-contract';
import type { ExportFile, Snapshot } from '../contract';
import type { Workspace } from '../domain';

export const HISTORY_LIMIT = 100;
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const digest = /^[0-9a-f]{64}$/;
const int = (v: unknown, min = 0): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= min;
function assert(ok: unknown, message: string): asserts ok { if (!ok) throw Error(message); }
const str = (v: unknown, max: number): v is string => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
function optional(v: unknown, max: number) { return v === undefined || (typeof v === 'string' && v.length <= max); }
const statuses = ['draft', 'review', 'final'];
function isUuid(v: unknown): v is string { return typeof v === 'string' && uuid.test(v); }
function isUtc(v: unknown) { return typeof v === 'string' && Number.isFinite(Date.parse(v)) && new Date(v).toISOString() === v; }
function record(v: unknown): asserts v is EditionRecord {
  const x = v as EditionRecord;
  assert(x && isUuid(x.versionId) && (x.parentVersionId === null || isUuid(x.parentVersionId))
    && x.parentVersionId !== x.versionId && int(x.sequence, 1)
    && str(x.label, 80) && str(x.editorLabel, 60) && optional(x.environmentLabel, 60) && optional(x.note, 500)
    && statuses.includes(x.status) && isUtc(x.createdAt) && str(x.eventId, Number.MAX_SAFE_INTEGER)
    && int(x.sourceRevision) && typeof x.snapshotSha256 === 'string' && digest.test(x.snapshotSha256)
    && x.counts && int(x.counts.teams) && int(x.counts.placements) && int(x.counts.warnings), 'Invalid edition record');
}
/** Metadata is optional, but explicit null, unknown formats, and invalid chains are not silently discarded. */
export function validateMetadata(v: unknown): asserts v is EditionMetadata {
  const m = v as EditionMetadata;
  assert(m && m.metadataVersion === 1, 'Unsupported edition metadata');
  assert(Array.isArray(m.history) && m.history.length <= HISTORY_LIMIT && int(m.omittedHistoryCount), 'Invalid edition history');
  record(m.checkpoint);
  const chain = [...m.history, m.checkpoint];
  const seen = new Set<string>();
  chain.forEach((x, i) => {
    record(x);
    assert(!seen.has(x.versionId), 'Duplicate edition ID');
    seen.add(x.versionId);
    const prev = chain[i - 1];
    if (prev) assert(x.parentVersionId === prev.versionId && x.sequence > prev.sequence, 'Invalid edition ancestry');
    else assert(m.omittedHistoryCount > 0 ? x.parentVersionId !== null && m.history.length === HISTORY_LIMIT : x.parentVersionId === null, 'Invalid history root');
  });
  assert(chain[0].parentVersionId === null || !seen.has(chain[0].parentVersionId), 'Cyclic edition ancestry');
}
/** Canonical JSON: sorted own object keys, ordered arrays, JSON values only. */
export function canonicalJson(v: unknown): string {
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return JSON.stringify(v);
  if (typeof v === 'number' && Number.isFinite(v)) return JSON.stringify(v);
  if (Array.isArray(v)) return '[' + Array.from(v, canonicalJson).join(',') + ']';
  if (typeof v === 'object' && v !== null) {
    const o = v as Record<string, unknown>;
    return '{' + Object.keys(o).sort().map(k => JSON.stringify(k) + ':' + canonicalJson(o[k])).join(',') + '}';
  }
  throw Error('Non-JSON business value');
}
export async function snapshotHash(w: Workspace): Promise<string> {
  const {schemaVersion, activeId, events} = w;
  const bytes = new TextEncoder().encode(canonicalJson({schemaVersion, activeId, events}));
  const result = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(result), b => b.toString(16).padStart(2, '0')).join('');
}
export function normalizeInput(input: EditionInput): EditionInput {
  const label = input.label.trim(), editorLabel = input.editorLabel.trim();
  const environmentLabel = input.environmentLabel?.trim(), note = input.note?.trim();
  assert(str(label, 80) && str(editorLabel, 60) && optional(environmentLabel, 60) && optional(note, 500) && statuses.includes(input.status), '版名・編集者名・状態を確認してください（版名80、編集者/環境60、メモ500文字まで）');
  return {label, editorLabel, status: input.status, ...(environmentLabel ? {environmentLabel} : {}), ...(note ? {note} : {})};
}
const safePart = (s: string, max: number) => Array.from(s.normalize('NFC').replace(/[\\/:*?"<>|\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/gu, '_').replace(/^[.\s]+|[.\s]+$/gu, '')).slice(0, max).join('') || 'untitled';
export function editionFilename(eventName: string, e: EditionRecord) {
  // Bound UTF-8 byte length even for supplementary Unicode; sequence/UUID suffix remain intact.
  return String(e.sequence).padStart(3, '0') + '_' + safePart(eventName, 24) + '_' + safePart(e.label, 26) + '_' + e.versionId.slice(0, 8) + '.json';
}
export function nextSequence(m?: EditionMetadata) {
  const n = Math.max(0, m?.checkpoint.sequence ?? 0, ...(m?.history.map(x => x.sequence) ?? [])) + 1;
  assert(int(n, 1), 'Edition sequence exhausted');
  return n;
}
export async function createMetadata(w: Workspace, snapshot: Snapshot, input: EditionInput): Promise<EditionMetadata> {
  const normalized = normalizeInput(input);
  const prev = w.metadata;
  const history = prev ? [...prev.history, prev.checkpoint] : [];
  const checkpoint: EditionRecord = {
    ...normalized, versionId: crypto.randomUUID(), parentVersionId: prev?.checkpoint.versionId ?? null,
    sequence: nextSequence(prev), createdAt: new Date().toISOString(), eventId: w.activeId,
    sourceRevision: w.revision, snapshotSha256: await snapshotHash(w),
    counts: {teams: snapshot.teams.length, placements: snapshot.slots.filter(s => s.occupancy.kind === 'entry').length, warnings: snapshot.warnings.length}
  };
  const metadata: EditionMetadata = {metadataVersion: 1, checkpoint, history: history.slice(-HISTORY_LIMIT),
    omittedHistoryCount: (prev?.omittedHistoryCount ?? 0) + Math.max(0, history.length - HISTORY_LIMIT)};
  validateMetadata(metadata);
  return metadata;
}
export async function namedFile(w: Workspace): Promise<ExportFile> {
  const e = w.metadata?.checkpoint;
  assert(e && e.snapshotSha256 === await snapshotHash(w), '現在の内容は確定版と異なります。新しい版を作成してください。');
  const event = w.events.find(d => d.event.id === e.eventId);
  assert(event, 'Checkpoint event not found');
  return {filename: editionFilename(event.event.name, e), mime: 'application/json;charset=utf-8',
    bytes: new TextEncoder().encode(JSON.stringify(w, null, 2) + '\n')};
}
export async function reportSource(w: Workspace, snapshot: Snapshot): Promise<ReportSource> {
  const hash = await snapshotHash(w);
  const edition = w.metadata?.checkpoint;
  return {snapshot: structuredClone(snapshot), stamp: edition && edition.snapshotSha256 === hash
    ? {kind: 'edition', edition: structuredClone(edition)}
    : {kind: 'draft', createdAt: new Date().toISOString(), sourceRevision: w.revision, snapshotSha256: hash}};
}
const profileKey = 'tt-system-v2:editor-profile:v1';
export function readProfile(): EditorProfile {
  try {
    const p = JSON.parse(localStorage.getItem(profileKey) ?? '{}');
    return {editorLabel: str(p.editorLabel, 60) ? p.editorLabel : '', ...(str(p.environmentLabel, 60) ? {environmentLabel:p.environmentLabel} : {})};
  } catch { return {editorLabel: ''}; }
}
export function saveProfile(p: EditorProfile): void {
  const editorLabel = p.editorLabel.trim(), environmentLabel = p.environmentLabel?.trim();
  assert(str(editorLabel, 60) && optional(environmentLabel, 60), 'Invalid editor profile');
  localStorage.setItem(profileKey, JSON.stringify({editorLabel, ...(environmentLabel ? {environmentLabel} : {})}));
}

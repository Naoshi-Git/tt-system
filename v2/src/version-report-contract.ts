import type { Snapshot } from './contract';
/** Shared across independent versioning and report agents. */
export type EditionStatus = 'draft' | 'review' | 'final';
export interface EditionRecord {
  versionId: string;
  parentVersionId: string | null;
  sequence: number;
  label: string;
  editorLabel: string;
  environmentLabel?: string;
  note?: string;
  status: EditionStatus;
  createdAt: string;
  eventId: string;
  sourceRevision: number;
  snapshotSha256: string;
  counts: { teams: number; placements: number; warnings: number };
}
export interface EditionMetadata {
  metadataVersion: 1;
  checkpoint: EditionRecord;
  /** Ancestor records, oldest first, max 100; current checkpoint separate. */
  history: EditionRecord[];
  omittedHistoryCount: number;
}
export interface EditorProfile { editorLabel: string; environmentLabel?: string }
export interface EditionInput extends EditorProfile { label: string; note?: string; status: EditionStatus }
export type ReportStamp =
  | { kind: 'edition'; edition: EditionRecord }
  | { kind: 'draft'; createdAt: string; sourceRevision: number; snapshotSha256: string };
export type ReportMode = 'venue-public' | 'team-public' | 'operations-internal';
export interface ReportSource {
  /** Captured, read-only active event view from exactly the hashed workspace. */
  snapshot: Snapshot;
  stamp: ReportStamp;
}
export interface ReportProps { source: ReportSource; mode: ReportMode; includeInternalProvenance?: boolean }

/** TT v2 cross-agent contract. Changes require coordinator approval. */
export type ID = string;
export type VenueId = ID;
export type TeamId = ID;
export type EntryId = ID;
export type SlotId = ID;
export type EventId = ID;
export type Minute = number;
export interface Team { id: TeamId; name: string; region: string }
export interface Entry {
  id: EntryId; eventId: EventId; teamId: TeamId; block: string;
  memberCount: number; mainJudging: string; parade: string; sub: string;
  /** Raw labels retained for legacy export; eligibility is explicit. */
  eligibleVenueIds: VenueId[]; note: string; remarks: string;
}
export interface Venue { id: VenueId; name: string; order: 0 | 1 | 2 }
export type Occupancy = { kind: "empty" } | { kind: "entry"; entryId: EntryId } | { kind: "special"; label: string; locked: boolean };
export interface Slot { id: SlotId; venueId: VenueId; minute: Minute; occupancy: Occupancy }
export type TagKey = "block" | "region" | "members" | "judging" | "parade" | "note" | "remarks";
export interface EventSettings {
  slotDuration: number; startMinute: Minute; endMinute: Minute;
  thresholds: [number, number]; tagVisibility: Record<TagKey, boolean>;
}
export interface TTEvent { id: EventId; name: string; venues: [Venue, Venue, Venue]; settings: EventSettings }
export interface Warning { code: string; entryId?: EntryId; slotIds?: SlotId[]; message: string; severity: "warning" | "error" }
export interface EntryView { entry: Entry; team: Team; appearances: Array<{ venueId: VenueId; slotId: SlotId; minute: Minute }>; intervals: Array<number | null>; warnings: Warning[] }
export interface Snapshot {
  schemaVersion: number; revision: number; event: TTEvent; events: Array<{ id: EventId; name: string }>;
  teams: Team[]; entries: EntryView[]; slots: Slot[]; waiting: Record<VenueId, EntryId[]>; warnings: Warning[];
  canUndo: boolean; canRedo: boolean; saveStatus: "saved" | "saving" | "unsaved" | "error"; saveError?: string; recoveryNotice?: string;
}
export type Source = { kind: "slot"; slotId: SlotId } | { kind: "waiting"; venueId: VenueId; entryId: EntryId };
export type Destination = { kind: "slot"; slotId: SlotId } | { kind: "waiting"; venueId: VenueId };
export type Command =
  | { kind: "move"; sources: Source[]; destination: Destination }
  | { kind: "setSpecial"; slotId: SlotId; label: string; locked: boolean }
  | { kind: "clearSlot"; slotId: SlotId }
  | { kind: "settings"; venueNames: [string, string, string]; settings: EventSettings }
  | { kind: "renameTeam"; entryId: EntryId; name: string }
  | { kind: "deleteTeam"; entryId: EntryId }
  | { kind: "createEvent"; name: string }
  | { kind: "clearEvent" };
export interface Preview { token: string; revision: number; valid: boolean; warnings: Warning[]; changes: string[] }
export type Result = { ok: true } | { ok: false; error: string };
export type ImportKind = "json" | "db-csv" | "tt-csv";
export type ExportKind = "json" | "db-csv" | "tt-csv" | "db-template" | "tt-template";
export interface ExportFile { filename: string; mime: string; bytes: Uint8Array }
export interface TTController {
  getSnapshot(): Snapshot;
  subscribe(listener: () => void): () => void;
  previewCommand(command: Command, expectedRevision: number): Promise<Preview>;
  commitPreview(token: string, expectedRevision: number): Promise<Result>;
  previewImport(kind: ImportKind, bytes: Uint8Array, expectedRevision: number): Promise<Preview>;
  undo(expectedRevision: number): Promise<Result>;
  redo(expectedRevision: number): Promise<Result>;
  retrySave(): Promise<Result>;
  discardPending(): Promise<Result>;
  exportFile(kind: ExportKind): Promise<ExportFile>;
  selectEvent(eventId: EventId): Promise<Result>;
}
export interface ViewProps { snapshot: Snapshot; controller: TTController }

/** Independent extension; legacy TTController mocks and exportFile remain compatible. */
export interface EditionState {
  metadata?: import('./version-report-contract').EditionMetadata;
  dirty: boolean;
  nextSequence: number;
  revision: number;
  eventName: string;
  eventCount: number;
}
export type EditionResult = {ok:true;file:ExportFile} | {ok:false;error:string};
export interface VersionController extends TTController {
  getEditionState(): Promise<EditionState>;
  previewEdition(input: import('./version-report-contract').EditionInput, expectedRevision:number): Promise<{filename:string;sequence:number;eventCount:number}>;
  createEdition(input: import('./version-report-contract').EditionInput, expectedRevision:number): Promise<EditionResult>;
  exportEdition(expectedRevision:number): Promise<ExportFile>;
  getReportSource(expectedRevision:number): Promise<import('./version-report-contract').ReportSource>;
  getEditorProfile(): import('./version-report-contract').EditorProfile;
  setEditorProfile(profile: import('./version-report-contract').EditorProfile): void;
}
export function supportsVersioning(controller:TTController): controller is VersionController {
  return typeof (controller as Partial<VersionController>).createEdition === 'function';
}

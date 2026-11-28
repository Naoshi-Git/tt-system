import type { EntryView, Snapshot, Slot, Warning, VenueId } from "../../contract";

export function formatMinute(minute: number): string {
  return String(Math.floor(minute / 60)).padStart(2, "0") + ":" + String(minute % 60).padStart(2, "0");
}

export function matchesEntry(view: EntryView, query: string, block: string): boolean {
  const { team, entry } = view;
  const normalize = (value: string) => value.normalize("NFKC").toLocaleLowerCase("ja");
  const haystack = normalize([team.name, team.region, entry.block, entry.note, entry.remarks].join(" "));
  return (!block || entry.block === block) && normalize(query).trim().split(/\s+/).every(word => haystack.includes(word));
}

/** Union of actual slot minutes, not a generated regular grid: legacy times can differ. */
export function timetableRows(slots: readonly Slot[], venueIds: readonly VenueId[]) {
  const rows = new Map<number, Map<VenueId, Slot[]>>();
  const allowed = new Set(venueIds);
  for (const slot of slots) {
    if (!allowed.has(slot.venueId)) continue;
    let row = rows.get(slot.minute);
    if (!row) { row = new Map(); rows.set(slot.minute, row); }
    const cells = row.get(slot.venueId) ?? [];
    cells.push(slot);
    row.set(slot.venueId, cells);
  }
  return Array.from(rows, ([minute, cells]) => ({ minute, cells })).sort((a, b) => a.minute - b.minute);
}

export function chronologicalAppearances(view: EntryView) {
  return [...view.appearances].sort((a, b) => a.minute - b.minute || a.slotId.localeCompare(b.slotId));
}

export function warningKey(warning: Warning): string {
  return JSON.stringify([warning.code, warning.severity, warning.entryId ?? "", [...(warning.slotIds ?? [])].sort(), warning.message]);
}

/** Include event-level and entry-level warnings without double-counting. */
export function collectWarnings(snapshot: Snapshot): Warning[] {
  const result = new Map<string, Warning>();
  for (const warning of snapshot.warnings) result.set(warningKey(warning), warning);
  for (const { entry, warnings } of snapshot.entries) {
    for (const warning of warnings) {
      const attributed = { ...warning, entryId: warning.entryId ?? entry.id };
      result.set(warningKey(attributed), attributed);
    }
  }
  return Array.from(result.values());
}

export function previewIsCurrent(preview: { revision: number }, eventId: string, snapshot: Snapshot): boolean {
  return preview.revision === snapshot.revision && eventId === snapshot.event.id;
}

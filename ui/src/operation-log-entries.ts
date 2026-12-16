// The entries of the Operation Log this window holds, and which of them it shows while a Project is chosen. The log is gikli's: the
// window keeps every entry the core sent it, up to the limit the core keeps, and the filter only hides. A read of the log, an event
// and a clear agree by id over the whole log, shown or not. It has no DOM, so it is tested on its own (ADR-0014).

import type { OperationLogEntry } from "./core";
import type { FilterProject } from "./operation-log-filter";

/** What appending an entry did, for the view to follow it. */
export type Appended =
  /** The log already has the entry, or cleared it: nothing changed. */
  | { added: false }
  /** The entry joined the log. `shown`: it shows under the filter. `droppedShown`: the limit dropped the oldest entry, which showed. */
  | { added: true; shown: boolean; droppedShown: boolean };

export interface LogEntries {
  /** Adds a new entry at the end of the log, unless the log has it or cleared it. */
  append(entry: OperationLogEntry): Appended;
  /** Puts `entries`, read from the core, before those that arrived as events meanwhile. Says whether any joined. */
  merge(entries: readonly OperationLogEntry[]): boolean;
  /** Drops every entry whose id is below `before`, as the user cleared the log. Says whether any went. */
  clear(before: number): boolean;
  /** Narrows what shows to the entries of `project`, or to every entry with null. */
  filterBy(project: FilterProject | null): void;
  /** The entries that show, oldest first. */
  visible(): OperationLogEntry[];
}

/**
 * An empty log that keeps at most `limit` entries, as many as the core keeps. `belongs` says whether an entry run in a folder belongs
 * to a Project ({@link belongsToProject}), given rather than imported so that this module imports only types.
 */
export function createLogEntries(limit: number, belongs: (entryFolder: string, project: FilterProject) => boolean): LogEntries {
  /** Every entry of the log, oldest first, shown or not. */
  let all: OperationLogEntry[] = [];
  /** Entries with a lower id were cleared: a late read of the log must not bring them back. */
  let clearedBefore = 0;
  let project: FilterProject | null = null;

  const shows = (entry: OperationLogEntry): boolean => project === null || belongs(entry.folder, project);

  return {
    append(entry) {
      const last = all[all.length - 1];
      if (entry.id < clearedBefore || (last !== undefined && entry.id <= last.id)) {
        return { added: false };
      }
      all.push(entry);
      let droppedShown = false;
      while (all.length > limit) {
        droppedShown = shows(all.shift()!) || droppedShown;
      }
      return { added: true, shown: shows(entry), droppedShown };
    },
    merge(entries) {
      const first = all[0];
      const older = entries.filter((entry) => entry.id >= clearedBefore && (first === undefined || entry.id < first.id));
      const room = Math.max(0, limit - all.length);
      const kept = older.slice(Math.max(0, older.length - room));
      all = [...kept, ...all];
      return kept.length > 0;
    },
    clear(before) {
      clearedBefore = Math.max(clearedBefore, before);
      const left = all.filter((entry) => entry.id >= clearedBefore);
      const changed = left.length !== all.length;
      all = left;
      return changed;
    },
    filterBy(chosen) {
      project = chosen;
    },
    visible() {
      return all.filter(shows);
    },
  };
}

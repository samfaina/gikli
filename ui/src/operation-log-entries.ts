// The entries of the Operation Log this window holds, and which of them it shows while a Project is chosen. The log is gikli's: the
// window keeps every entry the core sent it, up to the limits the core keeps, and the filter only hides. A read of the log, an event
// and a clear agree by id over the whole log, shown or not. It has no DOM, so it is tested on its own (ADR-0014).

import type { LoggedAction, OperationLogEntry } from "./core";
import type { FilterProject } from "./operation-log-filter";

/** What appending an entry did, for the view to follow it. */
export type Appended =
  /** The log already has the entry, or cleared it: nothing changed. */
  | { added: false }
  /**
   * The entry joined the log. `shown`: it shows under the filter. `dropped`: where, among the entries that showed before it, the one
   * a limit dropped to make room was, or null when none that showed went.
   */
  | { added: true; shown: boolean; dropped: number | null };

export interface LogEntries {
  /** Adds a new entry at the end of the log, unless the log has it or cleared it. */
  append(entry: OperationLogEntry): Appended;
  /** Puts `entries`, read from the core, before those that arrived as events meanwhile. Says whether any joined. */
  merge(entries: readonly OperationLogEntry[]): boolean;
  /** Drops every entry whose id is below `before`, as the user cleared the log. Says whether any went. */
  clear(before: number): boolean;
  /** Says of every command of `action` that it is now like this, as it ended or gikli knows more of it. */
  changeAction(action: LoggedAction): void;
  /** Narrows what shows to the entries of `project`, or to every entry with null. */
  filterBy(project: FilterProject | null): void;
  /** The entries that show, oldest first. */
  visible(): OperationLogEntry[];
}

/** Whether `entry` counts as one of the reads the log keeps. One that failed counts with the other commands, as in the core. */
const countsAsRead = (entry: OperationLogEntry): boolean => entry.readOnly && !entry.failed;

/**
 * An empty log that keeps at most `limit` reads and, apart from them, `limit` of the other commands, as the core keeps: the oldest of
 * its kind goes. `belongs` says whether an entry run in a folder belongs to a Project ({@link belongsToProject}), given rather than
 * imported so that this module imports only types.
 */
export function createLogEntries(limit: number, belongs: (entryFolder: string, project: FilterProject) => boolean): LogEntries {
  /** Every entry of the log, oldest first, shown or not. */
  let all: OperationLogEntry[] = [];
  /** Entries with a lower id were cleared: a late read of the log must not bring them back. */
  let clearedBefore = 0;
  let project: FilterProject | null = null;
  /**
   * The actions that changed before the window's read of the log arrived, which may still say how they were, or null once it did: the
   * window reads the log once.
   */
  let changedBeforeRead: Map<number, LoggedAction> | null = new Map();

  const shows = (entry: OperationLogEntry): boolean => project === null || belongs(entry.folder, project);

  /** `entries`, oldest first, without the oldest of each kind that is over the limit. */
  const withinLimits = (entries: OperationLogEntry[]): OperationLogEntry[] => {
    let reads = 0;
    let others = 0;
    return entries
      .reduceRight<OperationLogEntry[]>((kept, entry) => {
        if ((countsAsRead(entry) ? ++reads : ++others) <= limit) {
          kept.push(entry);
        }
        return kept;
      }, [])
      .reverse();
  };

  /** `entry` with its action as it is now, when it changed. */
  const asNow = (entry: OperationLogEntry): OperationLogEntry => {
    const action = entry.action === null ? undefined : changedBeforeRead?.get(entry.action.id);
    return action === undefined ? entry : { ...entry, action };
  };

  return {
    append(entry) {
      const last = all[all.length - 1];
      if (entry.id < clearedBefore || (last !== undefined && entry.id <= last.id)) {
        return { added: false };
      }
      all.push(entry);
      // Only a command of the same kind as this one can be over its limit now, and only the oldest.
      const read = countsAsRead(entry);
      let ofItsKind = 0;
      for (const each of all) {
        ofItsKind += countsAsRead(each) === read ? 1 : 0;
      }
      let dropped: number | null = null;
      if (ofItsKind > limit) {
        const oldest = all.findIndex((each) => countsAsRead(each) === read);
        dropped = shows(all[oldest]!) ? all.slice(0, oldest).filter(shows).length : null;
        all.splice(oldest, 1);
      }
      return { added: true, shown: shows(entry), dropped };
    },
    merge(entries) {
      const first = all[0];
      const older = entries.filter((entry) => entry.id >= clearedBefore && (first === undefined || entry.id < first.id));
      // What is over a limit now is the oldest of its kind, so the entries here already all stay.
      const merged = withinLimits([...older.map(asNow), ...all]);
      const joined = merged.length > all.length;
      all = merged;
      changedBeforeRead = null;
      return joined;
    },
    clear(before) {
      clearedBefore = Math.max(clearedBefore, before);
      const left = all.filter((entry) => entry.id >= clearedBefore);
      const changed = left.length !== all.length;
      all = left;
      return changed;
    },
    changeAction(action) {
      changedBeforeRead?.set(action.id, action);
      all = all.map((entry) => (entry.action?.id === action.id ? { ...entry, action } : entry));
    },
    filterBy(chosen) {
      project = chosen;
    },
    visible() {
      return all.filter(shows);
    },
  };
}

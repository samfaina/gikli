// Whether the Log leaves out a commit the user acted on, as one whose menu was open while the log was read again. The log can be
// filtered by something else, read again or closed at each step of finding out, so this decides with no DOM, tested on its own
// (ADR-0014).

/** The commit the user acted on, and what the log can tell of it. `Asked` is what the log is filtered by, a new one each time. */
export interface SoughtCommit<Asked> {
  /** What the log is filtered by now, or null once it closed or shows another Repository. */
  asked(): Asked | null;
  /** Whether the commit is among those read. */
  isRead(): boolean;
  /** The read under way, if any. It never rejects. */
  reading(): Promise<unknown> | null;
  /** Whether a log filtered by `asked` cannot show the commit, as the core says. Rejects with a failure. */
  isExcluded(asked: Asked): Promise<boolean>;
  /** Reads pages until the commit comes or none is left, or until a read fails or is overtaken. */
  find(): Promise<unknown>;
  /** Whether the log is read to its last page, and holds some commit. */
  isReadToTheEnd(): boolean;
}

/**
 * Whether the log leaves `commit` out, as it is filtered once the answer is known: also once it closed or shows another Repository.
 * No when a read that failed leaves it unknown. Rejects with a failure from the core.
 */
export async function isLeftOut<Asked>(commit: SoughtCommit<Asked>): Promise<boolean> {
  for (;;) {
    while (!commit.isRead() && commit.reading() !== null) {
      await commit.reading();
    }
    const asked = commit.asked();
    if (asked === null) {
      return true;
    }
    if (commit.isRead()) {
      return false;
    }
    // Asked first, so that a commit that cannot come is not looked for through the whole history.
    const excluded = await commit.isExcluded(asked);
    if (commit.asked() !== asked) {
      continue;
    }
    if (excluded) {
      return true;
    }
    await commit.find();
    if (commit.asked() === asked && commit.reading() === null) {
      return !commit.isRead() && commit.isReadToTheEnd();
    }
  }
}

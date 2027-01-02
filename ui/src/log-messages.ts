// What the Log says above its commits: why the user's latest action failed, why its latest read did, and else what that read
// found, or, while the signal of a read shows over no commits, that it reads. An action and a read start and end in any order,
// so what each one takes away is decided here, with no DOM, and tested on its own (ADR-0014). The error of an action stays until
// the user's next action in the Log, and that of a read until a read ends well.

export interface LogMessages<Said> {
  /** The user acts in the Log: why the action before failed goes. */
  acted(): void;
  /** An action of the user failed, as `why` says. */
  actionFailed(why: Said): void;
  /**
   * The words of a read under way, as `words` says them, or none: they stand in for what the read before found, until the
   * signal of the read takes them away, as a read that ends may leave another one going on.
   */
  readShows(words: Said | null): void;
  /** A read ended well, with `standing` to say under the commits it brought, as that it found none, or nothing. */
  readEnded(standing: Said | null): void;
  /** A read failed, as `why` says. */
  readFailed(why: Said): void;
  /** The Log closes, or opens on another Repository. */
  clear(): void;
  /** What to show, in its order. */
  shown(): Said[];
}

export function createLogMessages<Said>(): LogMessages<Said> {
  let action: Said | null = null;
  let failedRead: Said | null = null;
  /** What the latest read that ended found, and the words of one under way. */
  let standing: Said | null = null;
  let reading: Said | null = null;

  return {
    acted() {
      action = null;
    },
    actionFailed(why) {
      action = why;
    },
    readShows(words) {
      reading = words;
    },
    readEnded(found) {
      standing = found;
      failedRead = null;
    },
    readFailed(why) {
      standing = null;
      failedRead = why;
    },
    clear() {
      action = null;
      failedRead = null;
      standing = null;
      reading = null;
    },
    shown() {
      return [action, failedRead, reading ?? standing].filter((said) => said !== null);
    },
  };
}

// What the Log says above its commits: why the user's latest action failed, why its latest read did, and else what that read says.
// An action and a read start and end in any order, so what each one takes away is decided here, with no DOM, and tested on its own
// (ADR-0014). The error of an action stays until the user's next action in the Log, and that of a read until a read ends well.

export interface LogMessages<Said> {
  /** The user acts in the Log: why the action before failed goes. */
  acted(): void;
  /** An action of the user failed, as `why` says. */
  actionFailed(why: Said): void;
  /** The Log starts a read of its commits, which `progress` says. It takes no error away. */
  reading(progress: Said): void;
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
  /** What the latest read says, and whether only that it goes on. */
  let read: { said: Said | null; goingOn: boolean } = { said: null, goingOn: false };

  return {
    acted() {
      action = null;
    },
    actionFailed(why) {
      action = why;
    },
    reading(progress) {
      read = { said: progress, goingOn: true };
    },
    readEnded(standing) {
      read = { said: standing, goingOn: false };
      failedRead = null;
    },
    readFailed(why) {
      read = { said: null, goingOn: false };
      failedRead = why;
    },
    clear() {
      action = null;
      failedRead = null;
      read = { said: null, goingOn: false };
    },
    shown() {
      // Behind the error of an action alone, that a read goes on goes unsaid. Under that of a read it shows, or the read that
      // tries again would look like nothing happens.
      const hidden = read.goingOn && action !== null && failedRead === null;
      return [action, failedRead, hidden ? null : read.said].filter((said) => said !== null);
    },
  };
}

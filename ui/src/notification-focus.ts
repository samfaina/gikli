// Where the focus goes when the notifications of a Project are drawn again while one of them held it: they are all drawn again
// whenever one comes, changes or goes, which takes the focus out of the page unless it is put somewhere. The view puts it, and this
// decides where, with no DOM, so the rule is tested on its own (ADR-0014).

/** Where the focus goes: back into the same notification, into another one, or past the notifications, where Tab would go next. */
export type NotificationFocus = { to: "same"; id: number } | { to: "other"; id: number } | { to: "past" };

/**
 * Where the focus goes once the notifications `shown` are drawn again, when the one with the id `focused` held it before. Shown in
 * the order of their ids, the one after it in that order takes its place when it goes, or the one before it when it was the last.
 */
export function focusOnRedraw(focused: number, shown: readonly number[]): NotificationFocus {
  if (shown.includes(focused)) {
    return { to: "same", id: focused };
  }
  const after = shown.filter((id) => id > focused);
  if (after.length > 0) {
    return { to: "other", id: Math.min(...after) };
  }
  const before = shown.filter((id) => id < focused);
  if (before.length > 0) {
    return { to: "other", id: Math.max(...before) };
  }
  return { to: "past" };
}

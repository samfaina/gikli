// TEMPORARY (#244): a trace of what changes the ticks of the commit panel, which the smoke test
// writes beside the screenshot of a case that fails. Removed before the PR is merged.

type Traced = { __gikliTrace?: string[] };

/** Adds `line` to the trace, with the time. */
export function trace(line: string): void {
  const traced = window as unknown as Traced;
  (traced.__gikliTrace ??= []).push(`${new Date().toISOString()} ${line}`);
}

/** What an event's target is, as the trace says it. */
export function describeTarget(target: EventTarget | null): string {
  if (!(target instanceof HTMLElement)) {
    return String(target);
  }
  const path = target.closest<HTMLElement>("[data-path]")?.dataset.path;
  const testId = target.closest<HTMLElement>("[data-testid]")?.dataset.testid;
  const tick = target.dataset.tick;
  const box = target instanceof HTMLInputElement ? ` checked=${target.checked}` : "";
  return `${target.tagName.toLowerCase()}${tick !== undefined ? ` tick=${tick}` : ""} testid=${testId} path=${path}${box} connected=${target.isConnected}`;
}

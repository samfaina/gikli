// TEMPORARY (#242): a trace of what chooses a branch in the log's branches pane and what moves the
// pane, which the smoke test writes beside the screenshot of a case that fails. Removed before the PR is merged.

type Traced = { __gikliTrace?: string[] };

/** Adds `line` to the trace, with the time. */
export function trace(line: string): void {
  const traced = window as unknown as Traced;
  const lines = (traced.__gikliTrace ??= []);
  lines.push(`${new Date().toISOString()} ${line}`);
  if (lines.length > 20000) {
    lines.splice(0, 10000);
  }
}

/** What an event's target is, as the trace says it. */
export function describeTarget(target: EventTarget | null): string {
  if (!(target instanceof Element)) {
    return String(target);
  }
  const named = target.closest<HTMLElement>("[data-name]")?.dataset.name;
  const testId = target.closest<HTMLElement>("[data-testid]")?.dataset.testid;
  return `${target.tagName.toLowerCase()} testid=${testId} name=${named} connected=${target.isConnected}`;
}

/** Where the log, the branches pane and the row of `smoke/rename` are on screen. */
export function where(): string {
  const top = (selector: string): string => {
    const found = document.querySelector(selector);
    return found === null ? "none" : String(Math.round(found.getBoundingClientRect().top));
  };
  const pane = document.querySelector<HTMLElement>('[data-testid="log-branches-list"]');
  const notifications = document.querySelector<HTMLElement>('[data-testid="notifications"]');
  return [
    `scrollY=${window.scrollY}`,
    `notifications=${notifications?.hidden ? "hidden" : Math.round(notifications?.getBoundingClientRect().height ?? -1)}`,
    `logTop=${top('[data-testid="log"]')}`,
    `paneTop=${top('[data-testid="log-branches-list"]')}`,
    `paneScroll=${pane?.scrollTop}`,
    `renameTop=${top('[data-testid="log-branches-list"] [data-name="smoke/rename"]')}`,
    `mainTop=${top('[data-testid="log-branches-list"] [data-name="main"]')}`,
  ].join(" ");
}

/** Traces every pointer event and scroll, with where things are. */
export function traceInput(): void {
  for (const type of ["pointerdown", "pointerup", "click"]) {
    document.addEventListener(
      type,
      (event) => trace(`${type} ${describeTarget(event.target)} trusted=${event.isTrusted} y=${(event as MouseEvent).clientY} ${where()}`),
      true,
    );
  }
  document.addEventListener("scroll", (event) => trace(`scroll ${describeTarget(event.target)} ${where()}`), true);
}

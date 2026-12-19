// What shows while no Project tab is in view, through the order in which the events of a start come (#467).

/** What the window holds at one moment: its tabs, whether one is in view, and whether a view of gikli is laid over it. */
export interface WindowTabs {
  tabs: number;
  inView: boolean;
  laidOver: boolean;
}

/**
 * A start, from the window as gikli opens it to every tab it opens. `Message` is why something the user did on the welcome screen
 * failed meanwhile.
 */
export class StartScreen<Message> {
  #ended = false;
  #welcomeDue = false;
  #said: Message | null = null;

  /** Whether what the window opens as it starts has opened. */
  get ended(): boolean {
    return this.#ended;
  }

  /**
   * Lets the welcome screen show while no tab is in view: until then it waits, so that it does not flash before the first tab.
   * True when it was still waiting.
   */
  allowWelcome(): boolean {
    const waited = !this.#welcomeDue;
    this.#welcomeDue = true;
    return waited;
  }

  /** Nothing is left to open. */
  end(): void {
    this.#ended = true;
    this.#welcomeDue = true;
  }

  /**
   * Which show: the strip of Project tabs while it has a tab, as its + would offer only what the welcome screen does; the welcome
   * screen while no tab is in view, once due. A view of gikli hides both.
   */
  shows({ tabs, inView, laidOver }: WindowTabs): { strip: boolean; welcome: boolean } {
    return { strip: !laidOver && tabs > 0, welcome: !laidOver && !inView && this.#welcomeDue };
  }

  /** Whether the focus goes to the tab in view: one that came into view while gikli starts, from under the user. */
  handsOverFocus(inView: boolean, welcomeHadFocus: boolean): boolean {
    return !this.#ended && inView && welcomeHadFocus;
  }

  say(message: Message): void {
    this.#said = message;
  }

  /** A tab took the welcome screen's place: what it said is over. */
  forget(): void {
    this.#said = null;
  }

  /** What the welcome screen said, for the reopened tab that is about to take its place. */
  takeSaid(): Message | null {
    const said = this.#said;
    this.#said = null;
    return said;
  }
}

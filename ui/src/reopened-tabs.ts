// Where each Project tab a start reopens goes in the strip, and which one comes into view. Their Projects open at once and each tab is
// added as soon as its own opening ends, in whatever order they end, while the user may open other tabs. The window adds them; this
// decides where, with no DOM, so the rule is tested on its own (ADR-0014).

/** The Project tabs a start reopens, as the record of the open tabs gives them. */
export class ReopenedTabs {
  readonly #record: readonly number[];
  /** The tab that comes into view as it is added, unless the user brought another into view before. */
  readonly #intoView: number | undefined;

  /** `record`: the ids of the tabs, in the order of the record; `front`: the tab that was in front, if any. */
  constructor(record: readonly number[], front: number | null) {
    this.#record = record;
    this.#intoView = front !== null && record.includes(front) ? front : record[0];
  }

  /**
   * Whether the tab `id`, added while no tab is in view, comes into view: the tab that was in front, or the first of the record when
   * none of them was, as soon as its Project opens or fails to, whichever tabs are added before it.
   */
  comesIntoView(id: number): boolean {
    return id === this.#intoView;
  }

  /**
   * The place in the strip, the ids of whose tabs are `strip` in order (null for the tab of a clone), where the tab `id` goes: a
   * reopened tab before the first tab that comes after it in the record and before every tab the user opened meanwhile, which the
   * core's record holds after the reopened ones; any other tab after every tab there.
   */
  place(id: number | null, strip: readonly (number | null)[]): number {
    const order = this.#order(id);
    const after = strip.findIndex((other) => this.#order(other) > order);
    return after === -1 ? strip.length : after;
  }

  /** Where the tab `id` comes in the record: after every reopened tab when it is not one of them. */
  #order(id: number | null): number {
    const index = id === null ? -1 : this.#record.indexOf(id);
    return index === -1 ? Infinity : index;
  }
}

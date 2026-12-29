// Which answers to the reads of a commit's details the card of the Log draws, and what it keeps of them from one drawing to
// the next. The reads are asynchronous and overtake one another, so this has no DOM and is tested on its own (ADR-0014);
// `log-details.ts` reads and draws.

/** One read of the details, to tell this of its answer. */
export interface DetailsRead {
  /** Whether to draw the details that came, which `said` puts in words: no later read began, and the card says otherwise. */
  answered(said: string): boolean;
  /** Whether to show that the read failed, which takes the details off the card: no later read began. */
  failed(): boolean;
}

export interface DetailsReads {
  begin(): DetailsRead;
  /** Another commit is selected, or none: nothing of the one before is drawn or waited for. */
  forget(): void;
  /** Whether the card has details drawn. */
  onScreen(): boolean;
  /** The list `list` of the commit shows all it has, and stays so however often the commit is drawn. */
  showWhole(list: string): void;
  isWhole(list: string): boolean;
}

export function detailsReads(): DetailsReads {
  let latest = 0;
  let drawn: string | null = null;
  const whole = new Set<string>();
  return {
    begin() {
      const mine = ++latest;
      return {
        answered(said) {
          if (mine !== latest || said === drawn) {
            return false;
          }
          drawn = said;
          return true;
        },
        failed() {
          if (mine !== latest) {
            return false;
          }
          drawn = null;
          return true;
        },
      };
    },
    forget() {
      latest += 1;
      drawn = null;
      whole.clear();
    },
    onScreen: () => drawn !== null,
    showWhole: (list) => void whole.add(list),
    isWhole: (list) => whole.has(list),
  };
}

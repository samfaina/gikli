// The plate of the selected rows of a list (List rows in DESIGN.md), which styles.css draws from the classes this puts on each row:
// `selected` on every selected row, `lead` on the main one, and `joins-above` and `joins-below` where the row next to it is selected
// too, so that rows selected together are drawn as one block. Which rows are selected, and which one leads, is up to each list.

/**
 * Marks `rows`, a list's rows as they show one under another, for their plates. A row that is never selected but shows between
 * others, as a folder between two files, goes among them, as it parts a block. A list with a single selection has its selected row
 * as the lead.
 */
export function showPlates(
  rows: readonly HTMLElement[],
  isSelected: (row: HTMLElement) => boolean,
  isLead: (row: HTMLElement) => boolean = isSelected,
): void {
  const selected = rows.map(isSelected);
  rows.forEach((row, index) => {
    const here = selected[index] === true;
    row.classList.toggle("selected", here);
    row.classList.toggle("lead", here && isLead(row));
    row.classList.toggle("joins-above", here && selected[index - 1] === true);
    row.classList.toggle("joins-below", here && selected[index + 1] === true);
  });
}

/**
 * Keeps the class `shows-lead` on `list`, which scrolls, while its lead is in view, so that the list shows a ring of its own when
 * the row with the keyboard's is out of it. The function it returns is to be called each time the lead or the rows change.
 */
export function watchLead(list: HTMLElement): () => void {
  const observer = new IntersectionObserver(
    (entries) => list.classList.toggle("shows-lead", entries.at(-1)?.isIntersecting === true),
    { root: list },
  );
  return () => {
    observer.disconnect();
    const lead = list.querySelector(".list-row.lead");
    if (lead === null) {
      list.classList.remove("shows-lead");
    } else {
      observer.observe(lead);
    }
  };
}

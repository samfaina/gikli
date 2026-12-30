// The bullets of refs in the Log, and what a row of its list draws of them: one bullet, the count of those left out and the
// subject, and on HEAD's commit its first tag too while there is room. `log-labels.ts` says which bullets a commit has and
// in what order, `log-row-fit.ts` what of them fits and `ref-card.ts` what their cards say; this draws them and measures them.

import type { CurrentBranch, LogRow } from "./core";
import { icon } from "./icons";
import { shownLabels, tagBesideHead, type ShownLabel } from "./log-labels";
import { cutForms, fitRow, type RowFit, type RowWidths } from "./log-row-fit";
import { bulletNote, countCard, type CardWords } from "./ref-card";
import { t } from "./strings";
import { giveCard, retitle, type DrawCard } from "./tooltip";

/** The parts of the summary of a row that has bullets. */
interface Summary {
  view: HTMLElement;
  /** The bullets of the commit, the first of them the one the row draws. */
  refs: ShownLabel[];
  first: HTMLElement;
  /** The tag drawn beside HEAD's bullet while there is room, or null when the row never draws one there. */
  tag: HTMLElement | null;
  count: HTMLElement;
  subject: HTMLElement;
  /** How many of the bullets the row draws, from the first. */
  drawn: number;
}

const summaries = new WeakMap<Element, Summary>();

/**
 * A ref as a line bullet, which says in its tooltip and to assistive technology what it is, and with a cloud the remote
 * branch it stands for too. With `whole`, its name is never cut: it breaks into lines inside the bullet.
 */
export function refBullet(shown: ShownLabel, whole = false): HTMLElement {
  const { label, head, upstream } = shown;
  const bullet = document.createElement("span");
  bullet.className = `log-label log-label-${label.kind}`;
  bullet.classList.toggle("log-label-on-head", head && label.kind !== "head");
  const name = document.createElement("span");
  name.className = "log-label-name";
  name.append(...(whole ? breakable(label.name) : [label.name]));
  bullet.append(name);
  if (upstream !== null) {
    bullet.append(icon("cloud"));
  }
  const said = saidOf(shown);
  bullet.title = said;
  bullet.setAttribute("role", "img");
  bullet.setAttribute("aria-label", said);
  return bullet;
}

/**
 * The bullet of `shown` on a row of the Log. The words of the row say where HEAD is, so the name of the bullet does not say
 * it again; its tooltip still does.
 */
function rowBullet(shown: ShownLabel): HTMLElement {
  const bullet = refBullet(shown);
  bullet.setAttribute("aria-label", saidOf({ ...shown, head: false }));
  return bullet;
}

/**
 * `name` as nodes that may break after each `/`, and where the browser breaks any name, as at a hyphen. A ref is no path: its
 * folders are not kept whole, as the last part of a branch is often wider than the card.
 */
function breakable(name: string): (Node | string)[] {
  return name.split(/(?<=\/)/).flatMap((part, index) => (index === 0 ? [part] : [document.createElement("wbr"), part]));
}

function saidOf({ label, head, upstream }: ShownLabel): string {
  if (label.kind === "head") {
    return label.name;
  }
  const keys = { local: "logRefBranch", remote: "logRefRemoteBranch", tag: "logRefTag" } as const;
  let said = t(keys[label.kind], { name: label.name });
  if (head) {
    said = t("logRefWhereHeadIs", { ref: said });
  }
  return upstream === null ? said : t("logRefAlso", { ref: said, upstream });
}

/** A part of a card, of `className`, that holds `parts`. */
function cardPart(className: string, ...parts: (Node | string)[]): HTMLElement {
  const part = document.createElement("div");
  part.className = className;
  part.append(...parts);
  return part;
}

/** The text of `words` of a card. */
const cardText = ({ key, values }: CardWords): string => t(key, values);

/** A bullet of a card: its name whole, and no tooltip of its own. */
function cardBullet(shown: ShownLabel): HTMLElement {
  const bullet = refBullet(shown, true);
  bullet.removeAttribute("title");
  return bullet;
}

/** Gives `owner`, on a row, a card drawn by `draw`, its bullets in the colour of the lane of that row. */
function giveRefCard(owner: HTMLElement, draw: DrawCard): void {
  giveCard(owner, (card, fits) => {
    // As the row declares it, naming the token, so that the colour follows the theme while the card is up.
    const lane = owner.closest<HTMLElement>(".log-row")?.style.getPropertyValue("--label-lane") ?? "";
    card.style.setProperty("--label-lane", lane);
    draw(card, fits);
  });
}

/** The card of a bullet of a row: the bullet with its whole name, and what it is. */
function giveBulletCard(bullet: HTMLElement, shown: ShownLabel): void {
  giveRefCard(bullet, (card) => {
    const note = bulletNote(shown).map(cardText);
    card.append(cardPart("ref-card-refs", cardBullet(shown)), cardPart("ref-card-note", note.join(" · ")));
  });
}

/** Draws in `card` the card of the refs `left` out of a row, listing fewer of them where the window has no room. */
function drawCountCard(card: HTMLElement, fits: () => boolean, left: ShownLabel[]): void {
  let content = countCard(left);
  for (;;) {
    const groups = content.groups.map(({ heading, refs }) =>
      cardPart(
        "ref-card-group",
        ...(heading === null ? [] : [cardPart("ref-card-heading", t(heading))]),
        cardPart("ref-card-refs", ...refs.map(cardBullet)),
      ),
    );
    const more = content.more === null ? [] : [cardPart("ref-card-note", cardText(content.more))];
    card.replaceChildren(cardPart("ref-card-title", cardText(content.title)), ...groups, ...more);
    const listed = content.groups.reduce((sum, group) => sum + group.refs.length, 0);
    if (listed === 1 || fits()) {
      return;
    }
    content = countCard(left, listed - 1);
  }
}

/** The bullets of the refs on `row`'s commit, with HEAD on `current`, then its subject. {@link fitSummaries} sizes them. */
export function summaryView(row: LogRow, current: CurrentBranch | null): HTMLElement {
  const view = document.createElement("span");
  view.className = "log-summary";
  const subject = document.createElement("span");
  subject.className = "log-subject";
  subject.textContent = row.subject;
  const refs = shownLabels(row.labels, current, row.upstreams);
  const [shown] = refs;
  if (shown === undefined) {
    view.append(subject);
    return view;
  }
  const first = rowBullet(shown);
  const beside = tagBesideHead(refs);
  const tag = beside === null ? null : refBullet(beside);
  const count = document.createElement("span");
  count.className = "log-ref-count";
  count.dataset.testid = "log-ref-count";
  count.setAttribute("role", "img");
  const summary: Summary = { view, refs, first, tag, count, subject, drawn: 1 };
  countLeftOut(summary, 1);
  giveBulletCard(first, shown);
  if (tag !== null) {
    giveBulletCard(tag, beside!);
  }
  giveRefCard(count, (card, fits) => drawCountCard(card, fits, refs.slice(summary.drawn)));
  view.append(first, ...(tag === null ? [] : [tag]), count, subject);
  summaries.set(view, summary);
  return view;
}

/** Has the count of `summary` say the bullets after the first `drawn`, or not show when there are none. */
function countLeftOut(summary: Summary, drawn: number): void {
  const { refs, count } = summary;
  summary.drawn = drawn;
  const left = refs.slice(drawn);
  count.hidden = left.length === 0;
  if (count.hidden) {
    return;
  }
  const more = left.length === 1 ? t("logMoreRefsOne") : t("logMoreRefsMany", { count: String(left.length) });
  const names = left.map(({ label, upstream }) => (upstream === null ? label.name : t("logRefAlso", { ref: label.name, upstream })));
  count.textContent = `+${left.length}`;
  count.setAttribute("aria-label", t("logMoreRefsNamed", { more, refs: names.join("; ") }));
  retitle(count, [more, ...names].join("\n"));
}

/**
 * Sizes the bullets and the subject of each row of `rows` for the width of its column, as `log-row-fit.ts` says. Reads
 * every row before writing to any, so that the rows are laid out as few times as can be.
 */
export function fitSummaries(rows: HTMLElement): void {
  const drawn = [...rows.querySelectorAll(".log-summary")].flatMap((view) => summaries.get(view) ?? []);
  // Every part as wide as it asks, to measure it.
  for (const summary of drawn) {
    summary.view.classList.add("log-summary-measuring");
    for (const [bullet, ref] of bulletsOf(summary)) {
      bullet.hidden = false;
      bullet.style.maxWidth = "";
      bullet.querySelector(".log-label-name")!.textContent = ref.label.name;
    }
    countLeftOut(summary, 1);
  }
  const fits = drawn.map((summary) => {
    const widths = widthsOf(summary);
    // A row out of view has no width to fit in, until the observer of the list sees it come back.
    return widths.column === 0 ? null : { widths, fit: fitRow(widths) };
  });
  drawn.forEach((summary, index) => {
    const measured = fits[index];
    summary.view.classList.remove("log-summary-measuring");
    if (measured != null) {
      applyFit(summary, measured.widths, measured.fit);
    }
  });
  cutNames(drawn);
  titleCutSubjects(rows);
}

/** Gives each subject of `rows` that is cut all of it as its tooltip, and takes it from one that shows whole. */
function titleCutSubjects(rows: HTMLElement): void {
  const subjects = [...rows.querySelectorAll<HTMLElement>(".log-subject")];
  const cut = subjects.map((subject) => subject.scrollWidth > subject.clientWidth);
  subjects.forEach((subject, index) => retitle(subject, cut[index] ? subject.textContent : null));
}

/**
 * A name that does not fit its bullet gives up its folders first, and its end after that, by the ellipsis of the bullet.
 * Tries the least of each with its mark before writing any, so that the rows are laid out as few times as can be.
 */
function cutNames(drawn: Summary[]): void {
  const overflows = (name: HTMLElement): boolean => name.scrollWidth > name.clientWidth;
  const cut = drawn.flatMap((summary) =>
    bulletsOf(summary).flatMap(([bullet, ref]) => {
      const name = bullet.querySelector<HTMLElement>(".log-label-name")!;
      const short = overflows(name) ? cutForms(ref.label.name) : null;
      return short === null ? [] : [{ name, short }];
    }),
  );
  for (const { name, short } of cut) {
    name.textContent = short.least;
  }
  const noRoom = cut.map(({ name }) => overflows(name));
  cut.forEach(({ name, short }, index) => {
    name.textContent = noRoom[index] ? short.leaf : short.marked;
  });
}

/** The bullets of `summary`, each with its ref. */
function bulletsOf({ first, tag, refs }: Summary): [HTMLElement, ShownLabel][] {
  return tag === null ? [[first, refs[0]!]] : [[first, refs[0]!], [tag, refs[1]!]];
}

function widthsOf({ view, refs, first, tag, count, subject }: Summary): RowWidths {
  const px = (value: string): number => parseFloat(value) || 0;
  const width = (part: Element | null): number => part?.getBoundingClientRect().width ?? 0;
  const style = getComputedStyle(view);
  const bullet = getComputedStyle(first);
  const cloud = first.querySelector(".icon");
  const counted = count.hidden ? 0 : width(count);
  return {
    column: width(view),
    gap: px(style.columnGap),
    bullet: width(first),
    head: refs[0]!.head,
    cloud: cloud === null ? 0 : width(cloud) + px(bullet.columnGap),
    tag: tag === null ? null : width(tag),
    count: counted,
    // Its figures are tabular, so the count of one less is never wider.
    countBesideTag: refs.length > 2 ? counted : 0,
    subject: width(subject),
    leastBullet: px(style.getPropertyValue("--size-log-bullet-min")),
    leastSubject: px(style.getPropertyValue("--size-log-subject-min")),
    bulletEdges: px(bullet.paddingLeft) + px(bullet.paddingRight) + px(bullet.borderLeftWidth) + px(bullet.borderRightWidth),
  };
}

function applyFit(summary: Summary, widths: RowWidths, fit: RowFit): void {
  const { first, tag } = summary;
  if (tag !== null) {
    tag.hidden = !fit.tag;
  }
  first.hidden = fit.bullet === 0;
  if (fit.bullet < widths.bullet) {
    first.style.maxWidth = `${fit.bullet}px`;
  }
  countLeftOut(summary, fit.tag ? 2 : first.hidden ? 0 : 1);
}

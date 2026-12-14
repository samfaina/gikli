// The modal dialog, the one way a question or a form opens over the window: a card in the middle of the window over the scrim.
// It takes the focus, holds it until it closes, as nothing outside it can be reached meanwhile, does on Escape what its safest
// action does, and gives the focus back where it was. The shortcuts of the tabs wait while one shows. A form in it starts on the
// field the user has to fill, and Ctrl+Enter, Cmd+Enter on a Mac, saves it from anywhere in it, unless its primary action is a
// danger one. A dialog of a Project tab shows only while its tab is in view: one that opens, or is open, while its tab is out of
// view waits for the tab to come back.

import { announcePrimaryActionShortcut, isPrimaryActionShortcut } from "./dom";
import { shortcutRuns, startingField, takesShortcut } from "./modal-form";

/** A modal dialog open, on screen or waiting for its Project tab to come into view. */
interface OpenDialog {
  /** What its safest action does, as Escape: it may leave the dialog open, as while its action runs. */
  dismiss: () => void;
  /** Takes it off the screen without closing it, as its tab left the view. */
  setAside: () => void;
  /** Shows it again, as its tab came back into view. */
  showAgain: () => void;
}

/** The modal dialogs open now, on screen or waiting, in the order they last showed: the last on screen is on top. */
const openDialogs = new Map<HTMLDialogElement, OpenDialog>();

/** Those of {@link openDialogs} that wait for their Project tab to come into view. */
const waiting = new Set<HTMLDialogElement>();

/** Forgets the dialogs that left the page while open, as with the tab they were in: they no longer hold anything. */
function forgetRemoved(): void {
  for (const dialog of [...openDialogs.keys()]) {
    if (!dialog.isConnected) {
      openDialogs.delete(dialog);
      waiting.delete(dialog);
    }
  }
}

/** Whether a modal dialog shows, which holds the shortcuts of the tabs. One that waits for its tab holds nothing. */
export function isModalOpen(): boolean {
  forgetRemoved();
  return [...openDialogs.keys()].some((dialog) => !waiting.has(dialog));
}

/** Does what the safest action of every modal dialog open does, as before the window closes. */
export function closeModals(): void {
  forgetRemoved();
  for (const { dismiss } of [...openDialogs.values()]) {
    dismiss();
  }
}

/** Whether `dialog` is out of view, as in a Project tab not in view, or under Settings: it does not show then. */
function outOfView(dialog: HTMLDialogElement): boolean {
  return dialog.parentElement?.closest("[hidden]") != null;
}

/**
 * Sets aside each dialog on screen whose tab left the view, as a `<dialog>` shown as modal holds the whole window even where it
 * does not show, and shows again each waiting one whose tab came back.
 */
function followTabs(): void {
  forgetRemoved();
  // Over a copy, as a dialog that shows again goes last.
  for (const [dialog, { setAside, showAgain }] of [...openDialogs]) {
    if (waiting.has(dialog) && !outOfView(dialog)) {
      waiting.delete(dialog);
      showAgain();
    } else if (!waiting.has(dialog) && outOfView(dialog)) {
      waiting.add(dialog);
      setAside();
    }
  }
}

// What shows changes with the `hidden` of the views, as when another tab comes into view.
new MutationObserver(followTabs).observe(document.documentElement, { attributes: true, attributeFilter: ["hidden"], subtree: true });

/** The dialog on top of those on screen, the one shown last, or null when none shows. */
function onTop(): OpenDialog | null {
  forgetRemoved();
  return [...openDialogs].filter(([dialog]) => dialog.open && !waiting.has(dialog)).at(-1)?.[1] ?? null;
}

// Escape does what the safest action of the dialog on top does also when the focus left the dialog for the page behind it, as when
// the button that had it became disabled while its action runs. The browser would take it as a request to close the dialog, and on
// a second one with no click between close the dialog whatever the page says: the dialog would show again only in its `close`
// event, a moment later, with the focus moved (#397). One from in the dialog was handled there already.
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) {
    return;
  }
  const top = onTop();
  if (top !== null) {
    event.preventDefault();
    top.dismiss();
  }
});

/** Puts the focus on `target`, and says whether it took it. */
function focusOn(target: Element | null): boolean {
  if (!(target instanceof HTMLElement) || !target.isConnected || target === document.body) {
    return false;
  }
  target.focus();
  return document.activeElement === target;
}

/** The fields of a form, as a form in a modal dialog has them. */
type Field = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

/** The form in `dialog`, if it holds one: a question with only buttons, as Rollback, is no form. */
function formIn(dialog: HTMLDialogElement): HTMLFormElement | null {
  return dialog.querySelector("form");
}

/**
 * The field a form in `dialog` starts on (see {@link startingField}), whose `aria-required` says that saving needs it. Null
 * when the dialog holds no form, or a form with no field the user can reach.
 */
function formStart(dialog: HTMLDialogElement): Field | null {
  const fields = [...(formIn(dialog)?.querySelectorAll<Field>("input, textarea, select") ?? [])];
  const start = startingField(
    fields.map((field) => ({
      reachable: !field.disabled && field.closest("[hidden]") === null,
      required: field.getAttribute("aria-required") === "true",
      empty: field.value === "",
      autofocus: field.autofocus,
    })),
  );
  return start === null ? null : fields[start]!;
}

/** The primary action of the form in `dialog`, its primary submit button, and what Ctrl+Enter depends on; null with no form. */
function primaryAction(dialog: HTMLDialogElement): { button: HTMLButtonElement; shown: boolean; danger: boolean; enabled: boolean } | null {
  const button = formIn(dialog)?.querySelector<HTMLButtonElement>('button.button-primary[type="submit"]') ?? null;
  return button === null
    ? null
    : { button, shown: button.closest("[hidden]") === null, danger: button.classList.contains("button-danger"), enabled: !button.disabled };
}

export interface ModalDialog {
  /**
   * Opens the dialog over the window. A form in it starts on its first field that is empty and that saving needs, marked with
   * `aria-required`, or else on its first field, the text in it selected; a dialog with no form, or a form with no field, starts
   * on `focus`, its safest action. When it closes, the focus goes back to what had it before, or, when that cannot take it any
   * more, as when the rows it was on were drawn again, to what `returnTo` finds then. Open already, it only takes the focus again.
   */
  open(focus: HTMLElement, returnTo?: () => HTMLElement | null): void;
  /** Closes the dialog with `returnValue`, giving the focus back at once. */
  close(returnValue?: string): void;
  /** Whether the dialog is open, on screen or waiting for its tab to come into view. */
  isOpen(): boolean;
}

/**
 * Makes `dialog` a modal dialog, which calls `closed` with its return value each time it closes: by {@link ModalDialog.close}, or
 * by Escape, which leaves the return value as it was. Escape, and closing the window, do what `dismiss` does, the dialog's safest
 * action, which by default closes it: a dialog can stay open then, as while its action runs.
 */
export function modalDialog(dialog: HTMLDialogElement, closed: (returnValue: string) => void = () => {}, dismiss?: () => void): ModalDialog {
  /** What had the focus before the dialog opened, and what finds where it goes back when that is gone; null while closed. */
  let opener: { before: Element | null; returnTo: (() => HTMLElement | null) | undefined } | null = null;
  /** What had the focus in the dialog when it was set aside, which takes it again when the dialog shows again. */
  let focusedAside: Element | null = null;
  /** Whether the dialog is being set aside, so that its `close` event does not close it. */
  let settingAside = false;
  /** Where the dialog starts when it shows: what {@link ModalDialog.open} was given, until it shows. */
  let start: HTMLElement | null = null;

  /** Shows the dialog over the window, on top of any other on screen. */
  const showOnTop = (): void => {
    dialog.showModal();
    const open = openDialogs.get(dialog);
    if (open !== undefined) {
      openDialogs.delete(dialog);
      openDialogs.set(dialog, open);
    }
  };

  /** Ends what opening the dialog started, once whichever way it closed. */
  const finish = (): void => {
    if (opener === null) {
      return;
    }
    const { before, returnTo } = opener;
    opener = null;
    openDialogs.delete(dialog);
    waiting.delete(dialog);
    focusedAside = null;
    start = null;
    if (!focusOn(before)) {
      focusOn(returnTo?.() ?? null);
    }
    closed(dialog.returnValue);
  };
  // The event comes a moment after the dialog closed, by when it can have opened again, for what closing it started. A dialog set
  // aside as its tab left the view stays open.
  dialog.addEventListener("close", () => {
    if (settingAside) {
      settingAside = false;
      return;
    }
    // One that left the page, as with the tab it was in, holds nothing any more.
    if (dialog.open || waiting.has(dialog) || opener === null || !dialog.isConnected) {
      return;
    }
    // Closed by the browser rather than by `close`, which ends at once: as on a second request to close it with no click between,
    // which Escape no longer makes, as the page takes it wherever the focus is. It does what Escape does, and shows again when
    // that keeps it open, with the focus on what in it takes it first.
    safest();
    if (opener !== null && !dialog.open && !waiting.has(dialog)) {
      showOnTop();
    }
  });
  const safest = (): void => (dismiss ?? (() => modal.close()))();
  // Escape does what the safest action does, which may leave the dialog open, as while its action runs: the browser itself would
  // close the dialog on a second Escape with no click between, whatever the page says. One while the focus is out of the dialog
  // reaches the document, which takes it the same way.
  dialog.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !event.isComposing && !event.defaultPrevented) {
      event.preventDefault();
      safest();
    }
  });
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    safest();
  });
  // A form in the dialog submits itself only, never a form the dialog was placed in, as the commit panel.
  dialog.addEventListener("submit", (event) => event.stopPropagation());
  // Ctrl+Enter does what a click on the primary action does, from any field or button of the form: nothing while the action is
  // disabled, as during a save. It never reaches the focused button, which could take it for Enter, so with no such action, as
  // in a question or a form whose primary action is a danger one, it does nothing.
  dialog.addEventListener("keydown", (event) => {
    if (!isPrimaryActionShortcut(event)) {
      return;
    }
    event.preventDefault();
    const primary = primaryAction(dialog);
    if (primary !== null && shortcutRuns(primary, event.repeat)) {
      primary.button.click();
    }
  });

  /** Puts the focus where the dialog starts, `focus` unless a form in it starts on one of its fields. */
  const focusStart = (focus: HTMLElement): void => {
    const field = formStart(dialog);
    (field ?? focus).focus();
    if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) {
      field.select();
    }
  };

  /** Shows the dialog over the window, with the focus where it starts. */
  const show = (focus: HTMLElement): void => {
    start = null;
    showOnTop();
    focusStart(focus);
  };

  const modal: ModalDialog = {
    open(focus, returnTo) {
      if (opener !== null) {
        if (waiting.has(dialog)) {
          start = focus;
        } else {
          focusStart(focus);
        }
        return;
      }
      opener = { before: document.activeElement, returnTo };
      openDialogs.set(dialog, {
        dismiss: safest,
        setAside: () => {
          focusedAside = dialog.contains(document.activeElement) ? document.activeElement : null;
          if (dialog.open) {
            settingAside = true;
            dialog.close();
          }
        },
        showAgain: () => {
          if (start !== null) {
            show(start);
          } else {
            showOnTop();
            focusOn(focusedAside);
          }
          focusedAside = null;
        },
      });
      const primary = primaryAction(dialog);
      if (primary !== null && takesShortcut(primary)) {
        announcePrimaryActionShortcut(primary.button);
      }
      // Out of view, it waits for its tab, which it would otherwise hold without showing.
      if (outOfView(dialog)) {
        waiting.add(dialog);
        start = focus;
        return;
      }
      show(focus);
    },
    close(returnValue) {
      waiting.delete(dialog);
      if (dialog.open) {
        dialog.close(returnValue);
      } else if (returnValue !== undefined) {
        dialog.returnValue = returnValue;
      }
      finish();
    },
    isOpen: () => opener !== null,
  };
  return modal;
}

/**
 * A modal dialog made in code, with `card` in it as the card in the middle, `title` as its title and `description`, if
 * given, as what it says. Place `dialog` anywhere in the page: it shows over the window when it opens. `closed` and `dismiss`
 * are as {@link modalDialog} takes them.
 */
export function createModalDialog(
  testId: string,
  card: HTMLElement,
  {
    title,
    description,
    closed,
    dismiss,
  }: { title: HTMLElement; description?: HTMLElement; closed?: (returnValue: string) => void; dismiss?: () => void },
): ModalDialog & { dialog: HTMLDialogElement } {
  const dialog = document.createElement("dialog");
  dialog.className = "modal";
  dialog.dataset.testid = testId;
  made += 1;
  title.id = `${testId}-title-${made}`;
  title.classList.add("modal-title");
  dialog.setAttribute("aria-labelledby", title.id);
  if (description !== undefined) {
    description.id = `${testId}-description-${made}`;
    dialog.setAttribute("aria-describedby", description.id);
  }
  card.classList.add("modal-dialog");
  dialog.append(card);
  return { dialog, ...modalDialog(dialog, closed, dismiss) };
}

/** Counts the dialogs made in code, so that each title has an identifier of its own. */
let made = 0;

/** A field of a form in a modal dialog, its name above it. */
export function modalField(name: string, input: HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement): HTMLLabelElement {
  const label = document.createElement("label");
  label.className = "modal-field";
  const text = document.createElement("span");
  text.className = "modal-field-name";
  text.textContent = name;
  label.append(text, input);
  return label;
}

/** Where a form in a modal dialog says why it could not do what it was asked: an error message, read out when it shows. */
export function modalError(testId: string): HTMLParagraphElement {
  const message = document.createElement("p");
  message.className = "message-error";
  message.dataset.testid = testId;
  message.setAttribute("role", "alert");
  return message;
}

/** A checkbox of a form in a modal dialog, its text after it. */
export function modalCheck(input: HTMLInputElement, text: string): HTMLLabelElement {
  const label = document.createElement("label");
  label.className = "modal-check";
  label.append(input, document.createTextNode(text));
  return label;
}

/** The actions of a modal dialog, at its bottom right: give the primary one last. */
export function modalActions(...buttons: HTMLButtonElement[]): HTMLDivElement {
  const actions = document.createElement("div");
  actions.className = "modal-actions";
  actions.append(...buttons);
  return actions;
}

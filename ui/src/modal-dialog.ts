// The modal dialog, the one way a question or a form opens over the window: a card in the middle of the window over the scrim.
// It takes the focus, holds it until it closes, as nothing outside it can be reached meanwhile, does on Escape what its safest
// action does, and gives the focus back where it was. The shortcuts of the tabs wait while one shows. A form in it starts on the
// field the user has to fill, and Ctrl+Enter, Cmd+Enter on a Mac, saves it from anywhere in it, unless its primary action is a
// danger one. A dialog of a Project tab shows only while its tab is in view: one that opens, or is open, while its tab is out of
// view waits for the tab to come back. What the order of events decides of that and of closing is in `tab-lifecycle.ts`; this
// shows, focuses and listens.

import { announcePrimaryActionShortcut, isPrimaryActionShortcut } from "./dom";
import { shortcutRuns, startingField, startingSelection, takesShortcut } from "./modal-form";
import { paneButtonFor } from "./side-pane";
import { modalShowing } from "./tab-lifecycle";

/** A modal dialog open, on screen or waiting for its Project tab to come into view. */
interface OpenDialog {
  /** What its safest action does, as Escape: it may leave the dialog open, as while its action runs. */
  dismiss: () => void;
  /** Takes it off the screen without closing it, as its tab left the view. */
  setAside: () => void;
  /** Shows it again, as its tab came back into view. */
  showAgain: () => void;
  /** Whether it waits for its Project tab to come into view. */
  waits: () => boolean;
}

/** The modal dialogs open now, on screen or waiting, in the order they last showed: the last on screen is on top. */
const openDialogs = new Map<HTMLDialogElement, OpenDialog>();

/** Forgets the dialogs that left the page while open, as with the tab they were in: they no longer hold anything. */
function forgetRemoved(): void {
  for (const dialog of [...openDialogs.keys()]) {
    if (!dialog.isConnected) {
      openDialogs.delete(dialog);
    }
  }
}

/** Whether a modal dialog shows, which holds the shortcuts of the tabs. One that waits for its tab holds nothing. */
export function isModalOpen(): boolean {
  forgetRemoved();
  return [...openDialogs.values()].some(({ waits }) => !waits());
}

/** Calls `changed` each time a modal dialog may have opened, closed, or been set aside with its tab: {@link isModalOpen} says. */
export function onModalsChange(changed: () => void): void {
  new MutationObserver(changed).observe(document.body, { attributes: true, attributeFilter: ["open"], subtree: true });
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
  for (const [dialog, { setAside, showAgain, waits }] of [...openDialogs]) {
    if (waits() && !outOfView(dialog)) {
      showAgain();
    } else if (!waits() && outOfView(dialog)) {
      setAside();
    }
  }
}

// What shows changes with the `hidden` of the views, as when another tab comes into view.
new MutationObserver(followTabs).observe(document.documentElement, { attributes: true, attributeFilter: ["hidden"], subtree: true });

/** The dialog on top of those on screen, the one shown last, or null when none shows. */
function onTop(): OpenDialog | null {
  forgetRemoved();
  return [...openDialogs].filter(([dialog, { waits }]) => dialog.open && !waits()).at(-1)?.[1] ?? null;
}

// Escape does what the safest action of the dialog on top does, which may leave the dialog open, as while its action runs, wherever
// the focus is: in the dialog, or on the page behind it once the button that had it became disabled. The browser would take it as a
// request to close the dialog, and on a second one with no click between close the dialog whatever the page says: the dialog would
// show again only in its `close` event, a moment later, with the focus moved (#397).
document.addEventListener("keydown", (event) => {
  if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) {
    return;
  }
  const top = onTop();
  if (top !== null) {
    event.preventDefault();
    // Held down, it dismisses one dialog, not the one under it too, as the blocked checkout under the question it asks.
    if (!event.repeat) {
      top.dismiss();
    }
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
type Field = HTMLInputElement | HTMLTextAreaElement | HTMLButtonElement;

/** The form in `dialog`, if it holds one: a question with only buttons, as Rollback, is no form. */
function formIn(dialog: HTMLDialogElement): HTMLFormElement | null {
  return dialog.querySelector("form");
}

/**
 * The field a form in `dialog` starts on (see {@link startingField}), whose `aria-required` says that saving needs it. Null
 * when the dialog holds no form, or a form with no field the user can reach.
 */
function formStart(dialog: HTMLDialogElement): Field | null {
  const fields = [...(formIn(dialog)?.querySelectorAll<Field>("input, textarea, .select") ?? [])];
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
   * `aria-required`, or else on its first field, the text of a single-line one selected and the caret at the end of the text of
   * a multi-line one; a dialog with no form, or a form with no field, starts on `focus`, its safest action. When it closes, the
   * focus goes back to what had it before, or, when that cannot take it any more, as when the rows it was on were drawn again,
   * to what `returnTo` finds then. Open already, it only takes the focus again.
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
  const showing = modalShowing<HTMLElement>();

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
    if (!showing.closes() || opener === null) {
      return;
    }
    const { before, returnTo } = opener;
    opener = null;
    openDialogs.delete(dialog);
    // What had it can be in a side pane put away meanwhile, as a narrower window does: its button then takes it.
    if (!focusOn(before) && !focusOn(paneButtonFor(before))) {
      focusOn(returnTo?.() ?? null);
    }
    closed(dialog.returnValue);
  };
  // The event comes a moment after the dialog closed, by when it can have opened again, for what closing it started. A dialog set
  // aside as its tab left the view stays open.
  dialog.addEventListener("close", () => {
    // Also ignored: one that left the page, as with the tab it was in, which holds nothing any more.
    if (showing.closeEvent(dialog.open, dialog.isConnected) === "ignore") {
      return;
    }
    // Closed by the browser rather than by `close`, which ends at once: as on a second request to close it with no click between,
    // which Escape no longer makes, as the page takes it wherever the focus is. It does what Escape does, and shows again when
    // that keeps it open, with the focus on what in it takes it first.
    safest();
    if (showing.reshows(dialog.open)) {
      showOnTop();
    }
  });
  const safest = (): void => (dismiss ?? (() => modal.close()))();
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
    if (!(field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement)) {
      return;
    }
    if (startingSelection({ multiline: field instanceof HTMLTextAreaElement }) === "all") {
      field.select();
    } else {
      // The field can hold a caret or a selection from the last time, and a text longer than it shows from the top.
      field.setSelectionRange(field.value.length, field.value.length);
      field.scrollTop = field.scrollHeight;
    }
  };

  /** Shows the dialog over the window, with the focus where it starts. */
  const show = (focus: HTMLElement): void => {
    showOnTop();
    focusStart(focus);
  };

  const modal: ModalDialog = {
    open(focus, returnTo) {
      if (!showing.isOpen()) {
        opener = { before: document.activeElement, returnTo };
        openDialogs.set(dialog, {
          dismiss: safest,
          setAside: () => {
            const focused = dialog.contains(document.activeElement) ? (document.activeElement as HTMLElement) : null;
            if (showing.leavesView(dialog.open, focused)) {
              dialog.close();
            }
          },
          showAgain: () => {
            const again = showing.comesBack();
            if (again === null) {
              return;
            }
            if ("start" in again) {
              show(again.start);
            } else {
              showOnTop();
              focusOn(again.focused);
            }
          },
          waits: showing.waits,
        });
        const primary = primaryAction(dialog);
        if (primary !== null && takesShortcut(primary)) {
          announcePrimaryActionShortcut(primary.button);
        }
      }
      // Out of view, it waits for its tab, which it would otherwise hold without showing.
      switch (showing.opens(focus, outOfView(dialog))) {
        case "show":
          show(focus);
          break;
        case "focus":
          focusStart(focus);
          break;
      }
    },
    close(returnValue) {
      if (dialog.open) {
        dialog.close(returnValue);
      } else if (returnValue !== undefined) {
        dialog.returnValue = returnValue;
      }
      finish();
    },
    isOpen: showing.isOpen,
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
export function modalField(name: string, input: HTMLInputElement | HTMLTextAreaElement | HTMLButtonElement): HTMLLabelElement {
  const label = document.createElement("label");
  label.className = "modal-field";
  const text = document.createElement("span");
  text.className = "modal-field-name";
  text.textContent = name;
  label.append(text, input);
  return label;
}

/** Where a form in a modal dialog says why it could not do what it was asked: a message in place, read out when it shows. */
export function modalError(testId: string): HTMLDivElement {
  const message = document.createElement("div");
  message.className = "modal-message";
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

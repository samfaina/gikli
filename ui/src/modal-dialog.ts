// The modal dialog, the one way a question or a form opens over the window: a card in the middle of the window over the scrim.
// It takes the focus, holds it until it closes, as nothing outside it can be reached meanwhile, closes with Escape, and gives
// the focus back where it was. The shortcuts of the tabs wait while one is open.

/** The modal dialogs open now, each with what closes it. */
const openDialogs = new Map<HTMLDialogElement, () => void>();

/** Forgets the dialogs that left the page while open, as with the tab they were in: they no longer hold anything. */
function forgetRemoved(): void {
  for (const dialog of [...openDialogs.keys()]) {
    if (!dialog.isConnected) {
      openDialogs.delete(dialog);
    }
  }
}

/** Whether a modal dialog is open, which holds the shortcuts of the tabs. */
export function isModalOpen(): boolean {
  forgetRemoved();
  return openDialogs.size > 0;
}

/** Closes every modal dialog open, each as its safest action does, as before the window closes. */
export function closeModals(): void {
  forgetRemoved();
  for (const close of [...openDialogs.values()]) {
    close();
  }
}

/** Puts the focus on `target`, and says whether it took it. */
function focusOn(target: Element | null): boolean {
  if (!(target instanceof HTMLElement) || !target.isConnected || target === document.body) {
    return false;
  }
  target.focus();
  return document.activeElement === target;
}

export interface ModalDialog {
  /**
   * Opens the dialog over the window with the focus on `focus`. When it closes, the focus goes back to what had it before,
   * or, when that cannot take it any more, as when the rows it was on were drawn again, to what `returnTo` finds then.
   */
  open(focus: HTMLElement, returnTo?: () => HTMLElement | null): void;
  /** Closes the dialog with `returnValue`, giving the focus back at once. */
  close(returnValue?: string): void;
  /** Whether the dialog is open. */
  isOpen(): boolean;
}

/**
 * Makes `dialog` a modal dialog, which calls `closed` with its return value each time it closes: by {@link ModalDialog.close}
 * or by Escape, which leaves the return value as it was.
 */
export function modalDialog(dialog: HTMLDialogElement, closed: (returnValue: string) => void = () => {}): ModalDialog {
  /** What had the focus before the dialog opened, and what finds where it goes back when that is gone; null while closed. */
  let opener: { before: Element | null; returnTo: (() => HTMLElement | null) | undefined } | null = null;

  /** Ends what opening the dialog started, once whichever way it closed. */
  const finish = (): void => {
    if (opener === null) {
      return;
    }
    const { before, returnTo } = opener;
    opener = null;
    openDialogs.delete(dialog);
    if (!focusOn(before)) {
      focusOn(returnTo?.() ?? null);
    }
    closed(dialog.returnValue);
  };
  // Escape closes the dialog without a call; the event comes a moment after, as after a call, by when the dialog can have
  // opened again, for what closing it started.
  dialog.addEventListener("close", () => {
    if (!dialog.open) {
      finish();
    }
  });

  const modal: ModalDialog = {
    open(focus, returnTo) {
      if (dialog.open) {
        focus.focus();
        return;
      }
      opener = { before: document.activeElement, returnTo };
      openDialogs.set(dialog, () => modal.close());
      dialog.showModal();
      focus.focus();
    },
    close(returnValue) {
      if (dialog.open) {
        dialog.close(returnValue);
      }
      finish();
    },
    isOpen: () => dialog.open,
  };
  return modal;
}

/**
 * A modal dialog made in code, with `card` in it as the card in the middle, `title` as its title and `description`, if
 * given, as what it says. Place `dialog` anywhere in the page: it shows over the window when it opens.
 */
export function createModalDialog(
  testId: string,
  card: HTMLElement,
  { title, description, closed }: { title: HTMLElement; description?: HTMLElement; closed?: (returnValue: string) => void },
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
  return { dialog, ...modalDialog(dialog, closed) };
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

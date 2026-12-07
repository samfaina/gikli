// What the dialogs of a Project tab, and its branch selector, learn of their tab closing. Closing a tab while long operations run
// in its Project cancels them first: from the moment the cancels are sent until the tab is taken out of the window or kept, the tab
// is closing, and what an action of its dialogs ends with meanwhile waits to see which.

/** What a dialog of a Project tab asks its tab once its action ended, before it shows, reads again or opens anything for it. */
export interface ClosingTab {
  /**
   * Waits, while its tab is closing, until the tab closed or stayed, and says whether it is still open. What an action ended with
   * applies only then, as if it had just ended, and not at all once the tab closed. While no close is under way, it says so at once.
   */
  settled(): Promise<boolean>;
}

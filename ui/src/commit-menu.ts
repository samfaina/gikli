// The menu of a commit in the log. Each action is an entry of COMMIT_ACTIONS, or, for one that acts
// on the Repository the log shows, one the log gives the menu, so later actions on commits add theirs
// there.

import { createFloatingMenu } from "./floating-list";
import { t } from "./strings";

/** An action of the commit menu: on the one commit selected, and disabled while several are, unless it acts on several. */
export type CommitAction = {
  /** The `data-testid` of its item. */
  testId: string;
  /** The text of its item. */
  label(): string;
  /** Whether it can act on the selected commits `hashes`. Its item is disabled when it cannot. */
  enabled?(hashes: string[]): boolean;
  /** Whether it applies to the selected commits `hashes` at all. Its item is left out of the menu when it does not. */
  offered?(hashes: string[]): boolean;
} & (
  | {
      several?: false;
      /** Acts on the commit `hash`. A rejection shows as an error in the log. */
      run(hash: string): Promise<void>;
    }
  | {
      several: true;
      /** Acts on every selected commit, `hashes`, newest first, at once. A rejection shows as an error in the log. */
      run(hashes: string[]): Promise<void>;
    }
);

/** The actions of the commit menu that need nothing but the commit, in the order they show. */
export const COMMIT_ACTIONS: CommitAction[] = [
  {
    testId: "commit-copy-hash",
    label: () => t("logCommitMenuCopyHash"),
    run: (hash) => navigator.clipboard.writeText(hash),
  },
];

/** The menu of the selected commits, which one log has at a time. */
export interface CommitMenu {
  /** Opens the menu of the commits `hashes`, newest first, at the point `x`, `y`; the focus goes back to `from` on Escape. */
  open(hashes: string[], x: number, y: number, from: HTMLElement): void;
}

/** The commit menu, added to `container`, with `actions` after {@link COMMIT_ACTIONS}. An action that fails tells `failed`. */
export function createCommitMenu(container: HTMLElement, failed: (error: unknown) => void, actions: CommitAction[] = []): CommitMenu {
  const menu = document.createElement("div");
  menu.className = "context-menu";
  menu.dataset.testid = "commit-menu";
  menu.setAttribute("role", "menu");
  container.append(menu);
  const floating = createFloatingMenu(menu);

  function open(hashes: string[], x: number, y: number, from: HTMLElement): void {
    const offered = [...COMMIT_ACTIONS, ...actions].filter((action) => action.offered?.(hashes) !== false);
    const items = offered.map((action) => {
      const item = document.createElement("button");
      item.type = "button";
      item.dataset.testid = action.testId;
      item.setAttribute("role", "menuitem");
      item.textContent = action.label();
      item.disabled = (hashes.length > 1 && action.several !== true) || action.enabled?.(hashes) === false;
      item.addEventListener("click", () => {
        floating.close();
        from.focus();
        const [first] = hashes;
        const run = action.several === true ? action.run(hashes) : first === undefined ? null : action.run(first);
        run?.catch(failed);
      });
      return item;
    });
    menu.replaceChildren(...items);
    floating.open({ x, y, from: () => from });
  }

  return { open };
}

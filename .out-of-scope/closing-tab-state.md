# A visible closing state for a Project tab

A Project tab that is closing does not look or behave differently from an open one: it has no "Closing…" marker, the question on
closing it does not stay open in a "Cancelling…" state, and a question that comes back for a closing tab does not say why it asks
again.

## Why this is out of scope

A tab is closing, with the question no longer in front of it, only from the moment the question sends the cancels of its
operations until their answers come back (`stopOperations` in `ui/src/main.ts`). That is one round trip to the core, and a short
one:

- `cancel_operation` is a synchronous Tauri command (`src-tauri/src/main.rs`) that asks the operation to stop and returns at once.
  `Gikli::cancel_operation` does not wait for the operation to end (`crates/gikli-core/src/lib.rs`).
- The tab does not wait for its cancelled operations to end either: once the cancels answer, the operations it asked about are
  left out of what still runs, the tab closes, and an operation that is still ending shows in the window's own Operation strip.
- While the question is open it is modal and holds every other action of the window, and nothing in gikli starts an operation by
  itself, as a periodic fetch would.

So the closing state lasts a few milliseconds. In that time the user cannot see a marker or start another operation in the tab, so
the question cannot come back for one. A marker or a "Cancelling…" state would show for a frame at most, as a flicker.

The screenshots `86-closing-tab-checkout-held` and `87-close-tab-question-again` (`docs/design/current`) show this state only
because their scenes hold the answers of `cancel_operation` on purpose (`holdCancels` in `e2e/screenshots/scenes.js`), to show
what a dialog does with its action's result while its tab closes (#301).

## When to look at this again

If cancelling ever waits for the operation to end, as when `cancel_operation` returns only once git and its processes are gone,
or if gikli ever starts operations by itself, the closing state can last long enough for the user to see it and act in the tab.
The request then holds again.

## Prior requests

- #310: "Show that a Project tab is closing, and why its close question comes back"
- #311: "Say that a dialog's action was cancelled as its tab was closing, and what it left". A Project tab is kept with a dialog
  whose action its close cancelled only within the same few milliseconds, so the dialog does not say the cancel came from the
  close: it shows the cancel as it shows one the user made from the Operation strip.

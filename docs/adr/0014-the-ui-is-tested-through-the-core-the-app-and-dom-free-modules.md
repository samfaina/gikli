# The UI is tested through the core, the app and DOM-free modules, never against the DOM

The UI has no unit tests against the DOM. What it shows is checked at three places, each chosen by what decides the behaviour:

- **A rule about git or the domain belongs in the core** and is tested there, through the application interface and with the real git, as every core test is (ADR-0006). Which changes can move where, which actions apply to a change and when an operation is allowed are such rules. The core already hands the UI the trees of branches and changes and the lanes of the log's graph, so the UI draws them and decides nothing about them.
- **View logic with many cases, or that depends on the order of asynchronous events, goes in a DOM-free module** in `ui/src`, with a `*.test.ts` beside it run by `node --test`. The selection of changes (a click, Shift+click and Ctrl+click across groups of rows, from an anchor) and whether a Project tab is still open when a dialog acts on its result (#316) are such logic: the smoke test needs a launch of the app for each case, and reaches a gap of one microtask only by chance.
- **Everything else is covered by the smoke test and the screenshots**: that the UI calls the core and draws what it answers, in the real WebView2 and WebKitGTK. Its look is reviewed with `npm run screenshots` and `ui-visual-review`.

This replaces the line of the first spec (#2) that the smoke test "checks the wiring between the UI and the core, not behavior": it now checks behaviour the user sees, case by case.

## Considered Options

- **Vitest with jsdom for the views**: jsdom stands in for the WebView, and it cannot show the differences between the real ones, WebView2 and WebKitGTK, which are why the Linux smoke test exists. The views would also need the core's commands played, which the spec rules out. Most such tests would check that a list item was created, which the smoke test and the screenshots already see.
- **Extract the logic of every view into DOM-free modules now**: almost none of `ui/src` is DOM-free today, so it would rewrite most of the UI with no failure to justify it, while the smoke test already covers what it does.
- **Move all view logic into the core**: a selection or the state of a dialog means nothing to git, and the core would grow an interface for each view.

## Consequences

- A module is extracted when a change touches its logic and the logic meets the criterion above, or when a bug is found in it: the test that fails comes first. There is no campaign to extract the rest.
- An extracted module imports only types from the rest of `ui/src` (`import type`), since Node does not resolve the imports without an extension that Vite does. Its test needs no browser and no core.
- When extracting shows that the function decides something about git or the domain, it goes to the core, not to a DOM-free module of the UI.
- An issue that changes `ui/` says in its body where its behaviour is tested: the core, a DOM-free module, the smoke test or the visual review. That choice is made when the issue is written, not left to whoever implements it.
- The smoke test keeps growing with the UI. A case that plays many combinations of one rule is the sign that the rule belongs in a DOM-free module or in the core.

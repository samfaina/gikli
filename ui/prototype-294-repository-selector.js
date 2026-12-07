// PROTOTYPE for #294, throwaway. Three variants of the Repository selector showing what happens in the Repositories out of view.
// Static: no core, no actions. ?variant=A|B|C picks the variant, ?scenario= the Project's state.

const ICONS = {
  check: '<path d="M20 6 9 17l-5-5"/>',
  "chevron-down": '<path d="m6 9 6 6 6-6"/>',
  "folder-git-2":
    '<path d="M18 19a5 5 0 0 1-5-5v8"/><path d="M9 20H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h3.9a2 2 0 0 1 1.69.9l.81 1.2a2 2 0 0 0 1.67.9H20a2 2 0 0 1 2 2v5"/><circle cx="13" cy="12" r="2"/><circle cx="20" cy="19" r="2"/>',
  "loader-circle": '<path d="M21 12a9 9 0 1 1-6.219-8.56"/>',
  "refresh-cw":
    '<path d="M3 12a9 9 0 0 1 9-9 9.75 9.75 0 0 1 6.74 2.74L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-9 9 9.75 9.75 0 0 1-6.74-2.74L3 16"/><path d="M8 16H3v5"/>',
  "triangle-alert": '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
  x: '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
};

const icon = (name) => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;

/** The tab's markers, by priority. Notifications are left out: they show as banners whatever Repository is in view. */
const KINDS = [
  { key: "running", words: "An operation is running", short: "Running" },
  { key: "operationInProgress", words: "A merge, rebase, revert or cherry-pick is in progress", short: "Operation in progress" },
  { key: "changes", words: "Uncommitted changes", short: "Changes" },
];

const marker = (key, extra = "") =>
  key === null
    ? ""
    : `<span class="project-tab-marker ${extra}" data-marker="${key}">${key === "running" ? icon("loader-circle") : ""}</span>`;

/** The first kind that holds for a Repository, by priority. */
const first = (repository) => KINDS.find((kind) => repository[kind.key])?.key ?? null;

const SCENARIOS = {
  busy: {
    name: "Busy: every state out of view, 1 found, 1 no longer valid",
    repositories: [
      { path: "platform", changes: true },
      { path: "services/api", running: true, changes: true },
      { path: "services/web", operationInProgress: true },
      { path: "tools/cli" },
    ],
    found: ["vendor/libgit"],
    invalid: ["old/legacy"],
    ignored: ["sandbox"],
  },
  changesOnly: {
    name: "Changes out of view only, 2 found",
    repositories: [{ path: "platform" }, { path: "services/api", changes: true }, { path: "services/web" }, { path: "tools/cli", changes: true }],
    found: ["vendor/libgit", "vendor/zlib"],
    invalid: [],
    ignored: [],
  },
  invalidOnly: {
    name: "Nothing out of view, 2 no longer valid",
    repositories: [{ path: "platform", changes: true }, { path: "services/api" }, { path: "services/web" }],
    found: [],
    invalid: ["old/legacy", "old/archive"],
    ignored: [],
  },
  inViewRunning: {
    name: "The one in view runs; one out of view has an Operation in progress",
    repositories: [{ path: "platform", running: true }, { path: "services/api" }, { path: "services/web", operationInProgress: true }],
    found: [],
    invalid: [],
    ignored: [],
  },
  calm: {
    name: "Nothing anywhere",
    repositories: [{ path: "platform" }, { path: "services/api" }, { path: "services/web" }],
    found: [],
    invalid: [],
    ignored: [],
  },
};

const plural = (n, one, many) => (n === 1 ? one : many.replace("{n}", String(n)));
const foundText = (n) => plural(n, "1 Repository found in this Project, not added yet", "{n} Repositories found in this Project, not added yet");
const invalidText = (n) => plural(n, "1 Repository no longer valid", "{n} Repositories no longer valid");

/** The kinds that hold in some Repository out of view, by priority. */
const outOfView = (scenario) => KINDS.filter((kind) => scenario.repositories.slice(1).some((repository) => repository[kind.key]));

/** The words for the button's accessible name about the Repositories out of view. */
const outOfViewWords = (scenario) => {
  const kinds = outOfView(scenario);
  return kinds.length === 0 ? [] : [`out of view: ${kinds.map((kind) => kind.words.toLowerCase()).join("; ")}`];
};

const VARIANTS = {
  A: {
    name: "Tab markers in the rows, one summary marker, two counts",
    describe:
      "Each row ends with the marker its Repository would give the tab. The button adds the first marker, by priority, of the Repositories out of view, and one pill each: found (accent) and no longer valid (warning).",
    button(scenario) {
      const top = outOfView(scenario)[0]?.key ?? null;
      const found = scenario.found.length;
      const invalid = scenario.invalid.length;
      return `${icon("folder-git-2")}<span class="repository-selector-name">${scenario.repositories[0].path}</span>${marker(top)}${
        found ? `<span class="repository-selector-count" title="${foundText(found)}">${found}</span>` : ""
      }${invalid ? `<span class="repository-selector-count proto-warning" title="${invalidText(invalid)}">${invalid}</span>` : ""}${icon("chevron-down")}`;
    },
    label(scenario) {
      return [
        `Repository in view: ${scenario.repositories[0].path}`,
        ...outOfViewWords(scenario),
        ...(scenario.found.length ? [foundText(scenario.found.length)] : []),
        ...(scenario.invalid.length ? [invalidText(scenario.invalid.length)] : []),
      ].join(", ");
    },
    option(repository, current) {
      return `${icon("check")}<span class="repository-selector-path">${repository.path}</span>${marker(first(repository), "proto-row-marker")}`;
    },
  },
  B: {
    name: "Every state, in words in the rows, one count",
    describe:
      "Each row says its state in short words after its marker, every state that holds. The button shows every kind that holds out of view, side by side. One pill counts found and no longer valid together, in warning when any is no longer valid.",
    button(scenario) {
      const kinds = outOfView(scenario);
      const total = scenario.found.length + scenario.invalid.length;
      const title = [scenario.found.length ? foundText(scenario.found.length) : null, scenario.invalid.length ? invalidText(scenario.invalid.length) : null]
        .filter(Boolean)
        .join("\n");
      return `${icon("folder-git-2")}<span class="repository-selector-name">${scenario.repositories[0].path}</span>${
        kinds.length ? `<span class="proto-cluster">${kinds.map((kind) => marker(kind.key)).join("")}</span>` : ""
      }${total ? `<span class="repository-selector-count ${scenario.invalid.length ? "proto-warning" : ""}" title="${title}">${total}</span>` : ""}${icon("chevron-down")}`;
    },
    label: (scenario) => VARIANTS.A.label(scenario),
    option(repository) {
      const kinds = KINDS.filter((kind) => repository[kind.key]);
      return `${icon("check")}<span class="repository-selector-path">${repository.path}</span>${
        kinds.length
          ? `<span class="proto-row-marker proto-cluster">${kinds
              .map((kind) => `${marker(kind.key)}<span class="proto-words">${kind.short}</span>`)
              .join("")}</span>`
          : ""
      }`;
    },
  },
  C: {
    name: "A badge on the icon, a column of markers, an alert for no longer valid",
    describe:
      "The folder icon of the button carries the first marker, by priority, of the Repositories out of view as a badge. In the list, the markers take a column of their own before the paths. The found count stays; Repositories no longer valid show as a warning triangle, with no number.",
    button(scenario) {
      const top = outOfView(scenario)[0]?.key ?? null;
      const found = scenario.found.length;
      const invalid = scenario.invalid.length;
      return `<span class="proto-badged">${icon("folder-git-2")}${marker(top)}</span><span class="repository-selector-name">${
        scenario.repositories[0].path
      }</span>${found ? `<span class="repository-selector-count" title="${foundText(found)}">${found}</span>` : ""}${
        invalid ? `<span class="proto-alert" title="${invalidText(invalid)}">${icon("triangle-alert")}</span>` : ""
      }${icon("chevron-down")}`;
    },
    label: (scenario) => VARIANTS.A.label(scenario),
    option(repository) {
      return `${icon("check")}<span class="proto-lead">${marker(first(repository))}</span><span class="repository-selector-path">${repository.path}</span>`;
    },
    menuClass: "proto-c",
  },
  D: {
    name: "A, with the no longer valid count in a warning triangle",
    describe:
      "As A: tab markers at the end of the rows, one summary marker on the button, and the found count as an accent pill. The count of Repositories no longer valid goes inside a warning triangle instead of a pill, so its shape, not only its colour, tells it from the found count.",
    button(scenario) {
      const top = outOfView(scenario)[0]?.key ?? null;
      const found = scenario.found.length;
      const invalid = scenario.invalid.length;
      return `${icon("folder-git-2")}<span class="repository-selector-name">${scenario.repositories[0].path}</span>${marker(top)}${
        found ? `<span class="repository-selector-count" title="${foundText(found)}">${found}</span>` : ""
      }${
        invalid
          ? `<span class="proto-triangle" title="${invalidText(invalid)}"><svg viewBox="0 0 24 22" aria-hidden="true"><path d="M12 2.5 22 19.5H2Z"/></svg><span class="proto-triangle-count">${invalid}</span></span>`
          : ""
      }${icon("chevron-down")}`;
    },
    label: (scenario) => VARIANTS.A.label(scenario),
    option: (repository, current) => VARIANTS.A.option(repository, current),
  },
  E: {
    name: "A, with a warning sign in the no longer valid pill",
    describe:
      "As A, two pills of the same height, font and weight. The pill of Repositories no longer valid starts with a small triangle-alert before its number, so its shape, not only its colour, tells it from the found count.",
    button(scenario) {
      const top = outOfView(scenario)[0]?.key ?? null;
      const found = scenario.found.length;
      const invalid = scenario.invalid.length;
      return `${icon("folder-git-2")}<span class="repository-selector-name">${scenario.repositories[0].path}</span>${marker(top)}${
        found ? `<span class="repository-selector-count" title="${foundText(found)}">${found}</span>` : ""
      }${
        invalid
          ? `<span class="repository-selector-count proto-warning proto-signed" title="${invalidText(invalid)}">${icon("triangle-alert")}${invalid}</span>`
          : ""
      }${icon("chevron-down")}`;
    },
    label: (scenario) => VARIANTS.A.label(scenario),
    option: (repository, current) => VARIANTS.A.option(repository, current),
  },
};

const tabMarker = (scenario) => first(Object.fromEntries(KINDS.map((kind) => [kind.key, scenario.repositories.some((r) => r[kind.key])])));

function group(title, rows) {
  return rows.length === 0
    ? ""
    : `<section class="repository-selector-group"><h3 class="group-header">${title}</h3><ul>${rows.join("")}</ul></section>`;
}

function rowDescription(repository) {
  const kinds = KINDS.filter((kind) => repository[kind.key]);
  return `${repository.path}${kinds.length ? `: ${kinds.map((kind) => kind.words).join("; ")}` : ""}`;
}

function frame(variant, scenario, theme) {
  const v = VARIANTS[variant];
  const top = tabMarker(scenario);
  const options = scenario.repositories.map(
    (repository, index) =>
      `<li><button type="button" class="repository-option" ${index === 0 ? 'aria-current="true"' : ""} title="${rowDescription(repository)}">${v.option(
        repository,
        index === 0,
      )}</button></li>`,
  );
  const choice = (path, buttons) =>
    `<li class="repository-choice"><span class="repository-selector-path">${path}</span>${buttons}</li>`;
  const menu = [
    group("Repositories", options),
    group(
      "Found, not added yet",
      scenario.found.map((path) => choice(path, '<button type="button" class="button-ghost">Add</button><button type="button" class="button-ghost">Ignore</button>')),
    ),
    group("No longer valid", scenario.invalid.map((path) => choice(path, '<button type="button" class="button-ghost button-danger">Remove</button>'))),
    group("Ignored", scenario.ignored.map((path) => choice(path, '<button type="button" class="button-ghost">Add</button>'))),
  ].join("");
  const state = [
    `<b>Button's accessible name</b>\n${v.label(scenario)}`,
    `<b>Rows, in words (tooltip / accessible name)</b>\n${scenario.repositories.map(rowDescription).join("\n")}`,
  ].join("\n\n");
  return `<div class="proto-frame theme-${theme}">
    <div class="proto-frame-label">${theme}</div>
    <div class="proto-strip"><div class="project-tab"><button type="button" class="project-tab-choose" aria-selected="true"><span class="project-tab-name">platform</span>${marker(
      top,
    )}</button><button type="button" class="project-tab-close button-icon">${icon("x")}</button></div></div>
    <div class="proto-closed">
      <header class="view-header">
        <div class="repository-selector"><button type="button" class="repository-selector-button" aria-expanded="false">${v.button(scenario)}</button></div>
        <h2 class="view-title">Changes</h2>
        <button type="button" class="button-ghost">${icon("refresh-cw")}Refresh</button>
      </header>
      <div class="proto-card"></div>
    </div>
    <div class="proto-open-label">The list, open:</div>
    <div class="proto-menu-wrap"><div class="context-menu repository-selector-menu ${v.menuClass ?? ""}">${menu}</div></div>
    <pre class="proto-state">${state}</pre>
  </div>`;
}

/** Each frame gets the whole set of tokens of its theme, so that it does not follow the system's. */
async function themeTokens() {
  const rules = [...document.styleSheets].find((sheet) => sheet.href?.includes("tokens.css")).cssRules;
  const light = [...rules].find((rule) => rule.selectorText === ":root").style.cssText;
  const media = [...rules].find((rule) => rule.conditionText?.includes("prefers-color-scheme: dark"));
  const dark = [...media.cssRules].find((rule) => rule.selectorText === ":root").style.cssText;
  const style = document.createElement("style");
  style.textContent = `.theme-light { ${light}; color-scheme: light; } .theme-dark { ${light}; ${dark}; color-scheme: dark; }`;
  document.head.append(style);
}

function render() {
  const params = new URLSearchParams(location.search);
  const variants = Object.keys(VARIANTS);
  const scenarios = Object.keys(SCENARIOS);
  const variant = variants.includes(params.get("variant")) ? params.get("variant") : "A";
  const scenarioKey = scenarios.includes(params.get("scenario")) ? params.get("scenario") : "busy";
  const scenario = SCENARIOS[scenarioKey];
  const v = VARIANTS[variant];

  document.getElementById("proto-intro").innerHTML = `<b>PROTOTYPE #294, variant ${variant}: ${v.name}.</b> ${v.describe}<br/>Scenario: ${scenario.name}. The first Repository is the one in view.`;
  document.getElementById("proto-frames").innerHTML = frame(variant, scenario, "light") + frame(variant, scenario, "dark");

  const go = (changes) => {
    const next = new URLSearchParams(location.search);
    for (const [key, value] of Object.entries(changes)) next.set(key, value);
    history.replaceState(null, "", `?${next}`);
    render();
  };
  const at = (list, current, step) => list[(list.indexOf(current) + step + list.length) % list.length];
  const switcher = document.getElementById("proto-switcher");
  switcher.innerHTML = `
    <div class="proto-switcher-row">
      <button type="button" data-step="-1" aria-label="Previous variant">←</button>
      <span class="proto-switcher-label">${variant} (${v.name})</span>
      <button type="button" data-step="1" aria-label="Next variant">→</button>
    </div>
    <div class="proto-switcher-row">${scenarios
      .map((key) => `<button type="button" data-scenario="${key}" aria-pressed="${key === scenarioKey}">${key}</button>`)
      .join("")}</div>`;
  switcher.querySelectorAll("[data-step]").forEach((b) => b.addEventListener("click", () => go({ variant: at(variants, variant, Number(b.dataset.step)) })));
  switcher.querySelectorAll("[data-scenario]").forEach((b) => b.addEventListener("click", () => go({ scenario: b.dataset.scenario })));
  window.onkeydown = (event) => {
    if (event.target.closest?.("input, textarea, [contenteditable]")) return;
    if (event.key === "ArrowLeft" || event.key === "ArrowRight") go({ variant: at(variants, variant, event.key === "ArrowRight" ? 1 : -1) });
  };
}

await themeTokens();
render();

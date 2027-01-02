// Checks the design tokens of DESIGN.md as the UI ships them: ui/src/tokens.css defines each token once for
// light and once for dark, ui/src/styles.css takes every color, radius, spacing and shadow from a token, and
// text meets WCAG AA contrast in both themes.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

/** A file of `src` with LF line ends, as a Windows checkout may write CRLF and a selector list spans lines. */
const source = (name) => readFileSync(new URL(`./src/${name}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const TOKENS = source("tokens.css");
const STYLES = source("styles.css");
const DIFF_THEME = source("diff-theme.ts");

/** The text of `css` without its comments. */
function withoutComments(css) {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}

/** The body of the block that starts at the `{` at `open` in `css`. */
function blockAt(css, open) {
  let depth = 0;
  for (let at = open; at < css.length; at += 1) {
    if (css[at] === "{") {
      depth += 1;
    } else if (css[at] === "}") {
      depth -= 1;
      if (depth === 0) {
        return css.slice(open + 1, at);
      }
    }
  }
  throw new Error("a block of tokens.css is not closed");
}

/** The custom properties declared directly in `body`, by name. */
function declarations(body) {
  const found = new Map();
  for (const match of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    found.set(match[1], match[2].trim());
  }
  return found;
}

/** The tokens of each theme: light on `:root`, dark on `:root` under `prefers-color-scheme: dark`. */
function themes() {
  const css = withoutComments(TOKENS);
  const dark = css.indexOf("@media (prefers-color-scheme: dark)");
  assert.notEqual(dark, -1, "tokens.css has a dark theme");
  const darkBody = blockAt(css, css.indexOf("{", dark));
  const lightCss = css.slice(0, dark) + css.slice(dark).replace(/^@media[^{]*/, "").slice(darkBody.length + 2);
  const lightRoot = lightCss.indexOf(":root");
  assert.notEqual(lightRoot, -1, "tokens.css has a light theme on :root");
  return {
    light: declarations(blockAt(lightCss, lightCss.indexOf("{", lightRoot))),
    dark: declarations(blockAt(darkBody, darkBody.indexOf("{", darkBody.indexOf(":root")))),
  };
}

test("every color token is defined for light and for dark, and only the colors change in dark", () => {
  const { light, dark } = themes();
  for (const name of ["--ground", "--panel", "--ink", "--accent", "--lane-1", "--status-modified", "--warning-ink", "--shadow-card"]) {
    assert.ok(light.has(name), `light defines ${name}`);
  }
  const colored = [...light].filter(([, value]) => /#[0-9a-f]{3,8}\b|%23[0-9a-f]{6}|rgba?\(/i.test(value)).map(([name]) => name);
  assert.deepEqual(colored.filter((name) => !dark.has(name)), [], "color tokens dark does not define");
  assert.deepEqual([...dark.keys()].filter((name) => !colored.includes(name)), [], "tokens dark defines that are not colors of light");
});

/** The relative luminance of the hex color `hex`, as WCAG 2 defines it. */
function luminance(hex) {
  const [red, green, blue] = [1, 3, 5].map((at) => {
    const channel = parseInt(hex.slice(at, at + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** The contrast ratio of two hex colors, as WCAG 2 defines it. */
function contrast(first, second) {
  const [lighter, darker] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (lighter + 0.05) / (darker + 0.05);
}

/** The hex color of the translucent `rgba(…)` color `over` drawn on the hex color `ground`. */
function blend(over, ground) {
  const [red, green, blue, alpha] = over.match(/^rgba\((\d+), (\d+), (\d+), ([\d.]+)\)$/).slice(1).map(Number);
  const channels = [red, green, blue].map((channel, at) => {
    const under = parseInt(ground.slice(1 + 2 * at, 3 + 2 * at), 16);
    return Math.round(channel * alpha + under * (1 - alpha));
  });
  return `#${channels.map((channel) => channel.toString(16).padStart(2, "0")).join("")}`;
}

/** Text tokens and the backgrounds each is drawn on. AA asks 4.5:1 of text. */
const TEXT_ON = {
  "--ink": [
    "--ground",
    "--panel",
    "--panel-hover",
    "--field",
    "--field-hover",
    "--field-press",
    "--selection",
    "--row-current",
    "--tooltip-card",
    "--accent-wash",
    // The lines and words a diff tints.
    "--diff-removed",
    "--diff-removed-word",
    "--diff-added",
    "--diff-added-word",
  ],
  // Also on the band of a group of changes, `field` and, of the Active changelist, `accent-wash`, and on the hover and press of
  // its actions.
  "--ink-muted": ["--ground", "--panel", "--panel-hover", "--field", "--field-hover", "--field-press", "--selection", "--row-current", "--tooltip-card", "--tooltip-chip", "--accent-wash"],
  "--ink-faint": ["--ground", "--panel", "--panel-hover", "--field", "--selection", "--row-current", "--accent-wash"],
  "--accent": ["--panel", "--ground", "--accent-wash", "--selection", "--tooltip-card"],
  "--on-accent": ["--accent", "--accent-hover", "--accent-press"],
  // The red of a pressed danger button.
  "--danger-hover": ["--field-press"],
  "--on-danger": ["--danger", "--danger-hover"],
  // The markers of a conflict block in a diff sit on the lines it tints as added,
  // and a special character in a diff on the lines it tints (the diff draws no word tints yet).
  "--status-conflicted": ["--panel", "--field", "--field-hover", "--ground", "--diff-added", "--diff-removed"],
  "--on-lane": ["--lane-1", "--lane-2", "--lane-3", "--lane-4", "--lane-5", "--lane-6", "--lane-7"],
  // An Operation in progress, by its name in the Branch selector. Also the local side of a diff that holds edits not saved, over its card.
  "--warning-ink": ["--warning-bg", "--panel"],
  // The Conflict tag of the diff.
  "--error-ink": ["--error-bg"],
  // Also the count of Repositories no longer valid, on the Repository selector: its number in `panel` on a `warning-ink` pill.
  "--panel": ["--ink", "--ink-muted", "--warning-ink"],
};
for (const status of ["modified", "added", "deleted", "renamed", "copied", "untracked", "ignored", "conflicted"]) {
  TEXT_ON[`--status-${status}`] = [...(TEXT_ON[`--status-${status}`] ?? []), "--panel", "--panel-hover", "--selection", "--row-current"];
}
for (const lane of [1, 2, 3, 4, 5, 6, 7]) {
  // A remote-tracking ref is an outlined bullet with lane-colored text on the card, and on the card of a tooltip.
  TEXT_ON[`--lane-${lane}`] = ["--panel", "--row-current", "--selection", "--tooltip-card"];
}

for (const theme of ["light", "dark"]) {
  // A default button that takes something away is red on `field`, whose press fill is the darkest a button takes.
  test(`the red of a pressed danger button meets WCAG AA on its fill in ${theme}`, () => {
    const pressed = /\.button-danger:not\(\.button-primary, \.button-ghost, \.button-icon\):active[^{]*\{[^}]*color:\s*var\((--[\w-]+)\)/;
    const red = withoutComments(STYLES).match(pressed)?.[1] ?? "--status-conflicted";
    const tokens = themes()[theme];
    const ratio = contrast(tokens.get(red), tokens.get("--field-press"));
    assert.ok(ratio >= 4.5, `${red} on --field-press is ${ratio.toFixed(2)}:1`);
  });
}

for (const theme of ["light", "dark"]) {
  test(`text meets WCAG AA contrast in ${theme}`, () => {
    const tokens = themes()[theme];
    const hex = (name) => {
      const value = tokens.get(name) ?? themes().light.get(name);
      assert.match(value ?? "", /^#[0-9a-f]{6}$/i, `${name} is a hex color in ${theme}`);
      return value;
    };
    const failing = [];
    for (const [text, backgrounds] of Object.entries(TEXT_ON)) {
      for (const background of backgrounds) {
        const ratio = contrast(hex(text), hex(background));
        if (ratio < 4.5) {
          failing.push(`${text} on ${background}: ${ratio.toFixed(2)}`);
        }
      }
    }
    assert.deepEqual(failing, [], "pairs under 4.5:1");
  });

  test(`the focus ring, the checkbox border and the markers of the Project tabs stand out from what they sit on in ${theme}`, () => {
    const tokens = themes()[theme];
    const failing = [];
    const marks = {
      // The ring of a row is drawn inside its plate, on the ground of the row.
      "--accent": ["--ground", "--panel", "--field", "--selection", "--row-current"],
      // The outline of a box, also on the band of the Active changelist.
      "--ink-faint": ["--panel", "--field", "--accent-wash"],
      // The dot of a tab whose Project has an Operation in progress or an unread notification, on a tab in view or not, and the same
      // dot on the button of the tabs the row hides, at rest, hovered and while its menu is open.
      "--warning-ink": ["--ground", "--panel", "--field", "--field-hover", "--field-press"],
    };
    for (const [mark, backgrounds] of Object.entries(marks)) {
      for (const background of backgrounds) {
        const ratio = contrast(tokens.get(mark), tokens.get(background));
        if (ratio < 3) {
          failing.push(`${mark} on ${background}: ${ratio.toFixed(2)}`);
        }
      }
    }
    assert.deepEqual(failing, [], "pairs under 3:1");
  });
}

// The capsule of an Operation in progress. The colors are read from the rules that give them, so that none changes to a pair not checked.
for (const theme of ["light", "dark"]) {
  test(`the bullet of an Operation in progress and its danger action meet WCAG AA in ${theme}`, () => {
    const tokens = themes()[theme];
    const declarations = styleDeclarations(STYLES);
    const valueOf = (selector, property) =>
      declarations.find((declaration) => declaration.selector === selector && declaration.property === property)?.value.match(/^var\((--[\w-]+)\)$/)?.[1];
    const resolving = ".operation-capsule[data-resolving] .operation-bullet";
    const pairs = [
      [valueOf(resolving, "color"), valueOf(resolving, "background")],
      [valueOf(".operation-bullet", "color"), valueOf(".operation-bullet", "background")],
      ["--status-conflicted", "--field"],
    ];
    assert.deepEqual(pairs.slice(0, 2), [["--panel", "--warning-ink"], ["--on-accent", "--accent"]], "amber in conflict, the accent once none is");
    assert.ok(!declarations.some(({ selector, property }) => /operation-(capsule|actions).*button/.test(selector) && property === "background"), "its buttons take the fills of any other");
    const failing = pairs.filter(([text, ground]) => contrast(tokens.get(text), tokens.get(ground)) < 4.5);
    assert.deepEqual(failing, [], "pairs under 4.5:1");
  });
}

/** What `selector` sets `property` to in styles.css: the name of the token, or undefined with none. */
function tokenOf(declarations, selector, property) {
  return declarations.find((declaration) => declaration.selector === selector && declaration.property === property)?.value.match(/^var\((--[\w-]+)\)$/)?.[1];
}

// The button of a merge that hides commits has, hovered, a ground of its own behind the lines of the Log graph, which pass over it
// in their lane colors. The ground is read from the rule that gives it, so that it cannot change to one not checked.
for (const theme of ["light", "dark"]) {
  test(`every lane stands out from the hovered button of a collapsed merge in ${theme}`, () => {
    const tokens = themes()[theme];
    const ground = tokenOf(styleDeclarations(STYLES), ".log-graph .log-collapsed-mark-plate", "fill");
    assert.equal(ground, "--field-press");
    const failing = [1, 2, 3, 4, 5, 6, 7].filter((lane) => contrast(tokens.get(`--lane-${lane}`), tokens.get(ground)) < 3);
    assert.deepEqual(failing, [], "lanes under 3:1");
  });
}

// A message in place and a notice say their tone in their icon, so each stands out from the ground it is on. The colors are read from
// the rules that give them.
for (const theme of ["light", "dark"]) {
  for (const block of [".message", ".notice"]) {
    test(`the icon of each tone of a ${block} stands out from it, and its text reads on it, in ${theme}`, () => {
      const tokens = themes()[theme];
      const declarations = styleDeclarations(STYLES);
      const ground = tokenOf(declarations, block, "background");
      assert.equal(ground, "--panel", "the same ground whatever the tone");
      assert.equal(tokenOf(declarations, block, "color"), "--ink", "the same text whatever the tone");
      const icons = [`${block} > .icon`, `${block}[data-tone="warning"] > .icon`, `${block}[data-tone="error"] > .icon`].map((selector) => tokenOf(declarations, selector, "color"));
      assert.deepEqual(icons, ["--accent", "--warning-ink", "--status-conflicted"], "one color for each tone");
      const failing = icons.filter((icon) => contrast(tokens.get(icon), tokens.get(ground)) < 3);
      assert.deepEqual(failing, [], "icons under 3:1");
      for (const under of [ground, "--field"]) {
        assert.ok(contrast(tokens.get("--ink"), tokens.get(under)) >= 4.5, `the text on ${under}`);
      }
    });
  }
}

test("no message in place has a ground or an ink of its tone, nor a button of its own fill", () => {
  const toned = styleDeclarations(STYLES).filter(
    ({ selector, property }) => /\.message(?![\w-])/.test(selector) && ["background", "background-color", "color"].includes(property) && !/(> \.icon| pre)$/.test(selector),
  );
  // The block of what git wrote, left out above, is on `field` in every tone.
  assert.deepEqual(
    toned.map(({ selector, property, value }) => `${selector} { ${property}: ${value} }`),
    [".message { background: var(--panel) }", ".message { color: var(--ink) }"],
  );
});

test("in forced-colors mode, a message in place keeps an edge, in a card and on the ground of the window", () => {
  // The mode paints an outline in a system color and drops the shadow, which the forced-colors block puts an outline in place of.
  const outline = styleDeclarations(STYLES).find(({ selector, property }) => selector === ".message" && property === "outline");
  assert.equal(outline?.value, "var(--line-hairline) solid var(--rule)");
  assert.ok(selectorsSetting(forcedColorsDeclarations(), "outline").has(".messages-on-ground > .message"));
});

/** The colors a row of a list writes its text in: its own, those of a file's status, and the lanes of its outlined bullets. */
const ROW_TEXT = ["--ink", "--ink-muted", "--ink-faint", ...Object.keys(TEXT_ON).filter((name) => /^--(status|lane)-/.test(name))];

for (const theme of ["light", "dark"]) {
  test(`the text of a hovered row meets WCAG AA contrast in ${theme}`, () => {
    const tokens = themes()[theme];
    const hover = tokens.get("--row-hover");
    assert.match(hover ?? "", /^rgba\(/, `--row-hover is a translucent color in ${theme}`);
    const failing = [];
    for (const ground of ["--panel", "--row-current"]) {
      const background = blend(hover, tokens.get(ground));
      // A renamed path in the file history is in the accent; no other text of a row is.
      for (const text of ground === "--panel" ? [...ROW_TEXT, "--accent"] : ROW_TEXT) {
        const ratio = contrast(tokens.get(text), background);
        if (ratio < 4.5) {
          failing.push(`${text} on --row-hover over ${ground}: ${ratio.toFixed(2)}`);
        }
      }
    }
    assert.deepEqual(failing, [], "pairs under 4.5:1");
  });
}

/** Each declaration of `css` as [property, value], with the selector it belongs to. */
function styleDeclarations(css) {
  const found = [];
  for (const rule of withoutComments(css).matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    for (const match of rule[2].matchAll(/([\w-]+)\s*:\s*([^;]+)/g)) {
      found.push({ selector: rule[1].trim(), property: match[1].toLowerCase(), value: match[2].trim() });
    }
  }
  return found;
}

const NAMED_COLORS = /\b(white|black|red|green|blue|gray|grey|silver|yellow|orange|purple|pink)\b/i;
const LENGTH = /(^|[\s(,-])\d*\.?\d+(px|em|rem|vh|vw|%)/;
const SPACING = /^(padding|margin|gap|row-gap|column-gap)(-|$)/;

test("styles.css takes every color, radius, spacing and shadow from a token", () => {
  const literals = [];
  for (const { selector, property, value } of styleDeclarations(STYLES)) {
    if (property.startsWith("--")) {
      literals.push(`${selector} defines ${property}: custom properties belong in tokens.css`);
      continue;
    }
    const withoutTokens = value.replace(/var\(--[\w-]+\)/g, "var");
    if (/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i.test(value) || NAMED_COLORS.test(withoutTokens)) {
      literals.push(`${selector} { ${property}: ${value} } holds a color`);
    }
    if ((SPACING.test(property) || /radius/.test(property)) && LENGTH.test(withoutTokens)) {
      literals.push(`${selector} { ${property}: ${value} } holds a length`);
    }
    if (property === "box-shadow" && withoutTokens !== "var" && withoutTokens !== "none") {
      literals.push(`${selector} { ${property}: ${value} } is not a shadow token`);
    }
  }
  assert.deepEqual(literals, []);
});

test("the CodeMirror theme of the diff takes every color, length and shadow from a token", () => {
  const literals = [];
  for (const match of withoutComments(DIFF_THEME).matchAll(/([\w]+):\s*"([^"]*)"/g)) {
    const [, property, value] = match;
    const withoutTokens = value.replace(/var\(--[\w-]+\)/g, "var");
    if (/#[0-9a-f]{3,8}\b|rgba?\(|hsla?\(/i.test(value) || NAMED_COLORS.test(withoutTokens)) {
      literals.push(`${property}: ${value} holds a color`);
    }
    if (LENGTH.test(withoutTokens)) {
      literals.push(`${property}: ${value} holds a length`);
    }
    if (/shadow/i.test(property) && withoutTokens !== "var" && withoutTokens !== "none") {
      literals.push(`${property}: ${value} is not a shadow token`);
    }
  }
  assert.ok(DIFF_THEME.includes("var(--diff-added)"), "the test reads the theme");
  assert.deepEqual(literals, []);
});

test("tabular figures are set in one rule that names where figures line up or change in place, never on the root", () => {
  const rules = styleDeclarations(STYLES).filter(({ property, value }) => property === "font-variant-numeric" || /tnum/.test(`${property} ${value}`));
  assert.equal(rules.length, 1, "one rule holds every font-variant-numeric");
  const [{ selector, value }] = rules;
  assert.equal(value, "tabular-nums");
  const targets = selector.split(",").map((target) => target.trim());
  assert.ok(targets.length > 1, "it lists the components that opt in");
  for (const target of targets) {
    assert.match(target, /^\.[\w-]+/, `${target} is a component, not the root or a tag: Inter's tnum widens the hyphen`);
  }
});

/** The rules of the `@media (forced-colors: active)` block of styles.css, as `styleDeclarations` reads them. */
function forcedColorsDeclarations() {
  const css = withoutComments(STYLES);
  const open = css.indexOf("@media (forced-colors: active)");
  assert.notEqual(open, -1, "styles.css has a @media (forced-colors: active) block");
  return styleDeclarations(blockAt(css, css.indexOf("{", open)));
}

/** The selectors of the rules of `declarations` that set `property` to something other than `none`. */
const selectorsSetting = (declarations, property) =>
  new Set(
    declarations
      .filter((declaration) => declaration.property === property && declaration.value !== "none")
      .flatMap(({ selector }) => selector.split(",").map((one) => one.trim())),
  );

test("in forced-colors mode, every surface a shadow draws keeps an edge, since the browser drops box-shadow", () => {
  const edged = selectorsSetting(forcedColorsDeclarations(), "outline");
  const bare = [];
  for (const { selector, property, value } of styleDeclarations(STYLES)) {
    if (property === "box-shadow" && value.startsWith("var(--shadow-")) {
      bare.push(...selector.split(",").map((one) => one.trim()).filter((one) => !edged.has(one)));
    }
  }
  assert.deepEqual(bare, [], "selectors with a shadow and no outline in the forced-colors block");
});

test("in forced-colors mode, a button has an edge in a system color and an enabled primary one a system fill", () => {
  const declarations = forcedColorsDeclarations();
  const valuesOf = (start, property) =>
    declarations.filter((declaration) => declaration.property === property && declaration.selector.startsWith(start)).map(({ value }) => value);
  assert.ok(valuesOf("button:where(", "outline").includes("var(--line-hairline) solid ButtonText"), "a button at rest has an edge");
  assert.ok(valuesOf("button:where(:disabled", "outline-color").includes("GrayText"), "the edge of a disabled button");
  assert.deepEqual(valuesOf(".button-primary", "background"), ["Highlight"], "the fill of a primary button");
  assert.deepEqual(valuesOf(".button-primary", "color"), ["HighlightText"], "the text of a primary button");
  for (const { selector } of declarations.filter(({ selector, property }) => selector.startsWith(".button-primary") && property === "background")) {
    assert.match(selector, /:enabled:not\(\[aria-disabled="true"\]\)$/, "a disabled primary button is not filled");
  }
});

// `:where` weighs nothing, so `:focus-visible` wins over these edges, under the pointer too.
test("in forced-colors mode, no edge of a button weighs more than the focus ring", () => {
  const edges = forcedColorsDeclarations().filter(({ selector, property }) => property.startsWith("outline") && /^button\b/.test(selector));
  assert.ok(edges.length > 0, "the block sets the edges of the buttons");
  // What is left of a selector without its `:where(...)`, from the innermost parentheses out.
  const weighed = (selector) => {
    const without = selector.replace(/:where\(\)|(?<!:where)\([^()]*\)|(?<=:where\()[^()]+(?=\))/g, "");
    return without === selector ? selector : weighed(without);
  };
  assert.deepEqual(edges.map(({ selector }) => selector).filter((selector) => weighed(selector) !== "button"), []);
});

test("in forced-colors mode, a ticked or indeterminate checkbox and its mark take a background in a system color", () => {
  const systemColored = forcedColorsDeclarations().filter(({ value }) => /^Highlight(Text)?$/.test(value));
  const filled = selectorsSetting(systemColored, "background");
  for (const state of [":checked", ":indeterminate"]) {
    for (const part of ["", "::before"]) {
      const selector = `input[type="checkbox"]${state}${part}`;
      assert.ok(filled.has(selector), `${selector} takes a system color as its background`);
    }
  }
});

test("in forced-colors mode, the selected rows of a list and the active item of a menu or of a select are marked by system colors", () => {
  const declarations = forcedColorsDeclarations();
  const valueOf = (selector, property) =>
    declarations.find((declaration) => declaration.property === property && declaration.selector.split(",").some((one) => one.trim() === selector))?.value;
  assert.equal(valueOf(".list-row.selected", "color"), "HighlightText", "the text of a selected row");
  assert.equal(valueOf(".list-row.selected", "forced-color-adjust"), "none", "a selected row keeps the colors it names");
  // The grey of the commits of before (#584) weighs more than a selected row, which keeps the token colors it names.
  const greySelected = ":is(.log-list, .file-history-list)[data-old] .list-row.selected";
  // Its selector list is taken whole, as `:is` holds a comma of its own.
  const greyList = `${greySelected},\n  ${greySelected} :is(.log-hash, .file-history-path, .log-ref-count)`;
  assert.equal(
    declarations.find(({ selector, property }) => selector === greyList && property === "color")?.value,
    "HighlightText",
    "the text of a selected row stays readable while its commits are grey",
  );
  // By the selectors that give the plates their ground outside the mode, so that the rules here weigh as much as those.
  const plates = [...withoutComments(STYLES).split("@media (forced-colors: active)")[0].matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .filter(([, selector, body]) => /\.list-row\.(selected|lead)/.test(selector) && /background: var\(--(selection|ink)\)/.test(body))
    .flatMap(([, selector]) => selector.split(/,(?![^(]*\))/).map((one) => one.trim()));
  assert.equal(plates.length, 3, `the plates of the lead, of the rows beside it and of the lead among them: ${plates}`);
  for (const plate of plates) {
    const filled = declarations.filter(({ property, value }) => property === "background" && value === "Highlight");
    assert.ok(filled.some(({ selector }) => selector.split(/,(?![^(]*\))/).some((one) => one.trim() === plate)), `${plate} is filled with Highlight`);
  }
  assert.match(valueOf(".list-row.lead::after", "outline") ?? "", /HighlightText$/, "the lead is more than filled");
  for (const active of [".context-menu button:hover:not(:disabled)", ".context-menu button:focus-visible", ".floating-list > .floating-list-option[data-active]"]) {
    assert.equal(valueOf(active, "background"), "Highlight", `the ground of ${active}`);
    assert.equal(valueOf(active, "color"), "HighlightText", `the text of ${active}`);
  }
  for (const ringed of [".context-menu button:focus-visible", ".floating-list[data-keyboard] > .floating-list-option[data-active]"]) {
    assert.equal(valueOf(ringed, "outline-color"), "HighlightText", `the ring of ${ringed}`);
  }
});

test("in forced-colors mode, the view in view of the Navigation bar and the Project tab in view are marked by a system color, not by the accent", () => {
  const declarations = forcedColorsDeclarations();
  const marked = (selector, property) =>
    declarations.some((declaration) => declaration.property === property && declaration.selector.split(",").some((one) => one.trim() === selector));
  assert.ok(marked('.navigation-item[aria-current="page"]', "background"), "the current Navigation bar item sets its background");
  assert.ok(marked('.navigation-item[aria-current="page"]', "color"), "the current Navigation bar item sets its text");
  assert.ok(marked('.navigation-item[aria-current="page"]:active:not(:disabled)', "background"), "the current Navigation bar item keeps its fill while pressed");
  const ringed = selectorsSetting(declarations, "outline");
  assert.ok(ringed.has(".context-menu:focus-visible"), ".context-menu gets its focus ring back over its edge when it takes the focus itself");
  assert.ok(marked('.project-tab:has([aria-selected="true"])', "outline"), "the Project tab in view sets its outline");
  assert.ok(
    declarations.some(({ property, selector }) => property === "outline" && selector.startsWith('.navigation-item[aria-current="page"]:not(')),
    "the current Navigation bar item has a ring too, since a fill alone is no mark, and leaves the focus ring alone",
  );
  // The focus ring is the global one restated: it is an outline, which the mode paints in a system color of its own.
  for (const { property, value } of declarations.filter(({ selector }) => !selector.includes(":focus-visible"))) {
    for (const [, token] of value.matchAll(/var\((--[\w-]+)\)/g)) {
      assert.match(token, /^--(line|focus|size|radius|space)-?/, `${property}: ${value} takes ${token}, a theme color the browser overrides`);
    }
  }
});

// The signal of a read (#584): the words and the spinner of its sign, and the commits of before, which turn grey.
for (const theme of ["light", "dark"]) {
  test(`the sign of a read and the grey commits of before meet WCAG AA in ${theme}`, () => {
    const tokens = themes()[theme];
    const declarations = styleDeclarations(STYLES);
    const tokenOf = (selector, property) => {
      const value = declarations.find((declaration) => declaration.selector === selector && declaration.property === property)?.value;
      const token = value?.match(/^var\((--[\w-]+)\)$/)?.[1];
      assert.ok(token, `${selector} takes its ${property} from a token`);
      return token;
    };
    const ground = tokens.get(tokenOf(".read-sign", "background"));
    const grey = ":is(.log-list, .file-history-list)[data-old]";
    const text = tokens.get(tokenOf(`${grey} .list-row:not(.lead),\n${grey} .list-row:not(.lead) :is(.log-hash, .file-history-path, .log-ref-count)`, "color"));
    const mark = tokens.get(tokenOf(`${grey} .log-graph [class*="log-lane-"]`, "color"));
    const failing = [];
    const check = (name, first, second, least) => {
      const ratio = contrast(first, second);
      if (ratio < least) {
        failing.push(`${name}: ${ratio.toFixed(2)}`);
      }
    };
    check("the words of the sign", tokens.get(tokenOf(".read-sign", "color")), ground, 4.5);
    check("that the commits are from before", tokens.get(tokenOf(".read-sign-old", "color")), ground, 4.5);
    check("the spinner and the check of the sign", tokens.get(tokenOf(".read-sign-mark", "color")), ground, 3);
    // A row of a grey list is on the card, on the ground of the commits HEAD reaches, or under the pointer on either.
    for (const row of ["--panel", "--row-current"]) {
      for (const [under, drawn] of [
        [row, tokens.get(row)],
        [`--row-hover on ${row}`, blend(tokens.get("--row-hover"), tokens.get(row))],
      ]) {
        check(`grey text on ${under}`, text, drawn, 4.5);
        check(`grey lanes on ${under}`, mark, drawn, 3);
      }
    }
    assert.deepEqual(failing, [], "pairs under their ratio");
  });
}

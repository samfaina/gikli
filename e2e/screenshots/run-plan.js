// What a run of the screenshot command does with the launches of scenes.js: which it opens, which of their steps it runs and which of
// those write their screenshot.

/**
 * The launches to open, in the order of `launches`, each with its index there, which names its settings folder, and the steps to run,
 * each with whether it writes its screenshot. `scenes` are the names of the screenshots asked for, all of them when not given: a launch
 * with none of them is left out, and the steps of the others end at the last one with one. A name that several steps share takes all of
 * them. Throws when a name is of no step.
 */
export function planRun(launches, scenes) {
  const names = launches.flatMap((launched) => launched.steps.map((step) => step.shot));
  const unknown = scenes?.filter((scene) => !names.includes(scene)) ?? [];
  if (unknown.length > 0) {
    throw new Error(`No step takes a screenshot called ${unknown.join(", ")}. e2e/screenshots/scenes.js names them.`);
  }
  const chosen = (step) => step.shot !== undefined && (scenes?.includes(step.shot) ?? true);
  return launches.flatMap((launched, index) => {
    const end = scenes === undefined ? launched.steps.length : launched.steps.findLastIndex(chosen) + 1;
    const steps = launched.steps.slice(0, end).map((step) => ({ step, write: chosen(step) }));
    return steps.length === 0 ? [] : [{ launched, index, steps }];
  });
}

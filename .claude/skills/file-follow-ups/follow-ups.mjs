#!/usr/bin/env node
// Facts the file-follow-ups skill and the ImpliReviewer bot need about follow-up issues,
// computed from the issues themselves rather than from what a body claims.
//
//   node follow-ups.mjs generation <issue>   how many origin lines lead from <issue> back to an issue with none
//   node follow-ups.mjs open-count           open follow-ups waiting on someone: ready-for-agent or ready-for-human
//
// An origin line is a line that starts with "Found while" or "Found in", such as
// "Found while implementing #12." or "Found in the visual review of #269.".
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const ORIGIN = /^Found (?:while|in)\b(.*)$/m;

/** The issue an origin line points back to: `{ from: number }`, `{ from: null }` when it names none, or `null` without an origin line. */
export function originOf(body) {
  const line = ORIGIN.exec(body ?? "");
  if (!line) return null;
  const issue = /#(\d+)/.exec(line[1]);
  return { from: issue ? Number(issue[1]) : null };
}

/** Generation of an issue: 0 without an origin line, otherwise one more than the issue its origin line names. */
export function generation(issue, readBody) {
  const seen = new Set();
  let count = 0;
  for (let current = issue; current !== null && !seen.has(current); ) {
    seen.add(current);
    const origin = originOf(readBody(current));
    if (!origin) break;
    count += 1;
    current = origin.from;
  }
  return count;
}

function gh(args) {
  return execFileSync("gh", args, { encoding: "utf8" });
}

function readBody(issue) {
  return gh(["issue", "view", String(issue), "--json", "body", "--jq", ".body"]);
}

function openFollowUps() {
  const numbers = new Set();
  for (const label of ["ready-for-agent", "ready-for-human"]) {
    const issues = JSON.parse(
      gh(["issue", "list", "--state", "open", "--label", label, "--limit", "1000", "--json", "number,body"]),
    );
    for (const { number, body } of issues) if (originOf(body)) numbers.add(number);
  }
  return [...numbers].sort((a, b) => a - b);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const [command, issue] = process.argv.slice(2);
  if (command === "generation" && /^\d+$/.test(issue ?? "")) {
    console.log(generation(Number(issue), readBody));
  } else if (command === "open-count") {
    const numbers = openFollowUps();
    console.log(numbers.length);
    console.log(numbers.map((n) => `#${n}`).join(" "));
  } else {
    console.error("usage: follow-ups.mjs generation <issue> | open-count");
    process.exit(2);
  }
}

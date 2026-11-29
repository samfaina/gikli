import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ranNoCase, smokeFilter } from "./smoke-filter.js";

describe("smokeFilter", () => {
  it("is the regular expression in GIKLI_E2E_FILTER", () => {
    assert.equal(
      smokeFilter({ GIKLI_E2E_FILTER: "with a Changelist the user created (creates|renames)" }),
      "with a Changelist the user created (creates|renames)",
    );
  });

  it("is absent without GIKLI_E2E_FILTER, or with an empty one, so the run takes every case", () => {
    assert.equal(smokeFilter({}), undefined);
    assert.equal(smokeFilter({ GIKLI_E2E_FILTER: "" }), undefined);
  });
});

// The results wdio hands onComplete: how many spec files finished, passed and failed.
describe("ranNoCase", () => {
  it("is true when the spec was skipped, as wdio skips one whose cases the filter all leaves out", () => {
    assert.equal(ranNoCase({ finished: 1, passed: 0, retries: 0, failed: 0 }), true);
  });

  it("is false when the spec passed or failed", () => {
    assert.equal(ranNoCase({ finished: 1, passed: 1, retries: 0, failed: 0 }), false);
    assert.equal(ranNoCase({ finished: 1, passed: 0, retries: 0, failed: 1 }), false);
  });
});

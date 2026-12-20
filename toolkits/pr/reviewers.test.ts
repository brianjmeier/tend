import { describe, expect, test } from "bun:test";

import pr from "./index";

describe("no list of reviewers (AFTER-218)", () => {
  test("the pr toolkit declares no setting of whom to ask: a Tendy decides whom it asks", () => {
    expect(pr.settings.map((one) => String(one.id))).not.toContain(
      "pr.reviewers",
    );
  });
});

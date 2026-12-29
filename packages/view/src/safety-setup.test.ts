import { test, expect } from "bun:test";
import { EMPTY_PROVIDER_CHOICE } from "../../protocol/src/index";
import { reviewerFixture } from "./fake";
import { losesReviewer } from "./safety-setup";
test("clearing the last Safety choice warns even if its provider was automatic", () => {
  const active = reviewerFixture(EMPTY_PROVIDER_CHOICE);
  expect(losesReviewer(active, null, "reviewing")).toBe(true);
  expect(losesReviewer(active, null, "yolo")).toBe(false);
  expect(
    losesReviewer(
      { ...active, aboveValue: EMPTY_PROVIDER_CHOICE },
      null,
      "reviewing",
    ),
  ).toBe(false);
  expect(losesReviewer(active, EMPTY_PROVIDER_CHOICE, "reviewing")).toBe(false);
  expect(losesReviewer(reviewerFixture(), null, "reviewing")).toBe(false);
});

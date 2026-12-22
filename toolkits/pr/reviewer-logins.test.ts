import { expect, test } from "bun:test";

import { SETTINGS } from "./rulings";

const refuses = SETTINGS.find(
  (one) => one.id === "pr.protectedReviewers",
)!.refuses;

test("protected reviewers takes GitHub logins, with an @ or not, and refuses by name what cannot be one", () => {
  expect(
    [
      "",
      "moss-tends, @hub-cat",
      "review-app[bot]",
      "octo_corp",
      "not a login!!, moss-tends",
      "-moss-tends",
      "a".repeat(40),
    ].map((said) => refuses(said)),
  ).toEqual([
    null,
    null,
    null,
    null,
    '"login!!" cannot be a GitHub login: one is letters, digits and hyphens, at most 39',
    '"-moss-tends" cannot be a GitHub login: one is letters, digits and hyphens, at most 39',
    `"${"a".repeat(40)}" cannot be a GitHub login: one is letters, digits and hyphens, at most 39`,
  ]);
});

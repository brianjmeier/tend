import { expect, test } from "bun:test";

import { SETTINGS } from "./rulings";

const refuses = SETTINGS.find(
  (one) => one.id === "pr.protectedReviewers",
)!.refuses;

test("protected reviewers takes GitHub logins, with an @ or not, and refuses by name what cannot be one", () => {
  expect(
    [
      "",
      "octocat, @hub-cat",
      "review-app[bot]",
      "octo_corp",
      "not a login!!, octocat",
      "-octocat",
      "a".repeat(40),
    ].map((said) => refuses(said)),
  ).toEqual([
    null,
    null,
    null,
    null,
    '"login!!" cannot be a GitHub login: one is letters, digits and hyphens, at most 39, like octocat',
    '"-octocat" cannot be a GitHub login: one is letters, digits and hyphens, at most 39, like octocat',
    `"${"a".repeat(40)}" cannot be a GitHub login: one is letters, digits and hyphens, at most 39, like octocat`,
  ]);
});

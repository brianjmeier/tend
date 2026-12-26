import { expect, test } from "bun:test";

import { boardOf, GROUPS, type Standing } from "./board";
import { reviewBoard } from "./hold";
import { FIELD, numberOf } from "./manual";

const repository = { owner: "fern", repo: "garden" };
const pull = {
  number: 7,
  title: "Keep drafts",
  link: "https://github.com/fern/garden/pull/7",
  author: "kim",
};

test("the short field hint fits and both a number and a GitHub link identify the pull request", () => {
  expect(FIELD).toBe("#123 or GitHub URL");
  for (const value of ["7", "#7", pull.link + "/files"])
    expect(numberOf(value, repository)).toBe(7);
  expect(
    numberOf(pull.link.replace("/garden/", "/other/"), repository),
  ).toBeNull();
});

test("a posted approval shows success and cannot be pressed again", () => {
  expect(
    reviewBoard("fern/garden", pull, { kind: "settled", what: "approved" }),
  ).toMatchObject({
    items: [
      {
        id: "#7",
        group: "Approved",
        tone: "ok",
        word: "Posted on GitHub under your name.",
        press: null,
      },
    ],
  });
});

test("the pull request list gives the available space to the groups in use", () => {
  const posted: Standing = {
    facts: {
      number: 7,
      title: pull.title,
      url: pull.link,
      author: { login: pull.author, bot: false },
      head: "abc",
      headRef: "drafts",
      fork: false,
      state: "open",
      tend: "jo",
      draft: false,
      labels: [],
      baseRef: "main",
      mergeable: "MERGEABLE",
      decision: null,
      ci: null,
      failedChecks: [],
      requestedReviewers: [],
      reviews: [],
      comments: [],
    },
    intake: { kind: "out" },
    progress: null,
    told: false,
    unconfirmed: false,
    confirmed: false,
    covered: false,
    drafted: null,
    hold: null,
    reading: null,
    guard: null,
    reviewer: "t-moss",
    posted: { head: "abc", verdict: "approve", by: "person" },
  };
  expect(boardOf("fern/garden", true, [posted])).toMatchObject({
    groups: [{ name: GROUPS.posted, waits: false }],
  });
});

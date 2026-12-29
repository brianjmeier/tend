import { expect, test } from "bun:test";

import { unnamedReference, type Trouble } from "tend";

import { ticketNamed } from "../build/title";
import { landsByYouTrouble, proofLetter, waitClosedTrouble } from "./words";

const HEAD = "c93d54c000000000000000000000000000000000";

const PULL = {
  owner: "acme",
  repo: "shelf",
  number: 5153,
  url: "https://github.com/acme/shelf/pull/5153",
  title: "Keep lids in one place",
};

const LIDS = { key: "SHELF-12", brief: "Shut the lids.\n\nEvery one of them." };

const JARS = { key: "SHELF-13", brief: "Label the jars." };

const headlines = (trouble: Trouble): readonly string[] => [
  ...trouble.questions.map((one) => one.question),
  trouble.holdsUp ?? "",
];

test.each([
  ["what only the person clears", landsByYouTrouble(PULL, HEAD, ["it"], 0)],
  ["a wait that cannot end", waitClosedTrouble(LIDS, JARS, "closed", 0)],
])(
  "the ask about %s gives no work by its number alone, not even in its question or what it holds up read by itself",
  (_, trouble) => {
    expect([
      ...headlines(trouble).map((one) => unnamedReference([one])),
      unnamedReference([...headlines(trouble), trouble.context]),
    ]).toEqual([null, null, null]);
  },
);

test.each([
  ["SHELF-12", "SHELF-12\nKeep lids on", "Keep lids on"],
  ["SHELF-12 — Keep lids on", "Build it", "Keep lids on"],
  ["42", "Keep lids on", "Keep lids on"],
  ["shelf-12", "Keep lids on", "Keep lids on"],
])("the goal is visible for %s", (key, brief, goal) => {
  expect(ticketNamed({ key, brief })).toBe(goal);
});

test("a ticket whose key says what it is keeps its key alone", () => {
  expect(
    waitClosedTrouble(
      { key: "lids", brief: "Shut the lids." },
      { key: "jars", brief: null },
      "ended",
      0,
    ).questions[0]!.question,
  ).toBe("What becomes of lids?");
});

test("the letter about a missing proof opens with a name for the work, up to its first colon", () => {
  const letter = proofLetter(PULL, HEAD, ["the tests pass"]);
  expect([letter.split(":")[0], letter.includes(PULL.url)]).toEqual([
    "the proof acme/shelf#5153 still needs",
    true,
  ]);
});

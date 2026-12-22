import { expect, test } from "bun:test";

import { unnamedReference, type Trouble } from "tend";

import {
  adrMergeTrouble,
  builderEndedTrouble,
  landsByYouTrouble,
  waitClosedTrouble,
} from "./words";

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
  ["merging an ADR", adrMergeTrouble(PULL, HEAD, 0)],
  ["a Builder that ended", builderEndedTrouble(PULL, HEAD, HEAD, [], 0)],
  [
    "a Builder that ended, held",
    builderEndedTrouble(PULL, HEAD, HEAD, ["CI is red"], 0),
  ],
  [
    "a Builder that ended, moved",
    builderEndedTrouble(PULL, HEAD, "0".repeat(40), [], 0),
  ],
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

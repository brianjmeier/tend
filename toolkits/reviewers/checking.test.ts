import { describe, expect, test } from "bun:test";

import {
  CHECKED_WITHIN_MS,
  dueOf,
  heldPosting,
  type Checked,
  type Checking,
  type Draft,
  type Judgment,
} from "./checking";
import { notJudgedWithin, READER_ENDED } from "./words";

const finding = (words: string, verdict: Judgment | null): Checked => ({
  words,
  path: "src/kettle.ts",
  line: 1,
  lines: "src/kettle.ts, line 1:",
  judged:
    verdict === null ? null : { verdict, why: `${words} judged ${verdict}` },
});

const reading: Checking = { kind: "reading", reader: "t-reader", since: 0 };

const drafted = (
  verdict: Draft["verdict"],
  findings: readonly Checked[],
  checking: Checking,
): Draft => ({
  id: "one",
  link: "https://github.com/o/r/pull/7",
  reviewer: "t-reviewer",
  head: "abc",
  round: 0,
  verdict,
  summary: "abc1234",
  findings,
  checking,
});

const posting = (...bodies: readonly string[]) => ({
  kind: "post",
  posting: {
    summary: "abc1234",
    comments: bodies.map((body) => ({ path: "src/kettle.ts", line: 1, body })),
  },
});

const WORKING = { kind: "reading" } as const;

describe("what is due on a review's draft once its reader has judged, failed, or gone quiet", () => {
  test.each([
    [
      "every finding kept posts them all under the Reviewer's verdict",
      drafted(
        "changes",
        [finding("a", "needs-change"), finding("b", "needs-answer")],
        reading,
      ),
      WORKING,
      0,
      posting("a", "b"),
    ],
    [
      "a dropped finding is left out of what posts",
      drafted(
        "changes",
        [finding("a", "nothing"), finding("b", "needs-change")],
        reading,
      ),
      WORKING,
      0,
      posting("b"),
    ],
    [
      "an approval whose findings were all dropped posts its summary alone",
      drafted("approve", [finding("a", "nothing")], reading),
      { kind: "idle" },
      0,
      posting(),
    ],
    [
      "an ask for changes whose findings were all dropped posts nothing and gives the reasons",
      drafted(
        "changes",
        [finding("a", "nothing"), finding("b", "nothing")],
        reading,
      ),
      { kind: "idle" },
      0,
      {
        kind: "dropped",
        reasons: [
          { finding: "a", why: "a judged nothing" },
          { finding: "b", why: "b judged nothing" },
        ],
      },
    ],
    [
      "a reader still at work waits",
      drafted(
        "changes",
        [finding("a", "needs-change"), finding("b", null)],
        reading,
      ),
      WORKING,
      CHECKED_WITHIN_MS,
      { kind: "wait" },
    ],
    [
      "a reader that ended first holds the draft",
      drafted("changes", [finding("a", null)], reading),
      { kind: "idle" },
      0,
      { kind: "hold", why: READER_ENDED },
    ],
    [
      "a reader its model refused holds the draft",
      drafted("approve", [finding("a", null)], reading),
      { kind: "failed", why: "refused", items: ["finding:1"] },
      0,
      { kind: "hold", why: "refused" },
    ],
    [
      "a reader the daemon stopped holds the draft",
      drafted("approve", [finding("a", null)], reading),
      { kind: "failed", why: "stopped", items: ["finding:1"] },
      0,
      { kind: "hold", why: "stopped" },
    ],
    [
      "a reader that ended its turn unjudged holds the draft",
      drafted("approve", [finding("a", null)], reading),
      { kind: "failed", why: "idle", items: ["finding:1"] },
      0,
      { kind: "hold", why: "idle" },
    ],
    [
      "a reader silent past its time holds the draft",
      drafted("approve", [finding("a", null)], reading),
      WORKING,
      CHECKED_WITHIN_MS + 1,
      { kind: "hold", why: notJudgedWithin(15) },
    ],
    [
      "a reader not yet on the draft past its time holds it",
      drafted("approve", [finding("a", null)], { kind: "starting", since: 0 }),
      { kind: "idle" },
      CHECKED_WITHIN_MS + 1,
      { kind: "hold", why: notJudgedWithin(15) },
    ],
    [
      "a fresh draft needs its reader started",
      drafted("approve", [finding("a", null)], { kind: "starting", since: 0 }),
      { kind: "idle" },
      0,
      { kind: "start" },
    ],
    [
      "a held draft waits for the person, whatever its reader does",
      drafted("changes", [finding("a", "nothing")], { kind: "held", why: "w" }),
      { kind: "idle" },
      CHECKED_WITHIN_MS + 1,
      { kind: "wait" },
    ],
  ] as const)("%s", (_name, given, reader, now, expected) => {
    expect(dueOf(given, reader, now)).toEqual(expected as never);
  });

  test("a held draft shows what its check did not drop: what was kept, and what was never judged", () => {
    expect(
      heldPosting(
        drafted(
          "changes",
          [
            finding("a", "nothing"),
            finding("b", "needs-change"),
            finding("c", null),
          ],
          { kind: "held", why: "w" },
        ),
      ),
    ).toEqual(posting("b", "c").posting);
  });
});

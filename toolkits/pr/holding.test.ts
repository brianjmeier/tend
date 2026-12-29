import { describe, expect, test } from "bun:test";

import type { PrFacts, ReviewState } from "../github/facts";
import {
  handFacts,
  HEAD,
  OLD_HEAD,
  person,
  reviewed,
} from "../github/fixtures";
import { withoutLifted } from "./blocks";
import type { DraftMark } from "./drafts";
import { endedBy, planned } from "./landing";
import {
  EMPTY,
  NOT_BLOCKED,
  setOf,
  type AnsweredNo,
  type Blocked,
  type Write,
} from "./record";
import { DEFAULT_RULINGS } from "./rulings";

const SET_AT = Date.parse("2026-01-05T09:00:00Z");

const REVIEWS = [
  "none",
  "commented",
  "approved",
  "changes requested",
  "comment dismissed",
  "approval dismissed",
  "change request dismissed",
] as const;
const AUTO_MERGE = ["off", "on", "on, and GitHub refuses it off"] as const;
const QUEUE = ["out", "in", "in, and GitHub refuses it out"] as const;
const LABELS = ["plain", "ADR"] as const;
const DRAFTS = ["leave the queue", "keep their place in it"] as const;
const PUSHED = ["never", "while it waits"] as const;

type Row = {
  readonly review: (typeof REVIEWS)[number];
  readonly autoMerge: (typeof AUTO_MERGE)[number];
  readonly queue: (typeof QUEUE)[number];
  readonly label: (typeof LABELS)[number];
  readonly drafts: (typeof DRAFTS)[number];
  readonly pushed: (typeof PUSHED)[number];
};

const ROWS: readonly Row[] = REVIEWS.flatMap((review) =>
  AUTO_MERGE.flatMap((autoMerge) =>
    QUEUE.flatMap((queue) =>
      LABELS.flatMap((label) =>
        DRAFTS.flatMap((drafts) =>
          PUSHED.map((pushed) => ({
            review,
            autoMerge,
            queue,
            label,
            drafts,
            pushed,
          })),
        ),
      ),
    ),
  ),
);

const nameOf = (row: Row): string =>
  `${row.label}, review ${row.review}, auto-merge ${row.autoMerge}, queue ${row.queue}, drafts ${row.drafts}, pushed ${row.pushed}`;

const GIVEN: Readonly<Record<Row["review"], ReviewState | null>> = {
  none: null,
  commented: "COMMENTED",
  approved: "APPROVED",
  "changes requested": "CHANGES_REQUESTED",
  "comment dismissed": "COMMENTED",
  "approval dismissed": "APPROVED",
  "change request dismissed": "CHANGES_REQUESTED",
};

const reviewFacts = (review: Row["review"]): Partial<PrFacts> => {
  const was = GIVEN[review];
  if (was === null) return {};
  const dismissed = review.endsWith("dismissed");
  return {
    decision: review === "changes requested" ? "CHANGES_REQUESTED" : null,
    reviews: [
      {
        ...reviewed("R1", person("kim"), dismissed ? "DISMISSED" : was, HEAD),
        submittedAt: "2026-01-05T09:10:00Z",
      },
    ],
    dismissals: dismissed
      ? [{ review: "R1", by: person("lee"), was, byPush: false }]
      : [],
  };
};

const clears = ({ review, label }: Row): boolean =>
  label === "plain" &&
  (review === "approved" || review === "change request dismissed");

type GitHub = {
  draft: boolean;
  queued: boolean;
  autoMerge: boolean;
};

const mergesByItself = (on: GitHub): boolean =>
  !on.draft && (on.autoMerge || on.queued);

const run = (row: Row) => {
  const on: GitHub = {
    draft: false,
    queued: row.queue !== "out",
    autoMerge: row.autoMerge !== "off",
  };
  const kept: { book: Blocked | null } = {
    book: {
      ...NOT_BLOCKED,
      blocks: [
        setOf({ kind: "review", login: "kim" }, [
          { kind: "hand", by: "tendy:t-1", at: SET_AT },
        ]),
      ],
      unmet: [{ kind: "review", login: "kim" }],
    },
  };
  const log: { id: string; ready: boolean }[] = [];
  const made: { mark: DraftMark | null } = { mark: null };
  const refuses = (write: Write): boolean =>
    (write === "autoMergeOff" && row.autoMerge.includes("refuses")) ||
    (write === "dequeue" && row.queue.includes("refuses"));
  const apply = (write: Write): void => {
    if (write === "draft")
      made.mark = {
        after: log.at(-1)?.id ?? null,
        by: "tend",
        outOfDraft: true,
      };
    if (write === "draft" || write === "ready")
      log.push({ id: `E${log.length + 1}`, ready: write === "ready" });
    if (write === "draft") {
      on.draft = true;
      on.queued = on.queued && row.drafts === "keep their place in it";
    }
    if (write === "ready") on.draft = false;
    if (write === "dequeue") on.queued = false;
    if (write === "autoMergeOff") on.autoMerge = false;
    if (write === "autoMergeOn") on.autoMerge = true;
  };
  const look = (review: Row["review"], head: string): readonly string[] => {
    const held = review === row.review ? !clears(row) : true;
    const facts = handFacts({
      head,
      ...reviewFacts(review),
      labels: row.label === "ADR" ? ["adr"] : [],
      draft: on.draft,
      drafts: { log: [...log], whole: true },
      autoMerge: on.autoMerge,
      autoMergeMethod: on.autoMerge ? "SQUASH" : null,
      queuePosition: on.queued ? 1 : null,
    });
    const book = kept.book;
    const plan = planned(
      {
        ...EMPTY,
        blocked:
          book === null
            ? null
            : withoutLifted(
                book,
                endedBy(book, facts, 0).map((one) => one.set),
              ),
      },
      facts,
      [],
      DEFAULT_RULINGS,
      (hand) => hand,
      {
        preserve: false,
        own:
          row.label === "ADR"
            ? [{ who: "person", line: "your yes: an ADR", holds: "merge" }]
            : [],
      },
      {
        made: made.mark,
        seen: { last: null },
        wasReady: true,
        verified: false,
        returned: false,
      },
    );
    const accepted: Write[] = [];
    const answeredNo: AnsweredNo[] = [];
    const wrong: string[] = [];
    for (const write of plan.owed.writes) {
      if (refuses(write)) answeredNo.push({ write, head, why: "no" });
      else {
        const before = mergesByItself(on);
        apply(write);
        accepted.push(write);
        if (held && !before && mergesByItself(on))
          wrong.push(`${write} lets GitHub merge`);
        if (held && write === "autoMergeOn") wrong.push("auto-merge came back");
      }
    }
    if (plan.book !== null)
      kept.book = plan.owed.next(plan.book, { accepted, answeredNo });
    return wrong;
  };
  const first = row.pushed === "never" ? HEAD : OLD_HEAD;
  const wrong = [...look("none", first), ...look("none", first)];
  const waiting = mergesByItself(on);
  wrong.push(
    ...look("none", HEAD),
    ...look("none", HEAD),
    ...look(row.review, HEAD),
    ...look(row.review, HEAD),
    ...look(row.review, HEAD),
  );
  return { on, wrong, waiting, waits: kept.book?.blocks.length ?? 0 };
};

describe("while a review, a change request or the person's word stands in the way, Tend never lets GitHub merge", () => {
  test.each(ROWS.map((row) => [nameOf(row), row] as const))("%s", (_, row) => {
    const { on, wrong, waiting, waits } = run(row);
    expect([wrong, waiting]).toEqual([[], false]);
    if (!clears(row)) {
      expect(mergesByItself(on)).toBe(false);
      return;
    }
    expect([waits, on.draft, mergesByItself(on)]).toEqual([
      0,
      false,
      row.autoMerge !== "off" ||
        row.queue === "in" ||
        (row.queue !== "out" && row.drafts === "keep their place in it"),
    ]);
  });

  test("the wait ends on a verdict alone: an approval or a change request, and no comment or dismissed approval", () => {
    const ended = REVIEWS.filter(
      (review) =>
        run({
          review,
          autoMerge: "off",
          queue: "out",
          label: "plain",
          drafts: "leave the queue",
          pushed: "never",
        }).waits === 0,
    );
    expect(ended).toEqual([
      "approved",
      "changes requested",
      "change request dismissed",
    ]);
  });
});

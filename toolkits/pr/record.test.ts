import { describe, expect, test } from "bun:test";
import type { Json, Store } from "tend";
import { memoryStore } from "tend/testing";

import {
  change,
  decodeRecord,
  EMPTY,
  NOT_BLOCKED,
  setOf,
  type PrRecord,
  keyOf,
  readRecord,
  storedRecord,
} from "./record";

const { carried: _carried, ...BEFORE_AGREEMENTS } = EMPTY;

const ONE = { owner: "Acme", repo: "Kettle", number: 7 };

const KEY = "pr:acme/kettle#7";

const storeHolding = (
  kept: Json | null,
): { readonly store: Store; readonly now: () => Json | null } => {
  const store = memoryStore(kept === null ? {} : { [KEY]: kept }, () => false);
  return { store, now: () => store.values.get(KEY) ?? null };
};

describe("the record pr keeps per pull request", () => {
  test("lives under one key per pull request, owner and repository lower-cased", () => {
    expect(keyOf(ONE)).toBe(KEY);
  });

  test("nothing kept reads as the empty record", async () => {
    expect(await readRecord(storeHolding(null), ONE)).toEqual({
      kind: "kept",
      record: EMPTY,
    });
  });

  test("a record with a field this version does not know reads as refused, never with the field dropped", async () => {
    const newer = { ...EMPTY, lanes: [{ kind: "fast" }] };
    const read = decodeRecord(KEY, newer);
    expect(read.kind).toBe("refused");
    expect(read.kind === "refused" ? read.why : "").toContain(
      "does not read as this version's record",
    );
  });

  test("a record missing a field this version keeps reads as refused, never with the field made up", () => {
    const { nudged: _nudged, ...short } = EMPTY;
    expect(decodeRecord(KEY, short).kind).toBe("refused");
  });

  const OLD = {
    claim: null,
    progress: [],
    rules: null,
    gates: [],
    held: null,
    nudged: null,
    nudgeRefused: null,
    verdicts: [],
    waits: [],
    holding: null,
  };

  test("a record as the build before verdicts wrote it, with no verdicts, refused nudge or bar, reads as one with none of them", () => {
    const earlier = {
      claim: { tendy: "t-x", until: 9 },
      progress: [],
      rules: null,
      gates: [],
      held: null,
      nudged: "abc1234",
    };
    expect(decodeRecord(KEY, earlier)).toEqual({
      kind: "kept",
      record: {
        ...EMPTY,
        claim: { tendy: "t-x", until: 9 },
        nudged: "abc1234",
      },
    });
  });

  test("a record as main kept it before holders, with the bar it marked, reads as tended by nobody and in no garden, the bar left behind", () => {
    const { holding: _holding, ...kept } = { ...OLD, nudged: "abc1234" };
    expect(
      decodeRecord(KEY, { ...kept, bar: { head: "abc1234", title: "Kettle" } }),
    ).toEqual({ kind: "kept", record: { ...EMPTY, nudged: "abc1234" } });
  });

  test("a tending is kept with the pull request, the garden, who tends it, who tended it last, whether it is left alone and the Fixers started for it in a row, the branch its worktree went onto and whether it comes from a fork", () => {
    const tending = {
      pull: { owner: "Acme", repo: "Kettle", number: 7 },
      garden: "t-home",
      tendy: null,
      was: "t-x",
      left: { why: "you ended sorrel, which tended it", owes: null },
      fixers: { owing: "ci:abc", count: 2 },
      branch: "robin/kettle",
      watching: false,
      fork: false,
    };
    expect(decodeRecord(KEY, { ...EMPTY, tending })).toEqual({
      kind: "kept",
      record: { ...EMPTY, tending },
    });
  });

  test("a holding kept before tenders, and before pull requests could be left alone, reads as its tending, not left, with no Fixers counted, no branch and not yet known to be a fork or not", () => {
    const holding = {
      pull: { owner: "Acme", repo: "Kettle", number: 7 },
      garden: "t-home",
      tendy: null,
      was: "t-x",
    };
    expect(decodeRecord(KEY, { ...OLD, holding })).toEqual({
      kind: "kept",
      record: {
        ...EMPTY,
        tending: {
          ...holding,
          watching: true,
          left: null,
          fixers: null,
          branch: null,
          fork: null,
        },
      },
    });
  });

  test("a record with a block of a kind this version does not know reads as refused", () => {
    const blocked = {
      blocks: [
        { block: { kind: "someday" }, by: "person", at: 1, reason: "set" },
      ],
      proofs: [],
      unmet: [],
      judgedAt: null,
      drafted: false,
      requeue: false,
      merged: [],
      noted: null,
    };
    expect(decodeRecord(KEY, { ...BEFORE_AGREEMENTS, blocked }).kind).toBe(
      "refused",
    );
    expect(
      decodeRecord(KEY, {
        ...BEFORE_AGREEMENTS,
        blocked: {
          ...blocked,
          blocks: [
            { block: { kind: "preview" }, by: "person", at: 1, reason: "set" },
          ],
        },
      }).kind,
    ).toBe("kept");
  });

  describe("a record kept before blocks", () => {
    const rules = (
      sets: readonly Json[],
      more: { readonly [key: string]: Json },
    ) => ({
      rules: sets,
      proofs: [],
      unmet: ["words no longer read"],
      judgedAt: "abc1234",
      drafted: true,
      requeue: false,
      merged: [4],
      noted: null,
      ...more,
    });
    const blockedOf = (value: Json) => {
      const read = decodeRecord(KEY, value);
      return read.kind === "kept" ? read.record.blocked : read.why;
    };

    test("an after rule reads as a pull request block, a note as something the person says yes to, and the rest as they were; what is unmet is judged again", () => {
      const sets: readonly Json[] = [
        { rule: { kind: "after", pr: 4 }, by: "tendy:t-1", at: 1 },
        { rule: { kind: "after", pr: 5 }, by: "person", at: 2 },
        {
          rule: { kind: "note", text: "wait for the launch" },
          by: "person",
          at: 3,
        },
        { rule: { kind: "approvals", count: 2 }, by: "person", at: 4 },
      ];
      expect(blockedOf({ ...OLD, rules: rules(sets, {}) })).toEqual({
        blocks: [
          {
            block: { kind: "pr", pr: 4 },
            by: "tendy:t-1",
            at: 1,
            reasons: [{ kind: "earlier", by: "tendy:t-1", at: 1 }],
          },
          {
            block: { kind: "pr", pr: 5 },
            by: "person",
            at: 2,
            reasons: [{ kind: "earlier", by: "person", at: 2 }],
          },
          {
            block: { kind: "approvals", count: 2 },
            by: "person",
            at: 4,
            reasons: [{ kind: "earlier", by: "person", at: 4 }],
          },
        ],
        unmet: [
          { kind: "pr", pr: 5 },
          { kind: "approvals", count: 2 },
        ],
        judgedAt: null,
        drafted: true,
        requeue: false,
        requeueMethod: null,
        merged: [4],
        noted: null,
        answeredNo: [],
      });
    });

    test("each gate reads as a check block, its name dropped", () => {
      const read = blockedOf({
        ...OLD,
        gates: [{ name: "preview", check: "deploy", by: "tendy:t-1", at: 3 }],
      });
      expect(read).toMatchObject({
        blocks: [
          { block: { kind: "check", check: "deploy" }, by: "tendy:t-1", at: 3 },
        ],
        unmet: [{ kind: "check", check: "deploy" }],
        drafted: false,
        judgedAt: null,
      });
    });

    test("the person's Draft press hold reads as something the person says yes to", () => {
      const read = decodeRecord(KEY, { ...OLD, held: 9 });
      expect(
        read.kind === "kept"
          ? [
              read.record.blocked?.blocks,
              read.record.carried.map((one) => [one.doer, one.what]),
            ]
          : read.why,
      ).toEqual([[], [["person", "release the Draft press hold"]]]);
    });

    test("a record with no rules, gates or hold reads as blocked by nothing", () => {
      expect(blockedOf(OLD)).toBeNull();
    });
  });

  test("a change to a record it cannot read is refused and leaves the record as it was", async () => {
    const newer = { ...EMPTY, lanes: [{ kind: "fast" }] };
    const held = storeHolding(newer);
    const changed = await change(held, ONE, (record) => ({
      record: { ...record, claim: { tendy: "t-x", until: 1 } },
      value: null,
    }));
    expect(changed.kind).toBe("refused");
    expect(held.now()).toEqual(newer);
  });

  test("a change keeps the fields it does not touch, and an emptied record is removed", async () => {
    const held = storeHolding({
      ...EMPTY,
      claim: { tendy: "t-x", until: 9 },
      progress: [
        { by: "tendy:t-x", comment: 4, seed: 1, edits: 2, lines: ["one"] },
      ],
    });
    await change(held, ONE, (record) => ({
      record: { ...record, claim: null },
      value: null,
    }));
    expect(held.now()).toEqual({
      ...BEFORE_AGREEMENTS,
      progress: [
        { by: "tendy:t-x", comment: 4, seed: 1, edits: 2, lines: ["one"] },
      ],
    });
    await change(held, ONE, (record) => ({
      record: { ...record, progress: [] },
      value: null,
    }));
    expect(held.now()).toBeNull();
  });
});

describe("a hold kept as a block, before agreements", () => {
  const action = (doer: string, what: string): Json => ({
    kind: "action",
    doer,
    what,
    startedBy: null,
  });
  const kept = (block: Json, at: number): Json => ({
    block,
    reasons: [{ kind: "hand", by: "person", at }],
  });
  const HELD: readonly Json[] = [
    { kind: "preview" },
    { kind: "testRecord" },
    action("person", "legal agrees"),
    action("tendy:t-9", "rebase it"),
  ];
  const before = {
    ...BEFORE_AGREEMENTS,
    blocked: {
      blocks: HELD.map(kept),
      proofs: [],
      unmet: HELD,
      judgedAt: "abc",
      drafted: true,
      requeue: false,
      requeueMethod: null,
      merged: [],
      noted: null,
      answeredNo: [],
    },
  } as unknown as Json;

  test("is carried with who was to clear it, or nobody by name for a proof, and blocks nothing of its own", () => {
    const read = decodeRecord(KEY, before);
    if (read.kind === "refused") throw new Error(read.why);
    expect([
      read.record.carried.map((one) => [one.doer, one.what]),
      read.record.blocked?.blocks,
      read.record.blocked?.unmet,
    ]).toEqual([
      [
        [null, "a preview round"],
        [null, "a test record"],
        ["person", "legal agrees"],
        ["tendy:t-9", "rebase it"],
      ],
      [],
      [],
    ]);
  });

  test("is stored back as it was, so the version that wrote it still reads it", () => {
    const read = decodeRecord(KEY, before);
    if (read.kind === "refused") throw new Error(read.why);
    expect(storedRecord(read.record)).toEqual(before);
  });
});

test("a 0.0.7 manual hold remains readable and effective on update", () => {
  const block = { kind: "pr", pr: 1 } as const;
  const prior = {
    ...BEFORE_AGREEMENTS,
    blocked: {
      blocks: [{ block, by: "person", at: 10 }],
      proofs: [],
      unmet: [block],
      judgedAt: null,
      drafted: true,
      requeue: false,
      requeueMethod: null,
      merged: [],
      noted: null,
      answeredNo: [],
    },
  };
  const read = decodeRecord(KEY, prior as unknown as Json);
  expect(read.kind).toBe("kept");
  if (read.kind === "kept") {
    expect(read.record.blocked?.unmet).toEqual([block]);
    expect(read.record.blocked?.blocks[0]?.by).toBe("person");
  }
});

test("a wait that ends at a time is stored in words an earlier version reads as something the person clears, and reads back as itself", () => {
  const until = {
    kind: "until",
    at: Date.parse("2026-01-05T11:00:00Z"),
  } as const;
  const kept: PrRecord = {
    ...EMPTY,
    blocked: {
      ...NOT_BLOCKED,
      blocks: [setOf(until, [{ kind: "hand", by: "tendy:t-1", at: 1 }])],
      unmet: [until],
    },
  };
  const stored = storedRecord(kept);
  const block = {
    kind: "action",
    doer: "person",
    what: "until 2026-01-05T11:00:00Z",
    startedBy: null,
  };
  expect(stored).toMatchObject({
    blocked: { blocks: [{ block }], unmet: [block] },
  });
  expect(decodeRecord(KEY, stored)).toEqual({ kind: "kept", record: kept });
});

test("a preview an earlier version kept as proven still counts at that head, and is stored back with it", () => {
  const proof = { kind: "preview", head: "a1", link: "l", by: "t", at: 1 };
  const set = {
    block: { kind: "preview" },
    reasons: [{ kind: "hand", by: "tendy:t-1", at: 1 }],
  };
  const { carried: _carried, ...bare } = EMPTY;
  const earlier = {
    ...bare,
    blocked: {
      ...NOT_BLOCKED,
      blocks: [set],
      unmet: [{ kind: "preview" }],
      proofs: [proof],
    },
  } as unknown as Json;
  const read = decodeRecord(KEY, earlier);
  if (read.kind === "refused") throw new Error(read.why);
  expect([
    read.record.carried.map((one) => [one.what, one.shownAt]),
    storedRecord(read.record),
  ]).toEqual([[["a preview round", ["a1"]]], earlier] as never);
});

describe("a wait kept before Tend recorded why it stands", () => {
  const block = { kind: "pr", pr: 1 } as const;
  const blockedWith = (sets: readonly Json[]): Json =>
    ({
      ...BEFORE_AGREEMENTS,
      blocked: {
        blocks: sets,
        proofs: [],
        unmet: [block],
        judgedAt: null,
        drafted: true,
        requeue: false,
        requeueMethod: null,
        merged: [],
        noted: null,
        answeredNo: [],
      },
    }) as unknown as Json;
  const reasonsOf = (value: Json): Json => {
    const read = decodeRecord(KEY, value);
    return read.kind === "kept"
      ? (read.record.blocked?.blocks.map(
          (set) => set.reasons,
        ) as unknown as Json)
      : read.why;
  };

  test("a 0.0.7 wait reads as one earlier reason by its author, and one of the branch before as set by hand, also where an arrow of a merge train set it", () => {
    const sets: readonly Json[] = [
      { block, by: "tendy:t-1", at: 10 },
      { block: { kind: "pr", pr: 2 }, by: "tendy:t-1", at: 11, reason: "set" },
      {
        block: { kind: "pr", pr: 3 },
        by: "tendy:t-2",
        at: 12,
        reason: "drawn",
      },
      { block: { kind: "pr", pr: 4 }, by: "person", at: 13, reason: "both" },
    ];
    expect(reasonsOf(blockedWith(sets))).toEqual([
      [{ kind: "earlier", by: "tendy:t-1", at: 10 }],
      [{ kind: "hand", by: "tendy:t-1", at: 11 }],
      [{ kind: "hand", by: "tendy:t-2", at: 12 }],
      [{ kind: "hand", by: "person", at: 13 }],
    ]);
  });

  test("a wait an arrow of a merge train set, with steps kept, reads as an ordinary one, and beside another reason leaves that reason alone unless the person drew it", () => {
    const steps = [{ call: "pr.view", input: {} }];
    const drawn = { kind: "train", by: "tendy:t-1", at: 9, steps };
    const byHand = { kind: "hand", by: "person", at: 5 };
    const earlier = { kind: "earlier", by: "tendy:t-1", at: 4 };
    expect([
      reasonsOf(blockedWith([{ block, reasons: [drawn] }])),
      reasonsOf(blockedWith([{ block, reasons: [drawn, byHand] }])),
      reasonsOf(blockedWith([{ block, reasons: [earlier, drawn] }])),
      reasonsOf(
        blockedWith([
          { block, reasons: [earlier, { ...drawn, by: "person" }] },
        ]),
      ),
    ]).toEqual([
      [[{ kind: "hand", by: "tendy:t-1", at: 9 }]],
      [[byHand]],
      [[earlier]],
      [[earlier, { kind: "hand", by: "person", at: 9 }]],
    ]);
  });

  test("converting twice reads the same, so a write cut short and read again changes nothing", () => {
    const first = decodeRecord(
      KEY,
      blockedWith([{ block, by: "person", at: 10 }]),
    );
    if (first.kind !== "kept") throw new Error(first.why);
    expect(decodeRecord(KEY, first.record as unknown as Json)).toEqual(first);
  });

  test("a wait with no reason left, or a reason this version does not know, reads as refused", () => {
    expect([
      decodeRecord(KEY, blockedWith([{ block, reasons: [] }])).kind,
      decodeRecord(
        KEY,
        blockedWith([{ block, by: "person", at: 10, reason: "someday" }]),
      ).kind,
    ]).toEqual(["refused", "refused"]);
  });
});

import { describe, expect, test } from "bun:test";
import type { Store } from "tend";
import { memoryStore } from "tend/testing";

import { EMPTY, keyOf, readRecord } from "./record";
import {
  keepVerdicts,
  SENTENCE_AT_MOST,
  VERDICTS_KEPT_AT_MOST,
  type Judging,
} from "./verdicts";

const ONE = { owner: "o", repo: "r", number: 1 };

const memory = (): { readonly store: Store } => ({
  store: memoryStore({}, () => false),
});

const READ = "0123456789abcdef";

const reading = (changes: { readonly [field: string]: string | number }) =>
  ({
    finding: "thread:T1",
    read: READ,
    verdict: "needs-change",
    why: "the loop never ends",
    to: "@olive",
    by: "tendy:t-reader",
    at: 5,
    ...changes,
  }) as const;

const keepVerdict = async (
  held: ReturnType<typeof memory>,
  ref: typeof ONE,
  judging: Judging,
) => (await keepVerdicts(held, ref, [judging]))[0]!;

const verdictsOf = async (held: ReturnType<typeof memory>) => {
  const read = await readRecord(held, ONE);
  return read.kind === "kept" ? read.record.verdicts : read.why;
};

describe("a verdict on a finding, kept on its pull request's record", () => {
  test("is kept with the finding it judges, the words it read, its sentence, who wrote the finding, who judged it and when", async () => {
    const held = memory();
    const kept = await keepVerdict(held, ONE, reading({}));
    expect(kept.kind).toBe("done");
    expect(await verdictsOf(held)).toEqual([
      {
        finding: "thread:T1",
        read: READ,
        verdict: "needs-change",
        why: "the loop never ends",
        to: "@olive",
        by: "tendy:t-reader",
        at: 5,
      },
    ]);
  });

  test("a second verdict on the same finding replaces the first, whatever words it read, and one on another finding sits beside it", async () => {
    const held = memory();
    await keepVerdict(held, ONE, reading({}));
    await keepVerdict(
      held,
      ONE,
      reading({ finding: "comment:C1", verdict: "needs-answer" }),
    );
    await keepVerdict(
      held,
      ONE,
      reading({
        verdict: "nothing",
        why: "it was answered in the thread",
        read: "fedcba9876543210",
      }),
    );
    expect(
      (
        (await verdictsOf(held)) as readonly {
          readonly finding: string;
          readonly verdict: string;
        }[]
      ).map((one) => [one.finding, one.verdict]),
    ).toEqual([
      ["comment:C1", "needs-answer"],
      ["thread:T1", "nothing"],
    ]);
  });

  test("verdicts on other findings are kept across pushes, the latest 200 of them", async () => {
    const held = memory();
    await Array.from(
      { length: VERDICTS_KEPT_AT_MOST + 1 },
      (_, at) => at,
    ).reduce(async (before, at) => {
      await before;
      await keepVerdict(held, ONE, reading({ finding: `comment:C${at}` }));
    }, Promise.resolve());
    const kept = (await verdictsOf(held)) as readonly {
      readonly finding: string;
    }[];
    expect([
      VERDICTS_KEPT_AT_MOST,
      kept.length,
      kept[0]?.finding,
      kept.at(-1)?.finding,
    ]).toEqual([200, 200, "comment:C1", "comment:C200"]);
  });

  test("a record kept before verdicts read words lets go of its verdicts and waits judged by head, and keeps the rest", async () => {
    const held = memory();
    await held.store.put(keyOf(ONE), {
      claim: null,
      progress: [],
      rules: null,
      gates: [],
      held: 7,
      nudged: null,
      verdicts: [
        {
          finding: "thread:T1",
          head: "a".repeat(40),
          verdict: "nothing",
          why: "thanks",
          by: "tendy:t-reader",
          at: 1,
        },
      ],
      waits: [{ finding: "thread:T1", head: "a".repeat(40), owedAt: 9 }],
    });
    const read = await readRecord(held, ONE);
    expect(
      read.kind === "kept"
        ? [
            read.record.blocked?.blocks.map((one) => one.block),
            read.record.verdicts,
            read.record.waits,
          ]
        : read.why,
    ).toEqual([
      [
        {
          kind: "action",
          doer: "person",
          what: "release the Draft press hold",
          startedBy: null,
        },
      ],
      [],
      [{ finding: "thread:T1", head: "a".repeat(40), owedAt: 9, why: null }],
    ]);
  });

  test("a verdict outside needs-change, needs-answer and nothing, words that are blank or run over a line, a finding pr.owes does not name and a blank head are refused, and nothing is kept", async () => {
    const held = memory();
    const refused = await Promise.all(
      [
        reading({ verdict: "maybe" }),
        reading({ why: "  " }),
        reading({ why: "one\ntwo" }),
        reading({ finding: "ci:abc" }),
        reading({ finding: "thread:" }),
        reading({ read: "" }),
      ].map(async (one) => {
        const kept = await keepVerdict(held, ONE, one);
        return kept.kind === "refused" ? [kept.refusing, kept.why] : kept.kind;
      }),
    );
    expect(refused).toEqual([
      [
        "invalid",
        'a verdict is needs-change, needs-answer or nothing, not "maybe"',
      ],
      ["invalid", "a verdict says why in one sentence on one line"],
      ["invalid", "a verdict says why in one sentence on one line"],
      [
        "invalid",
        'a verdict judges one finding as pr.owes names it, comment-review:, comment:, thread: or change: and its id, not "ci:abc"',
      ],
      [
        "invalid",
        'a verdict judges one finding as pr.owes names it, comment-review:, comment:, thread: or change: and its id, not "thread:"',
      ],
      ["invalid", "a verdict names the words it read"],
    ]);
    expect(await readRecord(held, ONE)).toEqual({
      kind: "kept",
      record: EMPTY,
    });
  });

  test("a sentence holding any line or page break is refused, and nothing is kept", async () => {
    const held = memory();
    const breaks = ["\r", "\n", "\v", "\f", "\u0085", "\u2028", "\u2029"];
    const refused = await Promise.all(
      breaks.map(async (one) => {
        const kept = await keepVerdict(
          held,
          ONE,
          reading({ why: `it asks${one}for more` }),
        );
        return kept.kind === "refused" ? kept.why : kept.kind;
      }),
    );
    expect(refused).toEqual(
      breaks.map(() => "a verdict says why in one sentence on one line"),
    );
    expect(await readRecord(held, ONE)).toEqual({
      kind: "kept",
      record: EMPTY,
    });
  });

  test("a sentence is at most 300 characters: one of 300 is kept, one of 301 is refused saying how long it is", async () => {
    const held = memory();
    const at = await keepVerdict(
      held,
      ONE,
      reading({ why: "a".repeat(SENTENCE_AT_MOST) }),
    );
    const over = await keepVerdict(
      held,
      ONE,
      reading({ finding: "comment:C1", why: "a".repeat(SENTENCE_AT_MOST + 1) }),
    );
    expect([
      SENTENCE_AT_MOST,
      at.kind,
      over.kind === "refused" ? over.why : over.kind,
    ]).toEqual([
      300,
      "done",
      "a verdict says why in at most 300 characters, and this one has 301",
    ]);
  });

  test("invisible, control and direction-changing characters in a sentence are kept as their codes", async () => {
    const held = memory();
    await keepVerdict(
      held,
      ONE,
      reading({ why: "fine\u202Eevil\u200Bend\u0007" }),
    );
    expect(
      ((await verdictsOf(held)) as readonly { readonly why: string }[]).map(
        (one) => one.why,
      ),
    ).toEqual(["fine\\u202Eevil\\u200Bend\\u0007"]);
  });

  test("a refusal says at most 60 characters of what it was given", async () => {
    const held = memory();
    const asked = await Promise.all(
      [
        reading({ verdict: "v".repeat(500) }),
        reading({ finding: `thread${"x".repeat(500)}` }),
      ].map(async (one) => {
        const kept = await keepVerdict(held, ONE, one);
        return kept.kind === "refused" ? kept.why.length : 0;
      }),
    );
    expect(asked.every((length) => length > 0 && length < 200)).toBe(true);
  });

  test("several verdicts are kept in one write, and one that is wrong is refused on its own while the rest are kept", async () => {
    const held = memory();
    const writes = { count: 0 };
    const counted = {
      store: {
        ...held.store,
        update: (...args: Parameters<Store["update"]>) => {
          writes.count += 1;
          return held.store.update(...args);
        },
      },
    };
    const kept = await keepVerdicts(counted, ONE, [
      reading({}),
      reading({ finding: "comment:C1", verdict: "maybe" }),
      reading({
        finding: "comment:C2",
        verdict: "nothing",
        why: "it thanks the author",
      }),
    ]);
    expect([
      kept.map((one) => one.kind),
      writes.count,
      await verdictsOf(held),
    ]).toEqual([
      ["done", "refused", "done"],
      1,
      [
        expect.objectContaining({
          finding: "thread:T1",
          verdict: "needs-change",
        }),
        expect.objectContaining({ finding: "comment:C2", verdict: "nothing" }),
      ],
    ]);
  });
});

import { describe, expect, test } from "bun:test";
import type { Json } from "tend";
import { memoryStore, type MemoryStore, type Seed } from "tend/testing";

import type { Setting } from "./blocks";
import { arrowsIn, commitWaits, NO_FAR, waitsIn } from "./depends";
import { blocksEdited } from "./landing";
import { drawnAt, edgeIn, offIn, unedgeIn } from "./train";
import { EMPTY, keyOf, NOT_BLOCKED } from "./record";

const memory = (
  seed: Seed,
): {
  readonly tend: { readonly store: MemoryStore };
  readonly values: MemoryStore["values"];
} => {
  const store = memoryStore(seed, () => false);
  return { tend: { store }, values: store.values };
};

const R1 = { owner: "o", repo: "r", number: 1 };
const R2 = { owner: "o", repo: "r", number: 2 };
const S1 = { owner: "o", repo: "s", number: 1 };

const FERN: Setting = {
  by: "tendy:t-fern",
  person: false,
  started: [],
  at: 20,
  names: (hand) => hand,
  live: () => true,
};

const waitingOn = (
  pr: number,
  extra: { readonly [field: string]: Json },
): Json =>
  ({
    ...EMPTY,
    blocked: {
      ...NOT_BLOCKED,
      blocks: [
        { block: { kind: "pr", pr }, by: "tendy:t-fern", at: 10, ...extra },
      ],
      unmet: [{ kind: "pr", pr }],
    },
  }) as unknown as Json;

describe("the waits a commit sees", () => {
  test("waits of another repository with the same numbers never join this repository's graph", async () => {
    const { tend } = memory({
      [keyOf(R2)]: waitingOn(1, { reason: "set" }),
      [keyOf(S1)]: waitingOn(2, { reason: "set" }),
    });
    const seen: string[] = [];
    await commitWaits(tend, R1, (repo) => {
      seen.push(
        ...waitsIn(repo).map(
          (one) =>
            `${one.waits.repo}#${one.waits.number}→${one.on.repo}#${one.on.number}`,
        ),
      );
      return {
        kind: "refused",
        missingPull: false,
        refusing: "invalid",
        why: "only looking",
      };
    });
    expect(seen).toEqual(["r#2→r#1"]);
  });

  test("a record of this repository that does not read stops a new wait between pull requests, and the record is left as it was", async () => {
    const { tend, values } = memory({ [keyOf(R2)]: { garbled: true } });
    const answer = await commitWaits(tend, R1, (repo) =>
      blocksEdited(
        repo,
        R1,
        { kind: "add", block: { kind: "pr", pr: 3 } },
        FERN,
        NO_FAR,
      ),
    );
    expect([answer.kind, values.get(keyOf(R2)), values.has(keyOf(R1))]).toEqual(
      ["refused", { garbled: true }, false],
    );
  });

  test("a train that does not read leaves a hand-set wait free to lift, refuses lifting one a train draws, and is left as it was", async () => {
    const { tend, values } = memory({
      "train:g": { edges: "garbled" },
      [keyOf(R2)]: waitingOn(1, { reason: "set" }),
      [keyOf(R1)]: waitingOn(3, { reason: "drawn" }),
    });
    const handSet = await commitWaits(tend, R2, (repo) =>
      blocksEdited(
        repo,
        R2,
        { kind: "remove", block: { kind: "pr", pr: 1 } },
        FERN,
        NO_FAR,
      ),
    );
    const drawn = await commitWaits(tend, R1, (repo) =>
      blocksEdited(
        repo,
        R1,
        { kind: "remove", block: { kind: "pr", pr: 3 } },
        FERN,
        NO_FAR,
      ),
    );
    expect([handSet.kind, drawn.kind, values.get("train:g")]).toEqual([
      "committed",
      "refused",
      { edges: "garbled" },
    ]);
  });
});

describe("waits kept by older versions beside this one's", () => {
  const R3 = { owner: "o", repo: "r", number: 3 };
  const current = (pr: number): Json =>
    ({
      ...EMPTY,
      blocked: {
        ...NOT_BLOCKED,
        blocks: [
          {
            block: { kind: "pr", pr },
            reasons: [{ kind: "hand", by: "person", at: 5 }],
          },
        ],
        unmet: [{ kind: "pr", pr }],
      },
    }) as unknown as Json;

  test("a 0.0.7 wait, one of this branch and one of this version in one repository read together: an unrelated wait is added, and a loop through the old one is still refused", async () => {
    const { tend } = memory({
      [keyOf(R1)]: waitingOn(2, {}),
      [keyOf(R2)]: waitingOn(3, { reason: "drawn" }),
      [keyOf(S1)]: current(9),
    });
    const unrelated = await commitWaits(tend, R3, (repo) =>
      blocksEdited(
        repo,
        R3,
        { kind: "add", block: { kind: "pr", pr: 9 } },
        FERN,
        NO_FAR,
      ),
    );
    const loop = await commitWaits(tend, R3, (repo) =>
      blocksEdited(
        repo,
        R3,
        { kind: "add", block: { kind: "pr", pr: 1 } },
        FERN,
        NO_FAR,
      ),
    );
    expect([
      unrelated.kind,
      loop.kind === "refused" ? loop.why : loop.kind,
    ]).toEqual([
      "committed",
      "o/r#3 cannot wait for o/r#1: o/r#1 waits for o/r#2, which waits for o/r#3, so that would close a loop",
    ]);
  });

  test("a 0.0.7 wait is lifted by its author and stays for another Tendy, saying who set it before Tend recorded why", async () => {
    const { tend } = memory({ [keyOf(R1)]: waitingOn(2, {}) });
    const moss = await commitWaits(tend, R1, (repo) =>
      blocksEdited(
        repo,
        R1,
        { kind: "remove", block: { kind: "pr", pr: 2 } },
        { ...FERN, by: "tendy:t-moss" },
        NO_FAR,
      ),
    );
    const fern = await commitWaits(tend, R1, (repo) =>
      blocksEdited(
        repo,
        R1,
        { kind: "remove", block: { kind: "pr", pr: 2 } },
        FERN,
        NO_FAR,
      ),
    );
    expect([moss.kind === "refused" ? moss.why : moss.kind, fern.kind]).toEqual(
      [
        'only the person, whoever set it or the Tendy that started its setter removes "#2"; tendy:t-fern set it before Tend recorded why: keep it, or ask the person',
        "committed",
      ],
    );
  });
});

describe("a 0.0.7 wait a train arrow also draws", () => {
  const edge = {
    from: R1,
    to: R2,
    kind: "after",
    steps: [],
    by: "tendy:t-fern",
    at: 15,
  };
  const members = [R1, R2].map((pull) => ({
    pull,
    by: "tendy:t-fern",
    at: 5,
    merges: { kind: "waitsForPerson" },
  }));
  const seeded = () =>
    memory({
      [keyOf(R2)]: waitingOn(1, {}),
      "train:g": { members, edges: [edge] } as unknown as Json,
    });
  const edgesOf = (values: ReadonlyMap<string, Json>): Json =>
    (values.get("train:g") as { readonly edges: Json }).edges;
  const reasonsOf = (values: ReadonlyMap<string, Json>): Json =>
    ((
      values.get(keyOf(R2)) as
        | {
            readonly blocked: {
              readonly blocks: readonly { readonly reasons: Json }[];
            };
          }
        | undefined
    )?.blocked.blocks.map((one) => one.reasons) ?? []) as Json;

  test("its author's pr.unblock lifts only the earlier reason: the arrow still holds it, and the answer says so", async () => {
    const { tend, values } = seeded();
    const fern = await commitWaits(tend, R2, (repo) =>
      blocksEdited(
        repo,
        R2,
        { kind: "remove", block: { kind: "pr", pr: 1 } },
        FERN,
        NO_FAR,
      ),
    );
    expect([
      fern.kind === "committed" ? fern.value : fern.why,
      reasonsOf(values),
      edgesOf(values),
    ]).toEqual([
      "o/r#2 still waits for #1: tendy:t-fern drew it on the merge train",
      [[{ kind: "train", by: "tendy:t-fern", at: 15, steps: [] }]],
      [],
    ]);
  });

  test("taking the arrow off leaves the earlier reason, and the answer says the pull request still waits and who holds it", async () => {
    const { tend, values } = seeded();
    const fern = await commitWaits(tend, R2, (repo) =>
      unedgeIn(repo, "train:g", R1, R2, {
        speaksFor: (by) => by === "tendy:t-fern",
        names: (hand) => hand,
      }),
    );
    expect([
      fern.kind === "committed" ? fern.value : fern.why,
      reasonsOf(values),
      edgesOf(values),
    ]).toEqual([
      [
        "o/r#2 still waits for #1: tendy:t-fern set it before Tend recorded why",
      ],
      [[{ kind: "earlier", by: "tendy:t-fern", at: 10 }]],
      [],
    ]);
  });

  test("the person's pr.unblock lifts every reason, and with them the arrow", async () => {
    const { tend, values } = seeded();
    const person = await commitWaits(tend, R2, (repo) =>
      blocksEdited(
        repo,
        R2,
        { kind: "remove", block: { kind: "pr", pr: 1 } },
        { ...FERN, by: "person", person: true },
        NO_FAR,
      ),
    );
    expect([person.kind, reasonsOf(values), edgesOf(values)]).toEqual([
      "committed",
      [],
      [],
    ]);
  });
});

describe("a train kept with after arrows, by 0.0.7 or the version before this one, moves each arrow onto its wait once", () => {
  const R3 = { owner: "o", repo: "r", number: 3 };
  const STEP = { call: "pr.view", input: { owner: "o", repo: "r", number: 2 } };
  const member = (pull: typeof R1) => ({
    pull,
    by: "tendy:t-fern",
    at: 5,
    merges: { kind: "waitsForPerson" },
  });
  const arrow = (from: typeof R1, to: typeof R1, steps: readonly Json[]) => ({
    from,
    to,
    kind: "after",
    steps,
    by: "tendy:t-fern",
    at: 15,
  });
  const kept = () =>
    memory({
      [keyOf(R2)]: waitingOn(1, {}),
      "train:g": {
        members: [member(R1), member(R2), member(R3)],
        edges: [
          arrow(R1, R2, [STEP]),
          arrow(R1, R3, []),
          { ...arrow(R2, R3, []), kind: "stacked" },
        ],
      } as unknown as Json,
    });
  const reasonsOf = (
    values: ReadonlyMap<string, Json>,
    pull: typeof R1,
  ): Json =>
    ((
      values.get(keyOf(pull)) as
        | {
            readonly blocked: {
              readonly blocks: readonly { readonly reasons: Json }[];
            };
          }
        | undefined
    )?.blocked.blocks.map((one) => one.reasons) ?? []) as Json;
  const unrelated = (tend: { readonly store: MemoryStore }) =>
    commitWaits(tend, R3, (repo) =>
      blocksEdited(
        repo,
        R3,
        { kind: "add", block: { kind: "pr", pr: 9 } },
        FERN,
        NO_FAR,
      ),
    );

  test("the first commit that writes puts the arrow's reason and steps on the wait it drew, drops an arrow whose wait is gone, and keeps the stacked arrow on the train", async () => {
    const { tend, values } = kept();
    expect((await unrelated(tend)).kind).toBe("committed");
    expect([
      reasonsOf(values, R2),
      reasonsOf(values, R3),
      (values.get("train:g") as { readonly edges: Json }).edges,
    ]).toEqual([
      [
        [
          { kind: "earlier", by: "tendy:t-fern", at: 10 },
          { kind: "train", by: "tendy:t-fern", at: 15, steps: [STEP] },
        ],
      ],
      [[{ kind: "hand", by: "tendy:t-fern", at: 20 }]],
      [{ ...arrow(R2, R3, []), kind: "stacked" }],
    ] as never);
  });

  test("a wait this branch kept as both set and drawn, beside the arrow its train kept, keeps one train reason: the arrow's drawer and steps", async () => {
    const { tend, values } = memory({
      [keyOf(R2)]: waitingOn(1, { reason: "both", by: "person" }),
      "train:g": {
        members: [member(R1), member(R2)],
        edges: [arrow(R1, R2, [STEP])],
      } as unknown as Json,
    });
    expect((await unrelated(tend)).kind).toBe("committed");
    const drawn = await commitWaits(tend, R2, (repo) => {
      const read = arrowsIn(repo, "train:g");
      return {
        kind: "refused",
        missingPull: false,
        refusing: "invalid",
        why: JSON.stringify(
          read.kind === "arrows"
            ? read.arrows.map((one) => [one.by, one.steps])
            : read.why,
        ),
      };
    });
    expect([
      reasonsOf(values, R2),
      drawn.kind === "refused" ? drawn.why : drawn.kind,
    ]).toEqual([
      [
        [
          { kind: "hand", by: "person", at: 10 },
          { kind: "train", by: "tendy:t-fern", at: 15, steps: [STEP] },
        ],
      ],
      JSON.stringify([["tendy:t-fern", [STEP]]]),
    ] as never);
  });

  test("an arrow into a record that does not read stays on the train as kept, and the record is left as it was", async () => {
    const { tend, values } = memory({
      [keyOf(R2)]: { garbled: true },
      "train:g": {
        members: [member(R1), member(R2)],
        edges: [arrow(R1, R2, [STEP])],
      } as unknown as Json,
    });
    const elsewhere = await commitWaits(tend, S1, (repo) =>
      blocksEdited(
        repo,
        S1,
        { kind: "add", block: { kind: "pr", pr: 9 } },
        FERN,
        NO_FAR,
      ),
    );
    expect([
      elsewhere.kind,
      values.get(keyOf(R2)),
      (values.get("train:g") as { readonly edges: Json }).edges,
    ]).toEqual([
      "committed",
      { garbled: true },
      [arrow(R1, R2, [STEP])],
    ] as never);
  });

  test("a commit that changes nothing writes nothing, and a second conversion finds nothing left to move", async () => {
    const { tend, values } = kept();
    const looked = await commitWaits(tend, R2, () => ({
      kind: "refused",
      missingPull: false,
      refusing: "invalid",
      why: "only looking",
    }));
    const before = JSON.stringify([...values]);
    expect([looked.kind, JSON.stringify([...values]) === before]).toEqual([
      "refused",
      true,
    ]);
    await unrelated(tend);
    const once = JSON.stringify([...values]);
    await commitWaits(tend, R3, (repo) =>
      blocksEdited(
        repo,
        R3,
        { kind: "remove", block: { kind: "pr", pr: 9 } },
        FERN,
        NO_FAR,
      ),
    );
    await unrelated(tend);
    expect(JSON.stringify([...values])).toBe(once);
  });
});

describe("taking A off the train and drawing A→B, committed in either order", () => {
  const FERN_SPEAKS = {
    speaksFor: (by: string) => by === "tendy:t-fern",
    names: (hand: string) => hand,
  };
  const members = [R1, R2].map((pull) => ({
    pull,
    by: "tendy:t-fern",
    at: 5,
    merges: { kind: "waitsForPerson" },
  }));
  const draw = {
    from: R1,
    to: R2,
    kind: "after" as const,
    steps: [],
    by: "tendy:t-fern",
    at: 15,
  };
  const seeded = () =>
    memory({
      [keyOf(R1)]: EMPTY as unknown as Json,
      [keyOf(R2)]: EMPTY as unknown as Json,
      "train:g": { members, edges: [] } as unknown as Json,
    });
  const stateOf = (values: ReadonlyMap<string, Json>): Json => [
    (
      (
        values.get("train:g") as
          | {
              readonly members: readonly {
                readonly pull: { readonly number: number };
              }[];
            }
          | undefined
      )?.members ?? []
    ).map((one) => one.pull.number),
    (
      (
        values.get(keyOf(R2)) as {
          readonly blocked: {
            readonly blocks: readonly {
              readonly reasons: readonly { readonly kind: string }[];
            }[];
          } | null;
        }
      ).blocked?.blocks ?? []
    ).flatMap((one) => one.reasons.map((reason) => reason.kind)),
  ];

  test("A taken off first: the arrow is refused inside its commit, and B keeps no train reason", async () => {
    const { tend, values } = seeded();
    const off = await commitWaits(tend, R1, (repo) =>
      offIn(repo, "train:g", R1, FERN_SPEAKS),
    );
    const drawn = await commitWaits(tend, R2, (repo) =>
      edgeIn(repo, "train:g", draw, NO_FAR),
    );
    expect([
      off.kind,
      drawn.kind === "refused" ? drawn.why : drawn.kind,
      stateOf(values),
    ]).toEqual([
      "committed",
      "o/r#1 is not on this garden's train: add it with pr.trainAdd first",
      [[2], []],
    ]);
  });

  test("the arrow drawn first: taking A off removes the train reason it set on B with it", async () => {
    const { tend, values } = seeded();
    const drawn = await commitWaits(tend, R2, (repo) =>
      edgeIn(repo, "train:g", draw, NO_FAR),
    );
    const between = stateOf(values);
    const off = await commitWaits(tend, R1, (repo) =>
      offIn(repo, "train:g", R1, FERN_SPEAKS),
    );
    expect([drawn.kind, between, off.kind, stateOf(values)]).toEqual([
      "committed",
      [[1, 2], ["train"]],
      "committed",
      [[2], []],
    ]);
  });
});

describe("what one commit reads at scale", () => {
  const PULLS = 2_000;
  const OTHER = 1_000;
  const TRAINS = 25;
  const pull = (repo: string, number: number) => ({ owner: "o", repo, number });
  const scaled = () => {
    const seed: { [key: string]: Json } = {};
    for (let n = 1; n <= PULLS; n += 1)
      seed[keyOf(pull("r", n))] =
        n % 2 === 0
          ? waitingOn(n - 1, { reason: "set" })
          : (EMPTY as unknown as Json);
    for (let n = 1; n <= OTHER; n += 1)
      seed[keyOf(pull("s", n))] = waitingOn(n + 1, { reason: "set" });
    for (let t = 0; t < TRAINS; t += 1) {
      const members = Array.from({ length: 40 }, (_, at) => ({
        pull: pull("r", t * 40 + at + 1),
        by: "tendy:t-fern",
        at: 5,
        merges: { kind: "waitsForPerson" },
      }));
      seed[`train:g${t}`] = { members, edges: [] } as unknown as Json;
    }
    return memoryStore(seed, () => false);
  };

  test("a new wait in a repository of 2,000 kept pull requests, beside 1,000 of another and 25 trains, scans the keys once and reads each train and each record of its repository once", async () => {
    const store = scaled();
    const added = await commitWaits({ store }, pull("r", 1), (repo) =>
      blocksEdited(
        repo,
        pull("r", 1),
        { kind: "add", block: { kind: "pr", pr: 3 } },
        FERN,
        NO_FAR,
      ),
    );
    expect([added.kind, store.reads(), store.commits()]).toEqual([
      "committed",
      { gets: PULLS + TRAINS, scans: 1 },
      1,
    ]);
  });

  test("drawing a train's arrows for the board and pr.train reads the train and each of its 40 members once, in one snapshot, and scans nothing", async () => {
    const store = scaled();
    const drawn = await drawnAt(store, "train:g0");
    expect([
      drawn.kind,
      store.reads(),
      store.commits(),
      store.values.size,
    ]).toEqual(["drawn", { gets: 41, scans: 0 }, 1, scaled().values.size]);
  });

  test("drawing a train's arrows inside a commit reads each of its 40 members once, and scans nothing", async () => {
    const store = scaled();
    const committed = await commitWaits({ store }, pull("r", 1), (repo) => {
      const before = store.reads();
      const read = arrowsIn(repo, "train:g0");
      const after = store.reads();
      return {
        kind: "refused",
        missingPull: false,
        refusing: "invalid",
        why: JSON.stringify([
          read.kind,
          after.gets - before.gets,
          after.scans - before.scans,
        ]),
      };
    });
    expect(committed.kind === "refused" ? committed.why : committed.kind).toBe(
      JSON.stringify(["arrows", 40, 0]),
    );
  });
});

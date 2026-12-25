import { describe, expect, test } from "bun:test";
import {
  defineRole,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
} from "tend";
import { garden, type Garden } from "tend/testing";

import github from "../github/index";
import {
  answer,
  detailOf,
  ok,
  pull,
  signedIn,
  TEND,
  why,
  type Pull,
} from "../github/fixtures";
import { FAR_CHECK_MS } from "./far-checks";
import { OWED_PREFIX } from "./far";
import { doneOf, keeping, planted, REST, waits as says } from "./fixtures";
import { EMPTY, keyOf, NOT_BLOCKED } from "./record";

const A = { owner: "o", repo: "r", number: 1 };
const B = { owner: "o", repo: "r", number: 2 };

const DEVBOX = "devbox";

const shows = (g: Garden, n: number, ...changes: readonly Pull[]): void =>
  answer(
    g.world.http,
    detailOf(Object.assign({ ...pull(n, 1), id: `PR_tray_${n}` }, ...changes), {
      login: TEND,
    }),
  );

const stands = (g: Garden, number: number): void =>
  g.world.http.respond(
    "GET",
    `${REST}/pulls/${number}`,
    ok({ number, merged: false, state: "open" }),
  );

const comments = (g: Garden, n: number): void =>
  g.world.http.respond(
    "POST",
    `${REST}/issues/${n}/comments`,
    ok({
      id: n,
      html_url: `https://github.com/o/r/pull/${n}#issuecomment-${n}`,
    }),
  );

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
  return tend.caller.who.tendy;
};

const refusal = (answered: Answer): readonly string[] => [
  answered.kind,
  why(answered),
];

const checking = (answered: Answer): readonly unknown[] => [
  answered.kind,
  answered.kind === "done" &&
  answered.done !== null &&
  typeof answered.done === "object" &&
  !Array.isArray(answered.done)
    ? answered.done["checking"]
    : why(answered),
];

const CHECKING =
  "o/r#1 waits for o/r#2. Tend is still checking the linked machines for a loop (the store closed before the check was kept): if the wait closes one, Tend takes it back off and tells you.";

const blocked = async (
  g: Garden,
  tend: Tend,
  waits: number,
  on: number,
): Promise<Answer> => {
  shows(g, waits, { isDraft: true });
  stands(g, on);
  stands(g, on);
  comments(g, waits);
  return says(tend, {
    owner: "o",
    repo: "r",
    number: waits,
    on: `#${on}`,
  });
};

const onDevbox = (g: Garden): Tend => {
  const here = g.wear("fixer");
  const entry = g.roster.roster().entries.find((one) => one.id === idOf(here))!;
  g.roster.put({ ...entry, machine: DEVBOX as never });
  return g.tendOf(idOf(here));
};

const owedKeys = async (g: Garden): Promise<readonly string[]> =>
  (await g.keys("pr")).filter((key) => key.startsWith(OWED_PREFIX));

const LOOPS_BACK =
  "o/r#2 cannot wait for o/r#1: o/r#1 already waits for o/r#2, so that would close a loop";

const plantable = (): Garden => {
  const calls = [
    ...Object.keys(keeping.tools).map((name) => `pr.${name}`),
    "github.pulls",
  ];
  const g = garden({
    toolkits: [github, keeping],
    roles: [
      defineRole({
        id: "fixer",
        tools: calls,
        listens: [],
        skills: [],
        settings: [],
        secrets: [],
        board: "board.garden",
        helpers: [],
        carries: [],
        worksIn: { kind: "folder" },
        programTools: "all",
        palette: "role-1",
        offeredFirst: false,
      }),
    ],
  });
  signedIn(g.world.processes, "t0ken");
  return g;
};

const peeked = async (tend: Tend, key: string): Promise<Json> =>
  doneOf(await tend.call("pr.peek", { key })).value ?? null;

const reasonsOn = (record: Json): Json =>
  (
    record as {
      readonly blocked: {
        readonly blocks: readonly { readonly reasons: Json }[];
      } | null;
    } | null
  )?.blocked?.blocks[0]?.reasons ?? [];

describe("a wait that closes a loop through another machine is refused like one here", () => {
  test("B waiting on A, kept on the devbox, refuses A waiting on B here with the path; an unrelated wait goes through", async () => {
    const g = planted("t0ken");
    g.link(DEVBOX, { kind: "answers", held: [], lacks: [] });
    const far = onDevbox(g);
    const near = g.wear("fixer");
    doneOf(await blocked(g, far, 2, 1));
    const closing = await blocked(g, near, 1, 2);
    const unrelated = await blocked(g, near, 3, 2);
    expect([refusal(closing), unrelated.kind]).toEqual([
      [
        "refused",
        "o/r#1 cannot wait for o/r#2: o/r#2 already waits for o/r#1, so that would close a loop",
      ],
      "done",
    ]);
  });

  test("a linked machine that does not answer leaves the wait unwritten, saying Tend cannot tell, rather than guessing there is no loop", async () => {
    const g = planted("t0ken");
    g.link(DEVBOX, { kind: "answers", held: [], lacks: [] });
    onDevbox(g);
    const near = g.wear("fixer");
    g.breakOnce("onMachine", 0);
    const unread = await blocked(g, near, 1, 2);
    expect(refusal(unread)[0]).toBe("refused");
    expect(refusal(unread)[1]).toStartWith(
      "Tend cannot tell whether o/r#1 waiting for o/r#2 closes a loop, so nothing was changed: devbox did not answer",
    );
  });

  test("a wait kept on a linked machine whose setter has ended still closes the loop, and a silent linked machine with no Tendy leaves the wait unwritten", async () => {
    const g = planted("t0ken");
    g.link(DEVBOX, { kind: "answers", held: [], lacks: [] });
    const far = onDevbox(g);
    doneOf(await blocked(g, far, 2, 1));
    await g.leave(idOf(far), { kind: "person" });
    g.link("laptop", { kind: "silent", reach: { kind: "trying" } });
    const near = g.wear("fixer");
    const closing = await blocked(g, near, 1, 2);
    expect(refusal(closing)).toEqual([
      "refused",
      "Tend cannot tell whether o/r#1 waiting for o/r#2 closes a loop, so nothing was changed: laptop is not answering (Tend is still reaching it), so the pull request waits it keeps cannot be read: try again once it answers",
    ]);
  });

  test("with only answering machines linked, a wait whose setter has ended there is read and refuses the loop with its path", async () => {
    const g = planted("t0ken");
    g.link(DEVBOX, { kind: "answers", held: [], lacks: [] });
    const far = onDevbox(g);
    doneOf(await blocked(g, far, 2, 1));
    await g.leave(idOf(far), { kind: "person" });
    const closing = await blocked(g, g.wear("fixer"), 1, 2);
    expect(refusal(closing)).toEqual([
      "refused",
      "o/r#1 cannot wait for o/r#2: o/r#2 already waits for o/r#1, so that would close a loop",
    ]);
  });

  test("two machines adding the two halves of a loop at the same moment leave no loop: the one that reads last takes its wait back off and is refused with the path", async () => {
    const g = planted("t0ken");
    g.link(DEVBOX, { kind: "answers", held: [], lacks: [] });
    const far = onDevbox(g);
    const near = g.wear("fixer");
    for (const n of [1, 2]) {
      shows(g, n, { isDraft: true });
      stands(g, n);
      stands(g, n);
      comments(g, n);
    }
    const both = await Promise.all([
      says(near, { owner: "o", repo: "r", number: 1, on: "#2" }),
      says(far, { owner: "o", repo: "r", number: 2, on: "#1" }),
    ]);
    const sides = [
      { tend: near, number: 1 },
      { tend: far, number: 2 },
    ];
    const refusedSides = sides.filter((_, at) => both[at]!.kind === "refused");
    const left = await Promise.all(
      refusedSides.map((side) =>
        side.tend.call("pr.unblock", {
          owner: "o",
          repo: "r",
          number: side.number,
          by: `#${3 - side.number}`,
        }),
      ),
    );
    expect([
      both.map((one) => one.kind).includes("refused"),
      both
        .filter((one) => one.kind === "refused")
        .every((one) => why(one).endsWith("so that would close a loop")),
      left.map((one) => why(one)),
    ]).toEqual([
      true,
      true,
      refusedSides.map((side) => `nothing blocks #${side.number}`),
    ]);
  });

  test("a train arrow drawn here while the devbox adds the other half of the loop leaves no loop either", async () => {
    const g = planted("t0ken");
    g.link(DEVBOX, { kind: "answers", held: [], lacks: [] });
    const far = onDevbox(g);
    const near = g.wear("fixer");
    for (const n of [1, 2]) {
      await near.call("pr.take", { owner: "o", repo: "r", number: n });
      shows(g, n);
      doneOf(
        await near.call("pr.trainAdd", { owner: "o", repo: "r", number: n }),
      );
    }
    for (const n of [1, 2]) {
      shows(g, n, { isDraft: true });
      stands(g, n);
      stands(g, n);
      comments(g, n);
    }
    const both = await Promise.all([
      near.call("pr.trainEdge", { from: B, to: A, kind: "after", steps: [] }),
      says(far, { owner: "o", repo: "r", number: 2, on: "#1" }),
    ]);
    expect([
      both.map((one) => one.kind).includes("refused"),
      both
        .filter((one) => one.kind === "refused")
        .every((one) => why(one).endsWith("so that would close a loop")),
    ]).toEqual([true, true]);
  });

  test("the same wait set again, with the devbox unread on the second look, keeps the wait it already had, so the other half of the loop is still refused", async () => {
    const g = planted("t0ken");
    g.link(DEVBOX, { kind: "answers", held: [], lacks: [] });
    onDevbox(g);
    const near = g.wear("fixer");
    doneOf(await blocked(g, near, 1, 2));
    g.breakOnce("onMachine", 1);
    const again = await blocked(g, near, 1, 2);
    await blocked(g, near, 3, 4);
    const closing = await blocked(g, near, 2, 1);
    expect([again.kind, refusal(closing)]).toEqual([
      "done",
      [
        "refused",
        "o/r#2 cannot wait for o/r#1: o/r#1 already waits for o/r#2, so that would close a loop",
      ],
    ]);
  });

  test("a wait the person adds beside a Tendy's, whose second look cannot read the devbox, takes back only the person's reason: the Tendy's wait stays and the loop is still refused", async () => {
    const g = planted("t0ken");
    g.link(DEVBOX, { kind: "answers", held: [], lacks: [] });
    onDevbox(g);
    const near = g.wear("fixer");
    doneOf(await blocked(g, near, 1, 2));
    g.breakOnce("onMachine", 1);
    const person = await blocked(g, g.press(g.home), 1, 2);
    const closing = await blocked(g, near, 2, 1);
    expect([
      refusal(person)[1]!.startsWith(
        "Tend cannot tell whether o/r#1 waiting for o/r#2 closes a loop, so nothing was changed",
      ),
      refusal(closing),
    ]).toEqual([
      true,
      [
        "refused",
        "o/r#2 cannot wait for o/r#1: o/r#1 already waits for o/r#2, so that would close a loop",
      ],
    ]);
  });

  test("a train arrow onto a wait a Tendy already set, whose second look cannot read the devbox, takes back only the arrow: the Tendy's wait stays and the train draws nothing", async () => {
    const g = planted("t0ken");
    g.link(DEVBOX, { kind: "answers", held: [], lacks: [] });
    onDevbox(g);
    const near = g.wear("fixer");
    for (const n of [1, 2]) {
      await near.call("pr.take", { owner: "o", repo: "r", number: n });
      shows(g, n);
      doneOf(
        await near.call("pr.trainAdd", { owner: "o", repo: "r", number: n }),
      );
    }
    doneOf(await blocked(g, near, 1, 2));
    g.breakOnce("onMachine", 1);
    const drawn = await near.call("pr.trainEdge", {
      from: B,
      to: A,
      kind: "after",
      steps: [],
    });
    const train = doneOf(await near.call("pr.train", {}));
    const closing = await blocked(g, near, 2, 1);
    expect([
      refusal(drawn)[1]!.startsWith(
        "Tend cannot tell whether o/r#1 waiting for o/r#2 closes a loop, so nothing was changed",
      ),
      train.edges,
      refusal(closing),
    ]).toEqual([true, [], ["refused", LOOPS_BACK]]);
  });

  test("a train arrow that would close a loop with a wait kept on the devbox is refused with the path, and a Tendy cannot call the machine read itself", async () => {
    const g = planted("t0ken");
    g.link(DEVBOX, { kind: "answers", held: [], lacks: [] });
    const far = onDevbox(g);
    const near = g.wear("fixer");
    doneOf(await blocked(g, far, 2, 1));
    for (const n of [1, 2]) {
      await near.call("pr.take", { owner: "o", repo: "r", number: n });
      shows(g, n);
      doneOf(
        await near.call("pr.trainAdd", { owner: "o", repo: "r", number: n }),
      );
    }
    shows(g, 1, { isDraft: true });
    stands(g, 2);
    comments(g, 1);
    const drawn = await near.call("pr.trainEdge", {
      from: B,
      to: A,
      kind: "after",
      steps: [],
    });
    const direct = await near.call("pr.waitsHere", { owner: "o", repo: "r" });
    expect([refusal(drawn), direct.kind]).toEqual([
      [
        "refused",
        "o/r#1 cannot wait for o/r#2: o/r#2 already waits for o/r#1, so that would close a loop",
      ],
      "refused",
    ]);
  });
});

describe("the second read of the linked machines is owed until it is kept", () => {
  test("a store that closes between keeping the wait and keeping its second read answers done, saying the wait is kept and its check still runs, and the next look finishes the check", async () => {
    const g = planted("t0ken");
    g.link(DEVBOX, { kind: "answers", held: [], lacks: [] });
    onDevbox(g);
    const near = g.wear("fixer");
    doneOf(await near.call("pr.take", { owner: "o", repo: "r", number: 1 }));
    g.breakOnce({ keep: "pr" }, 3);
    const kept = await blocked(g, near, 1, 2);
    const owed = await owedKeys(g);
    await g.advance(FAR_CHECK_MS);
    await g.acted();
    const closing = await blocked(g, near, 2, 1);
    expect([
      checking(kept),
      owed.length,
      await owedKeys(g),
      refusal(closing),
    ]).toEqual([["done", CHECKING], 1, [], ["refused", LOOPS_BACK]]);
  });

  test("an after arrow whose second read is not kept is drawn and answers done, saying its check still runs", async () => {
    const g = planted("t0ken");
    g.link(DEVBOX, { kind: "answers", held: [], lacks: [] });
    onDevbox(g);
    const near = g.wear("fixer");
    for (const n of [1, 2]) {
      await near.call("pr.take", { owner: "o", repo: "r", number: n });
      shows(g, n);
      doneOf(
        await near.call("pr.trainAdd", { owner: "o", repo: "r", number: n }),
      );
    }
    shows(g, 1, { isDraft: true });
    stands(g, 2);
    comments(g, 1);
    g.breakOnce({ keep: "pr" }, 4);
    const drawn = await near.call("pr.trainEdge", {
      from: B,
      to: A,
      kind: "after",
      steps: [],
    });
    const edges =
      drawn.kind === "done" &&
      drawn.done !== null &&
      typeof drawn.done === "object" &&
      !Array.isArray(drawn.done)
        ? (drawn.done["edges"] as readonly Json[]).length
        : null;
    expect([checking(drawn), edges, (await owedKeys(g)).length]).toEqual([
      ["done", CHECKING],
      1,
      1,
    ]);
  });

  test("a wait kept just before a restart, its second read never run, while the devbox kept the other half, is read again after the restart and taken back off; its setter is told once", async () => {
    const g = plantable();
    g.link(DEVBOX, { kind: "answers", held: [], lacks: [] });
    const far = onDevbox(g);
    const near = g.wear("fixer");
    doneOf(await blocked(g, far, 2, 1));
    const halfThere = await peeked(far, keyOf(B));
    comments(g, 2);
    stands(g, 1);
    shows(g, 2);
    doneOf(
      await far.call("pr.unblock", {
        owner: "o",
        repo: "r",
        number: 2,
        by: "#1",
      }),
    );
    doneOf(await blocked(g, near, 1, 2));
    const reason = (
      reasonsOn(await peeked(near, keyOf(A))) as readonly Json[]
    )[0]!;
    doneOf(
      await far.call("pr.plant", {
        key: keyOf(B),
        value: JSON.stringify(halfThere),
      }),
    );
    doneOf(
      await near.call("pr.plant", {
        key: `${OWED_PREFIX}crashed`,
        value: JSON.stringify({ waits: A, on: B, reason }),
      }),
    );
    g.restart();
    shows(g, 1);
    comments(g, 1);
    await g.advance(FAR_CHECK_MS);
    await g.acted();
    await g.advance(FAR_CHECK_MS);
    await g.acted();
    const told = g
      .record()
      .mails.filter((one) => one.to === idOf(near))
      .map((one) => one.body);
    expect([
      reasonsOn(await peeked(near, keyOf(A))),
      await owedKeys(g),
      told,
    ]).toEqual([
      [],
      [],
      [
        "o/r#1 no longer waits for o/r#2: Tend read the linked machines again after it was kept, and o/r#1 cannot wait for o/r#2: o/r#2 already waits for o/r#1, so that would close a loop, so Tend took it back off.",
      ],
    ]);
  });
});

describe("an owed check whose wait has already come off", () => {
  test("is cleared on the next look, and its setter is not told a wait came off that others still hold", async () => {
    const g = plantable();
    g.link(DEVBOX, { kind: "answers", held: [], lacks: [] });
    const far = onDevbox(g);
    const near = g.wear("fixer");
    const waitingOn = (pr: number): string =>
      JSON.stringify({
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
      });
    doneOf(await near.call("pr.plant", { key: keyOf(A), value: waitingOn(2) }));
    doneOf(await far.call("pr.plant", { key: keyOf(B), value: waitingOn(1) }));
    doneOf(
      await near.call("pr.plant", {
        key: `${OWED_PREFIX}lifted`,
        value: JSON.stringify({
          waits: A,
          on: B,
          reason: { kind: "hand", by: `tendy:${idOf(near)}`, at: 1 },
        }),
      }),
    );
    await g.advance(FAR_CHECK_MS);
    await g.acted();
    expect([
      await owedKeys(g),
      g.record().mails.filter((one) => one.to === idOf(near)),
      reasonsOn(await peeked(near, keyOf(A))),
    ]).toEqual([[], [], [{ kind: "hand", by: "person", at: 5 }]]);
  });
});

describe("a linked machine on an older Tend, which has no pr.waitsHere", () => {
  test("a pull request wait or after arrow is refused, naming that machine and to update Tend there, and a wait kept before it was linked still comes off", async () => {
    const g = planted("t0ken");
    const near = g.wear("fixer");
    doneOf(await blocked(g, near, 3, 4));
    g.link(DEVBOX, { kind: "answers", held: [], lacks: ["pr.waitsHere"] });
    const older =
      "devbox runs an older Tend, which reads no pull request waits for another machine: update Tend there";
    const waiting = await blocked(g, near, 1, 2);
    for (const n of [1, 2]) {
      await near.call("pr.take", { owner: "o", repo: "r", number: n });
      shows(g, n);
      doneOf(
        await near.call("pr.trainAdd", { owner: "o", repo: "r", number: n }),
      );
    }
    const after = await near.call("pr.trainEdge", {
      from: B,
      to: A,
      kind: "after",
      steps: [],
    });
    shows(g, 3);
    comments(g, 3);
    const off = await near.call("pr.unblock", {
      owner: "o",
      repo: "r",
      number: 3,
      by: "#4",
    });
    expect([refusal(waiting), refusal(after), off.kind]).toEqual([
      [
        "refused",
        `Tend cannot tell whether o/r#1 waiting for o/r#2 closes a loop, so nothing was changed: ${older}`,
      ],
      [
        "refused",
        `Tend cannot tell whether o/r#1 waiting for o/r#2 closes a loop, so nothing was changed: ${older}`,
      ],
      "done",
    ]);
  });

  test("with a silent machine linked as well, the refusal names each machine it could not read and what to do for each", async () => {
    const g = planted("t0ken");
    g.link(DEVBOX, { kind: "answers", held: [], lacks: ["pr.waitsHere"] });
    g.link("laptop", { kind: "silent", reach: { kind: "trying" } });
    const waiting = await blocked(g, g.wear("fixer"), 1, 2);
    expect(refusal(waiting)).toEqual([
      "refused",
      "Tend cannot tell whether o/r#1 waiting for o/r#2 closes a loop, so nothing was changed: devbox runs an older Tend, which reads no pull request waits for another machine: update Tend there; laptop is not answering (Tend is still reaching it), so the pull request waits it keeps cannot be read: try again once it answers",
    ]);
  });
});

describe("M1: waits older versions kept, read across machines", () => {
  const OLD = (pr: number): Json =>
    ({
      ...EMPTY,
      blocked: {
        ...NOT_BLOCKED,
        blocks: [{ block: { kind: "pr", pr }, by: "tendy:t-old", at: 10 }],
        unmet: [{ kind: "pr", pr }],
      },
    }) as unknown as Json;
  const C = { owner: "o", repo: "r", number: 3 };
  const train = (from: typeof A, to: typeof A): Json =>
    ({
      members: [from, to].map((pull) => ({
        pull,
        by: "tendy:t-old",
        at: 5,
        merges: { kind: "waitsForPerson" },
      })),
      edges: [
        { from, to, kind: "after", steps: [], by: "tendy:t-old", at: 15 },
      ],
    }) as unknown as Json;

  test("a 0.0.7 wait and an arrow its train kept on the devbox, never converted there, close a loop read from here with the path, and the devbox's store is left as it was", async () => {
    const g = plantable();
    g.link(DEVBOX, { kind: "answers", held: [], lacks: [] });
    const far = onDevbox(g);
    doneOf(
      await far.call("pr.plant", {
        key: keyOf(B),
        value: JSON.stringify(OLD(1)),
      }),
    );
    doneOf(
      await far.call("pr.plant", {
        key: keyOf(C),
        value: JSON.stringify(OLD(2)),
      }),
    );
    doneOf(
      await far.call("pr.plant", {
        key: "train:t-old",
        value: JSON.stringify(train(B, C)),
      }),
    );
    const before = await Promise.all(
      [keyOf(B), keyOf(C), "train:t-old"].map((key) => peeked(far, key)),
    );
    const near = g.wear("fixer");
    const closing = await blocked(g, near, 1, 3);
    const after = await Promise.all(
      [keyOf(B), keyOf(C), "train:t-old"].map((key) => peeked(far, key)),
    );
    expect([refusal(closing), after]).toEqual([
      [
        "refused",
        "o/r#1 cannot wait for o/r#3: o/r#3 waits for o/r#2, which waits for o/r#1, so that would close a loop",
      ],
      before,
    ]);
  });

  test("a commit here over waits an older version kept, closed before it is kept, keeps nothing and converts nothing; tried again it converts once and keeps the wait with no check left owed", async () => {
    const g = plantable();
    g.link(DEVBOX, { kind: "answers", held: [], lacks: [] });
    onDevbox(g);
    const near = g.wear("fixer");
    doneOf(
      await near.call("pr.plant", {
        key: keyOf(C),
        value: JSON.stringify(OLD(2)),
      }),
    );
    doneOf(
      await near.call("pr.plant", {
        key: "train:t-old",
        value: JSON.stringify(train(B, C)),
      }),
    );
    doneOf(await near.call("pr.take", { owner: "o", repo: "r", number: 1 }));
    const before = await Promise.all(
      [keyOf(A), keyOf(C), "train:t-old"].map((key) => peeked(near, key)),
    );
    g.breakOnce({ keep: "pr" }, 1);
    const cut = await blocked(g, near, 1, 4);
    const left = await Promise.all(
      [keyOf(A), keyOf(C), "train:t-old"].map((key) => peeked(near, key)),
    );
    const again = await blocked(g, near, 1, 4);
    const edges = (await peeked(near, "train:t-old")) as {
      readonly edges: Json;
    } | null;
    expect([
      refusal(cut),
      left,
      again.kind,
      edges?.edges ?? null,
      await owedKeys(g),
    ]).toEqual([
      [
        "refused",
        "the call ended before pr could keep o/r#1; nothing was kept",
      ],
      before,
      "done",
      [],
      [],
    ] as never);
  });
});

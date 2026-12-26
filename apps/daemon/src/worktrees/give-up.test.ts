import { describe, expect, test } from "bun:test";

import {
  TendyId,
  type Answer,
  type Json,
  type View,
  type WorktreeGiveUp,
} from "../../../../packages/protocol/src/index";
import { fakeRepo, type FakeRepo } from "../../../../packages/repo/src/fake";
import {
  nestedWords,
  parseRemote,
  savedElsewhereWords,
  type Remote,
} from "../../../../packages/repo/src/index";
import { done, doneAll, refused } from "../../../../packages/tend/src/answers";
import type { Tend } from "../../../../packages/tend/src/tend";
import {
  FAKE_START,
  manualClock,
  memFiles,
} from "../../../../packages/world/src/fake";
import {
  parseBranch,
  stampOf,
  type Branch,
  type RefName,
} from "../../../../packages/world/src/index";
import { strayGroups, UNSHOWN, worktreesToolkits } from "./give-up";
import {
  strays,
  sweepEvery,
  worktrees,
  type Fate,
  type Worktrees,
} from "./index";

const ROOT = "/work/tendies";
const SHED = "the shed";
const remote = parseRemote("ssh://git.example/o/shed.git") as Remote;
const fern = TendyId.spelled("t-fern");
const moss = TendyId.spelled("t-moss");
const INPUT: WorktreeGiveUp = { machine: SHED, owner: moss, shown: null };

const EMPTY = { holds: [], whole: true } as const;

const cardPress = (seen: Seen): WorktreeGiveUp => {
  const card = seen.drawn.at(-1);
  const press =
    card?.kind === "card"
      ? card.items.find((item) => item.kind === "press")
      : undefined;
  if (press?.kind !== "press") throw new Error("no press was drawn");
  return press.input as WorktreeGiveUp;
};

type Seen = { readonly drawn: View[]; readonly mailed: string[] };

const byFern = (seen: Seen): Tend =>
  ({
    caller: {
      kind: "tendy",
      who: { kind: "tendy", tendy: fern },
      role: "gardener",
      garden: fern,
    },
    madeBy: { kind: "caller" },
    signal: new AbortController().signal,
    draw: async (_region: string, view: View) => {
      seen.drawn.push(view);
      return done("drawn", 0);
    },
    mail: async (_to: TendyId, body: string) => {
      seen.mailed.push(body);
      return done("mailed", 0);
    },
  }) as never;

const pressedOn = (seen: Seen, toolkit: string): Tend =>
  ({
    ...(byFern(seen) as object),
    caller: {
      kind: "person",
      who: { kind: "person" },
      role: null,
      garden: fern,
    },
    madeBy: {
      kind: "pressed",
      pressed: { drawnBy: { kind: "toolkit", toolkit } },
    },
  }) as never;

const shed = async (): Promise<{
  readonly repo: FakeRepo;
  readonly trees: Worktrees;
  readonly call: (tend: Tend, input: WorktreeGiveUp) => Promise<Answer>;
  readonly tool: (name: string, tend: Tend, input: Json) => Promise<Answer>;
}> => {
  const repo = fakeRepo();
  repo.serve(remote);
  const trees = worktrees(repo, memFiles(), ROOT, {
    bytes: 100_000_000,
    entries: 1_000_000,
  });
  if ("kind" in trees) throw new Error(trees.why);
  await trees.checkout(
    moss,
    {
      remote,
      branch: parseBranch("moss-work") as Branch,
      from: "kept-or-default",
    },
    null,
  );
  const unowned = strays(
    trees,
    (owner) => (owner === fern ? "live" : "unknown"),
    manualClock(FAKE_START),
  );
  const toolkits = worktreesToolkits(
    () => unowned,
    () => trees,
    (tendy) => (tendy === moss ? "Moss" : null),
    SHED,
  );
  const tool = (name: string, tend: Tend, input: Json): Promise<Answer> => {
    const found = toolkits
      .map((toolkit) => toolkit.tools[name])
      .find((one) => one !== undefined);
    if (found === undefined) throw new Error(`no ${name} tool`);
    return found.call(tend, input as never);
  };
  return {
    repo,
    trees,
    call: (tend, input) => tool("giveUp", tend, input),
    tool,
  };
};

const owners = async (trees: Worktrees): Promise<readonly TendyId[]> => {
  const held = await trees.held();
  return held.kind === "held" ? held.held.map((one) => one.owner) : [];
};

describe("giving up a worktree no Tendy owns, as a tool", () => {
  test("a Tendy's call puts up a card with a press and removes nothing; the person's press on it removes the worktree and tells the Tendy", async () => {
    const seen: Seen = { drawn: [], mailed: [] };
    const { trees, call } = await shed();

    const proposed = await call(byFern(seen), INPUT);
    const before = await owners(trees);
    const pressed = await call(pressedOn(seen, "worktrees"), cardPress(seen));

    expect([proposed.kind, before, pressed.kind, await owners(trees)]).toEqual([
      "done",
      [moss],
      "done",
      [],
    ]);
    expect(
      seen.drawn[0]?.kind === "card" &&
        seen.drawn[0].items.some(
          (item) =>
            item.kind === "press" &&
            item.tool === "worktrees.giveUp" &&
            item.glyph !== null,
        ),
    ).toBe(true);
    expect(seen.mailed.length).toBe(1);
  });

  test("the person's press on a worktree with changes not committed removes it and says where the changes are kept", async () => {
    const seen: Seen = { drawn: [], mailed: [] };
    const { repo, trees, call } = await shed();
    repo.touch(`${ROOT}/${moss}`);

    const pressed = await call(pressedOn(seen, "worktrees"), {
      ...INPUT,
      shown: EMPTY,
    });
    const kept = `its uncommitted changes are kept at refs/tend/changes/${moss}/moss-work/1 in this machine's clone`;

    expect([pressed, await owners(trees)]).toEqual([
      doneAll({ removed: `${ROOT}/${moss}`, changes: kept }),
      [],
    ]);
    expect(seen.mailed).toEqual([
      `The person pressed Give up on the worktree of Moss: Given up: ${kept}.`,
    ]);
  });

  test("a Tendy's call on a worktree holding a repository of its own puts up a card naming it; the person's press removes the worktree with it and says what went", async () => {
    const seen: Seen = { drawn: [], mailed: [] };
    const { repo, trees, call } = await shed();
    repo.nest(`${ROOT}/${moss}`, "vendor/lib", "worktree");
    const went = "the repository at vendor/lib is deleted with it";

    await call(byFern(seen), INPUT);
    const pressed = await call(pressedOn(seen, "worktrees"), cardPress(seen));
    const first = seen.drawn[0];

    expect(
      first?.kind === "card" && first.items[0]?.kind === "prose"
        ? first.items[0].markdown
        : null,
    ).toBe(
      `Give up the worktree of Moss, on ${SHED}? The repository at vendor/lib is deleted with it.`,
    );
    expect(pressed).toEqual(
      doneAll({ removed: `${ROOT}/${moss}`, deleted: went }),
    );
    expect(seen.mailed).toEqual([
      `The person pressed Give up on the worktree of Moss: Given up: ${went}.`,
    ]);
    expect(await owners(trees)).toEqual([]);
  });

  test("a press another toolkit drew, and a worktree on another machine, are refused and remove nothing", async () => {
    const seen: Seen = { drawn: [], mailed: [] };
    const { trees, call } = await shed();

    const answers = [
      await call(pressedOn(seen, "plugins"), INPUT),
      await call(pressedOn(seen, "worktrees"), {
        ...INPUT,
        machine: "the loft",
      }),
    ];

    expect(
      answers.map((answer) =>
        answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind,
      ),
    ).toEqual(["denied", "invalid"]);
    expect(await owners(trees)).toEqual([moss]);
  });
});

describe("the cards say whose work it is by name", () => {
  const prose = (view: View | undefined): string =>
    view?.kind === "card"
      ? view.items
          .flatMap((item) => (item.kind === "prose" ? [item.markdown] : []))
          .join(" ")
      : "";

  test("the Give up card and the drop card name the Tendy, and one with no record says so in words, never by its id", async () => {
    const { tool, trees } = await shed();
    const seen: Seen = { drawn: [], mailed: [] };
    const nobody = TendyId.spelled("t-nobody");
    await trees.checkout(
      nobody,
      {
        remote,
        branch: parseBranch("nobody-work") as Branch,
        from: "kept-or-default",
      },
      null,
    );

    await tool("drop", byFern(seen), {
      machine: SHED,
      tendy: moss,
      branch: "moss-work",
      save: 1,
      commit: "0".repeat(40),
    });
    await tool("giveUp", byFern(seen), {
      machine: SHED,
      owner: nobody,
      shown: null,
    });

    expect(seen.drawn.map(prose)).toEqual([
      `Drop save 1 of the changes Moss left on moss-work, on ${SHED}? They are gone for good.`,
      `Give up the worktree of a Tendy no longer on this machine's roster, on ${SHED}?`,
    ]);
    expect(seen.drawn.map(prose).join(" ")).not.toContain(nobody);
  });
});

describe("changes saved on this machine, as tools", () => {
  const MOSS_WORK = `refs/tend/changes/${moss}/moss-work/1`;

  const savedCommit = async (trees: Worktrees): Promise<string> => {
    const listed = await trees.saved();
    return listed.kind === "saved" ? (listed.saved[0]?.commit ?? "") : "";
  };

  const saved = async () => {
    const shedded = await shed();
    shedded.repo.touch(`${ROOT}/${moss}`);
    await shedded.trees.giveUp(
      { at: `${ROOT}/${moss}`, branch: parseBranch("moss-work") as Branch },
      "refuse",
      null,
      () => true,
    );
    return shedded;
  };

  test("any Tendy reads the changes saved on this machine: whose, on which branch, of which repository, how many files and bytes, and when", async () => {
    const { tool, trees } = await saved();
    const seen: Seen = { drawn: [], mailed: [] };

    expect(await tool("saved", byFern(seen), { machine: SHED })).toEqual(
      doneAll({
        saved: [
          {
            tendy: moss,
            name: "Moss",
            branch: "moss-work",
            save: 1,
            commit: await savedCommit(trees),
            repository: remote,
            files: 1,
            bytes: 1,
            when: stampOf(0),
          },
        ],
      }),
    );
    expect(
      (await tool("saved", byFern(seen), { machine: "the loft" })).kind,
    ).toBe("refused");
  });

  test("a press on a drop card whose save no longer holds the commit it names is refused as gone, and drops nothing", async () => {
    const { tool, trees } = await saved();
    const seen: Seen = { drawn: [], mailed: [] };
    const answer = await tool("drop", pressedOn(seen, "worktrees"), {
      machine: SHED,
      tendy: moss,
      branch: "moss-work",
      save: 1,
      commit: "f".repeat(40),
    });

    expect(answer).toEqual(
      refused("gone", savedElsewhereWords(MOSS_WORK as RefName)),
    );
    expect(await savedCommit(trees)).not.toBe("");
  });

  test("a Tendy's drop puts up a card with a press and drops nothing; the person's press drops the saved changes, says what was dropped and tells the Tendy", async () => {
    const { tool, trees } = await saved();
    const seen: Seen = { drawn: [], mailed: [] };
    const input = {
      machine: SHED,
      tendy: moss,
      branch: "moss-work",
      save: 1,
      commit: await savedCommit(trees),
    };

    const proposed = await tool("drop", byFern(seen), input);
    const before = await tool("saved", byFern(seen), { machine: SHED });
    const refused = await tool("drop", pressedOn(seen, "plugins"), input);
    const pressed = await tool("drop", pressedOn(seen, "worktrees"), input);
    const after = await tool("saved", byFern(seen), { machine: SHED });
    const again = await tool("drop", pressedOn(seen, "worktrees"), input);

    expect([
      proposed.kind,
      before.kind === "done" ? (before.done["saved"] as Json[]).length : null,
      refused.kind === "refused" ? refused.refusal.kind.kind : null,
      pressed,
      after,
      again.kind === "refused" ? again.refusal.kind.kind : null,
    ]).toEqual([
      "done",
      1,
      "denied",
      doneAll({ dropped: MOSS_WORK, files: 1, bytes: 1 }),
      doneAll({ saved: [] }),
      "gone",
    ]);
    expect(
      seen.drawn[0]?.kind === "card" &&
        seen.drawn[0].items.some(
          (item) => item.kind === "press" && item.tool === "worktrees.drop",
        ),
    ).toBe(true);
    expect(seen.mailed[0]).toBe(
      `The person pressed Drop on save 1 of the changes Moss left on moss-work: dropped ${MOSS_WORK}, 1 file of 1 byte.`,
    );
  });
});

describe("a worktree an ended Tendy left, kept for a repository of its own, among the rows strays use", () => {
  test("it shows with its Tendy's name, the repository it holds and a Give up press; the press removes it and the row goes, and a restored Tendy's row goes at once", async () => {
    const repo = fakeRepo();
    repo.serve(remote);
    const trees = worktrees(repo, memFiles(), ROOT, {
      bytes: 100_000_000,
      entries: 1_000_000,
    });
    if ("kind" in trees) throw new Error(trees.why);
    const fates = new Map<TendyId, Fate>([
      [moss, "ended"],
      [fern, "ended"],
    ]);
    const fate = (owner: TendyId): Fate => fates.get(owner) ?? "unknown";
    for (const owner of [moss, fern]) {
      await trees.checkout(
        owner,
        {
          remote,
          branch: parseBranch(`${owner}-work`) as Branch,
          from: "kept-or-default",
        },
        null,
      );
      repo.nest(`${ROOT}/${owner}`, "vendor/lib", "worktree");
    }
    const clock = manualClock(FAKE_START);
    const unowned = strays(trees, fate, clock);
    const named = (tendy: TendyId): string | null =>
      tendy === moss ? "Moss" : tendy === fern ? "Fern" : null;
    const stop = new AbortController();
    const sweeping = sweepEvery(
      trees,
      fate,
      clock,
      () => undefined,
      () => undefined,
      unowned.found,
      async () => {},
      stop.signal,
    );
    for (let turns = 0; turns < 50; turns += 1) await Promise.resolve();
    stop.abort();
    await sweeping;
    const rows = strayGroups(unowned.shown(), named);
    const tool = worktreesToolkits(
      () => unowned,
      () => trees,
      named,
      SHED,
    )
      .map((toolkit) => toolkit.tools["giveUp"])
      .find((one) => one !== undefined)!;
    const seen: Seen = { drawn: [], mailed: [] };

    expect(
      rows.map((row) => ({
        subject: row.subject,
        reason: row.reason,
        named: row.words.startsWith(
          row.subject.endsWith(moss)
            ? "Moss's worktree is kept"
            : "Fern's worktree is kept",
        ),
        repository: row.words.includes("vendor/lib"),
        giveUp: row.giveUp,
      })),
    ).toEqual(
      [moss, fern].map((owner) => ({
        subject: `${ROOT}/${owner}`,
        reason: "kept",
        named: true,
        repository: true,
        giveUp: {
          owner,
          holds: [{ path: "vendor/lib", place: "worktree" }],
          whole: true,
        },
      })),
    );
    const row = rows.find((one) => one.giveUp?.owner === moss)!;
    const pressed = await tool.call(pressedOn(seen, "worktrees"), {
      machine: SHED,
      owner: moss,
      shown: { holds: row.giveUp!.holds, whole: row.giveUp!.whole },
    });
    fates.set(fern, "live");

    expect(pressed).toEqual(
      doneAll({
        removed: `${ROOT}/${moss}`,
        deleted: "the repository at vendor/lib is deleted with it",
      }),
    );
    expect(await owners(trees)).toEqual([fern]);
    expect(strayGroups(unowned.shown(), named)).toEqual([]);
  });
});

describe("a press gives a worktree up only as it was shown", () => {
  test("a stray row names the repository it holds; a press carrying what the row showed removes it with that repository, and one carrying anything else is refused naming what it holds now, and removes nothing", async () => {
    const repo = fakeRepo();
    repo.serve(remote);
    const trees = worktrees(repo, memFiles(), ROOT, {
      bytes: 100_000_000,
      entries: 1_000_000,
    });
    if ("kind" in trees) throw new Error(trees.why);
    await trees.checkout(
      moss,
      {
        remote,
        branch: parseBranch("moss-work") as Branch,
        from: "kept-or-default",
      },
      null,
    );
    repo.nest(`${ROOT}/${moss}`, "vendor/lib", "worktree");
    const fate = (): Fate => "unknown";
    const clock = manualClock(FAKE_START);
    const unowned = strays(trees, fate, clock);
    const stop = new AbortController();
    const sweeping = sweepEvery(
      trees,
      fate,
      clock,
      () => undefined,
      () => undefined,
      unowned.found,
      async () => {},
      stop.signal,
    );
    for (let turns = 0; turns < 50; turns += 1) await Promise.resolve();
    stop.abort();
    await sweeping;
    const [row] = strayGroups(unowned.shown(), () => null);
    const tool = worktreesToolkits(
      () => unowned,
      () => trees,
      () => null,
      SHED,
    )
      .map((toolkit) => toolkit.tools["giveUp"])
      .find((one) => one !== undefined)!;
    const seen: Seen = { drawn: [], mailed: [] };
    const held = [{ path: "vendor/lib", place: "worktree" }] as const;

    expect([row?.words.includes("vendor/lib"), row?.giveUp]).toEqual([
      true,
      { owner: moss, holds: held, whole: true },
    ]);
    const stale = await tool.call(pressedOn(seen, "worktrees"), {
      ...INPUT,
      shown: EMPTY,
    });
    expect([
      stale.kind === "refused" ? stale.refusal.why : stale,
      await owners(trees),
    ]).toEqual([
      `what it holds changed since it was shown: ${nestedWords(held, true)}; give it up again from what it shows now`,
      [moss],
    ]);
    const unshown = await tool.call(pressedOn(seen, "worktrees"), INPUT);
    expect(unshown.kind === "refused" ? unshown.refusal.why : unshown).toBe(
      UNSHOWN,
    );
    const pressed = await tool.call(pressedOn(seen, "worktrees"), {
      ...INPUT,
      shown: { holds: row!.giveUp!.holds, whole: row!.giveUp!.whole },
    });
    expect([pressed.kind, await owners(trees)]).toEqual(["done", []]);
  });

  test("a Tendy's card on a worktree Tend could not finish looking through says so, and its press carries that", async () => {
    const repo = fakeRepo();
    repo.serve(remote);
    const trees = worktrees(repo, memFiles(), ROOT, {
      bytes: 100_000_000,
      entries: 1,
    });
    if ("kind" in trees) throw new Error(trees.why);
    await trees.checkout(
      moss,
      {
        remote,
        branch: parseBranch("moss-work") as Branch,
        from: "kept-or-default",
      },
      null,
    );
    repo.touch(`${ROOT}/${moss}`);
    const unowned = strays(trees, () => "unknown", manualClock(FAKE_START));
    const tool = worktreesToolkits(
      () => unowned,
      () => trees,
      () => null,
      SHED,
    )
      .map((toolkit) => toolkit.tools["giveUp"])
      .find((one) => one !== undefined)!;
    const seen: Seen = { drawn: [], mailed: [] };

    await tool.call(byFern(seen), INPUT);
    const card = seen.drawn[0];

    expect(
      card?.kind === "card" && card.items[0]?.kind === "prose"
        ? card.items[0].markdown.includes("could not finish looking")
        : null,
    ).toBe(true);
    expect(cardPress(seen).shown).toEqual({ holds: [], whole: false });
  });
});

describe("a press refused because the worktree changed", () => {
  const strayShed = async (
    removing: (fake: FakeRepo) => void,
  ): Promise<{
    readonly repo: FakeRepo;
    readonly trees: Worktrees;
    readonly unowned: ReturnType<typeof strays>;
    readonly press: (input: WorktreeGiveUp) => Promise<Answer>;
    readonly row: () => ReturnType<typeof strayGroups>[number] | undefined;
  }> => {
    const repo = fakeRepo();
    repo.serve(remote);
    const trees = worktrees(
      {
        ...repo,
        removeWorktree: (at, changes, limits, holding, signal, wanted) => {
          removing(repo);
          return repo.removeWorktree(
            at,
            changes,
            limits,
            holding,
            signal,
            wanted,
          );
        },
      },
      memFiles(),
      ROOT,
      { bytes: 100_000_000, entries: 1_000_000 },
    );
    if ("kind" in trees) throw new Error(trees.why);
    await trees.checkout(
      moss,
      {
        remote,
        branch: parseBranch("moss-work") as Branch,
        from: "kept-or-default",
      },
      null,
    );
    const fate = (): Fate => "unknown";
    const clock = manualClock(FAKE_START);
    const unowned = strays(trees, fate, clock);
    const swept = await trees.sweep(fate, null);
    if (swept.kind !== "swept") throw new Error(JSON.stringify(swept));
    unowned.found(swept.strangers, []);
    const tool = worktreesToolkits(
      () => unowned,
      () => trees,
      () => null,
      SHED,
    )
      .map((toolkit) => toolkit.tools["giveUp"])
      .find((one) => one !== undefined)!;
    const seen: Seen = { drawn: [], mailed: [] };
    return {
      repo,
      trees,
      unowned,
      press: (input) => tool.call(pressedOn(seen, "worktrees"), input),
      row: () => strayGroups(unowned.shown(), () => null)[0],
    };
  };
  const held = [{ path: "vendor/lib", place: "worktree" }] as const;
  const changed = `what it holds changed since it was shown: ${nestedWords(held, true)}; give it up again from what it shows now`;

  test("a repository that appears after the press looked and before the worktree is removed is refused and named, and nothing is deleted", async () => {
    const { trees, press } = await strayShed((fake) =>
      fake.nest(`${ROOT}/${moss}`, "vendor/lib", "worktree"),
    );

    const answer = await press({ ...INPUT, shown: EMPTY });

    expect([
      answer.kind === "refused" ? answer.refusal.why : answer,
      await owners(trees),
    ]).toEqual([changed, [moss]]);
  });

  test("a refused press puts what the worktree holds now in its row, and a press from that row goes through", async () => {
    const { repo, trees, press, row } = await strayShed(() => undefined);
    const before = row()?.giveUp;
    repo.nest(`${ROOT}/${moss}`, "vendor/lib", "worktree");

    const refused = await press({ ...INPUT, shown: EMPTY });
    const after = row()?.giveUp;
    const again = await press({
      ...INPUT,
      shown: { holds: after!.holds, whole: after!.whole },
    });

    expect([
      before,
      refused.kind === "refused" ? refused.refusal.why : refused,
      after,
      again.kind,
      await owners(trees),
    ]).toEqual([
      { owner: moss, ...EMPTY },
      changed,
      { owner: moss, holds: held, whole: true },
      "done",
      [],
    ]);
  });
});

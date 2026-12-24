import { describe, expect, test } from "bun:test";

import {
  TendyId,
  type Answer,
  type View,
  type WorktreeGiveUp,
} from "../../../../packages/protocol/src/index";
import { fakeRepo, type FakeRepo } from "../../../../packages/repo/src/fake";
import { parseRemote, type Remote } from "../../../../packages/repo/src/index";
import { done, doneAll } from "../../../../packages/tend/src/answers";
import type { Tend } from "../../../../packages/tend/src/tend";
import {
  FAKE_START,
  manualClock,
  memFiles,
} from "../../../../packages/world/src/fake";
import { parseBranch, type Branch } from "../../../../packages/world/src/index";
import { worktreesToolkit } from "./give-up";
import { strays, worktrees, type Worktrees } from "./index";

const ROOT = "/work/tendies";
const SHED = "the shed";
const remote = parseRemote("ssh://git.example/o/shed.git") as Remote;
const fern = TendyId.spelled("t-fern");
const moss = TendyId.spelled("t-moss");
const INPUT: WorktreeGiveUp = { machine: SHED, owner: moss };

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
}> => {
  const repo = fakeRepo();
  repo.serve(remote);
  const trees = worktrees(repo, memFiles(), ROOT, 100_000_000);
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
  const tool = worktreesToolkit(() => unowned, SHED).tools["giveUp"];
  if (tool === undefined) throw new Error("no giveUp tool");
  return { repo, trees, call: (tend, input) => tool.call(tend, input) };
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
    const pressed = await call(pressedOn(seen, "worktrees"), INPUT);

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

    const pressed = await call(pressedOn(seen, "worktrees"), INPUT);
    const kept = `its uncommitted changes are kept at refs/tend/changes/${moss}/moss-work in this machine's clone`;

    expect([pressed, await owners(trees)]).toEqual([
      doneAll({ removed: `${ROOT}/${moss}`, changes: kept }),
      [],
    ]);
    expect(seen.mailed).toEqual([
      `The person pressed Give up on the worktree: Given up: ${kept}.`,
    ]);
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

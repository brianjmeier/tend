import { describe, expect, test } from "bun:test";
import {
  actsFor,
  defineRole,
  FAR_READ_MS,
  getTendy,
  sleep,
  TOOL_DEADLINE_MS,
  type Answer,
  type Json,
  type Role,
  type Toolkit,
  type Tend,
  type TendyId,
  type Written,
} from "tend";
import { garden, type Garden } from "tend/testing";

import github from "../github/index";
import {
  answer,
  detailOf,
  drive,
  head,
  kindOf,
  livingGitHub,
  pull,
  onGitHub,
  TEND,
  why,
} from "../github/fixtures";
import branch from "../branch/index";
import { allowing, doneOf, keeping, opening, scriptOpen } from "./fixtures";
import pr from "./index";
import { EMPTY, keyOf } from "./record";

const ORIGIN = "git@github.com:o/r.git";
const LINK = "https://github.com/o/r/pull/1";
const ONE = { owner: "o", repo: "r", number: 1 };
const TWO = { owner: "o", repo: "r", number: 2 };

const CALLS = [
  ...Object.keys(keeping.tools).map((name) => `pr.${name}`),
  "branch.push",
  "branch.stand",
  "branch.squash",
  "branch.rebase",
];

const fixerRole = defineRole({
  id: "fixer",
  tools: CALLS,
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "worktree" },
  programTools: "all",
  palette: "role-1",
  offeredFirst: false,
});

const fixerWithout = (...left: string[]): Role => ({
  ...fixerRole,
  tools: fixerRole.tools.filter((tool) => !left.includes(String(tool))),
});

const plantedAs = (role: Role, kit: typeof pr, ...extra: Toolkit[]): Garden => {
  const g = garden({
    toolkits: [github, kit, branch, ...extra],
    roles: [role],
  });
  onGitHub(g.world, "t0ken");
  return g;
};

const plantedOf = (kit: typeof pr, ...extra: Toolkit[]): Garden =>
  plantedAs(fixerRole, kit, ...extra);

const planted = (): Garden => plantedOf(keeping);

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
  return tend.caller.who.tendy;
};

const nameOf = (tend: Tend): string =>
  tend.roster().entries.find((entry) => entry.id === idOf(tend))?.name ?? "";

const fixer = (g: Garden, remote: string): Tend => {
  const worn = g.wear("fixer");
  g.worktree(idOf(worn), remote);
  return worn;
};

const shows = (g: Garden, n: number, changes: Json): void => {
  answer(
    g.world.http,
    detailOf(
      { ...pull(n, 1), ...(changes as { readonly [field: string]: Json }) },
      { login: TEND },
    ),
  );
};

const standsOn = async (tend: Tend): Promise<string> => {
  const here = await tend.worktree();
  return here.kind === "worktree" ? here.branch : here.why;
};

const pushes = (tend: Tend, branch: string): Promise<Answer> =>
  tend.call("branch.push", {
    branch,
    lease: { kind: "lease", commit: head(1, 1) },
  });

const held = async (tend: Tend): Promise<Json> =>
  doneOf(await tend.call("pr.tended", {})).tended ?? null;

describe("a Tendy that takes a pull request another opened pushes its branch", () => {
  test("taking it puts the Tendy's worktree on the head branch, and the Tendy pushes that branch under a lease, never its own", async () => {
    const g = planted();
    const taker = fixer(g, ORIGIN);
    shows(g, 1, {});
    const took = await taker.call("pr.take", ONE);
    const pushed = await pushes(taker, "robin/pr-1");
    const own = await pushes(taker, idOf(taker));
    expect([
      doneOf(took),
      await standsOn(taker),
      pushed.kind,
      kindOf(own),
    ]).toEqual([
      { tends: LINK, branch: "robin/pr-1" },
      "robin/pr-1",
      "done",
      "denied",
    ]);
    expect(g.record().pushes.map((one) => one.push)).toEqual([
      { to: "refs/heads/robin/pr-1", lease: head(1, 1) } as never,
    ]);
  });

  test("a Tendy that tends no pull request is refused the head branch as before", async () => {
    const g = planted();
    const stranger = fixer(g, ORIGIN);
    const pushed = await pushes(stranger, "robin/pr-1");
    expect([kindOf(pushed), why(pushed)]).toEqual([
      "denied",
      `this worktree may push only refs/heads/${idOf(stranger)}, the branch it holds, not refs/heads/robin/pr-1: put the worktree on that branch with branch.stand first, then push again`,
    ]);
  });

  test("a tender is refused the default branch and another pull request's branch", async () => {
    const g = planted();
    const taker = fixer(g, ORIGIN);
    shows(g, 1, {});
    await taker.call("pr.take", ONE);
    const refusals = [
      await pushes(taker, "main"),
      await pushes(taker, "robin/pr-2"),
    ];
    expect(refusals.map(kindOf)).toEqual(["denied", "denied"]);
    expect(g.record().pushes).toEqual([]);
  });

  test("a pull request from a fork is not taken, and the worktree does not move", async () => {
    const g = planted();
    const taker = fixer(g, ORIGIN);
    shows(g, 1, { isCrossRepository: true });
    const took = await taker.call("pr.take", ONE);
    expect([
      kindOf(took),
      why(took),
      await held(taker),
      g.record().moves,
    ]).toEqual([
      "invalid",
      "o/r#1 comes from a fork, so its branch lives in another repository than o/r: your worktree cannot push it, so it is not taken and your worktree stays where it was",
      [],
      [],
    ]);
  });

  test("the garden checks actual attachment for hand switches and detached folders like Git does", async () => {
    const g = planted();
    const first = fixer(g, ORIGIN);
    const second = fixer(g, ORIGIN);
    const branch = "rescue";
    g.worktree(idOf(first), ORIGIN, branch);
    expect(kindOf(await second.call("branch.stand", { branch }))).toBe(
      "denied",
    );
    expect(kindOf(await pushes(first, idOf(first)))).toBe("denied");
    g.worktree(idOf(first), ORIGIN, null);
    expect((await first.worktree()).kind).toBe("none");
    expect(kindOf(await first.call("branch.stand", { branch }))).toBe("denied");
    expect((await second.call("branch.stand", { branch })).kind).toBe("done");
  });

  test("opening a PR reserves the branch until its tender leaves, even after detaching", async () => {
    const g = planted();
    const owner = fixer(g, ORIGIN);
    const other = fixer(g, "https://github.com/O/R.git");
    const branch = "robin/pr-1";
    expect((await owner.call("branch.stand", { branch })).kind).toBe("done");
    scriptOpen(g, 1);
    expect((await owner.call("pr.open", opening(1))).kind).toBe("done");
    g.worktree(idOf(owner), ORIGIN, null);
    expect(kindOf(await other.call("branch.stand", { branch }))).toBe("denied");
    shows(g, 1, {});
    expect((await owner.call("pr.leave", { ...ONE, why: "done" })).kind).toBe(
      "done",
    );
    expect((await other.call("branch.stand", { branch })).kind).toBe("done");
  });

  test("a direct stand respects a live PR owner after its checkout moves away, and a release frees it", async () => {
    const g = planted();
    const owner = fixer(g, ORIGIN);
    const other = fixer(g, ORIGIN);
    const branch = "robin/pr-1";
    shows(g, 1, {});
    expect((await owner.call("pr.take", ONE)).kind).toBe("done");
    expect((await owner.call("branch.stand", { branch: "rescue" })).kind).toBe(
      "done",
    );
    const attempted = await other.call("branch.stand", { branch });
    expect(kindOf(attempted)).toBe("denied");
    expect(why(attempted)).toContain(nameOf(owner));
    expect(await standsOn(other)).toBe(idOf(other));
    shows(g, 1, {});
    expect(
      (await owner.call("pr.leave", { ...ONE, why: "finished" })).kind,
    ).toBe("done");
    expect((await other.call("branch.stand", { branch })).kind).toBe("done");
    expect((await pushes(other, branch)).kind).toBe("done");
  });

  test("a refusal from moving the worktree reaches the Tendy, and nothing is tended", async () => {
    const g = planted();
    const first = fixer(g, ORIGIN);
    const second = fixer(g, ORIGIN);
    shows(g, 1, { headRefName: "robin/shelf" });
    shows(g, 2, { headRefName: "robin/shelf" });
    await first.call("pr.take", ONE);
    const refused = await second.call("pr.take", TWO);
    expect([kindOf(refused), why(refused)]).toEqual([
      "denied",
      `o/r#2 is not taken: Tend reserves robin/shelf for ${nameOf(first)}'s worktree while it is checked out there or a Git operation is in progress.`,
    ]);
    expect([
      await held(second),
      await standsOn(second),
      await standsOn(first),
    ]).toEqual([[], idOf(second), "robin/shelf"]);
    shows(g, 2, { headRefName: "robin/pr-2" });
    expect(doneOf(await second.call("pr.take", TWO))).toEqual({
      tends: "https://github.com/o/r/pull/2",
      branch: "robin/pr-2",
    });
  });

  test("a tender whose worktree Tend still keeps on its own branch is put on the head branch by taking again", async () => {
    const g = planted();
    const taker = g.wear("fixer");
    await taker.call("pr.take", ONE);
    g.worktree(idOf(taker), ORIGIN);
    const before = await pushes(taker, "robin/pr-1");
    shows(g, 1, {});
    const again = await taker.call("pr.take", ONE);
    const after = await pushes(taker, "robin/pr-1");
    expect([
      kindOf(before),
      doneOf(again),
      after.kind,
      await held(taker),
    ]).toEqual([
      "denied",
      { tends: LINK, branch: "robin/pr-1" },
      "done",
      [{ owner: "o", repo: "r", number: 1, link: LINK }],
    ]);
  });

  test("a Tendy whose worktree is of another repository tends it, asking nothing of GitHub and moving nothing, and is told its worktree stays", async () => {
    const g = planted();
    const taker = fixer(g, "git@github.com:o/elsewhere.git");
    const stays = `you tend o/r#1, but your worktree stays on ${idOf(taker)}: it is a worktree of git@github.com:o/elsewhere.git, not of o/r, so branch.push cannot push o/r#1's branch from it`;
    expect([
      doneOf(await taker.call("pr.take", ONE)),
      g.world.http.sent(),
      g.record().moves,
    ]).toEqual([{ tends: LINK, stays }, [], []]);
  });

  test("a Tendy whose worktree is of a folder Tend could not follow to its origin is told so by name", async () => {
    const g = planted();
    const taker = fixer(g, "/work/shed");
    expect(doneOf(await taker.call("pr.take", ONE))).toEqual({
      tends: LINK,
      stays: `you tend o/r#1, but your worktree stays on ${idOf(taker)}: it is a worktree of /work/shed, not of o/r, so branch.push cannot push o/r#1's branch from it`,
    });
  });

  test("a Tendy whose worktree Tend cannot read tends it, and is told why the worktree did not move", async () => {
    const g = planted();
    const taker = fixer(g, ORIGIN);
    g.worktree(idOf(taker), ORIGIN, null);
    const here = await taker.worktree();
    expect(doneOf(await taker.call("pr.take", ONE))).toEqual({
      tends: LINK,
      stays: `you tend o/r#1, but no worktree of yours moved onto its branch: ${here.kind === "none" ? here.why : "it stands"}`,
    });
  });

  test("an https address with a user and no password is the repository: taking it puts the worktree on the head branch", async () => {
    const g = planted();
    const taker = fixer(g, "https://moss@github.com/o/r.git");
    shows(g, 1, {});
    expect([
      doneOf(await taker.call("pr.take", ONE)),
      await standsOn(taker),
    ]).toEqual([{ tends: LINK, branch: "robin/pr-1" }, "robin/pr-1"]);
  });

  test("an address Tend would not push to as GitHub, though it names github.com and o/r, is another repository: the take moves nothing and says so", async () => {
    const g = planted();
    const takers = [
      "http://github.com/o/r.git",
      "git://github.com/o/r.git",
      "ssh://moss@github.com/o/r.git",
    ].map((remote) => fixer(g, remote));
    const took = await Promise.all(
      takers.map(async (one, at) =>
        doneOf(await one.call("pr.take", { ...ONE, number: at + 1 })),
      ),
    );
    expect([
      took.map((one) => typeof one.stays),
      g.world.http.sent(),
      g.record().moves,
    ]).toEqual([["string", "string", "string"], [], []]);
  });

  test("a remote that only names github.com inside its host or path is another repository: the take moves nothing", async () => {
    const g = planted();
    const takers = [
      "https://evilgithub.com/o/r.git",
      "https://example.com/github.com/o/r.git",
      "git@notgithub.com:o/r.git",
    ].map((remote) => fixer(g, remote));
    const took = await Promise.all(
      takers.map(async (one, at) =>
        doneOf(await one.call("pr.take", { ...ONE, number: at + 1 })),
      ),
    );
    expect([took.length, g.world.http.sent(), g.record().moves]).toEqual([
      3,
      [],
      [],
    ]);
  });

  test("a Tendy that leaves the pull request it took stands on its own branch again and no longer pushes the head branch", async () => {
    const g = planted();
    const taker = fixer(g, ORIGIN);
    shows(g, 1, {});
    await taker.call("pr.take", ONE);
    const left = await taker.call("pr.leave", {
      ...ONE,
      why: "the person took it over",
    });
    const refused = await pushes(taker, "robin/pr-1");
    expect([
      left.kind,
      await standsOn(taker),
      kindOf(refused),
      (await pushes(taker, idOf(taker))).kind,
    ]).toEqual(["done", idOf(taker), "denied", "done"]);
  });
});

const LINK_TWO = "https://github.com/o/r/pull/2";
const heldOne = { owner: "o", repo: "r", number: 1, link: LINK };
const heldTwo = { owner: "o", repo: "r", number: 2, link: LINK_TWO };

describe("a Tendy tends any number of pull requests, its one worktree on one branch at a time", () => {
  test("a Tendy takes a second pull request and tends both, its worktree on the one it took last", async () => {
    const g = planted();
    const taker = fixer(g, ORIGIN);
    shows(g, 1, {});
    shows(g, 2, {});
    const first = await taker.call("pr.take", ONE);
    const second = await taker.call("pr.take", TWO);
    expect([
      doneOf(first),
      doneOf(second),
      await held(taker),
      await standsOn(taker),
    ]).toEqual([
      { tends: LINK, branch: "robin/pr-1" },
      { tends: LINK_TWO, branch: "robin/pr-2" },
      [heldOne, heldTwo],
      "robin/pr-2",
    ]);
  });

  test("taking again one it tends moves its worktree there, and it pushes each pull request's branch from where its worktree stands", async () => {
    const g = planted();
    const taker = fixer(g, ORIGIN);
    for (const n of [1, 2, 1, 1, 2]) shows(g, n, {});
    await taker.call("pr.take", ONE);
    await taker.call("pr.take", TWO);
    const onTwo = [
      (await pushes(taker, "robin/pr-2")).kind,
      kindOf(await pushes(taker, "robin/pr-1")),
    ];
    const back = await taker.call("pr.take", ONE);
    const onOne = [
      (await pushes(taker, "robin/pr-1")).kind,
      kindOf(await pushes(taker, "robin/pr-2")),
    ];
    expect([onTwo, doneOf(back), onOne, await held(taker)]).toEqual([
      ["done", "denied"],
      { tends: LINK, branch: "robin/pr-1" },
      ["done", "denied"],
      [heldOne, heldTwo],
    ]);
  });

  test("a move refused for changes not committed keeps both tended and the worktree where it stood", async () => {
    const g = planted();
    const taker = fixer(g, ORIGIN);
    for (const n of [1, 2, 1, 1, 2]) shows(g, n, {});
    await taker.call("pr.take", ONE);
    await taker.call("pr.take", TWO);
    g.worktreeChanged(idOf(taker));
    const refused = await taker.call("pr.take", ONE);
    expect([
      kindOf(refused),
      why(refused),
      await held(taker),
      await standsOn(taker),
    ]).toEqual([
      "invalid",
      `o/r#1 is not taken: ${nameOf(taker)}'s worktree has changes that are not committed, so it stays on robin/pr-2: commit them or drop them first`,
      [heldOne, heldTwo],
      "robin/pr-2",
    ]);
  });

  test("leaving one keeps the other tended, and the worktree goes back to its own branch only off the branch of the one left", async () => {
    const g = planted();
    const taker = fixer(g, ORIGIN);
    shows(g, 1, {});
    shows(g, 2, {});
    await taker.call("pr.take", ONE);
    await taker.call("pr.take", TWO);
    await taker.call("pr.leave", { ...ONE, why: "the person closed it" });
    const afterOne = [await held(taker), await standsOn(taker)];
    await taker.call("pr.leave", { ...TWO, why: "the person took it over" });
    expect([afterOne, await held(taker), await standsOn(taker)]).toEqual([
      [[heldTwo], "robin/pr-2"],
      [],
      idOf(taker),
    ]);
  });

  test("two Tendies cannot tend the same pull request: the second is refused naming the tender, asking GitHub nothing, and its worktree stays", async () => {
    const g = planted();
    const first = fixer(g, ORIGIN);
    const second = fixer(g, ORIGIN);
    shows(g, 1, {});
    await first.call("pr.take", ONE);
    const sent = g.world.http.sent().length;
    const refused = await second.call("pr.take", ONE);
    expect([
      kindOf(refused),
      why(refused),
      g.world.http.sent().length - sent,
      await standsOn(second),
      await held(second),
    ]).toEqual([
      "denied",
      `${nameOf(first)} tends o/r#1: a pull request has one tender while it lives`,
      0,
      idOf(second),
      [],
    ]);
  });

  test("what pr kept in the old shapes still reads: a Tendy's one take and a tending with no branch are a set of one it adds to, and leaving moves nothing", async () => {
    const g = planted();
    const taker = fixer(g, ORIGIN);
    const me = idOf(taker);
    const record = {
      ...EMPTY,
      tending: {
        pull: ONE,
        garden: g.home,
        tendy: me,
        was: null,
        left: null,
        fixers: null,
      },
    };
    await taker.call("pr.plant", {
      key: `take:${me}`,
      value: JSON.stringify({ pull: ONE, how: "taken" }),
    });
    await taker.call("pr.plant", {
      key: keyOf(ONE),
      value: JSON.stringify(record),
    });
    const before = await held(taker);
    shows(g, 2, {});
    const second = await taker.call("pr.take", TWO);
    const both = await held(taker);
    shows(g, 1, {});
    const left = await taker.call("pr.leave", { ...ONE, why: "done with it" });
    expect([
      before,
      doneOf(second),
      both,
      left.kind,
      await standsOn(taker),
      await held(taker),
    ]).toEqual([
      [heldOne],
      { tends: LINK_TWO, branch: "robin/pr-2" },
      [heldOne, heldTwo],
      "done",
      "robin/pr-2",
      [heldTwo],
    ]);
  });
});

const startedBy = async (
  parent: Tend,
  g: Garden,
  machine: "devbox" | null,
): Promise<Tend> => {
  const started = doneOf(
    await parent.start({
      role: "fixer",
      parent: actsFor(parent.caller),
      name: null,
      brief: "Fix it.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    }),
  ).started as TendyId;
  const entry = getTendy(g.roster.roster(), started);
  if (entry === null) throw new Error("the started Fixer is not on the roster");
  if (machine !== null) g.roster.put({ ...entry, machine: machine as never });
  g.worktree(started, ORIGIN);
  return g.tendOf(started);
};

const lastMove = (g: Garden): Json => {
  const moved = g.record().moves.at(-1);
  return moved === undefined ? null : { to: moved.to, leaving: moved.leaving };
};

const worktreeOn = async (tend: Tend): Promise<Json> =>
  doneOf(await tend.call("pr.tended", {})).worktreeOn ?? null;

describe("what pr.take says", () => {
  test("it tends any pull request, the Tendy's own included, and names no opener", () => {
    expect([
      /did not open/.test(keeping.tools.take.says),
      keeping.tools.take.says.startsWith(
        "Tend a pull request, so its debts are yours to hear",
      ),
    ]).toEqual([false, true]);
  });
});

describe("a take records its tending first and moves only onto an open pull request's branch, and a leave moves the tender's worktree on its own machine", () => {
  test("a merged or closed pull request is not taken onto its branch: refused before any move, nothing tended", async () => {
    const g = planted();
    const taker = fixer(g, ORIGIN);
    shows(g, 1, { state: "MERGED" });
    shows(g, 2, { state: "CLOSED" });
    const merged = await taker.call("pr.take", ONE);
    const closed = await taker.call("pr.take", TWO);
    expect([
      [kindOf(merged), why(merged)],
      [kindOf(closed), why(closed)],
      await held(taker),
      g.record().moves,
      await standsOn(taker),
    ]).toEqual([
      [
        "invalid",
        "o/r#1 is merged, so it is not taken: a worktree stands only on the branch of an open pull request, and yours stays where it was",
      ],
      [
        "invalid",
        "o/r#2 is closed, so it is not taken: a worktree stands only on the branch of an open pull request, and yours stays where it was",
      ],
      [],
      [],
      idOf(taker),
    ]);
  });

  test("a take that is refused moves no worktree, and a move that is refused leaves nothing tended", async () => {
    const g = planted();
    const taker = fixer(g, ORIGIN);
    shows(g, 1, {});
    await taker.call("pr.take", ONE);
    await taker.call("pr.leave", { ...ONE, why: "the person took it over" });
    const moves = g.record().moves.length;
    shows(g, 1, {});
    const again = await taker.call("pr.take", ONE);
    g.worktreeChanged(idOf(taker));
    shows(g, 2, {});
    const dirty = await taker.call("pr.take", TWO);
    expect([
      kindOf(again),
      g.record().moves.length - moves,
      kindOf(dirty),
      await held(taker),
      await standsOn(taker),
    ]).toEqual(["denied", 0, "invalid", [], idOf(taker)]);
  });

  test("moving off the branch of a merged pull request it tends says that branch landed, on a take of another and on a leave", async () => {
    const g = planted();
    const taker = fixer(g, ORIGIN);
    shows(g, 1, {});
    await taker.call("pr.take", ONE);
    shows(g, 2, {});
    shows(g, 1, { state: "MERGED" });
    await taker.call("pr.take", TWO);
    const onTwo = lastMove(g);
    shows(g, 2, { state: "MERGED" });
    await taker.call("pr.leave", { ...TWO, why: "it landed" });
    expect([onTwo, lastMove(g)]).toEqual([
      { to: "robin/pr-2", leaving: "landed" },
      { to: idOf(taker), leaving: "landed" },
    ]);
  });

  test("a local-only remote never leaves the machine to look for a PR owner", async () => {
    const g = planted();
    g.link("devbox", { kind: "answers", held: [], lacks: [] });
    const here = fixer(g, "file:///private/clone");
    expect((await here.call("branch.stand", { branch: "work" })).kind).toBe(
      "done",
    );
    expect(g.record().ranOn).toHaveLength(0);
  });

  test("a linked devbox cannot stand on the branch still tended on Home even when its checkout moved away", async () => {
    const g = planted();
    const home = fixer(g, ORIGIN);
    const there = await startedBy(home, g, "devbox");
    g.link("devbox", { kind: "answers", held: [], lacks: [] });
    shows(g, 1, {});
    expect((await home.call("pr.take", ONE)).kind).toBe("done");
    expect((await home.call("branch.stand", { branch: "rescue" })).kind).toBe(
      "done",
    );
    const moved = await there.call("branch.stand", { branch: "robin/pr-1" });
    expect(kindOf(moved)).toBe("denied");
    expect(why(moved)).toContain(nameOf(home));
  });

  test("a push names the linked machine that did not answer whether a Tendy there holds the branch, well inside the tool's deadline, and pushes nothing", async () => {
    const g = planted();
    const taker = fixer(g, ORIGIN);
    g.link("devbox", { kind: "hangs" });
    const { answer: pushed, waited } = await drive(
      g,
      pushes(taker, idOf(taker)),
      1_000,
      TOOL_DEADLINE_MS,
    );
    expect([waited <= FAR_READ_MS, kindOf(pushed), why(pushed)]).toEqual([
      true,
      "denied",
      `devbox did not answer within ${FAR_READ_MS / 1000} s, so it is not read. Tend cannot rule out that a Tendy there works on ${idOf(taker)}, so nothing was changed, and calling again changes nothing until it answers`,
    ]);
    expect(g.record().pushes).toEqual([]);
  });

  test("a Tendy that tends the pull request pushes its branch while the person's own machine does not answer, once that machine's read times out", async () => {
    const g = planted();
    const head = g.wear("fixer");
    const child = await startedBy(head, g, "devbox");
    shows(g, 1, {});
    expect((await child.call("pr.take", ONE)).kind).toBe("done");
    g.link("mac", { kind: "hangs" });
    const { answer: pushed, waited } = await drive(
      g,
      pushes(child, "robin/pr-1"),
      1_000,
      TOOL_DEADLINE_MS,
    );
    expect([
      pushed.kind,
      waited <= FAR_READ_MS,
      g.record().pushes.map((one): string => one.push.to),
    ]).toEqual(["done", true, ["refs/heads/robin/pr-1"]]);
  });

  test("a Tendy that does not tend the branch it stands on pushes nothing while the machine where a Tendy tends it does not answer, and is not told to call again", async () => {
    const g = planted();
    const holder = fixer(g, ORIGIN);
    const there = await startedBy(holder, g, "devbox");
    g.link("devbox", { kind: "answers", held: [], lacks: [] });
    expect(
      (await there.call("branch.stand", { branch: "robin/pr-1" })).kind,
    ).toBe("done");
    shows(g, 1, {});
    expect((await holder.call("pr.take", ONE)).kind).toBe("done");
    g.link("mac", { kind: "hangs" });
    const { answer: pushed } = await drive(
      g,
      pushes(there, "robin/pr-1"),
      1_000,
      TOOL_DEADLINE_MS,
    );
    expect([kindOf(pushed), why(pushed), g.record().pushes]).toEqual([
      "denied",
      `mac did not answer within ${FAR_READ_MS / 1000} s, so it is not read. Tend cannot rule out that a Tendy there works on robin/pr-1, so nothing was changed, and calling again changes nothing until it answers`,
      [],
    ]);
  });

  test("a pull request both machines tend after a take while one was offline: the tender's write is refused once the other machine answers that its Tendy tends it", async () => {
    const g = planted();
    const holder = fixer(g, ORIGIN);
    const there = await startedBy(holder, g, "devbox");
    g.link("devbox", { kind: "answers", held: [], lacks: [] });
    shows(g, 1, {});
    expect((await there.call("pr.take", ONE)).kind).toBe("done");
    g.link("devbox", { kind: "silent", reach: { kind: "trying" } });
    shows(g, 1, {});
    expect((await holder.call("pr.take", ONE)).kind).toBe("done");
    g.link("devbox", { kind: "answers", held: [], lacks: [] });
    const pushed = await pushes(there, "robin/pr-1");
    expect([
      kindOf(pushed),
      why(pushed).includes(nameOf(holder)),
      g.record().pushes,
    ]).toEqual(["denied", true, []]);
  });

  test("a pr toolkit without pr.checkWrite still has a write asked of every machine through pr.checkBranch", async () => {
    const g = plantedOf({
      ...keeping,
      tools: Object.fromEntries(
        Object.entries(keeping.tools).filter(([name]) => name !== "checkWrite"),
      ),
    } as typeof keeping);
    const holder = fixer(g, ORIGIN);
    const there = await startedBy(holder, g, "devbox");
    g.link("devbox", { kind: "answers", held: [], lacks: [] });
    expect(
      (await there.call("branch.stand", { branch: "robin/pr-1" })).kind,
    ).toBe("done");
    shows(g, 1, {});
    expect((await holder.call("pr.take", ONE)).kind).toBe("done");
    const pushed = await pushes(there, "robin/pr-1");
    expect([
      kindOf(pushed),
      why(pushed).includes(nameOf(holder)),
      g.record().pushes,
    ]).toEqual(["denied", true, []]);
  });

  test("a plain push of a branch the remote lacks goes while another machine does not answer, and once the remote has it a push asks that machine again", async () => {
    const g = planted();
    const head = g.wear("fixer");
    const child = await startedBy(head, g, "devbox");
    g.link("mac", { kind: "hangs" });
    const plain = (): Promise<Answer> =>
      child.call("branch.push", {
        branch: idOf(child),
        lease: { kind: "fastForward" },
      });
    const { answer: first, waited } = await drive(
      g,
      plain(),
      1_000,
      TOOL_DEADLINE_MS,
    );
    const { answer: again } = await drive(g, plain(), 1_000, TOOL_DEADLINE_MS);
    expect([
      first.kind,
      waited,
      kindOf(again),
      why(again).startsWith("mac did not answer"),
      g.record().pushes.map((one): string => one.push.to),
    ]).toEqual(["done", 0, "denied", true, [`refs/heads/${idOf(child)}`]]);
  });

  test("a take on one machine still asks the others, so it is refused while a Tendy on another tends the pull request, though the take records its tending first", async () => {
    const g = planted();
    const holder = fixer(g, ORIGIN);
    const there = await startedBy(holder, g, "devbox");
    g.link("devbox", { kind: "answers", held: [], lacks: [] });
    shows(g, 1, {});
    expect((await holder.call("pr.take", ONE)).kind).toBe("done");
    shows(g, 1, {});
    const took = await there.call("pr.take", ONE);
    expect([kindOf(took), why(took).includes(nameOf(holder))]).toEqual([
      "denied",
      true,
    ]);
  });

  test("a head leaving a pull request its child tends on another machine moves the child's worktree there, and the child no longer pushes that branch", async () => {
    const g = planted();
    const head = g.wear("fixer");
    const child = await startedBy(head, g, "devbox");
    shows(g, 1, {});
    await child.call("pr.take", ONE);
    shows(g, 1, {});
    const left = await head.call("pr.leave", {
      ...ONE,
      why: "the person took it over",
    });
    expect([
      left.kind,
      g.record().ranOn.map((one) => [one.machine, one.call]),
      await standsOn(child),
      kindOf(await pushes(child, "robin/pr-1")),
    ]).toEqual([
      "done",
      [
        ["mac", "pr.checkBranch"],
        ["devbox", "pr.leaveFor"],
        ["devbox", "pr.offHere"],
        ["mac", "pr.checkBranch"],
      ],
      idOf(child),
      "denied",
    ]);
  });

  test("a Tendy cannot leave for another through pr.leaveFor, nor move another Tendy's worktree through pr.offHere", async () => {
    const g = planted();
    const holder = fixer(g, ORIGIN);
    const other = fixer(g, ORIGIN);
    shows(g, 1, {});
    await holder.call("pr.take", ONE);
    const leftFor = await other.call("pr.leaveFor", {
      ...ONE,
      why: "mine now",
      by: idOf(holder),
    });
    const moved = await other.call("pr.offHere", {
      tendy: idOf(holder),
      branch: "robin/pr-1",
      leaving: "open",
    });
    expect([
      kindOf(leftFor),
      kindOf(moved),
      await held(holder),
      await standsOn(holder),
    ]).toEqual(["denied", "denied", [heldOne], "robin/pr-1"]);
  });

  test("pr.tended names the pull request the worktree stands on, and none when it stands on its own branch", async () => {
    const g = planted();
    const taker = fixer(g, ORIGIN);
    const before = await worktreeOn(taker);
    for (const n of [1, 2, 1, 1, 2]) shows(g, n, {});
    await taker.call("pr.take", ONE);
    await taker.call("pr.take", TWO);
    const onTwo = await worktreeOn(taker);
    await taker.call("pr.take", ONE);
    expect([before, onTwo, await worktreeOn(taker)]).toEqual([
      null,
      LINK_TWO,
      LINK,
    ]);
  });
});

const refusingSecondWrite = (key: string): typeof pr => {
  const take = keeping.tools.take;
  const call = async (tend: Tend, input: Parameters<typeof take.call>[1]) => {
    const writes = { count: 0 };
    const update = async (
      at: string,
      change: (now: Json | null) => Json | null,
    ): Promise<Written> => {
      writes.count += at === key ? 1 : 0;
      return at === key && writes.count === 2
        ? { kind: "closed" }
        : tend.store.update(at, change);
    };
    return take.call({ ...tend, store: { ...tend.store, update } }, input);
  };
  return {
    ...keeping,
    tools: { ...keeping.tools, take: { ...take, call } },
  } as typeof pr;
};

const leftover = (head: Tend): Promise<Answer> =>
  head.call("pr.plant", {
    key: keyOf(ONE),
    value: JSON.stringify({
      ...EMPTY,
      tending: {
        pull: ONE,
        garden: idOf(head),
        tendy: null,
        was: "t-gone",
        left: null,
        fixers: null,
        branch: null,
      },
    }),
  });

const leftHere = async (tend: Tend): Promise<boolean> => {
  const kept = doneOf(await tend.call("pr.peek", { key: keyOf(ONE) }))
    .value as { readonly tending: { readonly left: Json } | null } | null;
  return kept?.tending?.left !== null && kept?.tending?.left !== undefined;
};

const UNREAD =
  "GitHub could not be read, so pr cannot tell whether o/r#1 landed, and moves no worktree off its branch: ";

describe("a leave is decided by where its tender lives, and a take names its branch in the write that records its tending", () => {
  test("a head whose machine keeps only a leftover record asks the machine where its child tends: the child's worktree moves off there, it no longer pushes that branch, and the leftover here is left too", async () => {
    const g = planted();
    const head = g.wear("fixer");
    await leftover(head);
    const child = await startedBy(head, g, "devbox");
    shows(g, 1, {});
    await child.call("pr.take", ONE);
    shows(g, 1, {});
    const left = await head.call("pr.leave", {
      ...ONE,
      why: "the person took it over",
    });
    expect([
      left.kind,
      g.record().ranOn.map((one) => [one.machine, one.call]),
      await standsOn(child),
      kindOf(await pushes(child, "robin/pr-1")),
      await leftHere(head),
    ]).toEqual([
      "done",
      [
        ["mac", "pr.checkBranch"],
        ["devbox", "pr.leaveFor"],
        ["devbox", "pr.offHere"],
        ["mac", "pr.checkBranch"],
      ],
      idOf(child),
      "denied",
      true,
    ]);
  });

  test("with the child's machine out of reach the leave says so and changes nothing here or there", async () => {
    const g = planted();
    const head = g.wear("fixer");
    await leftover(head);
    const child = await startedBy(head, g, "devbox");
    shows(g, 1, {});
    await child.call("pr.take", ONE);
    g.breakOnce("onMachine", 0);
    const left = await head.call("pr.leave", {
      ...ONE,
      why: "the person took it over",
    });
    expect([
      kindOf(left),
      why(left),
      await standsOn(child),
      await held(child),
      await leftHere(head),
    ]).toEqual([
      "unreachable",
      "o/r#1 is not left alone, and nothing here changed: from devbox, where its tender lives: the fake garden broke this once, as it was told to",
      "robin/pr-1",
      [heldOne],
      false,
    ]);
  });

  test("a store that refuses a write after the tending leaves a take done: the tending names its branch, and a leave puts the worktree back on its own", async () => {
    const g = plantedOf(refusingSecondWrite(keyOf(ONE)));
    const taker = fixer(g, ORIGIN);
    shows(g, 1, {});
    const took = await taker.call("pr.take", ONE);
    shows(g, 1, {});
    await taker.call("pr.leave", { ...ONE, why: "done with it" });
    expect([
      took.kind,
      await standsOn(taker),
      kindOf(await pushes(taker, "robin/pr-1")),
    ]).toEqual(["done", idOf(taker), "denied"]);
  });

  test("a leave of a tending whose branch was never kept still moves the worktree off when it stands on that pull request's branch", async () => {
    const g = planted();
    const taker = fixer(g, ORIGIN);
    shows(g, 1, {});
    await taker.call("pr.take", ONE);
    await taker.call("pr.plant", {
      key: keyOf(ONE),
      value: JSON.stringify({
        ...EMPTY,
        tending: {
          pull: ONE,
          garden: g.home,
          tendy: idOf(taker),
          was: null,
          left: null,
          fixers: null,
          branch: null,
        },
      }),
    });
    shows(g, 1, {});
    const left = await taker.call("pr.leave", { ...ONE, why: "done with it" });
    expect([
      left.kind,
      await standsOn(taker),
      kindOf(await pushes(taker, "robin/pr-1")),
    ]).toEqual(["done", idOf(taker), "denied"]);
  });

  test("when GitHub cannot be read and the move off is refused, a leave and a take say GitHub could not be read and to try again, never that commits are on no remote branch", async () => {
    const g = planted();
    const taker = fixer(g, ORIGIN);
    shows(g, 1, {});
    await taker.call("pr.take", ONE);
    g.worktreeChanged(idOf(taker));
    const left = await taker.call("pr.leave", { ...ONE, why: "done with it" });
    shows(g, 2, {});
    const took = await taker.call("pr.take", TWO);
    const words = [why(left), why(took)];
    expect([
      [kindOf(left), kindOf(took)],
      words.map(
        (one) =>
          one.startsWith(`o/r#1 is not left alone: ${UNREAD}`) ||
          one.startsWith(`o/r#2 is not taken: ${UNREAD}`),
      ),
      words.map((one) => one.endsWith(". Try again once GitHub answers")),
      words.map((one) => one.includes("no remote branch")),
      await held(taker),
    ]).toEqual([
      ["unreachable", "unreachable"],
      [true, true],
      [true, true],
      [false, false],
      [heldOne],
    ]);
  });
});

describe("a tended pull request's card rebases and squashes it in its tender's worktree", () => {
  test("both actions run as the tender and push only the result of the rewrite", async () => {
    const g = planted();
    const taker = fixer(g, ORIGIN);
    shows(g, 1, {});
    await taker.call("pr.take", ONE);
    let head = String(g.commitIn(idOf(taker)));
    for (const label of ["Rebase on main", "Squash commits"]) {
      shows(g, 1, { headRefOid: head });
      const result = doneOf(await g.pressWord(g.home, "#1", label, null));
      const last = g.record().pushes.at(-1);
      expect(last?.by).toEqual(taker.caller.who);
      expect(last?.push).toMatchObject({
        to: "refs/heads/robin/pr-1",
        lease: head,
        standing: { branch: "robin/pr-1", head: result.head },
      });
      head = String(result.head);
    }
    expect(g.record().rebases).toMatchObject([
      { by: taker.caller.who, base: "main" },
    ]);
    expect(g.record().squashes).toMatchObject([
      { by: taker.caller.who, base: "main", message: pull(1, 1).title },
    ]);
  });

  for (const [left, offered] of [
    [["branch.push"], []],
    [["branch.rebase", "branch.squash"], []],
    [["branch.squash", "pr.prepareRewrite"], ["Rebase on main"]],
  ] as const)
    test(`a role without ${left.join(" and ")} is offered ${offered.join() || "neither"}`, async () => {
      const g = plantedAs(fixerWithout(...left), keeping);
      await takenWithCommit(g);
      expect((await offeredTo(g)).map((one) => one.label)).toEqual([
        ...offered,
      ]);
    });

  test("a card with no tender whose worktree stands on the head offers neither", async () => {
    const g = planted();
    fixer(g, ORIGIN);
    shows(g, 1, {});
    const card = await g.wordDetail(g.home, "https://github.com/o/r/pull/1");
    expect((card?.actions ?? []).filter((one) => one.by !== null)).toEqual([]);
  });
});

const offeredTo = async (g: Garden, garden = g.home) => {
  shows(g, 1, {});
  const card = await g.wordDetail(garden, "#1");
  if (!card) throw new Error("No pull request card");
  return card.actions.filter((one) => one.by !== null);
};

const OWN_ROLE = fixerWithout("pr.prepareRewrite");
const REWRITE_ROLES = [
  ["with a switch", fixerRole],
  ["without a switch", OWN_ROLE],
] as const;

const takenWithCommit = async (g: Garden) => {
  const taker = fixer(g, ORIGIN);
  shows(g, 1, {});
  doneOf(await taker.call("pr.take", ONE));
  return { taker, at: g.commitIn(idOf(taker)) };
};

describe("a card press rewrites the selected branch at the confirmed head", () => {
  for (const label of ["Squash commits", "Rebase on main"]) {
    test(`${label} finds the right branch after the tender took another PR`, async () => {
      const g = planted();
      const { taker, at } = await takenWithCommit(g);
      await pushes(taker, "robin/pr-1");
      shows(g, 2, {});
      await taker.call("pr.take", TWO);
      expect(await standsOn(taker)).toBe("robin/pr-2");
      shows(g, 1, { headRefOid: at });
      const pressed = await g.pressWord(g.home, "#1", label, null);
      expect(pressed.kind).toBe("done");
      expect(await standsOn(taker)).toBe("robin/pr-1");
      expect(g.record().pushes.map((one) => String(one.push.to))).toEqual([
        "refs/heads/robin/pr-1",
        "refs/heads/robin/pr-1",
      ]);
    });
  }

  for (const [mode, role] of REWRITE_ROLES)
    for (const [first, next] of [
      ["Rebase on main", "Squash commits"],
      ["Squash commits", "Rebase on main"],
    ] as const) {
      test(`${next} queued behind ${first} ${mode} uses the head the first action pushed`, async () => {
        const slow = (name: string) =>
          allowing(name, "branch." + name, async () => {
            await sleep(g.clock, TOOL_DEADLINE_MS * 0.6, null);
            return { kind: "allow", words: null, reason: "Reviewed" };
          });
        const g: Garden = plantedAs(
          role,
          keeping,
          slow("rebase"),
          slow("squash"),
          slow("push"),
        );
        const { at } = await takenWithCommit(g);
        g.world.http.respondAlways(() => {
          const pushed = g.record().pushes.at(-1)?.push;
          const headRefOid =
            pushed && "standing" in pushed ? pushed.standing.head : at;
          return detailOf({ ...pull(1, 1), headRefOid }, { login: TEND });
        });
        const {
          answer: [one, two],
          waited,
        } = await drive(
          g,
          Promise.all([
            g.pressWord(g.home, "#1", first, null),
            g.pressWord(g.home, "#1", next, null),
          ]),
          100,
          TOOL_DEADLINE_MS * 3,
        );
        expect(waited).toBeGreaterThan(TOOL_DEADLINE_MS * 2);
        const firstHead = doneOf(one).head;
        expect(firstHead).not.toBe(at);
        expect(doneOf(two).head).not.toBe(firstHead);
        expect(g.record().pushes.map((one) => String(one.push.lease))).toEqual([
          at,
          String(firstHead),
        ]);
      });
    }

  test("two PRs sharing a worker queue one rewrite each while another worker can proceed", async () => {
    const gate = allowing("slow", "branch.rebase", async () => {
      await sleep(g.clock, TOOL_DEADLINE_MS / 2, null);
      return { kind: "allow", words: null, reason: "Reviewed" };
    });
    const g: Garden = plantedOf(keeping, gate);
    const { taker, at } = await takenWithCommit(g);
    doneOf(await pushes(taker, "robin/pr-1"));
    const other = fixer(g, ORIGIN);
    shows(g, 2, {});
    doneOf(await taker.call("pr.take", TWO));
    shows(g, 3, {});
    doneOf(await other.call("pr.take", { ...ONE, number: 3 }));
    livingGitHub(g.world, "t0ken", [
      { ...pull(1, 1), headRefOid: at },
      { ...pull(2, 1), headRefOid: g.commitIn(idOf(taker)) },
      { ...pull(3, 1), headRefOid: g.commitIn(idOf(other)) },
    ]);
    const squash = (n: number) =>
      g.pressWord(g.home, `#${n}`, "Squash commits", null);
    const {
      answer: [first, next, duplicate, separate],
    } = await drive(
      g,
      Promise.all([
        g.pressWord(g.home, "#2", "Rebase on main", null),
        squash(1),
        squash(1),
        squash(3),
      ]),
      100,
      TOOL_DEADLINE_MS,
    );
    expect([first, next, duplicate, separate].map(kindOf)).toEqual([
      "done",
      "done",
      "done",
      "done",
    ]);
    expect(duplicate).toEqual(next);
    expect(
      g
        .record()
        .pushes.slice(1)
        .map((one) => String(one.push.to)),
    ).toEqual([
      "refs/heads/robin/pr-3",
      "refs/heads/robin/pr-2",
      "refs/heads/robin/pr-1",
    ]);
  });

  test("the first read after a push can still show the old commit", async () => {
    const g = planted();
    const { at } = await takenWithCommit(g);
    let old = true;
    g.world.http.respondAlways(() => {
      const push = g.record().pushes.at(-1)?.push;
      const headRefOid =
        push && "standing" in push && !old ? push.standing.head : at;
      if (push) old = false;
      return detailOf({ ...pull(1, 1), headRefOid }, { login: TEND });
    });
    const {
      answer: [first, next],
    } = await drive(
      g,
      Promise.all([
        g.pressWord(g.home, "#1", "Rebase on main", null),
        g.pressWord(g.home, "#1", "Squash commits", null),
      ]),
      100,
      TOOL_DEADLINE_MS,
    );
    expect(next.kind).toBe("done");
    expect(String(g.record().pushes.at(-1)?.push.lease)).toBe(
      String(doneOf(first).head),
    );
  });

  for (const state of ["working", "waitingOnYou", "waits"] as const)
    test(`a Tendy in ${state} keeps its own checkout even when the branch is clean`, async () => {
      const g = planted();
      const { taker, at } = await takenWithCommit(g);
      await pushes(taker, "robin/pr-1");
      shows(g, 2, {});
      await taker.call("pr.take", TWO);
      if (state === "waitingOnYou") {
        await taker.ask({
          argument: { kind: "none" },
          key: "keep-work",
          holdsUp: "the work",
          context: "A turn is waiting.",
          questions: [
            {
              question: "Continue?",
              options: [
                {
                  label: "Continue",
                  consequence: "Resume the turn",
                  lean: true,
                  whole: null,
                },
              ],
              several: false,
            },
          ],
          wait: { kind: "blocks" },
          answerBy: new Date(g.clock.now() + 60_000).toISOString(),
        });
      } else {
        g.roster.put({
          ...getTendy(g.roster.roster(), idOf(taker))!,
          state:
            state === "working"
              ? { kind: state, verb: "reading", silentFor: null }
              : { kind: state, forStep: "its background work" },
        });
      }
      expect(getTendy(taker.roster(), idOf(taker))?.state.kind).toBe(state);
      shows(g, 1, { headRefOid: at });
      const answer = await g.pressWord(g.home, "#1", "Rebase on main", null);
      expect(answer.kind).toBe("refused");
      expect(await standsOn(taker)).toBe("robin/pr-2");
      expect(g.record().rebases).toEqual([]);
    });

  test("a tender already on its branch still pushes while a linked machine is silent", async () => {
    const g = planted();
    const { at } = await takenWithCommit(g);
    g.link("devbox", { kind: "hangs" });
    shows(g, 1, { headRefOid: at });
    const { answer } = await drive(
      g,
      g.pressWord(g.home, "#1", "Rebase on main", null),
      100,
      TOOL_DEADLINE_MS,
    );
    expect(answer.kind).toBe("done");
    expect(g.record().pushes).toHaveLength(1);
  });

  for (const [mode, role] of REWRITE_ROLES)
    test(`only identical presses ${mode} share the same push`, async () => {
      const g = plantedAs(role, keeping);
      const { at } = await takenWithCommit(g);
      shows(g, 1, { headRefOid: at });
      shows(g, 1, { headRefOid: at });
      shows(g, 1, { headRefOid: at, title: "Different squash message" });
      const press = () => g.pressWord(g.home, "#1", "Squash commits", null);
      const results = await Promise.all([press(), press(), press()]);
      expect(results.map(kindOf)).toEqual(["done", "done", "gone"]);
      expect(g.record().pushes).toHaveLength(1);
    });

  test("a refused push stops the queued rewrite after the first local rewrite", async () => {
    const hold = allowing("hold", "branch.push", () => ({
      kind: "refuse",
      reason: "Review the change first",
      stands: "until the person speaks",
    }));
    const g = plantedOf(keeping, hold);
    const { at } = await takenWithCommit(g);
    shows(g, 1, { headRefOid: at });
    shows(g, 1, { headRefOid: at });
    const [first, next] = await Promise.all([
      g.pressWord(g.home, "#1", "Rebase on main", null),
      g.pressWord(g.home, "#1", "Squash commits", null),
    ]);
    expect(why(first)).toContain("Review the change first");
    expect(kindOf(next)).toBe("gone");
    expect(g.record().rebases).toHaveLength(1);
    expect(g.record().squashes).toEqual([]);
    expect(g.record().pushes).toEqual([]);
  });

  for (const [mode, role] of REWRITE_ROLES)
    test(`a push from elsewhere cancels the queued squash ${mode}`, async () => {
      const g = plantedAs(role, keeping);
      const { at } = await takenWithCommit(g);
      g.world.http.respondAlways(() =>
        detailOf(
          {
            ...pull(1, 1),
            headRefOid: g.record().pushes.length ? head(1, 2) : at,
          },
          { login: TEND },
        ),
      );
      const results = await Promise.all([
        g.pressWord(g.home, "#1", "Rebase on main", null),
        g.pressWord(g.home, "#1", "Squash commits", null),
      ]);
      expect(results.map(kindOf)).toEqual(["done", "gone"]);
      expect(g.record().squashes).toEqual([]);
      expect(g.record().pushes).toHaveLength(1);
    });

  test("a dirty checkout keeps its branch and cancels the queued action", async () => {
    const g = planted();
    const taker = fixer(g, ORIGIN);
    shows(g, 1, {});
    shows(g, 2, {});
    await taker.call("pr.take", ONE);
    await taker.call("pr.take", TWO);
    g.worktreeChanged(idOf(taker));
    shows(g, 1, {});
    shows(g, 1, {});
    const results = await Promise.all([
      g.pressWord(g.home, "#1", "Squash commits", null),
      g.pressWord(g.home, "#1", "Rebase on main", null),
    ]);
    expect(results.map(kindOf)).toEqual(["invalid", "gone"]);
    expect(await standsOn(taker)).toBe("robin/pr-2");
    expect(g.record().pushes).toEqual([]);
  });

  test("a worktree that has not caught up with a commit on GitHub stands behind the card's head, so nothing is rewritten or pushed over it", async () => {
    const g = planted();
    const taker = fixer(g, ORIGIN);
    shows(g, 1, {});
    await taker.call("pr.take", ONE);
    shows(g, 1, { headRefOid: head(1, 2) });
    const pressed = await g.pressWord(g.home, "#1", "Rebase on main", null);
    expect([kindOf(pressed), g.record().rebases, g.record().pushes]).toEqual([
      "invalid",
      [],
      [],
    ]);
  });
});

describe("a card press guards the branch as well as the commit", () => {
  test("a switch never strands an unpushed commit on another branch, even when the card names that commit", async () => {
    const g = planted();
    const taker = fixer(g, ORIGIN);
    shows(g, 1, {});
    shows(g, 2, {});
    await taker.call("pr.take", ONE);
    await taker.call("pr.take", TWO);
    const at = g.commitIn(idOf(taker));
    shows(g, 1, { headRefOid: at });
    const pressed = await g.pressWord(g.home, "#1", "Squash commits", null);
    const { squashes, pushes } = g.record();
    expect([await standsOn(taker), kindOf(pressed), squashes, pushes]).toEqual([
      "robin/pr-2",
      "denied",
      [],
      [],
    ]);
  });
});

describe("the card uses the tools the worker holds", () => {
  for (const [role, condition] of [
    [fixerRole, "This switches to robin/pr-1 if needed."],
    [OWN_ROLE, "The worktree must already be on robin/pr-1."],
  ] as const)
    test(`both confirmations explain which commit follows a rewrite: ${condition}`, async () => {
      const g = plantedAs(role, keeping);
      await takenWithCommit(g);
      const offered = await offeredTo(g);
      expect(offered.map((one) => one.label)).toEqual([
        "Rebase on main",
        "Squash commits",
      ]);
      for (const one of offered) {
        expect(one.confirm).toContain(condition);
        const other = one.label === "Rebase on main" ? "Squash" : "Rebase";
        expect(one.confirm).toContain(
          `If ${other} is running on this PR, this waits and uses the commit ${other} pushes instead of ${head(1, 1).slice(0, 7)}.`,
        );
      }
    });

  for (const label of ["Rebase on main", "Squash commits"])
    test(`${label} pushes from the branch, and from another one refuses and moves nothing`, async () => {
      const g = plantedAs(OWN_ROLE, keeping);
      const { taker, at } = await takenWithCommit(g);
      shows(g, 1, { headRefOid: at });
      const pushed = doneOf(await g.pressWord(g.home, "#1", label, null));
      const pushes = g.record().pushes;
      expect(pushes.map((one) => one.push)).toMatchObject([
        { lease: at, standing: { branch: "robin/pr-1", head: pushed.head } },
      ]);
      shows(g, 2, {});
      await taker.call("pr.take", TWO);
      shows(g, 1, { headRefOid: String(pushed.head) });
      const refused = await g.pressWord(g.home, "#1", label, null);
      expect(kindOf(refused)).toBe("invalid");
      expect(why(refused)).toContain("robin/pr-2");
      expect(await standsOn(taker)).toBe("robin/pr-2");
      expect(g.record().pushes).toHaveLength(1);
    });

  for (const where of ["Home", "the worker"])
    test(`Home offers both rewrites when ${where} gives the role both toolkits`, async () => {
      const g = plantedAs({ ...fixerRole, tools: [] }, keeping);
      const taker = fixer(g, ORIGIN);
      const here = where === "Home" ? g.home : idOf(taker);
      doneOf(g.carry(here, "fixer", "pr"));
      doneOf(g.carry(here, "fixer", "branch"));
      shows(g, 1, {});
      doneOf(await taker.call("pr.take", ONE));
      const headRefOid = g.commitIn(idOf(taker));
      doneOf(await pushes(taker, "robin/pr-1"));
      shows(g, 2, {});
      doneOf(await taker.call("pr.take", TWO));
      expect((await offeredTo(g)).map((one) => one.label)).toEqual([
        "Rebase on main",
        "Squash commits",
      ]);
      shows(g, 1, { headRefOid });
      doneOf(await g.pressWord(g.home, "#1", "Rebase on main", null));
      expect(await standsOn(taker)).toBe("robin/pr-1");
    });

  test("a parent and child with the same role see rewrites only for the reach of the worker", async () => {
    const g = planted();
    const parent = g.wear("fixer");
    const child = await startedBy(parent, g, null);
    shows(g, 1, {});
    doneOf(await child.call("pr.take", ONE));
    const setReach = (worker: Tend, reach: "limited" | "all") =>
      g.roster.put({ ...getTendy(g.roster.roster(), idOf(worker))!, reach });
    setReach(parent, "limited");
    expect((await offeredTo(g, idOf(parent))).map((one) => one.label)).toEqual([
      "Rebase on main",
      "Squash commits",
    ]);
    setReach(parent, "all");
    setReach(child, "limited");
    expect(await offeredTo(g, idOf(parent))).toEqual([]);
  });

  const withHelper = (role: Role) => {
    const quiet = allowing("starter", "branch.none", () => ({
      kind: "allow",
      words: null,
      reason: "Reviewed",
    }));
    return plantedAs(role, keeping, {
      ...quiet,
      supervises: { ...quiet.supervises!, helpers: [role.id] },
    });
  };

  test("a role only a toolkit starts rewrites and pushes", async () => {
    const g = withHelper(OWN_ROLE);
    const { taker, at } = await takenWithCommit(g);
    expect(taker.startable().map((one) => String(one.role))).not.toContain(
      "fixer",
    );
    shows(g, 1, { headRefOid: at });
    doneOf(await g.pressWord(g.home, "#1", "Rebase on main", null));
    expect(g.record().pushes).toHaveLength(1);
  });

  test("a helper that lost push cannot start a rewrite or a switch from an open card", async () => {
    const g = withHelper(fixerRole);
    const { taker, at } = await takenWithCommit(g);
    doneOf(await pushes(taker, "robin/pr-1"));
    expect(await offeredTo(g)).toHaveLength(2);
    g.swap({ kind: "role", role: fixerWithout("branch.push") });
    shows(g, 1, { headRefOid: at });
    const here = await g.pressWord(g.home, "#1", "Rebase on main", null);
    expect(g.record().rebases).toEqual([]);
    expect(kindOf(here)).toBe("gone");
    shows(g, 2, {});
    doneOf(await taker.call("pr.take", TWO));
    shows(g, 1, { headRefOid: at });
    expect(
      kindOf(await g.pressWord(g.home, "#1", "Squash commits", null)),
    ).toBe("gone");
    expect(await standsOn(taker)).toBe("robin/pr-2");
    expect(await offeredTo(g)).toEqual([]);
  });

  test("a removed role offers neither rewrite", async () => {
    const g = planted();
    await takenWithCommit(g);
    g.unload("fixer");
    expect(await offeredTo(g)).toEqual([]);
  });
});

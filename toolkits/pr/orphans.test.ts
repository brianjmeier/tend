import { describe, expect, test } from "bun:test";
import {
  actsFor,
  defineRole,
  type Json,
  type Listener,
  type Tend,
  type TendyId,
  type Toolkit,
} from "tend";
import { garden, type Garden } from "tend/testing";

import { WATCH_LOOK_MS } from "./watch";
import { GARDENER } from "../../packages/protocol/src/index";
import github from "../github/index";
import {
  answer,
  detailOf,
  drive,
  GRAPHQL,
  pull,
  onGitHub,
  readsSent,
  status,
  TEND,
  type Answered,
  livingGitHub,
  startOf,
} from "../github/fixtures";
import { opening, scriptOpen } from "./fixtures";
import pr from "./index";
import {
  fixerBrief,
  ORPHAN_LOOK_MS,
  owesWords,
  unstartedWords,
} from "./orphans";

const ONE = { owner: "o", repo: "r", number: 1 };

const RED = {
  nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }],
};

const owing = (): Answered =>
  detailOf({ ...pull(1, 1), commits: RED }, { login: TEND });

const clean = (): Answered => detailOf(pull(1, 1), { login: TEND });

const merged = (): Answered =>
  detailOf({ ...pull(1, 1), state: "MERGED" }, { login: TEND });

const CI_OWED = owesWords(["CI fails at the head"], 0);

const CALLS = [...Object.keys(pr.tools).map((name) => `pr.${name}`)];

const plain = (id: string, carries: readonly string[]) =>
  defineRole({
    id,
    tools: id === GARDENER ? [] : CALLS,
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board: "board.garden",
    helpers: [],
    carries,
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

const plantedWith = (
  kit: Toolkit,
  headCarries: boolean,
  withFixer: boolean,
): Garden => {
  const roles = [
    plain(GARDENER, headCarries ? ["pr"] : []),
    plain("builder", []),
    ...(withFixer ? [plain("fixer", [])] : []),
  ];
  const g = garden({ toolkits: [github, kit], roles });
  onGitHub(g.world, "t0ken");
  return g;
};

const planted = (headCarries: boolean, withFixer: boolean): Garden =>
  plantedWith(pr, headCarries, withFixer);

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
  return tend.caller.who.tendy;
};

const openedBy = async (g: Garden, role: string): Promise<Tend> => {
  const tend = g.wear(role);
  scriptOpen(g, 1);
  const opened = await tend.call("pr.open", opening(1));
  if (opened.kind !== "done")
    throw new Error(`not opened: ${JSON.stringify(opened)}`);
  return tend;
};

const look = async (
  g: Garden,
  answers: readonly Answered[],
): Promise<readonly string[]> => {
  answers.forEach((one) => answer(g.world.http, one));
  const seen = (await g.advance(ORPHAN_LOOK_MS))
    .filter(
      (one) =>
        one.listener === "orphans" &&
        one.for.kind === "tendy" &&
        one.for.tendy === g.home,
    )
    .map((one) => one.seen);
  await g.acted();
  return seen;
};

const fixers = (
  g: Garden,
): readonly { readonly tendy: TendyId; readonly brief: string }[] =>
  g
    .record()
    .starts.filter((one) => one.role === "fixer")
    .map((one) => ({ tendy: one.tendy, brief: one.brief }));

const toHome = (g: Garden): readonly string[] =>
  g
    .record()
    .mails.filter((one) => one.to === g.home)
    .map((one) => one.body);

const tendedBy = async (g: Garden, tendy: TendyId): Promise<Json> => {
  const held = await g.tendOf(tendy).call("pr.tended", {});
  return held.kind === "done" ? (held.done.tended ?? null) : null;
};

const reads = (g: Garden): number => readsSent(g.world).length;

describe("the look for an open pull request nobody tends", () => {
  test("a pull request whose tender ended, and which owes something, gets one Fixer inside the garden, recorded as its tender, and the garden's conversation is not woken for it", async () => {
    const g = planted(true, true);
    await g.leave(idOf(await openedBy(g, "builder")), {
      kind: "tendy",
      tendy: g.home,
    });
    await look(g, [owing()]);
    const [fixer] = fixers(g);
    expect([
      fixers(g).map((one) => one.brief),
      g.roster.roster().entries.find((one) => one.id === fixer!.tendy)?.parent,
      await tendedBy(g, fixer!.tendy),
      toHome(g),
    ]).toEqual([
      [fixerBrief(ONE)],
      g.home,
      [{ ...ONE, link: "https://github.com/o/r/pull/1" }],
      [],
    ]);
  });

  test("no Fixer is started for a thread somebody resolved since an earlier look read it, though GitHub moved no date for that", async () => {
    const g = planted(true, true);
    const opener = await openedBy(g, "builder");
    const { change, meter } = livingGitHub(g.world, "t0ken", [
      { ...pull(1, 1), reviews: startOf([]) },
    ]);
    await g.advance(WATCH_LOOK_MS);
    await g.acted();
    await g.leave(idOf(opener), { kind: "tendy", tendy: g.home });
    change(1, { reviewThreads: startOf([]) }, "unseen");
    const read = meter.full.length;
    await g.advance(ORPHAN_LOOK_MS);
    await g.acted();
    expect([read, meter.full.length, fixers(g)]).toEqual([1, 2, []]);
  });

  test("a second look starts nothing and says nothing", async () => {
    const g = planted(true, true);
    await g.leave(idOf(await openedBy(g, "builder")), {
      kind: "tendy",
      tendy: g.home,
    });
    await look(g, [owing()]);
    await look(g, [owing()]);
    expect([fixers(g).length, toHome(g).length]).toEqual([1, 0]);
  });

  test("a pull request that owes nothing starts nothing, and is looked at again on the next look", async () => {
    const g = planted(true, true);
    await g.leave(idOf(await openedBy(g, "builder")), {
      kind: "tendy",
      tendy: g.home,
    });
    const before = reads(g);
    await look(g, [clean()]);
    await look(g, [owing()]);
    expect([reads(g) - before, fixers(g).length]).toEqual([2, 1]);
  });

  test("a live tender is left alone, and GitHub is not asked", async () => {
    const g = planted(true, true);
    await openedBy(g, "builder");
    const before = reads(g);
    expect([await look(g, [owing()]), reads(g) - before, fixers(g)]).toEqual([
      ["nothing"],
      0,
      [],
    ]);
  });

  test("a Fixer the look started that ends in turn is a new orphaning: one more Fixer, and no more", async () => {
    const g = planted(true, true);
    await g.leave(idOf(await openedBy(g, "builder")), {
      kind: "tendy",
      tendy: g.home,
    });
    await look(g, [owing()]);
    const first = fixers(g)[0]!.tendy;
    await g.leave(first, { kind: "tendy", tendy: g.home });
    await look(g, [owing()]);
    await look(g, [owing()]);
    const second = fixers(g)[1]?.tendy ?? null;
    expect([
      fixers(g).length,
      second === null ? null : await tendedBy(g, second),
    ]).toEqual([2, [{ ...ONE, link: "https://github.com/o/r/pull/1" }]]);
  });

  test("a pull request GitHub says is merged is dropped: no Fixer, and the next look asks nothing", async () => {
    const g = planted(true, true);
    await g.leave(idOf(await openedBy(g, "builder")), {
      kind: "tendy",
      tendy: g.home,
    });
    await look(g, [merged()]);
    const before = reads(g);
    expect([await look(g, [owing()]), reads(g) - before, fixers(g)]).toEqual([
      ["nothing"],
      0,
      [],
    ]);
  });

  test("a pull request GitHub cannot find is dropped the same way", async () => {
    const g = planted(true, true);
    await g.leave(idOf(await openedBy(g, "builder")), {
      kind: "tendy",
      tendy: g.home,
    });
    await look(g, [status(404, [], "")]);
    const before = reads(g);
    expect([await look(g, [owing()]), reads(g) - before]).toEqual([
      ["nothing"],
      0,
    ]);
  });

  test("a closed pull is dropped even if its old conversation has more pages", async () => {
    const g = planted(true, true);
    await g.leave(idOf(await openedBy(g, "builder")), {
      kind: "tendy",
      tendy: g.home,
    });
    const before = reads(g);
    const closed = detailOf(
      {
        ...pull(1, 1),
        state: "CLOSED",
        reviews: {
          pageInfo: { hasPreviousPage: true, startCursor: "earlier" },
          nodes: [],
        },
      },
      { login: TEND },
    );
    await look(g, [closed]);
    await look(g, []);
    expect(reads(g) - before).toBe(1);
    expect(fixers(g)).toEqual([]);
  });

  test("one stalled orphan yields to the next one on the following look", async () => {
    const g = planted(true, true);
    const builder = g.wear("builder");
    for (const number of [1, 2, 3])
      await builder.call("pr.take", { ...ONE, number });
    await g.leave(idOf(builder), { kind: "tendy", tendy: g.home });
    g.world.http.respondNever("POST", GRAPHQL);
    await drive(g, g.advance(ORPHAN_LOOK_MS), 500, 35_000);
    await g.acted();
    const numbers = () =>
      readsSent(g.world).map(
        (one) =>
          JSON.parse(new TextDecoder().decode(one.body)).variables.number,
      );
    expect(numbers()).toEqual([1]);
    expect(
      (await g.acted()).filter(
        (one) => one.listener === "orphans" && one.outcome.kind === "failed",
      ),
    ).toEqual([]);
    for (const number of [2, 3, 1])
      answer(g.world.http, detailOf(pull(number, 1), { login: TEND }));
    await g.advance(ORPHAN_LOOK_MS);
    await g.acted();
    expect(numbers()).toEqual([1, 2, 3, 1]);
  });

  test("a read of GitHub that fails is the look's failure, starts nothing, and the next look with GitHub reachable starts the one Fixer", async () => {
    const g = planted(true, true);
    await g.leave(idOf(await openedBy(g, "builder")), {
      kind: "tendy",
      tendy: g.home,
    });
    await look(g, [status(502, [], "")]);
    const outcomes = (await g.acted())
      .filter((one) => one.listener === "orphans")
      .map((one) => one.outcome);
    const startedOnFault = fixers(g).length;
    await look(g, [owing()]);
    expect([outcomes, startedOnFault, fixers(g).length]).toEqual([
      [
        {
          kind: "failed",
          refusal: {
            kind: { kind: "unreachable" },
            why: "https://github.com/o/r/pull/1 could not be read: GitHub answered HTTP 502",
          },
        },
      ],
      0,
      1,
    ]);
  });

  test("a Fixer that cannot be started: the garden's conversation says once why, and no later look says it again", async () => {
    const g = planted(true, false);
    await g.leave(idOf(await openedBy(g, "builder")), {
      kind: "tendy",
      tendy: g.home,
    });
    await look(g, [owing()]);
    await look(g, [owing()]);
    expect([fixers(g), toHome(g)]).toEqual([
      [],
      [
        unstartedWords(
          ONE,
          CI_OWED,
          "no role is called fixer: you can start these roles:\n- builder\n- gardener",
        ),
      ],
    ]);
  });

  test("a pull request opened by the person is tended by nobody from the start: one Fixer, and no more on later looks", async () => {
    const g = planted(true, true);
    scriptOpen(g, 1);
    await g.press(g.home).call("pr.open", opening(1));
    await look(g, [owing()]);
    await look(g, [owing()]);
    const first = fixers(g)[0]?.tendy ?? null;
    expect([
      fixers(g).length,
      first === null ? null : await tendedBy(g, first),
    ]).toEqual([1, [{ ...ONE, link: "https://github.com/o/r/pull/1" }]]);
  });

  test("a pull request opened outside pr is not known, and nothing asks GitHub about it", async () => {
    const g = planted(true, true);
    g.wear("builder");
    expect([await look(g, [owing()]), reads(g), fixers(g)]).toEqual([
      ["nothing"],
      0,
      [],
    ]);
  });

  test("a garden whose own Tendy tends no pr has no look", async () => {
    const g = planted(false, true);
    await g.leave(idOf(await openedBy(g, "builder")), {
      kind: "tendy",
      tendy: g.home,
    });
    const before = reads(g);
    expect([await look(g, [owing()]), reads(g) - before, fixers(g)]).toEqual([
      [],
      0,
      [],
    ]);
  });

  test("with listeners off in the garden the look does not run", async () => {
    const g = planted(true, true);
    await g.leave(idOf(await openedBy(g, "builder")), {
      kind: "tendy",
      tendy: g.home,
    });
    g.setListeners(g.home, "off");
    const before = reads(g);
    await look(g, [owing()]);
    expect([reads(g) - before, fixers(g)]).toEqual([0, []]);
  });
});

describe("a take that lands between the look's read of GitHub and its start of a Fixer", () => {
  test("the Fixer the look started is ended, naming who took the pull request, and the taker tends it alone", async () => {
    const taker: { tend: Tend | null } = { tend: null };
    const racing: Toolkit = {
      ...pr,
      listens: pr.listens.map((one): Listener => {
        if (one.id !== "orphans") return one;
        return {
          ...one,
          then: async (tend, seen) => {
            if (taker.tend !== null) await taker.tend.call("pr.take", ONE);
            return one.then(tend, seen);
          },
        };
      }),
    };
    const g = plantedWith(racing, true, true);
    await g.leave(idOf(await openedBy(g, "builder")), {
      kind: "tendy",
      tendy: g.home,
    });
    const takes = g.wear("builder");
    taker.tend = takes;
    await look(g, [owing()]);
    const fixer = fixers(g)[0]?.tendy ?? null;
    const takerName =
      g.roster.roster().entries.find((one) => one.id === idOf(takes))?.name ??
      "";
    expect([
      fixers(g).length,
      g.roster.roster().entries.some((one) => one.id === fixer),
      g.record().ends.find((one) => one.tendy === fixer)?.why ?? null,
      await tendedBy(g, idOf(takes)),
    ]).toEqual([
      1,
      false,
      `${takerName} took https://github.com/o/r/pull/1 before you started`,
      [{ ...ONE, link: "https://github.com/o/r/pull/1" }],
    ]);
  });
});

describe("a Fixer started for a pull request that ends before its tending is kept", () => {
  test("its start hands it back on the next look, which records it as the tender though it has ended; the look after counts its end as an orphaning and starts one more, and no more", async () => {
    const g = planted(true, true);
    await g.leave(idOf(await openedBy(g, "builder")), {
      kind: "tendy",
      tendy: g.home,
    });
    g.breakOnce({ keep: "pr" }, 0);
    await look(g, [owing()]);
    const first = fixers(g)[0]?.tendy ?? null;
    const unkept = first === null ? null : await tendedBy(g, first);
    if (first !== null) await g.leave(first, { kind: "tendy", tendy: g.home });
    const counted: number[] = [];
    for (const _ of [1, 2, 3]) {
      await look(g, [owing()]);
      counted.push(fixers(g).length);
    }
    const last = fixers(g)[1]?.tendy ?? null;
    expect([
      unkept,
      counted,
      last === null ? null : await tendedBy(g, last),
    ]).toEqual([
      [],
      [1, 2, 2],
      [{ ...ONE, link: "https://github.com/o/r/pull/1" }],
    ]);
  });
});

describe("takes one Tendy makes at once", () => {
  const TWO = { owner: "o", repo: "r", number: 2 };

  test("a Tendy that takes two pull requests at once tends both, one of them the person opened: no look starts a Fixer for either", async () => {
    const g = planted(true, true);
    scriptOpen(g, 1);
    await g.press(g.home).call("pr.open", opening(1));
    const taker = g.wear("builder");
    const answers = await Promise.all([
      taker.call("pr.take", TWO),
      taker.call("pr.take", ONE),
    ]);
    await look(g, [owing()]);
    expect([answers.map((one) => one.kind), fixers(g).length]).toEqual([
      ["done", "done"],
      0,
    ]);
  });

  test("a take that loses over a dead tender's orphaning, its move refused on a worktree with changes, leaves the orphan's tending as it was: the Fixer starts in home", async () => {
    const g = planted(true, true);
    await g.leave(idOf(await openedBy(g, "builder")), {
      kind: "tendy",
      tendy: g.home,
    });
    const lead = g.wear("builder");
    const started = await lead.start({
      role: "builder",
      parent: actsFor(lead.caller),
      name: null,
      brief: "Take a pull request.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const innerId = (
      started.kind === "done" ? started.done.started : ""
    ) as TendyId;
    g.worktree(innerId, "git@github.com:o/r.git");
    g.worktreeChanged(innerId);
    answer(g.world.http, clean());
    const taken = await g.tendOf(innerId).call("pr.take", ONE);
    await look(g, [owing()]);
    const fixer = fixers(g)[0]?.tendy ?? null;
    expect([
      taken.kind,
      await tendedBy(g, innerId),
      fixers(g).length,
      g.roster.roster().entries.find((one) => one.id === fixer)?.parent,
    ]).toEqual(["refused", [], 1, g.home]);
  });
});

describe("a Tendy that tends several pull requests ends", () => {
  test("each pull request it tended that owes something gets its own Fixer, and each Fixer tends the one it was started for", async () => {
    const g = planted(true, true);
    const builder = await openedBy(g, "builder");
    const TWO = { owner: "o", repo: "r", number: 2 };
    await builder.call("pr.take", TWO);
    await g.leave(idOf(builder), { kind: "tendy", tendy: g.home });
    await look(g, [
      owing(),
      detailOf({ ...pull(2, 1), commits: RED }, { login: TEND }),
    ]);
    const started = fixers(g);
    const holds = await Promise.all(
      started.map((one) => tendedBy(g, one.tendy)),
    );
    expect([started.map((one) => one.brief), holds]).toEqual([
      [fixerBrief(ONE), fixerBrief(TWO)],
      [
        [{ ...ONE, link: "https://github.com/o/r/pull/1" }],
        [{ ...TWO, link: "https://github.com/o/r/pull/2" }],
      ],
    ]);
  });
});

describe("a Fixer the look started tends the pull request it was started for", () => {
  test("pr.tended says what tending a pull request means and names no tool, so it is true for every role that picks it", () => {
    expect([
      pr.tools.tended.says,
      /pr\.[a-z]/i.test(pr.tools.tended.says),
    ]).toEqual([
      "The pull requests you tend, any number of them, and in worktreeOn the one your worktree stands on: what each owes is told to you, and nobody else may take it while you live.",
      false,
    ]);
  });

  test("it tends the pull request it was started for, and takes another beside it", async () => {
    const g = planted(true, true);
    await g.leave(idOf(await openedBy(g, "builder")), {
      kind: "tendy",
      tendy: g.home,
    });
    await look(g, [owing()]);
    const fixer = g.tendOf(fixers(g)[0]!.tendy);
    const took = await fixer.call("pr.take", {
      owner: "o",
      repo: "r",
      number: 2,
    });
    expect([took.kind, await tendedBy(g, fixers(g)[0]!.tendy)]).toEqual([
      "done",
      [
        { ...ONE, link: "https://github.com/o/r/pull/1" },
        {
          owner: "o",
          repo: "r",
          number: 2,
          link: "https://github.com/o/r/pull/2",
        },
      ],
    ]);
  });
});

describe("what the look says", () => {
  test("one debt is named; several are counted and the first named; only findings waiting to be read are counted", () => {
    expect([
      owesWords(["CI fails at the head"], 0),
      owesWords(["CI fails at the head", "it conflicts with main"], 2),
      owesWords([], 1),
      owesWords([], 3),
    ]).toEqual([
      "it owes this: CI fails at the head",
      "it owes 2 things, first: CI fails at the head",
      "one finding waits to be read",
      "3 findings wait to be read",
    ]);
  });
});

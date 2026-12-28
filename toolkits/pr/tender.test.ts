import { actsFor } from "../../packages/tend/src/ports";
import { describe, expect, test } from "bun:test";
import { defineRole, type Json, type Tend, type TendyId } from "tend";
import { garden, type Garden } from "tend/testing";

import github from "../github/index";
import {
  answer,
  detail,
  head,
  detailOf,
  kindOf,
  pull,
  onGitHub,
  TEND,
  why,
} from "../github/fixtures";
import {
  call,
  doneOf,
  keeping,
  plantAccepted,
  ONE,
  opening,
  planted,
  scriptOpen,
} from "./fixtures";
import { keyOf } from "./record";
import { allTended, startTending } from "./tender";
import { WATCH_LOOK_MS } from "./watch";

const LINK = "https://github.com/o/r/pull/1";

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
  return tend.caller.who.tendy;
};

const nameOf = (tend: Tend): string =>
  tend.roster().entries.find((entry) => entry.id === idOf(tend))?.name ?? "";

const held = async (tend: Tend): Promise<Json> =>
  doneOf(await call(tend, "pr.tended", {})).tended ?? null;

const one = (n: number) => ({
  owner: "o",
  repo: "r",
  number: n,
  link: `https://github.com/o/r/pull/${n}`,
});

const opened = async (g: Garden, tend: Tend, n: number): Promise<void> => {
  scriptOpen(g, n);
  doneOf(await call(tend, "pr.open", opening(n)));
};

const keptKeys = async (g: Garden): Promise<readonly string[]> =>
  (await g.keys("pr")).filter((key) => key.startsWith("pr:"));

describe("who tends a pull request: a record pr keeps, never words a Tendy wrote", () => {
  test("a Tendy that opens a pull request tends it, with no result left", async () => {
    const g = planted("t0ken");
    const builder = g.wear("fixer");
    await opened(g, builder, 1);
    expect([
      await held(builder),
      builder.roster().entries.find((entry) => entry.id === idOf(builder))
        ?.result ?? null,
    ]).toEqual([[one(1)], null]);
  });

  test("a Tendy that opens two tends both", async () => {
    const g = planted("t0ken");
    const builder = g.wear("fixer");
    await opened(g, builder, 1);
    await opened(g, builder, 2);
    expect(await held(builder)).toEqual([one(1), one(2)]);
  });

  test("a Tendy that only mentions a link in its result tends nothing", async () => {
    const g = planted("t0ken");
    await held(g.wear("reviewer"));
    const mentions = g.wear("fixer");
    await mentions.leaveResult("done", `Looked at ${LINK}: the lid stays on.`);
    expect(await held(mentions)).toEqual([]);
  });

  test("pr.take tends a pull request the Tendy did not open, and asks nothing of GitHub", async () => {
    const g = planted(null);
    const fixer = g.wear("fixer");
    expect(doneOf(await call(fixer, "pr.take", ONE))).toMatchObject({
      tends: LINK,
    });
    expect([await held(fixer), g.world.http.sent()]).toEqual([[one(1)], []]);
  });

  test("a second take of a tended pull request is refused, naming the tender by its name", async () => {
    const g = planted(null);
    const first = g.wear("fixer");
    const second = g.wear("reviewer");
    await call(first, "pr.take", ONE);
    const refused = await call(second, "pr.take", ONE);
    expect([kindOf(refused), why(refused)]).toEqual([
      "denied",
      `${nameOf(first)} tends o/r#1: a pull request has one tender while it lives`,
    ]);
    expect([await held(first), await held(second)]).toEqual([[one(1)], []]);
  });

  test("a take of a pull request another opened is refused the same way", async () => {
    const g = planted("t0ken");
    const builder = g.wear("fixer");
    await opened(g, builder, 1);
    const refused = await call(g.wear("reviewer"), "pr.take", ONE);
    expect(why(refused)).toBe(
      `${nameOf(builder)} tends o/r#1: a pull request has one tender while it lives`,
    );
  });

  test("taking again what the Tendy tends keeps it", async () => {
    const g = planted(null);
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    expect([
      doneOf(await call(fixer, "pr.take", ONE)),
      await held(fixer),
    ]).toMatchObject([{ tends: LINK }, [one(1)]]);
  });

  test("only a Tendy tends: the person's take of one that is not left alone is refused and keeps nothing", async () => {
    const g = planted(null);
    const refused = await g.press(g.home).call("pr.take", ONE);
    expect([kindOf(refused), why(refused), await keptKeys(g)]).toEqual([
      "invalid",
      "only a Tendy tends a pull request, and the person called pr.take: the person's take picks up only a pull request left alone, and o/r#1 is not",
      [],
    ]);
  });

  test("an ended tender's pull request reads as tended by nobody: another takes it", async () => {
    const g = planted(null);
    const first = g.wear("fixer");
    await call(first, "pr.take", ONE);
    await g.leave(idOf(first), { kind: "tendy", tendy: g.home });
    const second = g.wear("reviewer");
    expect(doneOf(await call(second, "pr.take", ONE))).toMatchObject({
      tends: LINK,
    });
    expect(await held(second)).toEqual([one(1)]);
  });

  test("an ended tender leaves the pull request known to pr, tended by nobody, with nothing sent to GitHub", async () => {
    const g = planted(null);
    const first = g.wear("fixer");
    await call(first, "pr.take", ONE);
    await g.leave(idOf(first), { kind: "tendy", tendy: g.home });
    expect([
      await keptKeys(g),
      await held(g.wear("reviewer")),
      g.world.http.sent(),
    ]).toEqual([[keyOf(ONE)], [], []]);
  });

  test("pr.tender answers who tends one pull request and its link: the Tendy that took it, and nobody once it ended or for one nobody took, asking nothing of GitHub", async () => {
    const g = planted(null);
    const first = g.wear("fixer");
    const asker = g.wear("reviewer");
    const before = doneOf(await call(asker, "pr.tender", ONE));
    await call(first, "pr.take", ONE);
    const tended = doneOf(await call(asker, "pr.tender", ONE));
    await g.leave(idOf(first), { kind: "tendy", tendy: g.home });
    const after = doneOf(await call(asker, "pr.tender", ONE));
    expect([before, tended, after, g.world.http.sent()]).toEqual([
      { tender: null, link: LINK, asks: false },
      { tender: idOf(first), link: LINK, asks: false },
      { tender: null, link: LINK, asks: false },
      [],
    ]);
  });

  test("a tender gone from the roster with its record still there reads as nobody", async () => {
    const g = planted(null);
    const first = g.wear("fixer");
    await call(first, "pr.take", ONE);
    g.roster.remove(idOf(first));
    expect(
      doneOf(await call(g.wear("reviewer"), "pr.take", ONE)),
    ).toMatchObject({
      tends: LINK,
    });
  });
});

describe("listing all tended pull requests", () => {
  const listing = async (tend: Tend) => {
    let reads = 0;
    const roster = () => {
      reads += 1;
      return tend.roster();
    };
    const pulls = await allTended({ ...tend, roster });
    return { pulls, reads };
  };

  test("with no pull requests the roster is never read", async () => {
    const fixer = planted(null).wear("fixer");
    expect(await listing(fixer)).toEqual({ pulls: [], reads: 0 });
  });

  test("one fresh roster determines who still tends, in roster order then record key order", async () => {
    const g = planted(null);
    const fixer = g.wear("fixer");
    const first = idOf(fixer);
    const second = idOf(g.wear("reviewer"));
    const keep = (number: number, by: TendyId | null) =>
      startTending(fixer, { ...ONE, number }, g.home, by, "topic");
    await keep(2, first);
    await keep(1, second);
    await keep(10, first);
    await keep(3, null);

    const firstPulls = [
      { tendy: first, tended: one(10) },
      { tendy: first, tended: one(2) },
    ];
    expect(await listing(fixer)).toEqual({
      pulls: [...firstPulls, { tendy: second, tended: one(1) }],
      reads: 1,
    });
    g.roster.remove(second);
    expect(await listing(fixer)).toEqual({ pulls: firstPulls, reads: 1 });
  });
});

describe("a pull request is tended only through pr's records, never by the words of a result", () => {
  test("a Tendy whose result's words hold a link tends nothing, and another Tendy takes that pull request", async () => {
    const g = planted(null);
    const old = g.wear("fixer");
    await old.leaveResult("fixed", `${LINK} at abc1234.`);
    expect([
      await held(old),
      doneOf(await call(g.wear("reviewer"), "pr.take", ONE)),
    ]).toMatchObject([[], { tends: LINK }]);
  });
});

describe("a Tendy takes any number of pull requests, each with one tender", () => {
  const TWO = { owner: "o", repo: "r", number: 2 };

  test("a Tendy that tends a pull request it took takes a second and tends both", async () => {
    const g = planted(null);
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    expect([
      doneOf(await call(fixer, "pr.take", TWO)),
      await held(fixer),
    ]).toMatchObject([
      { tends: "https://github.com/o/r/pull/2" },
      [one(1), one(2)],
    ]);
  });

  test("a Tendy that takes five pull requests at once tends all five, and another Tendy is refused each", async () => {
    const g = planted(null);
    const fixer = g.wear("fixer");
    const answers = await Promise.all(
      [2, 3, 4, 5, 6].map((number) =>
        call(fixer, "pr.take", { owner: "o", repo: "r", number }),
      ),
    );
    const other = await call(g.wear("reviewer"), "pr.take", {
      owner: "o",
      repo: "r",
      number: 3,
    });
    expect([answers.map(kindOf), await held(fixer), kindOf(other)]).toEqual([
      ["done", "done", "done", "done", "done"],
      [2, 3, 4, 5, 6].map(one),
      "denied",
    ]);
  });

  test("a Tendy ended and restored takes the one it took again, and others too", async () => {
    const g = planted(null);
    const fixer = g.wear("fixer");
    await call(fixer, "pr.take", ONE);
    const entry = g.roster
      .roster()
      .entries.find((one) => one.id === idOf(fixer));
    if (entry === undefined) throw new Error("the fixer is not on the roster");
    await g.leave(entry.id, { kind: "tendy", tendy: g.home });
    g.roster.put(entry);
    const restored = g.tendOf(entry.id);
    expect([
      doneOf(await call(restored, "pr.take", TWO)),
      doneOf(await call(restored, "pr.take", ONE)),
    ]).toMatchObject([
      { tends: "https://github.com/o/r/pull/2" },
      { tends: LINK },
    ]);
  });

  test("a restored Tendy refused the one it took, because another took it meanwhile, still takes another", async () => {
    const g = planted(null);
    const first = g.wear("fixer");
    await call(first, "pr.take", ONE);
    const entry = g.roster
      .roster()
      .entries.find((one) => one.id === idOf(first));
    if (entry === undefined) throw new Error("the fixer is not on the roster");
    await g.leave(entry.id, { kind: "tendy", tendy: g.home });
    const other = g.wear("fixer");
    await call(other, "pr.take", ONE);
    g.roster.put(entry);
    const restored = g.tendOf(entry.id);
    const again = await call(restored, "pr.take", ONE);
    const another = await call(restored, "pr.take", TWO);
    expect([kindOf(again), kindOf(another)]).toEqual(["denied", "done"]);
  });

  test("a Tendy that opened two pull requests takes two more and tends all four", async () => {
    const g = planted("t0ken");
    const builder = g.wear("fixer");
    await opened(g, builder, 1);
    await opened(g, builder, 2);
    const first = await call(builder, "pr.take", {
      owner: "o",
      repo: "r",
      number: 3,
    });
    const second = await call(builder, "pr.take", {
      owner: "o",
      repo: "r",
      number: 4,
    });
    expect([kindOf(first), kindOf(second), await held(builder)]).toEqual([
      "done",
      "done",
      [one(1), one(2), one(3), one(4)],
    ]);
  });
});

describe("a garden that ends lets go of the pull requests opened in it", () => {
  test("its Tendy that opened one ends, then the garden's own Tendy ends: pr keeps nothing for it, and another Tendy takes it", async () => {
    const g = planted("t0ken");
    const lead = g.wear("fixer");
    const started = await lead.start({
      role: "fixer",
      parent: actsFor(lead.caller),
      name: null,
      brief: "Fix the kettle.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const inner = g.tendOf(
      (started.kind === "done" ? started.done.started : "") as TendyId,
    );
    await opened(g, inner, 1);
    await g.leave(idOf(inner), { kind: "tendy", tendy: g.home });
    const before = await keptKeys(g);
    await g.leave(idOf(lead), { kind: "tendy", tendy: g.home });
    expect([
      before,
      await keptKeys(g),
      doneOf(await call(g.wear("reviewer"), "pr.take", ONE)),
    ]).toMatchObject([[keyOf(ONE)], [], { tends: LINK }]);
  });
});

describe("waits written for the tender go only to the tender, in pr.view and pr.owes alike", () => {
  const thens = async (g: Garden, tend: Tend, read: string): Promise<Json> => {
    answer(g.world.http, detail(1, 2));
    return (
      doneOf(
        await call(
          tend,
          read,
          read === "pr.view" ? { ...ONE, reading: "whole" } : ONE,
        ),
      ).waits as readonly {
        readonly who: string;
        readonly then: string | null;
      }[]
    ).map((one) => [one.who, one.then]);
  };

  test("the tender reads its own waits, and a Tendy that does not tend it, such as its Reviewer, reads none of them", async () => {
    const g = planted("t0ken");
    await plantAccepted(g, head(1, 2), "robin/pr-1");
    const holder = g.wear("fixer");
    await call(holder, "pr.take", ONE);
    const reviewer = g.wear("reviewer");
    expect([
      await thens(g, holder, "pr.view"),
      await thens(g, reviewer, "pr.view"),
      await thens(g, holder, "pr.owes"),
      await thens(g, reviewer, "pr.owes"),
    ]).toEqual([
      [["you", "Tend can land the verified change."]],
      [],
      [["you", "Tend can land the verified change."]],
      [],
    ]);
  });
});

describe("whether a tended pull request comes from a fork", () => {
  const peeking = defineRole({
    id: "fixer",
    tools: Object.keys(keeping.tools).map((name) => `pr.${name}`),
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
  });

  const forkOf = async (fixer: Tend): Promise<Json> =>
    (
      (doneOf(await fixer.call("pr.peek", { key: keyOf(ONE) })).value as {
        readonly tending: { readonly fork: Json };
      }) ?? null
    ).tending.fork;

  test.each([true, false])(
    "is not known when it is taken, and its watch keeps what GitHub shows: from a fork %p",
    async (fork) => {
      const g = garden({ toolkits: [github, keeping], roles: [peeking] });
      onGitHub(g.world, "t0ken");
      const fixer = g.wear("fixer");
      doneOf(await fixer.call("pr.take", ONE));
      const taken = await forkOf(fixer);
      answer(
        g.world.http,
        detailOf({ ...pull(1, 1), isCrossRepository: fork }, { login: TEND }),
      );
      await g.advance(WATCH_LOOK_MS);
      await g.acted();
      expect([taken, await forkOf(fixer)]).toEqual([null, fork]);
    },
  );
});

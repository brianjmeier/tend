import { describe, expect, test } from "bun:test";
import {
  actsFor,
  defineRole,
  type Answer,
  type Hand,
  type Json,
  type Tend,
  type TendyId,
} from "tend";
import { garden, type Garden } from "tend/testing";

import { GARDENER, RegionId } from "../../packages/protocol/src/index";
import github from "../github/index";
import {
  answer,
  type Answered,
  detailOf,
  pull,
  signedIn,
  TEND,
} from "../github/fixtures";
import { opening, scriptOpen } from "./fixtures";
import pr from "./index";
import { PIPELINE, pipelineOf } from "./pipeline";
import {
  LEAVE_SAYS,
  atBoundWords,
  byHeadWords,
  byTenderWords,
  byPersonWords,
  FIXERS_IN_A_ROW,
  leftByYouWords,
  LEFT_TITLE,
  leftLine,
  OWES_NOTHING,
  pickedUpWords,
  PICK_UP,
  toldTenderWords,
  untendedLeftWords,
} from "./left";
import { ORPHAN_LOOK_MS, owesWords } from "./orphans";

const ONE = { owner: "o", repo: "r", number: 1 };

const LINK = "https://github.com/o/r/pull/1";

const RED = {
  nodes: [{ commit: { statusCheckRollup: { state: "FAILURE" } } }],
};

const owingAt = (version: number): Answered =>
  detailOf({ ...pull(1, version), commits: RED }, { login: TEND });

const owing = (): Answered => owingAt(1);

const clean = (): Answered => detailOf(pull(1, 1), { login: TEND });

const CI_OWED = owesWords(["CI fails at the head"], 0);

const CALLS = Object.keys(pr.tools).map((name) => `pr.${name}`);

const role = (id: string, board: string) =>
  defineRole({
    id,
    tools: CALLS,
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board,
    helpers: [],
    carries: id === GARDENER ? ["pr"] : [],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

const planted = (): Garden => {
  const g = garden({
    toolkits: [github, pr],
    roles: [
      role(GARDENER, "board.garden"),
      role("builder", "board.garden"),
      role("fixer", "pr.pull-request"),
    ],
  });
  signedIn(g.world.processes, "t0ken");
  return g;
};

const PERSON: Hand = { kind: "person" };

const headOf = (g: Garden): Hand => ({ kind: "tendy", tendy: g.home });

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
  return tend.caller.who.tendy;
};

const nameOf = (g: Garden, tendy: TendyId): string =>
  g.roster.roster().entries.find((one) => one.id === tendy)?.name ?? tendy;

const openedBy = async (g: Garden, tend: Tend): Promise<TendyId> => {
  scriptOpen(g, 1);
  const opened = await tend.call("pr.open", opening(1));
  if (opened.kind !== "done")
    throw new Error(`not opened: ${JSON.stringify(opened)}`);
  return idOf(tend);
};

const look = async (g: Garden, answers: readonly Answered[]): Promise<void> => {
  answers.forEach((one) => answer(g.world.http, one));
  await g.advance(ORPHAN_LOOK_MS);
  await g.acted();
};

const fixers = (g: Garden): readonly TendyId[] =>
  g
    .record()
    .starts.filter((one) => one.role === "fixer")
    .map((one) => one.tendy);

const lastFixer = (g: Garden): TendyId => {
  const last = fixers(g).at(-1);
  if (last === undefined) throw new Error("no Fixer was started");
  return last;
};

const held = async (g: Garden, tendy: TendyId): Promise<Json> => {
  const answered = await g.tendOf(tendy).call("pr.tended", {});
  return answered.kind === "done" ? (answered.done.tended ?? null) : null;
};

const listed = async (g: Garden): Promise<Json> => {
  await g.advance(60_000);
  return g.published(`pr.${PIPELINE}`);
};

const whyOf = (answered: Answer): string =>
  answered.kind === "refused"
    ? answered.refusal.why
    : `not refused: ${JSON.stringify(answered)}`;

const endedByPerson = async (g: Garden): Promise<string> => {
  const builder = await openedBy(g, g.wear("builder"));
  const name = nameOf(g, builder);
  await g.leave(builder, PERSON);
  return name;
};

describe("the person's own end of its tender leaves a pull request alone", () => {
  test("no look starts a Fixer for it, this look or later ones, though it owes something", async () => {
    const g = planted();
    await endedByPerson(g);
    await look(g, [owing()]);
    await look(g, [owing()]);
    expect(fixers(g)).toEqual([]);
  });

  test("a head's routine end of its tender still gets one Fixer", async () => {
    const g = planted();
    await g.leave(await openedBy(g, g.wear("builder")), headOf(g));
    await look(g, [owing()]);
    expect(fixers(g)).toHaveLength(1);
  });

  test("it is listed as left alone with a press that picks it up, and what it owes is said once, at the first look, and not again", async () => {
    const g = planted();
    const name = await endedByPerson(g);
    const before = await listed(g);
    await look(g, [owing()]);
    const said = await listed(g);
    await look(g, [clean()]);
    expect([before, said, await listed(g)]).toEqual([
      pipelineOf([leftLine(ONE, byPersonWords(name), null, LEFT_TITLE)], []),
      pipelineOf([leftLine(ONE, byPersonWords(name), CI_OWED, LEFT_TITLE)], []),
      pipelineOf([leftLine(ONE, byPersonWords(name), CI_OWED, LEFT_TITLE)], []),
    ]);
  });

  test("one that owes nothing when it is first looked at says so", async () => {
    const g = planted();
    const name = await endedByPerson(g);
    await look(g, [clean()]);
    expect(await listed(g)).toEqual(
      pipelineOf(
        [leftLine(ONE, byPersonWords(name), OWES_NOTHING, LEFT_TITLE)],
        [],
      ),
    );
  });

  test("one GitHub says is merged is taken off the list", async () => {
    const g = planted();
    await endedByPerson(g);
    await look(g, [
      detailOf({ ...pull(1, 1), state: "MERGED" }, { login: TEND }),
    ]);
    expect(await listed(g)).toEqual(pipelineOf([], []));
  });
});

describe("pr.take picks a left pull request up again", () => {
  test("the person's press on its line makes it tended by nobody, and the next look that finds it owing starts one Fixer", async () => {
    const g = planted();
    await endedByPerson(g);
    const board = idOf(g.wear("fixer"));
    await listed(g);
    const pressed = await g.pressOn(board, {
      region: RegionId.spelled(PIPELINE),
      at: 0,
      label: PICK_UP,
      tool: "pr.take",
      input: ONE,
    });
    const after = await listed(g);
    await look(g, [owing()]);
    expect([
      pressed.kind === "done" ? pressed.done : pressed,
      after,
      fixers(g).length,
    ]).toEqual([{ pickedUp: pickedUpWords(ONE) }, pipelineOf([], []), 1]);
  });

  test("a Tendy's take tends it as taking does, and it is no longer left", async () => {
    const g = planted();
    await endedByPerson(g);
    const taker = g.wear("fixer");
    const took = await taker.call("pr.take", ONE);
    expect([
      took.kind === "done" ? took.done : took,
      await held(g, idOf(taker)),
      await listed(g),
    ]).toMatchObject([
      { tends: LINK },
      [{ ...ONE, link: LINK }],
      pipelineOf([], []),
    ]);
  });

  test("the tender that left it cannot take it back: refused in words that say why and what picks it up, and it stays left", async () => {
    const g = planted();
    const fixer = g.wear("fixer");
    await fixer.call("pr.take", ONE);
    await fixer.call("pr.leave", {
      ...ONE,
      why: "the person said to leave it",
    });
    const retaken = await fixer.call("pr.take", ONE);
    const left = byTenderWords(
      nameOf(g, idOf(fixer)),
      "the person said to leave it",
    );
    expect([
      whyOf(retaken),
      await held(g, idOf(fixer)),
      await listed(g),
    ]).toEqual([
      leftByYouWords(ONE, left),
      [],
      pipelineOf([leftLine(ONE, left, null, LEFT_TITLE)], []),
    ]);
  });

  test("the head leaves one a Tendy one level down tends, and that Tendy's take is refused: it stays left", async () => {
    const g = planted();
    const lead = g.tendOf(g.home);
    const started = await lead.start({
      role: "builder",
      parent: actsFor(lead.caller),
      name: null,
      brief: "Build it.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const builder = (
      started.kind === "done" ? started.done.started : ""
    ) as TendyId;
    await openedBy(g, g.tendOf(builder));
    await lead.call("pr.leave", { ...ONE, why: "the person said to leave it" });
    const retaken = await g.tendOf(builder).call("pr.take", ONE);
    const left = byHeadWords(
      nameOf(g, g.home),
      nameOf(g, builder),
      "the person said to leave it",
    );
    expect([whyOf(retaken), await held(g, builder), await listed(g)]).toEqual([
      leftByYouWords(ONE, left),
      [],
      pipelineOf([leftLine(ONE, left, null, LEFT_TITLE)], []),
    ]);
  });

  test("the person's take of one that is not left alone is refused in words, and changes nothing", async () => {
    const g = planted();
    const holder = await openedBy(g, g.wear("builder"));
    const refused = await g.press(g.home).call("pr.take", ONE);
    expect([whyOf(refused), await held(g, holder)]).toEqual([
      "only a Tendy tends a pull request, and the person called pr.take: the person's take picks up only a pull request left alone, and o/r#1 is not",
      [{ ...ONE, link: LINK }],
    ]);
  });
});

describe("pr.leave lets a Tendy leave a pull request alone", () => {
  test("its tender leaves it with why: it tends it no longer, no look starts a Fixer, and the line says who and why", async () => {
    const g = planted();
    const builder = g.wear("builder");
    await openedBy(g, builder);
    const left = await builder.call("pr.leave", {
      ...ONE,
      why: "the person will finish it by hand",
    });
    await look(g, [owing()]);
    expect([
      left.kind,
      await held(g, idOf(builder)),
      fixers(g),
      await listed(g),
    ]).toEqual([
      "done",
      [],
      [],
      pipelineOf(
        [
          leftLine(
            ONE,
            byTenderWords(
              nameOf(g, idOf(builder)),
              "the person will finish it by hand",
            ),
            CI_OWED,
            LEFT_TITLE,
          ),
        ],
        [],
      ),
    ]);
  });

  test("the head of the garden leaves one a Tendy one level down tends, and that Tendy is told it tends it no longer", async () => {
    const g = planted();
    const lead = g.tendOf(g.home);
    const started = await lead.start({
      role: "builder",
      parent: actsFor(lead.caller),
      name: null,
      brief: "Build it.",
      machine: null,
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
      reach: "all",
    });
    const builder = (
      started.kind === "done" ? started.done.started : ""
    ) as TendyId;
    await openedBy(g, g.tendOf(builder));
    const left = await lead.call("pr.leave", {
      ...ONE,
      why: "the person said to leave it",
    });
    const told = g
      .record()
      .mails.filter((one) => one.to === builder)
      .map((one) => one.body);
    expect([left.kind, await held(g, builder), told, await listed(g)]).toEqual([
      "done",
      [],
      [toldTenderWords(nameOf(g, g.home), LINK, "the person said to leave it")],
      pipelineOf(
        [
          leftLine(
            ONE,
            byHeadWords(
              nameOf(g, g.home),
              nameOf(g, builder),
              "the person said to leave it",
            ),
            null,
            LEFT_TITLE,
          ),
        ],
        [],
      ),
    ]);
  });

  test("the head of the garden leaves one nobody tends in it, so no Fixer is started", async () => {
    const g = planted();
    await g.leave(await openedBy(g, g.wear("builder")), headOf(g));
    const left = await g
      .tendOf(g.home)
      .call("pr.leave", { ...ONE, why: "the person said to leave it" });
    await look(g, [owing()]);
    expect([left.kind, fixers(g), await listed(g)]).toEqual([
      "done",
      [],
      pipelineOf(
        [
          leftLine(
            ONE,
            untendedLeftWords(nameOf(g, g.home), "the person said to leave it"),
            CI_OWED,
            LEFT_TITLE,
          ),
        ],
        [],
      ),
    ]);
  });

  test("a Tendy that neither tends it nor heads its tender's garden is refused in words, and the tender still tends it", async () => {
    const g = planted();
    const builder = g.wear("builder");
    await openedBy(g, builder);
    const other = g.wear("fixer");
    const refused = await other.call("pr.leave", { ...ONE, why: "not mine" });
    expect([whyOf(refused), await held(g, idOf(builder))]).toEqual([
      `${nameOf(g, idOf(builder))} tends o/r#1: only its tender, or the Tendy whose garden its tender grows in, leaves it alone`,
      [{ ...ONE, link: LINK }],
    ]);
  });

  test("leaving one with no why is refused, and so is leaving one that is left alone already", async () => {
    const g = planted();
    const builder = g.wear("builder");
    await openedBy(g, builder);
    const blank = await builder.call("pr.leave", { ...ONE, why: "  " });
    await builder.call("pr.leave", { ...ONE, why: "done with it" });
    const again = await g
      .tendOf(g.home)
      .call("pr.leave", { ...ONE, why: "again" });
    expect([whyOf(blank), whyOf(again)]).toEqual([
      "say why o/r#1 is left alone: the person reads it where the pull request is listed",
      `o/r#1 is left alone already: ${byTenderWords(nameOf(g, idOf(builder)), "done with it")}`,
    ]);
  });

  test("the person cannot call it: they leave a pull request alone by ending its tender", async () => {
    const g = planted();
    await openedBy(g, g.wear("builder"));
    expect(
      whyOf(await g.press(g.home).call("pr.leave", { ...ONE, why: "mine" })),
    ).toBe(
      "only a Tendy calls pr.leave: you leave a pull request alone by ending the Tendy that tends it",
    );
  });
});

describe(`the look starts at most ${FIXERS_IN_A_ROW} Fixers in a row for one pull request that owes the same`, () => {
  const endEachFixer = async (
    g: Garden,
    times: number,
    at: (n: number) => Answered,
  ): Promise<void> => {
    for (const n of Array.from({ length: times }, (_, index) => index)) {
      await look(g, [at(n)]);
      await g.leave(lastFixer(g), headOf(g));
    }
  };

  test("past the bound it is left alone, said once in words that say why, and later looks start none", async () => {
    const g = planted();
    await g.leave(await openedBy(g, g.wear("builder")), headOf(g));
    await endEachFixer(g, FIXERS_IN_A_ROW, () => owing());
    await look(g, [owing()]);
    const line = await listed(g);
    await look(g, [owing()]);
    expect([fixers(g).length, line, await listed(g)]).toEqual([
      FIXERS_IN_A_ROW,
      pipelineOf([leftLine(ONE, atBoundWords, CI_OWED, LEFT_TITLE)], []),
      pipelineOf([leftLine(ONE, atBoundWords, CI_OWED, LEFT_TITLE)], []),
    ]);
  });

  test("a change in what it owes, such as a new head, counts again from one", async () => {
    const g = planted();
    await g.leave(await openedBy(g, g.wear("builder")), headOf(g));
    await endEachFixer(g, FIXERS_IN_A_ROW + 1, (n) =>
      owingAt(n < FIXERS_IN_A_ROW - 1 ? 1 : 2),
    );
    expect([fixers(g).length, await listed(g)]).toEqual([
      FIXERS_IN_A_ROW + 1,
      pipelineOf([], []),
    ]);
  });

  test("the person's press after the bound starts the count again: the next look starts one Fixer", async () => {
    const g = planted();
    await g.leave(await openedBy(g, g.wear("builder")), headOf(g));
    await endEachFixer(g, FIXERS_IN_A_ROW, () => owing());
    await look(g, [owing()]);
    await g.press(g.home).call("pr.take", ONE);
    await look(g, [owing()]);
    expect(fixers(g)).toHaveLength(FIXERS_IN_A_ROW + 1);
  });
});

test("leave says a pull request is left before its tender ends only when it should not be fixed", () => {
  expect(LEAVE_SAYS).toEndWith(
    "Ending the Tendy that tends one hands it on to be fixed while the garden's Automations are on: leave it first only when it should not be fixed.",
  );
});

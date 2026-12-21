import { describe, expect, test } from "bun:test";

import {
  defineRole,
  defineToolkit,
  done,
  refused,
  type Tend,
  type TendyId,
} from "tend";
import { garden } from "tend/testing";

import { RegionId } from "../../../../packages/protocol/src/index";

import fixer from "../../roles/pull-fixer";
import reviewer from "../../roles/pull-reviewer";
import pulls, { MADE_UP, OPENED_BY_THE_PERSON } from "./index";

const MINUTE = 60_000;

const tendyOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy")
    throw new Error("the garden wore no Tendy");
  return tend.caller.who.tendy;
};

const listed = (items: readonly (readonly [number, string])[]) => ({
  kind: "read" as const,
  value: {
    from: MADE_UP,
    groups: [{ name: MADE_UP, waits: false }],
    items: items.map(([pr, title]) => ({
      id: `#${pr}`,
      title,
      end: "",
      word: null,
      tone: "plain",
      press: {
        label: `Open #${pr}`,
        tool: "pulls.open",
        input: { pr },
        open: [],
        glyph: "play",
      },
      group: MADE_UP,
      tags: [],
      progress: null,
    })),
  },
});

const WAITING_ON_A_REVIEW = listed([
  [12, "Rename the settings page"],
  [14, "Keep a draft when the window closes"],
]);

const OWING_A_FIX = listed([[9, "Show the time in the corner"]]);

const planted = () => {
  const g = garden({ toolkits: [pulls], roles: [reviewer, fixer] });
  return {
    g,
    reviewing: g.wear("pull-reviewer"),
    fixing: g.wear("pull-fixer"),
  };
};

const listShown = (g: ReturnType<typeof garden>, tend: Tend) =>
  g
    .board(tendyOf(tend))
    .template.regions.filter((region) => region.component === "pulls.list")
    .map((region) => [region.id, "params" in region ? region.params : null]);

describe("pulls, one list of pull requests that two roles show", () => {
  test("both boards show the one list, each given which pull requests it lists, and each garden reads its own rows", async () => {
    const { g, reviewing, fixing } = planted();
    await g.advance(MINUTE);
    expect([listShown(g, reviewing), listShown(g, fixing)]).toEqual([
      [["waiting", { which: "review" }]],
      [["waiting", { which: "fix" }]],
    ]);
    expect([
      g.reading(tendyOf(reviewing), "pulls.waiting", { which: "review" }),
      g.reading(tendyOf(fixing), "pulls.waiting", { which: "fix" }),
      g.reading(tendyOf(reviewing), "pulls.waiting", { which: "fix" }),
    ]).toEqual([
      {
        ...WAITING_ON_A_REVIEW,
        at: new Date(reviewing.world.clock.now()).toISOString(),
      },
      {
        ...OWING_A_FIX,
        at: new Date(reviewing.world.clock.now()).toISOString(),
      },
      null,
    ]);
  });

  test("a row's press, read by pulls.waiting, opens its pull request as the person with no agent step, and the agent's own call is refused", async () => {
    const { g, reviewing, fixing } = planted();
    await g.advance(MINUTE);
    const pressed = await g.pressOn(tendyOf(reviewing), {
      region: RegionId.spelled("waiting"),
      at: 1,
      label: "Open #14",
      tool: "pulls.open",
      input: { pr: 14 },
    });
    const fixed = await g.pressOn(tendyOf(fixing), {
      region: RegionId.spelled("waiting"),
      at: 0,
      label: "Open #9",
      tool: "pulls.open",
      input: { pr: 9 },
    });
    expect([
      pressed,
      fixed,
      await reviewing.call("pulls.open", { pr: 14 }),
      g.record().draws,
    ]).toEqual([
      done("opened", 14),
      done("opened", 9),
      refused("denied", "pull-reviewer does not pick pulls.open"),
      [],
    ]);
  });

  test("pulls.open opens a pull request for the person alone: a Tendy whose role picks it is refused in words", async () => {
    const opener = defineRole({
      id: "opener",
      tools: ["pulls.open"],
      listens: [],
      skills: [],
      settings: [],
      secrets: [],
      board: "pulls.reviews",
      helpers: [],
      carries: [],
      worksIn: { kind: "folder" },
      programTools: "all",
      palette: "role-1",
      offeredFirst: false,
    });
    const g = garden({ toolkits: [pulls], roles: [opener] });
    expect(await g.wear("opener").call("pulls.open", { pr: 14 })).toEqual(
      refused("denied", OPENED_BY_THE_PERSON),
    );
  });

  test("a region that gives the list a parameter it does not take, or leaves out the one it needs, is refused where it is written", async () => {
    const { reviewing } = planted();
    const proposing = (params: Record<string, string>) =>
      reviewing.propose({
        kind: "add",
        region: {
          id: "more",
          title: null,
          component: "pulls.list" as never,
          params,
        },
      });
    expect([
      await proposing({ which: "review", sort: "oldest" }),
      await proposing({}),
    ]).toEqual([
      refused(
        "invalid",
        'The proposal does not apply: Region "more": pulls.list needs which. Not taken: sort.',
      ),
      refused(
        "invalid",
        'The proposal does not apply: Region "more": pulls.list needs which. Missing: which.',
      ),
    ]);
  });

  test("a board that asks for a list the toolkit does not keep is read as failed, in the toolkit's words, and its region holds no press", async () => {
    const shelf = defineToolkit({
      id: "shelf",
      name: "Shelf",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {},
      listens: [],
      words: {},
      publishes: {},
      base: false,
      supervises: null,
      skills: [],
      components: {
        merged: [
          {
            id: "merged",
            title: null,
            component: "pulls.list",
            params: { which: "merged" },
          },
        ],
      },
      results: [],
      ended: async () => {},
    });
    const keeper = defineRole({
      id: "keeper",
      tools: [],
      listens: [],
      skills: [],
      settings: [],
      secrets: [],
      board: "shelf.merged",
      helpers: [],
      carries: [],
      worksIn: { kind: "folder" },
      programTools: "all",
      palette: "role-1",
      offeredFirst: false,
    });
    const g = garden({ toolkits: [pulls, shelf], roles: [keeper] });
    const wearing = g.wear("keeper");
    const kept = tendyOf(wearing);
    await g.advance(MINUTE);
    const shown = g
      .board(kept)
      .template.regions.find((region) => region.id === "merged");
    const pressed = await g.pressOn(kept, {
      region: RegionId.spelled("merged"),
      at: 0,
      label: "Open #12",
      tool: "pulls.open",
      input: { pr: 12 },
    });
    expect([
      shown?.component,
      shown !== undefined && "params" in shown ? shown.params : null,
      pressed.kind === "refused"
        ? pressed.refusal.why.includes("holds no press now")
        : pressed,
    ]).toEqual(["pulls.list", { which: "merged" }, true]);
    expect(g.reading(kept, "pulls.waiting", { which: "merged" })).toEqual({
      kind: "failed",
      why: 'which is "review" or "fix", not "merged"',
      since: new Date(wearing.world.clock.now() - MINUTE).toISOString(),
      rests: null,
    });
  });
});

import { describe, expect, test } from "bun:test";
import {
  defineRole,
  defineToolkit,
  type Answer,
  type Json,
  type Tend,
  type TendyId,
} from "tend";
import { RegionId } from "../../packages/protocol/src/index";
import { garden, type Garden } from "tend/testing";

import {
  answer,
  detailOf,
  ok,
  onGitHub,
  pull,
  TEND,
  why,
  type Pull,
} from "../github/fixtures";
import github from "../github/index";
import { UNDRAWN_WORDS } from "./acting";
import { doneOf, planted, REST, waits } from "./fixtures";
import pr from "./index";

const ref = (number: number) => ({ owner: "o", repo: "r", number });

const DRAFT: Pull = { isDraft: true };

const shows = (g: Garden, n: number): void =>
  answer(
    g.world.http,
    detailOf({ ...pull(n, 1), id: `PR_tray_${n}`, ...DRAFT }, { login: TEND }),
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

const ready = (g: Garden, number: number, on: number): void => {
  shows(g, number);
  stands(g, on);
  stands(g, on);
  comments(g, number);
};

const waitsFor = (
  g: Garden,
  tend: Tend,
  number: number,
  on: number,
): Promise<Answer> => {
  ready(g, number, on);
  return waits(tend, { ...ref(number), on: `#${on}` });
};

const lifts = (g: Garden, tend: Tend, number: number, on: number) => {
  ready(g, number, on);
  return tend.call("pr.unblock", { ...ref(number), by: `#${on}` });
};

const idOf = (tend: Tend): TendyId => {
  if (tend.caller.who.kind !== "tendy") throw new Error("not a Tendy");
  return tend.caller.who.tendy;
};

const blockedBy = async (
  g: Garden,
  tend: Tend,
  number: number,
): Promise<readonly Json[]> => {
  shows(g, number);
  return (
    doneOf(await tend.call("pr.gates", ref(number))).blocked as readonly {
      readonly by: Json;
    }[]
  ).map((one) => one.by);
};

describe("two pull requests never wait for each other", () => {
  test("once 2 waits for 1, 1 waiting for 2 is refused with the loop, and nothing changes", async () => {
    const g = planted("t0ken");
    const person = g.press(g.home);
    doneOf(await waitsFor(g, person, 2, 1));
    const back = await waitsFor(g, person, 1, 2);
    expect([
      back.kind,
      why(back),
      await blockedBy(g, person, 1),
      await blockedBy(g, person, 2),
    ]).toEqual([
      "refused",
      "o/r#1 cannot wait for o/r#2: o/r#2 already waits for o/r#1, so that would close a loop",
      [],
      ["#1"],
    ]);
  });

  test("asked both ways at once, one is kept and the other refused", async () => {
    const g = planted("t0ken");
    const person = g.press(g.home);
    ready(g, 1, 2);
    ready(g, 2, 1);
    const answers = await Promise.all([
      waits(person, { ...ref(1), on: "#2" }),
      waits(person, { ...ref(2), on: "#1" }),
    ]);
    expect([
      answers.map((one) => one.kind).sort(),
      [...(await blockedBy(g, person, 1)), ...(await blockedBy(g, person, 2))]
        .length,
    ]).toEqual([["done", "refused"], 1]);
  });
});

describe("one wait can stand for several hands", () => {
  test("a Tendy lifting its own reason leaves the person's, is told who still holds it, and cannot lift that one", async () => {
    const g = planted("t0ken");
    const fern = g.wear("fixer");
    doneOf(await waitsFor(g, fern, 2, 1));
    doneOf(await waitsFor(g, g.press(g.home), 2, 1));
    const own = doneOf(await lifts(g, fern, 2, 1));
    const theirs = await lifts(g, fern, 2, 1);
    expect([
      own.stillWaits,
      theirs.kind,
      why(theirs).endsWith("ask the person"),
      await blockedBy(g, fern, 2),
    ]).toEqual([
      "o/r#2 still waits for #1: the person set it",
      "refused",
      true,
      ["#1"],
    ]);
  });

  test("set twice by one Tendy it is one reason, and lifted once", async () => {
    const g = planted("t0ken");
    const fern = g.wear("fixer");
    doneOf(await waitsFor(g, fern, 2, 1));
    doneOf(await waitsFor(g, fern, 2, 1));
    doneOf(await lifts(g, fern, 2, 1));
    expect(await blockedBy(g, fern, 2)).toEqual([]);
  });
});

describe("a press sets a wait for whoever drew it", () => {
  test("a press a Tendy drew sets it as that Tendy, not as the person", async () => {
    const g = planted("t0ken");
    const fern = g.wear("fixer");
    doneOf(await fern.call("pr.take", ref(2)));
    const input = { ...ref(2), on: "#1" };
    const region = RegionId.spelled("canvas");
    const press = { label: "Wait", tool: "pr.waitFor", input };
    await fern.draw(
      region,
      {
        kind: "stack",
        items: [{ kind: "press", ...press, open: [], glyph: null }],
      },
      "own",
    );
    ready(g, 2, 1);
    doneOf(await g.pressOn(idOf(fern), { region, at: 0, ...press }));
    shows(g, 2);
    const { blocked } = doneOf(await fern.call("pr.gates", ref(2)));
    const name = g.roster
      .roster()
      .entries.find((one) => one.id === idOf(fern))!.name;
    expect(blocked).toEqual([
      expect.objectContaining({ by: "#1", setBy: name }),
    ] as never);
  });

  test("a press another toolkit publishes acts for nobody, and sets nothing", async () => {
    const press = {
      label: "Wait",
      tool: "pr.waitFor",
      input: { ...ref(2), on: "#1" },
    };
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
      publishes: {
        rows: {
          shape: "list",
          every: 60_000,
          params: [],
          read: async () => ({
            from: "shelf",
            groups: [],
            items: [
              {
                id: "A",
                reference: null,
                title: "A",
                end: "",
                word: null,
                tone: "plain",
                press: { ...press, open: [], glyph: "play" },
                group: null,
                tags: [],
                progress: null,
              },
            ],
          }),
        },
      },
      base: false,
      supervises: null,
      skills: [],
      components: {
        rows: [
          {
            id: "rows",
            title: "Rows",
            component: "bound-list",
            source: { name: "shelf.rows", params: {} },
          },
        ],
      },
      results: [],
      ended: async () => {},
    });
    const lead = defineRole({
      id: "lead",
      tools: ["pr.tended"],
      listens: [],
      skills: [],
      settings: [],
      secrets: [],
      board: "shelf.rows",
      helpers: [],
      carries: [],
      worksIn: { kind: "folder" },
      programTools: "all",
      palette: "role-1",
      offeredFirst: false,
    });
    const g = garden({ toolkits: [github, pr, shelf], roles: [lead] });
    const tendy = g.wear("lead");
    await g.advance(60_000);
    await g.acted();
    onGitHub(g.world, "t0ken");
    ready(g, 2, 1);
    const pressed = await g.pressOn(idOf(tendy), {
      region: RegionId.spelled("rows"),
      at: 0,
      ...press,
    });
    expect([pressed.kind, why(pressed), await g.keys("pr")]).toEqual([
      "refused",
      UNDRAWN_WORDS,
      [],
    ]);
  });
});

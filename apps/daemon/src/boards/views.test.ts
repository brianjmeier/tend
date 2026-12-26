import { describe, expect, test } from "bun:test";

import {
  CallId,
  ComponentId,
  RegionId,
  RoleId,
  TendyId,
  type Answer,
  type BoardViewing,
  type Hand,
  type PageBody,
  type Region,
} from "../../../../packages/protocol/src/index";
import type { Roster, RosterEntry } from "../../../../packages/tend/src/ports";
import type { BoardRead, Tend } from "../../../../packages/tend/src/tend";
import { seqIds } from "../../../../packages/world/src/fake";
import { localMachine } from "../../../../packages/world/src/index";
import { views, viewsToolkit, type Views } from "./views";

const home = TendyId.spelled("t-home");
const fern = TendyId.spelled("t-fern");
const moss = TendyId.spelled("t-moss");
const sorrel = TendyId.spelled("t-sorrel");

const entry = (id: TendyId, parent: TendyId | null): RosterEntry => ({
  id,
  name: id,
  role: RoleId.spelled("gardener"),
  parent,
  machine: localMachine(),
  worktree: null,
  state: { kind: "idle" },
  helping: null,
  reach: "all",
  kept: { kind: "none" },
  turns: 0,
  result: null,
  runsOn: null,
  snooze: { kind: "awake" },
  owing: "nothing",
  generation: 0,
  stall: null,
  restsOn: "nothing",
});

const ROSTER: Roster = {
  entries: [
    entry(home, null),
    entry(fern, home),
    entry(moss, home),
    entry(sorrel, moss),
  ],
};

const PLAN = RegionId.spelled("plan");

const region = (id: RegionId): Region => ({
  id,
  title: null,
  component: ComponentId.spelled("board.garden"),
});

const REGIONS: readonly Region[] = [
  region(PLAN),
  region(RegionId.spelled("canvas")),
];

const board = (): BoardRead => ({
  kind: "board",
  kept: REGIONS,
  shown: REGIONS,
});

const CANVAS = RegionId.spelled("canvas");

const PAGES: ReadonlyMap<RegionId, PageBody> = new Map<RegionId, PageBody>([
  [
    PLAN,
    {
      kind: "html",
      html: '<h1>Plan</h1><!-- <p id="old">Old</p> --><section id="risks"><p title=" id=hidden ">Seed may be late</p></section><p data-id="later">Later</p><script>const id = "<p id=scripted>"</script>',
    },
  ],
  [CANVAS, { kind: "markdown", markdown: "# Canvas" }],
]);

const ON = {
  board,
  notes: (garden: TendyId) => (garden === fern ? ["sowing"] : []),
  asks: (garden: TendyId) => (garden === fern ? ["ask-sow"] : []),
  page: (_garden: TendyId, region: RegionId) => PAGES.get(region) ?? null,
  roster: () => ROSTER,
};

const by = (tendy: TendyId): Tend =>
  ({
    caller: {
      kind: "tendy",
      who: { kind: "tendy", tendy },
      role: "gardener",
      garden: tendy,
    },
    madeBy: { kind: "asked" },
    roster: () => ROSTER,
  }) as never;

const pressDrawnBy = (
  drawnBy:
    | { readonly kind: "tendy"; readonly tendy: TendyId }
    | { readonly kind: "unknown" },
): Tend =>
  ({
    caller: { kind: "person", who: { kind: "person" } },
    madeBy: {
      kind: "pressed",
      pressed: {
        label: "Show the plan",
        tool: "board.reveal",
        input: {},
        region: PLAN,
        drawnBy,
        at: "2026-12-07T09:00:00.000Z",
      },
    },
    roster: () => ROSTER,
  }) as never;

const held = (): {
  readonly shown: Views;
  readonly touches: number[];
  readonly call: (tend: Tend, input: BoardViewing) => Promise<Answer>;
} => {
  const touches: number[] = [];
  const shown = views(seqIds(), () => touches.push(touches.length), ON);
  const tool = viewsToolkit(() => shown).tools["reveal"];
  if (tool === undefined) throw new Error("no reveal tool");
  return { shown, touches, call: (tend, input) => tool.call(tend, input) };
};

const PERSON: Hand = { kind: "person" };

describe("board.reveal, the one tool for what the person sees of a board", () => {
  test("is the board toolkit's reveal tool, derived from the boards.view procedure", () => {
    const toolkit = viewsToolkit(() => views(seqIds(), () => {}, ON));
    expect([String(toolkit.id), Object.keys(toolkit.tools)]).toEqual([
      "board",
      ["reveal"],
    ]);
  });

  test("a Tendy's call keeps the view it asked for its own board, by it, and the person's press keeps theirs over it, each a new view the window has not shown", async () => {
    const { shown, touches, call } = held();
    const asked = await call(by(fern), {
      garden: fern,
      view: { kind: "bring", region: PLAN },
    });
    const tendy = shown.asked();
    shown.ask(fern, { kind: "zoom", percent: 150 }, PERSON);
    expect([asked.kind, tendy, shown.asked(), touches.length]).toEqual([
      "done",
      [
        {
          garden: fern,
          view: { kind: "bring", region: PLAN },
          id: "id-1",
          by: { kind: "tendy", tendy: fern },
        },
      ],
      [
        {
          garden: fern,
          view: { kind: "zoom", percent: 150 },
          id: "id-2",
          by: PERSON,
        },
      ],
      2,
    ]);
  });

  test("a Tendy moves the view of a board in its reach only, and a refused call keeps nothing", async () => {
    const { shown, call } = held();
    const answer = await call(by(fern), {
      garden: sorrel,
      view: { kind: "fit" },
    });
    expect([
      answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind,
      shown.asked(),
    ]).toEqual(["denied", []]);
  });

  test("bring names a region of that garden's board, and one it does not have is refused with its regions, keeping nothing", async () => {
    const { shown, call } = held();
    const answer = await call(by(fern), {
      garden: fern,
      view: { kind: "bring", region: RegionId.spelled("attic") },
    });
    expect([
      answer.kind === "refused" ? answer.refusal.why : answer.kind,
      shown.asked(),
    ]).toEqual([
      "attic is not a region of your board: its regions are plan, canvas",
      [],
    ]);
  });

  test("the person's bring to a region the board lacks is refused as a Tendy's is, keeping nothing", () => {
    const { shown } = held();
    const answer = shown.ask(
      sorrel,
      { kind: "bring", region: RegionId.spelled("attic") },
      PERSON,
    );
    expect([
      answer.kind === "refused" ? answer.refusal.why : answer.kind,
      shown.asked(),
    ]).toEqual([
      "attic is not a region of t-sorrel's board: its regions are plan, canvas",
      [],
    ]);
  });

  test("bring on another garden's board names that board in its refusal", async () => {
    const { call } = held();
    const answer = await call(by(moss), {
      garden: sorrel,
      view: { kind: "bring", region: RegionId.spelled("attic") },
    });
    expect(answer.kind === "refused" ? answer.refusal.why : answer.kind).toBe(
      "attic is not a region of t-sorrel's board: its regions are plan, canvas",
    );
  });

  test("the person's press on a button a Tendy drew moves the view as that Tendy, so the window moves for it, and only within that Tendy's reach", async () => {
    const { shown, call } = held();
    const asked = await call(pressDrawnBy({ kind: "tendy", tendy: fern }), {
      garden: fern,
      view: { kind: "bring", region: PLAN },
    });
    const kept = shown.asked();
    const unreached = await call(pressDrawnBy({ kind: "tendy", tendy: fern }), {
      garden: sorrel,
      view: { kind: "fit" },
    });
    const undrawn = await call(pressDrawnBy({ kind: "unknown" }), {
      garden: fern,
      view: { kind: "fit" },
    });
    expect([
      asked.kind,
      kept.map((one) => one.by),
      [unreached, undrawn].map((one) =>
        one.kind === "refused" ? one.refusal.kind.kind : one.kind,
      ),
      shown.asked().length,
    ]).toEqual([
      "done",
      [{ kind: "tendy", tendy: fern }],
      ["denied", "denied"],
      1,
    ]);
  });
  test("note brings a note of the garden's board, and a note it lacks is refused with its notes, keeping nothing", async () => {
    const { shown, call } = held();
    const missing = await call(by(fern), {
      garden: fern,
      view: { kind: "note", note: "harvest" },
    });
    const none = await call(by(moss), {
      garden: sorrel,
      view: { kind: "note", note: "harvest" },
    });
    const kept = shown.asked();
    const asked = await call(by(fern), {
      garden: fern,
      view: { kind: "note", note: "sowing" },
    });
    expect([
      [missing, none].map((one) =>
        one.kind === "refused" ? one.refusal.why : one.kind,
      ),
      kept,
      asked.kind,
      shown.asked().map((one) => one.view),
    ]).toEqual([
      [
        '"harvest" is not a note of your board: its notes are sowing',
        't-sorrel\'s board holds no note, so "harvest" is not brought',
      ],
      [],
      "done",
      [{ kind: "note", note: "sowing" }],
    ]);
  });

  test("ask brings a question its board shows, and one it does not show is refused with the questions it does, keeping nothing", async () => {
    const { shown, call } = held();
    const missing = await call(by(fern), {
      garden: fern,
      view: { kind: "ask", ask: CallId.spelled("ask-reap") },
    });
    const none = await call(by(moss), {
      garden: sorrel,
      view: { kind: "ask", ask: CallId.spelled("ask-reap") },
    });
    const kept = shown.asked();
    const asked = await call(by(fern), {
      garden: fern,
      view: { kind: "ask", ask: CallId.spelled("ask-sow") },
    });
    expect([
      [missing, none].map((one) =>
        one.kind === "refused" ? one.refusal.why : one.kind,
      ),
      kept,
      asked.kind,
      shown.asked().map((one) => one.view),
    ]).toEqual([
      [
        "ask-reap is not a question on your board: its questions are ask-sow",
        "t-sorrel's board shows no question, so ask-reap is not brought",
      ],
      [],
      "done",
      [{ kind: "ask", ask: CallId.spelled("ask-sow") }],
    ]);
  });

  test("element brings an element of a region's html page by its id, and one the page cannot show is refused in words saying what to bring instead", async () => {
    const { shown, call } = held();
    const why = async (region: RegionId, element: string): Promise<string> => {
      const answer = await call(by(fern), {
        garden: fern,
        view: { kind: "element", region, element },
      });
      return answer.kind === "refused" ? answer.refusal.why : answer.kind;
    };
    const refusals = [
      await why(PLAN, "later"),
      await why(PLAN, "old"),
      await why(PLAN, "hidden"),
      await why(PLAN, "scripted"),
      await why(PLAN, "#risks"),
      await why(CANVAS, "risks"),
      await why(RegionId.spelled("attic"), "risks"),
    ];
    const kept = shown.asked();
    expect([
      refusals,
      kept,
      await why(PLAN, "risks"),
      shown.asked().map((one) => one.view),
    ]).toEqual([
      [
        'the page in plan has no element with id "later": its ids are risks',
        'the page in plan has no element with id "old": its ids are risks',
        'the page in plan has no element with id "hidden": its ids are risks',
        'the page in plan has no element with id "scripted": its ids are risks',
        'element "#risks" is not an id: name one element by its id, without # and without spaces or quotes',
        "the page in canvas is markdown, whose elements have no ids: bring the region itself, or write the page as html with an id on the element",
        "attic is not a region of your board: its regions are plan, canvas",
      ],
      [],
      "done",
      [{ kind: "element", region: PLAN, element: "risks" }],
    ]);
  });

  test("element in a region with no page, a scripted page or a page with no ids is refused, each in words saying what to bring instead", () => {
    const [empty, game, plain] = [
      RegionId.spelled("empty"),
      RegionId.spelled("game"),
      RegionId.spelled("plain"),
    ];
    const regions = [region(empty), region(game), region(plain)];
    const pages = new Map<RegionId, PageBody>([
      [
        game,
        {
          kind: "scripted",
          html: '<canvas id="field"></canvas>',
          presses: [],
          tells: false,
        },
      ],
      [plain, { kind: "html", html: "<p>Seed may be late</p>" }],
    ]);
    const shown = views(seqIds(), () => {}, {
      ...ON,
      board: () => ({ kind: "board", kept: regions, shown: regions }),
      page: (_garden, region) => pages.get(region) ?? null,
    });
    const why = (region: RegionId): string => {
      const answer = shown.ask(
        fern,
        { kind: "element", region, element: "field" },
        PERSON,
      );
      return answer.kind === "refused" ? answer.refusal.why : answer.kind;
    };
    expect([why(empty), why(game), why(plain), shown.asked()]).toEqual([
      'empty holds no page, so it has no element "field": bring the region itself',
      "the page in game runs its own scripts, so Tend cannot find an element inside it: bring the region itself",
      "the page in plain has no element with an id: bring the region itself, or give the element an id",
      [],
    ]);
  });
});

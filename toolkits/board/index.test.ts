import { describe, expect, test } from "bun:test";
import { roleHeld } from "../../packages/tend/src/holding";
import { skillDescription } from "../../packages/tend/src/role";
import { drawnAnswer, pagedAnswer } from "../../packages/tend/src/answers";

import {
  COMPONENTS,
  ComponentId,
  decodeView,
  defineRole,
  defineToolkit,
  done,
  DRAWN_KINDS,
  PAGE_BOUNDS,
  PAGE_COLOURS,
  PAGE_TYPE,
  unreadIn,
  type Answer,
  type Hand,
  type Json,
  type TendyId,
  type View,
} from "tend";
import {
  contract,
  garden,
  gardenDescribedBy,
  type MakeDescribingBench,
  type MakeErasingBench,
  type MakeMakersBench,
} from "tend/testing";
import { KIT_DESCRIBER, KIT_VERSION } from "../../packages/kit/src/index";
import { STATE_WORDS } from "../../packages/kit/src/given";
import {
  EDGE_WORDS,
  NODE_LINE_WORDS,
  NODE_TITLE_WORDS,
} from "../../packages/kit/src/parts/graph/graph";
import { problemsIn } from "../../packages/kit/src/check";
import { partsIn } from "../../packages/kit/src/presses";

import { MAIN_REGIONS } from "../../packages/protocol/test-support/garden-boards";
import { RESOURCES_REGION } from "../../packages/protocol/src/index";

import builder from "../../roles/builder/index";
import gardener from "../../roles/gardener/index";
import reader from "../../roles/reader/index";
import gardenToolkit from "../garden/index";
import databases from "../databases/index";
import messages from "../messages/index";
import board, {
  componentText,
  DATA_EXAMPLES,
  DRAWN_BY_A_TENDY,
  SAFETY_ON,
  SETTINGS_EXAMPLE,
} from "./index";
import { VISUAL_KIT_RECIPES } from "./visual-kit";

const MINUTE = 60_000;

const role = (id: string, tools: readonly string[]) =>
  defineRole({
    id,
    tools,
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

const refusedListed = defineToolkit({
  id: "safety-rules",
  name: "Safety rules",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {},
  listens: [],
  words: {},
  publishes: {
    refused: {
      shape: "list",
      every: 60_000,
      params: [],
      read: async () => ({ from: "Safety", items: [] }),
    },
  },
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});

const shopListed = defineToolkit({
  id: "shop",
  name: "Shop",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {},
  listens: [],
  words: {},
  publishes: {
    change: {
      shape: "list",
      every: 60_000,
      params: ["change"],
      read: async () => ({ from: "Shop", items: [] }),
    },
  },
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
});

const roleOn = (id: string, tools: readonly string[], board: string) =>
  defineRole({
    id,
    tools,
    listens: [],
    skills: [],
    settings: [],
    secrets: [],
    board,
    helpers: [],
    carries: [],
    worksIn: { kind: "folder" },
    programTools: "all",
    palette: "role-1",
    offeredFirst: false,
  });

const planted = () =>
  garden({
    toolkits: [board, databases, refusedListed],
    roles: [
      role("commenter", ["board.comment", "board.reply"]),
      role("drawer", [
        "board.page",
        "board.scripted",
        "board.draw",
        "board.threads",
        "board.reply",
        "board.resolve",
        "board.reopen",
        "board.add",
        "board.show",
        "board.component",
        "board.link",
      ]),
      role("blind", []),
    ],
  });

const kindOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.kind.kind : answer.kind;

const whyOf = (answer: Answer): string =>
  answer.kind === "refused" ? answer.refusal.why : answer.kind;

const tendyOf = (who: Hand): TendyId => {
  if (who.kind !== "tendy") throw new Error("the drawer is worn by a Tendy");
  return who.tendy;
};

describe("board.page", () => {
  test("fills a region with an html page as the caller, named as the caller", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const answer = await drawer.call("board.page", {
      region: "canvas",
      page: "plan",
      body: { kind: "html", html: "<h1>Plan</h1>" },
    });
    expect(answer).toEqual(pagedAnswer("plan", "canvas"));
    expect(g.record().pages).toEqual([
      {
        by: drawer.caller.who,
        region: "canvas",
        page: "plan",
        body: { kind: "html", html: "<h1>Plan</h1>" },
        made: { kind: "tendy", tendy: tendyOf(drawer.caller.who) },
      },
    ] as never);
  });

  test("fills a region with a markdown page as the caller, named as the caller", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    await drawer.call("board.page", {
      region: "canvas",
      page: "today",
      body: { kind: "markdown", markdown: "# Today" },
    });
    expect(g.record().pages).toEqual([
      {
        by: drawer.caller.who,
        region: "canvas",
        page: "today",
        body: { kind: "markdown", markdown: "# Today" },
        made: { kind: "tendy", tendy: tendyOf(drawer.caller.who) },
      },
    ] as never);
  });

  test("fills a region with a page drawn from a file in the caller's folder, in the window it was made for", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const body = {
      kind: "file",
      file: "designs/sidebar.html",
      width: 1280,
      height: 800,
    } as const;
    expect(
      await drawer.call("board.page", { region: "canvas", page: "mock", body }),
    ).toEqual(pagedAnswer("mock", "canvas"));
    expect(g.record().pages).toEqual([
      {
        by: drawer.caller.who,
        region: "canvas",
        page: "mock",
        body,
        made: { kind: "tendy", tendy: tendyOf(drawer.caller.who) },
      },
    ] as never);
  });

  test("a page from a file with no window, or a window of no pixels, is refused and nothing is drawn", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const bodies: readonly Json[] = [
      { kind: "file", file: "sidebar.html" },
      { kind: "file", file: "sidebar.html", width: 0, height: 800 },
    ];
    for (const body of bodies)
      expect(
        kindOf(
          await drawer.call("board.page", {
            region: "canvas",
            page: "mock",
            body,
          }),
        ),
      ).toBe("invalid");
    expect(g.record().pages).toEqual([]);
  });

  test("tells the agent a finished design is drawn from a file in its own look, sealed, kept as drawn, running on phones and iPads, held where an Android web view cannot keep it sealed, and never served on a port or a tunnel", () => {
    const says = board.tools.page.says;
    expect([
      says.includes('{ kind: "file", file, width, height }'),
      says.includes("8 MiB"),
      says.includes("at most 8192 each way"),
      says.includes("draw it again after you change the file"),
      says.includes("no tend.press or tend.tell"),
      says.includes("a link to one of its own #ids moves within it"),
      says.includes("the draw names each address outside the file it asks for"),
      says.includes(
        "Its inline handlers, as onclick, and its javascript: links run as written",
      ),
      says.includes(
        "on an iPhone, an iPad and an Android phone its scripts run as they do here, except on an Android phone whose web view cannot keep them sealed, where it shows as it first draws, without its scripts",
      ),
      says.includes("Never serve it on a port or open a tunnel for it"),
    ]).toEqual([true, true, true, true, true, true, true, true, true, true]);
  });

  test("a page whose body is not one of html or markdown, or has none, is refused and nothing is drawn", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const inputs: readonly Json[] = [
      {
        region: "canvas",
        page: "plan",
        body: { kind: "html", html: "<p>a</p>", markdown: "a" },
      },
      {
        region: "canvas",
        page: "plan",
        body: { kind: "scripted", html: "<p>a</p>" },
      },
      { region: "canvas", page: "plan", html: "<p>a</p>" },
      { region: "canvas", page: "plan" },
    ];
    for (const input of inputs)
      expect(kindOf(await drawer.call("board.page", input))).toBe("invalid");
    expect(g.record().pages).toEqual([]);
  });

  test("a region or page that is not an id is refused by the SDK and nothing is drawn", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    expect(
      kindOf(
        await drawer.call("board.page", {
          region: "two words",
          page: "plan",
          body: { kind: "markdown", markdown: "a" },
        }),
      ),
    ).toBe("invalid");
    expect(
      kindOf(
        await drawer.call("board.page", {
          region: "canvas",
          page: "",
          body: { kind: "markdown", markdown: "a" },
        }),
      ),
    ).toBe("invalid");
    expect(g.record().pages).toEqual([]);
  });

  test("no shape operation is a board call: shapes in the input are refused", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    expect(
      kindOf(
        await drawer.call("board.page", {
          region: "canvas",
          page: "plan",
          body: { kind: "markdown", markdown: "a" },
          shapes: [],
        }),
      ),
    ).toBe("invalid");
  });
});

describe("board.scripted", () => {
  const html =
    "<button>Ship</button><script>document.querySelector('button').addEventListener('click', () => tend.press('Merge'))</script>";
  const merge = {
    label: "Merge",
    tool: "board.threads",
    input: {},
    open: [],
    glyph: null,
  };

  test("fills a region with a page whose scripts run, kept with the presses its script may ask for and whether it may send words", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const answer = await drawer.call("board.scripted", {
      region: "canvas",
      page: "plan",
      html,
      presses: JSON.stringify([merge]),
      tells: true,
    });
    expect(answer).toEqual(pagedAnswer("plan", "canvas"));
    expect(g.record().pages).toEqual([
      {
        by: drawer.caller.who,
        region: "canvas",
        page: "plan",
        body: { kind: "scripted", html, presses: [merge], tells: true },
        made: { kind: "tendy", tendy: tendyOf(drawer.caller.who) },
      },
    ] as never);
  });

  test("presses that are not JSON, or not a list of presses, are refused in words and nothing is drawn", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const answers = [
      await drawer.call("board.scripted", {
        region: "canvas",
        page: "plan",
        html,
        presses: "[{",
        tells: false,
      }),
      await drawer.call("board.scripted", {
        region: "canvas",
        page: "plan",
        html,
        presses: JSON.stringify([{ label: "Merge" }]),
        tells: false,
      }),
    ];
    expect(
      answers.map((answer) => [kindOf(answer), whyOf(answer).split(":")[0]]),
    ).toEqual([
      ["invalid", "presses is not JSON"],
      ["invalid", "presses is not a list of presses the page can ask for"],
    ]);
    expect(g.record().pages).toEqual([]);
  });

  test("tells the agent what runs in the page, what is refused, and the two ways it reaches out, from the contract the app reads", () => {
    const says = board.tools.scripted.says;
    expect([
      says.includes("addEventListener"),
      says.includes("tend.press(label)"),
      says.includes("tend.tell(words)"),
      says.includes("never as the person's"),
    ]).toEqual([true, true, true, true]);
    expect(board.tools.page.says).toContain(
      "An html page's scripts do not run: a page whose scripts run in Tend's look, and may ask for a press or tell you, is drawn with board.scripted.",
    );
    expect(says).toContain(
      "A finished design in its own look is drawn with board.page from a file.",
    );
  });

  test("tells the agent, on both page tools, before colours and bounds, that a page is the last resort after the parts board.draw draws, with an example the board reads, and that boxes with arrows are a Graph and columns of cards a Board, since a page's own drawing is wider than a phone, which sees it only zoomed out", () => {
    const first =
      'A page is the last resort: short lines are drawn with board.draw, as {"kind":"stack","items":[{"kind":"heading","text":"Birch","level":2},{"kind":"list","items":[{"kind":"prose","markdown":"Order seed: waits on the budget"}]}]}, in Tend\'s own parts. Boxes with arrows are a Graph, columns of cards a Board and many like things a Table, drawn with board.note, since a page\'s own drawing is wider than a phone, which sees it only zoomed out; a page is for what none of them can show. ';
    const example = first.slice(first.indexOf("{"), first.lastIndexOf("}") + 1);
    expect([
      ...[board.tools.page.says, board.tools.scripted.says].map((says) =>
        says.includes(`${first}${PAGE_COLOURS}`),
      ),
      unreadIn(decodeView(JSON.parse(example))).length,
    ]).toEqual([true, true, 0]);
  });

  test("tells the agent, on both page tools, that Tend colours the page so it reads in light and dark and sets its type, by tone classes and custom properties, with a colour, a type or a class of its own refused, and how many words a page shows and holds", () => {
    expect(
      [board.tools.page.says, board.tools.scripted.says].map((says) => [
        says.includes(PAGE_COLOURS),
        says.includes(PAGE_TYPE),
        says.includes(PAGE_BOUNDS),
      ]),
    ).toEqual([
      [true, true, true],
      [true, true, true],
    ]);
    expect([
      PAGE_COLOURS.includes('class="tone-good"'),
      PAGE_COLOURS.includes("var(--ink)"),
      PAGE_COLOURS.includes("is refused"),
      PAGE_BOUNDS.includes("200 words"),
      PAGE_BOUNDS.includes("1,200"),
      PAGE_BOUNDS.includes("<details>"),
      PAGE_COLOURS.includes(
        "a tone stands on an element that says its state in words, so a page has no legend",
      ),
      PAGE_TYPE.includes("var(--meta)"),
      PAGE_TYPE.includes("var(--mono)"),
      PAGE_TYPE.includes('class="quiet"'),
    ]).toEqual([true, true, true, true, true, true, true, true, true, true]);
  });

  test("tells the agent that a page is drawn as wide as it needs, its words wrapping at 720 pixels and an svg at its own width, and shown to its end up to a ceiling with no number the code does not hold, that a page past it or growing with its frame stops until the person presses for the rest, and says draw once", () => {
    const opening = (says: string): string =>
      says.slice(0, says.indexOf("; the person comments"));
    expect(
      [board.tools.page.says, board.tools.scripted.says].map((says) => [
        opening(says),
        opening(says).match(/draw/gi)?.length,
      ]),
    ).toEqual([
      [
        `Draws a page you wrote, its body { kind: "html", html }, { kind: "markdown", markdown } or { kind: "file", file, width, height }, in a region of your board, as wide as it needs: its words wrap at 720 pixels or less, and an svg keeps its own width, or its viewBox's when it gives none, widening the card rather than shrinking, and shown to its end up to a ceiling the app keeps; an html page taller than that, or one that grows with its own frame as one whose height is 100vh does, stops there until the person presses to see the rest`,
        1,
      ],
      [
        `Draws a page you wrote as html whose own scripts run in a region of your board, as wide as it needs: its words wrap at 720 pixels or less, and an svg keeps its own width, or its viewBox's when it gives none, widening the card rather than shrinking, and shown to its end up to a ceiling the app keeps; an html page taller than that, or one that grows with its own frame as one whose height is 100vh does, stops there until the person presses to see the rest`,
        1,
      ],
    ]);
  });
});

describe("board.draw", () => {
  const ready: View = {
    kind: "stack",
    items: [
      { kind: "prose", markdown: "The branch is green." },
      {
        kind: "press",
        label: "Merge",
        tool: "pr.merge",
        input: { pr: 12 },
        open: [],
        glyph: null,
      },
    ],
  };

  test("names the fields each kind it draws is written with, the grid's columns and rows included, so a view is written right the first time", () => {
    const merge = {
      label: "Merge",
      tool: "pr.merge",
      input: {},
      open: [],
      glyph: null,
    } as const;
    const column = { label: "Branch", beside: [] };
    const row = {
      header: "Alder",
      beside: [],
      cells: [],
      press: null,
      menu: [],
    };
    const written: {
      readonly [K in (typeof DRAWN_KINDS)[number]]: Extract<
        View,
        { readonly kind: K }
      >;
    } = {
      stack: { kind: "stack", items: [] },
      row: { kind: "row", items: [] },
      card: { kind: "card", items: [] },
      heading: { kind: "heading", text: "Plan", level: 2 },
      prose: { kind: "prose", markdown: "" },
      list: { kind: "list", items: [] },
      word: { kind: "word", words: "ready", tone: "calm" },
      note: {
        kind: "note",
        by: "Alder",
        at: "2026-01-01T00:00:00.000Z",
        text: "",
      },
      chip: { kind: "chip", state: { kind: "idle" } },
      progress: { kind: "progress", value: 1, max: 2 },
      timeLeft: {
        kind: "timeLeft",
        startedAt: "2026-01-01T00:00:00.000Z",
        ms: 1000,
      },
      opens: {
        kind: "opens",
        label: "Settings",
        subject: { kind: "settings" },
      },
      press: { kind: "press", ...merge },
      grid: { kind: "grid", columns: [column], rows: [row] },
    };
    const fieldsOf = (shape: object): string =>
      `{${Object.keys(shape)
        .filter((key) => key !== "kind")
        .join(", ")}}`;
    const named = [
      ...Object.entries(written).map(
        ([kind, shape]) => `${kind} ${fieldsOf(shape)}`,
      ),
      `column ${fieldsOf(column)}`,
      `row ${fieldsOf(row)}`,
    ];
    expect(
      named.filter((said) => !board.tools.draw.says.includes(said)),
    ).toEqual([]);
  });

  test("draws the view it is given, written as JSON, into a region of the caller's own board, named as the caller", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const own = tendyOf(drawer.caller.who);
    const answer = await drawer.call("board.draw", {
      region: "canvas",
      view: JSON.stringify(ready),
    });
    expect([answer, g.record().draws]).toEqual([
      drawnAnswer("canvas"),
      [
        {
          by: drawer.caller.who,
          on: own,
          region: "canvas",
          view: ready,
          made: { kind: "tendy", tendy: own },
        },
      ],
    ] as never);
  });

  test("a toolkit's own code and the person are refused board.draw in words, since it draws on the calling Tendy's board, and nothing is drawn", async () => {
    const answers: Answer[] = [];
    const lamp = defineToolkit({
      id: "lamp",
      name: "Lamp",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {},
      listens: [],
      words: {},
      publishes: {
        lit: {
          shape: "list",
          every: MINUTE,
          read: async (tend) => {
            answers.push(
              await tend.call("board.draw", {
                region: "canvas",
                view: JSON.stringify(ready),
              }),
            );
            return [];
          },
        },
      },
      base: false,
      supervises: null,
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
    });
    const g = garden({ toolkits: [board, lamp], roles: [role("blind", [])] });
    await g.advance(MINUTE);
    answers.push(
      await g
        .press(g.home)
        .call("board.draw", { region: "canvas", view: JSON.stringify(ready) }),
    );
    expect([
      answers.map((answer) => [kindOf(answer), whyOf(answer)]),
      g.record().draws,
    ]).toEqual([
      [
        ["denied", DRAWN_BY_A_TENDY],
        ["denied", DRAWN_BY_A_TENDY],
      ],
      [],
    ]);
  });

  test("a view nested deeper than 16 views is refused in words saying how deep a view may be, and one 16 deep is drawn", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const nested = (views: number): Json => {
      let drawn: Json = { kind: "prose", markdown: "ready" };
      for (let at = 1; at < views; at += 1)
        drawn = { kind: "stack", items: [drawn] };
      return drawn;
    };
    const deeper = await drawer.call("board.draw", {
      region: "canvas",
      view: JSON.stringify(nested(17)),
    });
    const sixteen = await drawer.call("board.draw", {
      region: "canvas",
      view: JSON.stringify(nested(16)),
    });
    expect([
      kindOf(deeper),
      whyOf(deeper),
      kindOf(sixteen),
      g.record().draws.length,
    ]).toEqual([
      "invalid",
      "view is nested more than 16 views deep, and the board reads none deeper: draw it flatter",
      "done",
      1,
    ]);
  });

  test("words that are not JSON, or JSON that is not a view, are refused in words, and nothing is drawn", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const notJson = await drawer.call("board.draw", {
      region: "canvas",
      view: "a merge button",
    });
    const notView = await drawer.call("board.draw", {
      region: "canvas",
      view: JSON.stringify({ kind: "press", label: "Merge" }),
    });
    expect([kindOf(notJson), whyOf(notJson)]).toEqual([
      "invalid",
      expect.stringContaining("is not JSON") as never,
    ]);
    expect([
      kindOf(notView),
      whyOf(notView).startsWith("view is not a view the board reads: "),
    ]).toEqual(["invalid", true]);
    expect(g.record().draws).toEqual([]);
  });

  test("a view holding a kind the board does not draw inside a view is refused in words naming it and listing the kinds it draws, and nothing is drawn; each kind it draws is drawn", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const own = tendyOf(drawer.caller.who);
    const undrawn = await drawer.call("board.draw", {
      region: "canvas",
      view: JSON.stringify({
        kind: "row",
        items: [
          { kind: "word", words: "late", tone: "amber" },
          { kind: "conversation", tendy: own },
        ],
      }),
    });
    expect([kindOf(undrawn), whyOf(undrawn), g.record().draws]).toEqual([
      "invalid",
      "the view holds a view of kind conversation, which the board does not draw inside a view; the kinds it draws are stack, row, card, heading, prose, list, word, note, chip, progress, timeLeft, opens, press and grid: nothing was drawn",
      [],
    ]);
    const every: View = {
      kind: "stack",
      items: [
        {
          kind: "card",
          items: [
            { kind: "heading", text: "Ready", level: 2 },
            { kind: "prose", markdown: "It **ships**." },
          ],
        },
        {
          kind: "row",
          items: [
            {
              kind: "chip",
              state: { kind: "working", verb: "reading", silentFor: null },
            },
            { kind: "word", words: "late", tone: "amber" },
          ],
        },
        {
          kind: "list",
          items: [
            {
              kind: "note",
              by: "fern",
              at: "2026-11-24T09:30:00.000Z",
              text: "seen",
            },
            { kind: "progress", value: 2, max: 5 },
            {
              kind: "timeLeft",
              startedAt: "2026-11-24T09:30:00.000Z",
              ms: 60_000,
            },
          ],
        },
        { kind: "opens", label: "Settings", subject: { kind: "settings" } },
        { kind: "grid", columns: [{ label: "PR", beside: [] }], rows: [] },
      ],
    };
    expect(
      kindOf(
        await drawer.call("board.draw", {
          region: "canvas",
          view: JSON.stringify(every),
        }),
      ),
    ).toBe("done");
  });

  test("a progress past its max is refused in words, and nothing is drawn", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const answer = await drawer.call("board.draw", {
      region: "canvas",
      view: JSON.stringify({ kind: "progress", value: 7, max: 5 }),
    });
    expect([kindOf(answer), whyOf(answer), g.record().draws]).toEqual([
      "invalid",
      "a progress at 7 of 5 is past its max, and a progress's value is at most its max: nothing was drawn",
      [],
    ]);
  });

  test("the tools that draw and propose say the rule: what you draw is this garden's, look for a kept component or a tool that draws first, and keeping one is the person's to ask for", () => {
    const says = [
      board.tools.draw,
      board.tools.page,
      board.tools.add,
      board.tools.show,
    ].map((tool) => tool.says);
    expect(
      says.every(
        (words) =>
          words.includes("What you draw is this garden's.") &&
          words.includes("look for a kept component or a tool that draws it") &&
          words.includes("keeping one is the person's to ask for"),
      ),
    ).toBe(true);
  });
});

describe("board.add and board.show", () => {
  test("add proposes the region it names on the caller's own board, by the caller, and answers the proposal's id", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const answer = await drawer.call("board.add", {
      region: "running",
      title: "Always running",
      component: "always-running",
      source: "garden.running",
      params: null,
    });
    const waiting = g.board(tendyOf(drawer.caller.who)).proposals;
    expect(answer).toEqual(done("proposed", waiting[0]!.id));
    expect(waiting.map((one) => [one.by, one.edit])).toEqual([
      [
        drawer.caller.who,
        {
          kind: "add",
          region: {
            id: "running",
            title: "Always running",
            component: "always-running",
            source: { name: "garden.running", params: {} },
          },
        },
      ],
    ] as never);
  });

  test("add with no title proposes a region with none, and a source's parameters are written as name=value pairs joined by &", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    await drawer.call("board.add", {
      region: "sketch",
      title: null,
      component: "drawn",
      source: "garden.drawing",
      params: "drawing=garden%20plan",
    });
    const [proposal] = g.board(tendyOf(drawer.caller.who)).proposals;
    expect(proposal!.edit).toEqual({
      kind: "add",
      region: {
        id: "sketch",
        title: null,
        component: "drawn",
        source: { name: "garden.drawing", params: { drawing: "garden plan" } },
      },
    });
  });

  test("show proposes a component a toolkit declared as one region showing it by name, and add takes only a component Tend draws, with the source it shows", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const answer = await drawer.call("board.show", {
      region: "home",
      title: "Home",
      component: "board.home",
      params: null,
    });
    const sourced = await drawer.call("board.show", {
      region: "sourced",
      title: "Sourced",
      component: "board.home",
      source: "garden.asks",
      params: null,
    });
    const added = await drawer.call("board.add", {
      region: "added",
      title: null,
      component: "board.home",
      source: "garden.asks",
      params: null,
    });
    const sourceless = await drawer.call("board.add", {
      region: "bare",
      title: null,
      component: "needs-you",
      params: null,
    });
    const waiting = g.board(tendyOf(drawer.caller.who)).proposals;
    expect([answer, waiting.map((one) => one.edit)]).toEqual([
      done("proposed", waiting[0]!.id),
      [
        {
          kind: "add",
          region: { id: "home", title: "Home", component: "board.home" },
        },
      ],
    ] as never);
    expect([whyOf(sourced), whyOf(added), whyOf(sourceless)]).toEqual([
      expect.stringContaining('unknown key "source"'),
      expect.stringContaining('"always-running"'),
      expect.stringContaining("source"),
    ] as never);
  });

  test("show gives a component that takes parameters what it takes, as name=value pairs joined by &, and a parameter missing or not taken is refused where the region is written", async () => {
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
        kept: {
          shape: "list",
          every: MINUTE,
          params: ["kind"],
          read: async () => ({ from: "shelf", items: [] }),
        },
      },
      base: false,
      supervises: null,
      skills: [],
      components: {
        kind: {
          params: ["kind"],
          regions: [
            {
              id: "list",
              title: null,
              component: "bound-list",
              source: { name: "shelf.kept", params: { kind: "{kind}" } },
            },
          ],
        },
      },
      results: [],
      ended: async () => {},
    });
    const g = garden({
      toolkits: [board, shelf],
      roles: [role("drawer", ["board.show"])],
    });
    const drawer = g.wear("drawer");
    const given = await drawer.call("board.show", {
      region: "todo",
      title: null,
      component: "shelf.kind",
      params: "kind=to%20do",
    });
    const answers = [
      await drawer.call("board.show", {
        region: "bare",
        title: null,
        component: "shelf.kind",
        params: null,
      }),
      await drawer.call("board.show", {
        region: "more",
        title: null,
        component: "shelf.kind",
        params: "kind=todo&sort=oldest",
      }),
      await drawer.call("board.show", {
        region: "twice",
        title: null,
        component: "shelf.kind",
        params: "kind=a&kind=b",
      }),
    ];
    const waiting = g.board(tendyOf(drawer.caller.who)).proposals;
    expect([given, waiting.map((one) => one.edit)]).toEqual([
      done("proposed", waiting[0]!.id),
      [
        {
          kind: "add",
          region: {
            id: "todo",
            title: null,
            component: "shelf.kind",
            params: { kind: "to do" },
          },
        },
      ],
    ] as never);
    expect(answers.map(whyOf)).toEqual([
      'The proposal does not apply: Region "bare": shelf.kind needs kind. Missing: kind.',
      'The proposal does not apply: Region "more": shelf.kind needs kind. Not taken: sort.',
      "params names kind twice: give each parameter once, as name=value pairs joined by &",
    ]);
  });

  test("show refuses a name nothing declares by listing the declared ones, at most twelve with a count of the rest, and tells a name with no toolkit the <toolkit>.<name> form", async () => {
    const many = defineToolkit({
      id: "many",
      name: "Many",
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
      components: Object.fromEntries(
        Array.from({ length: 14 }, (_, index) => [
          `c${String(index).padStart(2, "0")}`,
          [],
        ]),
      ),
      results: [],
      ended: async () => {},
    });
    const g = garden({
      toolkits: [board, many],
      roles: [role("drawer", ["board.show"])],
    });
    const drawer = g.wear("drawer");
    const unknown = await drawer.call("board.show", {
      region: "elsewhere",
      title: "Elsewhere",
      component: "board.hom",
      params: null,
    });
    const bare = await drawer.call("board.show", {
      region: "bare",
      title: "Bare",
      component: "home",
      params: null,
    });
    const declared = Object.keys(board.components).length + 14;
    expect([whyOf(unknown), whyOf(bare)]).toEqual([
      `The proposal does not apply: Region "elsewhere": no loaded toolkit declares the component "board.hom": the components declared are board.home, board.garden, board.blank, board.agent, board.code-tendy, board.lead, board.snoozed, board.link, board.note-link, many.c00, many.c01, many.c02, and ${declared - 12} more.`,
      'component "home" names no toolkit: a component a toolkit declares is written <toolkit>.<name>, as board.garden',
    ]);
    expect(g.board(tendyOf(drawer.caller.who)).proposals).toEqual([]);
  });

  test("each says enough to write the call right the first time: add names Tend's components and a source with its parameters, show the <toolkit>.<name> form and no source", () => {
    expect([
      board.tools.add.says.includes("source"),
      board.tools.add.says.includes("board.show"),
      board.tools.show.says.includes("<toolkit>.<name>"),
      board.tools.show.says.includes("no source"),
      board.tools.show.says.includes("board.add"),
    ]).toEqual([true, true, true, true, true]);
  });

  test("add says the Tendy may fill a canvas or drawing it added while the person decides, and never that it must at once", () => {
    const says = board.tools.add.says;
    expect([
      says.includes(
        "The person keeps or drops it; you may fill a garden.canvas or garden.drawing region you added with board.page while it waits.",
      ),
      says.includes("at once"),
    ]).toEqual([true, false]);
  });

  test("each says what a source may be, and the page tools which region takes a page", () => {
    const sources = [
      "canvas shows garden.canvas",
      "drawn shows garden.drawing",
      "garden.drawing needs drawing=",
      "<toolkit>.<name>",
    ].map((words) => board.tools.add.says.includes(words));
    const paged = [board.tools.page, board.tools.scripted].map((tool) =>
      tool.says.includes("garden.canvas"),
    );
    expect([sources, paged]).toEqual([
      [true, true, true, true],
      [true, true],
    ]);
  });

  test("add names only the components whose source is not of their own name, and the page tools name no canvas a board may lack", () => {
    const add = board.tools.add.says;
    expect([
      [
        "needs-you shows garden.asks",
        "bound-list shows a source a toolkit publishes",
        "drawn shows garden.drawing",
        "gardens shows garden.tendies",
      ].map((words) => add.includes(words)),
      [
        "holds shows garden.holds",
        "conversation shows garden.conversation",
        "tendies shows garden.tendies",
      ].map((words) => add.includes(words)),
      [board.tools.page, board.tools.scripted].map((tool) =>
        tool.says.includes("as its canvas is"),
      ),
    ]).toEqual([
      [true, true, true, true],
      [false, false, false],
      [false, false],
    ]);
  });

  test("an unknown component, missing parameters and a parameter named twice are refused in words, and nothing waits", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const unknown = await drawer.call("board.add", {
      region: "x",
      title: null,
      component: "carousel",
      source: "garden.running",
      params: null,
    });
    const missing = await drawer.call("board.add", {
      region: "sketch",
      title: null,
      component: "drawn",
      source: "garden.drawing",
      params: null,
    });
    const twice = await drawer.call("board.add", {
      region: "sketch",
      title: null,
      component: "drawn",
      source: "garden.drawing",
      params: "drawing=a&drawing=b",
    });
    expect([kindOf(unknown), whyOf(unknown)]).toEqual([
      "invalid",
      expect.stringContaining('"always-running"') as never,
    ]);
    expect(whyOf(missing)).toBe(
      'The proposal does not apply: Region "sketch": garden.drawing needs drawing. Missing: drawing.',
    );
    expect(whyOf(twice)).toBe(
      "params names drawing twice: give each parameter once, as name=value pairs joined by &",
    );
    expect(g.board(tendyOf(drawer.caller.who)).proposals).toEqual([]);
  });

  test("a title or params left out, or params written empty, is refused, and nothing waits", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const inputs: readonly (readonly [string, Json])[] = [
      [
        "board.add",
        {
          region: "running",
          component: "always-running",
          source: "garden.running",
          params: null,
        },
      ],
      [
        "board.add",
        {
          region: "running",
          title: null,
          component: "always-running",
          source: "garden.running",
        },
      ],
      [
        "board.add",
        {
          region: "running",
          title: null,
          component: "always-running",
          source: "garden.running",
          params: "",
        },
      ],
      ["board.show", { region: "home", component: "board.home", params: null }],
      ["board.show", { region: "home", title: null, component: "board.home" }],
      [
        "board.show",
        { region: "home", title: 3, component: "board.home", params: null },
      ],
    ];
    for (const [call, input] of inputs)
      expect(kindOf(await drawer.call(call, input))).toBe("invalid");
    expect(g.board(tendyOf(drawer.caller.who)).proposals).toEqual([]);
  });
});

describe("a refused call names every fault at once", () => {
  test("an add with an id already there and a source the board does not know names both", async () => {
    const drawer = planted().wear("drawer");
    const why = whyOf(
      await drawer.call("board.add", {
        region: "asks",
        title: null,
        component: "canvas",
        source: "garden.sketch",
        params: null,
      }),
    );
    expect(
      ['Two regions are called "asks"', '"garden.sketch" is not a source'].map(
        (fault) => why.includes(fault),
      ),
    ).toEqual([true, true]);
  });

  test("an add whose component cannot show its source and whose source needs a value names both", async () => {
    const drawer = planted().wear("drawer");
    const why = whyOf(
      await drawer.call("board.add", {
        region: "sketch",
        title: null,
        component: "canvas",
        source: "garden.drawing",
        params: null,
      }),
    );
    expect(
      ["canvas cannot show garden.drawing", "Missing: drawing"].map((fault) =>
        why.includes(fault),
      ),
    ).toEqual([true, true]);
  });

  test("a scripted page with a press named twice and a press whose label is too long names both", async () => {
    const drawer = planted().wear("drawer");
    const press = (label: string) => ({
      label,
      tool: "board.threads",
      input: {},
      open: [],
      glyph: null,
    });
    const why = whyOf(
      await drawer.call("board.scripted", {
        region: "canvas",
        page: "plan",
        html: "<p>a</p>",
        presses: JSON.stringify([
          press("Ship"),
          press("Ship"),
          press("x".repeat(200)),
        ]),
        tells: false,
      }),
    );
    expect([
      why.includes('declares the press "Ship" twice'),
      why.includes("a press's label holds at most"),
    ]).toEqual([true, true]);
  });
});

describe("a region the person has not locked yet", () => {
  test("a page for a region the Tendy itself proposed is drawn at once, while the person decides", async () => {
    const g = garden({
      toolkits: [board],
      roles: [roleOn("sketcher", ["board.add", "board.page"], "board.blank")],
    });
    const sketcher = g.wear("sketcher");
    expect(
      kindOf(
        await sketcher.call("board.add", {
          region: "sketch",
          title: null,
          component: "canvas",
          source: "garden.canvas",
          params: null,
        }),
      ),
    ).toBe("done");
    const paged = await sketcher.call("board.page", {
      region: "sketch",
      page: "plan",
      body: { kind: "markdown", markdown: "# Plan" },
    });
    expect([
      kindOf(paged),
      g.record().pages.map((one): readonly string[] => [one.region, one.page]),
    ]).toEqual(["done", [["sketch", "plan"]]]);
  });
});

describe("board.comment", () => {
  test("a Tendy can pin a comment to the board outside a card and read where it landed", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const input = {
      tendy: tendyOf(drawer.caller.who),
      card: "board",
      name: "-12, 340",
      element: "",
      quote: "",
      body: "Room here.",
    };
    const commenter = g.wear("commenter");
    expect(await commenter.call("board.comment", input)).toEqual(
      done("sent", 1),
    );
    expect(g.record().threads[0]!.about).toEqual({
      kind: "board",
      x: -12,
      y: 340,
      on: { kind: "page" },
    });
    expect(g.record().mails[0]!.body).toContain("On the board at (-12, 340)");
    expect(
      whyOf(await commenter.call("board.comment", { ...input, name: "here" })),
    ).toContain("x,y");
  });

  test("a Tendy's comment is the person's Comment: the same thread is kept, on the same words, and the same sentence is mailed, naming who left it", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const commenter = g.wear("commenter");
    const me = tendyOf(drawer.caller.who);
    await drawer.call("board.page", {
      region: "canvas",
      page: "plan",
      body: { kind: "markdown", markdown: "# Plan\n\nShip on Friday." },
    });
    const pressed = {
      kind: "comments",
      to: me,
      comments: [
        {
          about: {
            kind: "page",
            page: "plan",
            on: { kind: "element", selector: "", quote: "Ship on Friday." },
          },
          body: "Which Friday?",
        },
      ],
    };
    expect(await g.comment(pressed as never, "draft-1")).toEqual(
      done("sent", 1),
    );
    expect(
      await commenter.call("board.comment", {
        tendy: me,
        card: "page",
        name: "plan",
        element: "",
        quote: "Ship on Friday.",
        body: "Which Friday?",
      }),
    ).toEqual(done("sent", 1));
    const [byPerson, byTendy] = g
      .record()
      .threads.map(({ about, body, tendy, from }) => ({
        about,
        body,
        tendy,
        from,
      }));
    const [toldOfPerson, toldOfTendy] = g
      .record()
      .mails.map((one) => one.body.split("\n\n"));
    const sentence = (told: readonly string[]): string =>
      told[1]!.split("\n")[1]!;
    expect([
      { ...byTendy!, from: byPerson!.from },
      byTendy!.from,
      sentence(toldOfTendy!),
      toldOfPerson![0],
      toldOfTendy![0]!.startsWith("The person"),
    ]).toEqual([
      byPerson,
      commenter.caller.who,
      sentence(toldOfPerson!),
      'The person left a comment on your page "plan".',
      false,
    ]);
    expect(toldOfTendy![0]).toEndWith(' left a comment on your page "plan".');
  });

  test("with no words quoted the comment is on the card as a whole, and a card it cannot name is refused in words", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const commenter = g.wear("commenter");
    const me = tendyOf(drawer.caller.who);
    expect(
      await commenter.call("board.comment", {
        tendy: me,
        card: "region",
        name: "canvas",
        element: "",
        quote: "",
        body: "Wider.",
      }),
    ).toEqual(done("sent", 1));
    const refused = await commenter.call("board.comment", {
      tendy: me,
      card: "region",
      name: "attic",
      element: "",
      quote: "",
      body: "Old?",
    });
    expect<unknown>([
      g.record().threads.map((one) => one.about),
      whyOf(refused).startsWith('"attic" is not a region of '),
    ]).toEqual([
      [{ kind: "region", region: "canvas", on: { kind: "page" } }],
      true,
    ]);
  });
});

describe("board.comment from a shipped role", () => {
  test("a Builder and a Gardener each comment on another Tendy's card, and an element named by its mark is the element the person's press names", async () => {
    const g = garden({
      toolkits: [board, databases, refusedListed],
      roles: [builder, gardener, role("drawer", ["board.page"])],
    });
    const drawer = g.wear("drawer");
    const me = tendyOf(drawer.caller.who);
    const marked = {
      kind: "region",
      region: "canvas",
      on: {
        kind: "element",
        selector: '[data-comment-element="option Per plan of question 2"]',
        quote: "",
      },
    };
    expect(
      await g.comment(
        {
          kind: "comments",
          to: me,
          comments: [{ about: marked, body: "This one." }],
        } as never,
        "draft-1",
      ),
    ).toEqual(done("sent", 1));
    expect(
      await g.wear("builder").call("board.comment", {
        tendy: me,
        card: "region",
        name: "canvas",
        element: "option Per plan of question 2",
        quote: "",
        body: "This one.",
      }),
    ).toEqual(done("sent", 1));
    expect(
      await g.tendOf(g.home).call("board.comment", {
        tendy: me,
        card: "region",
        name: "canvas",
        element: "",
        quote: "",
        body: "Wider.",
      }),
    ).toEqual(done("sent", 1));
    const [byPerson, byBuilder, byGardener] = g
      .record()
      .threads.map((one) => one.about);
    const sentences = g
      .record()
      .mails.map((one) => one.body.split("\n\n")[1]!.split("\n")[1]);
    expect<unknown>([byBuilder, byGardener, sentences[1]]).toEqual([
      byPerson,
      { kind: "region", region: "canvas", on: { kind: "page" } },
      sentences[0],
    ]);
    expect(sentences[0]).toStartWith("On option Per plan of question 2 in ");
  });

  test("the Tendy that opened a thread on another's card lists it, naming whose card it is on, and the card's Tendy lists it as its own", async () => {
    const g = garden({
      toolkits: [board, databases, refusedListed],
      roles: [builder, role("drawer", ["board.page", "board.threads"])],
    });
    const drawer = g.wear("drawer");
    const author = g.wear("builder");
    const me = tendyOf(drawer.caller.who);
    const name = g.roster.roster().entries.find((one) => one.id === me)!.name;
    await drawer.call("board.page", {
      region: "canvas",
      page: "plan",
      body: { kind: "markdown", markdown: "# Plan\n\nShip on Friday." },
    });
    await author.call("board.comment", {
      tendy: me,
      card: "page",
      name: "plan",
      element: "",
      quote: "Ship on Friday.",
      body: "Which Friday?",
    });
    const thread = g.record().threads[0]!.id;
    const at = new Date(g.clock.now()).toISOString();
    const listed = (about: string) =>
      done("threads", [
        {
          thread,
          about,
          on: "the words “Ship on Friday.”",
          body: "Which Friday?",
          at,
          replies: [],
        },
      ]);
    expect([
      await author.call("board.threads", {}),
      await drawer.call("board.threads", {}),
    ]).toEqual([listed(`${name}'s page "plan"`), listed('your page "plan"')]);
  });
});

describe("board.threads, board.reply, board.resolve and board.reopen", () => {
  const commented = async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const me = tendyOf(drawer.caller.who);
    await drawer.call("board.page", {
      region: "canvas",
      page: "plan",
      body: { kind: "markdown", markdown: "# Plan\n\nShip on Friday." },
    });
    const letter = {
      kind: "comments",
      to: me,
      comments: [
        {
          about: {
            kind: "page",
            page: "plan",
            on: {
              kind: "element",
              selector: "p:nth-of-type(1)",
              quote: "Ship on Friday.",
            },
          },
          body: "Which Friday?",
        },
        {
          about: { kind: "page", page: "plan", on: { kind: "page" } },
          body: "Shorter, please.",
        },
      ],
    };
    expect(await g.comment(letter as never, "draft-1")).toEqual(
      done("sent", 2),
    );
    const [first, second] = g.record().threads.map((one) => one.id);
    return {
      g,
      drawer,
      name: g.roster.roster().entries.find((one) => one.id === me)!.name,
      first: first!,
      second: second!,
    };
  };

  test("threads lists each open thread's id, page, what it is on, the person's words and the replies, with hands by name", async () => {
    const { g, drawer, name, first, second } = await commented();
    await drawer.call("board.reply", { thread: first, body: "The 20th." });
    await g.press(g.home).reply(first, "Thanks.");
    await drawer.call("board.resolve", { thread: second });
    const listed = await drawer.call("board.threads", {});
    const at = new Date(g.clock.now()).toISOString();
    expect(listed).toEqual(
      done("threads", [
        {
          thread: first,
          about: 'your page "plan"',
          on: "the words “Ship on Friday.”",
          body: "Which Friday?",
          at,
          replies: [
            { from: name, body: "The 20th.", at },
            { from: "the person", body: "Thanks.", at },
          ],
        },
      ]),
    );
  });

  test("threads says where a comment on a spot of a drawing sits by the words under it, never in percents", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    await drawer.call("board.page", {
      region: "canvas",
      page: "house",
      body: { kind: "html", html: "<p>A house with a door.</p>" },
    });
    const letter = {
      kind: "comments",
      to: tendyOf(drawer.caller.who),
      comments: [
        {
          about: {
            kind: "page",
            page: "house",
            on: {
              kind: "spot",
              x: 38.4,
              y: 51.6,
              words: "A house with a door.",
              heading: "",
            },
          },
          body: "Make the door blue.",
        },
      ],
    };
    expect(await g.comment(letter as never, "draft-1")).toEqual(
      done("sent", 1),
    );
    const thread = g.record().threads[0]!.id;
    expect(await drawer.call("board.threads", {})).toEqual(
      done("threads", [
        {
          thread,
          about: 'your page "house"',
          on: "the words “A house with a door.”",
          body: "Make the door blue.",
          at: new Date(g.clock.now()).toISOString(),
          replies: [],
        },
      ]),
    );
  });

  test("the letter names a comment's region by its title, then the words the spot is on and the person's words, in the sentence the person read", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const me = tendyOf(drawer.caller.who);
    await drawer.call("board.add", {
      region: "sketch",
      title: "Sketch",
      component: "canvas",
      source: "garden.canvas",
      params: null,
    });
    g.lock(me);
    await drawer.call("board.page", {
      region: "sketch",
      page: "house",
      body: { kind: "html", html: "<p>A house with a door.</p>" },
    });
    await drawer.call("board.page", {
      region: "canvas",
      page: "plan",
      body: { kind: "html", html: "<p>The plan.</p>" },
    });
    const letter = {
      kind: "comments",
      to: me,
      comments: [
        {
          about: {
            kind: "page",
            page: "house",
            on: {
              kind: "spot",
              x: 38,
              y: 52,
              words: "A house with a door.",
              heading: "",
            },
          },
          body: "Make the door blue.",
        },
        {
          about: { kind: "page", page: "plan", on: { kind: "page" } },
          body: "Shorter, please.",
        },
      ],
    };
    expect(await g.comment(letter as never, "draft-1")).toEqual(
      done("sent", 2),
    );
    const [door, plan] = g.record().threads.map((one) => one.id);
    const body = g.record().mails.at(-1)!.body;
    expect(body.split("\n\n").slice(1, 3)).toEqual([
      `Thread ${door}, on your page "house":\nOn the words “A house with a door.” in Sketch: Make the door blue.`,
      `Thread ${plan}, on your page "plan":\nOn plan, on the page as a whole: Shorter, please.`,
    ]);
  });

  test("a page shown in two regions is named by the first of them in board order, and one whose region now shows another page by its own name", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const me = tendyOf(drawer.caller.who);
    await drawer.call("board.add", {
      region: "sketch",
      title: "Sketch",
      component: "canvas",
      source: "garden.canvas",
      params: null,
    });
    g.lock(me);
    await drawer.call("board.page", {
      region: "canvas",
      page: "house",
      body: { kind: "html", html: "<p>A house.</p>" },
    });
    await drawer.call("board.page", {
      region: "sketch",
      page: "house",
      body: { kind: "html", html: "<p>A house.</p>" },
    });
    await drawer.call("board.page", {
      region: "sketch",
      page: "barn",
      body: { kind: "html", html: "<p>A barn.</p>" },
    });
    await drawer.call("board.page", {
      region: "sketch",
      page: "plan",
      body: { kind: "html", html: "<p>The plan.</p>" },
    });
    const letter = {
      kind: "comments",
      to: me,
      comments: [
        {
          about: { kind: "page", page: "house", on: { kind: "page" } },
          body: "Taller.",
        },
        {
          about: { kind: "page", page: "barn", on: { kind: "page" } },
          body: "Red.",
        },
      ],
    };
    expect(await g.comment(letter as never, "draft-1")).toEqual(
      done("sent", 2),
    );
    const [house, barn] = g.record().threads.map((one) => one.id);
    const body = g.record().mails.at(-1)!.body;
    expect(body.split("\n\n").slice(1, 3)).toEqual([
      `Thread ${house}, on your page "house":\nOn house, on the page as a whole: Taller.`,
      `Thread ${barn}, on your page "barn":\nOn barn, on the page as a whole: Red.`,
    ]);
  });

  test("threads names what a comment on a region or a part is about, in words", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const letter = {
      kind: "comments",
      to: tendyOf(drawer.caller.who),
      comments: [
        {
          about: { kind: "region", region: "canvas", on: { kind: "page" } },
          body: "Wider.",
        },
        {
          about: { kind: "part", name: "Working here", on: { kind: "page" } },
          body: "Is fern still needed?",
        },
      ],
    };
    expect(await g.comment(letter as never, "draft-1")).toEqual(
      done("sent", 2),
    );
    const [canvas, working] = g
      .record()
      .threads.map((one) => one.id as string) as [string, string];
    const at = new Date(g.clock.now()).toISOString();
    expect(await drawer.call("board.threads", {})).toEqual(
      done("threads", [
        {
          thread: canvas,
          about: 'the region "canvas"',
          on: "the card as a whole",
          body: "Wider.",
          at,
          replies: [],
        },
        {
          thread: working,
          about: "Working here",
          on: "the card as a whole",
          body: "Is fern still needed?",
          at,
          replies: [],
        },
      ]),
    );
  });

  test("reply, resolve and reopen act as the caller, by the thread id", async () => {
    const { g, drawer, first } = await commented();
    expect(
      await drawer.call("board.reply", {
        thread: first,
        body: "fixed in the next push",
      }),
    ).toEqual(done("replied", first));
    expect(await drawer.call("board.resolve", { thread: first })).toEqual(
      done("resolved", first),
    );
    expect(g.record().threads[0]!.resolved?.by).toEqual(drawer.caller.who);
    expect(await g.press(g.home).resolve(first, true)).toEqual(
      done("resolved", first),
    );
    expect(g.record().threads[0]!.resolved?.by).toEqual(drawer.caller.who);
    expect(await drawer.call("board.reopen", { thread: first })).toEqual(
      done("reopened", first),
    );
    expect(g.record().threads[0]!.resolved).toBeNull();
    expect(
      g.record().threads[0]!.replies.map((one) => [one.from, one.body]),
    ).toEqual([[drawer.caller.who, "fixed in the next push"]]);
  });

  test("another Tendy lists none of the threads, and its reply and resolve are refused", async () => {
    const { g, first } = await commented();
    const other = g.wear("drawer");
    expect(await other.call("board.threads", {})).toEqual(done("threads", []));
    expect([
      kindOf(await other.call("board.reply", { thread: first, body: "mine" })),
      kindOf(await other.call("board.resolve", { thread: first })),
    ]).toEqual(["denied", "denied"]);
  });

  test("threads only reads", () => {
    expect([
      board.tools.threads.onlyReads,
      board.tools.reply.onlyReads,
      board.tools.resolve.onlyReads,
      board.tools.reopen.onlyReads,
    ]).toEqual([true, false, false, false]);
  });
});

describe("board.component", () => {
  const regionsOf = (answer: Answer): unknown =>
    answer.kind === "done"
      ? new Function(`return ${String(answer.done.component)}`)()
      : answer;

  test("answers the caller's own board as the text of a component, which reads back as the very regions it shows, a locked change with parameters included", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const before = regionsOf(
      await drawer.call("board.component", {
        tendy: tendyOf(drawer.caller.who),
      }),
    );
    const proposed = await drawer.call("board.add", {
      region: "notes",
      title: "It's the plan",
      component: "drawn",
      source: "garden.drawing",
      params: "drawing=it's plan",
    });
    const locked = g.lock(tendyOf(drawer.caller.who));
    const after = regionsOf(
      await drawer.call("board.component", {
        tendy: tendyOf(drawer.caller.who),
      }),
    );
    const shown = g.board(tendyOf(drawer.caller.who)).template.regions;
    expect([
      kindOf(proposed),
      kindOf(locked),
      shown.find((region) => region.id === "notes"),
    ]).toEqual([
      "done",
      "done",
      {
        id: "notes",
        title: "It's the plan",
        component: "drawn",
        source: { name: "garden.drawing", params: { drawing: "it's plan" } },
      },
    ] as never);
    expect([before, after]).toEqual([
      shown.filter((region) => region.id !== "notes"),
      shown,
    ] as never);
  });

  test("answers a peer's board by the name the roster lists, and a name no one has is refused in words", async () => {
    const g = planted();
    const drawer = g.wear("drawer");
    const blind = g.wear("blind");
    const name = drawer
      .roster()
      .entries.find((entry) => entry.id === tendyOf(blind.caller.who))!.name;
    const peer = await drawer.call("board.component", { tendy: name });
    const nobody = await drawer.call("board.component", {
      tendy: "nobody-here",
    });
    expect([regionsOf(peer), whyOf(nobody)]).toEqual([
      g.board(tendyOf(blind.caller.who)).template.regions,
      "no Tendy you can see is called nobody-here: name one as garden.peers lists it, or yourself",
    ] as never);
  });

  test("the Backyard's Tendy reads the board of a garden sleeping in it, and the Tendy whose garden it grew in still does", async () => {
    const g = planted();
    const m = g.wear("drawer");
    const yard = g.wear("drawer");
    const sleeping = tendyOf(g.wear("blind").caller.who);
    const entry = g.roster.roster().entries.find((one) => one.id === sleeping)!;
    g.roster.put({
      ...entry,
      parent: tendyOf(yard.caller.who),
      snooze: {
        kind: "snoozed",
        until: "2026-12-14T09:00:00.000Z" as never,
        with: sleeping,
        grewIn: tendyOf(m.caller.who),
      },
    });
    const shown = g.board(sleeping).template.regions;
    expect([
      regionsOf(await yard.call("board.component", { tendy: sleeping })),
      regionsOf(await m.call("board.component", { tendy: sleeping })),
    ]).toEqual([shown, shown] as never);
  });

  test("its words make it the call that reads a board's regions, and the tools that name a region say what they refuse without sending a Tendy to a tool it may not hold", () => {
    const unknown =
      "A name your board does not have is refused with the names it has.";
    const taken = "An id a region of your board already has is refused.";
    expect([
      board.tools.component.says.startsWith(
        "Answers the kept regions of a board and its named notes: call it naming yourself before you propose a change to your own board.",
      ),
      [
        board.tools.erase.says.includes(
          "kind note and kind region refuse a name your board does not have with the names it has.",
        ),
        board.tools.move.says.includes(unknown),
      ],
      [board.tools.add, board.tools.show].map((tool) =>
        tool.says.includes(taken),
      ),
      [
        board.tools.erase,
        board.tools.move,
        board.tools.add,
        board.tools.show,
      ].some((tool) => tool.says.includes("board.component")),
    ]).toEqual([true, [true, true], [true, true], false]);
  });

  test("writes one region to a line, a source with its parameters and a component with its own", () => {
    expect(
      componentText([
        {
          id: "a",
          title: null,
          component: "conversation",
          source: { name: "garden.conversation", params: {} },
        },
        {
          id: "b",
          title: "B",
          component: "notes.kind" as never,
          params: { kind: "done" },
        },
      ]),
    ).toBe(`[
  { id: "a", title: null, component: "conversation", source: { name: "garden.conversation", params: {} } },
  { id: "b", title: "B", component: "notes.kind", params: {"kind":"done"} },
]`);
  });
});

describe("admission", () => {
  test("a role that does not pick a board call is denied by the garden, and nothing is drawn, replied or resolved", async () => {
    const g = planted();
    const blind = g.wear("blind");
    const inputs: readonly [string, Json][] = [
      [
        "board.page",
        {
          region: "canvas",
          page: "plan",
          body: { kind: "markdown", markdown: "a" },
        },
      ],
      [
        "board.draw",
        {
          region: "canvas",
          view: JSON.stringify({ kind: "prose", markdown: "a" }),
        },
      ],
      ["board.reply", { thread: "th-1", body: "b" }],
      ["board.resolve", { thread: "th-1" }],
      ["board.reopen", { thread: "th-1" }],
      ["board.threads", {}],
    ];
    for (const [call, input] of inputs) {
      expect(await blind.call(call, input)).toEqual({
        kind: "refused",
        refusal: {
          kind: { kind: "denied" },
          why: `blind does not pick ${call}`,
        },
      });
    }
    expect([g.record().pages, g.record().draws]).toEqual([[], []]);
  });
});

describe("the board toolkit's components", () => {
  test("holds the five boards a Tendy starts from, each region for region the board main started it from, Home's with the refused calls and Resources below and no Databases on any, a lead's, whose regions are Home's and a canvas, and the Backyard's snoozed board", () => {
    const names = ["home", "garden", "blank", "agent", "code-tendy"] as const;
    const held = {
      home: [SAFETY_ON, RESOURCES_REGION],
      garden: [],
      blank: [],
      agent: [],
      "code-tendy": [],
    } as const;
    expect(Object.keys(board.components)).toEqual([
      ...names,
      "lead",
      "snoozed",
      "link",
      "note-link",
    ]);
    names.forEach((name) =>
      expect([name, board.components[name]?.regions]).toEqual([
        name,
        [...MAIN_REGIONS[name], ...held[name]],
      ] as never),
    );
    const canvas = {
      id: "canvas",
      title: null,
      component: "canvas",
      source: { name: "garden.canvas", params: {} },
    };
    expect(board.components.lead?.regions).toEqual([
      ...MAIN_REGIONS.home,
      SAFETY_ON,
      canvas,
    ] as never);
  });

  test("a lead's garden starts with a canvas its Tendy fills with one board.page and no press", async () => {
    const g = garden({
      toolkits: [board, databases, refusedListed],
      roles: [roleOn("leader", ["board.page"], "board.lead")],
    });
    const leader = g.wear("leader");
    expect(
      await leader.call("board.page", {
        region: "canvas",
        page: "sketch",
        body: { kind: "markdown", markdown: "# Something random" },
      }),
    ).toEqual(pagedAnswer("sketch", "canvas"));
  });

  test("ships a template for Home, a lead, a garden and the Backyard, each a description the kit draws with no problems", () => {
    expect(Object.keys(board.templates)).toEqual([
      "home",
      "garden",
      "lead",
      "snoozed",
    ]);
    Object.values(board.templates).forEach((text) => {
      expect(problemsIn(text)).toEqual([]);
      expect(
        partsIn(text)
          .filter((one) => one.part === "Comments")
          .map((one) => one.props.side),
      ).toEqual(["right"]);
    });
  });
});

const BEFORE_IT_CHANGED =
  'root = Stack("stack", [head, details, asks, page, waiting, held, databases, regions])\nhead = Head([strips])\nstrips = Strips()\ndetails = Details("Details")\nasks = Asks("inside")\npage = Page("canvas")\nwaiting = Proposals("asks")\nheld = Holds("Held here")\ndatabases = Listed("databases")\nregions = Regions()';

describe("a garden started before its role's template changed", () => {
  test("opens on the template its role ships now, with its board beside the conversation and nothing for the person to do", async () => {
    const shipped = {
      ...board,
      templates: { ...board.templates, garden: BEFORE_IT_CHANGED },
    };
    const g = gardenDescribedBy(
      {
        toolkits: [shipped, databases, refusedListed],
        roles: [role("drawer", [])],
      },
      KIT_DESCRIBER,
    );
    const tendy = tendyOf(g.wear("drawer").caller.who);
    const textOf = (): string | null => {
      const shown = g.described(tendy);
      return shown.kind === "described" ? shown.text : null;
    };
    const before = textOf();
    g.swap({ kind: "toolkit", toolkit: board });
    const after = textOf();
    expect([
      before,
      after,
      partsIn(after ?? "").some((one) => one.part === "Conversation"),
    ]).toEqual([BEFORE_IT_CHANGED, board.templates.garden!, true]);
  });
});

const makersFake: MakeMakersBench = async (toolkits, roles) => {
  const g = garden({ toolkits, roles });
  return {
    home: g.home,
    wear: g.wear,
    advance: g.advance,
    acted: g.acted,
    teach: g.isolate.teach,
    tendOf: g.tendOf,
    press: (call, input) => g.press(g.home).call(call, input),
    pressOn: g.pressOn,
    tellOn: g.tellOn,
    endTurn: g.endTurn,
    letters: async (tendy) =>
      g
        .record()
        .mails.filter((one) => one.to === tendy)
        .map((one) => one.body),
    pressed: async (tendy) =>
      g
        .record()
        .presses.filter((one) => one.garden === tendy)
        .map((one) => one.kept),
    drawnOn: async (tendy) =>
      g
        .record()
        .draws.filter((one) => one.on === tendy)
        .map((one) => ({ region: one.region, view: one.view, made: one.made })),
  };
};

contract.makers(makersFake, board);

const describingFake: MakeDescribingBench = async (toolkits, roles) => {
  const g = gardenDescribedBy({ toolkits, roles }, KIT_DESCRIBER);
  return {
    wear: g.wear,
    press: (call, input) => g.press(g.home).call(call, input),
    described: async (tendy) => g.described(tendy),
    pressDescribed: g.pressDescribed,
    letters: async (tendy) =>
      g
        .record()
        .mails.filter((one) => one.to === tendy)
        .map((one) => one.body),
    answer: g.answer,
    restart: async () => g.restart(),
  };
};

contract.describing(describingFake, board, KIT_VERSION);

const erasingFake: MakeErasingBench = async (toolkits, roles) => {
  const g = gardenDescribedBy({ toolkits, roles }, KIT_DESCRIBER);
  return {
    wear: g.wear,
    board: g.board,
    described: async (tendy) => g.described(tendy),
    filled: async (tendy) => g.filled(tendy),
    noted: (tendy) =>
      g
        .record()
        .notes.filter((one) => one.tendy === tendy)
        .map((one) => one.words),
    erase: g.erase,
    place: g.place,
  };
};

contract.erasing(erasingFake, board);
contract.paging(erasingFake, board);
contract.placing(erasingFake, board);

describe("board.note", () => {
  test("the tool and visual skill give Graph its own limits before a Tendy draws", () => {
    const limits = `Graph allows up to ${NODE_TITLE_WORDS} words per title, ${NODE_LINE_WORDS} per detail, ${STATE_WORDS} per state and ${EDGE_WORDS} per edge label.`;
    expect(board.tools.note.says).toContain(limits);
    expect(
      board.skills.find((skill) => skill.name === "visual-kit")?.body,
    ).toContain(limits);
  });

  const noting = () => {
    const g = gardenDescribedBy(
      {
        toolkits: [board, databases, refusedListed, shopListed],
        roles: [roleOn("noter", ["board.note", "board.erase"], "board.garden")],
      },
      KIT_DESCRIBER,
    );
    const noter = g.wear("noter");
    const tendy = tendyOf(noter.caller.who);
    const text = (): string => {
      const shown = g.described(tendy);
      return shown.kind === "described" ? shown.text : "";
    };
    return { g, noter, tendy, text };
  };
  const PLAN = {
    name: "plan",
    title: "Order of the projects",
    statements: 'Markdown("1. Mossfield\\n2. Bramblegate")',
  };

  test("puts a card of its title and OpenUI statements before the garden's page, and the same name again rewrites the card where it stands, with nothing for the person to keep", async () => {
    const { g, noter, tendy, text } = noting();
    const first = await noter.call("board.note", PLAN);
    const again = await noter.call("board.note", {
      ...PLAN,
      statements: 'Markdown("1. Bramblegate")',
    });
    const now = text();
    expect([
      first.kind,
      again.kind,
      now.includes(
        'plan = Card([Title("Order of the projects"), Markdown("1. Bramblegate")])',
      ),
      now.includes("[asks, waiting, plan, page, regions, held, comments]"),
      now.split("plan,").length,
      g.board(tendy).proposals,
    ]).toEqual(["done", "done", true, true, 2, []] as never);
  });

  test("on a lead's board a note stands right after Working here, and a second note stands before the first, never under its table", async () => {
    const g = gardenDescribedBy(
      {
        toolkits: [board, databases, refusedListed],
        roles: [roleOn("lead", ["board.note"], "board.lead")],
      },
      KIT_DESCRIBER,
    );
    const lead = g.wear("lead");
    const shown = g.described(tendyOf(lead.caller.who));
    const text = (): string => {
      const now = g.described(tendyOf(lead.caller.who));
      return now.kind === "described" ? now.text : "";
    };
    await lead.call("board.note", PLAN);
    const one = text().includes(
      "[asks, waiting, regions, work, plan, held, comments]",
    );
    await lead.call("board.note", { ...PLAN, name: "project-order" });
    await lead.call("board.note", {
      ...PLAN,
      statements: 'Markdown("1. Bramblegate")',
    });
    expect([
      shown.kind,
      one,
      text().includes(
        "[asks, waiting, regions, work, projectOrder, plan, held, comments]",
      ),
    ]).toEqual(["described", true, true] as never);
  });

  test("on a board with a page a second note stands before the first", async () => {
    const { noter, text } = noting();
    await noter.call("board.note", PLAN);
    await noter.call("board.note", { ...PLAN, name: "project-order" });
    expect(
      text().includes(
        "[asks, waiting, projectOrder, plan, page, regions, held, comments]",
      ),
    ).toBe(true);
  });

  test("takes a name of words joined by -, and the same name again rewrites the one card", async () => {
    const { noter, text } = noting();
    await noter.call("board.note", { ...PLAN, name: "project-order" });
    const again = await noter.call("board.note", {
      ...PLAN,
      name: "project-order",
      title: "The order",
    });
    expect([
      again.kind,
      text().includes('projectOrder = Card([Title("The order"), '),
      text().includes(
        "[asks, waiting, projectOrder, page, regions, held, comments]",
      ),
    ]).toEqual(["done", true, true] as never);
  });

  test("is refused, saying what to pass, for a name that is not a note name or that names another part of the board, and the board keeps what it showed", async () => {
    const { noter, text } = noting();
    const before = text();
    const spaced = await noter.call("board.note", {
      ...PLAN,
      name: "frost plan",
    });
    const taken = await noter.call("board.note", { ...PLAN, name: "page" });
    expect([kindOf(spaced), kindOf(taken), text()]).toEqual([
      "invalid",
      "invalid",
      before,
    ]);
    expect([
      spaced.kind === "refused" && spaced.refusal.why,
      taken.kind === "refused" && taken.refusal.why,
    ]).toEqual([
      'the name "frost plan" is not a note\'s name: name a note with small letters and digits, its words joined by - and the first begun with a letter, as plan or pr-482-reads',
      'the name "page" already names a part of your board that is not a note: name the note with another word',
    ]);
  });

  test("takes a word of digits after the first, as pr-482-reads, rewrites and takes off that one card by it, and ab1 and ab-1 stay two cards", async () => {
    const { noter, text } = noting();
    const first = await noter.call("board.note", {
      ...PLAN,
      name: "pr-482-reads",
    });
    const again = await noter.call("board.note", {
      ...PLAN,
      name: "pr-482-reads",
      title: "PR 482",
    });
    const shown = text();
    const off = await noter.call("board.erase", {
      kind: "note",
      name: "pr-482-reads",
    });
    expect([
      first.kind,
      again.kind,
      shown.split("= Card([Title(").length - 1,
      shown.includes('Title("PR 482")'),
      off.kind,
      text().includes("= Card([Title("),
    ]).toEqual(["done", "done", 1, true, "done", false] as never);
    await noter.call("board.note", { ...PLAN, name: "ab1" });
    await noter.call("board.note", { ...PLAN, name: "ab-1", title: "Another" });
    expect(text().split("= Card([Title(").length - 1).toBe(2);
  });

  test("refuses a name whose first word begins with a digit, saying the rule with an example, and the board keeps what it showed", async () => {
    const { noter, text } = noting();
    const before = text();
    const digit = await noter.call("board.note", {
      ...PLAN,
      name: "482-reads",
    });
    expect([
      kindOf(digit),
      digit.kind === "refused" && digit.refusal.why,
      text(),
    ]).toEqual([
      "invalid",
      'the name "482-reads" is not a note\'s name: name a note with small letters and digits, its words joined by - and the first begun with a letter, as plan or pr-482-reads',
      before,
    ] as never);
  });

  test("refuses a note whose Fact takes an id another note's Fact has, or whose Cited names no Fact, and the board keeps what it showed", async () => {
    const { noter, text } = noting();
    const first = await noter.call("board.note", {
      ...PLAN,
      statements:
        'Fact("release", "Release", "shop.change", "change=41", "state")',
    });
    const before = text();
    const twice = await noter.call("board.note", {
      ...PLAN,
      name: "other",
      statements:
        'Fact("release", "Again", "shop.change", "change=42", "state")',
    });
    const stray = await noter.call("board.note", {
      ...PLAN,
      name: "other",
      statements: 'Cited("summary", ["shipped"], "Shipped.")',
    });
    expect([first.kind, kindOf(twice), kindOf(stray), text()]).toEqual([
      "done",
      "invalid",
      "invalid",
      before,
    ] as never);
    expect(twice.kind === "refused" && twice.refusal.why).toContain(
      'two Facts have the id "release"',
    );
    expect(stray.kind === "refused" && stray.refusal.why).toContain(
      'Cited "summary" names the Fact "shipped"',
    );
  });

  test("refuses a Fact naming a source no toolkit publishes, pointing to board.sources, as board.add refuses a region's, and the board keeps what it showed", async () => {
    const { noter, text } = noting();
    const before = text();
    const unknown = await noter.call("board.note", {
      ...PLAN,
      statements: 'Fact("gone", "Gone", "old.thing", "", "state")',
    });
    expect([kindOf(unknown), text()]).toEqual(["invalid", before]);
    expect(whyOf(unknown)).toContain(
      'the Fact "gone" reads old.thing, which no toolkit in use publishes: board.sources lists the sources a Fact can read, with what each takes',
    );
  });

  test.each(["answered", "withdrawn"] as const)(
    "a Fact on an Ask follows it when %s and marks the earlier status as stale",
    async (state) => {
      const g = gardenDescribedBy(
        {
          toolkits: [board, databases, refusedListed, messages],
          roles: [
            roleOn(
              "noter",
              [
                "board.note",
                "board.description",
                "messages.ask",
                "messages.withdraw",
              ],
              "board.garden",
            ),
          ],
        },
        KIT_DESCRIBER,
      );
      const noter = g.wear("noter");
      const asked = await noter.call("messages.ask", {
        key: "start",
        holdsUp: "the tickets",
        answerWithinMinutes: 45,
        argument: { kind: "none" },
        context: "deciding whether the tickets start",
        questions: [
          {
            question: "Start them?",
            options: [
              {
                label: "Start",
                consequence: "they start",
                lean: true,
                whole: null,
              },
              {
                label: "Wait",
                consequence: "nothing starts",
                lean: false,
                whole: null,
              },
            ],
          },
        ],
        wait: { kind: "assumption", assumption: "they start" },
      });
      const ask =
        asked.kind === "queued" && asked.condition.on.kind === "asks"
          ? asked.condition.on.asks[0]!
          : "none";
      await noter.call("board.note", {
        ...PLAN,
        statements: `root = Stack("stack", [decision, summary])\ndecision = Fact("decision", "Decision", "garden.ask", "ask=${ask}", "state")\nsummary = Cited("summary", ["decision"], "Waiting for your decision.")`,
      });
      if (ask === "none") throw new Error("no ask");
      if (state === "answered") await g.answer(ask, "Start");
      else
        await noter.call("messages.withdraw", {
          ask,
          why: "settled elsewhere",
          answeredElsewhere: null,
        });
      const described = await noter.call("board.description", {});
      const live =
        described.kind === "done"
          ? ((described.done as { readonly live?: readonly string[] }).live ??
            [])
          : [];
      expect(live).toEqual([
        `plan/decision, Decision: ${state}, kept current by Tend`,
        `plan/summary may be stale: Decision was unanswered when written, now ${state}`,
      ]);
    },
  );

  const GRAPH =
    'Graph("Who reads the list", [["rule", "Read rule", "Only hosts read it", "", "", ""], ["page", "Event page", "", "", "", ""]], [["rule", "page", "used by"]])';

  test("draws single-line and multi-statement composed notes, auto-namespaces helpers, and unnote cleans up every helper", async () => {
    const { noter, text } = noting();
    const before = text();
    const alone = await noter.call("board.note", {
      ...PLAN,
      statements: GRAPH,
    });
    const graphOnly = text();
    const composed = await noter.call("board.note", {
      name: "sync-map",
      title: "Sync pipeline",
      statements: VISUAL_KIT_RECIPES.flow.statements,
    });
    const withMap = text();
    const offMap = await noter.call("board.erase", {
      kind: "note",
      name: "sync-map",
    });
    const offPlan = await noter.call("board.erase", {
      kind: "note",
      name: "plan",
    });
    expect(alone.kind === "done" ? String(alone.done.shown) : "").toContain(
      "Reply in chat in 1-2 short lines",
    );
    expect([
      alone.kind,
      graphOnly.includes(
        `plan = Card([Title("Order of the projects"), ${GRAPH}])`,
      ),
      problemsIn(graphOnly),
      composed.kind,
      withMap.includes(
        'syncMap = Card([Title("Sync pipeline"), syncMap__root])',
      ),
      withMap.includes("syncMap__daemon = Group("),
      problemsIn(withMap),
      offMap.kind,
      offPlan.kind,
      text(),
    ]).toEqual([
      "done",
      true,
      [],
      "done",
      true,
      true,
      [],
      "done",
      "done",
      before,
    ] as never);
  });

  test("draws a Board in the note's card, its columns of cards filled from data, with no html", async () => {
    const { noter, text } = noting();
    const standup =
      'Board("Standup: cycle 33", [Column("Landed", [Card([Badge("Feature", "plain"), Title("A garden is linked anywhere"), Markdown("[#812](https://example.com/pull/812) · t-reed")])], "plain"), Column("In review", [], "plain")])';
    const drawn = await noter.call("board.note", {
      ...PLAN,
      statements: standup,
    });
    expect([
      drawn.kind,
      text().includes(
        `plan = Card([Title("Order of the projects"), ${standup}])`,
      ),
      problemsIn(text()),
    ]).toEqual(["done", true, []] as never);
  });

  test("every recipe in VISUAL_KIT_RECIPES draws cleanly through board.note with zero problems", async () => {
    const { noter, text } = noting();
    for (const [id, recipe] of Object.entries(VISUAL_KIT_RECIPES)) {
      const drawn = await noter.call("board.note", {
        name: `recipe-${id}`,
        title: recipe.title,
        statements: recipe.statements,
      });
      expect([id, drawn.kind === "refused", problemsIn(text())]).toEqual([
        id,
        false,
        [],
      ] as never);
    }
  });

  test("board.kit answers concise syntax and recipes for each topic", async () => {
    const g = gardenDescribedBy(
      {
        toolkits: [board, databases, refusedListed],
        roles: [roleOn("noter", ["board.note", "board.kit"], "board.garden")],
      },
      KIT_DESCRIBER,
    );
    const noter = g.wear("noter");
    const diagram = await noter.call("board.kit", { topic: "diagram" });
    const all = await noter.call("board.kit", { topic: "all" });
    expect([diagram.kind, all.kind]).toEqual(["done", "done"]);
    expect(diagram.kind === "done" ? String(diagram.done.kit) : "").toContain(
      "Diagram(name, kind:",
    );
    expect(all.kind === "done" ? String(all.done.kit) : "").toContain(
      "## branches",
    );
  });

  test("refuses non-note chrome parts, ASCII diagrams in Markdown, and invalid graphs, and the board keeps what it showed", async () => {
    const { noter, text } = noting();
    const before = text();
    const whyOf = (answer: Answer): string =>
      answer.kind === "refused" ? answer.refusal.why : "";
    const chrome = await noter.call("board.note", {
      ...PLAN,
      statements: "Head([Strips()])",
    });
    const ascii = await noter.call("board.note", {
      ...PLAN,
      statements: 'Markdown("┌───┐\\n│ A │\\n└───┘")',
    });
    const named = await noter.call("board.note", {
      ...PLAN,
      statements: "page",
    });
    const twice = await noter.call("board.note", {
      ...PLAN,
      statements:
        'Graph("G", [["a", "A", "", "", "", ""], ["b", "B", "", "", "", ""]], [["a", "b", ""], ["a", "b", ""]])',
    });
    expect([
      [chrome, ascii, named, twice].map(kindOf),
      whyOf(chrome).includes("is not a note part"),
      whyOf(ascii).includes("Diagram(...)"),
      whyOf(twice).includes("the edge from a to b is given twice"),
      text(),
    ]).toEqual([
      ["invalid", "invalid", "invalid", "invalid"],
      true,
      true,
      true,
      before,
    ] as never);
  });

  test("keeps no control or direction characters in a note's title", async () => {
    const { noter, text } = noting();
    await noter.call("board.note", {
      ...PLAN,
      title: "Order\u202e of\u0000 the\u200b projects",
    });
    expect(
      text().includes('plan = Card([Title("Order of the projects"), '),
    ).toBe(true);
  });

  test("board.erase takes a note off, its card and its place, and the board shows what it showed before the note; a name that is no note of the board is refused with the notes it holds", async () => {
    const { g, noter, tendy, text } = noting();
    const none = await noter.call("board.erase", {
      kind: "note",
      name: "plan",
    });
    const before = text();
    await noter.call("board.note", PLAN);
    await noter.call("board.note", { ...PLAN, name: "project-order" });
    const unknown = await noter.call("board.erase", {
      kind: "note",
      name: "frost",
    });
    const page = await noter.call("board.erase", {
      kind: "note",
      name: "page",
    });
    const off = await noter.call("board.erase", {
      kind: "note",
      name: "project-order",
    });
    const last = await noter.call("board.erase", {
      kind: "note",
      name: "plan",
    });
    expect(
      [none, unknown, page].map((one) => [
        kindOf(one),
        one.kind === "refused" && one.refusal.why,
      ]),
    ).toEqual([
      ["invalid", 'your board holds no note, so "plan" is not taken off'],
      [
        "invalid",
        '"frost" is not a note of your board: its notes are plan, project-order',
      ],
      [
        "invalid",
        '"page" is not a note of your board: its notes are plan, project-order',
      ],
    ] as never);
    expect([off.kind, last.kind, text(), g.board(tendy).proposals]).toEqual([
      "done",
      "done",
      before,
      [],
    ] as never);
  });

  const EXPLAIN =
    'Explain(["Rows in Moss now hang by their number.", "tested"], [], [], [["A crew hangs rows in the order shown.", "tested"]], [], ["Whether the phone list follows."], [], [])';

  test("draws an Explain in the note's card, beside Tables and Graphs, with no problems", async () => {
    const { noter, text } = noting();
    const drawn = await noter.call("board.note", {
      ...PLAN,
      statements: `${EXPLAIN}, ${GRAPH}`,
    });
    expect([
      drawn.kind,
      text().includes(
        `plan = Card([Title("Order of the projects"), ${EXPLAIN}, ${GRAPH}])`,
      ),
      problemsIn(text()),
    ]).toEqual(["done", true, []] as never);
  });

  test("refuses an Explain past its limits, naming every fault with its field, and the board keeps what it showed", async () => {
    const { noter, text } = noting();
    const before = text();
    const essay = await noter.call("board.note", {
      ...PLAN,
      statements:
        'Explain(["Rows hang by number. Fern sees it.", "tested"], [], [["One.", "tested"], ["Two.", "tested"], ["Three.", "tested"], ["Four.", "tested"]], [], [], [], [], [])',
    });
    const why = whyOf(essay);
    expect([
      kindOf(essay),
      why.includes('Explain "finding": the finding is one sentence'),
      why.includes(
        'Explain "context": context is at most 3 sentences, and this one holds 4',
      ),
      text(),
    ]).toEqual(["invalid", true, true, before] as never);
  });

  test("either drawing tool gives the visual-kit skill once, even when the role has only board.describe", () => {
    const held = (...tools: string[]) => {
      const drawer = role("drawer", tools);
      return roleHeld(
        {
          role: () => drawer,
          toolkit: (id) => (id === board.id ? board : null),
        },
        drawer.id,
      );
    };
    for (const tools of [
      ["board.note"],
      ["board.describe"],
      ["board.note", "board.describe"],
    ]) {
      const { skills } = held(...tools);
      expect(skills.map((skill) => String(skill.name))).toEqual(["visual-kit"]);
      const description = skillDescription(skills[0]!);
      expect(description).toContain("before replying in chat");
      expect(description).not.toContain("board.note");
    }
    expect(held("board.page").skills).toEqual([]);
    expect(board.tools.describe.says).toContain("visual-kit");
  });

  test("board.note tells a Tendy when to draw first and leaves composition recipes to the skill and board.kit", () => {
    const says = board.tools.note.says;
    expect(says).toContain("without waiting to be asked");
    expect(says).toContain("quick clarifications");
    expect(says).toContain("visual-kit");
    expect(says).toContain("board.kit");
    expect(says).not.toContain("Diagram(name,");
  });

  test("their words: board.note names the Explain, its fields in order and its three marks, and says the chat then points in one line and repeats nothing", () => {
    const says = board.tools.note.says;
    const order = [
      "finding",
      "questions",
      "context",
      "uses",
      "change",
      "open",
      "risks",
      "untested",
    ].map((field) => says.indexOf(`${field}, `));
    expect([
      says.includes("Explain("),
      order.every(
        (at, index) => at > -1 && (index === 0 || at > order[index - 1]!),
      ),
      ['"read in code"', '"tested"', '"assumed"'].every((mark) =>
        says.includes(mark),
      ),
      says.includes(
        "then say in chat, in one line, only what you need from the person, and nothing of what is drawn again",
      ),
      /legend/i.test(says),
    ]).toEqual([true, true, true, true, false]);
  });

  test("their words: board.note draws a question as an Ask beside what it is about, raised as the Tendy's ask, never as words in an Explain, and names what is not an Explain", () => {
    const says = board.tools.note.says;
    expect([
      says.includes(
        "A question only the person can answer is an Ask, its own statement beside what it is about",
      ),
      says.includes("Writing the note raises it as your ask"),
      says.includes("decisions,"),
      says.includes(
        "Steps, or what waits on what, are a Graph and many like things a Table, not an Explain",
      ),
    ]).toEqual([true, true, false, true]);
  });

  test("their words: board.erase takes off a note whose work is done, a page, a drawing or a region, with nothing for the person to keep, and board.note names it", () => {
    const says = board.tools.erase.says;
    expect([
      says.includes("when the work it was for is done"),
      says.includes("a note, a page, a drawing or a region"),
      says.includes("no proposal"),
      board.tools.note.says.includes("board.erase"),
    ]).toEqual([true, true, true, true]);
  });
});

describe("the parts a Tendy hands its data to", () => {
  test("board.describe names a Table and a Graph with examples, a Table of plain rows and one of folded groups, says never to write html for them, when to draw a Graph, and that a tone stands only beside a state in words; no legend is named", () => {
    const says = board.tools.describe.says;
    expect([
      DATA_EXAMPLES.map((example) => says.includes(example)),
      ["Table(", "Graph(", "Explain("].map((part) =>
        DATA_EXAMPLES.some((example) => example.includes(part)),
      ),
      DATA_EXAMPLES.filter((example) => example.includes("Table(")).map(
        (example) => example.endsWith("true)"),
      ),
      says.includes("never write html for it"),
      says.includes("draw a Graph, not a Table"),
      says.includes("at most three words"),
      says.includes("a tone never stands alone"),
      /legend/i.test(says),
      says.includes("A Table never shows what stacks on or waits on what"),
      says.includes("one to three words, never more"),
      says.includes(
        "what blocks it is an edge or the line, never more words in the state",
      ),
    ]).toEqual([
      [true, true, true, true],
      [true, true, true],
      [false, true],
      true,
      true,
      true,
      true,
      false,
      true,
      true,
      true,
    ]);
  });

  test("board.describe names the settings parts, a row, a garden's settings, a job's section, the toolkits' jobs and the page, with an example the kit draws with no problems", () => {
    const says = board.tools.describe.says;
    expect([
      [
        "SettingRow(garden, id)",
        "GardenSettings(garden, shows)",
        "SettingsPage(",
        "JobSection(job)",
        "ToolkitJobs()",
        SETTINGS_EXAMPLE,
      ].map((named) => says.includes(named)),
      problemsIn(`root = Stack("stack", [merging])\n${SETTINGS_EXAMPLE}`),
    ]).toEqual([[true, true, true, true, true, true], []]);
  });

  test("each example is drawn by the kit with no problems", () => {
    const names = DATA_EXAMPLES.map((example) =>
      example.slice(0, example.indexOf(" =")),
    );
    expect(
      problemsIn(
        [`root = Stack("stack", [${names.join(", ")}])`, ...DATA_EXAMPLES].join(
          "\n",
        ),
      ),
    ).toEqual([]);
  });
});

describe("board.sources", () => {
  const toolNamed = (name: string) =>
    Object.entries(board.tools).find(([one]) => one === name)?.[1] ?? {
      says: "",
      onlyReads: false,
    };

  test("answers every source a toolkit publishes, with its toolkit's name, the parameters it takes, the fields its rows carry and the components that draw it, and no source of Tend's own", async () => {
    const g = garden({
      toolkits: [board, databases, refusedListed],
      roles: [role("reader", ["board.sources"])],
    });
    const answer = await g.wear("reader").call("board.sources", {});
    const rows =
      "a list of rows, each with an id, a title, a line of facts, a status word and its tone, a group it stands in, tags, a link, a progress, a garden it opens and presses";
    expect(answer).toEqual(
      done("sources", [
        {
          source: "databases.leases",
          toolkit: "Databases",
          params: "none",
          rows,
          drawnBy: ["bound-list", "bound-columns", "bound-gardens"],
        },
        {
          source: "safety-rules.refused",
          toolkit: "Safety rules",
          params: "none",
          rows,
          drawnBy: ["bound-list", "bound-columns", "bound-gardens"],
        },
      ]),
    );
  });

  test("its words make it the call a Tendy makes before board.add to show data, and board.page and board.draw send rows of data there", () => {
    const sentThere =
      "A page is words; rows that change are a source: for anything that is rows of data, read board.sources and add a region that shows one with board.add.";
    expect([
      toolNamed("sources").says.startsWith(
        "Answers every source a board can show",
      ),
      toolNamed("sources").says.includes("before board.add"),
      toolNamed("sources").onlyReads,
      [board.tools.page, board.tools.scripted, board.tools.draw].map((tool) =>
        tool.says.includes(sentThere),
      ),
    ]).toEqual([true, true, true, [true, true, true]]);
  });

  test("bound-columns is a component board.add takes, shown from a source a toolkit publishes, and its words say it draws the rows as cards in columns by their group", () => {
    expect([
      COMPONENTS["bound-columns" as keyof typeof COMPONENTS],
      board.tools.add.says.includes(
        "bound-columns shows a source a toolkit publishes",
      ),
      board.tools.add.says.includes(
        "bound-columns draws its rows as cards in a column for each group",
      ),
    ]).toEqual(["list", true, true]);
  });
});

describe("board.link", () => {
  test("the Gardener discovers and links a Reader's named progress note without copying it", async () => {
    const g = gardenDescribedBy(
      {
        toolkits: [board, gardenToolkit, refusedListed],
        roles: [gardener, reader],
      },
      KIT_DESCRIBER,
    );
    const parent = g.tendOf(g.home);
    const child = g.wear("reader");
    const parentId = tendyOf(parent.caller.who);
    const childId = tendyOf(child.caller.who);
    const entry = g.roster.roster().entries.find((one) => one.id === childId)!;
    g.roster.put({ ...entry, parent: parentId });
    expect(
      kindOf(
        await child.call("board.note", {
          name: "build-plan",
          title: "Build plan",
          statements: 'Markdown("First slice ready.")',
        }),
      ),
    ).toBe("done");
    expect(JSON.stringify(await parent.call("garden.peers", {}))).toContain(
      childId,
    );
    const discovered = await parent.call("board.component", { tendy: childId });
    expect(discovered).toMatchObject({
      kind: "done",
      done: { notes: ["build-plan"] },
    });
    const parentBefore = g.described(parentId);
    const input = {
      region: "progress",
      tendy: childId,
      childNote: "build-plan",
    };
    expect(await parent.call("board.link", input)).toMatchObject({
      kind: "done",
    });
    expect(
      g.board(parentId).template.regions.some((one) => one.id === "progress"),
    ).toBe(false);
    expect(kindOf(g.lock(parentId))).toBe("done");
    expect(
      g.board(parentId).template.regions.find((one) => one.id === "progress"),
    ).toEqual({
      id: "progress",
      title: null,
      component: ComponentId.spelled("board.note-link"),
      params: { garden: childId, note: "build-plan" },
    });
    expect(g.described(parentId)).toEqual(parentBefore);
    const older = {
      ...parent,
      board: (id: TendyId) => {
        const read = parent.board(id);
        return read.kind === "board"
          ? { kind: "board" as const, kept: read.kept, shown: read.shown }
          : read;
      },
    };
    expect(
      await board.tools.component.call(older, { tendy: childId }),
    ).toMatchObject({ kind: "done", done: { notes: null } });
    const unavailable = await board.tools.link.call(older, input);
    expect(kindOf(unavailable)).toBe("unreachable");
    expect(whyOf(unavailable)).toContain("Update Tend");
    expect(
      kindOf(
        await child.call("board.note", {
          name: "build-plan",
          title: "Build plan",
          statements: 'Markdown("All slices ready.")',
        }),
      ),
    ).toBe("done");
    expect(g.described(parentId)).toEqual(parentBefore);
    expect(
      kindOf(
        await parent.call("board.link", { ...input, childRegion: "canvas" }),
      ),
    ).toBe("invalid");
    expect(
      kindOf(
        await parent.call("board.link", { ...input, childNote: "missing" }),
      ),
    ).toBe("invalid");
    expect(
      kindOf(
        await parent.call("board.erase", { kind: "region", name: "progress" }),
      ),
    ).toBe("done");
    expect(child.board(childId)).toMatchObject({
      kind: "board",
      notes: ["build-plan"],
    });
    expect(
      kindOf(
        await child.call("board.erase", { kind: "note", name: "build-plan" }),
      ),
    ).toBe("done");
    expect(
      await parent.call("board.component", { tendy: childId }),
    ).toMatchObject({ kind: "done", done: { notes: [] } });
    expect(kindOf(await parent.call("board.link", input))).toBe("invalid");
    g.roster.put({ ...entry, parent: null });
    expect(kindOf(await parent.call("board.link", input))).toBe("invalid");
  });

  test("discovers kept IDs, refuses peers and names, proposes and drops or keeps a minimal reference, then unlinks without changing the child", async () => {
    const g = garden({
      toolkits: [board, refusedListed],
      roles: [role("linker", ["board.component", "board.link", "board.erase"])],
    });
    const parent = g.wear("linker");
    const child = g.wear("linker");
    const parentId = tendyOf(parent.caller.who);
    const childId = tendyOf(child.caller.who);
    const entry = g.roster.roster().entries.find((one) => one.id === childId)!;
    const childBefore = g.board(childId);
    const childRegion = childBefore.template.regions[0]!.id;
    const input = { region: "progress", tendy: childId, childRegion };
    g.roster.put({ ...entry, parent: null });
    expect(kindOf(await parent.call("board.link", input))).toBe("invalid");
    g.roster.put({ ...entry, parent: parentId });
    expect(
      kindOf(await parent.call("board.component", { tendy: childId })),
    ).toBe("done");
    expect(
      kindOf(await parent.call("board.link", { ...input, tendy: entry.name })),
    ).toBe("invalid");
    expect(
      kindOf(
        await parent.call("board.link", { ...input, childRegion: "missing" }),
      ),
    ).toBe("invalid");
    expect(await parent.call("board.link", input)).toMatchObject({
      kind: "done",
    });
    expect(
      g.board(parentId).template.regions.some((one) => one.id === "progress"),
    ).toBe(false);
    const proposal = g.board(parentId).proposals[0]!;
    expect(kindOf(g.drop(parentId, proposal.id))).toBe("done");
    expect(g.board(parentId).proposals).toEqual([]);
    expect(await parent.call("board.link", input)).toMatchObject({
      kind: "done",
    });
    expect(kindOf(g.lock(parentId))).toBe("done");
    expect(
      g.board(parentId).template.regions.find((one) => one.id === "progress"),
    ).toEqual({
      id: "progress",
      title: null,
      component: ComponentId.spelled("board.link"),
      params: { garden: childId, region: childRegion },
    });
    expect(
      kindOf(
        await parent.call("board.erase", { kind: "region", name: "progress" }),
      ),
    ).toBe("done");
    expect(
      g.board(parentId).template.regions.some((one) => one.id === "progress"),
    ).toBe(false);
    expect(g.board(childId)).toEqual(childBefore);
    const restricted = planted().wear("blind");
    expect(kindOf(await restricted.call("board.link", input))).not.toBe("done");
  });
});

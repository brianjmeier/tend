import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, within } from "@testing-library/react";

import {
  answered,
  fakeClient,
} from "../../../../../../packages/client/src/fake";
import {
  answersOf,
  questionsOf,
  withQuestions,
  CallId,
  TendyId,
} from "../../../../../../packages/protocol/src/index";
import { fixture } from "../../../../../../packages/view/src/fake";
import type { Act, Data } from "../../../../../../packages/view/src/index";
import {
  drawnLive,
  drawnLiveAt,
  drawnLiveCalling,
} from "../../../../test-support/descriptions/seen-live";
import { GATHER_MS } from "../../../transcript/live-words";

afterEach(cleanup);

const statusIn = (inside: Element): string =>
  inside.querySelector("[data-plot-status]")?.textContent ?? "";

const open = (tendy: string): Act => ({
  kind: "open",
  subject: { kind: "tendy", tendy: TendyId.spelled(tendy) },
});

test("a Plot shows its garden's Tendy, role, how long it has grown, and is itself the press that steps in, named by its garden, with no Step in row", () => {
  const { view, seen } = drawnLive(
    'root = Stack("stack", [Plot("t-moss", [])])',
    fixture(),
  );
  const plot = within(view.getByRole("article"));
  expect(plot.getByText("Builder")).toBeTruthy();
  expect(statusIn(view.getByRole("article"))).toBe("Working 3 questions 10m");
  expect(
    view.container.querySelector('[data-sprite="role-1"][data-pose="working"]'),
  ).not.toBeNull();
  expect(plot.getByRole("heading", { name: "Moss" })).toBeTruthy();
  expect(plot.queryByRole("button", { name: "Step in" })).toBeNull();
  fireEvent.click(plot.getByRole("button", { name: "Moss" }));
  expect(seen.acts).toEqual([open("t-moss")]);
});

test("a Plot has one line for each ask waiting anywhere inside its garden, naming who asks and what kind of ask without quoting it, and pressing one opens the garden that asks", () => {
  const { view, seen } = drawnLive(
    'root = Stack("stack", [Plot("t-moss", [])])',
    fixture(),
  );
  const plot = within(view.getByRole("article"));
  fireEvent.click(
    plot.getByRole("button", {
      name: "Maple asks: Let Maple run bun install?",
    }),
  );
  expect(
    plot.getByRole("button", {
      name: "Linden asks: Cap per endpoint, or per plan?",
    }),
  ).toBeTruthy();
  expect(seen.acts).toEqual([
    {
      kind: "ask",
      tendy: TendyId.spelled("t-calm-moth"),
      ask: CallId.spelled("ask-gate"),
    },
  ]);
});

test("past two waiting questions a Plot says how many more wait inside", () => {
  const data = fixture();
  const [cap] = data.asks;
  const more: Data = {
    ...data,
    asks: [
      ...data.asks,
      {
        ...cap!,
        id: CallId.spelled("ask-more"),
        from: TendyId.spelled("t-dusk-otter"),
      },
    ],
    tendies: data.tendies,
    waiting: [],
  };
  const { view } = drawnLive(
    'root = Stack("stack", [Plot("t-moss", [])])',
    more,
  );
  expect(view.getAllByRole("button", { name: / asks: / })).toHaveLength(2);
  expect(view.getByText("and 1 more inside")).toBeTruthy();
});

test("a Plot lists a Tendy's own questions before the asks Tend raised in its name, so the question that matters is never behind the count of more", () => {
  const data = fixture();
  const cap = data.asks.find((ask) => ask.id === "ask-cap")!;
  const safety = (id: string, question: string) => ({
    ...cap,
    id: CallId.spelled(id),
    key: id,
    askedBy: "safety" as const,
    wants: withQuestions(cap.wants, [{ ...questionsOf(cap)[0]!, question }]),
  });
  const asks = [
    safety("ask-jam", "Let the jam run?"),
    safety("ask-fig", "Let the fig run?"),
    ...data.asks,
  ];
  const { view } = drawnLive('root = Stack("stack", [Plot("t-moss", [])])', {
    ...data,
    asks,
    tendies: data.tendies,
    waiting: [],
  });
  expect(
    view
      .getAllByRole("button", { name: / asks: / })
      .map((line) => line.textContent),
  ).toEqual([
    "Linden asks: Cap per endpoint, or per plan?",
    "Maple asks: Let Maple run bun install?",
  ]);
  expect(view.getByText("and 2 more inside")).toBeTruthy();
});

test("a Plot holds its Ties, and a garden with nothing waiting has no need lines", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Plot("t-fern", [Tie("waits for the rate limiter to land", "t-reed")])])',
    fixture(),
  );
  const plot = within(view.getByRole("article"));
  expect(statusIn(view.getByRole("article"))).toBe("Working · quiet 18 min");
  expect(plot.queryByRole("button", { name: / asks: / })).toBeNull();
  expect(
    plot.getByRole("button", { name: "Open Thistle's garden" }),
  ).toBeTruthy();
});

test("a Plot of a garden that is not here draws one plain line in words, with no id", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Plot("t-nobody", [])])',
    fixture(),
  );
  expect(view.queryByRole("article")).toBeNull();
  expect([
    view.container.querySelector("[data-unread]")?.textContent,
    view.queryByText("t-nobody"),
  ]).toEqual(["That garden is no longer there.", null]);
});

const linesOf = (data: Data): readonly string[] =>
  [
    ...drawnLive(
      'root = Stack("stack", [Plot("t-moss", [])])',
      data,
    ).view.container.querySelectorAll("article button"),
  ]
    .map((line) => line.textContent ?? "")
    .filter((words) => words.includes(" asks: "))
    .sort();

test("a Plot's line says who asks and the question itself, whatever kind of answer it takes", () => {
  const data = fixture();
  const [cap, gate] = data.asks;
  const asking: Data = {
    ...data,
    asks: [
      {
        ...cap!,
        wants: withQuestions(
          cap!.wants,
          questionsOf(cap!).map((question) => ({
            ...question,
            options: [],
            ownWords: "shown",
          })),
        ),
      },
      {
        ...gate!,
        wants: { ...answersOf(gate!.wants)!, kind: "secret", signIn: null },
      },
    ],
  };
  const signing: Data = {
    ...data,
    asks: [
      {
        ...gate!,
        wants: {
          ...answersOf(gate!.wants)!,
          kind: "signIn",
          url: "https://sign.invalid/",
        },
      },
    ],
  };
  expect([...linesOf(asking), ...linesOf(signing)]).toEqual([
    "Linden asks: Cap per endpoint, or per plan?",
    "Maple asks: Let Maple run bun install?",
    "Maple asks: Let Maple run bun install?",
  ]);
});

test("a Plot names its Tendy's role in quiet words under its name, with no coloured chip", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Plot("t-moss", [])])',
    fixture(),
  );
  const plot = view.getByRole("article");
  expect([
    plot.querySelector("[data-role-chip]"),
    plot.querySelector("[data-plot-who]")?.textContent,
  ]).toEqual([null, "Builder"]);
});

test("a call that waits inside a garden is one line on its plot, not drawn there in full, and steps into the garden it is about", () => {
  const data = fixture();
  const { view, seen } = drawnLive(
    'root = Stack("stack", [Plot("t-moss", [])])',
    { ...data, asks: [] },
  );
  const plot = within(view.getByRole("article"));
  expect(
    plot
      .getAllByRole("button")
      .map((line) => line.textContent)
      .filter((words) => words !== ""),
  ).toEqual([
    "Rename Thistle was refused on devbox: Thistle has ended on devbox",
    "Words to Thistle waits for the link to devbox",
  ]);
  fireEvent.click(
    plot.getByRole("button", {
      name: "Rename Thistle was refused on devbox: Thistle has ended on devbox",
    }),
  );
  expect(seen.acts).toEqual([open("t-reed")]);
});

test("a link in the reason another machine gave is its words on the line, never a link", () => {
  const data = fixture();
  const { view } = drawnLive('root = Stack("stack", [Plot("t-moss", [])])', {
    ...data,
    asks: [],
    waiting: JSON.parse(
      JSON.stringify(data.waiting).replaceAll(
        "Thistle has ended on devbox",
        "read [the notes](https://example.org/notes)",
      ),
    ),
  });
  const plot = within(view.getByRole("article"));
  expect(
    plot.getByRole("button", {
      name: "Rename Thistle was refused on devbox: read the notes",
    }),
  ).toBeTruthy();
  expect(plot.queryByRole("link")).toBeNull();
});

test("a call that only waits for a machine's link is a quiet line, not one that waits on you", () => {
  const data = fixture();
  const { view } = drawnLive('root = Stack("stack", [Plot("t-moss", [])])', {
    ...data,
    asks: [],
    tendies: data.tendies,
    waiting: data.waiting.slice(0, 1),
  });
  const line = within(view.getByRole("article")).getByRole("button", {
    name: "Words to Thistle waits for the link to devbox",
  });
  expect(line.className.includes("text-waits-text")).toBe(false);
});

test("a need line carries the alert glyph in the colour that means waits on you, not a small dot", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Plot("t-moss", [])])',
    fixture(),
  );
  const line = within(view.getByRole("article")).getByRole("button", {
    name: "Linden asks: Cap per endpoint, or per plan?",
  });
  expect([
    line.querySelector("[data-alert-mark]")?.className.includes("bg-waits"),
    line.querySelector("[data-state]"),
  ]).toEqual([true, null]);
});

const standingOn = (
  data: Data,
  tendies: readonly string[],
  line: string,
): Data => ({
  ...data,
  tendies: data.tendies.map((tendy) =>
    tendies.includes(tendy.id)
      ? {
          ...tendy,
          standing: { kind: "set", line, at: "2026-11-11T11:27:00.000Z" },
        }
      : tendy,
  ),
});

const WHOLE_STANDING =
  "Staking the tomatoes in the long bed, two rows left before the first frost comes";

test("a plot resolves a reference inside its own garden and keeps that press separate from opening the garden", async () => {
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "words.find": ({ garden, texts }) =>
        answered({
          found:
            garden === "t-moss" && texts.some((text) => text.includes("LEAF-3"))
              ? [
                  {
                    said: "LEAF-3",
                    chip: { words: "done", tone: "ok" },
                    card: 'root = Stack("stack", [Text("All planted")])',
                    url: null,
                  },
                ]
              : [],
          plain: [],
        }),
      "words.open": () => answered({ kind: "original" }),
    },
  });
  const data = standingOn(fixture(), ["t-moss"], "Planted LEAF-3");
  const { view, seen, clock } = drawnLiveCalling(
    'root = Stack("stack", [Plot("t-moss", [])])',
    data,
    client.call,
  );
  await act(async () => clock.advance(GATHER_MS));
  const plot = view.getByRole("article");
  const chip = plot.querySelector<HTMLElement>('[data-live-word="LEAF-3"]');
  expect(chip).not.toBeNull();
  expect(chip!.closest("p")?.textContent).toContain("3m ago");
  await act(async () => {
    fireEvent.click(chip!);
  });
  const opened = {
    kind: "openWord",
    garden: TendyId.spelled("t-moss"),
    said: "LEAF-3",
  } as const;
  expect(seen.acts).toEqual([opened]);
  fireEvent.click(within(plot).getByRole("button", { name: "Moss" }));
  expect(seen.acts).toEqual([opened, open("t-moss")]);
});

const LONG_LAST_MESSAGE = [
  "Slice 4 is done. Here is what changed:",
  "",
  ...Array.from(
    { length: 24 },
    (_, at) => `- **Bed ${at + 1}** was watered and staked.`,
  ),
  "```ts",
  "const beds = rows.map((row) => row.bed)",
  "```",
].join("\n");

test("a Tendy that said where it stands shows that line with its age on its card on Home, in Home's rows and on its lead's board", () => {
  const data = standingOn(
    fixture(),
    ["t-moss", "t-dusk-otter"],
    "Walking the beds before the frost",
  );
  const said = "Walking the beds before the frost · 3m ago";
  const tagOf = (text: string, inside: () => HTMLElement): string => {
    const tag = within(inside()).getByText(text).tagName;
    cleanup();
    return tag;
  };
  const drawnOn = (text: string) => drawnLive(text, data).view;
  expect([
    tagOf(said, () =>
      drawnOn('root = Stack("stack", [Plot("t-moss", [])])').getByRole(
        "article",
      ),
    ),
    tagOf(
      said,
      () =>
        drawnOn(
          'root = Stack("stack", [Plots("Growing here", "rows")])',
        ).getAllByRole("article")[0]!,
    ),
    tagOf(
      said,
      () =>
        drawnLiveAt(
          'root = Stack("stack", [Tendies("Working here")])',
          data,
          TendyId.spelled("t-moss"),
        ).view.container.querySelector(
          '[data-column="idle"] article',
        ) as HTMLElement,
    ),
  ]).toEqual(["P", "P", "P"]);
});

test("a Tendy that said where it stands is given its time once on its card, by that line, and the state line under it names no time", () => {
  const data = standingOn(
    fixture(),
    ["t-moss"],
    "Walking the beds before the frost",
  );
  const card = drawnLive(
    'root = Stack("stack", [Plot("t-moss", [])])',
    data,
  ).view.getByRole("article");
  expect(
    [...card.querySelectorAll("p")].map((line) => line.textContent),
  ).toEqual([
    "Working 3 questions",
    "Walking the beds before the frost · 3m ago",
  ]);
});

test("a Tendy with no standing shows its state words on its card and none of its last message, however long", () => {
  const data: Data = {
    ...fixture(),
    tendies: fixture().tendies.map((tendy) =>
      tendy.id === "t-moss" ? { ...tendy, line: LONG_LAST_MESSAGE } : tendy,
    ),
  };
  const card = drawnLive(
    'root = Stack("stack", [Plot("t-moss", [])])',
    data,
  ).view.getByRole("article");
  const text = card.textContent ?? "";
  expect([
    card.querySelector("[data-plot-status]")?.tagName,
    text.includes("Slice 4 is done"),
    text.includes("Bed 1"),
    text.includes("const beds"),
  ]).toEqual(["P", false, false, false]);
});

test("an 80-character standing with its age is whole on a card, wrapping at any width rather than cut", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Plot("t-moss", [])])',
    standingOn(fixture(), ["t-moss"], WHOLE_STANDING),
  );
  const line = within(view.getByRole("article")).getByText(
    `${WHOLE_STANDING} · 3m ago`,
  );
  const classes = line.className.split(" ");
  expect([
    WHOLE_STANDING.length,
    classes.includes("[overflow-wrap:anywhere]"),
    classes.some(
      (one) =>
        one.includes("truncate") ||
        one.includes("line-clamp") ||
        one.includes("nowrap"),
    ),
  ]).toEqual([80, true, false]);
});

test("a card, a row and a Tendies column count their age from when the Tendy last acted, not when it started", () => {
  const given = fixture();
  const acted = (state: Data["tendies"][number]["state"]): Data => ({
    ...given,
    tendies: given.tendies.map((one) =>
      one.id === "t-moss" || one.id === "t-dusk-otter"
        ? {
            ...one,
            state,
            startedAt: "2026-11-10T19:30:00.000Z",
            activeAt: "2026-11-11T11:29:00.000Z",
          }
        : one,
    ),
  });
  const seenPlot = drawnLive(
    'root = Stack("stack", [Plot("t-moss", [])])',
    acted({ kind: "idle" }),
  ).view;
  const idleCard = statusIn(seenPlot.getByRole("article"));
  cleanup();
  const seenRows = drawnLive(
    'root = Stack("stack", [Plots("Growing here", "rows")])',
    acted({ kind: "idle" }),
  ).view;
  const idleRow = statusIn(seenRows.getAllByRole("article")[0]!);
  cleanup();
  const seenWorking = drawnLive(
    'root = Stack("stack", [Plot("t-moss", [])])',
    acted({ kind: "working", verb: "Reading", silentFor: null }),
  ).view;
  const workingCard = statusIn(seenWorking.getByRole("article"));
  cleanup();
  const seenTendies = drawnLiveAt(
    'root = Stack("stack", [Tendies("Working here")])',
    acted({ kind: "idle" }),
    TendyId.spelled("t-moss"),
  ).view;
  const willowLine = statusIn(
    seenTendies.container.querySelector('[data-column="idle"] article')!,
  );
  expect([idleCard, idleRow, workingCard, willowLine]).toEqual([
    "Idle 3 questions 1m",
    "Idle 3 questions 1m",
    "Working 3 questions 1m",
    "1m",
  ]);
});

test("a plot names a different machine and omits the local machine already named on the board", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Plots("Growing here", "cards")])',
    fixture(),
    TendyId.spelled("t-fern"),
  );
  const poppy = view.getAllByRole("article")[0]!;
  expect(within(poppy).getByText("devbox")).toBeTruthy();
  cleanup();
  const moss = drawnLive(
    'root = Stack("stack", [Plot("t-moss", [])])',
    fixture(),
  ).view.getByRole("article");
  expect(within(moss).queryByText("this machine")).toBeNull();
  expect(statusIn(moss)).toBe("Working 3 questions 10m");
});

test("on a pointer screen a plot puts its role and full status quietly under its name, and its message press is one glyph in the corner, with no visible Say… row", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Plot("t-moss", [])])',
    fixture(),
  );
  const plot = view.getByRole("article");
  const under = within(plot).getByRole("heading", {
    name: "Moss",
  }).nextElementSibling!;
  const say = within(plot).getByRole("button", { name: "Say…" });
  expect([
    under.textContent,
    say.textContent,
    say.className.split(" ").includes("absolute"),
    say.querySelector("svg") !== null,
  ]).toEqual(["Builder Working 3 questions 10m", "", true, true]);
});

test("rows on a pointer screen keep each Tendy's name in one column of the same width, so they line up down a wide board", () => {
  const { view } = drawnLive(
    'root = Stack("stack", [Plots("Growing here", "rows")])',
    fixture(),
  );
  const widths = view.getAllByRole("article").map((row) =>
    row
      .querySelector("[data-plot-identity]")!
      .className.split(" ")
      .filter((one) => one.startsWith("@"))
      .join(" "),
  );
  expect([new Set(widths).size, widths[0] !== ""]).toEqual([1, true]);
});

test("on a pointer screen a question that waits on you stands on a card and ends in a chevron, and a quiet line stands on none", () => {
  const lineIn = (data: Data, name: string): HTMLElement =>
    within(
      drawnLive(
        'root = Stack("stack", [Plot("t-moss", [])])',
        data,
      ).view.getByRole("article"),
    ).getByRole("button", { name });
  const asks = lineIn(fixture(), "Linden asks: Cap per endpoint, or per plan?");
  const [carded, glyph] = [
    asks.className.split(" ").includes("bg-card"),
    [...asks.querySelectorAll("svg")].at(-1)?.getAttribute("data-glyph"),
  ];
  cleanup();
  const quiet = lineIn(
    { ...fixture(), asks: [] },
    "Words to Thistle waits for the link to devbox",
  );
  expect([
    carded,
    glyph,
    quiet.className.split(" ").includes("bg-card"),
  ]).toEqual([true, "chevron_r", false]);
});

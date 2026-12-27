import "../../../../test-support/dom";

import { afterEach, expect, spyOn, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";

import {
  answered,
  fakeClient,
} from "../../../../../../packages/client/src/fake";

import {
  lockedBoard,
  own,
  TendyId,
  type Json,
  type SourceRead,
} from "../../../../../../packages/protocol/src/index";
import { startingBoard } from "../../../../../../packages/protocol/test-support/garden-boards";
import {
  archivedFixture,
  fixture,
  FIXTURE_NOW,
  FLOW,
} from "../../../../../../packages/view/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import { Surface } from "../../description";
import { windowOf } from "../../window";
import {
  windowFactsOn,
  UNSCRIPTED,
} from "../../../../test-support/descriptions/ports";
import {
  drawnFrom,
  drawnOnCanvas,
  pressingPorts,
  problemsOf,
} from "../../../../test-support/descriptions/seen";
import { fakeScroll } from "../../../../test-support/scroll";
import {
  drawnLive,
  drawnLiveAt,
  drawnLiveCalling,
} from "../../../../test-support/descriptions/seen-live";

import * as layout from "./layout";

afterEach(cleanup);

const WORK = [
  'root = Stack("stack", [work])',
  'work = Graph("Work", [cut, tests, page], [["cut", "tests", ""], ["tests", "cut", "red again"], ["cut", "page", "branch"]])',
  'cut = ["cut", "Cut the branch", "From main", ["merged", "good"], "Alder", ""]',
  'tests = ["tests", "Write the tests", "", ["blocked by Cedar", "warn"], "Alder", ""]',
  'page = ["page", "Wire the page", "", "", "Birch", ""]',
].join("\n");

const nodesOf = (view: ReturnType<typeof drawnFrom>) =>
  [...view.container.querySelectorAll("[data-node]")].map((node) => [
    node.getAttribute("data-node"),
    node.querySelector("h4")?.textContent,
    node.querySelector("[data-state]")?.textContent ?? null,
    node.querySelector("[data-state]")?.getAttribute("data-tone") ?? null,
  ]);

const drawnWide = (text: string) => {
  const scroll = fakeScroll();
  scroll.placeOf = (element) =>
    element.hasAttribute("data-graph-room") ? { width: 1200, height: 0 } : null;
  return render(
    <Surface
      text={text}
      ports={{
        ...pressingPorts(() => {}),
        window: windowOf({ ...windowFactsOn(UNSCRIPTED, []), scroll }),
      }}
    />,
  );
};

const drawnOnCanvasOf = (
  text: string,
  room: { readonly width: number; readonly height: number },
) =>
  drawnOnCanvas(text, room, (element) => {
    if (element.hasAttribute("data-graph-room"))
      return { width: 300, height: 0 };
    return element.hasAttribute("data-node")
      ? { width: 150, height: 48 }
      : null;
  });

test("on a wide board a Graph keeps its natural size, and on a phone its lanes and lines fit the available width", () => {
  const roomOf = (view: ReturnType<typeof render>) =>
    view.container.querySelector("[data-graph-room]")!;
  const offCanvas = drawnWide(WORK)
    .container.querySelector("[data-graph]")!
    .hasAttribute("data-wide");
  cleanup();
  const wide = drawnOnCanvasOf(WORK, { width: 1400, height: 800 });
  const acrossPane = [
    roomOf(wide).getAttribute("data-direction"),
    roomOf(wide).getAttribute("data-scale"),
    offCanvas,
    wide.container.querySelector("[data-graph]")!.hasAttribute("data-wide"),
  ];
  cleanup();
  const chain = [
    'root = Stack("stack", [work])',
    'work = Graph("Chain", [cut, tests, review, page], [["cut", "tests", ""], ["tests", "review", ""], ["review", "page", ""]])',
    'cut = ["cut", "Cut the branch", "", "", "Alder", ""]',
    'tests = ["tests", "Write the tests", "", "", "Alder", ""]',
    'review = ["review", "Review it", "", "", "Alder", ""]',
    'page = ["page", "Wire the page", "", "", "Birch", ""]',
  ].join("\n");
  const tall = drawnOnCanvasOf(chain, { width: 400, height: 1600 });
  const bands = [
    ...tall.container.querySelectorAll<HTMLElement>("[data-band]"),
  ].map((band) => band.style.top);
  expect(acrossPane).toEqual(["across", "1", false, true]);
  expect(roomOf(tall).getAttribute("data-direction")).toBe("down");
  expect(bands).toEqual(["0px", "0px"]);
  expect(tall.container.querySelectorAll("[data-edge]")).toHaveLength(3);
  const footprint = roomOf(tall).firstElementChild as HTMLElement;
  expect(parseFloat(footprint.style.width)).toBeCloseTo(300);
});

test("where a Graph fits its room, the room takes its width from what holds it and never from its own drawing, so a region card sized by what it holds is not widened past the board's column", () => {
  const view = drawnOnCanvasOf(WORK, { width: 400, height: 1600 });
  const room = view.container.querySelector<HTMLElement>("[data-graph-room]")!;
  expect(room.className.split(" ")).toContain("[contain:inline-size]");
});

test("on a canvas, a card holding a Graph is as wide as its drawing, not the board's column", () => {
  const view = drawnOnCanvasOf(WORK.replace("[work]", "[Card([work])]"), {
    width: 1400,
    height: 800,
  });
  const card = view.container.querySelector<HTMLElement>("[data-kit-card]")!;
  expect([
    card.querySelector("[data-graph]")!.hasAttribute("data-wide"),
    card.className.split(" ").filter((one) => /(^|:)(min-|max-)?w-/.test(one)),
  ]).toEqual([true, ["min-w-0", "has-[[data-wide]]:w-max", "*:max-w-full"]]);
});

test("a Graph draws its name and each node as a box with its title, its line and its state as a word in its tone, with no problems", () => {
  const view = drawnFrom(WORK);
  expect(problemsOf(view)).toEqual([]);
  expect(view.getByRole("heading", { name: "Work" })).toBeTruthy();
  expect(nodesOf(view)).toEqual([
    ["cut", "Cut the branch", "merged", "good"],
    ["tests", "Write the tests", "blocked by Cedar", "warn"],
    ["page", "Wire the page", null, null],
  ]);
  expect(view.getByText("From main")).toBeTruthy();
});

test("each edge is a line ending in an arrowhead, its words beside it, the way back of a cycle included", () => {
  const view = drawnWide(WORK);
  const edges = [...view.container.querySelectorAll("[data-edge]")];
  expect(
    edges.map((edge) => [
      edge.getAttribute("data-edge"),
      edge.getAttribute("marker-end")?.startsWith("url(#"),
    ]),
  ).toEqual([
    ["cut to tests", true],
    ["tests to cut", true],
    ["cut to page", true],
  ]);
  expect(
    [view.getByText("red again"), view.getByText("branch")].every(Boolean),
  ).toBe(true);
});

test("a reader that cannot see the lines hears, in each box, what it comes after", () => {
  const view = drawnWide(WORK);
  expect(
    [...view.container.querySelectorAll("[data-node] [data-after]")].map(
      (line) => line.textContent,
    ),
  ).toEqual([
    "After Write the tests, red again",
    "After Cut the branch",
    "After Cut the branch, branch",
  ]);
});

test("lanes are drawn as bands named by their lane, and nodes in no lane draw no band", () => {
  expect(
    [...drawnFrom(WORK).container.querySelectorAll("[data-band]")].map(
      (band) => band.textContent,
    ),
  ).toEqual(["Alder", "Birch"]);
  cleanup();
  expect(
    drawnFrom(
      'root = Stack("stack", [Graph("Work", [["a", "Cut", "", "", "", ""], ["b", "Ship", "", "", "", ""]], [["a", "b", ""]])])',
    ).container.querySelectorAll("[data-band]").length,
  ).toBe(0);
});

test("a Graph draws no legend: each state says itself", () => {
  expect(
    drawnFrom(WORK).queryByRole("list", { name: "What the colours mean" }),
  ).toBeNull();
});

test("each node takes a comment of its own, named by its title, its id and its Graph, so two nodes of one title are told apart", () => {
  const view = drawnFrom(WORK);
  expect(
    [...view.container.querySelectorAll("[data-card]")].map((card) =>
      card.getAttribute("data-card"),
    ),
  ).toEqual([
    "Cut the branch (cut) in Work",
    "Write the tests (tests) in Work",
    "Wire the page (page) in Work",
  ]);
  fireEvent.click(view.getByRole("heading", { name: "Wire the page" }));
  expect(
    view.getByRole("button", {
      name: "Comment on Wire the page (page) in Work",
    }),
  ).toBeTruthy();
  cleanup();
  const twins = drawnFrom(
    'root = Stack("stack", [Graph("Work", [["a", "Review", "", "", "Alder", ""], ["b", "Review", "", "", "Birch", ""]], [["a", "b", ""]])])',
  );
  expect(
    [...twins.container.querySelectorAll("[data-card]")].map((card) =>
      card.getAttribute("data-card"),
    ),
  ).toEqual(["Review (a) in Work", "Review (b) in Work"]);
});

test("a reader that cannot see the bands hears, in each box, the lane it stands in", () => {
  const view = drawnFrom(WORK);
  expect(
    [...view.container.querySelectorAll("[data-node]")].map(
      (node) => node.querySelector("[data-lane-said]")?.textContent ?? null,
    ),
  ).toEqual(["In Alder", "In Alder", "In Birch"]);
});

test("ids every object already has draw like any other, leave Object.prototype as it was, and a Graph drawn after them is right", () => {
  const before = Object.getOwnPropertyNames(Object.prototype).sort();
  const odd = drawnFrom(
    'root = Stack("stack", [Graph("Odd", [["__proto__", "Proto", "", "", "", ""], ["constructor", "Maker", "", "", "", ""], ["toString", "Words", "", "", "", ""], ["hasOwnProperty", "Owns", "", "", "", ""]], [["__proto__", "constructor", ""], ["constructor", "toString", ""], ["toString", "hasOwnProperty", ""]])])',
  );
  expect([
    problemsOf(odd),
    [...odd.container.querySelectorAll("[data-node] h4")].map(
      (title) => title.textContent,
    ),
  ]).toEqual([[], ["Proto", "Maker", "Words", "Owns"]]);
  expect([
    Object.getOwnPropertyNames(Object.prototype).sort(),
    Object.keys(Object.prototype),
  ]).toEqual([before, []]);
  cleanup();
  expect(nodesOf(drawnFrom(WORK)).map((node) => node[1])).toEqual([
    "Cut the branch",
    "Write the tests",
    "Wire the page",
  ]);
});

test("a Graph's boxes are measured again when one changes size, as when the font swaps in, and the layout follows", () => {
  const scroll = fakeScroll();
  const wide = { width: 100 };
  scroll.placeOf = (element) => {
    if (element.hasAttribute("data-node"))
      return { width: wide.width, height: 40 };
    if (element.hasAttribute("data-graph-room"))
      return { width: 1200, height: 0 };
    return null;
  };
  const ports = {
    ...pressingPorts(() => {}),
    window: windowOf({ ...windowFactsOn(UNSCRIPTED, []), scroll }),
  };
  const view = render(
    <Surface
      text='root = Stack("stack", [Graph("Work", [["a", "A", "", "", "", ""], ["b", "B", "", "", "", ""]], [["a", "b", ""]])])'
      ports={ports}
    />,
  );
  const leftOf = (id: string): number =>
    Number.parseFloat(
      (view.container.querySelector(`[data-node="${id}"]`) as HTMLElement).style
        .left,
    );
  const narrow = leftOf("b") - leftOf("a");
  wide.width = 200;
  act(() => scroll.resize());
  expect(leftOf("b") - leftOf("a") - narrow).toBe(100);
});

test("a work node with a web address opens it from its title, and one with none draws its title as words", () => {
  const opened: string[] = [];
  const window = windowOf({
    ...windowFactsOn(UNSCRIPTED, []),
    outside: {
      open: (href) => void opened.push(href),
      copy: async () => {},
      file: async () => ({ kind: "opened" }),
    },
  });
  const text =
    'root = Stack("stack", [Graph("Train", [["pr-1", "#1 Add the tray API", "", "", "", "https://example.com/pull/1"], ["pr-2", "#2 Docs", "", "", "", ""]], [["pr-1", "pr-2", ""]])])';
  const view = render(
    <Surface text={text} ports={{ ...pressingPorts(() => {}), window }} />,
  );
  const node = (id: string) =>
    within(view.container.querySelector(`[data-node="${id}"]`) as HTMLElement);
  fireEvent.click(
    node("pr-1").getByRole("button", { name: "#1 Add the tray API" }),
  );
  expect([
    opened,
    node("pr-1").getByRole("heading").textContent,
    node("pr-2").queryAllByRole("button").length,
  ]).toEqual([["https://example.com/pull/1"], "#1 Add the tray API", 0]);
});

const TENDIES = [
  'root = Stack("stack", [work])',
  'work = Graph("Who does what", [["tendy", "t-moss", ""], ["tray", "Tray", "", "", "", ""], ["tendy", "t-gone", ""]], [["t-moss", "tray", "hands to"], ["tray", "t-gone", ""]])',
].join("\n");

test("a Tendy in a Graph is drawn as its small card, with its name, its role and how it is, and pressing it opens the Tendy", () => {
  const { view, seen } = drawnLive(TENDIES, fixture());
  const moss = within(
    view.container.querySelector('[data-node="t-moss"]') as HTMLElement,
  );
  expect([
    moss.getByRole("heading", { name: "Moss" }).textContent,
    moss.getByText("Builder").textContent,
  ]).toEqual(["Moss", "Builder"]);
  fireEvent.click(moss.getByRole("button", { name: "Moss" }));
  expect(seen.acts.filter((pressed) => pressed.kind === "open")).toEqual([
    {
      kind: "open",
      subject: { kind: "tendy", tendy: TendyId.spelled("t-moss") },
    },
  ]);
});

test("a Tendy in a Graph that has since ended, or is not here, is drawn as a box that says so, with nothing to press", () => {
  const { view } = drawnLive(TENDIES, fixture());
  const gone = view.container.querySelector(
    '[data-node="t-gone"]',
  ) as HTMLElement;
  expect([
    gone.querySelector("h4")?.textContent,
    gone.querySelector("[data-state]")?.textContent,
    gone.querySelectorAll("button").length,
  ]).toEqual(["A Tendy no longer here", "ended", 0]);
});

test("a Tendy in a Graph that has since ended gives the name the archive keeps for it, still marked ended and with nothing to press", async () => {
  const ended = {
    ...archivedFixture()[0]!,
    id: TendyId.spelled("t-gone"),
    name: "Sorrel",
  };
  const { view } = drawnLiveCalling(
    TENDIES,
    fixture(),
    fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: { "tendies.archived": () => answered([ended]) },
    }).call,
  );
  const gone = view.container.querySelector(
    '[data-node="t-gone"]',
  ) as HTMLElement;
  await waitFor(() =>
    expect(gone.querySelector("h4")?.textContent).toBe("Sorrel"),
  );
  expect([
    gone.querySelector("[data-state]")?.textContent,
    gone.querySelectorAll("button").length,
  ]).toEqual(["ended", 0]);
});

test("the line said for an edge from a Tendy that has since ended names it as its box does", async () => {
  const ended = {
    ...archivedFixture()[0]!,
    id: TendyId.spelled("t-gone"),
    name: "Sorrel",
  };
  const text = [
    'root = Stack("stack", [work])',
    'work = Graph("Who does what", [["tendy", "t-gone", ""], ["tray", "Tray", "", "", "", ""]], [["t-gone", "tray", "handed"]])',
  ].join("\n");
  const { view } = drawnLiveCalling(
    text,
    fixture(),
    fakeClient({
      live: [],
      reachable: true,
      stream: [],
      script: { "tendies.archived": () => answered([ended]) },
    }).call,
  );
  const tray = view.container.querySelector(
    '[data-node="tray"]',
  ) as HTMLElement;
  await waitFor(() =>
    expect(tray.querySelector("[data-said]")?.textContent).toBe(
      "After Sorrel, handed",
    ),
  );
});

test("kept data the kit now refuses is never drawn as nothing: the reason is said in words", () => {
  const view = drawnFrom(
    'root = Stack("stack", [Graph("Work", [["a", "A", "", "", "", ""], ["b", "B", "", "", "", ""]], [["a", "b", ""], ["a", "b", ""]])])',
  );
  expect(view.container.textContent).toContain(
    "the edge from a to b is given twice",
  );
});

test("a Tendy in a Graph given a line of where it stands says it in words under its card", () => {
  const text = [
    'root = Stack("stack", [work])',
    'work = Graph("Who does what", [["tendy", "t-moss", "", "potting, tray 2 of 3"], ["tendy", "t-fern", ""]], [["t-fern", "t-moss", "waters"]])',
  ].join("\n");
  const { view } = drawnLive(text, fixture());
  const steps = ["t-moss", "t-fern"].map(
    (id) =>
      view.container.querySelector(`[data-node="${id}"] [data-step]`)
        ?.textContent ?? null,
  );
  expect(steps).toEqual(["potting, tray 2 of 3", null]);
});

test("in one column a Graph draws no lines: each edge is said on its own line above the node it reaches, in the words given for that end and the other node's name", () => {
  const text = [
    'root = Stack("stack", [work])',
    'work = Graph("Who does what", [["tendy", "t-moss", ""], ["tendy", "t-fern", "", "building"], ["check", "Check", "", "", "", ""]], [["t-moss", "t-fern", "started", "started by"], ["t-fern", "check", "hands to"]])',
  ].join("\n");
  const { view } = drawnLive(text, fixture());
  const saidOn = (id: string) =>
    [...view.container.querySelectorAll(`[data-node="${id}"] [data-said]`)].map(
      (line) => line.textContent,
    );
  expect(
    view.container
      .querySelector("[data-graph-room]")
      ?.getAttribute("data-direction"),
  ).toBe("column");
  expect([
    view.container.querySelectorAll("[data-edge]").length,
    view.queryByText("started"),
    view.queryByText("hands to"),
    view.container.querySelectorAll("[data-after]").length,
  ]).toEqual([0, null, null, 0]);
  expect([saidOn("t-moss"), saidOn("t-fern"), saidOn("check")]).toEqual([
    [],
    ["started by Moss"],
    ["After Fern, hands to"],
  ]);
});

const REED = TendyId.spelled("t-reed");

const flowOn = (value: Json): Data => {
  const data = fixture();
  const region = {
    id: "flow",
    title: null,
    component: "bound-graph" as const,
    source: own(FLOW),
  };
  return {
    ...data,
    tendies: data.tendies.map((each) =>
      each.id === REED
        ? {
            ...each,
            board: lockedBoard({
              id: "garden",
              regions: [...startingBoard("blank").template.regions, region],
            }),
            readings: [
              {
                source: own(FLOW),
                every: 60_000,
                read: {
                  at: "2026-11-11T11:30:00.000Z",
                  kind: "read" as const,
                  value,
                },
              },
            ],
          }
        : each,
    ),
  };
};

const FLOWING = {
  name: "Who does what",
  none: "Nothing is moving yet.",
  nodes: [
    ["tendy", "t-moss", "", "building"],
    ["tendy", "t-fern", "", "watering"],
  ],
  edges: [["t-fern", "t-moss", "waters"]],
};

test("a region a toolkit's published graph fills is drawn by the Graph's own drawing, its Tendies as cards that open them", () => {
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Region("flow")])',
    flowOn(FLOWING),
    REED,
  );
  expect(view.getByRole("heading", { name: "Who does what" })).toBeTruthy();
  expect(
    [...view.container.querySelectorAll("[data-graph] [data-node]")].map(
      (node) => [
        node.getAttribute("data-node"),
        node.querySelector("[data-step]")?.textContent,
      ],
    ),
  ).toEqual([
    ["t-moss", "building"],
    ["t-fern", "watering"],
  ]);
  fireEvent.click(
    within(
      view.container.querySelector('[data-node="t-moss"]') as HTMLElement,
    ).getByRole("button", { name: "Moss" }),
  );
  expect(seen.acts.filter((pressed) => pressed.kind === "open")).toEqual([
    {
      kind: "open",
      subject: { kind: "tendy", tendy: TendyId.spelled("t-moss") },
    },
  ]);
});

test("a published graph updates the words without laying out the same boxes and connections again", () => {
  const { view, movedTo } = drawnLiveAt(
    'root = Stack("stack", [Region("flow")])',
    flowOn(FLOWING),
    REED,
  );
  const lines = spyOn(layout, "laidOut");
  const column = spyOn(layout, "columned");
  try {
    const next = { ...FLOWING, edges: [["t-fern", "t-moss", "feeds"]] };
    movedTo(flowOn(next), FIXTURE_NOW);
    expect(view.getByText("After Fern, feeds")).toBeTruthy();
    expect(lines).not.toHaveBeenCalled();
    expect(column).not.toHaveBeenCalled();

    const reversed = { ...next, edges: [["t-moss", "t-fern", "feeds"]] };
    movedTo(flowOn(reversed), FIXTURE_NOW);
    expect(view.getByText("After Moss, feeds")).toBeTruthy();
    expect(lines).toHaveBeenCalled();
    expect(column).toHaveBeenCalled();
  } finally {
    lines.mockRestore();
    column.mockRestore();
  }
});

test("a published graph with no nodes says its one line in place of a drawing", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Region("flow")])',
    flowOn({ ...FLOWING, nodes: [], edges: [] }),
    REED,
  );
  expect([
    view.getByText("Nothing is moving yet.").tagName,
    view.container.querySelectorAll("[data-node]").length,
  ]).toEqual(["P", 0]);
});

const flowRead = (read: SourceRead): Data => {
  const data = fixture();
  const region = {
    id: "flow",
    title: "The flow",
    component: "bound-graph" as const,
    source: own(FLOW),
  };
  return {
    ...data,
    tendies: data.tendies.map((each) =>
      each.id === REED
        ? {
            ...each,
            board: lockedBoard({
              id: "garden",
              regions: [...startingBoard("blank").template.regions, region],
            }),
            readings: [{ source: own(FLOW), every: 60_000, read }],
          }
        : each,
    ),
  };
};

test("a graph a source feeds carries Again and says, as a list does, when it last read and why it could not since, keeping its drawing; one that never read says so under its head", () => {
  const kept = drawnLiveAt(
    'root = Stack("stack", [Region("flow")])',
    flowRead({
      kind: "kept",
      value: FLOWING,
      at: "2026-11-11T11:02:00.000Z",
      why: "the flow is locked",
      since: "2026-11-11T11:20:00.000Z",
      rests: null,
    }),
    REED,
  ).view;
  const keptSaid = [
    kept.container.querySelector("[data-rows-age]")?.textContent ?? null,
    kept.container.querySelectorAll("[data-graph] [data-node]").length,
    [...kept.container.querySelectorAll("button")].some(
      (one) => one.textContent === "Again",
    ),
  ];
  cleanup();
  const failed = drawnLiveAt(
    'root = Stack("stack", [Region("flow")])',
    flowRead({
      kind: "failed",
      why: "the flow is locked",
      since: "2026-11-11T11:20:00.000Z",
      rests: null,
    }),
    REED,
  ).view;
  expect([
    keptSaid,
    failed.container.querySelector("[data-rows-age]")?.textContent ?? null,
    failed.getByRole("heading", { name: "The flow" }) !== null,
  ]).toEqual([
    [
      "Read 11:02 AM. Could not read since 11:20 AM: the flow is locked",
      2,
      true,
    ],
    "Not read yet. Could not read since 11:20 AM: the flow is locked",
    true,
  ]);
});

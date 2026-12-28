import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";
import { useState } from "react";

import {
  answered,
  fakeClient,
  type Script,
} from "../../../../../../packages/client/src/fake";
import {
  RegionId,
  TendyId,
} from "../../../../../../packages/protocol/src/index";
import {
  FIXTURE_NOW,
  fixture,
  fixtureBodies,
  type FixtureBody,
} from "../../../../../../packages/view/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import { seqIds } from "../../../../../../packages/world/src/fake";
import { useDrafting } from "../../../comments/book";
import { NOWHERE, type Place } from "../../../shell/tabs";
import { namingIn } from "../../../comments/naming";
import { Surface } from "../../description";
import { GARDEN_IN_VIEW } from "../../live";
import { addsToPicked } from "../../selection";
import { windowOf } from "../../window";
import type { Box } from "../../../transcript/scroll";
import {
  portsFor,
  SEEN_SEATS,
  windowFactsOn,
} from "../../../../test-support/descriptions/ports";
import {
  MOSS_GARDEN,
  recordedPresses,
} from "../../../../test-support/descriptions/seen-live";
import { answersBodies } from "../../../../test-support/pages";
import { PLAN, placedOn } from "../../../../test-support/descriptions/placed";
import { fakeScroll } from "../../../../test-support/scroll";

import { readsOf } from "../../../../test-support/comments";

afterEach(cleanup);

const FERN = TendyId.spelled("t-fern");

const WILLOW = TendyId.spelled("t-dusk-otter");

const TALK =
  'root = Stack("stack", [Conversation("Talk", [Asks("inside"), Tendies("Working here"), Regions()])])';

const NOTHING: Box = { x: 0, y: 0, width: 0, height: 0 };

const MARKED: readonly (readonly [string, string])[] = [
  ["data-bubble", "bubble"],
  ["data-canvas-send", "send"],
  ["data-zoom", "zoom"],
];

const scriptOf = (bodies: readonly FixtureBody[]): Script => ({
  "comments.send": () => answered({ sent: 1 }),
  "boards.page": answersBodies(bodies),
});

const whoOf =
  (data: Data) => (hand: { readonly kind: string; readonly tendy?: TendyId }) =>
    data.tendies.find((one) => one.id === hand.tendy)?.name ?? hand.kind;

const drawnIn = (
  here: TendyId,
  data: Data,
  boxes: Readonly<Record<string, Box>>,
) => drawnWithBodies(here, data, boxes, fixtureBodies(), TALK, NOWHERE);

const drawnWithBodies = (
  here: TendyId,
  data: Data,
  boxes: Readonly<Record<string, Box>>,
  bodies: readonly FixtureBody[],
  text: string,
  kept: Place,
) => {
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: scriptOf(bodies),
  });
  const scroll = fakeScroll();
  scroll.wide = 1000;
  scroll.tall = 600;
  scroll.extent = { width: 600, height: 900 };
  scroll.boxOf = (element) =>
    boxes[
      element.getAttribute("data-card") ??
        MARKED.find(([mark]) => element.hasAttribute(mark))?.[1] ??
        ""
    ] ?? NOTHING;
  scroll.sizeOf = (element) =>
    element.hasAttribute("data-card-bar") ? { width: 80, height: 32 } : null;
  const recorded = recordedPresses(client.call);
  const ids = seqIds();
  const opened: string[] = [];
  const given: { set: (next: Data) => void } = { set: () => {} };
  function Drawn() {
    const [shown, setShown] = useState(data);
    given.set = setShown;
    const drafting = useDrafting(client.call, ids, shown, kept);
    const window = windowOf({
      ...windowFactsOn(client.call, data.pages),
      scroll,
      outside: {
        open: (href) => void opened.push(href),
        copy: async () => {},
        file: async () => ({ kind: "opened" }),
      },
      comments: {
        drafting,
        threads: shown.threads,
        waiting: [],
        whoOf: whoOf(shown),
        naming: namingIn(shown),
        now: FIXTURE_NOW,
      },
    });
    return (
      <Surface
        text={text}
        ports={{
          ...portsFor(
            { data: shown, now: FIXTURE_NOW, here, inView: GARDEN_IN_VIEW },
            recorded.presses,
            () => {},
          ),
          window,
          seats: {
            ...SEEN_SEATS,
            beside: { ...SEEN_SEATS.beside, drawn: () => () => {} },
          },
        }}
      />
    );
  }
  const view = render(<Drawn />);
  return {
    view,
    scroll,
    acts: recorded.seen,
    opened,
    redrawn: (next: Data) => act(() => given.set(next)),
    sent: (name: string) =>
      client.calls
        .filter((call) => call.name === name)
        .map((call) => call.input),
  };
};

type View = ReturnType<typeof drawnIn>["view"];

const cardNamed = (view: View, name: string) =>
  view.container.querySelector<HTMLElement>(`[data-card="${name}"]`)!;

const selectedCards = (view: View) =>
  [...view.container.querySelectorAll("[data-card][data-selected]")].map(
    (card) => card.getAttribute("data-card"),
  );

const barOf = (view: View) =>
  view.container.querySelector<HTMLElement>("[data-card-bar]");

const barPresses = (view: View) =>
  [...(barOf(view)?.querySelectorAll("button") ?? [])].map((press) => [
    press.getAttribute("aria-label"),
    press.textContent,
    press.querySelector("svg") !== null,
  ]);

const groundOf = (view: View) =>
  view.container.querySelector<HTMLElement>("[data-conversation]")!;

const worldOf = (view: View) =>
  view.container.querySelector<HTMLElement>("[data-board-column]")!;

const rounded = (value: number): number => Math.round(value * 1000) / 1000;

const cameraOf = (view: View) => {
  const [x, y, scale] = (
    worldOf(view).style.transform.match(/-?[\d.]+(e-?\d+)?/g) ?? []
  ).map(Number);
  return { x: rounded(x!), y: rounded(y!), scale: rounded(scale!) };
};

test("nothing on the canvas is selected at first and no Comment press stands anywhere on it", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {});
  expect([
    selectedCards(view),
    view.queryAllByRole("button", { name: /^Comment on/ }).length,
    barOf(view),
  ]).toEqual([[], 0, null]);
});

test("a press on a card selects it, and its bar holds Comment: a glyph alone, named with its whole action and its key", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {});
  fireEvent.click(
    within(cardNamed(view, "Working here")).getByRole("heading", {
      name: "Working here",
    }),
  );
  expect([selectedCards(view), barPresses(view)]).toEqual([
    ["Working here"],
    [["Comment on Working here", "", true]],
  ]);
});

test("a press on one of a card's own presses does that press and does not select the card", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {});
  fireEvent.click(
    within(cardNamed(view, "Working here")).getAllByRole("button", {
      name: "Say…",
    })[0]!,
  );
  expect(selectedCards(view)).toEqual([]);
});

test("Esc clears the selection, and so does a press on the ground", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {});
  const card = cardNamed(view, "Working here");
  fireEvent.click(within(card).getByRole("heading", { name: "Working here" }));
  fireEvent.keyDown(card, { key: "Escape" });
  const afterEsc = selectedCards(view);
  fireEvent.click(within(card).getByRole("heading", { name: "Working here" }));
  fireEvent.click(groundOf(view));
  expect([afterEsc, selectedCards(view)]).toEqual([[], []]);
});

const dragged = (target: Element, pointerType: string) => {
  fireEvent.pointerDown(target, {
    pointerId: 1,
    button: 0,
    clientX: 100,
    clientY: 100,
    pointerType,
  });
  fireEvent.pointerMove(target, {
    pointerId: 1,
    clientX: 160,
    clientY: 140,
    pointerType,
  });
  fireEvent.pointerUp(target, {
    pointerId: 1,
    clientX: 160,
    clientY: 140,
    pointerType,
  });
  fireEvent.click(target, { detail: 1 });
};

const wordsSelectedIn = (element: Element, words: string) => {
  const walker = document.createTreeWalker(
    element,
    document.defaultView!.NodeFilter.SHOW_TEXT,
  );
  const texts = [
    walker.nextNode(),
    walker.nextNode(),
    walker.nextNode(),
  ].filter((node) => node !== null);
  const node = texts.find((one) => (one.textContent ?? "").includes(words))!;
  const start = node.textContent!.indexOf(words);
  const range = document.createRange();
  range.setStart(node, start);
  range.setEnd(node, start + words.length);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
};

test("a drag that starts on a card's frame pans the canvas and selects nothing", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {});
  dragged(cardNamed(view, "Working here"), "mouse");
  expect([cameraOf(view), selectedCards(view)]).toEqual([
    { x: 260, y: 64, scale: 1 },
    [],
  ]);
});

test("a drag with the mouse or a pen that starts on a card's words leaves the canvas where it was, so the words can be selected; a finger's drag on the same words still pans", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {});
  const heading = () =>
    within(cardNamed(view, "Working here")).getByRole("heading", {
      name: "Working here",
    });
  dragged(heading(), "mouse");
  dragged(heading(), "pen");
  const byMouseAndPen = cameraOf(view);
  dragged(heading(), "touch");
  expect([byMouseAndPen, cameraOf(view)]).toEqual([
    { x: 200, y: 24, scale: 1 },
    { x: 260, y: 64, scale: 1 },
  ]);
});

const selectedByDrag = (from: Element, words: string, to: Element) => {
  fireEvent.pointerDown(from, {
    pointerId: 1,
    button: 0,
    clientX: 100,
    clientY: 100,
    pointerType: "mouse",
  });
  wordsSelectedIn(from, words);
  fireEvent.pointerUp(to, {
    pointerId: 1,
    clientX: 160,
    clientY: 100,
    pointerType: "mouse",
  });
  fireEvent.click(to);
};

test("a drag that selects a card's words selects the card and keeps the words selected, and its bar offers Comment on them; the canvas stays where it was", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {});
  const words = within(cardNamed(view, "plan")).getByText(
    "2 of 6 slices shipped.",
  );
  selectedByDrag(words, "6 slices", words);
  expect([
    selectedCards(view),
    document.getSelection()!.toString(),
    cameraOf(view),
    barPresses(view)[0]![0],
  ]).toEqual([
    ["plan"],
    "6 slices",
    { x: 200, y: 24, scale: 1 },
    "Comment on the words “6 slices” in Plan",
  ]);
});

test("a comment on words selected in a card is on the element that holds them and quotes them, the element is washed while its composer is open, and its dot stands beside that element", () => {
  const { view, sent } = drawnIn(MOSS_GARDEN, fixture(), {});
  const card = cardNamed(view, "plan");
  const words = within(card).getByText("2 of 6 slices shipped.");
  selectedByDrag(words, "6 slices", words);
  fireEvent.click(
    within(barOf(view)!).getByRole("button", {
      name: "Comment on the words “6 slices” in Plan",
    }),
  );
  const box = within(barOf(view)!).getByRole("textbox", { name: "Comment" });
  const heading =
    within(barOf(view)!).getByText("On the words “6 slices” in Plan") !== null;
  const washed = words.hasAttribute("data-comment-wash");
  fireEvent.change(box, { target: { value: "Which six?" } });
  fireEvent.keyDown(box, { key: "Enter", metaKey: true });
  const washedAfter = words.hasAttribute("data-comment-wash");
  fireEvent.click(
    within(
      view.container.querySelector<HTMLElement>(
        "[data-canvas-send] [data-comment-bar]",
      )!,
    ).getByRole("button", { name: "Send" }),
  );
  const [input] = sent("comments.send") as readonly {
    readonly letter: {
      readonly comments: readonly {
        readonly about: {
          readonly on: {
            readonly kind: string;
            readonly selector: string;
            readonly quote: string;
          };
        };
      }[];
    };
  }[];
  const on = input!.letter.comments[0]!.about.on;
  const dot = card.querySelector<HTMLElement>("[data-comment-dot]")!;
  expect([washed, washedAfter]).toEqual([true, false]);
  expect([
    heading,
    on.kind,
    on.quote,
    card.querySelector(on.selector) === words,
    dot.getAttribute("data-comment-dot"),
    dot.closest("[data-comment-on]")?.getAttribute("data-comment-on"),
  ]).toEqual([true, "element", "6 slices", true, on.selector, on.selector]);
});

test("a letter kept on this device with comments on two elements of one card stands a dot beside each", () => {
  const at = (quote: string) => ({
    about: {
      kind: "region",
      region: RegionId.spelled("plan"),
      on: { kind: "element", selector: "kept", quote },
    },
    body: `On ${quote}.`,
  });
  const kept: Place = {
    read: () =>
      JSON.stringify([
        {
          id: "d-1",
          letter: {
            kind: "comments",
            to: MOSS_GARDEN,
            comments: [at("6 slices"), at("Plan")],
          },
        },
      ]),
    write: () => {},
  };
  const { view } = drawnWithBodies(
    MOSS_GARDEN,
    fixture(),
    {},
    fixtureBodies(),
    TALK,
    kept,
  );
  const card = cardNamed(view, "plan");
  expect(
    [...card.querySelectorAll("[data-comment-on]")].map(
      (one) =>
        card.querySelector(one.getAttribute("data-comment-on")!)?.textContent,
    ),
  ).toEqual(["2 of 6 slices shipped.", "Plan"]);
});

test("a plain press on a card's words selects the card, and its bar comments on the card as a whole", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {});
  const heading = within(cardNamed(view, "Working here")).getByRole("heading", {
    name: "Working here",
  });
  document.getSelection()!.removeAllRanges();
  fireEvent.click(heading);
  expect([selectedCards(view), barPresses(view)[0]![0]]).toEqual([
    ["Working here"],
    "Comment on Working here",
  ]);
});

test("words left selected in a card do not keep a later press on its frame from selecting it", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {});
  const card = cardNamed(view, "Working here");
  selectedByDrag(
    within(card).getByRole("heading", { name: "Working here" }),
    "Working",
    within(card).getByRole("heading", { name: "Working here" }),
  );
  const left = selectedCards(view);
  fireEvent.pointerDown(card, {
    pointerId: 1,
    button: 0,
    clientX: 100,
    clientY: 100,
    pointerType: "mouse",
  });
  fireEvent.pointerUp(card, {
    pointerId: 1,
    clientX: 100,
    clientY: 100,
    pointerType: "mouse",
  });
  fireEvent.click(card);
  expect([
    left,
    document.getSelection()!.isCollapsed,
    selectedCards(view),
  ]).toEqual([["Working here"], false, ["Working here"]]);
  document.getSelection()!.removeAllRanges();
});

test("a drag that selects words in a selected card and ends past its edge leaves the card selected", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {});
  const heading = within(cardNamed(view, "Working here")).getByRole("heading", {
    name: "Working here",
  });
  fireEvent.click(heading);
  selectedByDrag(heading, "Working", groundOf(view));
  expect(selectedCards(view)).toEqual(["Working here"]);
  document.getSelection()!.removeAllRanges();
});

test("every card is in the Tab order in the canvas's order, a card focused by keyboard is selected, and one out of the open part is brought in by the shortest move", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {
    plan: { x: 0, y: 900, width: 600, height: 200 },
  });
  const cards = [
    ...view.container.querySelectorAll<HTMLElement>("[data-card]"),
  ].filter((card) => card.childElementCount > 0);
  const order = cards.map((card) => [
    card.getAttribute("data-card"),
    card.tabIndex,
  ]);
  act(() => cardNamed(view, "plan").focus());
  expect([order, selectedCards(view), cameraOf(view)]).toEqual([
    [
      ["Working here", 0],
      ["plan", 0],
    ],
    ["plan"],
    { x: 200, y: -544, scale: 1 },
  ]);
});

test("after a drag that began on a card and ended on the canvas that captured it, Tab to that card still selects it and brings it into the open part", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {
    plan: { x: 0, y: 900, width: 600, height: 200 },
  });
  const plan = cardNamed(view, "plan");
  fireEvent.pointerDown(plan, {
    pointerId: 1,
    button: 0,
    clientX: 100,
    clientY: 100,
    pointerType: "mouse",
  });
  fireEvent.pointerMove(plan, {
    pointerId: 1,
    clientX: 100,
    clientY: 140,
    pointerType: "mouse",
  });
  fireEvent.pointerUp(groundOf(view), {
    pointerId: 1,
    clientX: 100,
    clientY: 140,
    pointerType: "mouse",
  });
  const dragged = cameraOf(view);
  act(() => plan.focus());
  expect([dragged, selectedCards(view), cameraOf(view)]).toEqual([
    { x: 200, y: 24 + 40, scale: 1 },
    ["plan"],
    { x: 200, y: -544, scale: 1 },
  ]);
});

test("M comments on the selected card, and an M typed into its comment box is only a letter", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {});
  const card = cardNamed(view, "Working here");
  fireEvent.click(within(card).getByRole("heading", { name: "Working here" }));
  fireEvent.keyDown(card, { key: "m" });
  const box = within(barOf(view)!).getByRole("textbox", { name: "Comment" });
  fireEvent.keyDown(box, { key: "m" });
  expect([
    within(barOf(view)!).getAllByRole("textbox", { name: "Comment" }).length,
    within(barOf(view)!).getByText("On Working here") !== null,
  ]).toEqual([1, true]);
});

const draftBehindDot = (
  view: ReturnType<typeof drawnIn>["view"],
  card: HTMLElement,
): HTMLElement => {
  fireEvent.click(
    card.querySelector<HTMLElement>('[data-comment-dot="card"]')!,
  );
  return view.container.querySelector<HTMLElement>(
    "[data-dot-thread] [data-draft]",
  )!;
};

test("a comment on Working here shows the sentence Moss reads, and one Send sends it as a comment on that card", () => {
  const { view, sent } = drawnIn(MOSS_GARDEN, fixture(), {});
  const card = cardNamed(view, "Working here");
  fireEvent.click(within(card).getByRole("heading", { name: "Working here" }));
  fireEvent.click(
    within(barOf(view)!).getByRole("button", {
      name: "Comment on Working here",
    }),
  );
  const box = within(barOf(view)!).getByRole("textbox", { name: "Comment" });
  fireEvent.change(box, { target: { value: "Is fern still needed?" } });
  fireEvent.keyDown(box, { key: "Enter", metaKey: true });
  const draft = draftBehindDot(view, card).closest<HTMLElement>(
    "[data-dot-thread]",
  )!;
  const line = view.container.querySelector<HTMLElement>(
    "[data-canvas-send] [data-comment-bar]",
  )!;
  expect([
    (draft.querySelector("[data-draft-state]")?.textContent ?? "").startsWith(
      "Not sent · to Moss",
    ),
    readsOf(draft),
    line.textContent?.includes("1 to send to Moss"),
  ]).toEqual([true, "On Working here: Is fern still needed?", true]);
  fireEvent.click(within(line).getByRole("button", { name: "Send" }));
  expect(sent("comments.send")).toEqual([
    {
      letter: {
        kind: "comments",
        to: MOSS_GARDEN,
        comments: [
          {
            about: { kind: "part", name: "Working here", on: { kind: "page" } },
            body: "Is fern still needed?",
          },
        ],
      },
      key: "id-2",
    },
  ]);
});

test("a region's card comments on the region, and the draft names it by its title", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {});
  const card = cardNamed(view, "plan");
  fireEvent.click(card);
  fireEvent.click(
    within(barOf(view)!).getByRole("button", { name: "Comment on Plan" }),
  );
  const box = within(barOf(view)!).getByRole("textbox", { name: "Comment" });
  fireEvent.change(box, { target: { value: "Drop the second one." } });
  fireEvent.keyDown(box, { key: "Enter", metaKey: true });
  expect(readsOf(draftBehindDot(view, card))).toBe(
    "On Plan: Drop the second one.",
  );
});

test("a proposed card says once what the change does, holds no empty-canvas words, and its bar holds no Keep or Drop: the change is answered on its proposer's card", () => {
  const { view, acts } = drawnIn(FERN, fixture(), {});
  const card = cardNamed(view, "canvas");
  const unselected = card.textContent;
  fireEvent.click(card);
  expect([unselected, barPresses(view), acts]).toEqual([
    'Proposed by Fern · removes "Page"',
    [["Comment on Page", "", true]],
    [],
  ]);
});

test("the bar stands beside its card inside the open part, and never under the Tendy's bubble", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {
    plan: { x: 300, y: -50, width: 400, height: 200 },
    bubble: { x: 600, y: 0, width: 400, height: 600 },
  });
  fireEvent.click(cardNamed(view, "plan"));
  const placed = () => {
    const style = barOf(view)!.parentElement!.style;
    return [style.left, style.top];
  };
  const alone = placed();
  fireEvent.click(
    view.container.querySelector<HTMLButtonElement>("[data-tendy-press]")!,
  );
  expect([alone, placed()]).toEqual([
    ["911px", "44px"],
    ["293px", "44px"],
  ]);
});

const RING_OUT_PX = 7;

const meets = (one: Box, other: Box): boolean =>
  one.x < other.x + other.width &&
  other.x < one.x + one.width &&
  one.y < other.y + other.height &&
  other.y < one.y + one.height;

test("the bar stands clear of the ring the selected card draws 4 px out and 3 px thick, at the same corner", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {
    plan: { x: 0, y: 0, width: 600, height: 200 },
  });
  fireEvent.click(cardNamed(view, "plan"));
  const style = barOf(view)!.parentElement!.style;
  const bar = {
    x: Number.parseFloat(style.left),
    y: Number.parseFloat(style.top),
    width: 80,
    height: 32,
  };
  const camera = cameraOf(view);
  const card = {
    x: camera.x,
    y: camera.y,
    width: 600 * camera.scale,
    height: 200 * camera.scale,
  };
  const ring = {
    x: card.x - RING_OUT_PX,
    y: card.y - RING_OUT_PX,
    width: card.width + 2 * RING_OUT_PX,
    height: card.height + 2 * RING_OUT_PX,
  };
  expect([meets(bar, ring), bar.x, bar.y]).toEqual([
    false,
    ring.x + ring.width + 4,
    ring.y,
  ]);
});

test("a selected card is as wide as the card it draws: it fits what it holds and the board column never caps it, so its ring sits on the edge a person sees", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {});
  fireEvent.click(cardNamed(view, "plan"));
  const sizing = [...cardNamed(view, "plan").classList]
    .filter((one) => /^(min-w|max-w|w)-/.test(one))
    .sort();
  expect(sizing).toEqual(["min-w-min", "w-auto"]);
});

test("a link in a markdown card opens nothing while the card is not selected, and opens the app's way once it is", async () => {
  const bodies = fixtureBodies().map((one) =>
    one.tendy === WILLOW
      ? {
          ...one,
          body: {
            kind: "markdown" as const,
            markdown:
              "Read [the invoice rules](https://example.invalid/invoices) first.",
          },
        }
      : one,
  );
  const { view, opened } = drawnWithBodies(
    WILLOW,
    fixture(),
    {},
    bodies,
    TALK,
    NOWHERE,
  );
  fireEvent.click(await view.findByRole("link", { name: "the invoice rules" }));
  const first = [...opened];
  fireEvent.click(view.getByRole("link", { name: "the invoice rules" }));
  expect([first, opened, selectedCards(view)]).toEqual([
    [],
    ["https://example.invalid/invoices"],
    ["canvas"],
  ]);
});

test("off the canvas, comments on two of Moss's cards make one Send line for the one batch, not one per card", () => {
  const { view } = drawnWithBodies(
    MOSS_GARDEN,
    fixture(),
    {},
    fixtureBodies(),
    'root = Stack("stack", [Tendies("Working here"), Regions()])',
    NOWHERE,
  );
  const commented = (name: string, words: string) => {
    const card = cardNamed(view, name);
    fireEvent.click(card);
    fireEvent.keyDown(card, { key: "m" });
    const box = within(barOf(view)!).getByRole("textbox", { name: "Comment" });
    fireEvent.change(box, { target: { value: words } });
    fireEvent.keyDown(box, { key: "Enter", metaKey: true });
  };
  commented("Working here", "Is fern still needed?");
  commented("plan", "Drop the second one.");
  expect(
    [...view.container.querySelectorAll("[data-send-line]")].map(
      (line) => line.querySelector("span")?.textContent,
    ),
  ).toEqual(["2 comments to send"]);
});

test("the shared zoom and comments toolbar reserves one band at the foot and the draft keeps its own surface", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {
    plan: { x: 0, y: -500, width: 600, height: 200 },
    zoom: { x: 12, y: 548, width: 658, height: 40 },
  });
  const card = cardNamed(view, "Working here");
  fireEvent.click(within(card).getByRole("heading", { name: "Working here" }));
  fireEvent.keyDown(card, { key: "m" });
  const box = within(barOf(view)!).getByRole("textbox", { name: "Comment" });
  fireEvent.change(box, { target: { value: "Is fern still needed?" } });
  fireEvent.keyDown(box, { key: "Enter", metaKey: true });
  act(() => cardNamed(view, "plan").focus());
  const line = view.container.querySelector<HTMLElement>("[data-comment-bar]")!;
  const draft = draftBehindDot(view, card).closest<HTMLElement>(
    "[data-dot-thread]",
  )!;
  expect(line.closest("[data-zoom]")).not.toBeNull();
  expect(line.classList.contains("border-line")).toBe(false);
  expect([cameraOf(view), barOf(view)!.parentElement!.style.top]).toEqual([
    { x: 200, y: 44 + 500, scale: 1 },
    `${44 - 7}px`,
  ]);
  expect(draft.className.split(" ")).toEqual(
    expect.arrayContaining(["bg-paper", "border-line"]),
  );
});

test("the bar goes with its card: drawn while part of the card is in the open part, and not drawn once the card is wholly out of it", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {
    "Working here": { x: 0, y: 0, width: 400, height: 100 },
    plan: { x: 0, y: 400, width: 400, height: 200 },
  });
  fireEvent.click(cardNamed(view, "plan"));
  const inView = barOf(view) !== null;
  fireEvent.wheel(groundOf(view), { deltaX: 0, deltaY: 300, deltaMode: 0 });
  const partly = barOf(view) !== null;
  fireEvent.wheel(groundOf(view), { deltaX: 0, deltaY: -1100, deltaMode: 0 });
  expect([
    inView,
    partly,
    cameraOf(view).y,
    selectedCards(view),
    barOf(view) === null,
  ]).toEqual([true, true, 749, ["plan"], true]);
});

test("a selected card with only its head in the pane, under the zoom corner's band, keeps its bar, standing inside the open part above the band", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {
    "Working here": { x: 0, y: 0, width: 400, height: 100 },
    plan: { x: 0, y: 540, width: 400, height: 200 },
    zoom: { x: 0, y: 560, width: 300, height: 40 },
  });
  fireEvent.click(cardNamed(view, "plan"));
  const style = barOf(view)?.parentElement?.style;
  expect([
    selectedCards(view),
    style === undefined ? null : Number.parseFloat(style.top) + 32 <= 560,
  ]).toEqual([["plan"], true]);
});

test("the bar covers no words: it stands beside its card's ring at the ring's top on the ground the column leaves free, not on the card above nor on its own head", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {
    "Working here": { x: 0, y: 0, width: 600, height: 100 },
    plan: { x: 0, y: 112, width: 400, height: 200 },
  });
  fireEvent.click(cardNamed(view, "plan"));
  const beside = [
    barOf(view)!.parentElement!.style.left,
    barOf(view)!.parentElement!.style.top,
  ];
  fireEvent.wheel(groundOf(view), { deltaX: 0, deltaY: 300, deltaMode: 0 });
  const style = barOf(view)!.parentElement!.style;
  expect([beside, [style.left, style.top]]).toEqual([
    [`${200 + 400 + 7 + 4}px`, `${24 + 112 - 7}px`],
    [`${200 + 400 + 7 + 4}px`, "0px"],
  ]);
});

test("a press that selects a card leaving its bar no clear spot moves the board once, just enough to give the bar a clear spot above the card", () => {
  const { view, redrawn } = drawnIn(MOSS_GARDEN, fixture(), {
    plan: { x: -200, y: 13, width: 1000, height: 546 },
  });
  fireEvent.click(cardNamed(view, "plan"));
  const camera = cameraOf(view);
  const style = barOf(view)!.parentElement!.style;
  const bar = {
    x: Number.parseFloat(style.left),
    y: Number.parseFloat(style.top),
    width: 80,
    height: 32,
  };
  const ring = {
    x: camera.x + (-200 - RING_OUT_PX) * camera.scale,
    y: camera.y + (13 - RING_OUT_PX) * camera.scale,
    width: (1000 + 2 * RING_OUT_PX) * camera.scale,
    height: (546 + 2 * RING_OUT_PX) * camera.scale,
  };
  redrawn(fixture());
  fireEvent.click(cardNamed(view, "plan"));
  expect([camera, bar.y, meets(bar, ring), cameraOf(view)]).toEqual([
    { x: 214.4, y: 32.288, scale: 0.952 },
    2,
    false,
    { x: 214.4, y: 32.288, scale: 0.952 },
  ]);
});

test("a card taller than the open part leaves the board where it is when pressed, and its bar keeps the corner", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {
    plan: { x: -200, y: 13, width: 1000, height: 700 },
  });
  fireEvent.click(cardNamed(view, "plan"));
  expect([cameraOf(view), barOf(view)!.parentElement!.style.top]).toEqual([
    { x: 214.4, y: 24, scale: 0.952 },
    `${24 + (13 - RING_OUT_PX) * 0.952}px`,
  ]);
});

test("a press that selects a card the open part can hold brings its whole ring in, not only the card", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {
    plan: { x: -185, y: 100, width: 970, height: 200 },
  });
  fireEvent.click(cardNamed(view, "plan"));
  const camera = cameraOf(view);
  expect([
    camera.x - 185 * camera.scale - RING_OUT_PX >= 0,
    camera.x + (970 - 185) * camera.scale + RING_OUT_PX <= 1000,
  ]).toEqual([true, true]);
});

test("a press on a card cut by the pane's edge brings its whole ring into the open part by the shortest move, with the margin, and opening a comment moves it no further", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {
    plan: { x: -400, y: 100, width: 400, height: 200 },
  });
  const card = cardNamed(view, "plan");
  fireEvent.click(card);
  const pressed = cameraOf(view);
  fireEvent.keyDown(card, { key: "m" });
  expect([
    pressed,
    cameraOf(view),
    within(barOf(view)!).getAllByRole("textbox", { name: "Comment" }).length,
  ]).toEqual([
    { x: 44 + 400 + RING_OUT_PX, y: 24, scale: 1 },
    { x: 44 + 400 + RING_OUT_PX, y: 24, scale: 1 },
    1,
  ]);
});

test("a card brought in by Tab that stands flush against the open part's edge lands with the same margin as one an arrow brings in", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {
    plan: { x: -176, y: -22, width: 600, height: 200 },
  });
  act(() => cardNamed(view, "plan").focus());
  expect(cameraOf(view)).toEqual({ x: 44 + 176, y: 44 + 22, scale: 1 });
});

test("a selected card's outline follows its card's corners, in ink, thicker and farther out than a changed card's 2 px accent outline", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {});
  fireEvent.click(cardNamed(view, "plan"));
  const marks = [
    "rounded-card",
    "data-selected:outline-ink",
    "outline-[3px]",
    "outline-offset-4",
    "outline-2",
    "outline-offset-2",
  ];
  expect(
    marks.map((mark) => cardNamed(view, "plan").classList.contains(mark)),
  ).toEqual([true, true, true, true, false, false]);
});

test("a card wider than the open part, brought in by Tab from far to the left, lands by its head: its start inside the open part, not its far end", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {
    plan: { x: -1500, y: 100, width: 1400, height: 200 },
  });
  fireEvent.click(view.getByRole("button", { name: "Back to 100 %" }));
  act(() => cardNamed(view, "plan").focus());
  expect(cameraOf(view)).toMatchObject({ x: 1500 + 4, scale: 1 });
});

test("when a selected card goes, the focus goes to the canvas, so Tab and Esc go on from there", () => {
  const data = fixture();
  const { view, redrawn } = drawnIn(MOSS_GARDEN, data, {
    plan: { x: 0, y: 100, width: 600, height: 200 },
  });
  act(() => cardNamed(view, "plan").focus());
  const selected = selectedCards(view);
  const plain = data.tendies.find((one) => one.id !== MOSS_GARDEN)!.board;
  redrawn({
    ...data,
    tendies: data.tendies.map((one) =>
      one.id === MOSS_GARDEN ? { ...one, board: plain } : one,
    ),
    drawn: data.drawn.filter((one) => one.region !== RegionId.spelled("plan")),
  });
  expect([selected, document.activeElement === groundOf(view)]).toEqual([
    ["plan"],
    true,
  ]);
});

test("with the comment on a proposed card as a whole open, its bar still holds Comment beside it", () => {
  const { view } = drawnIn(FERN, fixture(), {});
  const card = cardNamed(view, "canvas");
  fireEvent.click(card);
  fireEvent.keyDown(card, { key: "m" });
  expect([
    within(barOf(view)!).queryByRole("textbox", { name: "Comment" }) !== null,
    within(barOf(view)!)
      .queryAllByRole("button")
      .map((press) => press.getAttribute("aria-label"))
      .filter((name) => name !== null && /^(Comment on|Keep|Drop)/.test(name)),
  ]).toEqual([true, ["Comment on Page"]]);
});

const standing = (card: HTMLElement) => [
  card.closest("[data-placed-layer]") !== null,
  card.style.left,
  card.style.top,
];

test("a region on the canvas is moved by Move on its bar: dragged by it, the card follows the pointer, the canvas stays still, and the drop sends its place, the same place an agent's board.move makes", () => {
  const { view, acts } = drawnIn(MOSS_GARDEN, fixture(), {
    plan: { x: 0, y: 300, width: 600, height: 200 },
  });
  fireEvent.click(cardNamed(view, "plan"));
  const move = within(barOf(view)!).getByRole("button", {
    name: 'Move "Plan"',
  });
  const camera = cameraOf(view);
  fireEvent.pointerDown(move, {
    pointerId: 1,
    button: 0,
    clientX: 100,
    clientY: 100,
    pointerType: "mouse",
  });
  fireEvent.pointerMove(move, {
    pointerId: 1,
    clientX: 160,
    clientY: 140,
    pointerType: "mouse",
  });
  const following = cardNamed(view, "plan").style.transform;
  fireEvent.pointerUp(move, {
    pointerId: 1,
    clientX: 160,
    clientY: 140,
    pointerType: "mouse",
  });
  expect([
    following,
    standing(cardNamed(view, "plan")),
    acts,
    cameraOf(view),
  ]).toEqual([
    "translate(60px, 40px)",
    [true, "60px", "340px"],
    [
      {
        kind: "place",
        tendy: MOSS_GARDEN,
        place: { card: PLAN, x: 60, y: 340 },
      },
    ],
    camera,
  ]);
});

test("a card is dragged past where the board starts, to its left and above it, and stays where it is let go", () => {
  const { view, acts } = drawnIn(MOSS_GARDEN, fixture(), {
    plan: { x: 0, y: 300, width: 600, height: 200 },
  });
  fireEvent.click(cardNamed(view, "plan"));
  const move = within(barOf(view)!).getByRole("button", {
    name: 'Move "Plan"',
  });
  const mouse = { pointerId: 1, button: 0, pointerType: "mouse" };
  fireEvent.pointerDown(move, { ...mouse, clientX: 100, clientY: 100 });
  fireEvent.pointerMove(move, { ...mouse, clientX: -100, clientY: -300 });
  fireEvent.pointerUp(move, { ...mouse, clientX: -100, clientY: -300 });
  expect([standing(cardNamed(view, "plan")), acts]).toEqual([
    [true, "-200px", "-100px"],
    [
      {
        kind: "place",
        tendy: MOSS_GARDEN,
        place: { card: PLAN, x: -200, y: -100 },
      },
    ],
  ]);
});

test("a card let go after the canvas moved in the window with its size unchanged stays where it was let go, and the camera does not move", () => {
  const { view, scroll } = drawnIn(MOSS_GARDEN, fixture(), {
    plan: { x: 0, y: 300, width: 600, height: 200 },
  });
  const ground = view.container.querySelector<HTMLElement>(
    "[data-conversation]",
  )!;
  const boxOf = scroll.boxOf;
  scroll.boxOf = (element) =>
    element === ground
      ? { x: 0, y: -60, width: scroll.wide, height: scroll.tall }
      : boxOf(element);
  fireEvent.click(cardNamed(view, "plan"));
  const move = within(barOf(view)!).getByRole("button", {
    name: 'Move "Plan"',
  });
  const camera = cameraOf(view);
  fireEvent.pointerDown(move, {
    pointerId: 1,
    button: 0,
    clientX: 100,
    clientY: 100,
    pointerType: "mouse",
  });
  fireEvent.pointerMove(move, {
    pointerId: 1,
    clientX: 160,
    clientY: 140,
    pointerType: "mouse",
  });
  fireEvent.pointerUp(move, {
    pointerId: 1,
    clientX: 160,
    clientY: 140,
    pointerType: "mouse",
  });
  act(() => scroll.resize());
  expect([standing(cardNamed(view, "plan")), cameraOf(view)]).toEqual([
    [true, "60px", "340px"],
    camera,
  ]);
});

test("a card carried toward the open bubble keeps its bar, and the Move held in it, clear of the bubble", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {
    plan: { x: 0, y: 300, width: 500, height: 200 },
    bubble: { x: 600, y: 0, width: 400, height: 600 },
  });
  fireEvent.click(
    view.container.querySelector<HTMLButtonElement>("[data-tendy-press]")!,
  );
  fireEvent.click(cardNamed(view, "plan"));
  const move = within(barOf(view)!).getByRole("button", {
    name: 'Move "Plan"',
  });
  fireEvent.pointerDown(move, {
    pointerId: 1,
    button: 0,
    clientX: 100,
    clientY: 100,
    pointerType: "mouse",
  });
  fireEvent.pointerMove(move, {
    pointerId: 1,
    clientX: 400,
    clientY: 100,
    pointerType: "mouse",
  });
  const bar = barOf(view)!.parentElement!;
  expect([parseFloat(bar.style.left) + 80 <= 600, bar.style.transform]).toEqual(
    [true, ""],
  );
});

test("Move on a card's bar moves it by the arrow keys, 8 px a press and 40 px with Shift, sending each place", () => {
  const { view, acts } = drawnIn(MOSS_GARDEN, fixture(), {
    plan: { x: 0, y: 300, width: 600, height: 200 },
  });
  fireEvent.click(cardNamed(view, "plan"));
  const move = () =>
    within(barOf(view)!).getByRole("button", { name: 'Move "Plan"' });
  fireEvent.keyDown(move(), { key: "ArrowRight" });
  const focused = document.activeElement === move();
  fireEvent.keyDown(move(), { key: "ArrowDown", shiftKey: true });
  expect(focused).toBe(true);
  expect(acts).toEqual([
    { kind: "place", tendy: MOSS_GARDEN, place: { card: PLAN, x: 8, y: 300 } },
    { kind: "place", tendy: MOSS_GARDEN, place: { card: PLAN, x: 8, y: 340 } },
  ]);
});

test("a card its board placed stands at that place on the canvas when the board is drawn, and a card nobody placed is laid out as before", () => {
  const { view } = drawnIn(
    MOSS_GARDEN,
    placedOn(fixture(), MOSS_GARDEN, 240, 96),
    {},
  );
  expect([
    standing(cardNamed(view, "plan")),
    standing(cardNamed(view, "Working here")),
  ]).toEqual([
    [true, "240px", "96px"],
    [false, "", ""],
  ]);
});

const positionsAndWidths = (card: HTMLElement) =>
  card.className
    .split(" ")
    .filter((one) => /^(relative|absolute|w-|min-w-|data-placed:)/.test(one));

test("a placed card is as wide as a card in the column, 720 px at most, and like every card is never narrower than what it holds, so its words never break to a sliver", () => {
  const { view } = drawnIn(
    MOSS_GARDEN,
    placedOn(fixture(), MOSS_GARDEN, 240, 96),
    {},
  );
  expect(positionsAndWidths(cardNamed(view, "plan"))).toEqual([
    "w-auto",
    "min-w-min",
    "data-placed:w-[min(var(--container-reading),100%)]",
    "absolute",
  ]);
});

test("a placed note stands at its place, as wide as a card in the column, and its markdown fills it, so a table in it shows", () => {
  const data = {
    ...fixture(),
    tendies: fixture().tendies.map((one) =>
      one.id === MOSS_GARDEN
        ? {
            ...one,
            board: {
              ...one.board,
              places: [
                { card: { kind: "note" as const, name: "beds" }, x: 40, y: 0 },
              ],
            },
          }
        : one,
    ),
  };
  const { view } = drawnWithBodies(
    MOSS_GARDEN,
    data,
    {},
    fixtureBodies(),
    'root = Stack("stack", [Conversation("Talk", [beds])])\nbeds = Card([Title("Seed beds"), Markdown("| Bed | Crop |\\n|---|---|\\n| North | Peas |")])',
    NOWHERE,
  );
  const note = view.container.querySelector<HTMLElement>('[data-note="beds"]')!;
  expect([
    standing(note),
    positionsAndWidths(note),
    note.querySelector("table")!.closest(".self-stretch")?.parentElement ===
      note,
  ]).toEqual([
    [true, "40px", "0px"],
    [
      "min-w-0",
      "data-placed:w-[min(var(--container-reading),100%)]",
      "data-placed:min-w-min",
      "absolute",
    ],
    true,
  ]);
});

const loweredBy = (card: HTMLElement) => card.style.marginTop;

test("a card placed where it stood in the column leaves the card that slid up under it fully visible, below it", () => {
  const { view } = drawnIn(
    MOSS_GARDEN,
    placedOn(fixture(), MOSS_GARDEN, 0, 0),
    {
      plan: { x: 0, y: 0, width: 600, height: 200 },
      "Working here": { x: 0, y: 0, width: 600, height: 100 },
    },
  );
  expect([
    standing(cardNamed(view, "plan")),
    standing(cardNamed(view, "Working here")),
    loweredBy(cardNamed(view, "Working here")),
  ]).toEqual([[true, "0px", "0px"], [false, "", ""], "212px"]);
});

test("a placed card that grows taller pushes the card below it further down", () => {
  const boxes: Record<string, Box> = {
    plan: { x: 0, y: 0, width: 600, height: 200 },
    "Working here": { x: 0, y: 0, width: 600, height: 100 },
  };
  const { view, scroll } = drawnIn(
    MOSS_GARDEN,
    placedOn(fixture(), MOSS_GARDEN, 0, 0),
    boxes,
  );
  boxes.plan = { x: 0, y: 0, width: 600, height: 500 };
  act(() => scroll.resize());
  expect(loweredBy(cardNamed(view, "Working here"))).toBe("512px");
});

test("a card placed over another placed card does not cover it: the lower of the two stands below the higher", () => {
  const data = {
    ...fixture(),
    tendies: fixture().tendies.map((one) =>
      one.id === MOSS_GARDEN
        ? {
            ...one,
            board: {
              ...one.board,
              places: [
                { card: PLAN, x: 0, y: 300 },
                {
                  card: { kind: "note" as const, name: "beds" },
                  x: 40,
                  y: 350,
                },
              ],
            },
          }
        : one,
    ),
  };
  const { view } = drawnWithBodies(
    MOSS_GARDEN,
    data,
    {
      plan: { x: 0, y: 300, width: 600, height: 200 },
      "Seed beds": { x: 40, y: 350, width: 600, height: 120 },
    },
    fixtureBodies(),
    'root = Stack("stack", [Conversation("Talk", [Regions(), beds])])\nbeds = Card([Title("Seed beds"), Markdown("Peas")])',
    NOWHERE,
  );
  expect([
    standing(cardNamed(view, "plan")),
    standing(view.container.querySelector<HTMLElement>('[data-note="beds"]')!),
  ]).toEqual([
    [true, "0px", "300px"],
    [true, "40px", "512px"],
  ]);
});

test("a card lowered below a placed card makes room in the column, so the parts after it that are not cards move down with it and none is lowered on its own", () => {
  const { view } = drawnWithBodies(
    MOSS_GARDEN,
    placedOn(fixture(), MOSS_GARDEN, 0, 0),
    {
      plan: { x: 0, y: 0, width: 600, height: 200 },
      "Seed beds": { x: 0, y: 40, width: 600, height: 100 },
    },
    fixtureBodies(),
    'root = Stack("stack", [Conversation("Talk", [Markdown("Before the beds"), beds, Markdown("After the beds"), Regions()])])\nbeds = Card([Title("Seed beds"), Markdown("Peas")])',
    NOWHERE,
  );
  const parts = [
    ...view.container.querySelectorAll<HTMLElement>("[data-board-column] *"),
  ].filter((part) => part.style.marginTop !== "" || part.style.top !== "");
  expect(
    parts.map((part) => [
      part.getAttribute("data-card"),
      part.style.marginTop,
      part.style.top,
    ]),
  ).toEqual([
    ["Seed beds", "172px", ""],
    ["plan", "", "0px"],
  ]);
});

test("a card placed over a graph leaves the graph's nodes where the graph draws them, since only the board's own cards stand clear", () => {
  const chain = ["cut", "tests", "review"];
  const { view } = drawnWithBodies(
    MOSS_GARDEN,
    placedOn(fixture(), MOSS_GARDEN, 0, 0),
    {
      plan: { x: 0, y: 0, width: 600, height: 200 },
      ...Object.fromEntries(
        chain.map((id, at) => [
          `${id} (${id}) in Chain`,
          { x: at * 160, y: 20, width: 150, height: 48 },
        ]),
      ),
    },
    fixtureBodies(),
    [
      'root = Stack("stack", [Conversation("Talk", [work, Regions()])])',
      `work = Graph("Chain", [${chain.join(", ")}], [["cut", "tests", ""], ["tests", "review", ""]])`,
      ...chain.map((id) => `${id} = ["${id}", "${id}", "", "", "", ""]`),
    ].join("\n"),
    NOWHERE,
  );
  const nodes = chain.map((id) => cardNamed(view, `${id} (${id}) in Chain`));
  expect([
    nodes.length,
    nodes.map((node) => [node.style.marginTop, node.style.top]),
  ]).toEqual([
    3,
    [
      ["", ""],
      ["", ""],
      ["", ""],
    ],
  ]);
});

const placeAt = (element: HTMLElement, box: Box): void => {
  element.getBoundingClientRect = () => ({
    x: box.x,
    y: box.y,
    left: box.x,
    top: box.y,
    right: box.x + box.width,
    bottom: box.y + box.height,
    width: box.width,
    height: box.height,
    toJSON: () => box,
  });
};

const cardNames = (view: View) =>
  [...view.container.querySelectorAll("[data-card]")].map((card) =>
    card.getAttribute("data-card")!,
  );

test("⌘-click picks a card beside those already picked and a second ⌘-click puts it back, and with two picked no bar stands", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {});
  const [first, second] = cardNames(view);
  fireEvent.click(cardNamed(view, first!), { metaKey: true });
  fireEvent.click(cardNamed(view, second!), { metaKey: true });
  const both = selectedCards(view);
  const bar = barOf(view);
  fireEvent.click(cardNamed(view, first!), { metaKey: true });
  expect([both, bar, selectedCards(view)]).toEqual([
    [first!, second!],
    null,
    [second!],
  ]);
});

test("⌘-drag on the ground draws a box and picks every card it touches, a plain press after it still picks one, and Esc puts them all back", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {});
  const [first, second, third] = cardNames(view);
  placeAt(groundOf(view), { x: 0, y: 0, width: 1000, height: 600 });
  placeAt(cardNamed(view, first!), { x: 10, y: 10, width: 100, height: 50 });
  placeAt(cardNamed(view, second!), { x: 10, y: 100, width: 100, height: 50 });
  placeAt(cardNamed(view, third!), { x: 600, y: 400, width: 100, height: 50 });
  const ground = groundOf(view);
  fireEvent.pointerDown(ground, {
    pointerId: 1,
    button: 0,
    clientX: 0,
    clientY: 0,
    pointerType: "mouse",
    metaKey: true,
  });
  fireEvent.pointerMove(ground, {
    pointerId: 1,
    clientX: 200,
    clientY: 120,
    pointerType: "mouse",
    metaKey: true,
  });
  const drawing = view.container.querySelector("[data-picking-box]") !== null;
  fireEvent.pointerUp(ground, {
    pointerId: 1,
    clientX: 200,
    clientY: 120,
    pointerType: "mouse",
    metaKey: true,
  });
  fireEvent.click(ground, { metaKey: true, detail: 1 });
  const boxed = [
    selectedCards(view),
    view.container.querySelector("[data-picking-box]"),
  ];
  fireEvent.keyDown(cardNamed(view, first!), { key: "Escape" });
  expect([drawing, ...boxed, selectedCards(view)]).toEqual([
    true,
    [first!, second!],
    null,
    [],
  ]);
});

test("a ⌘-drag the system cancels draws nothing and picks nothing", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {});
  const [first] = cardNames(view);
  placeAt(groundOf(view), { x: 0, y: 0, width: 1000, height: 600 });
  placeAt(cardNamed(view, first!), { x: 10, y: 10, width: 100, height: 50 });
  const ground = groundOf(view);
  fireEvent.pointerDown(ground, {
    pointerId: 1,
    button: 0,
    clientX: 0,
    clientY: 0,
    pointerType: "mouse",
    metaKey: true,
  });
  fireEvent.pointerMove(ground, {
    pointerId: 1,
    clientX: 200,
    clientY: 120,
    pointerType: "mouse",
    metaKey: true,
  });
  fireEvent.pointerCancel(ground, {
    pointerId: 1,
    clientX: 200,
    clientY: 120,
    pointerType: "mouse",
  });
  expect([
    selectedCards(view),
    view.container.querySelector("[data-picking-box]"),
  ]).toEqual([[], null]);
});

test("on the Mac a Ctrl-click is no pick: it selects that card alone, as a plain press does", () => {
  const { view } = drawnIn(MOSS_GARDEN, fixture(), {});
  const [first, second] = cardNames(view);
  fireEvent.click(cardNamed(view, first!), { metaKey: true });
  fireEvent.click(cardNamed(view, second!), { ctrlKey: true });
  expect(selectedCards(view)).toEqual([second!]);
});

test("⌘ picks on the Mac and Ctrl picks everywhere else, never the other", () => {
  const keys = [
    { metaKey: true, ctrlKey: false },
    { metaKey: false, ctrlKey: true },
  ];
  expect([
    keys.map((one) => addsToPicked("mac", one)),
    keys.map((one) => addsToPicked("other", one)),
  ]).toEqual([
    [true, false],
    [false, true],
  ]);
});

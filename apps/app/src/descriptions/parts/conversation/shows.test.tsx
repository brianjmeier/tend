import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent } from "@testing-library/react";

import {
  CallId,
  PageId,
  RegionId,
  TendyId,
} from "../../../../../../packages/protocol/src/index";
import { manualClock } from "../../../../../../packages/world/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import { fixture, FIXTURE_NOW } from "../../../../../../packages/view/src/fake";
import { GARDEN_IN_VIEW } from "../../live";
import { windowOf } from "../../window";
import { showsOf, type Shows } from "../../shows";
import { fakeStored } from "../../../stored/fake";
import type { Box } from "../../../transcript/scroll";
import type { Size } from "../../../kit/measure";
import type { Json } from "../../../../../../packages/protocol/src/index";
import type { Stored } from "../../../stored/stored";
import {
  drawnWith,
  portsFor,
  SEEN_SEATS,
  UNSCRIPTED,
  windowFactsOn,
} from "../../../../test-support/descriptions/ports";
import {
  recordedPresses,
  MOSS_GARDEN,
} from "../../../../test-support/descriptions/seen-live";
import { fakeScroll } from "../../../../test-support/scroll";
import { fakeVisibility } from "../../../../test-support/visibility";
import { INSET_PX } from "../../../kit/inset";
import { GAP_PX, TENDY_PX } from "../tendy/sizes";

afterEach(cleanup);

const BOARD = 'root = Stack("stack", [Conversation("Talk", [Regions()])])';

const NOTES_AT = "2026-11-11T11:20:00.000Z";

const CANVAS = RegionId.spelled("canvas");

const BRING_CANVAS = { kind: "bring", region: CANVAS } as const;

const withNotes = (): Data => {
  const data = fixture();
  return {
    ...data,
    drawn: [
      ...data.drawn,
      {
        by: MOSS_GARDEN,
        region: CANVAS,
        view: {
          kind: "page",
          tendy: MOSS_GARDEN,
          page: PageId.spelled("rounding-notes"),
        },
        made: { kind: "tendy", tendy: MOSS_GARDEN },
        at: NOTES_AT,
      },
    ],
  };
};

const NOTHING: Box = { x: 0, y: 0, width: 0, height: 0 };

const COMPOSER_TALL = 159;

const KEY = `tend.canvas.seen.${MOSS_GARDEN}`;

const NOTES_MARK = `${NOTES_AT}#1`;

const SEEN = { plan: "2026-11-11T11:18:00.000Z", canvas: NOTES_MARK };

type Sized = {
  readonly wide: number;
  readonly tall: number;
  readonly extent: Size;
  readonly boxes: Readonly<Record<string, Box>>;
};

const DESK: Sized = {
  wide: 1000,
  tall: 600,
  extent: { width: 536, height: 900 },
  boxes: {
    plan: { x: 0, y: 0, width: 536, height: 200 },
    canvas: { x: 0, y: 700, width: 536, height: 200 },
  },
};

const WIDE_DESK: Sized = {
  ...DESK,
  boxes: {
    ...DESK.boxes,
    wide: { x: 0, y: 700, width: 1500, height: 200 },
  },
};

const PHONE: Sized = {
  wide: 380,
  tall: 820,
  extent: { width: 693, height: 900 },
  boxes: {
    plan: { x: 0, y: 0, width: 693, height: 200 },
    canvas: { x: 0, y: 700, width: 693, height: 200 },
  },
};

const drawnSized = async (shows: Shows, sized: Sized, seen: Json) =>
  drawnOn(BOARD, shows, sized, seen);

const drawnOn = async (
  board: string,
  shows: Shows,
  sized: Sized,
  seen: Json,
) => {
  const stored = fakeStored();
  await stored.write(KEY, seen);
  const scroll = fakeScroll();
  scroll.wide = sized.wide;
  scroll.tall = sized.tall;
  scroll.extent = sized.extent;
  scroll.boxOf = (element) =>
    sized.boxes[
      element.getAttribute("data-drawn-ask") ??
        element.getAttribute("data-card") ??
        element.getAttribute("data-region-part") ??
        element.getAttribute("data-page-part") ??
        (element.hasAttribute("data-wide") ? "wide" : "")
    ] ?? NOTHING;
  const clock = manualClock(0);
  const recorded = recordedPresses(UNSCRIPTED);
  const ports = {
    ...portsFor(
      {
        data: withNotes(),
        now: FIXTURE_NOW,
        here: MOSS_GARDEN,
        inView: GARDEN_IN_VIEW,
      },
      recorded.presses,
      () => {},
    ),
    window: windowOf({
      ...windowFactsOn(UNSCRIPTED, []),
      scroll,
      timers: clock,
      visibility: fakeVisibility(),
      stored,
      shows,
    }),
    seats: {
      ...SEEN_SEATS,
      beside: { ...SEEN_SEATS.beside, drawn: () => () => {} },
    },
  };
  const view = drawnWith(board, ports);
  await act(async () => {});
  return { view, clock, stored, scroll, seen: recorded.seen };
};

const drawnShowing = async (shows: Shows) =>
  (await drawnSized(shows, DESK, SEEN)).view;

type View = Awaited<ReturnType<typeof drawnShowing>>;

const keptIn = async (stored: Stored): Promise<Json | null> => {
  const read = await stored.read(KEY, "once");
  return read.kind === "read" ? read.value : null;
};

const cameraOf = (view: View) => {
  const world = view.container.querySelector<HTMLElement>(
    "[data-board-column]",
  )!;
  const [x, y, scale] = (
    world.style.transform.match(/-?[\d.]+(e-?\d+)?/g) ?? []
  ).map(Number);
  return {
    x: Math.round(x! * 1000) / 1000,
    y: Math.round(y! * 1000) / 1000,
    scale: Math.round(scale! * 1000) / 1000,
  };
};

const outlinedIn = (view: View): readonly string[] =>
  [...view.container.querySelectorAll("[data-region-part].outline-accent")].map(
    (one) => one.getAttribute("data-region-part")!,
  );

const focusedCard = (): string | null =>
  document.activeElement instanceof HTMLElement
    ? document.activeElement.getAttribute("data-card")
    : null;

test("a card wished for before its garden is drawn is brought wholly into the open part and marked as a card link marks it once the canvas has it, and the wish is taken", async () => {
  const shows = showsOf();
  shows.want({ tendy: MOSS_GARDEN, view: BRING_CANVAS });
  const view = await drawnShowing(shows);
  expect([
    cameraOf(view),
    outlinedIn(view),
    focusedCard(),
    shows.wanted(MOSS_GARDEN),
  ]).toEqual([{ x: 232, y: -344, scale: 1 }, ["canvas"], "canvas", null]);
});

test("with the garden already drawn, a wish only moves its canvas to the card and marks it", async () => {
  const shows = showsOf();
  const view = await drawnShowing(shows);
  const before = [cameraOf(view), outlinedIn(view)];
  act(() => shows.want({ tendy: MOSS_GARDEN, view: BRING_CANVAS }));
  expect([
    before,
    cameraOf(view),
    outlinedIn(view),
    shows.wanted(MOSS_GARDEN),
  ]).toEqual([
    [{ x: 232, y: 24, scale: 1 }, []],
    { x: 232, y: -344, scale: 1 },
    ["canvas"],
    null,
  ]);
});

test("on a desktop zoomed out to a third, a wish goes back to the zoom the garden opens at before the card is brought in", async () => {
  const shows = showsOf();
  const { view } = await drawnSized(shows, WIDE_DESK, SEEN);
  const opened = cameraOf(view).scale;
  ["Zoom out to 50 %", "Zoom out to 33 %"].forEach((name) =>
    fireEvent.click(view.getByRole("button", { name })),
  );
  const zoomed = cameraOf(view).scale;
  act(() => shows.want({ tendy: MOSS_GARDEN, view: BRING_CANVAS }));
  expect([opened, zoomed, cameraOf(view).scale, outlinedIn(view)]).toEqual([
    0.635,
    0.33,
    0.635,
    ["canvas"],
  ]);
});

test("on a phone whose garden opens under half size, a wish from further out brings the card in at the zoom the garden opens at, and the card then counts as seen", async () => {
  const shows = showsOf();
  const { view, clock, stored } = await drawnSized(shows, PHONE, {
    ...SEEN,
    canvas: "2026-11-10T09:00:00.000Z",
  });
  fireEvent.click(view.getByRole("button", { name: /^Zoom out/ }));
  const zoomed = cameraOf(view).scale;
  act(() => shows.want({ tendy: MOSS_GARDEN, view: BRING_CANVAS }));
  const scale = cameraOf(view).scale;
  act(() => clock.advance(1_000));
  expect([zoomed, scale, await keptIn(stored)]).toEqual([0.33, 0.479, SEEN]);
});

test("with the bubble at its largest step over the whole canvas, a wish steps the bubble down off the canvas, not to its smallest, and then brings the card into view and marks it", async () => {
  const shows = showsOf();
  const view = await drawnShowing(shows);
  fireEvent.click(
    view.container.querySelector<HTMLButtonElement>("[data-tendy-press]")!,
  );
  [1, 2, 3, 4].forEach(() => {
    const bigger = view.queryByRole("button", { name: "Make it bigger" });
    if (bigger !== null) fireEvent.click(bigger);
  });
  const largest =
    view.queryByRole("button", { name: "Make it smaller" }) !== null;
  act(() => shows.want({ tendy: MOSS_GARDEN, view: BRING_CANVAS }));
  const camera = cameraOf(view);
  const card = {
    top: camera.y + 700 * camera.scale,
    bottom: camera.y + 900 * camera.scale,
  };
  const bubble = view.container.querySelector<HTMLElement>("[data-bubble]")!;
  expect([
    largest,
    view.queryByRole("button", { name: "Make it bigger" }) !== null,
    bubble.style.height !== "",
    card.top >= 0 && card.bottom <= DESK.tall,
    outlinedIn(view),
  ]).toEqual([true, true, true, true, ["canvas"]]);
});

test("at 1440 by 900 with the bubble at its largest step, a wish steps the bubble down only as far as the card needs and lands the card wholly clear of it", async () => {
  const shows = showsOf();
  const pane = { width: 1186, height: 848 };
  const counter = { x: 0, y: 2100, width: 693, height: 214 };
  const look: Sized = {
    wide: pane.width,
    tall: pane.height,
    extent: { width: 693, height: 2314 },
    boxes: { plan: { x: 0, y: 0, width: 466, height: 2000 }, canvas: counter },
  };
  const { view, scroll } = await drawnSized(shows, look, SEEN);
  const drawnBox = scroll.boxOf;
  scroll.boxOf = (element) => {
    if (!element.hasAttribute("data-bubble")) return drawnBox(element);
    const width = parseFloat(element.style.width);
    const height =
      element.style.height === ""
        ? COMPOSER_TALL
        : parseFloat(element.style.height);
    return {
      x: pane.width - INSET_PX - width,
      y: pane.height - INSET_PX - TENDY_PX - GAP_PX - height,
      width,
      height,
    };
  };
  fireEvent.click(
    view.container.querySelector<HTMLButtonElement>("[data-tendy-press]")!,
  );
  [1, 2, 3, 4].forEach(() => {
    const bigger = view.queryByRole("button", { name: "Make it bigger" });
    if (bigger !== null) fireEvent.click(bigger);
  });
  const before = scroll.boxOf(
    view.container.querySelector<HTMLElement>("[data-bubble]")!,
  );
  act(() => shows.want({ tendy: MOSS_GARDEN, view: BRING_CANVAS }));
  await act(async () => {});
  const bubble = scroll.boxOf(
    view.container.querySelector<HTMLElement>("[data-bubble]")!,
  );
  const camera = cameraOf(view);
  const card = {
    x: camera.x + counter.x * camera.scale,
    y: camera.y + counter.y * camera.scale,
    width: counter.width * camera.scale,
    height: counter.height * camera.scale,
  };
  const clear =
    card.x + card.width <= bubble.x || card.y + card.height <= bubble.y;
  const inPane =
    card.x >= 0 &&
    card.y >= 0 &&
    card.x + card.width <= pane.width &&
    card.y + card.height <= pane.height;
  expect([
    bubble.width < before.width,
    bubble.height,
    clear,
    inPane,
    outlinedIn(view),
  ]).toEqual([true, before.height, true, true, ["canvas"]]);
});

test("at 1440 by 900 with one card held at its ceiling of 40,000 px among three others, Fit goes to the zoom the garden opens at, from the top, with the first card in view", async () => {
  const first = { x: 0, y: 0, width: 693, height: 214 };
  const look: Sized = {
    wide: 1186,
    tall: 848,
    extent: { width: 720, height: 40_000 + 3 * 238 },
    boxes: {
      canvas: first,
      plan: { x: 0, y: 238, width: 720, height: 40_000 },
    },
  };
  const { view } = await drawnSized(showsOf(), look, SEEN);
  const opened = cameraOf(view);
  fireEvent.click(view.getByRole("button", { name: "Zoom out to 75 %" }));
  fireEvent.click(view.getByRole("button", { name: /^Fit / }));
  const words = view
    .getByRole("button", { name: /^Fit / })
    .getAttribute("aria-label");
  const fitted = cameraOf(view);
  const top = fitted.y + first.y * fitted.scale;
  expect([
    fitted,
    opened,
    top >= 0 && top + first.height * fitted.scale <= look.tall,
    words,
  ]).toEqual([
    opened,
    { x: (1186 - 720) / 2, y: 24, scale: 1 },
    true,
    "Fit the widest card across the canvas, from the top",
  ]);
});

test("a wish for a card the garden does not hold moves nothing, marks nothing and says nothing", async () => {
  const shows = showsOf();
  const gone = { kind: "bring", region: RegionId.spelled("gone") } as const;
  shows.want({ tendy: MOSS_GARDEN, view: gone });
  const view = await drawnShowing(shows);
  expect([
    cameraOf(view),
    outlinedIn(view),
    view.queryAllByRole("status").length,
    shows.wanted(MOSS_GARDEN),
  ]).toEqual([{ x: 232, y: 24, scale: 1 }, [], 0, gone]);
});

test("a view a Tendy asked with board.reveal moves the canvas: a size in percent about the middle of the room, from the top, then Fit from the top, and each is taken once shown", async () => {
  const shows = showsOf();
  const view = await drawnShowing(shows);
  act(() =>
    shows.want({ tendy: MOSS_GARDEN, view: { kind: "zoom", percent: 200 } }),
  );
  const zoomed = [
    cameraOf(view),
    view.getByRole("button", { name: "Back to 100 %" }).textContent,
    shows.wanted(MOSS_GARDEN),
  ];
  act(() => shows.want({ tendy: MOSS_GARDEN, view: { kind: "fit" } }));
  expect([zoomed, cameraOf(view), shows.wanted(MOSS_GARDEN)]).toEqual([
    [{ x: -36, y: 48, scale: 2 }, "200 %", null],
    { x: 232, y: 24, scale: 1 },
    null,
  ]);
});

test("Fit wished for before its garden is drawn fits the cards the canvas has once it is measured, and the wish is taken", async () => {
  const shows = showsOf();
  shows.want({ tendy: MOSS_GARDEN, view: { kind: "fit" } });
  const { view } = await drawnSized(shows, WIDE_DESK, SEEN);
  expect([cameraOf(view), shows.wanted(MOSS_GARDEN)]).toEqual([
    { x: 24, y: 24, scale: 0.635 },
    null,
  ]);
});

test("Zoom in and then Back to 100 % puts the board back where it opened", async () => {
  const shows = showsOf();
  const view = await drawnShowing(shows);
  const opened = cameraOf(view);
  fireEvent.click(view.getByRole("button", { name: "Zoom in to 125 %" }));
  const zoomed = cameraOf(view);
  fireEvent.click(view.getByRole("button", { name: "Back to 100 %" }));
  expect([zoomed, cameraOf(view)]).toEqual([
    { x: 165, y: 30, scale: 1.25 },
    opened,
  ]);
});

test("the bar's presses call board.reveal for the board they stand on, and the board moves at once", async () => {
  const shows = showsOf();
  const { view, seen } = await drawnSized(shows, DESK, SEEN);
  fireEvent.click(view.getByRole("button", { name: "Zoom in to 125 %" }));
  const zoomed = cameraOf(view).scale;
  fireEvent.click(view.getByRole("button", { name: /^Fit / }));
  fireEvent.click(view.getByRole("button", { name: "Back to 100 %" }));
  expect([zoomed, cameraOf(view).scale, seen]).toEqual([
    1.25,
    1,
    [
      {
        kind: "viewBoard",
        garden: MOSS_GARDEN,
        view: { kind: "zoom", percent: 125 },
      },
      { kind: "viewBoard", garden: MOSS_GARDEN, view: { kind: "fit" } },
      {
        kind: "viewBoard",
        garden: MOSS_GARDEN,
        view: { kind: "zoom", percent: 100 },
      },
    ],
  ]);
});

const WITH_A_NOTE =
  'root = Stack("stack", [Conversation("Talk", [Regions(), beds])])\nbeds = Card([Title("Seed beds"), Markdown("North bed: peas")])';

test("a wish for a note brings that note wholly into the open part and focuses it, and the wish is taken", async () => {
  const shows = showsOf();
  const sized: Sized = {
    ...DESK,
    extent: { width: 536, height: 1200 },
    boxes: {
      ...DESK.boxes,
      "Seed beds": { x: 0, y: 1000, width: 600, height: 120 },
    },
  };
  const { view } = await drawnOn(WITH_A_NOTE, shows, sized, SEEN);
  const before = cameraOf(view);
  act(() =>
    shows.want({ tendy: MOSS_GARDEN, view: { kind: "note", note: "beds" } }),
  );
  const camera = cameraOf(view);
  const top = camera.y + 1000 * camera.scale;
  const focused =
    document.activeElement instanceof HTMLElement
      ? document.activeElement.getAttribute("data-note")
      : null;
  expect([
    camera.y < before.y,
    top >= 0 && top + 120 * camera.scale <= DESK.tall,
    focused,
    shows.wanted(MOSS_GARDEN),
  ]).toEqual([true, true, "beds", null]);
});

const WITH_A_QUESTION =
  'root = Stack("stack", [Conversation("Talk", [Regions(), beds])])\nbeds = Card([Title("Seed beds"), Markdown("North bed: peas"), Decision("ask-cap", [])])';

test("a wish for a question drawn in a note brings the note from its explanation down to the question, keeping the question whole when the note is taller than the screen, and focuses the question", async () => {
  const shows = showsOf();
  const sized = (note: Box, question: Box): Sized => ({
    ...DESK,
    extent: { width: 536, height: 3000 },
    boxes: { ...DESK.boxes, "Seed beds": note, "ask-cap": question },
  });
  const shown = async (note: Box, question: Box) => {
    const { view } = await drawnOn(
      WITH_A_QUESTION,
      shows,
      sized(note, question),
      SEEN,
    );
    act(() =>
      shows.want({
        tendy: MOSS_GARDEN,
        view: { kind: "ask", ask: CallId.spelled("ask-cap") },
      }),
    );
    const camera = cameraOf(view);
    const at = (y: number) => camera.y + y * camera.scale;
    const focused =
      document.activeElement instanceof HTMLElement
        ? document.activeElement.getAttribute("data-drawn-ask")
        : null;
    const read = [
      at(note.y) >= 0,
      at(question.y) >= 0 && at(question.y + question.height) <= DESK.tall,
      focused,
      shows.wanted(MOSS_GARDEN),
    ];
    cleanup();
    return read;
  };
  expect([
    await shown(
      { x: 0, y: 1000, width: 600, height: 300 },
      { x: 0, y: 1150, width: 600, height: 120 },
    ),
    await shown(
      { x: 0, y: 1000, width: 600, height: 1600 },
      { x: 0, y: 2400, width: 600, height: 150 },
    ),
  ]).toEqual([
    [true, true, "ask-cap", null],
    [false, true, "ask-cap", null],
  ]);
});

test("a wish for a garden out of view moves it only if that garden is opened next: another garden opened first drops it", () => {
  const shows = showsOf();
  const fern = TendyId.spelled("t-fern");
  const sorrel = TendyId.spelled("t-sorrel");
  shows.want({ tendy: fern, view: BRING_CANVAS });
  shows.want({ tendy: sorrel, view: BRING_CANVAS });
  shows.keepOnly([fern]);
  expect([shows.wanted(fern), shows.wanted(sorrel)]).toEqual([
    BRING_CANVAS,
    null,
  ]);
});

test("a wish for an element of a region's page brings that element, not the whole card, into the open part and focuses its card", async () => {
  const shows = showsOf();
  const tall = { x: 0, y: 700, width: 600, height: 1200 };
  const { view, scroll } = await drawnSized(
    shows,
    {
      ...DESK,
      extent: { width: 536, height: 1900 },
      boxes: { ...DESK.boxes, canvas: tall },
    },
    SEEN,
  );
  const card = view.container.querySelector<HTMLElement>(
    '[data-card="canvas"]',
  )!;
  const frame = document.createElement("iframe");
  frame.setAttribute("srcdoc", "<p>Rounding</p>");
  card.append(frame);
  await act(async () => {});
  frame.contentDocument!.body.innerHTML =
    '<p>Rounding</p><details><summary>Reference</summary><details><summary>Risks</summary><section id="risks">Seed may be late</section></details></details>';
  const drawnBox = scroll.boxOf;
  scroll.boxOf = (element) => {
    if (element === frame) return tall;
    if (element.id === "risks") return { x: 0, y: 900, width: 300, height: 40 };
    return drawnBox(element);
  };
  act(() =>
    shows.want({
      tendy: MOSS_GARDEN,
      view: { kind: "element", region: CANVAS, element: "risks" },
    }),
  );
  const camera = cameraOf(view);
  const top = camera.y + 1600 * camera.scale;
  const folds = [...frame.contentDocument!.querySelectorAll("details")].map(
    (fold) => fold.open,
  );
  expect([
    top >= 0 && top + 40 * camera.scale <= DESK.tall,
    camera.y + 700 * camera.scale < 0,
    focusedCard(),
    shows.wanted(MOSS_GARDEN),
    folds,
  ]).toEqual([true, true, "canvas", null, [true, true]]);
});

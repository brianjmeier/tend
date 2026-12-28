import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent } from "@testing-library/react";

import {
  addRegion,
  CallId,
  lockedBoard,
  PageId,
  questionsOf,
  RegionId,
  withQuestions,
  type Json,
} from "../../../../../../packages/protocol/src/index";
import { manualClock } from "../../../../../../packages/world/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import {
  CATALOGUE,
  FIXTURE_NOW,
  fixture,
} from "../../../../../../packages/view/src/fake";
import { GARDEN_IN_VIEW } from "../../live";
import { keptStill } from "./seen";
import { windowOf } from "../../window";
import { fakeStored, storedOn, type Facts } from "../../../stored/fake";
import type { Stored } from "../../../stored/stored";
import type { Box } from "../../../transcript/scroll";
import type { Size } from "../../../kit/measure";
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
import { computer } from "../../../../test-support/stored";
import {
  fakeVisibility,
  type FakeVisibility,
} from "../../../../test-support/visibility";

afterEach(cleanup);

const BOARD = 'root = Stack("stack", [Conversation("Talk", [Regions()])])';

const KEY = `tend.canvas.seen.${MOSS_GARDEN}`;

const PLAN_AT = "2026-11-11T11:18:00.000Z";

const NOTES_AT = "2026-11-11T11:20:00.000Z";

const NOTES_MARK = `${NOTES_AT}#1`;

const STALE = "2026-11-10T09:00:00.000Z";

const withNotes = (revision: number): Data => {
  const data = fixture();
  return {
    ...data,
    drawn: [
      ...data.drawn,
      {
        by: MOSS_GARDEN,
        region: RegionId.spelled("canvas"),
        view: {
          kind: "page",
          tendy: MOSS_GARDEN,
          page: PageId.spelled("rounding-notes"),
        },
        made: { kind: "tendy", tendy: MOSS_GARDEN },
        at: NOTES_AT,
      },
    ],
    pages: data.pages.map((page) =>
      page.tendy === MOSS_GARDEN && page.page === "rounding-notes"
        ? { ...page, revision }
        : page,
    ),
  };
};

const planAt = (data: Data, at: string): Data => ({
  ...data,
  drawn: data.drawn.map((one) =>
    one.by === MOSS_GARDEN && one.region === "plan" ? { ...one, at } : one,
  ),
});

const NOTHING: Box = { x: 0, y: 0, width: 0, height: 0 };

type Boxes = Readonly<Record<string, Box>> & { readonly bubble: Box };

const belowIn = (column: number): Boxes => ({
  plan: { x: 0, y: 0, width: column, height: 200 },
  canvas: { x: 0, y: 700, width: column, height: 200 },
  bubble: NOTHING,
});

const BELOW = belowIn(600);

const recording = (stored: Facts) => {
  const writes: (readonly [string, Json | null])[] = [];
  const refusing = { now: null as string | null };
  const port = storedOn({
    ...stored,
    write: async (key, value) => {
      writes.push([key, value]);
      if (refusing.now !== null) return refusing.now;
      return stored.write(key, value);
    },
  });
  return { port, writes, refusing };
};

const CHIP: Size = { width: 30, height: 26 };

type Sized = {
  readonly wide: number;
  readonly tall: number;
  readonly extent: Size;
};

const WIDE: Sized = {
  wide: 1000,
  tall: 600,
  extent: { width: 600, height: 900 },
};

const drawnOn = (stored: Stored, data: Data, boxes: Boxes) =>
  drawnSeenBy(stored, data, boxes, fakeVisibility(), WIDE);

const drawnSeenBy = (
  stored: Stored,
  data: Data,
  boxes: Boxes,
  visibility: FakeVisibility,
  sized: Sized,
) => drawnBoard(BOARD, stored, data, boxes, visibility, sized);

const drawnBoard = (
  board: string,
  stored: Stored,
  data: Data,
  boxes: Boxes,
  visibility: FakeVisibility,
  sized: Sized,
) => {
  const scroll = fakeScroll();
  scroll.wide = sized.wide;
  scroll.tall = sized.tall;
  scroll.extent = sized.extent;
  scroll.sizeOf = (element) =>
    element.hasAttribute("data-compass") ? CHIP : null;
  scroll.boxOf = (element) => {
    if (element.hasAttribute("data-bubble")) return boxes.bubble;
    if (element.hasAttribute("data-zoom")) return boxes.zoom ?? NOTHING;
    if (element.hasAttribute("data-tendy-press")) return boxes.tendy ?? NOTHING;
    return (
      boxes[
        element.getAttribute("data-card") ??
          element.getAttribute("data-region-part") ??
          element.getAttribute("data-page-part") ??
          element.getAttribute("data-ask") ??
          ""
      ] ?? NOTHING
    );
  };
  const clock = manualClock(0);
  const portsOf = (shown: Data) => ({
    ...portsFor(
      {
        data: shown,
        now: FIXTURE_NOW,
        here: MOSS_GARDEN,
        inView: GARDEN_IN_VIEW,
      },
      recordedPresses(UNSCRIPTED).presses,
      () => {},
    ),
    window: windowOf({
      ...windowFactsOn(UNSCRIPTED, []),
      scroll,
      timers: clock,
      visibility,
      stored,
    }),
    seats: {
      ...SEEN_SEATS,
      beside: { ...SEEN_SEATS.beside, drawn: () => () => {} },
    },
  });
  const view = drawnWith(board, portsOf(data));
  return {
    view,
    clock,
    visibility,
    redraw: (shown: Data) => view.redraw(board, portsOf(shown)),
  };
};

type View = ReturnType<typeof drawnOn>["view"];

const outlinedIn = (view: View): readonly string[] =>
  [...view.container.querySelectorAll("[data-region-part].outline-accent")].map(
    (one) => one.getAttribute("data-region-part")!,
  );

const arrowsIn = (view: View): readonly (readonly [string, string, string])[] =>
  [...view.container.querySelectorAll<HTMLButtonElement>("[data-compass]")].map(
    (one) => [
      one.getAttribute("data-compass")!,
      one.getAttribute("aria-label")!,
      one.textContent ?? "",
    ],
  );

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

const keptIn = async (stored: Stored): Promise<Json | null> => {
  const read = await stored.read(KEY, "once");
  return read.kind === "read" ? read.value : null;
};

const seeded = async (value: Json) => {
  const stored = fakeStored();
  await stored.write(KEY, value);
  return stored;
};

const settledAfter = (
  clock: ReturnType<typeof manualClock>,
  ms: number,
): Promise<void> => act(async () => clock.advance(ms));

const after = (clock: ReturnType<typeof manualClock>, ms: number): void =>
  act(() => clock.advance(ms));

test("a garden opened with nothing kept records every drawing it shows as seen, and outlines nothing", async () => {
  const stored = fakeStored();
  const { view } = drawnOn(stored, withNotes(1), BELOW);
  expect([outlinedIn(view), arrowsIn(view), await keptIn(stored)]).toEqual([
    [],
    [],
    { plan: PLAN_AT, canvas: NOTES_MARK },
  ]);
});

test("until the store has answered nothing is outlined and nothing is recorded", () => {
  const { port, writes } = recording({
    read: async () => ({ kind: "read", value: null }),
    write: async () => null,
    follow: () => () => {},
  });
  const { view, clock } = drawnOn(port, withNotes(1), BELOW);
  after(clock, 2000);
  expect([outlinedIn(view), arrowsIn(view), writes]).toEqual([[], [], []]);
});

test("a drawing changed since it was seen is outlined in the accent 2 px out, and loses it after 1,000 ms in view, not 999", async () => {
  const stored = await seeded({ plan: STALE, canvas: NOTES_MARK });
  const { view, clock } = drawnOn(stored, withNotes(1), BELOW);
  const outline = view.container.querySelector(
    "[data-region-part].outline-accent",
  )!;
  const drawnAs = ["outline-2", "outline-accent", "outline-offset-2"].every(
    (name) => outline.classList.contains(name),
  );
  after(clock, 999);
  const early = outlinedIn(view);
  after(clock, 1);
  expect([drawnAs, early, outlinedIn(view), await keptIn(stored)]).toEqual([
    true,
    ["plan"],
    [],
    { plan: PLAN_AT, canvas: NOTES_MARK },
  ]);
});

test("a changed card keeps its accent outline once drawn as a card, nothing on it takes the outline away, and selected it is told apart by its selected mark", async () => {
  const stored = await seeded({ plan: STALE, canvas: NOTES_MARK });
  const { view } = drawnOn(stored, withNotes(1), BELOW);
  const plan = view.container.querySelector<HTMLElement>('[data-card="plan"]')!;
  const changed = [
    plan.classList.contains("outline-accent"),
    plan.classList.contains("outline-none"),
    plan.hasAttribute("data-selected"),
  ];
  fireEvent.click(plan);
  const selected = [
    plan.classList.contains("outline-accent"),
    plan.classList.contains("outline-none"),
    plan.hasAttribute("data-selected"),
  ];
  expect([changed, selected]).toEqual([
    [true, false, false],
    [true, false, true],
  ]);
});

test("a hidden window does not count, and once shown again the second starts over", async () => {
  const stored = await seeded({ plan: STALE, canvas: NOTES_MARK });
  const { view, clock, visibility } = drawnOn(stored, withNotes(1), BELOW);
  after(clock, 600);
  act(() => visibility.hide());
  after(clock, 2000);
  const hidden = outlinedIn(view);
  act(() => visibility.show());
  after(clock, 600);
  const restarted = outlinedIn(view);
  after(clock, 400);
  expect([hidden, restarted, outlinedIn(view)]).toEqual([
    ["plan"],
    ["plan"],
    [],
  ]);
});

test("a window that opens hidden marks nothing seen until it is shown, and then a second after", async () => {
  const { port, writes } = recording(
    await seeded({ plan: STALE, canvas: NOTES_MARK }),
  );
  const visibility = fakeVisibility();
  visibility.hide();
  const { view, clock } = drawnSeenBy(
    port,
    withNotes(1),
    BELOW,
    visibility,
    WIDE,
  );
  await settledAfter(clock, 3000);
  const hidden = [outlinedIn(view), writes.length];
  act(() => visibility.show());
  await settledAfter(clock, 1000);
  expect([hidden, outlinedIn(view), await keptIn(port)]).toEqual([
    [["plan"], 0],
    [],
    { plan: PLAN_AT, canvas: NOTES_MARK },
  ]);
});

test("a scale under 50 % does not count", async () => {
  const stored = await seeded({ plan: STALE, canvas: NOTES_MARK });
  const { view, clock } = drawnOn(stored, withNotes(1), BELOW);
  const zoomOut = view.getByRole("button", { name: /^Zoom out/ });
  [1, 2, 3, 4, 5].forEach(() => fireEvent.click(zoomOut));
  after(clock, 2000);
  const small = [cameraOf(view).scale, outlinedIn(view)];
  fireEvent.click(view.getByRole("button", { name: /^Zoom in/ }));
  after(clock, 2000);
  const stillSmall = [cameraOf(view).scale, outlinedIn(view)];
  fireEvent.click(view.getByRole("button", { name: /^Zoom in/ }));
  after(clock, 1000);
  expect([small, stillSmall, [cameraOf(view).scale, outlinedIn(view)]]).toEqual(
    [
      [0.25, ["plan"]],
      [0.33, ["plan"]],
      [0.5, []],
    ],
  );
});

const WIDE_PHONE: Sized = {
  wide: 380,
  tall: 820,
  extent: { width: 693, height: 900 },
};

const WIDE_CARDS: Boxes = {
  plan: { x: 0, y: 0, width: 693, height: 200 },
  canvas: { x: 0, y: 700, width: 693, height: 200 },
  bubble: NOTHING,
};

test("on a phone a garden with a card wider than the screen opens under half size, and its changed card is seen a second after without a zoom", async () => {
  const stored = await seeded({ plan: STALE, canvas: NOTES_MARK });
  const { view, clock } = drawnSeenBy(
    stored,
    withNotes(1),
    WIDE_CARDS,
    fakeVisibility(),
    WIDE_PHONE,
  );
  const opened = [cameraOf(view).scale, outlinedIn(view)];
  after(clock, 1000);
  expect([opened, outlinedIn(view), await keptIn(stored)]).toEqual([
    [0.479, ["plan"]],
    [],
    { plan: PLAN_AT, canvas: NOTES_MARK },
  ]);
});

test("on a phone zoomed out below the zoom its garden opened at, a changed card is not seen", async () => {
  const stored = await seeded({ plan: STALE, canvas: NOTES_MARK });
  const { view, clock } = drawnSeenBy(
    stored,
    withNotes(1),
    WIDE_CARDS,
    fakeVisibility(),
    WIDE_PHONE,
  );
  fireEvent.click(view.getByRole("button", { name: /^Zoom out/ }));
  after(clock, 2000);
  expect([cameraOf(view).scale, outlinedIn(view)]).toEqual([0.33, ["plan"]]);
});

test("a card under the open bubble is not seen, and is seen a second after the bubble folds", async () => {
  const stored = await seeded({ plan: STALE, canvas: NOTES_MARK });
  const { view, clock } = drawnOn(stored, withNotes(1), {
    ...BELOW,
    bubble: { x: 0, y: 0, width: 984, height: 520 },
  });
  fireEvent.click(
    view.container.querySelector<HTMLButtonElement>("[data-tendy-press]")!,
  );
  after(clock, 2000);
  const covered = outlinedIn(view);
  fireEvent.click(
    view.container.querySelector<HTMLButtonElement>("[data-tendy-press]")!,
  );
  after(clock, 1000);
  expect([covered, outlinedIn(view)]).toEqual([["plan"], []]);
});

test("a card less than half in view is not seen, and an arrow on the edge it lies beyond points at it", async () => {
  const stored = await seeded({ plan: STALE, canvas: NOTES_MARK });
  const { view, clock } = drawnOn(stored, withNotes(1), BELOW);
  fireEvent.wheel(view.container.querySelector("[data-conversation]")!, {
    deltaX: 0,
    deltaY: 150,
    deltaMode: 0,
  });
  after(clock, 2000);
  expect([outlinedIn(view), arrowsIn(view)]).toEqual([
    ["plan"],
    [["up", "A changed drawing above: go to it", ""]],
  ]);
});

test("a drawing that arrives while the garden is open is outlined where it is, and the canvas does not move", async () => {
  const stored = fakeStored();
  const { view, clock, redraw } = drawnOn(stored, withNotes(1), BELOW);
  const before = cameraOf(view);
  act(() => redraw(planAt(withNotes(1), "2026-11-11T11:30:00.000Z")));
  const arrived = [outlinedIn(view), cameraOf(view)];
  after(clock, 1000);
  expect([arrived, outlinedIn(view), await keptIn(stored)]).toEqual([
    [["plan"], before],
    [],
    { plan: "2026-11-11T11:30:00.000Z", canvas: NOTES_MARK },
  ]);
});

test("a redraw of the same drawing is no change, and a page's new revision is", () => {
  const stored = fakeStored();
  const { view, redraw } = drawnOn(stored, withNotes(1), BELOW);
  act(() => redraw(withNotes(1)));
  const same = outlinedIn(view);
  act(() => redraw(withNotes(2)));
  expect([same, outlinedIn(view), arrowsIn(view)]).toEqual([
    [],
    ["canvas"],
    [["down", "A changed drawing below: go to it", ""]],
  ]);
});

test("pressing an arrow moves the canvas by the shortest move, without zooming, so the nearest such card is wholly in the open part, where it is then seen", async () => {
  const stored = await seeded({ plan: PLAN_AT, canvas: STALE });
  const { view, clock } = drawnOn(stored, withNotes(1), BELOW);
  fireEvent.click(
    view.getByRole("button", { name: "A changed drawing below: go to it" }),
  );
  const moved = cameraOf(view);
  after(clock, 1000);
  expect([moved, outlinedIn(view), arrowsIn(view)]).toEqual([
    { x: 200, y: -344, scale: 1 },
    [],
    [],
  ]);
});

test("one arrow per edge carries the count when more than one card lies beyond it, and takes the nearest first", async () => {
  const stored = await seeded({ plan: STALE, canvas: STALE });
  const right: Boxes = {
    plan: { x: 1010, y: 0, width: 60, height: 200 },
    canvas: { x: 1900, y: 0, width: 300, height: 200 },
    bubble: NOTHING,
  };
  const { view } = drawnOn(stored, withNotes(1), right);
  const both = arrowsIn(view);
  fireEvent.click(
    view.getByRole("button", {
      name: "2 changed drawings to the right: go to the nearest",
    }),
  );
  expect([both, cameraOf(view), arrowsIn(view)]).toEqual([
    [["right", "2 changed drawings to the right: go to the nearest", "2"]],
    { x: -114, y: 44, scale: 1 },
    [["right", "A changed drawing to the right: go to it", ""]],
  ]);
});

test("a card beyond a corner takes the edge it lies farther beyond", async () => {
  const stored = await seeded({ plan: STALE, canvas: NOTES_MARK });
  const { view } = drawnOn(stored, withNotes(1), {
    ...BELOW,
    plan: { x: 1100, y: 1500, width: 300, height: 200 },
  });
  expect(arrowsIn(view)).toEqual([
    ["down", "A changed drawing below: go to it", ""],
  ]);
});

test("a card under the open bubble is pointed at from the open part's edge beside the bubble, and its press brings it wholly into the open part, never under the bubble", async () => {
  const stored = await seeded({ plan: STALE, canvas: NOTES_MARK });
  const { view } = drawnSeenBy(
    stored,
    withNotes(1),
    {
      ...belowIn(536),
      plan: { x: 650, y: 0, width: 200, height: 200 },
      bubble: { x: 600, y: 16, width: 384, height: 504 },
    },
    fakeVisibility(),
    { ...WIDE, extent: { width: 536, height: 900 } },
  );
  fireEvent.click(
    view.container.querySelector<HTMLButtonElement>("[data-tendy-press]")!,
  );
  const pointed = arrowsIn(view);
  fireEvent.click(
    view.getByRole("button", {
      name: "A changed drawing to the right: go to it",
    }),
  );
  expect([pointed, cameraOf(view)]).toEqual([
    [["right", "A changed drawing to the right: go to it", ""]],
    { x: -294, y: 44, scale: 1 },
  ]);
});

test("another window's seen is heard, and the outline goes without a reload", async () => {
  const stored = await seeded({ plan: STALE, canvas: NOTES_MARK });
  const { view } = drawnOn(stored, withNotes(1), BELOW);
  const before = outlinedIn(view);
  await act(
    async () =>
      void (await stored.write(KEY, { plan: PLAN_AT, canvas: NOTES_MARK })),
  );
  expect([before, outlinedIn(view)]).toEqual([["plan"], []]);
});

test("a write adds to the latest map heard, so another window's seen stays, and a region no longer on the board is dropped", async () => {
  const stored = await seeded({ plan: STALE, canvas: STALE, gone: STALE });
  const { view, clock } = drawnOn(stored, withNotes(1), BELOW);
  await act(
    async () =>
      void (await stored.write(KEY, {
        plan: STALE,
        canvas: NOTES_MARK,
        gone: STALE,
      })),
  );
  after(clock, 1000);
  expect([outlinedIn(view), await keptIn(stored)]).toEqual([
    [],
    { plan: PLAN_AT, canvas: NOTES_MARK },
  ]);
});

test("a drawing seen just after the line came back keeps what another window saw while it was down", async () => {
  const facts = computer();
  facts.put(KEY, { plan: STALE, canvas: STALE });
  const lineClock = manualClock(0);
  const line = facts.line("this window", lineClock);
  const { view, clock } = drawnOn(line.stored, withNotes(1), BELOW);
  await act(async () => {});
  const before = outlinedIn(view);
  line.cut();
  await act(async () => {});
  facts.put(KEY, { plan: STALE, canvas: NOTES_MARK });
  line.mend();
  await act(async () => clock.advance(1000));
  await act(async () => lineClock.advance(1000));
  expect([before, facts.at(KEY), outlinedIn(view)]).toEqual([
    ["canvas", "plan"],
    { plan: PLAN_AT, canvas: NOTES_MARK },
    [],
  ]);
});

test("a drawing seen while the line is down is recorded once it is back, beside what another window saw", async () => {
  const facts = computer();
  facts.put(KEY, { plan: STALE, canvas: STALE });
  const lineClock = manualClock(0);
  const line = facts.line("this window", lineClock);
  const { clock } = drawnOn(line.stored, withNotes(1), BELOW);
  await act(async () => {});
  line.cut();
  await act(async () => clock.advance(1000));
  facts.put(KEY, { plan: STALE, canvas: NOTES_MARK });
  line.mend();
  await act(async () => lineClock.advance(1000));
  expect(facts.at(KEY)).toEqual({ plan: PLAN_AT, canvas: NOTES_MARK });
});

test("a board that is behind never puts back a mark another window moved on", async () => {
  const facts = computer();
  facts.put(KEY, { plan: STALE, canvas: NOTES_MARK });
  const line = facts.line("this window", manualClock(0));
  const { clock } = drawnOn(line.stored, withNotes(1), BELOW);
  await act(async () => {});
  const later = "2026-11-12T08:00:00.000Z";
  line.cut();
  facts.put(KEY, { plan: later, canvas: NOTES_MARK });
  line.mend();
  await settledAfter(clock, 1000);
  expect(facts.at(KEY)).toEqual({ plan: later, canvas: NOTES_MARK });
});

test("a drawing whose time is behind the mark kept for it still loses its outline once it is seen", async () => {
  const stored = await seeded({
    plan: "2026-11-12T08:00:00.000Z",
    canvas: NOTES_MARK,
  });
  const { view, clock } = drawnOn(stored, withNotes(1), BELOW);
  const before = outlinedIn(view);
  await settledAfter(clock, 1000);
  expect([before, outlinedIn(view), await keptIn(stored)]).toEqual([
    ["plan"],
    [],
    { plan: PLAN_AT, canvas: NOTES_MARK },
  ]);
});

test("a board that is closed stops asking a line that is down", async () => {
  const facts = computer();
  facts.put(KEY, { plan: STALE, canvas: NOTES_MARK });
  const lineClock = manualClock(0);
  const line = facts.line("this window", lineClock);
  const { view, clock } = drawnOn(line.stored, withNotes(1), BELOW);
  await act(async () => {});
  line.cut();
  await settledAfter(clock, 1000);
  view.unmount();
  await act(async () => {});
  expect(lineClock.pending()).toEqual([]);
});

test("a write the store refuses leaves the outline and says nothing", async () => {
  const { port, writes, refusing } = recording(
    await seeded({ plan: STALE, canvas: NOTES_MARK }),
  );
  refusing.now =
    "This person keeps 256 facts already, so nothing more is kept.";
  const { view, clock } = drawnOn(port, withNotes(1), BELOW);
  await settledAfter(clock, 3000);
  expect([
    outlinedIn(view),
    writes.length,
    view.queryByText(/256 facts/),
  ]).toEqual([["plan"], 1, null]);
});

test("the outline is the card's own, so it is the card's size whatever the card becomes, and no box is drawn over it", async () => {
  const stored = await seeded({ plan: STALE, canvas: NOTES_MARK });
  const { view } = drawnOn(stored, withNotes(1), BELOW);
  const card = (region: string) =>
    view.container.querySelector(`[data-region-part="${region}"]`)!;
  const outlined = (region: string) =>
    ["rounded-card", "outline-2", "outline-accent", "outline-offset-2"].every(
      (name) => card(region).classList.contains(name),
    );
  expect([
    outlined("plan"),
    outlined("canvas"),
    view.container.querySelectorAll("[data-board-column] > [aria-hidden]")
      .length,
  ]).toEqual([true, false, 0]);
});

const withDrawings = (regions: readonly string[]): Data => {
  const data = withNotes(1);
  const added = (
    board: Data["tendies"][number]["board"],
    region: string,
    n: number,
  ) => {
    const parsed = addRegion(
      board.template,
      {
        id: RegionId.spelled(region),
        title: `Drawing ${n + 1}`,
        component: "drawn",
        source: { name: "garden.drawing", params: { drawing: region } },
      },
      CATALOGUE,
    );
    if (parsed.kind === "refused") throw new Error(parsed.reasons.join("\n"));
    return lockedBoard(parsed.template);
  };
  return {
    ...data,
    tendies: data.tendies.map((tendy) =>
      tendy.id === MOSS_GARDEN
        ? { ...tendy, board: regions.reduce(added, tendy.board) }
        : tendy,
    ),
    drawn: [
      ...data.drawn,
      ...regions.map((region) => ({
        by: MOSS_GARDEN,
        region: RegionId.spelled(region),
        view: {
          kind: "stack" as const,
          items: [{ kind: "prose" as const, markdown: "A drawing." }],
        },
        made: { kind: "tendy" as const, tendy: MOSS_GARDEN },
        at: PLAN_AT,
      })),
    ],
  };
};

test("two changed drawings that come into view in the same second are both recorded as seen, in one write, and both lose their outline", async () => {
  const { port, writes } = recording(
    await seeded({ plan: STALE, canvas: STALE }),
  );
  const { view, clock } = drawnOn(port, withNotes(1), {
    plan: { x: 0, y: 0, width: 600, height: 200 },
    canvas: { x: 0, y: 250, width: 600, height: 200 },
    bubble: NOTHING,
  });
  const before = outlinedIn(view);
  await settledAfter(clock, 1000);
  await settledAfter(clock, 1000);
  expect([before, outlinedIn(view), await keptIn(port), writes.length]).toEqual(
    [["canvas", "plan"], [], { plan: PLAN_AT, canvas: NOTES_MARK }, 1],
  );
});

test("ten changed drawings that come into view in the same second are all recorded as seen in one write", async () => {
  const more = ["d1", "d2", "d3", "d4", "d5", "d6", "d7", "d8"];
  const all = ["plan", "canvas", ...more];
  const { port, writes } = recording(
    await seeded(Object.fromEntries(all.map((region) => [region, STALE]))),
  );
  const boxes = Object.fromEntries(
    all.map((region, n) => [
      region,
      { x: 0, y: n * 55, width: 600, height: 50 },
    ]),
  );
  const { view, clock } = drawnOn(port, withDrawings(more), {
    ...boxes,
    bubble: NOTHING,
  });
  const before = outlinedIn(view).length;
  await settledAfter(clock, 1000);
  expect([
    before,
    outlinedIn(view),
    Object.keys((await keptIn(port)) as Record<string, string>).length,
    writes.length,
  ]).toEqual([10, [], 10, 1]);
});

test("a drawing seen a second after another, before the store has echoed the first, keeps the first one's seen", async () => {
  const { port, writes } = recording(
    await seeded({ plan: STALE, canvas: STALE }),
  );
  const held = { now: false };
  const slow: Stored = {
    ...port,
    follow: (key, heard) =>
      port.follow(key, (read) => (held.now ? undefined : heard(read))),
  };
  const { view, clock } = drawnOn(slow, withNotes(1), {
    plan: { x: 0, y: 0, width: 600, height: 200 },
    canvas: { x: 0, y: 500, width: 600, height: 200 },
    bubble: NOTHING,
  });
  await act(async () => {});
  held.now = true;
  await settledAfter(clock, 1000);
  fireEvent.wheel(view.container.querySelector("[data-conversation]")!, {
    deltaX: 0,
    deltaY: 400,
    deltaMode: 0,
  });
  await settledAfter(clock, 1000);
  expect([writes.length, await keptIn(port)]).toEqual([
    2,
    { plan: PLAN_AT, canvas: NOTES_MARK },
  ]);
});

const PHONE: Sized = {
  wide: 360,
  tall: 600,
  extent: { width: 312, height: 900 },
};

const PHONE_HALF: Box = { x: 16, y: 272, width: 328, height: 256 };

const FULL_WIDTH: Boxes = {
  plan: { x: 0, y: 0, width: 746, height: 100 },
  canvas: { x: 0, y: 700, width: 312, height: 200 },
  bubble: PHONE_HALF,
};

const outlinedAfter = async (
  sized: Sized,
  before: (visibility: FakeVisibility) => void,
  looking: (view: View) => void,
) => {
  const visibility = fakeVisibility();
  before(visibility);
  const { view, clock } = drawnSeenBy(
    await seeded({ plan: STALE, canvas: NOTES_MARK }),
    withNotes(1),
    FULL_WIDTH,
    visibility,
    sized,
  );
  fireEvent.click(
    view.container.querySelector<HTMLButtonElement>("[data-tendy-press]")!,
  );
  ["Make it smaller", "Make it bigger"].forEach(
    (name) =>
      view.queryByRole("button", { name }) &&
      fireEvent.click(view.getByRole("button", { name })),
  );
  looking(view);
  after(clock, 2000);
  const outlined = outlinedIn(view);
  cleanup();
  return outlined;
};

test("a full-width card on a 360 px pane with the bubble at half is seen at 100 %, as all of it that the open part can show is in view", async () => {
  expect(
    await outlinedAfter(
      PHONE,
      () => {},
      () => {},
    ),
  ).toEqual([]);
});

test("that card is still not seen when any one of the four conditions fails alone", async () => {
  const zoomedOut = (view: View) =>
    [1, 2, 3, 4].forEach(() =>
      fireEvent.click(view.getByRole("button", { name: /^Zoom out/ })),
    );
  const scrolledAway = (view: View) =>
    fireEvent.wheel(view.container.querySelector("[data-conversation]")!, {
      deltaX: 0,
      deltaY: 80,
      deltaMode: 0,
    });
  const notDrawn = await outlinedAfter(
    { ...PHONE, wide: 0, tall: 0 },
    () => {},
    () => {},
  );
  const hidden = await outlinedAfter(
    PHONE,
    (visibility) => visibility.hide(),
    () => {},
  );
  const small = await outlinedAfter(PHONE, () => {}, zoomedOut);
  const lessThanHalf = await outlinedAfter(PHONE, () => {}, scrolledAway);
  expect([notDrawn, hidden, small, lessThanHalf]).toEqual([
    ["plan"],
    ["plan"],
    ["plan"],
    ["plan"],
  ]);
});

test("while the bubble covers the whole canvas there are no arrows, wide at its largest step and on a phone at the whole screen", async () => {
  const stored = await seeded({ plan: PLAN_AT, canvas: STALE });
  const { view } = drawnOn(stored, withNotes(1), BELOW);
  fireEvent.click(
    view.container.querySelector<HTMLButtonElement>("[data-tendy-press]")!,
  );
  const open = arrowsIn(view).length;
  [1, 2, 3, 4, 5].forEach(
    () =>
      view.queryByRole("button", { name: "Make it bigger" }) &&
      fireEvent.click(view.getByRole("button", { name: "Make it bigger" })),
  );
  const wholeWide = arrowsIn(view);
  cleanup();
  const phone = drawnSeenBy(
    await seeded({ plan: PLAN_AT, canvas: STALE }),
    withNotes(1),
    belowIn(312),
    fakeVisibility(),
    { ...PHONE, extent: { width: 312, height: 900 } },
  ).view;
  fireEvent.click(
    phone.container.querySelector<HTMLButtonElement>("[data-tendy-press]")!,
  );
  const wholePhone = arrowsIn(phone);
  fireEvent.click(phone.getByRole("button", { name: "Make it smaller" }));
  expect([open, wholeWide, wholePhone, arrowsIn(phone).length]).toEqual([
    1,
    [],
    [],
    1,
  ]);
});

const placeOf = (view: View, edge: string) => {
  const style = view.container.querySelector<HTMLElement>(
    `[data-compass="${edge}"]`,
  )!.style;
  return {
    left: style.left,
    top: style.top,
    right: style.right,
    bottom: style.bottom,
  };
};

const footOf = (wide: number) => ({
  zoom: { x: 12, y: 558, width: 165, height: 30 },
  tendy: { x: wide - 64, y: 536, width: 48, height: 48 },
});

test("beside a bubble at its reading size in a pane two panes wide, the down arrow stands in the open part above the zoom corner, not on it", async () => {
  const stored = await seeded({ plan: PLAN_AT, canvas: STALE });
  const { view } = drawnSeenBy(
    stored,
    withNotes(1),
    {
      ...belowIn(236),
      ...footOf(700),
      bubble: { x: 300, y: 16, width: 384, height: 504 },
    },
    fakeVisibility(),
    { ...WIDE, wide: 700, extent: { width: 236, height: 900 } },
  );
  fireEvent.click(
    view.container.querySelector<HTMLButtonElement>("[data-tendy-press]")!,
  );
  expect(placeOf(view, "down")).toEqual({
    left: "150px",
    top: "",
    right: "",
    bottom: "54px",
  });
});

test("on a phone's width with the bubble folded, the down arrow stands above the zoom corner and the Tendy", async () => {
  const stored = await seeded({ plan: PLAN_AT, canvas: STALE });
  const { view } = drawnSeenBy(
    stored,
    withNotes(1),
    { ...belowIn(PHONE.extent.width), ...footOf(360) },
    fakeVisibility(),
    PHONE,
  );
  expect(placeOf(view, "down")).toEqual({
    left: "180px",
    top: "",
    right: "",
    bottom: "76px",
  });
});

test("the right and left arrows stand at the middle of the open part above the foot, clear of the Tendy and the zoom corner", async () => {
  const stored = await seeded({ plan: STALE, canvas: STALE });
  const { view } = drawnOn(stored, withNotes(1), {
    plan: { x: 1200, y: 0, width: 300, height: 200 },
    canvas: { x: -900, y: 0, width: 300, height: 200 },
    ...footOf(1000),
    bubble: NOTHING,
  });
  expect([placeOf(view, "right"), placeOf(view, "left")]).toEqual([
    { left: "", top: "268px", right: "12px", bottom: "" },
    { left: "12px", top: "268px", right: "", bottom: "" },
  ]);
});

test("an arrow moves along its edge clear of the card under it, and further clear of the ring once that card is selected", async () => {
  const stored = await seeded({ plan: PLAN_AT, canvas: STALE });
  const { view } = drawnOn(stored, withNotes(1), {
    ...BELOW,
    plan: { x: 0, y: 0, width: 600, height: 560 },
  });
  const before = placeOf(view, "down");
  fireEvent.click(
    view.container.querySelector<HTMLElement>('[data-card="plan"]')!,
  );
  expect([before, placeOf(view, "down")]).toEqual([
    { left: "804px", top: "562px", right: "", bottom: "" },
    { left: "811px", top: "562px", right: "", bottom: "" },
  ]);
});

const PAGED =
  'root = Stack("stack", [Conversation("Talk", [Page("canvas"), Region("plan")])])';

const cardsOutlinedIn = (view: View): readonly string[] =>
  [...view.container.querySelectorAll("[data-card].outline-accent")].map(
    (one) => one.getAttribute("data-card")!,
  );

test("the garden's own canvas drawn by its Page is a card like any other: outlined when changed, pointed at by an arrow out of view, and seen once in view", async () => {
  const stored = await seeded({ plan: PLAN_AT, canvas: STALE });
  const { view, clock } = drawnBoard(
    PAGED,
    stored,
    withNotes(1),
    BELOW,
    fakeVisibility(),
    WIDE,
  );
  const changed = [cardsOutlinedIn(view), arrowsIn(view)];
  fireEvent.click(
    view.getByRole("button", { name: "A changed drawing below: go to it" }),
  );
  after(clock, 1000);
  expect([changed, cardsOutlinedIn(view), await keptIn(stored)]).toEqual([
    [["canvas"], [["down", "A changed drawing below: go to it", ""]]],
    [],
    { plan: PLAN_AT, canvas: NOTES_MARK },
  ]);
});

test("the outline is the card's own: each changed card carries it on itself", async () => {
  const stored = await seeded({ plan: STALE, canvas: STALE });
  const { view } = drawnBoard(
    PAGED,
    stored,
    withNotes(1),
    BELOW,
    fakeVisibility(),
    WIDE,
  );
  expect(cardsOutlinedIn(view)).toEqual(["canvas", "plan"]);
});

test("a sideways wheel over a box in a card that scrolls sideways, as a wide table does, scrolls that box and leaves the board where it is; an upright wheel there still moves the board", async () => {
  const stored = await seeded({ plan: PLAN_AT, canvas: NOTES_MARK });
  const { view } = drawnOn(stored, withNotes(1), {
    plan: { x: 0, y: 0, width: 600, height: 200 },
    canvas: { x: 0, y: 700, width: 600, height: 200 },
    bubble: NOTHING,
  });
  const wide = view.container.querySelector('[data-card="plan"]')!
    .firstElementChild as HTMLElement;
  wide.style.overflowX = "auto";
  Object.defineProperty(wide, "scrollWidth", { value: 900 });
  Object.defineProperty(wide, "clientWidth", { value: 300 });
  const before = cameraOf(view);
  const left = fireEvent.wheel(wide, { deltaX: 120, deltaY: 0, deltaMode: 0 });
  const kept = cameraOf(view);
  fireEvent.wheel(wide, { deltaX: 0, deltaY: 120, deltaMode: 0 });
  expect([left, kept, cameraOf(view).y === before.y]).toEqual([
    true,
    before,
    false,
  ]);
});

test("an arrow press lands the card inside the open part with 44 px to spare on each side it can, clear of the arrows' strip and never flush against the head strip", async () => {
  const stored = await seeded({ plan: STALE, canvas: STALE });
  const { view } = drawnOn(stored, withNotes(1), {
    plan: { x: -176, y: -900, width: 600, height: 200 },
    canvas: { x: -176, y: 900, width: 600, height: 200 },
    bubble: NOTHING,
  });
  fireEvent.click(
    view.getByRole("button", { name: "A changed drawing above: go to it" }),
  );
  const above = cameraOf(view);
  fireEvent.click(
    view.getByRole("button", { name: "A changed drawing below: go to it" }),
  );
  expect([above, cameraOf(view)]).toEqual([
    { x: 44 + 176, y: 944, scale: 1 },
    { x: 44 + 176, y: 600 - 44 - 1100, scale: 1 },
  ]);
});

test("while the bubble covers the whole canvas nothing counts as seen, not even a card showing in the strip below it, and it is seen a second after a smaller step", async () => {
  const stored = await seeded({ plan: STALE, canvas: NOTES_MARK });
  const strip: Boxes = {
    plan: { x: 0, y: 520, width: 600, height: 200 },
    canvas: { x: 0, y: 1400, width: 600, height: 200 },
    bubble: { x: 16, y: 16, width: 968, height: 480 },
  };
  const { view, clock } = drawnOn(stored, withNotes(1), strip);
  fireEvent.click(
    view.container.querySelector<HTMLButtonElement>("[data-tendy-press]")!,
  );
  [1, 2, 3, 4, 5].forEach(
    () =>
      view.queryByRole("button", { name: "Make it bigger" }) &&
      fireEvent.click(view.getByRole("button", { name: "Make it bigger" })),
  );
  after(clock, 2000);
  const covered = outlinedIn(view);
  fireEvent.click(view.getByRole("button", { name: "Make it smaller" }));
  after(clock, 1000);
  expect([covered, outlinedIn(view), await keptIn(stored)]).toEqual([
    ["plan"],
    [],
    { plan: PLAN_AT, canvas: NOTES_MARK },
  ]);
});

const ASKED =
  'root = Stack("stack", [Conversation("Talk", [Asks("inside"), Regions()])])';

const askedBy = (data: Data): Data => ({
  ...data,
  asks: [
    {
      ...fixture().asks[0]!,
      id: CallId.spelled("ask-moss"),
      from: MOSS_GARDEN,
    },
  ],
});

test("a drawing entirely below the question board's clip keeps its arrow and stays unread until revealed", async () => {
  const stored = await seeded({ plan: STALE, canvas: NOTES_MARK });
  const boxes: Boxes = {
    "ask-moss": { x: 0, y: 0, width: 720, height: 250 },
    plan: { x: 196, y: 523, width: 720, height: 80 },
    canvas: { x: 0, y: 1000, width: 600, height: 200 },
    zoom: { x: 12, y: 546, width: 170, height: 42 },
    bubble: NOTHING,
  };
  const { view, clock } = drawnBoard(
    ASKED,
    stored,
    askedBy(withNotes(1)),
    boxes,
    fakeVisibility(),
    WIDE,
  );
  expect(cameraOf(view).y + boxes.plan!.y).toBe(547);
  await act(async () => clock.advance(1000));
  expect([arrowsIn(view), await keptIn(stored)]).toEqual([
    [["down", "A changed drawing below: go to it", ""]],
    { plan: STALE, canvas: NOTES_MARK },
  ]);
  await act(
    async () =>
      void fireEvent.click(
        view.getByRole("button", { name: "A changed drawing below: go to it" }),
      ),
  );
  await act(async () => clock.advance(1000));
  expect(await keptIn(stored)).toEqual({ plan: PLAN_AT, canvas: NOTES_MARK });
});

test("an open ask out of view gets its own arrow in the colour that waits on you, beside a changed drawing's on the same edge, and its press brings the ask into the open part", async () => {
  const stored = await seeded({ plan: STALE, canvas: NOTES_MARK });
  const boxes: Boxes = {
    "ask-moss": { x: 0, y: 0, width: 720, height: 250 },
    plan: { x: 0, y: 300, width: 600, height: 200 },
    canvas: { x: 0, y: 1000, width: 600, height: 200 },
    bubble: NOTHING,
  };
  const { view } = drawnBoard(
    ASKED,
    stored,
    askedBy(withNotes(1)),
    boxes,
    fakeVisibility(),
    { ...WIDE, extent: { width: 720, height: 1200 } },
  );
  fireEvent.wheel(view.container.querySelector("[data-conversation]")!, {
    deltaX: 0,
    deltaY: 700,
    deltaMode: 0,
  });
  const both = arrowsIn(view);
  const waits = view
    .getByRole("button", { name: "Moss asks: go to the question" })
    .classList.contains("text-waits");
  fireEvent.click(
    view.getByRole("button", { name: "Moss asks: go to the question" }),
  );
  expect([both, waits, cameraOf(view)]).toEqual([
    [
      ["up", "Moss asks: go to the question", ""],
      ["up", "A changed drawing above: go to it", ""],
    ],
    true,
    { x: 140, y: 44, scale: 1 },
  ]);
});

const TITLES: Readonly<Record<number, string>> = {
  2: "Two questions",
  3: "Three questions",
};

const askedWith = (data: Data, counts: readonly number[]): Data => {
  const first = fixture().asks[0]!;
  const shelf = questionsOf(first)[0]!;
  return {
    ...data,
    asks: counts.map((count, index) => ({
      ...first,
      id: CallId.spelled(`ask-moss-${index}`),
      key: `shelf-${index}`,
      from: MOSS_GARDEN,
      wants: withQuestions(
        first.wants,
        Array.from({ length: count }, (_, at) => ({
          ...shelf,
          question: `Shelf ${at}?`,
        })),
      ),
    })),
  };
};

const asksAbove = async (
  counts: readonly number[],
): Promise<readonly (readonly [string, string, string])[]> => {
  const stored = await seeded({ plan: PLAN_AT, canvas: NOTES_MARK });
  const asks = Object.fromEntries(
    counts.map((count, index) => [
      TITLES[count]!,
      { x: 0, y: index * 260, width: 720, height: 250 },
    ]),
  );
  const boxes: Boxes = {
    ...asks,
    plan: { x: 0, y: 600, width: 600, height: 200 },
    canvas: { x: 0, y: 1300, width: 600, height: 200 },
    bubble: NOTHING,
  };
  const { view } = drawnBoard(
    ASKED,
    stored,
    askedWith(withNotes(1), counts),
    boxes,
    fakeVisibility(),
    { ...WIDE, extent: { width: 720, height: 1600 } },
  );
  view.container
    .querySelectorAll<HTMLElement>("[data-asks-line] [data-need]")
    .forEach((open) => fireEvent.click(open));
  fireEvent.wheel(view.container.querySelector("[data-conversation]")!, {
    deltaX: 0,
    deltaY: 1000,
    deltaMode: 0,
  });
  return arrowsIn(view);
};

test("the arrow to asks out of view counts their questions, not their cards", async () => {
  expect([await asksAbove([2, 3]), await asksAbove([3])]).toEqual([
    [["up", "5 questions above wait on you: go to the nearest", "5"]],
    [["up", "3 questions above wait on you: go to the questions", "3"]],
  ]);
});

test("a card that arrives above what the person is looking at does not push it: the same drawing stays under the same point", async () => {
  const stored = await seeded({ plan: PLAN_AT, canvas: NOTES_MARK });
  const boxes = {
    plan: { x: 0, y: 0, width: 600, height: 200 },
    canvas: { x: 0, y: 700, width: 600, height: 200 },
    bubble: NOTHING,
  };
  const { view, redraw } = drawnBoard(
    ASKED,
    stored,
    withNotes(1),
    boxes,
    fakeVisibility(),
    WIDE,
  );
  const before = cameraOf(view);
  Object.assign(boxes, {
    "ask-moss": { x: 0, y: 0, width: 720, height: 250 },
    plan: { x: 0, y: 262, width: 600, height: 200 },
    canvas: { x: 0, y: 962, width: 600, height: 200 },
  });
  act(() => redraw(askedBy(withNotes(1))));
  expect([before, cameraOf(view)]).toEqual([
    { x: 200, y: 24, scale: 1 },
    { x: 200, y: 24 - 262, scale: 1 },
  ]);
});

test("a garden reopened three times and reloaded, while its pages get their sizes, shows the zoom it was left at and the same card under the same point", async () => {
  const kept = new Map<string, string>();
  const stashes = (key: string) => ({
    read: () => kept.get(key) ?? null,
    write: (text: string) => void kept.set(key, text),
  });
  const settled: Boxes = {
    plan: { x: 0, y: 0, width: 693, height: 4054 },
    canvas: { x: 0, y: 4066, width: 600, height: 248 },
    bubble: NOTHING,
  };
  const arriving: Boxes = {
    plan: { x: 0, y: 0, width: 720, height: 1000 },
    canvas: { x: 0, y: 1012, width: 600, height: 248 },
    bubble: NOTHING,
  };
  const opened = (first: Boxes, extent: Size) => {
    const boxes = { ...first };
    const scroll = fakeScroll();
    scroll.wide = 1000;
    scroll.tall = 600;
    scroll.extent = extent;
    scroll.boxOf = (element) =>
      boxes[element.getAttribute("data-card") ?? ""] ?? NOTHING;
    const clock = manualClock(0);
    const ports = {
      ...portsFor(
        {
          data: withNotes(1),
          now: FIXTURE_NOW,
          here: MOSS_GARDEN,
          inView: GARDEN_IN_VIEW,
        },
        recordedPresses(UNSCRIPTED).presses,
        () => {},
      ),
      window: windowOf({
        ...windowFactsOn(UNSCRIPTED, []),
        scroll,
        timers: clock,
        visibility: fakeVisibility(),
        stored: fakeStored(),
        stashes,
      }),
      seats: {
        ...SEEN_SEATS,
        beside: { ...SEEN_SEATS.beside, drawn: () => () => {} },
      },
    };
    const view = drawnWith(BOARD, ports);
    const sized = async () => {
      Object.assign(boxes, settled);
      scroll.extent = { width: 512, height: 4314 };
      await act(async () => scroll.resize());
      act(() => clock.advance(1_000));
    };
    return { view, clock, sized };
  };
  const first = opened(settled, { width: 512, height: 4314 });
  const ground = first.view.container.querySelector<HTMLElement>(
    "[data-conversation]",
  )!;
  fireEvent.wheel(ground, {
    deltaX: 0,
    deltaY: 100,
    deltaMode: 0,
    ctrlKey: true,
    clientX: 500,
    clientY: 300,
  });
  fireEvent.wheel(ground, { deltaX: 0, deltaY: 2480, deltaMode: 0 });
  after(first.clock, 300);
  const left = cameraOf(first.view);
  const pointOf = (camera: {
    readonly x: number;
    readonly y: number;
    readonly scale: number;
  }) => Math.round((300 - camera.y) / camera.scale);
  cleanup();
  const again = [];
  for (const _ of [1, 2, 3, 4]) {
    const one = opened(arriving, { width: 536, height: 1260 });
    await one.sized();
    again.push(cameraOf(one.view));
    cleanup();
  }
  expect([
    left.scale < 1,
    pointOf(left) > settled.canvas!.y,
    pointOf(left) < settled.canvas!.y + settled.canvas!.height,
  ]).toEqual([true, true, true]);
  expect(again).toEqual([left, left, left, left]);
});

test("an arrow that would stand on a card's words, selected or not, moves along its edge to stand clear of the card", async () => {
  const stored = await seeded({ plan: PLAN_AT, canvas: STALE });
  const { view } = drawnOn(stored, withNotes(1), {
    ...BELOW,
    plan: { x: 0, y: 0, width: 600, height: 590 },
  });
  const style = placeOf(view, "down");
  const left = Number.parseFloat(style.left);
  expect([
    left >= 600 || left + CHIP.width <= 0,
    style.top === "" ? "at the foot" : "moved",
  ]).toEqual([true, "moved"]);
});

test("the next question opens where the answered one was, even if its folded row was out of view", () => {
  const camera = { x: 25, y: 24, scale: 1 };
  const box = { x: 0, y: 0, width: 720, height: 378 };
  const before = [
    { region: "first", box },
    { region: "next", box: { ...box, y: 390, height: 36 } },
  ];
  const after = [{ region: "next", box }];
  for (const height of [546, 400]) {
    expect(
      keptStill(before, after, camera, { width: 770, height }, null),
    ).toEqual(camera);
  }
});

test("after scrolling down a tall question, a shorter one opens at the visible top without changing zoom", () => {
  const camera = { x: 25, y: -375, scale: 0.75 };
  const pane = { width: 770, height: 400 };
  const box = { x: 0, y: 0, width: 720, height: 800 };
  const before = [
    { region: "tall", box },
    { region: "next", box: { ...box, y: 812, height: 36 } },
  ];
  const after = [{ region: "next", box: { ...box, height: 200 } }];
  expect(keptStill(before, after, camera, pane, null)).toEqual({
    ...camera,
    y: 24,
  });
});

test("a card below the phone's controls cannot anchor the board after a question is answered", () => {
  const camera = { x: 24, y: 6, scale: 1 };
  const asked = {
    region: "question",
    box: { x: 0, y: 0, width: 332, height: 434 },
  };
  const below = {
    region: "page",
    box: { x: 0, y: 445, width: 332, height: 180 },
  };
  const after = [{ region: "page", box: { ...below.box, y: 0 } }];
  const pane = { width: 380, height: 530 };
  const dock = { x: 0, y: 442, width: 380, height: 88 };
  expect(keptStill([asked, below], after, camera, pane, dock)).toEqual(camera);
  const scrolled = { ...camera, y: -380 };
  expect(keptStill([asked, below], after, scrolled, pane, dock)).toEqual({
    ...scrolled,
    y: 65,
  });
});

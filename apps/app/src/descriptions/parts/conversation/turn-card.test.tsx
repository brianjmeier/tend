import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, within } from "@testing-library/react";

import {
  PageId,
  RegionId,
  type ToolOutcome,
  type TranscriptRow,
} from "../../../../../../packages/protocol/src/index";
import { manualClock } from "../../../../../../packages/world/src/fake";
import { FIXTURE_NOW, fixture } from "../../../../../../packages/view/src/fake";
import { GARDEN_IN_VIEW } from "../../live";
import { windowOf } from "../../window";
import { fakeStored } from "../../../stored/fake";
import type { Box } from "../../../transcript/scroll";
import { DetailContext } from "../../../transcript/detail-context";
import { Entry } from "../../../transcript/rows";
import { WholesContext, type Wholes } from "../../../transcript/wholes";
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

afterEach(cleanup);

const BOARD = 'root = Stack("stack", [Conversation("Talk", [Regions()])])';

const BARE = 'root = Stack("stack", [Conversation("Talk", [])])';

const NOTHING_KEPT: Wholes = {
  read: async () => ({ kind: "refused", why: "nothing is kept" }),
};

const NOTHING: Box = { x: 0, y: 0, width: 0, height: 0 };

const PLAN_BOX: Box = { x: 0, y: 1200, width: 600, height: 200 };

const endedIn = (
  tool: string,
  region: string,
  outcome: ToolOutcome,
): TranscriptRow => ({
  kind: "tool",
  tool,
  called: { kind: "tend" },
  input: {
    kind: "said",
    input: { region, page: "plan-page", html: "<p>Plan</p>" },
  },
  output: "drawn",
  outcome,
  cut: { kind: "whole" },
  edits: { files: [], cut: { kind: "whole" }, added: 0, removed: 0 },
});

const drewIn = (tool: string, region: string): TranscriptRow =>
  endedIn(tool, region, { kind: "done" });

const PAGED_CANVAS = () => {
  const data = fixture();
  return {
    ...data,
    drawn: [
      ...data.drawn,
      {
        by: MOSS_GARDEN,
        region: RegionId.spelled("canvas"),
        view: {
          kind: "page" as const,
          tendy: MOSS_GARDEN,
          page: PageId.spelled("rounding-notes"),
        },
        made: { kind: "tendy" as const, tendy: MOSS_GARDEN },
        at: "2026-11-11T11:20:00.000Z",
      },
    ],
  };
};

const drawnWithRows = (
  text: string,
  width: number,
  rows: readonly TranscriptRow[],
  plan: Box,
  region: string,
) => {
  const scroll = fakeScroll();
  scroll.wide = width;
  scroll.tall = 600;
  scroll.extent = { width: 536, height: 1500 };
  scroll.boxOf = (element) =>
    (element.getAttribute("data-card") ??
      element.getAttribute("data-region-part") ??
      element.getAttribute("data-page-part")) === region
      ? plan
      : NOTHING;
  const talk = () => (
    <WholesContext.Provider value={NOTHING_KEPT}>
      <DetailContext.Provider value={() => {}}>
        <div data-talk-rows="">
          {rows.map((row, n) => (
            <Entry
              key={n}
              above={null}
              n={n}
              row={row}
              nameOf={() => "Moss"}
              programOf={() => null}
              edit={null}
              took={null}
            />
          ))}
        </div>
      </DetailContext.Provider>
    </WholesContext.Provider>
  );
  const ports = {
    ...portsFor(
      {
        data: PAGED_CANVAS(),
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
      timers: manualClock(0),
      stored: fakeStored(),
    }),
    seats: {
      ...SEEN_SEATS,
      beside: { ...SEEN_SEATS.beside, talk, drawn: () => () => {} },
    },
  };
  const view = drawnWith(text, ports);
  fireEvent.click(
    view.container.querySelector<HTMLButtonElement>("[data-tendy-press]")!,
  );
  return view;
};

type View = ReturnType<typeof drawnWithRows>;

const rowsOf = (view: View): HTMLElement =>
  view.container.querySelector<HTMLElement>("[data-talk-rows]")!;

const outlinedIn = (view: View): readonly string[] =>
  [...view.container.querySelectorAll("[data-region-part].outline-accent")].map(
    (one) => one.getAttribute("data-region-part")!,
  );

const cameraOf = (view: View) => {
  const world = view.container.querySelector<HTMLElement>(
    "[data-board-column]",
  )!;
  const [x, y, scale] = (
    world.style.transform.match(/-?[\d.]+(e-?\d+)?/g) ?? []
  ).map(Number);
  return { x: x!, y: y!, scale: scale! };
};

test("a turn that drew with board.page, board.scripted or board.draw shows the pencil, Drew on the board and the card's name, as a press", () => {
  const view = drawnWithRows(
    BOARD,
    1000,
    [
      drewIn("board.page", "plan"),
      drewIn("board.scripted", "plan"),
      drewIn("board.draw", "plan"),
    ],
    PLAN_BOX,
    "plan",
  );
  const presses = within(rowsOf(view)).getAllByRole("button");
  expect(
    presses.map((press) => [
      press.textContent,
      press.querySelector("svg") !== null,
    ]),
  ).toEqual([
    ["Drew on the boardPlan", true],
    ["Drew on the boardPlan", true],
    ["Drew on the boardPlan", true],
  ]);
});

test("hovering or focusing the turn's card outlines its card on the canvas, and leaving it takes the outline away", () => {
  const view = drawnWithRows(
    BOARD,
    1000,
    [drewIn("board.draw", "plan")],
    PLAN_BOX,
    "plan",
  );
  const press = within(rowsOf(view)).getByRole("button");
  const before = outlinedIn(view);
  fireEvent.mouseEnter(press);
  const hovered = outlinedIn(view);
  fireEvent.mouseLeave(press);
  const left = outlinedIn(view);
  fireEvent.focus(press);
  const focused = outlinedIn(view);
  fireEvent.blur(press);
  expect([before, hovered, left, focused, outlinedIn(view)]).toEqual([
    [],
    ["plan"],
    [],
    ["plan"],
    [],
  ]);
});

test("pressing the turn's card moves the canvas by the shortest move that brings the card wholly into view, without zooming, and puts the focus on it", () => {
  const view = drawnWithRows(
    BOARD,
    1000,
    [drewIn("board.draw", "plan")],
    PLAN_BOX,
    "plan",
  );
  fireEvent.click(within(rowsOf(view)).getByRole("button"));
  expect([
    cameraOf(view),
    document.activeElement?.getAttribute("data-region-part"),
  ]).toEqual([{ x: 44, y: -844, scale: 1 }, "plan"]);
});

test("pressing the turn's card when the card is already in view leaves the canvas where it is, and still puts the focus on it", () => {
  const view = drawnWithRows(
    BOARD,
    1000,
    [drewIn("board.draw", "plan")],
    { x: 0, y: 100, width: 600, height: 200 },
    "plan",
  );
  const before = cameraOf(view);
  fireEvent.click(within(rowsOf(view)).getByRole("button"));
  expect([
    cameraOf(view),
    document.activeElement?.getAttribute("data-region-part"),
  ]).toEqual([before, "plan"]);
});

test("a region that is not on this canvas is words without a press", () => {
  const view = drawnWithRows(
    BOARD,
    1000,
    [drewIn("board.draw", "elsewhere")],
    PLAN_BOX,
    "plan",
  );
  expect([
    within(rowsOf(view)).queryAllByRole("button"),
    rowsOf(view).textContent,
  ]).toEqual([[], "Drew on the board"]);
});

test("on a phone the whole-screen bubble covers the canvas, so the turn's card is words, and at a smaller size it is a press again", () => {
  const view = drawnWithRows(
    BOARD,
    380,
    [drewIn("board.draw", "plan")],
    PLAN_BOX,
    "plan",
  );
  const whole = [
    within(rowsOf(view)).queryAllByRole("button").length,
    rowsOf(view).textContent,
  ];
  fireEvent.click(view.getByRole("button", { name: "Make it smaller" }));
  expect([whole, within(rowsOf(view)).queryAllByRole("button").length]).toEqual(
    [[0, "Drew on the board"], 1],
  );
});

test("a draw on a region the board does not hold is words without a press", () => {
  const view = drawnWithRows(
    BARE,
    1000,
    [drewIn("board.draw", "plan")],
    PLAN_BOX,
    "plan",
  );
  expect([
    within(rowsOf(view)).queryAllByRole("button"),
    rowsOf(view).textContent,
  ]).toEqual([[], "Drew on the board"]);
});

test("a draw that failed keeps its tool line and is no card", () => {
  const failed = endedIn("board.draw", "plan", {
    kind: "failed",
    why: "plan is not a region of your board.",
  });
  const view = drawnWithRows(BOARD, 1000, [failed], PLAN_BOX, "plan");
  expect(rowsOf(view).textContent).not.toContain("Drew on the board");
});

test("a turn's card that goes away while hovered or focused, as when the bubble folds, takes its outline with it", () => {
  const view = drawnWithRows(
    BOARD,
    1000,
    [drewIn("board.draw", "plan")],
    PLAN_BOX,
    "plan",
  );
  const tendy =
    view.container.querySelector<HTMLButtonElement>("[data-tendy-press]")!;
  fireEvent.mouseEnter(within(rowsOf(view)).getByRole("button"));
  fireEvent.click(tendy);
  const foldedHovered = outlinedIn(view);
  fireEvent.click(tendy);
  fireEvent.focus(within(rowsOf(view)).getByRole("button"));
  fireEvent.click(tendy);
  expect([foldedHovered, outlinedIn(view)]).toEqual([[], []]);
});

test("a turn that drew into the garden's own canvas, drawn by its Page, names that card and its press brings it in and puts the focus on it", () => {
  const view = drawnWithRows(
    'root = Stack("stack", [Conversation("Talk", [Page("canvas")])])',
    1000,
    [drewIn("board.page", "canvas")],
    PLAN_BOX,
    "canvas",
  );
  const press = within(rowsOf(view)).getByRole("button");
  fireEvent.mouseEnter(press);
  const lit = [
    ...view.container.querySelectorAll("[data-card].outline-accent"),
  ].map((one) => one.getAttribute("data-card"));
  fireEvent.click(press);
  expect([
    press.textContent,
    lit,
    cameraOf(view),
    document.activeElement?.getAttribute("data-card"),
  ]).toEqual([
    "Drew on the boardRounding notes",
    ["canvas"],
    { x: 44, y: -844, scale: 1 },
    "canvas",
  ]);
});

test("a pressed turn's card keeps its card outlined while the pointer stays on the row or the card it brought in has the focus, and a second press lights it again", () => {
  const view = drawnWithRows(
    BOARD,
    1000,
    [drewIn("board.draw", "plan")],
    PLAN_BOX,
    "plan",
  );
  const press = within(rowsOf(view)).getByRole("button");
  const card = view.container.querySelector<HTMLElement>(
    '[data-region-part="plan"]',
  )!;
  fireEvent.mouseEnter(press);
  fireEvent.focus(press);
  fireEvent.click(press);
  fireEvent.blur(press, { relatedTarget: card });
  const pressed = outlinedIn(view);
  fireEvent.mouseLeave(press);
  const left = outlinedIn(view);
  fireEvent.blur(card);
  const away = outlinedIn(view);
  fireEvent.mouseEnter(press);
  fireEvent.click(press);
  expect([pressed, left, away, outlinedIn(view)]).toEqual([
    ["plan"],
    ["plan"],
    [],
    ["plan"],
  ]);
});

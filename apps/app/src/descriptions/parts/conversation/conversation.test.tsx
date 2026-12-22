import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, within } from "@testing-library/react";

import {
  questionsOf,
  TendyId,
  withQuestions,
} from "../../../../../../packages/protocol/src/index";
import { manualClock } from "../../../../../../packages/world/src/fake";
import { phoneWordsFor } from "../../../../../../packages/view/src/phone-line";
import { relayReach, type GardenReach } from "../../../kit/offered";
import type { Stashes } from "../../../composer/stash";
import type { Data } from "../../../../../../packages/view/src/index";
import { FIXTURE_NOW, fixture } from "../../../../../../packages/view/src/fake";
import { GARDEN_IN_VIEW } from "../../live";
import { COLUMN_PX } from "./camera";
import { windowOf } from "../../window";
import {
  drawnWith,
  FOLDED_BUBBLE,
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

const PHONE = relayReach({
  name: "iPhone",
  relay: "https://relay.test",
  words: phoneWordsFor("phone"),
  versions: { here: "0.0.1", computer: null },
  forget: async () => {},
});

const TALK =
  'root = Stack("stack", [Conversation("Talk", [Title("The plan"), Title("The beds")])])';

const MOSS_STANDS = (): Data => ({
  ...fixture(),
  tendies: fixture().tendies.map((tendy) =>
    tendy.id === MOSS_GARDEN
      ? {
          ...tendy,
          standing: {
            kind: "set",
            line: "Walking the beds before the frost",
            at: "2026-11-11T11:27:00.000Z",
          },
        }
      : tendy,
  ),
});

const drawnOf = (
  width: number,
  data: Data,
  text: string,
  granted: GardenReach | null = null,
) => {
  const scroll = fakeScroll();
  scroll.wide = width;
  scroll.tall = 600;
  scroll.extent = { width: 600, height: 900 };
  const drawnBeside: TendyId[] = [];
  const said: string[] = [];
  const beside = {
    ...SEEN_SEATS.beside,
    drawn: (tendy: TendyId) => (drawnBeside.push(tendy), () => {}),
  };
  const clock = manualClock(0);
  const ports = {
    ...portsFor(
      { data, now: FIXTURE_NOW, here: MOSS_GARDEN, inView: GARDEN_IN_VIEW },
      recordedPresses(UNSCRIPTED).presses,
      ({ what }) => void said.push(what),
    ),
    window: windowOf({
      ...windowFactsOn(UNSCRIPTED, []),
      ...(granted === null ? {} : { granted }),
      scroll,
      timers: clock,
    }),
    seats: { ...SEEN_SEATS, beside },
  };
  return { view: drawnWith(text, ports), scroll, drawnBeside, said, clock };
};

const drawnAt = (width: number, data: Data) => drawnOf(width, data, TALK);

type View = ReturnType<typeof drawnAt>["view"];

const canvasOf = (view: View) =>
  view.container.querySelector<HTMLElement>("[data-conversation]")!;

const exactCameraOf = (view: View) => {
  const world = view.container.querySelector<HTMLElement>(
    "[data-board-column]",
  )!;
  const [x, y, scale] = (
    world.style.transform.match(/-?[\d.]+(e-?\d+)?/g) ?? []
  ).map(Number);
  return { x: x!, y: y!, scale: scale! };
};

const cameraOf = (view: View) => {
  const camera = exactCameraOf(view);
  return {
    x: Math.round(camera.x * 1000) / 1000,
    y: Math.round(camera.y * 1000) / 1000,
    scale: Math.round(camera.scale * 1000) / 1000,
  };
};

const percentOf = (view: View) =>
  view.getByRole("button", { name: "Back to 100 %" }).textContent;

const tendyOf = (view: View) =>
  view.container.querySelector<HTMLButtonElement>("[data-tendy-press]")!;

const opened = (view: View) => {
  fireEvent.click(tendyOf(view));
  return view.container.querySelector<HTMLElement>("[data-bubble]")!;
};

test("a description holding a Conversation draws one canvas: what it holds in its order on the dotted ground with no rule beside it, and its garden's Tendy folded in its bottom-right corner", () => {
  const { view, drawnBeside } = drawnAt(1000, fixture());
  const canvas = canvasOf(view);
  expect([
    canvas.querySelector("[data-board-column]")!.textContent,
    view.container.querySelector("[role='separator']"),
    canvas.contains(tendyOf(view)),
    tendyOf(view).getAttribute("aria-label"),
    view.container.querySelector("[data-bubble]"),
    view.container.querySelector("[data-talk-seat]"),
    drawnBeside,
  ]).toEqual([
    "The planThe beds",
    null,
    true,
    "Say something to Moss",
    null,
    null,
    [MOSS_GARDEN],
  ]);
});

test("at any width the Tendy stands in the canvas's corner, and its bubble holds the conversation", () => {
  const { view } = drawnAt(380, fixture());
  const bubble = opened(view);
  expect([
    canvasOf(view).contains(bubble),
    within(bubble).getByText(`Talk with ${MOSS_GARDEN}`) !== null,
  ]).toEqual([true, true]);
});

test("the canvas takes all the room left under it, to the pane's foot, and follows that room when only the height changes", async () => {
  const { view, scroll } = drawnAt(900, fixture());
  scroll.room = 700;
  await act(async () => scroll.resize());
  const tall = canvasOf(view).style.height;
  scroll.room = 300;
  await act(async () => scroll.resize());
  expect([tall, canvasOf(view).style.height]).toEqual(["700px", "420px"]);
});

test("an ask on the canvas is at most 720 px wide whatever else the column holds, and the column is as wide as the room", () => {
  const { view } = drawnOf(
    1000,
    fixture(),
    'root = Stack("stack", [Conversation("Talk", [Asks("inside")])])',
  );
  const column = view.container.querySelector<HTMLElement>(
    "[data-board-column]",
  )!;
  expect([
    column.style.width,
    column.classList.contains("w-max"),
    column.classList.contains(
      "[&>:where(:not([data-placed-layer]))>*]:max-w-reading",
    ),
  ]).toEqual(["952px", false, true]);
});

test("a description with no Conversation, as Home's, draws no canvas", () => {
  const { view } = drawnOf(
    1000,
    fixture(),
    'root = Stack("stack", [Title("The plan")])',
  );
  expect([
    view.container.querySelector("[data-conversation]"),
    view.getByText("The plan") !== null,
  ]).toEqual([null, true]);
});

test("the canvas opens at 100 % at the top left, and at the content's width on a pane narrower than its content", () => {
  const wide = drawnAt(1000, fixture()).view;
  expect([cameraOf(wide), percentOf(wide)]).toEqual([
    { x: 24, y: 24, scale: 1 },
    "100 %",
  ]);
  cleanup();
  const narrow = drawnAt(380, fixture()).view;
  expect([cameraOf(narrow).scale, percentOf(narrow)]).toEqual([
    Math.round(((380 - 48) / 600) * 1000) / 1000,
    "55 %",
  ]);
});

test("a wheel moves what the canvas holds, and ctrl-wheel scales it about the pointer", () => {
  const { view } = drawnAt(1000, fixture());
  fireEvent.wheel(canvasOf(view), { deltaX: 10, deltaY: 20, deltaMode: 0 });
  expect(cameraOf(view)).toEqual({ x: 14, y: 4, scale: 1 });
  fireEvent.wheel(canvasOf(view), {
    deltaX: 0,
    deltaY: -100,
    deltaMode: 0,
    ctrlKey: true,
    clientX: 114,
    clientY: 104,
  });
  expect([cameraOf(view), percentOf(view)]).toEqual([
    { x: -6, y: -16, scale: 1.2 },
    "120 %",
  ]);
});

test("a pan stops with 48 px of what the canvas holds still in the pane on each side it leaves by, for a wheel and a drag alike", () => {
  const { view } = drawnAt(1000, fixture());
  const canvas = canvasOf(view);
  fireEvent.wheel(canvas, { deltaX: 5000, deltaY: 5000, deltaMode: 0 });
  const leftUp = cameraOf(view);
  fireEvent.wheel(canvas, { deltaX: -20000, deltaY: -20000, deltaMode: 0 });
  const rightDown = cameraOf(view);
  fireEvent.pointerDown(canvas, {
    pointerId: 1,
    button: 0,
    clientX: 900,
    clientY: 500,
    pointerType: "mouse",
  });
  fireEvent.pointerMove(canvas, {
    pointerId: 1,
    clientX: -9000,
    clientY: -9000,
    pointerType: "mouse",
  });
  fireEvent.pointerUp(canvas, {
    pointerId: 1,
    clientX: -9000,
    clientY: -9000,
    pointerType: "mouse",
  });
  expect([leftUp, rightDown, cameraOf(view)]).toEqual([
    { x: 48 - 600, y: 48 - 900, scale: 1 },
    { x: 1000 - 48, y: 600 - 48, scale: 1 },
    { x: 48 - 600, y: 48 - 900, scale: 1 },
  ]);
});

test("a pan stops with 48 px of what the canvas holds in the open part: above the zoom corner and the Tendy, and beside an open bubble", () => {
  const { view, scroll } = drawnAt(1000, fixture());
  scroll.boxOf = (element) => {
    if (element.hasAttribute("data-zoom"))
      return { x: 12, y: 546, width: 170, height: 30 };
    if (element.hasAttribute("data-tendy-press"))
      return { x: 936, y: 536, width: 48, height: 48 };
    if (element.hasAttribute("data-bubble"))
      return { x: 600, y: 16, width: 384, height: 504 };
    return { x: 0, y: 0, width: 0, height: 0 };
  };
  const canvas = canvasOf(view);
  fireEvent.wheel(canvas, { deltaX: 0, deltaY: 0, deltaMode: 0 });
  fireEvent.wheel(canvas, { deltaX: 20000, deltaY: -20000, deltaMode: 0 });
  const downLeft = cameraOf(view);
  opened(view);
  fireEvent.wheel(canvas, { deltaX: -20000, deltaY: 0, deltaMode: 0 });
  expect([downLeft, cameraOf(view)]).toEqual([
    { x: 48 - 600, y: 536 - 48, scale: 1 },
    { x: 600 - 48, y: 536 - 48, scale: 1 },
  ]);
});

const NOTES = [
  'root = Stack("stack", [Conversation("Talk", [plan, beds, shelf])])',
  'plan = Card([Title("Fern\'s long plan"), Markdown("Sow the shelf before the frost.")])',
  'beds = Card([Title("The beds"), Table("Beds", ["Bed", "State"], [["Moss", "Sown"]], false)])',
  'shelf = Card([Title("The shelf")])',
].join("\n");

const NOTE_BOXES: readonly {
  readonly words: string;
  readonly box: {
    readonly x: number;
    readonly y: number;
    readonly width: number;
    readonly height: number;
  };
}[] = [
  { words: "Fern's long plan", box: { x: 0, y: 0, width: 720, height: 1400 } },
  { words: "The beds", box: { x: 0, y: 1424, width: 720, height: 300 } },
  { words: "The shelf", box: { x: 0, y: 1748, width: 720, height: 120 } },
];

test("on a board of notes, a wheel up brings the top of a note taller than the pane back into the open part, and a wheel down still keeps the last note's foot 48 px in it", () => {
  const { view, scroll } = drawnOf(1000, fixture(), NOTES);
  scroll.extent = { width: 536, height: 1868 };
  scroll.boxOf = (element) => {
    if (element.hasAttribute("data-zoom"))
      return { x: 12, y: 546, width: 170, height: 30 };
    if (element.hasAttribute("data-tendy-press"))
      return { x: 936, y: 536, width: 48, height: 48 };
    if (element.hasAttribute("data-bubble"))
      return { x: 600, y: 16, width: 384, height: 504 };
    const note = element.hasAttribute("data-kit-card")
      ? NOTE_BOXES.find((one) => element.textContent?.startsWith(one.words))
      : undefined;
    if (note !== undefined) return note.box;
    if (element.hasAttribute("data-card"))
      return { x: 14, y: 1470, width: 692, height: 200 };
    return { x: 0, y: 0, width: 0, height: 0 };
  };
  const canvas = canvasOf(view);
  opened(view);
  act(() => scroll.resize());
  fireEvent.wheel(canvas, { deltaX: 0, deltaY: 1400, deltaMode: 0 });
  fireEvent.wheel(canvas, { deltaX: 0, deltaY: -20000, deltaMode: 0 });
  const up = cameraOf(view).y;
  fireEvent.wheel(canvas, { deltaX: 0, deltaY: 40000, deltaMode: 0 });
  expect([up, cameraOf(view).y]).toEqual([546 - 48, 48 - 1868]);
});

test("on a phone's board, a drag down the questions under a drawing reaches the last of them", () => {
  const { view, scroll } = drawnOf(
    411,
    fixture(),
    'root = Stack("stack", [Conversation("Talk", [note, Plots("Growing here", "cards")])])\nnote = Card([Title("What needs you")])',
    PHONE,
  );
  scroll.extent = { width: 363, height: 1868 };
  scroll.boxOf = (element) => {
    if (element.hasAttribute("data-kit-card"))
      return { x: 0, y: 0, width: 363, height: 300 };
    if (element.getAttribute("aria-label") === "Needs you")
      return { x: 0, y: 360, width: 363, height: 1508 };
    return { x: 0, y: 0, width: 0, height: 0 };
  };
  act(() => scroll.resize());
  fireEvent.wheel(canvasOf(view), { deltaX: 0, deltaY: 0, deltaMode: 0 });
  expect(view.getByRole("list", { name: "Needs you" })).not.toBeNull();
  const { scale } = exactCameraOf(view);
  const row = view.getAllByRole("button", { name: /^(Linden|Maple|Moss)/ })[0]!;
  const finger = (clientY: number) => ({
    pointerId: 1,
    button: 0,
    clientX: 200,
    clientY,
    pointerType: "touch",
  });
  fireEvent.pointerDown(row, finger(500));
  fireEvent.pointerMove(row, finger(-9000));
  fireEvent.pointerUp(row, finger(-9000));
  expect(exactCameraOf(view).y).toBeCloseTo(48 - 1868 * scale, 3);
});

test("Fit fits a page wider than the column across the canvas, as it fits a card of columns", () => {
  const data = fixture();
  const page = data.pages.find((one) => one.tendy === MOSS_GARDEN)!.page;
  const canvas = data.drawn.find((one) => one.view.kind === "page")!;
  const paged: Data = {
    ...data,
    drawn: [
      ...data.drawn,
      {
        ...canvas,
        by: MOSS_GARDEN,
        view: { kind: "page", tendy: MOSS_GARDEN, page },
        made: { kind: "tendy", tendy: MOSS_GARDEN },
      },
    ],
  };
  const { view, scroll } = drawnOf(
    1000,
    paged,
    'root = Stack("stack", [Conversation("Talk", [Page("canvas")])])',
  );
  scroll.boxOf = (element) =>
    element.hasAttribute("data-drawing-card")
      ? { x: 0, y: 0, width: 1400, height: 600 }
      : { x: 0, y: 0, width: 0, height: 0 };
  act(() => scroll.resize());
  fireEvent.click(
    view.getByRole("button", {
      name: "Fit the widest card across the canvas, from the top",
    }),
  );
  expect(cameraOf(view)).toEqual({
    x: 24,
    y: 24,
    scale: Math.round(((1000 - 48) / 1400) * 1000) / 1000,
  });
});

test("a drag on the ground pans, and two fingers pinch about their middle", () => {
  const { view } = drawnAt(1000, fixture());
  const canvas = canvasOf(view);
  fireEvent.pointerDown(canvas, {
    pointerId: 1,
    button: 0,
    clientX: 100,
    clientY: 100,
    pointerType: "mouse",
  });
  fireEvent.pointerMove(canvas, {
    pointerId: 1,
    clientX: 150,
    clientY: 130,
    pointerType: "mouse",
  });
  fireEvent.pointerUp(canvas, {
    pointerId: 1,
    clientX: 150,
    clientY: 130,
    pointerType: "mouse",
  });
  expect(cameraOf(view)).toEqual({ x: 74, y: 54, scale: 1 });
  fireEvent.pointerDown(canvas, {
    pointerId: 2,
    button: 0,
    clientX: 100,
    clientY: 100,
    pointerType: "touch",
  });
  fireEvent.pointerDown(canvas, {
    pointerId: 3,
    button: 0,
    clientX: 200,
    clientY: 100,
    pointerType: "touch",
  });
  fireEvent.pointerMove(canvas, {
    pointerId: 3,
    clientX: 300,
    clientY: 100,
    pointerType: "touch",
  });
  expect(cameraOf(view).scale).toBe(2);
});

const PICKING =
  'root = Stack("stack", [Conversation("Talk", [Combobox("Jump", @Do("close"), [Press("Billing rewrite", "sprout", @Do("billing"))])])])';

const pressedAfter = (view: View, at: HTMLElement, by: number) => {
  fireEvent.pointerDown(at, {
    pointerId: 1,
    button: 0,
    clientX: 100,
    clientY: 100,
    pointerType: "mouse",
  });
  fireEvent.pointerMove(at, {
    pointerId: 1,
    clientX: 100 + by,
    clientY: 100,
    pointerType: "mouse",
  });
  fireEvent.pointerUp(at, {
    pointerId: 1,
    clientX: 100 + by,
    clientY: 100,
    pointerType: "mouse",
  });
  fireEvent.click(at, { detail: 1 });
  return cameraOf(view);
};

test("a press on a row that is no button, inside a card on the canvas, still picks it, and a drag of 3px from it pans nothing and still picks it", () => {
  const { view, said } = drawnOf(1000, fixture(), PICKING);
  const row = view.getByRole("option", { name: /Billing rewrite/ });
  fireEvent.pointerDown(row, {
    pointerId: 1,
    button: 0,
    clientX: 100,
    clientY: 100,
    pointerType: "mouse",
  });
  fireEvent.pointerUp(row, {
    pointerId: 1,
    clientX: 100,
    clientY: 100,
    pointerType: "mouse",
  });
  fireEvent.click(row);
  const pressed = cameraOf(view);
  expect([pressed, pressedAfter(view, row, 3), said]).toEqual([
    { x: 24, y: 24, scale: 1 },
    { x: 24, y: 24, scale: 1 },
    ["billing", "billing"],
  ]);
});

test("a drag of 10px that starts on a row in a card pans the canvas and does not pick the row", () => {
  const { view, said } = drawnOf(1000, fixture(), PICKING);
  expect([
    pressedAfter(
      view,
      view.getByRole("option", { name: /Billing rewrite/ }),
      10,
    ),
    said,
  ]).toEqual([{ x: 34, y: 24, scale: 1 }, []]);
});

test("a drag whose pointer capture is lost ends there, so the next single press drags and is not read as a pinch", () => {
  const { view } = drawnAt(1000, fixture());
  const canvas = canvasOf(view);
  fireEvent.pointerDown(canvas, {
    pointerId: 1,
    button: 0,
    clientX: 100,
    clientY: 100,
    pointerType: "touch",
  });
  fireEvent.pointerMove(canvas, {
    pointerId: 1,
    clientX: 110,
    clientY: 100,
    pointerType: "touch",
  });
  fireEvent.lostPointerCapture(canvas, { pointerId: 1, pointerType: "touch" });
  const lost = cameraOf(view);
  fireEvent.pointerDown(canvas, {
    pointerId: 2,
    button: 0,
    clientX: 300,
    clientY: 300,
    pointerType: "touch",
  });
  fireEvent.pointerMove(canvas, {
    pointerId: 2,
    clientX: 350,
    clientY: 300,
    pointerType: "touch",
  });
  expect([lost, cameraOf(view)]).toEqual([
    { x: 34, y: 24, scale: 1 },
    { x: 84, y: 24, scale: 1 },
  ]);
});

test("one finger on a card pans as far as it moves: the card's own touch capture passing to the canvas does not end the drag", () => {
  const { view } = drawnAt(1000, fixture());
  const card = view.getByText("The plan");
  fireEvent.pointerDown(card, {
    pointerId: 1,
    button: 0,
    clientX: 100,
    clientY: 100,
    pointerType: "touch",
  });
  fireEvent.gotPointerCapture(card, { pointerId: 1, pointerType: "touch" });
  fireEvent.pointerMove(card, {
    pointerId: 1,
    clientX: 110,
    clientY: 100,
    pointerType: "touch",
  });
  fireEvent.lostPointerCapture(card, { pointerId: 1, pointerType: "touch" });
  fireEvent.gotPointerCapture(canvasOf(view), {
    pointerId: 1,
    pointerType: "touch",
  });
  fireEvent.pointerMove(canvasOf(view), {
    pointerId: 1,
    clientX: 250,
    clientY: 160,
    pointerType: "touch",
  });
  fireEvent.pointerUp(canvasOf(view), {
    pointerId: 1,
    clientX: 250,
    clientY: 160,
    pointerType: "touch",
  });
  expect(cameraOf(view)).toEqual({ x: 174, y: 84, scale: 1 });
});

test("a mouse drag that starts on a press in a card does not pan the canvas", () => {
  const { view } = drawnOf(
    1000,
    fixture(),
    'root = Stack("stack", [Conversation("Talk", [Press("Water the beds", "play", @Do("water"))])])',
  );
  const press = view.getByRole("button", { name: /Water the beds/ });
  fireEvent.pointerDown(press, {
    pointerId: 1,
    button: 0,
    clientX: 100,
    clientY: 100,
    pointerType: "mouse",
  });
  fireEvent.pointerMove(press, {
    pointerId: 1,
    clientX: 160,
    clientY: 140,
    pointerType: "mouse",
  });
  fireEvent.pointerUp(press, {
    pointerId: 1,
    clientX: 160,
    clientY: 140,
    pointerType: "mouse",
  });
  expect(cameraOf(view)).toEqual({ x: 24, y: 24, scale: 1 });
});

test("a pointer cancel ends a drag, and the pointer moving on after it pans nothing", () => {
  const { view } = drawnAt(1000, fixture());
  const canvas = canvasOf(view);
  fireEvent.pointerDown(canvas, {
    pointerId: 1,
    button: 0,
    clientX: 100,
    clientY: 100,
    pointerType: "touch",
  });
  fireEvent.pointerMove(canvas, {
    pointerId: 1,
    clientX: 110,
    clientY: 100,
    pointerType: "touch",
  });
  fireEvent.pointerCancel(canvas, { pointerId: 1, pointerType: "touch" });
  fireEvent.pointerMove(canvas, {
    pointerId: 1,
    clientX: 200,
    clientY: 180,
    pointerType: "touch",
  });
  expect(cameraOf(view)).toEqual({ x: 34, y: 24, scale: 1 });
});

test("the zoom corner steps in and out, its percentage goes back to 100 %, and Fit goes back to the zoom the canvas opens at, from the top", () => {
  const { view } = drawnAt(1000, fixture());
  fireEvent.click(view.getByRole("button", { name: /^Zoom in/ }));
  fireEvent.click(view.getByRole("button", { name: /^Zoom in/ }));
  const twice = percentOf(view);
  fireEvent.click(view.getByRole("button", { name: /^Zoom out/ }));
  const once = percentOf(view);
  const fit = view.getByRole("button", {
    name: "Fit the widest card across the canvas, from the top",
  });
  fireEvent.click(fit);
  const fitted = [percentOf(view), cameraOf(view)];
  fireEvent.click(view.getByRole("button", { name: /^Zoom out/ }));
  fireEvent.click(view.getByRole("button", { name: "Back to 100 %" }));
  expect([
    twice,
    once,
    fitted,
    percentOf(view),
    fit.textContent,
    fit.querySelector("svg") !== null,
  ]).toEqual([
    "150 %",
    "125 %",
    ["100 %", { x: 24, y: 24, scale: 1 }],
    "100 %",
    "Fit",
    true,
  ]);
});

test("in a part too narrow for the zoom bar's words, Fit shows its glyph alone with its words kept in its name, so the comment mode press beside it stays inside the part", () => {
  const fits = [200, 1000].map((width) => {
    const { view } = drawnAt(width, fixture());
    const fit = view.getByRole("button", {
      name: "Fit the widest card across the canvas, from the top",
    });
    const read = [
      fit.textContent,
      fit.querySelector("svg") !== null,
      view.queryByRole("button", { name: "Comment mode (N)" }) !== null,
    ];
    view.unmount();
    return read;
  });
  expect(fits).toEqual([
    ["", true, true],
    ["Fit", true, true],
  ]);
});

const zoomPress = (view: View, way: "in" | "out") =>
  view.getByRole("button", {
    name: way === "in" ? /^Zoom in/ : /^Zoom out/,
  }) as HTMLButtonElement;

const zoomRead = (view: View) => [
  percentOf(view),
  zoomPress(view, "out").getAttribute("aria-label"),
  zoomPress(view, "in").getAttribute("aria-label"),
];

const walked = (view: View, way: "in" | "out") =>
  [1, 2, 3, 4, 5, 6].map(() => {
    fireEvent.click(zoomPress(view, way));
    return [
      percentOf(view),
      zoomPress(view, way).getAttribute("aria-label"),
      zoomPress(view, way).getAttribute("aria-disabled") === "true",
    ];
  });

const tapped = (press: HTMLElement) => {
  fireEvent.pointerDown(press, {
    pointerId: 4,
    button: 0,
    clientX: 10,
    clientY: 10,
    pointerType: "touch",
  });
  fireEvent.pointerUp(press, {
    pointerId: 4,
    clientX: 10,
    clientY: 10,
    pointerType: "touch",
  });
  fireEvent.click(press, { detail: 1 });
};

const INTERACTIVE =
  'root = Stack("stack", [Conversation("Talk", [Plot("t-moss", []), Markdown("[Outline](https://example.org)"), Press("Water the beds", "play", @Do("water")), TextField("City", "Juneau", @Do("change city"))])])';

const finger = (pointerId: number, clientX: number, clientY: number) => ({
  pointerType: "touch",
  pointerId,
  button: 0,
  clientX,
  clientY,
});

const swipe = (target: Element, distance: number) => {
  fireEvent.pointerDown(target, finger(1, 140, 200));
  fireEvent.pointerMove(target, finger(1, 140, 200 - distance));
  fireEvent.pointerUp(target, finger(1, 140, 200 - distance));
};

test("a finger can pan from a garden card, its message icon, a link or an action without activating them", () => {
  const { view, said } = drawnOf(1000, fixture(), INTERACTIVE);
  const plot = view.getByRole("button", { name: "Moss" });
  const icon = view.getByRole("button", { name: "Say…" }).querySelector("svg")!;
  const button = view.getByRole("button", { name: "Water the beds" });
  const link = view.getByRole("link", { name: "Outline" });
  for (const target of [plot, icon, link, button]) {
    const before = cameraOf(view);
    swipe(target, 90);
    expect(cameraOf(view)).toEqual({ ...before, y: before.y - 90 });
    expect(fireEvent.click(target, { detail: 1 })).toBe(false);
  }
  expect(view.queryByRole("textbox", { name: "Say to Moss" })).toBeNull();
  expect(said).toEqual([]);
});

test("slight drift is a tap; crossing the drag threshold cancels both focus and activation, even back at the start", () => {
  const { view, said } = drawnOf(1000, fixture(), INTERACTIVE);
  const button = view.getByRole("button", { name: "Water the beds" });
  swipe(button, 4);
  fireEvent.click(button, { detail: 1 });
  expect([cameraOf(view), said]).toEqual([
    { x: 24, y: 24, scale: 1 },
    ["water"],
  ]);
  fireEvent.pointerDown(button, finger(1, 140, 200));
  fireEvent.pointerMove(button, finger(1, 140, 191));
  expect(cameraOf(view).y).toBe(15);
  fireEvent.pointerMove(button, finger(1, 140, 200));
  fireEvent.pointerUp(button, finger(1, 140, 200));
  expect(fireEvent.mouseDown(button, { detail: 1 })).toBe(false);
  fireEvent.click(button, { detail: 1 });
  expect([cameraOf(view).y, said]).toEqual([24, ["water"]]);
  tapped(button);
  expect(said).toEqual(["water", "water"]);
});

test("a control that stops propagation cannot strand a pan or turn the next touch into a pinch", () => {
  const { view, said } = drawnOf(1000, fixture(), INTERACTIVE);
  const button = view.getByRole("button", { name: "Water the beds" });
  for (const type of ["pointerdown", "pointermove", "pointerup"])
    button.addEventListener(type, (event) => event.stopPropagation());
  swipe(button, 40);
  expect(cameraOf(view).y).toBe(-16);
  fireEvent.pointerDown(canvasOf(view), finger(2, 140, 200));
  fireEvent.pointerMove(canvasOf(view), finger(2, 140, 160));
  fireEvent.pointerUp(canvasOf(view), finger(2, 140, 160));
  expect(cameraOf(view)).toEqual({ x: 24, y: -56, scale: 1 });
  fireEvent.click(button, { detail: 0 });
  expect(said).toEqual(["water"]);
});

test("after a swipe with no click, a control that handles its own mouse press still takes the next click", () => {
  const { view, said } = drawnOf(1000, fixture(), INTERACTIVE);
  const button = view.getByRole("button", { name: "Water the beds" });
  button.addEventListener("pointerdown", (event) => event.stopPropagation());
  swipe(button, 40);
  fireEvent.pointerDown(button, {
    pointerType: "mouse",
    pointerId: 2,
    button: 0,
  });
  fireEvent.pointerUp(button, {
    pointerType: "mouse",
    pointerId: 2,
    button: 0,
  });
  fireEvent.click(button, { detail: 1 });
  expect([cameraOf(view).y, said]).toEqual([-16, ["water"]]);
});

test("pinching across two buttons zooms, then one finger keeps panning without a tap", () => {
  const { view, said } = drawnOf(1000, fixture(), INTERACTIVE);
  const button = view.getByRole("button", { name: "Water the beds" });
  const plot = view.getByRole("button", { name: "Moss" });
  fireEvent.pointerDown(button, finger(1, 100, 100));
  fireEvent.pointerDown(plot, finger(2, 200, 100));
  fireEvent.pointerMove(plot, finger(2, 300, 100));
  expect(cameraOf(view).scale).toBe(2);
  fireEvent.pointerUp(plot, finger(2, 300, 100));
  const before = cameraOf(view);
  fireEvent.pointerMove(button, finger(1, 100, 160));
  fireEvent.pointerUp(button, finger(1, 100, 160));
  fireEvent.click(button, { detail: 1 });
  expect([cameraOf(view), said]).toEqual([{ ...before, y: before.y + 60 }, []]);
});

test("cancelling one finger of a pinch leaves the other dragging until it lifts, then a new tap works", () => {
  const { view, said } = drawnOf(1000, fixture(), INTERACTIVE);
  const button = view.getByRole("button", { name: "Water the beds" });
  fireEvent.pointerDown(button, finger(1, 100, 100));
  fireEvent.pointerDown(button, finger(2, 200, 100));
  fireEvent.pointerCancel(button, finger(1, 100, 100));
  fireEvent.pointerMove(button, finger(2, 200, 103));
  fireEvent.pointerUp(button, finger(2, 200, 103));
  expect(fireEvent.click(button, { detail: 1 })).toBe(false);
  tapped(button);
  expect([cameraOf(view), said]).toEqual([
    { x: 24, y: 27, scale: 1 },
    ["water"],
  ]);
});

test("a field can start a pan until it is being edited, and touching the conversation or zoom controls never moves the board", () => {
  const { view } = drawnOf(1000, fixture(), INTERACTIVE);
  const field = view.getByRole("textbox", { name: "City" });
  swipe(field, 50);
  expect(cameraOf(view).y).toBe(-26);
  act(() => field.focus());
  const editing = cameraOf(view);
  swipe(field, 50);
  swipe(tendyOf(view), 50);
  swipe(zoomPress(view, "in"), 50);
  swipe(within(opened(view)).getByText("Talk with t-moss"), 50);
  expect(cameraOf(view)).toEqual(editing);
});

const tableOnBoard = () => {
  const text =
    'root = Stack("stack", [Conversation("Talk", [Table("Beds", ["Name", "Season"], [["Daisy", "Spring"]], false)])])';
  const { view } = drawnOf(1000, fixture(), text);
  const cell = view.getByText("Daisy");
  const scroller = view.getByRole("table").parentElement!;
  const size = (width: number, left: number) => {
    Object.defineProperties(scroller, {
      scrollWidth: { configurable: true, value: width },
      clientWidth: { value: 340 },
    });
    scroller.scrollLeft = left;
    fireEvent.scroll(scroller);
  };
  return { view, cell, size };
};

test("a wide table keeps horizontal swipes, vertical swipes pan the board, and a fitting table can pan both ways", () => {
  const { view, cell, size } = tableOnBoard();
  const sideways = () => {
    fireEvent.pointerDown(cell, finger(1, 140, 200));
    fireEvent.pointerMove(cell, finger(1, 80, 198));
    fireEvent.pointerCancel(cell, finger(1, 80, 198));
  };
  size(700, 0);
  sideways();
  expect(cameraOf(view)).toEqual({ x: 24, y: 24, scale: 1 });
  swipe(cell, 50);
  expect(cameraOf(view)).toEqual({ x: 24, y: -26, scale: 1 });
  size(340, 0);
  sideways();
  expect(cameraOf(view)).toEqual({ x: -36, y: -28, scale: 1 });
});

test("at the far edge of a table the first movement past the threshold owns the whole gesture", () => {
  const { view, cell, size } = tableOnBoard();
  size(700, 360);
  const turn = (x: number, y: number) => {
    fireEvent.pointerDown(cell, finger(1, 100, 100));
    fireEvent.pointerMove(cell, finger(1, x, y));
    fireEvent.pointerMove(cell, finger(1, 160, 160));
    fireEvent.pointerUp(cell, finger(1, 160, 160));
  };
  turn(108, 100);
  expect(cameraOf(view)).toEqual({ x: 24, y: 24, scale: 1 });
  turn(92, 100);
  expect(cameraOf(view)).toEqual({ x: 24, y: 24, scale: 1 });
  turn(100, 108);
  expect(cameraOf(view)).toEqual({ x: 84, y: 84, scale: 1 });
});

const pinchedTo = (view: View, across: number) => {
  const canvas = canvasOf(view);
  fireEvent.pointerDown(canvas, {
    pointerId: 2,
    button: 0,
    clientX: 100,
    clientY: 100,
    pointerType: "touch",
  });
  fireEvent.pointerDown(canvas, {
    pointerId: 3,
    button: 0,
    clientX: 200,
    clientY: 100,
    pointerType: "touch",
  });
  fireEvent.pointerMove(canvas, {
    pointerId: 3,
    clientX: 100 + across,
    clientY: 100,
    pointerType: "touch",
  });
  fireEvent.pointerUp(canvas, {
    pointerId: 3,
    clientX: 100 + across,
    clientY: 100,
    pointerType: "touch",
  });
  fireEvent.pointerUp(canvas, {
    pointerId: 2,
    clientX: 100,
    clientY: 100,
    pointerType: "touch",
  });
};

test("the zoom presses walk the round sizes from 25 % to 300 %, each tooltip naming the size it goes to, and a press with no size beyond says so and does nothing", () => {
  const { view } = drawnAt(1000, fixture());
  const first = zoomRead(view);
  const out = walked(view, "out");
  fireEvent.click(view.getByRole("button", { name: "Back to 100 %" }));
  const up = walked(view, "in");
  expect([first, out, up]).toEqual([
    ["100 %", "Zoom out to 75 %", "Zoom in to 125 %"],
    [
      ["75 %", "Zoom out to 67 %", false],
      ["67 %", "Zoom out to 50 %", false],
      ["50 %", "Zoom out to 33 %", false],
      ["33 %", "Zoom out to 25 %", false],
      [
        "25 %",
        "Zoom out no further: 25 % is the smallest size a press reaches",
        true,
      ],
      [
        "25 %",
        "Zoom out no further: 25 % is the smallest size a press reaches",
        true,
      ],
    ],
    [
      ["125 %", "Zoom in to 150 %", false],
      ["150 %", "Zoom in to 200 %", false],
      ["200 %", "Zoom in to 300 %", false],
      [
        "300 %",
        "Zoom in no further: 300 % is the largest size a press reaches",
        true,
      ],
      [
        "300 %",
        "Zoom in no further: 300 % is the largest size a press reaches",
        true,
      ],
      [
        "300 %",
        "Zoom in no further: 300 % is the largest size a press reaches",
        true,
      ],
    ],
  ]);
});

test("at the end of the ladder the press keeps the keyboard's focus, its words can still be reached, a screen reader is told it is unavailable, and pressing it again does nothing", () => {
  const { view } = drawnAt(1000, fixture());
  fireEvent.click(zoomPress(view, "in"));
  fireEvent.click(zoomPress(view, "in"));
  fireEvent.click(zoomPress(view, "in"));
  const plus = zoomPress(view, "in");
  plus.focus();
  const before = [percentOf(view), plus.getAttribute("aria-label")];
  fireEvent.keyDown(plus, { key: "Enter" });
  fireEvent.click(plus);
  const reached = [
    percentOf(view),
    document.activeElement === zoomPress(view, "in"),
    zoomPress(view, "in").getAttribute("aria-label"),
    zoomPress(view, "in").getAttribute("aria-disabled"),
    zoomPress(view, "in").disabled,
  ];
  fireEvent.click(zoomPress(view, "in"));
  zoomPress(view, "in").blur();
  zoomPress(view, "in").focus();
  expect([
    before,
    reached,
    percentOf(view),
    document.activeElement === zoomPress(view, "in"),
  ]).toEqual([
    ["200 %", "Zoom in to 300 %"],
    [
      "300 %",
      true,
      "Zoom in no further: 300 % is the largest size a press reaches",
      "true",
      false,
    ],
    "300 %",
    true,
  ]);
});

test("the board tools wait for the first hover, share a 300 ms grace period, then wait again", async () => {
  const { view, clock } = drawnAt(1000, fixture());
  const plus = zoomPress(view, "in");
  const reset = view.getByRole("button", { name: "Back to 100 %" });
  const enter = (press: HTMLElement) => {
    fireEvent.pointerEnter(press, { pointerType: "mouse" });
    fireEvent.mouseEnter(press);
  };
  const leave = (press: HTMLElement) => {
    fireEvent.mouseLeave(press);
    fireEvent.pointerLeave(press, { pointerType: "mouse" });
  };
  enter(plus);
  await act(async () => clock.advance(399));
  expect(view.queryByRole("tooltip")).toBeNull();
  await act(async () => clock.advance(1));
  expect((await view.findByRole("tooltip")).textContent).toBe(
    "Zoom in to 125 %",
  );
  // Enter can fire before the previous tip receives its leave.
  enter(reset);
  leave(plus);
  expect((await view.findByRole("tooltip")).textContent).toBe("Back to 100 %");
  leave(reset);
  await act(async () => clock.advance(299));
  const fit = view.getByRole("button", { name: /^Fit / });
  enter(fit);
  expect((await view.findByRole("tooltip")).textContent).toContain(
    "Fit the widest",
  );
  leave(fit);
  await act(async () => clock.advance(300));
  enter(plus);
  await act(async () => clock.advance(399));
  expect(view.queryByRole("tooltip")).toBeNull();
  await act(async () => clock.advance(1));
  expect((await view.findByRole("tooltip")).textContent).toBe(
    "Zoom in to 125 %",
  );
});

test("a zoom press at an end dims its glyph, not itself, so its focus ring is drawn at full strength; the zoom corner's presses show the app's own tooltip with their whole words, not the browser's", async () => {
  const { view } = drawnAt(1000, fixture());
  [1, 2, 3, 4].forEach(() => fireEvent.click(zoomPress(view, "in")));
  const plus = zoomPress(view, "in");
  const dimmed = [
    [...plus.classList].some((one) => one.startsWith("aria-disabled:opacity")),
    plus.querySelector("[data-glyph]")!.closest("[class*='opacity-40']") !==
      null,
  ];
  const presses = [
    plus,
    zoomPress(view, "out"),
    view.getByRole("button", { name: "Back to 100 %" }),
    view.getByRole("button", { name: /^Fit / }),
  ];
  const titled = presses.map((press) => press.hasAttribute("title"));
  const tips: (string | null)[] = [];
  for (const press of presses) {
    await act(async () => press.focus());
    tips.push((await view.findByRole("tooltip")).textContent);
    await act(async () => press.blur());
  }
  expect([dimmed, titled, tips]).toEqual([
    [false, true],
    [false, false, false, false],
    [
      "Zoom in no further: 300 % is the largest size a press reaches",
      "Zoom out to 200 %",
      "Back to 100 %",
      "Fit the widest card across the canvas, from the top",
    ],
  ]);
});

test("from a zoom off the round sizes, a press goes to the next round size above or below the zoom shown", () => {
  const { view } = drawnAt(1000, fixture());
  const from = (across: number) => {
    tapped(view.getByRole("button", { name: "Back to 100 %" }));
    pinchedTo(view, across);
    return zoomRead(view);
  };
  expect([from(83.4), from(23), from(207), from(500)]).toEqual([
    ["83 %", "Zoom out to 75 %", "Zoom in to 100 %"],
    [
      "23 %",
      "Zoom out no further: 25 % is the smallest size a press reaches",
      "Zoom in to 25 %",
    ],
    ["207 %", "Zoom out to 200 %", "Zoom in to 300 %"],
    [
      "500 %",
      "Zoom out to 300 %",
      "Zoom in no further: 300 % is the largest size a press reaches",
    ],
  ]);
  tapped(view.getByRole("button", { name: "Back to 100 %" }));
  pinchedTo(view, 83.4);
  tapped(zoomPress(view, "out"));
  const below = percentOf(view);
  pinchedTo(view, 111.2);
  tapped(zoomPress(view, "in"));
  expect([below, percentOf(view)]).toEqual(["75 %", "100 %"]);
});

const wordsOf = (line: HTMLElement) =>
  [
    ...line.querySelectorAll<HTMLElement>("[data-stands], [data-state-words]"),
  ].map((one) => [
    one.hasAttribute("data-stands") ? "stands" : "state",
    one.textContent,
    one.className.split(" ").includes("text-faint"),
  ]);

test("the bubble opens on a line saying where its Tendy stands and how long ago, then the state words it shows today in the quieter tone, with no second picture of the Tendy standing under it", () => {
  const { view } = drawnAt(900, MOSS_STANDS());
  const first =
    opened(view).firstElementChild!.querySelector<HTMLElement>(
      "[data-standing]",
    )!;
  expect([
    first.querySelector("[data-sprite]") !== null,
    wordsOf(first),
  ]).toEqual([
    false,
    [
      ["stands", "Walking the beds before the frost · 3m ago", false],
      ["state", expect.stringMatching(/^Working · .+ · 5 Tendies$/), true],
    ],
  ]);
});

test("a long update and the state share one age, and expanding the update keeps all its text", () => {
  const data = MOSS_STANDS();
  const message =
    "Plan on Caras and Linear synced. Lane 0 waits for a decision.";
  const { view } = drawnAt(900, {
    ...data,
    tendies: data.tendies.map((tendy) =>
      tendy.id === MOSS_GARDEN
        ? {
            ...tendy,
            standing: { kind: "set", line: message, at: tendy.activeAt },
          }
        : tendy,
    ),
  });
  const head = opened(view).firstElementChild!;
  const update = head.querySelector<HTMLElement>("[data-stands]")!;
  expect(update.textContent).toBe(message);
  expect(head.querySelector("[data-state-words]")?.textContent).toContain(
    "Working · ",
  );
  const disclosure = within(head as HTMLElement).getByRole("button", {
    name: "Moss's update",
  });
  expect(disclosure.querySelector("svg")).not.toBeNull();
  expect(disclosure.closest('[class~="touch:min-h-11"]')).not.toBeNull();
  expect(disclosure.getAttribute("aria-expanded")).toBe("false");
  fireEvent.click(update);
  expect(disclosure.getAttribute("aria-expanded")).toBe("true");
  expect(update.textContent).toBe(message);
});

test("with no standing the bubble's first line says its Tendy's state words alone", () => {
  const { view } = drawnAt(900, fixture());
  expect(
    wordsOf(opened(view).querySelector<HTMLElement>("[data-standing]")!),
  ).toEqual([
    ["state", expect.stringMatching(/^Working · .+ · 5 Tendies$/), false],
  ]);
});

test("a Tendy waiting on the person says so in its bubble's first line, never an empty line", () => {
  const waiting = fixture().tendies.find(
    (one) => one.state.kind === "waitingOnYou",
  )!.state;
  const asked = waiting.kind === "waitingOnYou" ? waiting.ask : null;
  const data: Data = {
    ...fixture(),
    asks: fixture().asks.map((ask) =>
      ask.id === asked ? { ...ask, from: MOSS_GARDEN } : ask,
    ),
    tendies: fixture().tendies.map((tendy) =>
      tendy.id === MOSS_GARDEN ? { ...tendy, state: waiting } : tendy,
    ),
  };
  const { view } = drawnAt(900, data);
  expect(
    opened(view).querySelector("[data-standing]")?.textContent ?? null,
  ).toMatch(/^Needs you · /);
});

test("folded, the bubble draws no standing", () => {
  const { view } = drawnAt(900, MOSS_STANDS());
  expect(view.container.querySelector("[data-standing]")).toBeNull();
});

const FERN_GARDEN = TendyId.spelled("t-fern");

const keptIn = (entries: Readonly<Record<string, string>>) => {
  const kept = new Map(
    Object.entries({
      "tend.bubble.t-moss": FOLDED_BUBBLE,
      "tend.bubble.t-fern": FOLDED_BUBBLE,
      ...entries,
    }),
  );
  const writes: (readonly [string, unknown])[] = [];
  const stashes: Stashes = (key) => ({
    read: () => kept.get(key) ?? null,
    write: (text) =>
      void (kept.set(key, text), writes.push([key, JSON.parse(text)])),
  });
  return { stashes, writes };
};

const drawnKept = (
  here: TendyId,
  pane: { readonly width: number; readonly height: number },
  stashes: Stashes,
) => {
  const scroll = fakeScroll();
  scroll.wide = pane.width;
  scroll.tall = pane.height;
  scroll.extent = { width: 600, height: 900 };
  const clock = manualClock(0);
  const beside = { ...SEEN_SEATS.beside, drawn: () => () => {} };
  const ports = {
    ...portsFor(
      { data: fixture(), now: FIXTURE_NOW, here, inView: GARDEN_IN_VIEW },
      recordedPresses(UNSCRIPTED).presses,
      () => {},
    ),
    window: windowOf({
      ...windowFactsOn(UNSCRIPTED, []),
      scroll,
      timers: clock,
      stashes,
    }),
    seats: { ...SEEN_SEATS, beside },
  };
  return { view: drawnWith(TALK, ports), scroll, clock };
};

const keyOf = (tendy: TendyId): string => `tend.canvas.camera.${tendy}`;

const kept = (shares: {
  readonly across: number;
  readonly down: number;
  readonly zoom: number;
  readonly width: number;
}): string => JSON.stringify(shares);

const sharesOf = (
  view: View,
  pane: { readonly width: number; readonly height: number },
) => {
  const camera = exactCameraOf(view);
  const round = (value: number): number => Math.round(value * 1000) / 1000;
  return {
    across: round((24 - camera.x) / camera.scale / COLUMN_PX),
    down: round((24 - camera.y) / camera.scale / COLUMN_PX),
    shown: round(pane.width / (COLUMN_PX * camera.scale)),
  };
};

test("when the sidebar is kept open or folded the canvas's left edge moves in the window in one step, and the cards stay where they stood on the screen at the zoom they had, with no fit on the way", async () => {
  const { stashes } = keptIn({
    [keyOf(MOSS_GARDEN)]: kept({
      across: 0.5,
      down: 0.25,
      zoom: 1,
      width: 1000,
    }),
  });
  const { view, scroll } = drawnKept(
    MOSS_GARDEN,
    { width: 1592, height: 600 },
    stashes,
  );
  const at = { left: 0 };
  scroll.boxOf = (element) =>
    element === canvasOf(view)
      ? { x: at.left, y: 0, width: scroll.wide, height: 600 }
      : { x: 0, y: 0, width: 0, height: 0 };
  const movedTo = async (left: number, width: number) => {
    at.left = left;
    scroll.wide = width;
    await act(async () => scroll.resize());
    const camera = exactCameraOf(view);
    return [
      Math.round((at.left + camera.x) * 1000) / 1000,
      Math.round(camera.y * 1000) / 1000,
      Math.round(camera.scale * 1000) / 1000,
      percentOf(view),
    ];
  };
  const pinned = await movedTo(248, 1592);
  const folded = await movedTo(6, 1834);
  const pinnedAgain = await movedTo(248, 1592);
  expect([folded, pinnedAgain]).toEqual([pinned, pinned]);
});

test("a pan is kept on this device once, 300 ms after it ends, as the content's point at the pane's top left in shares of the column's measure with the zoom, the fit when nobody chose one, and the pane's width it was kept at, never as pixels", () => {
  const { stashes, writes } = keptIn({});
  const { view, clock } = drawnKept(
    MOSS_GARDEN,
    { width: 1000, height: 600 },
    stashes,
  );
  fireEvent.wheel(canvasOf(view), { deltaX: 0, deltaY: 100, deltaMode: 0 });
  act(() => clock.advance(200));
  fireEvent.wheel(canvasOf(view), { deltaX: 0, deltaY: 100, deltaMode: 0 });
  act(() => clock.advance(299));
  const early = writes.length;
  act(() => clock.advance(1));
  expect([
    early,
    writes.map(([key]) => key),
    Object.keys(writes[0]![1] as object),
  ]).toEqual([0, [keyOf(MOSS_GARDEN)], ["across", "down", "zoom", "width"]]);
  const shares = writes[0]![1] as {
    readonly across: number;
    readonly down: number;
    readonly zoom: number | "fit";
    readonly width: number;
  };
  expect([
    [shares.across, shares.down, shares.width].map(
      (one) => Math.round(one * 1e4) / 1e4,
    ),
    shares.zoom,
  ]).toEqual([
    [0, 200 / COLUMN_PX, 1000].map((one) => Math.round(one * 1e4) / 1e4),
    "fit",
  ]);
});

test("a garden panned while it shows its fit opens next time at the fit its content needs then, so a board once fitted small does not stay small; a zoom someone chose stays", () => {
  const { stashes, writes } = keptIn({});
  const narrow = drawnKept(MOSS_GARDEN, { width: 500, height: 600 }, stashes);
  const fitted = cameraOf(narrow.view).scale;
  fireEvent.wheel(canvasOf(narrow.view), {
    deltaX: 0,
    deltaY: 100,
    deltaMode: 0,
  });
  act(() => narrow.clock.advance(300));
  cleanup();
  const wide = drawnKept(MOSS_GARDEN, { width: 1000, height: 600 }, stashes);
  const reopened = cameraOf(wide.view).scale;
  fireEvent.wheel(canvasOf(wide.view), {
    deltaX: 0,
    deltaY: 100,
    deltaMode: 0,
    ctrlKey: true,
    clientX: 500,
    clientY: 300,
  });
  act(() => wide.clock.advance(300));
  const chosen = cameraOf(wide.view).scale;
  cleanup();
  const again = drawnKept(MOSS_GARDEN, { width: 1000, height: 600 }, stashes);
  expect([
    fitted < 1,
    (writes[0]![1] as { readonly zoom: unknown }).zoom,
    reopened,
    chosen < 1,
    cameraOf(again.view).scale === chosen,
  ]).toEqual([true, "fit", 1, true, true]);
});

test("a pan not yet kept when the garden closes is kept as it closes", () => {
  const { stashes, writes } = keptIn({});
  const { view } = drawnKept(
    MOSS_GARDEN,
    { width: 1000, height: 600 },
    stashes,
  );
  fireEvent.wheel(canvasOf(view), { deltaX: 0, deltaY: 100, deltaMode: 0 });
  cleanup();
  expect(writes.map(([key]) => key)).toEqual([keyOf(MOSS_GARDEN)]);
});

test("a garden opens where this device kept it, and two gardens keep two cameras", () => {
  const { stashes, writes } = keptIn({
    [keyOf(MOSS_GARDEN)]: kept({
      across: 0.5,
      down: 0.25,
      zoom: 1,
      width: 1000,
    }),
  });
  const moss = drawnKept(
    MOSS_GARDEN,
    { width: 1000, height: 600 },
    stashes,
  ).view;
  const pane = { width: 1000, height: 600 };
  expect([sharesOf(moss, pane), percentOf(moss), writes]).toEqual([
    {
      across: 0.5,
      down: 0.25,
      shown: Math.round((1000 / COLUMN_PX) * 1000) / 1000,
    },
    "100 %",
    [],
  ]);
  cleanup();
  const fern = drawnKept(FERN_GARDEN, { width: 1000, height: 600 }, stashes);
  expect(cameraOf(fern.view)).toEqual({ x: 24, y: 24, scale: 1 });
  fireEvent.wheel(canvasOf(fern.view), { deltaX: 0, deltaY: 50, deltaMode: 0 });
  act(() => fern.clock.advance(300));
  cleanup();
  const again = drawnKept(
    MOSS_GARDEN,
    { width: 1000, height: 600 },
    stashes,
  ).view;
  expect([writes.map(([key]) => key), sharesOf(again, pane)]).toEqual([
    [keyOf(FERN_GARDEN)],
    {
      across: 0.5,
      down: 0.25,
      shown: Math.round((1000 / COLUMN_PX) * 1000) / 1000,
    },
  ]);
});

test("a kept camera that shows none of the content is not used", () => {
  const { stashes, writes } = keptIn({
    [keyOf(MOSS_GARDEN)]: kept({ across: 5, down: 0.5, zoom: 1, width: 1000 }),
  });
  const { view, clock } = drawnKept(
    MOSS_GARDEN,
    { width: 1000, height: 600 },
    stashes,
  );
  act(() => clock.advance(1000));
  expect([cameraOf(view), writes]).toEqual([{ x: 24, y: 24, scale: 1 }, []]);
});

test("when the pane moves so far on the screen that holding the cards still would show none of them, the canvas opens at the fit again and keeps nothing for it", async () => {
  const { stashes, writes } = keptIn({
    [keyOf(MOSS_GARDEN)]: kept({ across: 0, down: 0, zoom: 1, width: 1000 }),
  });
  const { view, scroll, clock } = drawnKept(
    MOSS_GARDEN,
    { width: 1000, height: 600 },
    stashes,
  );
  const at = { top: 0 };
  scroll.boxOf = (element) =>
    element === canvasOf(view)
      ? { x: 0, y: at.top, width: scroll.wide, height: 600 }
      : { x: 0, y: 0, width: 0, height: 0 };
  at.top = 2000;
  await act(async () => scroll.resize());
  act(() => clock.advance(1000));
  expect([cameraOf(view), writes]).toEqual([{ x: 24, y: 24, scale: 1 }, []]);
});

test("on a resize of the window or the pane the same content point stays at the top left at the same percent, and nothing is written for it", async () => {
  const { stashes, writes } = keptIn({
    [keyOf(MOSS_GARDEN)]: kept({
      across: 0.4,
      down: 0.3,
      zoom: 2,
      width: 1000,
    }),
  });
  const { view, scroll, clock } = drawnKept(
    MOSS_GARDEN,
    { width: 1000, height: 600 },
    stashes,
  );
  const pointAndPercent = () => {
    const { across, down } = sharesOf(view, { width: 0, height: 0 });
    return [across, down, percentOf(view)];
  };
  const before = pointAndPercent();
  scroll.wide = 1600;
  scroll.tall = 1000;
  await act(async () => scroll.resize());
  act(() => clock.advance(1000));
  expect([before, pointAndPercent(), writes]).toEqual([
    [0.4, 0.3, "200 %"],
    [0.4, 0.3, "200 %"],
    [],
  ]);
});

test("restored on a screen of another size or pixel density, where the pane measures other CSS pixels, the same point stays at the top left at the same percent, and on a pane narrower than the column the same share of the column", () => {
  const { stashes } = keptIn({});
  const first = drawnKept(MOSS_GARDEN, { width: 1440, height: 900 }, stashes);
  fireEvent.wheel(canvasOf(first.view), {
    deltaX: 0,
    deltaY: -100,
    deltaMode: 0,
    ctrlKey: true,
    clientX: 300,
    clientY: 300,
  });
  fireEvent.wheel(canvasOf(first.view), {
    deltaX: 40,
    deltaY: 120,
    deltaMode: 0,
  });
  act(() => first.clock.advance(300));
  const there = sharesOf(first.view, { width: 1440, height: 900 });
  cleanup();
  const moved = drawnKept(
    MOSS_GARDEN,
    { width: 800, height: 500 },
    stashes,
  ).view;
  const { shown: _, ...point } = there;
  const atColumn = { ...point, shown: Math.round(1000 / 1.2) / 1000 };
  const [onMoved, zoomThere] = [
    sharesOf(moved, { width: 800, height: 500 }),
    percentOf(moved),
  ];
  cleanup();
  const phone = drawnKept(
    MOSS_GARDEN,
    { width: 360, height: 500 },
    stashes,
  ).view;
  expect([
    onMoved.across,
    onMoved.down,
    zoomThere,
    sharesOf(phone, { width: 360, height: 500 }),
  ]).toEqual([point.across, point.down, "120 %", atColumn]);
});

const steadyCanvas = () => {
  const { stashes, writes } = keptIn({
    [keyOf(MOSS_GARDEN)]: kept({
      across: 0.5,
      down: 0.25,
      zoom: 1.5,
      width: 1000,
    }),
  });
  const { view, clock } = drawnKept(
    MOSS_GARDEN,
    { width: 1000, height: 600 },
    stashes,
  );
  const settled = () => {
    act(() => clock.advance(1_000));
    return [
      exactCameraOf(view),
      writes.filter(([key]) => key === keyOf(MOSS_GARDEN)).length,
    ];
  };
  return { view, before: [exactCameraOf(view), 0], settled };
};

test("opening the bubble leaves the canvas where it was and writes no camera", () => {
  const { view, before, settled } = steadyCanvas();
  opened(view);
  expect(settled()).toEqual(before);
});

test("folding the bubble leaves the canvas where it was and writes no camera", () => {
  const { view, before, settled } = steadyCanvas();
  opened(view);
  fireEvent.click(tendyOf(view));
  expect([
    view.container.querySelector("[data-bubble]") === null,
    settled(),
  ]).toEqual([true, before]);
});

test("resizing the bubble, by its step press or by dragging its corner, leaves the canvas where it was and writes no camera", () => {
  const { view, before, settled } = steadyCanvas();
  const bubble = opened(view);
  fireEvent.click(
    within(bubble).getByRole("button", { name: "Make it bigger" }),
  );
  const stepped = settled();
  const grip = bubble.querySelector<HTMLElement>('[data-grip="corner"]')!;
  fireEvent.pointerDown(grip, {
    pointerId: 1,
    button: 0,
    clientX: 500,
    clientY: 500,
  });
  fireEvent.pointerMove(grip, { pointerId: 1, clientX: 400, clientY: 400 });
  fireEvent.pointerUp(grip, { pointerId: 1, clientX: 400, clientY: 400 });
  expect([stepped, settled()]).toEqual([before, before]);
});

test("a drag and a wheel that start on the bubble's conversation do not move the canvas", () => {
  const { view } = drawnAt(1000, fixture());
  opened(view);
  const talk = view.container.querySelector<HTMLElement>("[data-talk-seat]")!;
  const before = cameraOf(view);
  fireEvent.pointerDown(talk, {
    pointerId: 1,
    button: 0,
    clientX: 800,
    clientY: 100,
    pointerType: "mouse",
  });
  fireEvent.pointerMove(talk, {
    pointerId: 1,
    clientX: 700,
    clientY: 200,
    pointerType: "mouse",
  });
  fireEvent.pointerUp(talk, {
    pointerId: 1,
    clientX: 700,
    clientY: 200,
    pointerType: "mouse",
  });
  const wheeled = fireEvent.wheel(talk, {
    deltaX: 30,
    deltaY: 60,
    deltaMode: 0,
  });
  fireEvent.wheel(talk, {
    deltaX: 0,
    deltaY: -100,
    deltaMode: 0,
    ctrlKey: true,
    clientX: 800,
    clientY: 100,
  });
  expect([cameraOf(view), wheeled]).toEqual([before, true]);
});

test("when the column grows after the person has moved the canvas, what they were looking at stays put, and nothing more is kept", async () => {
  const { stashes, writes } = keptIn({
    [keyOf(MOSS_GARDEN)]: kept({
      across: 0.5,
      down: 0.25,
      zoom: 1,
      width: 1000,
    }),
  });
  const { view, scroll, clock } = drawnKept(
    MOSS_GARDEN,
    { width: 1000, height: 600 },
    stashes,
  );
  fireEvent.wheel(canvasOf(view), { deltaX: 0, deltaY: 100, deltaMode: 0 });
  act(() => clock.advance(300));
  const before = cameraOf(view);
  scroll.extent = { width: 600, height: 1800 };
  await act(async () => scroll.resize());
  act(() => clock.advance(300));
  expect([cameraOf(view), writes.length]).toEqual([before, 1]);
});

test("a camera restored on a column still arriving keeps its place as the column grows, and the stash is left as it was", async () => {
  const stored = kept({ across: 0.5, down: 0.8, zoom: 1, width: 1000 });
  const { stashes, writes } = keptIn({ [keyOf(MOSS_GARDEN)]: stored });
  const scroll = fakeScroll();
  scroll.wide = 1000;
  scroll.tall = 600;
  scroll.extent = { width: 600, height: 300 };
  const clock = manualClock(0);
  const beside = { ...SEEN_SEATS.beside, drawn: () => () => {} };
  const ports = {
    ...portsFor(
      {
        data: fixture(),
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
      stashes,
    }),
    seats: { ...SEEN_SEATS, beside },
  };
  const view = drawnWith(TALK, ports);
  scroll.extent = { width: 600, height: 1000 };
  await act(async () => scroll.resize());
  scroll.extent = { width: 600, height: 2000 };
  await act(async () => scroll.resize());
  act(() => clock.advance(1000));
  expect([
    sharesOf(view, { width: 1000, height: 600 }),
    percentOf(view),
    writes,
  ]).toEqual([
    {
      across: 0.5,
      down: 0.8,
      shown: Math.round((1000 / COLUMN_PX) * 1000) / 1000,
    },
    "100 %",
    [],
  ]);
});

test("a stop the keys reach below the open part, as the next one that needs you, is brought into it by the camera, and a stop a press focuses stays where it is", () => {
  const { view, scroll } = drawnOf(
    1000,
    fixture(),
    'root = Stack("stack", [Conversation("Talk", [Plot("t-moss", [])])])',
  );
  scroll.extent = { width: 720, height: 2000 };
  scroll.boxOf = (element) =>
    element.hasAttribute("data-stop")
      ? { x: 0, y: 1500, width: 720, height: 80 }
      : { x: 0, y: 0, width: 0, height: 0 };
  act(() => scroll.resize());
  const stop = canvasOf(view).querySelector<HTMLElement>("[data-stop]")!;
  const before = cameraOf(view);
  fireEvent.pointerDown(stop, {
    pointerId: 1,
    button: 0,
    clientX: 100,
    clientY: 100,
    pointerType: "mouse",
  });
  act(() => stop.focus());
  const pressed = cameraOf(view);
  fireEvent.pointerUp(stop, {
    pointerId: 1,
    clientX: 100,
    clientY: 100,
    pointerType: "mouse",
  });
  act(() => stop.blur());
  act(() => stop.focus());
  const reached = cameraOf(view);
  expect([pressed, reached.y < before.y, reached.y + 1500 + 80 <= 600]).toEqual(
    [before, true, true],
  );
});

test("a question board stops at the measured zoom controls when they move", () => {
  const data = fixture();
  const ask = { ...data.asks[0]!, from: MOSS_GARDEN };
  const { view, scroll } = drawnOf(
    1000,
    { ...data, asks: [ask] },
    'root = Stack("stack", [Conversation("Talk", [Asks("own")])])',
  );
  const clip = view.container.querySelector<HTMLElement>(
    "[data-board-column]",
  )!.parentElement!;
  expect(clip.classList.contains("overflow-clip")).toBe(true);
  for (const y of [546, 510]) {
    scroll.tall = y + 42;
    scroll.boxOf = (element) =>
      element.hasAttribute("data-zoom")
        ? { x: 12, y, width: 170, height: 30 }
        : { x: 0, y: 0, width: 0, height: 0 };
    act(() => scroll.resize());
    expect(clip.style.height).toBe(`${y}px`);
  }
});

const twoQuestions = () => {
  const data = fixture();
  const first = data.asks[0]!;
  const question = questionsOf(first)[0]!;
  const ask = {
    ...first,
    from: MOSS_GARDEN,
    wants: withQuestions(first.wants, [
      question,
      { ...question, question: "And for the free tier?" },
    ]),
  };
  const { view, scroll } = drawnOf(
    1000,
    { ...data, asks: [ask] },
    'root = Stack("stack", [Conversation("Talk", [Asks("own")])])',
  );
  const press = (key: string) =>
    fireEvent.keyDown(document.activeElement!, { key });
  fireEvent.click(canvasOf(view).querySelector("[data-card]")!);
  return { view, scroll, press };
};

test("revealing Answer at 300% keeps the last checked option in sight", () => {
  const { view, scroll, press } = twoQuestions();
  scroll.boxOf = (element) => {
    if (element.dataset.option === "B")
      return { x: 400, y: 200, width: 250, height: 60 };
    if (element.querySelector(':scope > [aria-keyshortcuts~="Enter"]'))
      return { x: 0, y: 320, width: 720, height: 42 };
    return { x: 0, y: 0, width: 0, height: 0 };
  };
  for (let i = 0; i < 4; i++) fireEvent.click(zoomPress(view, "in"));
  expect(cameraOf(view).scale).toBe(3);
  press("a");
  press("ArrowRight");
  const focused = document.activeElement!;
  expect(focused.getAttribute("data-option")).toBe("B");
  expect(cameraOf(view).x + 400 * 3).toBeLessThan(1000);
  press(" ");
  expect(focused.getAttribute("aria-checked")).toBe("true");
  expect(document.activeElement).toBe(focused);
  const { x, y } = cameraOf(view);
  expect(x + 400 * 3).toBeGreaterThanOrEqual(0);
  expect(x + 650 * 3).toBeLessThanOrEqual(1000);
  expect(y + 200 * 3).toBeGreaterThanOrEqual(0);
  expect(y + 260 * 3).toBeLessThanOrEqual(600);
});

test("a growing custom answer and its submit button stay above the zoom bar without taking focus", async () => {
  const { view, scroll, press } = twoQuestions();
  let height = 28;
  scroll.boxOf = (element) => {
    if (element.hasAttribute("data-zoom"))
      return { x: 12, y: 546, width: 170, height: 42 };
    if (element.hasAttribute("data-aside-words"))
      return { x: 0, y: 470, width: 720, height };
    if (element.querySelector(':scope > [aria-keyshortcuts~="Enter"]'))
      return { x: 0, y: 482 + height, width: 720, height: 42 };
    return { x: 0, y: 0, width: 0, height: 0 };
  };
  scroll.tall = 588;
  act(() => scroll.resize());
  press("a");
  press("w");
  const field = document.activeElement as HTMLElement;
  expect(field.dataset.asideWords).toBe("own");
  fireEvent.change(field, { target: { value: "Keep the current limit." } });
  expect(cameraOf(view).y + 482 + height + 42).toBeLessThanOrEqual(546);
  height = 152;
  fireEvent.change(field, {
    target: { value: "Keep the current limit.\n".repeat(7) },
  });
  await act(async () => scroll.resizeWhere((element) => element === field));
  expect(document.activeElement).toBe(field);
  expect(cameraOf(view).y + 470).toBeGreaterThanOrEqual(0);
  expect(cameraOf(view).y + 482 + height + 42).toBeLessThanOrEqual(546);
});

test("an Ask taller than the canvas brings keyboard picks and their fields into view without adding navigation stops", () => {
  const data = fixture();
  const ask = { ...data.asks[0]!, from: MOSS_GARDEN };
  const { view, scroll } = drawnOf(
    1000,
    { ...data, asks: [ask] },
    'root = Stack("stack", [Conversation("Talk", [Asks("own")])])',
  );
  scroll.extent = { width: 720, height: 2000 };
  scroll.boxOf = (element) => {
    if (element.hasAttribute("data-aside-words"))
      return { x: 0, y: 1600, width: 720, height: 40 };
    if (element.hasAttribute("data-aside"))
      return { x: 0, y: 1500, width: 120, height: 32 };
    if (element.hasAttribute("data-option-words"))
      return { x: 0, y: 700, width: 300, height: 40 };
    return { x: 0, y: 0, width: 0, height: 0 };
  };
  act(() => scroll.resize());
  fireEvent.click(canvasOf(view).querySelector("[data-card]")!);
  const press = (key: string, shiftKey = false) =>
    fireEvent.keyDown(document.activeElement!, { key, shiftKey });
  press("B", true);
  expect(cameraOf(view).y + 740).toBeLessThanOrEqual(600);
  press("Escape");
  press("ArrowRight");
  expect(document.activeElement?.getAttribute("data-aside")).toBe("skip");
  expect(document.activeElement?.hasAttribute("data-stop")).toBe(false);
  expect(cameraOf(view).y + 1532).toBeLessThanOrEqual(600);
  press("w");
  expect(document.activeElement?.getAttribute("data-aside-words")).toBe("own");
  expect(cameraOf(view).y + 1640).toBeLessThanOrEqual(600);
});

test("the board description places Comments beside the canvas, leaving the cards and Tendy in their own places", () => {
  const text =
    'root = Stack("stack", [Conversation("Talk", [Title("The beds"), notes])])\nnotes = Comments("left")';
  const { view } = drawnOf(1280, fixture(), text);
  fireEvent.click(view.getByRole("button", { name: "Comment mode (N)" }));
  fireEvent.click(view.getByRole("button", { name: "Comments" }));
  const pane = view.getByRole("complementary", { name: "Board comments" });
  const canvas = canvasOf(view);
  expect(pane.dataset.commentSide).toBe("left");
  expect(pane.parentElement === canvas.parentElement).toBe(true);
  expect(canvas.querySelector("[data-board-column]")!.textContent).toBe(
    "The beds",
  );
  expect(canvas.contains(tendyOf(view))).toBe(true);
  expect(view.container.querySelector("[data-problems]")).toBeNull();
});

test("saved Conversations without a Comments part keep one comments pane and the same pin controls", () => {
  const { view } = drawnAt(1280, fixture());
  fireEvent.click(view.getByRole("button", { name: "Comment mode (N)" }));
  fireEvent.click(view.getByRole("button", { name: "Comments" }));
  expect(
    view.getByRole("complementary", { name: "Board comments" }).dataset
      .commentSide,
  ).toBe("right");
  fireEvent.click(view.getByRole("button", { name: "Hide comment pins" }));
  fireEvent.click(view.getByRole("button", { name: "Close comments" }));
  expect(view.getByRole("button", { name: "Show comment pins" })).toBeTruthy();
});

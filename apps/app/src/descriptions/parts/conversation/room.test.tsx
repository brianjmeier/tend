import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, within } from "@testing-library/react";

import { fixture, FIXTURE_NOW } from "../../../../../../packages/view/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import { GARDEN_IN_VIEW } from "../../live";
import { windowOf } from "../../window";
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
import { boxHeightPx, PHONE_LIGHT } from "../../../../test-support/drawn-style";
import { fakeScroll } from "../../../../test-support/scroll";
import { ZOOM_MAX } from "./camera";

afterEach(cleanup);

const BOARD = [
  'root = Stack("stack", [talk])',
  'talk = Conversation("Talk", [asks, work, plan])',
  'asks = Asks("own")',
  'work = Tendies("Working here")',
  'plan = Card([Title("The order of the projects"), Markdown("1. Mossfield\\n2. Bramblegate")])',
].join("\n");

const TALL_NOTE = 3000;

const drawnOf = (width: number, tall: number, data: Data, board: string) => {
  const scroll = fakeScroll();
  scroll.wide = width;
  scroll.tall = tall;
  scroll.placeOf = (element) =>
    element.hasAttribute("data-board-column")
      ? { width: Number.parseFloat(element.style.width), height: TALL_NOTE }
      : null;
  const beside = { ...SEEN_SEATS.beside, drawn: () => () => {} };
  const ports = {
    ...portsFor(
      { data, now: FIXTURE_NOW, here: MOSS_GARDEN, inView: GARDEN_IN_VIEW },
      recordedPresses(UNSCRIPTED).presses,
      () => {},
    ),
    window: windowOf({ ...windowFactsOn(UNSCRIPTED, []), scroll }),
    seats: { ...SEEN_SEATS, beside },
  };
  const view = drawnWith(board, ports);
  return { view, scroll, redrawn: (next: string) => view.redraw(next, ports) };
};

const drawnOn = (width: number, tall: number) =>
  drawnOf(width, tall, fixture(), BOARD);

const pagedOnMoss = (): Data => {
  const data = fixture();
  const page = data.pages.find((one) => one.tendy === MOSS_GARDEN)!.page;
  const canvas = data.drawn.find((one) => one.view.kind === "page")!;
  return {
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
};

type View = ReturnType<typeof drawnOn>["view"];

const columnOf = (view: View) =>
  view.container.querySelector<HTMLElement>("[data-board-column]")!;

const cameraOf = (view: View) => {
  const [x, y, scale] = (
    columnOf(view).style.transform.match(/-?[\d.]+(e-?\d+)?/g) ?? []
  ).map(Number);
  return {
    x: Math.round(x! * 1000) / 1000,
    y: Math.round(y! * 1000) / 1000,
    scale: Math.round(scale! * 1000) / 1000,
  };
};

const opened = (view: View): void =>
  void fireEvent.click(
    view.container.querySelector<HTMLElement>("[data-tendy-press]")!,
  );

const roomOf = (view: View) => columnOf(view).style.width;

const BUBBLE_AT_1440 = Math.round((1440 - 32) / 3);

const PLAN_BOARD =
  'root = Stack("stack", [Conversation("Talk", [Region("plan")])])';

const ROOM_AT_1440 = 1440 - BUBBLE_AT_1440 - 16;

test("the board's column is as wide as the canvas less 24 px each side, never a fixed 720 px, so the board opens at 100 % on a phone as on a wide screen", () => {
  const wide = drawnOn(1000, 600).view;
  const wideRoom = [roomOf(wide), cameraOf(wide)];
  cleanup();
  const phone = drawnOn(380, 700).view;
  expect([wideRoom, [roomOf(phone), cameraOf(phone)]]).toEqual([
    ["952px", { x: (1000 - 720) / 2, y: 24, scale: 1 }],
    ["332px", { x: 24, y: 24, scale: 1 }],
  ]);
});

test("an open conversation narrows the room by the bubble's width, so nothing on the board is under it, Fit uses that room, and folding it gives the room back", () => {
  const { view } = drawnOn(1440, 900);
  opened(view);
  const open = roomOf(view);
  fireEvent.wheel(view.container.querySelector("[data-conversation]")!, {
    deltaX: 0,
    deltaY: 40,
    deltaMode: 0,
    ctrlKey: true,
    clientX: 300,
    clientY: 300,
  });
  fireEvent.click(
    view.getByRole("button", {
      name: "Fit the widest card across the canvas, from the top",
    }),
  );
  const fitted = cameraOf(view);
  opened(view);
  expect([open, fitted, roomOf(view)]).toEqual([
    `${ROOM_AT_1440 - 48}px`,
    { x: Math.round((ROOM_AT_1440 - 720) / 2), y: 24, scale: 1 },
    "1392px",
  ]);
});

test("with the conversation open, Fit fits a page wider than the room into the room beside the bubble, so no part of it is under the bubble", () => {
  const { view, scroll } = drawnOf(
    1440,
    900,
    pagedOnMoss(),
    'root = Stack("stack", [Conversation("Talk", [Page("canvas")])])',
  );
  scroll.boxOf = (element) =>
    element.hasAttribute("data-drawing-card")
      ? { x: 0, y: 0, width: 1400, height: 600 }
      : { x: 0, y: 0, width: 0, height: 0 };
  opened(view);
  act(() => scroll.resize());
  fireEvent.click(
    view.getByRole("button", {
      name: "Fit the widest card across the canvas, from the top",
    }),
  );
  expect(cameraOf(view)).toEqual({
    x: 24,
    y: 24,
    scale: Math.round(((ROOM_AT_1440 - 48) / 1400) * 1000) / 1000,
  });
});

test("with the conversation open, the canvas opens on a page wider than the room as Fit would show it", () => {
  const { view, scroll } = drawnOf(
    1440,
    900,
    pagedOnMoss(),
    'root = Stack("stack", [Conversation("Talk", [Page("canvas")])])',
  );
  scroll.boxOf = (element) =>
    element.hasAttribute("data-drawing-card")
      ? { x: 0, y: 0, width: 1400, height: 600 }
      : { x: 0, y: 0, width: 0, height: 0 };
  opened(view);
  act(() => scroll.resize());
  const opening = cameraOf(view);
  fireEvent.click(
    view.getByRole("button", {
      name: "Fit the widest card across the canvas, from the top",
    }),
  );
  expect([opening, cameraOf(view)]).toEqual([
    {
      x: 24,
      y: 24,
      scale: Math.round(((ROOM_AT_1440 - 48) / 1400) * 1000) / 1000,
    },
    opening,
  ]);
});

test("a Graph on the board takes its shape from the room Fit uses: across in the whole pane, down in the room beside the open conversation", () => {
  const chain = ["cut", "tests", "review", "page", "demo", "land"];
  const board = [
    'root = Stack("stack", [Conversation("Talk", [work])])',
    `work = Graph("Chain", [${chain.join(", ")}], [${chain
      .slice(1)
      .map((id, at) => `["${chain[at]}", "${id}", ""]`)
      .join(", ")}])`,
    ...chain.map((id) => `${id} = ["${id}", "${id}", "", "", "", ""]`),
  ].join("\n");
  const { view, scroll } = drawnOf(1024, 700, fixture(), board);
  const placed = scroll.placeOf;
  scroll.placeOf = (element) =>
    element.hasAttribute("data-node")
      ? { width: 150, height: 48 }
      : placed(element);
  act(() => scroll.resize());
  const shapeOf = () =>
    view.container
      .querySelector("[data-graph-room]")!
      .getAttribute("data-direction");
  const folded = shapeOf();
  opened(view);
  expect([folded, shapeOf()]).toEqual(["across", "down"]);
});

test("on a phone the open conversation is a sheet below, so the room keeps the whole width", () => {
  const { view } = drawnOn(380, 700);
  opened(view);
  expect(roomOf(view)).toBe("332px");
});

test("on a phone every press inside the board is drawn at least 40 px tall, since the board opens at 100 %", () => {
  const { view } = drawnOn(390, 800);
  const presses = within(columnOf(view))
    .getAllByRole("button")
    .filter((press) => press.getAttribute("tabindex") !== "-1");
  const drawn = presses.map((press) => [
    press.textContent,
    boxHeightPx(press, PHONE_LIGHT) * cameraOf(view).scale >= 40,
  ]);
  expect([presses.length > 0, drawn.filter(([, tall]) => !tall)]).toEqual([
    true,
    [],
  ]);
});

test("with a note taller than the view the camera settles: after two frames nothing on the canvas changes, with the conversation open and closed, at 390, 1120 and 1440", async () => {
  const settles = async (width: number, talk: "open" | "closed") => {
    const { view, scroll } = drawnOn(width, 800);
    if (talk === "open") opened(view);
    await act(async () => scroll.resize());
    await act(async () => scroll.resize());
    const changes: string[] = [];
    const watching = new MutationObserver((records) =>
      records.forEach((record) =>
        changes.push(`${record.type} ${record.attributeName ?? ""}`),
      ),
    );
    watching.observe(view.container.querySelector("[data-conversation]")!, {
      attributes: true,
      childList: true,
      subtree: true,
    });
    await act(async () => scroll.resize());
    await act(async () => scroll.resize());
    watching.disconnect();
    const camera = cameraOf(view);
    cleanup();
    return [width, talk, camera.scale, changes];
  };
  const seen = [];
  for (const width of [390, 1120, 1440])
    for (const talk of ["closed", "open"] as const)
      seen.push(await settles(width, talk));
  expect(seen).toEqual(
    [390, 1120, 1440].flatMap((width) => [
      [width, "closed", 1, []],
      [width, "open", 1, []],
    ]),
  );
});

test("a card wider than the column spreads evenly to both sides of it, and Fit centres it all in the room beside the conversation and again once that folds", async () => {
  const data = pagedOnMoss();
  const { view, scroll } = drawnOf(
    1440,
    900,
    data,
    'root = Stack("stack", [Conversation("Talk", [Page("canvas")])])',
  );
  const card = view.container.querySelector<HTMLElement>("[data-card-key]")!;
  scroll.boxOf = (element) =>
    element === card || element.hasAttribute("data-wide")
      ? {
          x: Number.parseFloat(card.style.left) || 0,
          y: 0,
          width: 1120,
          height: 600,
        }
      : { x: 0, y: 0, width: 0, height: 0 };
  await act(async () => scroll.resize());
  opened(view);
  fireEvent.wheel(view.container.querySelector("[data-conversation]")!, {
    deltaX: 300,
    deltaY: 40,
    deltaMode: 0,
  });
  fireEvent.click(view.getByRole("button", { name: /^Fit / }));
  const beside = middleOf(view);
  opened(view);
  expect([card.style.left, beside, middleOf(view)]).toEqual([
    "-200px",
    Math.round(ROOM_AT_1440 / 2),
    1440 / 2,
  ]);
});

const middleOf = (view: View): number => {
  const { x, scale } = cameraOf(view);
  return Math.round(x + 360 * scale);
};

test("a board scrolled down stays centred as the conversation opens and folds, at the same place in it, and one panned sideways stays where it was", () => {
  const seen = [0, 300].map((sideways) => {
    const { view } = drawnOn(1440, 900);
    fireEvent.wheel(view.container.querySelector("[data-conversation]")!, {
      deltaX: sideways,
      deltaY: 200,
      deltaMode: 0,
    });
    const folded = [middleOf(view), cameraOf(view).y];
    opened(view);
    const open = [middleOf(view), cameraOf(view).y];
    opened(view);
    const again = [middleOf(view), cameraOf(view).y];
    cleanup();
    return [folded, open, again];
  });
  const beside = Math.round((ROOM_AT_1440 - 720) / 2) + 360;
  expect(seen).toEqual([
    [
      [720, -176],
      [beside, -176],
      [720, -176],
    ],
    [
      [420, -176],
      [420, -176],
      [420, -176],
    ],
  ]);
});

test("cards arriving above a wide one, and the wide one leaving, never move the board sideways", async () => {
  const noted = (notes: number, wide: boolean) => {
    const names = Array.from({ length: notes }, (_, at) => `note${at + 1}`);
    const drawn = [...names, ...(wide ? ["waits"] : []), "work"];
    return [
      'root = Stack("stack", [talk])',
      `talk = Conversation("Talk", [${drawn.join(", ")}])`,
      ...names.map((name) => `${name} = Card([Title("${name}")])`),
      ...(wide
        ? [
            'waits = Card([Title("Who waits"), Table("Beds", ["Name"], [["Daisy"]], false)])',
          ]
        : []),
      'work = Tendies("Working here")',
    ].join("\n");
  };
  const { view, scroll, redrawn } = drawnOf(
    1440,
    900,
    fixture(),
    noted(0, true),
  );
  scroll.boxOf = (element) => {
    const card = element.closest<HTMLElement>("[data-card]");
    if (card === null) return { x: 0, y: 0, width: 0, height: 0 };
    const all = [...columnOf(view).querySelectorAll("[data-card-key]")];
    return {
      x: Number.parseFloat(card.style.left) || 0,
      y: all.indexOf(card) * 212,
      width: card.dataset.card === "Who waits" ? 1120 : 720,
      height: 200,
    };
  };
  await act(async () => scroll.resize());
  const seen = [middleOf(view)];
  for (const [notes, wide] of [
    [1, true],
    [0, true],
    [2, true],
    [0, false],
  ] as const) {
    redrawn(noted(notes, wide));
    await act(async () => scroll.resize());
    seen.push(middleOf(view));
  }
  expect(seen).toEqual([720, 720, 720, 720, 720]);
});

const standingAt = (
  { view, scroll }: ReturnType<typeof drawnOn>,
  wide: { width: number },
) => {
  const at = { top: 0 };
  scroll.boxOf = (element) => {
    if (element.hasAttribute("data-conversation"))
      return { x: 0, y: at.top, width: scroll.wide, height: 900 };
    const card = element.closest<HTMLElement>("[data-card-key]");
    return card?.dataset.card === "Working here"
      ? {
          x: Number.parseFloat(card.style.left) || 0,
          y: 0,
          width: wide.width,
          height: 600,
        }
      : { x: 0, y: 0, width: 0, height: 0 };
  };
  const ground = view.container.querySelector("[data-conversation]")!;
  const scrolled = (deltaY: number) =>
    void fireEvent.wheel(ground, { deltaX: 0, deltaY, deltaMode: 0 });
  return { at, scrolled };
};

test("a board scrolled between many openings of the conversation is still in the middle", () => {
  const { view } = drawnOn(1440, 900);
  const ground = view.container.querySelector("[data-conversation]")!;
  for (let turn = 0; turn < 40; turn += 1) {
    fireEvent.wheel(ground, { deltaX: 0, deltaY: 2, deltaMode: 0 });
    opened(view);
  }
  expect(middleOf(view)).toBe(720);
});

test("a card already in view and focused leaves the board at its fit, so it fits again beside the conversation", async () => {
  const drawn = drawnOn(1440, 900);
  const { view, scroll } = drawn;
  standingAt(drawn, { width: 1120 });
  await act(async () => scroll.resize());
  fireEvent.click(view.getByRole("button", { name: /^Fit / }));
  act(() =>
    view.container
      .querySelector<HTMLElement>('[data-card="Working here"]')!
      .focus(),
  );
  opened(view);
  expect([middleOf(view), cameraOf(view).scale]).toEqual([
    Math.round(ROOM_AT_1440 / 2),
    Math.round(((ROOM_AT_1440 - 48) / 1120) * 1000) / 1000,
  ]);
});

test("a board scrolled in a narrow window is in the middle once the window is wide, and beside the conversation after that", async () => {
  const drawn = drawnOn(600, 900);
  const { view, scroll } = drawn;
  const { at, scrolled } = standingAt(drawn, { width: 552 });
  await act(async () => scroll.resize());
  scrolled(200);
  at.top = 24;
  scroll.wide = 1440;
  await act(async () => scroll.resize());
  const { y } = cameraOf(view);
  opened(view);
  scroll.placeOf = () => ({ width: 720, height: TALL_NOTE });
  await act(async () => scroll.resize());
  expect([y, middleOf(view)]).toEqual([
    24 - 200 - 24,
    Math.round(ROOM_AT_1440 / 2),
  ]);
});

test("the zoom presses keep a fitted board in the middle of its room, with the conversation open or folded", () => {
  const seen = [false, true].map((open) => {
    const { view } = drawnOn(1440, 900);
    if (open) opened(view);
    fireEvent.click(view.getByRole("button", { name: /^Fit / }));
    const middles = [
      "Zoom out to 75 %",
      "Zoom out to 67 %",
      "Back to 100 %",
    ].map((name) => {
      fireEvent.click(view.getByRole("button", { name }));
      return middleOf(view);
    });
    cleanup();
    return middles;
  });
  const beside = Math.round((ROOM_AT_1440 - 720) / 2) + 360;
  expect(seen).toEqual([
    [720, 720, 720],
    [beside, beside, beside],
  ]);
});

test("a board at its fit fits again as its cards widen and narrow", async () => {
  const wide = { width: 720 };
  const drawn = drawnOn(1000, 900);
  const { view, scroll } = drawn;
  standingAt(drawn, wide);
  await act(async () => scroll.resize());
  fireEvent.click(view.getByRole("button", { name: /^Fit / }));
  const seen = [];
  for (const width of [1120, 720]) {
    wide.width = width;
    await act(async () => scroll.resize());
    seen.push([middleOf(view), cameraOf(view).scale]);
  }
  expect(seen).toEqual([
    [500, 0.85],
    [500, 1],
  ]);
});

test("a fitted board is fitted again when the window grows and the garden's head takes another line at once", async () => {
  const drawn = drawnOn(1000, 900);
  const { view, scroll } = drawn;
  const { at } = standingAt(drawn, { width: 1120 });
  await act(async () => scroll.resize());
  fireEvent.click(view.getByRole("button", { name: /^Fit / }));
  at.top = 24;
  scroll.wide = 1440;
  await act(async () => scroll.resize());
  expect([middleOf(view), cameraOf(view).y, cameraOf(view).scale]).toEqual([
    720, 24, 1,
  ]);
});

test("someone reading down a board keeps its size and height when a wide card arrives and the conversation opens, in either order", async () => {
  const wide = { width: 720 };
  const seen = [];
  for (const first of ["card", "conversation"] as const) {
    wide.width = 720;
    const drawn = drawnOn(1440, 900);
    const { view, scroll } = drawn;
    const { scrolled } = standingAt(drawn, wide);
    await act(async () => scroll.resize());
    scrolled(200);
    const arrives = async () => {
      wide.width = 1400;
      await act(async () => scroll.resize());
    };
    if (first === "card") await arrives();
    opened(view);
    if (first === "conversation") await arrives();
    const { y, scale } = cameraOf(view);
    seen.push([middleOf(view), y, scale]);
    cleanup();
  }
  const read = [Math.round(ROOM_AT_1440 / 2), -176, 1];
  expect(seen).toEqual([read, read]);
});

test("a board zoomed out with the zoom press stays in the middle as the window is dragged a pixel at a time, and is back where it was at the width it had", async () => {
  const drawn = drawnOn(1000, 900);
  const { view, scroll } = drawn;
  standingAt(drawn, { width: 720 });
  await act(async () => scroll.resize());
  fireEvent.click(view.getByRole("button", { name: "Zoom out to 75 %" }));
  const before = cameraOf(view);
  const draggedTo = async (width: number) => {
    const by = Math.sign(width - scroll.wide);
    while (scroll.wide !== width) {
      scroll.wide += by;
      await act(async () => scroll.resize());
    }
    return middleOf(view);
  };
  expect([
    await draggedTo(1121),
    await draggedTo(1000),
    cameraOf(view),
  ]).toEqual([561, 500, before]);
});

test("a fitted board is centred again when the sidebar folds, and when the conversation opens after that", async () => {
  const { view, scroll } = drawnOn(1186, 900);
  const at = { left: 254 };
  scroll.boxOf = (element) =>
    element.hasAttribute("data-conversation")
      ? { x: at.left, y: 0, width: scroll.wide, height: 900 }
      : { x: 0, y: 0, width: 0, height: 0 };
  await act(async () => scroll.resize());
  fireEvent.click(view.getByRole("button", { name: /^Fit / }));
  const fitted = middleOf(view);
  at.left = 12;
  scroll.wide = 1440;
  await act(async () => scroll.resize());
  const wider = middleOf(view);
  opened(view);
  expect([fitted, wider, middleOf(view)]).toEqual([
    1186 / 2,
    1440 / 2,
    Math.round((ROOM_AT_1440 - 720) / 2) + 360,
  ]);
});

test("ticket columns standing on the board without a card spread from the column's middle too", () => {
  const spread = columnOf(drawnOn(1440, 900).view)
    .className.split(" ")
    .filter((one) => one.startsWith("wide-columns:"));
  expect(spread).toEqual([
    "wide-columns:max-w-6xl",
    "wide-columns:relative",
    "wide-columns:left-[calc((min(var(--container-reading),100%)-100%)/2)]",
    "wide-columns:w-full",
    "wide-columns:self-center",
  ]);
});

test("a framed card of words keeps the column's edge, and Fit centres the board on all of its width", () => {
  const { view, scroll } = drawnOf(1440, 900, fixture(), PLAN_BOARD);
  const card = view.container.querySelector<HTMLElement>("[data-card-key]")!;
  scroll.boxOf = (element) =>
    element === card
      ? { x: 0, y: 0, width: 746, height: 600 }
      : { x: 0, y: 0, width: 0, height: 0 };
  act(() => scroll.resize());
  expect([card.style.left, cameraOf(view).x]).toEqual(["", (1440 - 746) / 2]);
});

test("a diagram laying its nodes out again keeps the board fitted to the column", () => {
  const board =
    'root = Stack("stack", [Conversation("Talk", [Diagram("Path", "flow", [Node("start", "Start", [], "", "same"), Pin("start", "1", "Start here.", "good")])])])';
  const { view, scroll } = drawnOf(390, 700, fixture(), board);
  expect(view.container.querySelector("[data-diagram-node]")).not.toBeNull();
  expect(view.container.querySelector("[data-diagram-pins]")).not.toBeNull();
  scroll.wide = 400;
  scroll.boxOf = (element) =>
    element.hasAttribute("data-diagram-node")
      ? { x: scroll.wide / 4, y: 80, width: 80, height: 44 }
      : { x: 0, y: 0, width: 0, height: 0 };
  act(() => scroll.resize());
  scroll.wide = 1000;
  act(() => scroll.resize());
  expect(view.container.querySelector("[data-diagram-pins]")).toBeNull();
  expect(cameraOf(view)).toEqual({ x: (1000 - 720) / 2, y: 24, scale: 1 });
});

const drawingAt = (width: number) => {
  const board =
    'root = Stack("stack", [Conversation("Talk", [Diagram("Path", "flow", [Node("start", "Start", [], "", "same")])])])';
  const { view, scroll } = drawnOf(390, 700, fixture(), board);
  const placed = scroll.placeOf;
  scroll.placeOf = (element) => {
    if (element.hasAttribute("data-diagram-room"))
      return { width: 300, height: 0 };
    if (element.querySelector(":scope > * > [data-diagram-node]"))
      return { width, height: 80 };
    return placed(element);
  };
  act(() => scroll.resize());
  const scale = Number(
    view.container.querySelector<HTMLElement>("[data-diagram-room]")!.dataset
      .scale,
  );
  return { view, scale };
};

test("a fitted board drawing offers full size only below three quarters of its natural size", () => {
  const readable = drawingAt(368);
  expect(readable.scale).toBe(0.75);
  expect(
    readable.view.queryByRole("button", { name: "View full size" }),
  ).toBeNull();
  readable.view.unmount();
  const smaller = drawingAt(369);
  expect(smaller.scale).toBeLessThan(0.75);
  expect(
    smaller.view.getByRole("button", { name: "View full size" }),
  ).toBeDefined();
});

test("a dense drawing opens fitted, can be read at full size, and returns to the board", () => {
  const { view, scale } = drawingAt(600);
  expect(cameraOf(view).scale).toBe(1);
  fireEvent.click(view.getByRole("button", { name: "View full size" }));
  expect(cameraOf(view).scale * scale).toBeCloseTo(1);
  fireEvent.click(view.getByRole("button", { name: "Fit to board" }));
  expect(cameraOf(view)).toEqual({ x: 24, y: 24, scale: 1 });
});

test("a drawing wider than the zoom limit can still return to the board", () => {
  const { view, scale } = drawingAt(4_000);
  expect(1 / scale).toBeGreaterThan(ZOOM_MAX);
  fireEvent.click(view.getByRole("button", { name: "Enlarge drawing" }));
  expect(cameraOf(view).scale).toBe(ZOOM_MAX);
  fireEvent.click(view.getByRole("button", { name: "Fit to board" }));
  expect(cameraOf(view)).toEqual({ x: 24, y: 24, scale: 1 });
});

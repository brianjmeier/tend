import { tipSaid } from "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, within } from "@testing-library/react";

import {
  answered,
  fakeClient,
} from "../../../../../../packages/client/src/fake";
import { TendyId } from "../../../../../../packages/protocol/src/index";
import { FIXTURE_NOW, fixture } from "../../../../../../packages/view/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import { GARDEN_IN_VIEW } from "../../live";
import type { Asked, Talking } from "../../seats";
import { windowOf } from "../../window";
import {
  drawnWith,
  portsFor,
  SEEN_SEATS,
  talkShownFor,
  UNSCRIPTED,
  windowFactsOn,
} from "../../../../test-support/descriptions/ports";
import {
  MOSS_GARDEN,
  recordedPresses,
} from "../../../../test-support/descriptions/seen-live";
import { fakeScroll } from "../../../../test-support/scroll";
import { manualClock } from "../../../../../../packages/world/src/fake";
import type { Stashes } from "../../../composer/stash";
import { GATHER_MS } from "../../../transcript/live-words";

afterEach(cleanup);

const BARE = 'root = Stack("stack", [Conversation("Talk", [])])';

type Shown = { readonly asks: Asked; readonly transcript: string };

const LONG_TALK = Array.from(
  { length: 400 },
  (_, at) => `Line ${at} of a conversation far taller than any pane.`,
);

const NOTHING_WAITS = (): Data => {
  const data = fixture();
  return { ...data, asks: [], waiting: [], tendies: data.tendies };
};

const FERN_GARDEN = TendyId.spelled("t-fern");

const keptIn = (entries: Readonly<Record<string, string>>) => {
  const kept = new Map(Object.entries(entries));
  const writes: (readonly [string, unknown])[] = [];
  const stashes: Stashes = (key) => ({
    read: () => kept.get(key) ?? null,
    write: (text) =>
      void (kept.set(key, text), writes.push([key, JSON.parse(text)])),
  });
  return { stashes, writes };
};

const drawnKept = (
  width: number,
  tall: number,
  data: Data,
  stashes: Stashes,
  here: TendyId,
  call = UNSCRIPTED,
) => {
  const scroll = fakeScroll();
  scroll.wide = width;
  scroll.tall = tall;
  const clock = manualClock(0);
  const talks = new Map<TendyId, Talking>();
  const beside = {
    ...SEEN_SEATS.beside,
    talk: (tendy: TendyId, shown: Asked | Shown) => (
      <div
        role="log"
        data-asked={typeof shown === "string" ? shown : shown.asks}
        data-transcript={typeof shown === "string" ? "shown" : shown.transcript}
      >
        {talkShownFor(tendy)}
        {LONG_TALK.map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
    ),
    drawn: (tendy: TendyId, talking: Talking) => {
      talks.set(tendy, talking);
      return () => {
        if (talks.get(tendy) === talking) talks.delete(tendy);
      };
    },
  };
  const ports = {
    ...portsFor(
      { data, now: FIXTURE_NOW, here, inView: GARDEN_IN_VIEW },
      recordedPresses(call).presses,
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
  const view = drawnWith(BARE, ports);
  return { view, scroll, talks, clock };
};

const FOLDED = JSON.stringify({ open: false, width: 1 / 3, height: 1 });

const keptFolded = () =>
  keptIn({ "tend.bubble.t-moss": FOLDED, "tend.bubble.t-fern": FOLDED });

const drawnAt = (width: number, tall: number, data: Data) =>
  drawnKept(width, tall, data, keptFolded().stashes, MOSS_GARDEN);

type View = ReturnType<typeof drawnAt>["view"];

const tendyOf = (view: View) =>
  view.container.querySelector<HTMLButtonElement>("[data-tendy-press]")!;

const bubbleOf = (view: View) =>
  view.container.querySelector<HTMLElement>("[data-bubble]");

const sizeOf = (view: View) => [
  bubbleOf(view)!.style.width,
  bubbleOf(view)!.style.height,
];

const step = (view: View) =>
  fireEvent.click(
    view.getByRole("button", { name: /^Make it (bigger|smaller)$/ }),
  );

test("folded, only the garden's Tendy stands in the corner: its picture, as a press that says the whole action and its key", () => {
  const { view } = drawnAt(1000, 600, NOTHING_WAITS());
  const tendy = tendyOf(view);
  expect([
    tendy.getAttribute("aria-label"),
    tendy.getAttribute("aria-expanded"),
    tendy.querySelector("[data-sprite]") !== null,
    bubbleOf(view) === null,
    view.container.querySelector("[data-waits-dot]") === null,
  ]).toEqual(["Say something to Moss", "false", true, true, true]);
});

test("the Tendy press is its picture alone without a circle, open or folded: no visible words, its name says the action", () => {
  const { view } = drawnAt(1000, 600, NOTHING_WAITS());
  const seen = () => [
    tendyOf(view).textContent,
    tendyOf(view).classList.contains("rounded-full"),
    tendyOf(view).getAttribute("aria-label"),
  ];
  const folded = seen();
  fireEvent.click(tendyOf(view));
  expect([folded, seen()]).toEqual([
    ["", false, "Say something to Moss"],
    ["", false, "Fold Moss's bubble"],
  ]);
});

test("the open header leaves the character on its corner button and keeps the name and controls", () => {
  const { view } = drawnAt(1000, 600, NOTHING_WAITS());
  fireEvent.click(tendyOf(view));
  const head = bubbleOf(view)!.firstElementChild as HTMLElement;
  expect(head.querySelector("[data-sprite]")).toBeNull();
  expect(tendyOf(view).querySelector("[data-sprite]")).not.toBeNull();
  expect(head.querySelector("[data-bubble-name]")?.textContent).toBe("Moss");
  expect(head.querySelectorAll("button")).toHaveLength(2);
});

test("moving from resize to fold in one chat shares the first hover delay", async () => {
  const { view, clock } = drawnAt(1000, 600, NOTHING_WAITS());
  fireEvent.click(tendyOf(view));
  const header = within(bubbleOf(view)!);
  const resize = header.getByRole("button", { name: /^Make it / });
  const fold = header.getByRole("button", { name: "Fold Moss's bubble" });
  const hover = (button: HTMLElement) => {
    fireEvent.pointerEnter(button, { pointerType: "mouse" });
    fireEvent.mouseEnter(button);
  };
  hover(resize);
  await act(async () => clock.advance(399));
  expect(view.queryByRole("tooltip")).toBeNull();
  await act(async () => clock.advance(1));
  expect((await view.findByRole("tooltip")).textContent).toContain("Make it");
  fireEvent.mouseLeave(resize);
  fireEvent.pointerLeave(resize, { pointerType: "mouse" });
  hover(fold);
  expect((await view.findByRole("tooltip")).textContent).toContain("Fold Moss");
});

test("the update's reference opens independently of the bubble and its disclosure", async () => {
  const data = NOTHING_WAITS();
  const line = "Finished (#12)";
  const tendies = data.tendies.map((one) =>
    one.id === MOSS_GARDEN
      ? {
          ...one,
          standing: {
            kind: "set" as const,
            line,
            at: "2026-11-11T11:27:00.000Z",
          },
        }
      : one,
  );
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "words.find": ({ texts }) =>
        answered({
          found: texts.some((text) => text.includes("#12"))
            ? [
                {
                  said: "#12",
                  chip: { words: "merged", tone: "ok" },
                  card: 'root = Stack("stack", [Text("Merged change")])',
                  url: null,
                },
              ]
            : [],
          plain: [],
        }),
      "words.open": () => answered({ kind: "original" }),
    },
  });
  const { view, clock } = drawnKept(
    1000,
    600,
    { ...data, tendies },
    keptFolded().stashes,
    MOSS_GARDEN,
    client.call,
  );
  fireEvent.click(tendyOf(view));
  await act(async () => clock.advance(GATHER_MS));
  const header = bubbleOf(view)!.firstElementChild as HTMLElement;
  const chip = header.querySelector<HTMLElement>('[data-live-word="#12"]');
  expect(chip).not.toBeNull();
  expect(header.querySelector("button button")).toBeNull();
  const toggle = within(header).getByRole("button", { name: "Moss's update" });
  const size = sizeOf(view);
  await act(async () => {
    fireEvent.click(chip!);
  });
  expect([
    toggle.getAttribute("aria-expanded"),
    sizeOf(view),
    tendyOf(view).getAttribute("aria-expanded"),
  ]).toEqual(["false", size, "true"]);
  fireEvent.click(toggle);
  expect(toggle.getAttribute("aria-expanded")).toBe("true");
  expect(header.querySelector("[data-stands]")?.textContent).toContain(
    "3m ago",
  );
  expect(header.querySelector("[data-state-words]")?.textContent).toContain(
    "Working",
  );
});

test("the Tendy's words show as a tooltip when it takes the keyboard's focus", async () => {
  const { view } = drawnAt(1000, 600, NOTHING_WAITS());
  fireEvent.focus(tendyOf(view));
  expect(tipSaid(await view.findByRole("tooltip"))).toEqual([
    "Say something to Moss",
    "H",
  ]);
});

test("something in the garden waiting on the person puts the one dot on its Tendy", () => {
  const { view } = drawnAt(1000, 600, fixture());
  expect(tendyOf(view).querySelector("[data-waits-dot]")?.className).toContain(
    "bg-waits",
  );
});

test("pressing the Tendy opens its bubble: where it stands first, then the conversation; pressing it again folds it", () => {
  const { view } = drawnAt(1000, 600, NOTHING_WAITS());
  fireEvent.click(tendyOf(view));
  const bubble = bubbleOf(view)!;
  expect([
    tendyOf(view).getAttribute("aria-label"),
    tendyOf(view).getAttribute("aria-expanded"),
    bubble.firstElementChild!.querySelector("[data-standing]") !== null,
    bubble.textContent!.includes("Talk with t-moss"),
  ]).toEqual(["Fold Moss's bubble", "true", true, true]);
  fireEvent.click(tendyOf(view));
  expect([
    bubbleOf(view) === null,
    tendyOf(view).getAttribute("aria-label"),
  ]).toEqual([true, "Say something to Moss"]);
});

test("the composer header has a name and status without a second character at every size", () => {
  const headOf = (width: number, tall: number) => {
    const { view } = drawnAt(width, tall, NOTHING_WAITS());
    fireEvent.click(tendyOf(view));
    const head = bubbleOf(view)!.firstElementChild as HTMLElement;
    const name = head.querySelector("[data-bubble-name]");
    const seen = [
      head.querySelector("[data-sprite]") !== null,
      name?.textContent,
      name?.nextElementSibling?.matches("[data-standing]"),
    ];
    cleanup();
    return seen;
  };
  expect([headOf(1000, 600), headOf(380, 820)]).toEqual([
    [false, "Moss", true],
    [false, "Moss", true],
  ]);
});

const RESTING = (): Data => {
  const data = NOTHING_WAITS();
  return {
    ...data,
    tendies: data.tendies.map((one) =>
      one.id === MOSS_GARDEN
        ? { ...one, state: { kind: "idle" as const } }
        : one,
    ),
  };
};

test("while Moss's run is live Esc stops the run, so the open Tendy's tooltip and name say Fold Moss's bubble with no key", async () => {
  const { view } = drawnAt(1000, 600, NOTHING_WAITS());
  fireEvent.click(tendyOf(view));
  fireEvent.focus(tendyOf(view));
  expect([
    tendyOf(view).getAttribute("aria-label"),
    tipSaid(await view.findByRole("tooltip")),
  ]).toEqual(["Fold Moss's bubble", ["Fold Moss's bubble", null]]);
});

test("with no run live Esc folds the bubble, so the open Tendy's tooltip shows Esc as a key after its words, and its name stays the plain action", async () => {
  const { view } = drawnAt(1000, 600, RESTING());
  fireEvent.click(tendyOf(view));
  fireEvent.focus(tendyOf(view));
  expect([
    tendyOf(view).getAttribute("aria-label"),
    tipSaid(await view.findByRole("tooltip")),
  ]).toEqual(["Fold Moss's bubble", ["Fold Moss's bubble", "Esc"]]);
});

test("the bubble first opens at reading size, the whole height of its room and a third of its width, never narrower than the composer", () => {
  const opened = [1000, 1600].map((width) => {
    const { view } = drawnAt(width, 600, NOTHING_WAITS());
    fireEvent.click(tendyOf(view));
    const size = sizeOf(view);
    cleanup();
    return size;
  });
  expect(opened).toEqual([
    ["400px", "512px"],
    ["523px", "512px"],
  ]);
});

test("from reading size the step press goes to wide and tall and the whole pane, says Make it smaller there, and then brings back the composer alone, the last exchange and reading size", () => {
  const { view } = drawnAt(1000, 600, NOTHING_WAITS());
  fireEvent.click(tendyOf(view));
  const seen: string[][] = [];
  const words: string[] = [];
  [1, 2, 3, 4, 5].forEach(() => {
    words.push(
      view
        .getByRole("button", { name: /^Make it (bigger|smaller)$/ })
        .getAttribute("aria-label")!,
    );
    step(view);
    seen.push(sizeOf(view));
  });
  expect([words, seen]).toEqual([
    [
      "Make it bigger",
      "Make it bigger",
      "Make it smaller",
      "Make it bigger",
      "Make it bigger",
    ],
    [
      ["645px", "512px"],
      ["968px", "512px"],
      ["400px", ""],
      ["400px", "256px"],
      ["400px", "512px"],
    ],
  ]);
});

const HEAD_AND_COMPOSER = 150;

const measuredBubble = (scroll: ReturnType<typeof drawnAt>["scroll"]): void => {
  const shownHeight = (element: HTMLElement): number =>
    element.style.height === ""
      ? HEAD_AND_COMPOSER
      : Number.parseFloat(element.style.height);
  scroll.sizeOf = (element) => {
    const bubble = element.closest<HTMLElement>("[data-bubble]");
    if (bubble === null) return null;
    if (element === bubble)
      return {
        width: Number.parseFloat(bubble.style.width),
        height: shownHeight(bubble),
      };
    return element.getAttribute("role") === "log"
      ? {
          width: Number.parseFloat(bubble.style.width),
          height: shownHeight(bubble) - HEAD_AND_COMPOSER,
        }
      : null;
  };
};

test("a drag on the free corner grows the bubble up and to the left by the pointer's travel, the top edge only its height and the left edge only its width", () => {
  const { view, scroll } = drawnAt(1000, 600, NOTHING_WAITS());
  measuredBubble(scroll);
  fireEvent.click(tendyOf(view));
  [1, 2, 3].forEach(() => step(view));
  const drag = (grip: string, by: number) => {
    const handle = view.container.querySelector<HTMLElement>(
      `[data-grip="${grip}"]`,
    )!;
    fireEvent.pointerDown(handle, {
      pointerId: 1,
      button: 0,
      clientX: 500,
      clientY: 500,
    });
    fireEvent.pointerMove(handle, {
      pointerId: 1,
      buttons: 1,
      clientX: 500 - by,
      clientY: 500 - by,
    });
    fireEvent.pointerUp(handle, {
      pointerId: 1,
      clientX: 500 - by,
      clientY: 500 - by,
    });
    return sizeOf(view);
  };
  expect([drag("corner", 100), drag("top", 50), drag("side", 50)]).toEqual([
    ["500px", "250px"],
    ["500px", "300px"],
    ["550px", "300px"],
  ]);
});

test("a grip drag from the composer alone grows from the height it shows, by mouse and by touch, and no drag makes the bubble smaller than its head and composer", () => {
  const { view, scroll } = drawnAt(1000, 600, NOTHING_WAITS());
  measuredBubble(scroll);
  fireEvent.click(tendyOf(view));
  [1, 2, 3].forEach(() => step(view));
  const alone = sizeOf(view);
  const drag = (by: number, pointerType: string) => {
    const handle =
      view.container.querySelector<HTMLElement>('[data-grip="top"]')!;
    fireEvent.pointerDown(handle, {
      pointerId: 1,
      button: 0,
      buttons: 1,
      clientX: 500,
      clientY: 500,
      pointerType,
    });
    fireEvent.pointerMove(handle, {
      pointerId: 1,
      buttons: 1,
      clientX: 500,
      clientY: 500 - by,
      pointerType,
    });
    fireEvent.pointerUp(handle, {
      pointerId: 1,
      clientX: 500,
      clientY: 500 - by,
      pointerType,
    });
    return sizeOf(view);
  };
  const grown = drag(100, "mouse");
  const shrunk = drag(-400, "touch");
  const stepsToAlone = [1, 2, 3, 4, 5].map(() => {
    step(view);
    return sizeOf(view)[1];
  });
  const aloneAgain = sizeOf(view);
  expect([
    alone,
    grown,
    shrunk,
    stepsToAlone.at(-1),
    aloneAgain,
    drag(-40, "touch"),
    drag(100, "touch"),
  ]).toEqual([
    ["400px", ""],
    ["400px", "250px"],
    ["400px", ""],
    "",
    ["400px", ""],
    ["400px", ""],
    ["400px", "250px"],
  ]);
});

test("on a phone the bubble takes the pane's width, opens on the whole screen, and steps to the composer alone and to half the screen, with one grip on its top edge", () => {
  const { view } = drawnAt(388, 700, NOTHING_WAITS());
  fireEvent.click(tendyOf(view));
  const opened = sizeOf(view);
  step(view);
  const alone = sizeOf(view);
  step(view);
  expect([
    opened,
    alone,
    sizeOf(view),
    [...view.container.querySelectorAll("[data-grip]")].map((grip) =>
      grip.getAttribute("data-grip"),
    ),
  ]).toEqual([["356px", "612px"], ["356px", ""], ["356px", "350px"], ["top"]]);
});

const phoneDrag = (view: View) => {
  const forms: (string | undefined)[] = [];
  const formOf = () =>
    bubbleOf(view)!.querySelector<HTMLElement>("[role=log]")?.dataset.asked;
  const at = (clientY: number) => ({
    pointerId: 1,
    clientX: 200,
    clientY,
    pointerType: "touch",
  });
  const grip = () =>
    view.container.querySelector<HTMLElement>('[data-grip="top"]')!;
  return {
    forms,
    down: (y: number) =>
      fireEvent.pointerDown(grip(), { ...at(y), button: 0, buttons: 1 }),
    move: (y: number) => {
      fireEvent.pointerMove(grip(), { ...at(y), buttons: 1 });
      forms.push(formOf());
    },
    up: (y: number) => {
      fireEvent.pointerUp(grip(), at(y));
      return formOf();
    },
  };
};

test("on a phone a drag across the top of the screen follows the finger and changes form once, when the finger lifts", () => {
  const { view, scroll } = drawnAt(388, 700, NOTHING_WAITS());
  measuredBubble(scroll);
  fireEvent.click(tendyOf(view));
  [1, 2].forEach(() => step(view));
  const { forms, down, move, up } = phoneDrag(view);
  const heights: string[] = [];
  down(400);
  [130, 140, 120, 150, 90, 139, 100].forEach((y) => {
    move(y);
    heights.push(sizeOf(view)[1]!);
  });
  expect([forms, heights, up(100)]).toEqual([
    Array(7).fill("left to the garden"),
    ["612px", "610px", "612px", "600px", "612px", "611px", "612px"],
    "shown",
  ]);
});

test("on a phone the full screen keeps its form while it is dragged down, and becomes the card when the finger lifts", () => {
  const { view, scroll } = drawnAt(388, 700, NOTHING_WAITS());
  measuredBubble(scroll);
  fireEvent.click(tendyOf(view));
  const { forms, down, move, up } = phoneDrag(view);
  down(100);
  [180, 101, 240].forEach(move);
  expect([forms, up(240), sizeOf(view)]).toEqual([
    ["shown", "shown", "shown"],
    "left to the garden",
    ["356px", "472px"],
  ]);
});

test("on a phone the board's own controls stay while the bubble is dragged across the top of the screen, and go once it settles there", () => {
  const { view, scroll } = drawnAt(388, 700, NOTHING_WAITS());
  measuredBubble(scroll);
  fireEvent.click(tendyOf(view));
  [1, 2].forEach(() => step(view));
  const controls = () =>
    ["[data-zoom]", "[data-aim-strip]"].map(
      (one) => view.container.querySelector(one) !== null,
    );
  const { down, move, up } = phoneDrag(view);
  down(400);
  const held = [130, 150, 120].map((y) => {
    move(y);
    return controls();
  });
  up(120);
  expect([held, controls()]).toEqual([
    [
      [true, true],
      [true, true],
      [true, true],
    ],
    [false, false],
  ]);
});

test("a phone turned on its side in the middle of a drag, where the bubble has no grip, ends the drag at the size it began with", async () => {
  const { view, scroll } = drawnAt(388, 700, NOTHING_WAITS());
  measuredBubble(scroll);
  fireEvent.click(tendyOf(view));
  const { forms, down, move } = phoneDrag(view);
  down(100);
  move(190);
  const pulled = sizeOf(view);
  scroll.wide = 700;
  scroll.tall = 388;
  await act(async () => scroll.resize());
  expect([
    pulled,
    forms,
    view.container.querySelectorAll("[data-grip]").length,
    sizeOf(view),
  ]).toEqual([["356px", "522px"], ["shown"], 0, ["668px", "300px"]]);
});

test("a finger that slips a few points on the full screen's edge leaves it full", () => {
  const { view, scroll } = drawnAt(388, 700, NOTHING_WAITS());
  measuredBubble(scroll);
  fireEvent.click(tendyOf(view));
  const { down, move, up } = phoneDrag(view);
  down(100);
  move(112);
  expect([up(112), sizeOf(view)]).toEqual(["shown", ["356px", "612px"]]);
});

test("the step press keeps its words while the bubble is dragged", () => {
  const { view, scroll } = drawnAt(388, 700, NOTHING_WAITS());
  measuredBubble(scroll);
  fireEvent.click(tendyOf(view));
  const { down, move, up } = phoneDrag(view);
  const words = () =>
    view
      .getByRole("button", { name: /^Make it (bigger|smaller)$/ })
      .getAttribute("aria-label");
  down(100);
  move(300);
  const held = words();
  up(300);
  expect([held, words()]).toEqual(["Make it smaller", "Make it bigger"]);
});

test("the bubble's size follows the pane, kept as shares of it", async () => {
  const { view, scroll } = drawnAt(1000, 600, NOTHING_WAITS());
  fireEvent.click(tendyOf(view));
  step(view);
  scroll.wide = 1432;
  scroll.tall = 900;
  await act(async () => scroll.resize());
  expect(sizeOf(view)).toEqual(["933px", "812px"]);
});

test("Esc in the bubble folds it and gives the keyboard back to the Tendy", () => {
  const { view } = drawnAt(1000, 600, NOTHING_WAITS());
  fireEvent.click(tendyOf(view));
  fireEvent.keyDown(bubbleOf(view)!, { key: "Escape" });
  expect([
    bubbleOf(view) === null,
    document.activeElement === tendyOf(view),
  ]).toEqual([true, true]);
});

test("the garden's keys reach the bubble: talk opens it, and a fold is offered only while it is open", () => {
  const { view, talks } = drawnAt(1000, 600, NOTHING_WAITS());
  const folded = talks.get(MOSS_GARDEN)!.fold;
  act(() => talks.get(MOSS_GARDEN)!.open());
  const open = bubbleOf(view) !== null;
  const fold = talks.get(MOSS_GARDEN)!.fold;
  act(() => fold!());
  expect([folded, open, bubbleOf(view) === null]).toEqual([null, true, true]);
});

test("with no conversation handed in, as on a page that is not a garden, no Tendy stands in the corner", () => {
  const scroll = fakeScroll();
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
    window: windowOf({ ...windowFactsOn(UNSCRIPTED, []), scroll }),
  };
  const view = drawnWith(BARE, {
    ...ports,
    seats: {
      ...SEEN_SEATS,
      beside: { ...SEEN_SEATS.beside, talk: null, drawn: () => () => {} },
    },
  });
  expect(view.container.querySelector("[data-tendy-press]")).toBeNull();
});

const MOSS_KEY = "tend.bubble.t-moss";

const KEPT_OPEN = { open: true, width: 0.5, height: 0.25 };

test("the bubble opens as this device left it for its garden, read as the garden is drawn", () => {
  const { stashes, writes } = keptIn({ [MOSS_KEY]: JSON.stringify(KEPT_OPEN) });
  const { view } = drawnKept(1000, 600, NOTHING_WAITS(), stashes, MOSS_GARDEN);
  expect([
    sizeOf(view),
    tendyOf(view).getAttribute("aria-expanded"),
    writes,
  ]).toEqual([["484px", "128px"], "true", []]);
});

test("the bubble's size and its fold come back on this device after the garden is drawn again", () => {
  const { stashes } = keptFolded();
  const first = drawnKept(1000, 600, NOTHING_WAITS(), stashes, MOSS_GARDEN);
  fireEvent.click(tendyOf(first.view));
  step(first.view);
  const shown = sizeOf(first.view);
  act(() => first.clock.advance(300));
  cleanup();
  const again = drawnKept(
    1000,
    600,
    NOTHING_WAITS(),
    stashes,
    MOSS_GARDEN,
  ).view;
  expect([sizeOf(again), tendyOf(again).getAttribute("aria-expanded")]).toEqual(
    [shown, "true"],
  );
});

test("two gardens keep two bubbles, each under its own key", () => {
  const { stashes, writes } = keptIn({ [MOSS_KEY]: JSON.stringify(KEPT_OPEN) });
  const fern = drawnKept(1000, 600, NOTHING_WAITS(), stashes, FERN_GARDEN);
  const opened = bubbleOf(fern.view) !== null;
  fireEvent.click(tendyOf(fern.view));
  act(() => fern.clock.advance(300));
  cleanup();
  const moss = drawnKept(1000, 600, NOTHING_WAITS(), stashes, MOSS_GARDEN).view;
  expect([opened, writes.map(([key]) => key), sizeOf(moss)]).toEqual([
    true,
    ["tend.bubble.t-fern"],
    ["484px", "128px"],
  ]);
});

test("a garden whose bubble has nothing kept on this device opens with its chat open at reading size, and writes nothing until the person changes it", () => {
  const { stashes, writes } = keptIn({});
  const { view, clock } = drawnKept(
    1000,
    600,
    NOTHING_WAITS(),
    stashes,
    MOSS_GARDEN,
  );
  act(() => clock.advance(1000));
  expect([
    sizeOf(view),
    tendyOf(view).getAttribute("aria-expanded"),
    writes,
  ]).toEqual([["400px", "512px"], "true", []]);
});

test("a bubble the person folded stays folded when its garden opens again", () => {
  const { stashes } = keptIn({
    [MOSS_KEY]: JSON.stringify({ ...KEPT_OPEN, open: false }),
  });
  const { view } = drawnKept(1000, 600, NOTHING_WAITS(), stashes, MOSS_GARDEN);
  expect([
    bubbleOf(view) === null,
    tendyOf(view).getAttribute("aria-expanded"),
  ]).toEqual([true, "false"]);
});

test("on a phone, where an open bubble would cover the whole board, a garden with nothing kept opens on its board with the bubble folded", () => {
  const { view } = drawnKept(
    390,
    700,
    NOTHING_WAITS(),
    keptIn({}).stashes,
    MOSS_GARDEN,
  );
  expect([
    bubbleOf(view) === null,
    tendyOf(view).getAttribute("aria-expanded"),
  ]).toEqual([true, "false"]);
});

test("broken text in this device's stash reads as nothing kept: the bubble opens at reading size", () => {
  const shown = [
    "{not json",
    JSON.stringify({ open: true, width: 600, height: 0.25 }),
    JSON.stringify([1, 2]),
  ].map((text) => {
    const { view } = drawnKept(
      1600,
      600,
      NOTHING_WAITS(),
      keptIn({ [MOSS_KEY]: text }).stashes,
      MOSS_GARDEN,
    );
    const opened = sizeOf(view);
    cleanup();
    return opened;
  });
  expect(shown).toEqual([
    ["523px", "512px"],
    ["523px", "512px"],
    ["523px", "512px"],
  ]);
});

test("nothing is written while the person changes nothing, nor when the garden closes", () => {
  const { stashes, writes } = keptIn({ [MOSS_KEY]: JSON.stringify(KEPT_OPEN) });
  const { clock } = drawnKept(1000, 600, NOTHING_WAITS(), stashes, MOSS_GARDEN);
  act(() => clock.advance(1000));
  cleanup();
  expect(writes).toEqual([]);
});

test("opening, stepping and folding keep the bubble once, 300 ms after the last change, as shares under its garden's key", () => {
  const { stashes, writes } = keptFolded();
  const { view, clock } = drawnKept(
    1000,
    600,
    NOTHING_WAITS(),
    stashes,
    MOSS_GARDEN,
  );
  fireEvent.click(tendyOf(view));
  step(view);
  fireEvent.click(tendyOf(view));
  act(() => clock.advance(299));
  const early = writes.length;
  act(() => clock.advance(1));
  expect([
    early,
    writes.map(([key]) => key),
    Object.keys(writes[0]![1] as object),
  ]).toEqual([0, [MOSS_KEY], ["open", "width", "height"]]);
});

test("a change not yet kept when the garden closes is kept as it closes", () => {
  const { stashes, writes } = keptFolded();
  const { view } = drawnKept(1000, 600, NOTHING_WAITS(), stashes, MOSS_GARDEN);
  fireEvent.click(tendyOf(view));
  cleanup();
  expect(
    writes.map(([key, value]) => [
      key,
      (value as { readonly open: boolean }).open,
    ]),
  ).toEqual([[MOSS_KEY, true]]);
});

test("a drag shows the size as it goes and is kept once, after the pointer lets go", () => {
  const { stashes, writes } = keptIn({ [MOSS_KEY]: JSON.stringify(KEPT_OPEN) });
  const { view, clock } = drawnKept(
    1000,
    600,
    NOTHING_WAITS(),
    stashes,
    MOSS_GARDEN,
  );
  const handle = view.container.querySelector<HTMLElement>(
    '[data-grip="corner"]',
  )!;
  fireEvent.pointerDown(handle, {
    pointerId: 1,
    button: 0,
    buttons: 1,
    clientX: 500,
    clientY: 500,
  });
  fireEvent.pointerMove(handle, {
    pointerId: 1,
    buttons: 1,
    clientX: 450,
    clientY: 450,
  });
  fireEvent.pointerMove(handle, {
    pointerId: 1,
    buttons: 1,
    clientX: 400,
    clientY: 400,
  });
  const shown = sizeOf(view);
  fireEvent.pointerUp(handle, { pointerId: 1, clientX: 400, clientY: 400 });
  act(() => clock.advance(300));
  expect([shown, writes.length]).toEqual([["584px", "228px"], 1]);
});

const grippedAt = () => {
  const { view } = drawnKept(
    1000,
    600,
    NOTHING_WAITS(),
    keptIn({ [MOSS_KEY]: JSON.stringify(KEPT_OPEN) }).stashes,
    MOSS_GARDEN,
  );
  const handle = view.container.querySelector<HTMLElement>(
    '[data-grip="corner"]',
  )!;
  const before = sizeOf(view);
  fireEvent.pointerDown(handle, {
    pointerId: 1,
    button: 0,
    buttons: 1,
    clientX: 500,
    clientY: 500,
  });
  fireEvent.pointerMove(handle, {
    pointerId: 1,
    buttons: 1,
    clientX: 400,
    clientY: 400,
  });
  const moved = sizeOf(view);
  const hovered = () => {
    fireEvent.pointerMove(handle, {
      pointerId: 1,
      buttons: 0,
      clientX: 300,
      clientY: 300,
    });
    return sizeOf(view);
  };
  return { view, handle, before, moved, hovered };
};

test("a grip whose pointer capture is lost lets go: the bubble goes back to its size before the drag, and a later hover does not resize it", () => {
  const { handle, before, moved, hovered } = grippedAt();
  fireEvent.lostPointerCapture(handle, { pointerId: 1 });
  expect([moved === before, hovered()]).toEqual([false, before]);
});

test("a cancelled pointer puts back the size from before the drag", () => {
  const { view, handle, before } = grippedAt();
  fireEvent.pointerCancel(handle, { pointerId: 1 });
  expect(sizeOf(view)).toEqual(before);
});

test("a move with no button held ends the drag and puts back the size from before it", () => {
  const { view, before, hovered } = grippedAt();
  const after = hovered();
  fireEvent.pointerMove(
    view.container.querySelector<HTMLElement>('[data-grip="corner"]')!,
    { pointerId: 1, buttons: 0, clientX: 200, clientY: 200 },
  );
  expect([after, sizeOf(view)]).toEqual([before, before]);
});

test("on a phone the bubble draws the Tendy's asks only at the whole screen; at the composer alone and half the screen they are left to the card on the canvas behind", () => {
  const { view } = drawnAt(388, 700, NOTHING_WAITS());
  const asked = () =>
    view.container
      .querySelector("[data-bubble] [data-asked]")!
      .getAttribute("data-asked");
  fireEvent.click(tendyOf(view));
  const whole = asked();
  step(view);
  const alone = asked();
  step(view);
  expect([whole, alone, asked()]).toEqual([
    "shown",
    "left to the garden",
    "left to the garden",
  ]);
});

test("on a wide pane the bubble draws the Tendy's asks only where it covers the whole canvas, and leaves them to the garden at every smaller size", () => {
  const { view } = drawnAt(1000, 600, NOTHING_WAITS());
  fireEvent.click(tendyOf(view));
  const seen = [1, 2, 3, 4, 5].map(() => {
    step(view);
    return view.container
      .querySelector("[data-bubble] [data-asked]")!
      .getAttribute("data-asked");
  });
  expect(seen).toEqual([
    "left to the garden",
    "shown",
    "left to the garden",
    "left to the garden",
    "left to the garden",
  ]);
});

test("a garden whose Tendy is not in the data, as on a linked machine not heard from, says The garden in view is not here. and draws no Tendy to talk to", () => {
  const data = NOTHING_WAITS();
  const { view } = drawnAt(1000, 600, {
    ...data,
    tendies: data.tendies.filter((one) => one.id !== MOSS_GARDEN),
  });
  expect([
    view.container.querySelector("[data-tendy-corner]")?.textContent,
    view.container.querySelector("[data-tendy-press]"),
  ]).toEqual(["The garden in view is not here.", null]);
});

const stepsSeen = (width: number, tall: number, steps: number) => {
  const { view } = drawnAt(width, tall, NOTHING_WAITS());
  fireEvent.click(tendyOf(view));
  const seen = () => {
    const bubble = bubbleOf(view)!;
    const transcript = bubble.querySelector("[data-transcript]")!;
    // Size containment would collapse the composer-only step to its header.
    expect(
      transcript.parentElement!.classList.contains(
        "touch:[container-type:size]",
      ),
    ).toBe(bubble.style.height !== "");
    return [
      bubble.style.width,
      bubble.style.height,
      bubble.style.maxHeight,
      transcript.getAttribute("data-transcript"),
      bubble.className.split(" ").includes("min-h-min"),
    ];
  };
  const first = seen();
  return [
    first,
    ...Array.from({ length: steps }, () => {
      step(view);
      return seen();
    }),
  ];
};

test("at 1440 by 900, with a conversation far taller than the pane, every step press changes the bubble's size, it is never taller than its kept size or the room above the Tendy, and the composer alone draws no transcript", () => {
  const seen = stepsSeen(1440, 900, 5);
  expect([
    seen,
    new Set(seen.map((one) => `${one[0]} ${one[1]}`)).size,
  ]).toEqual([
    [
      ["469px", "812px", "812px", "shown", false],
      ["939px", "812px", "812px", "shown", false],
      ["1408px", "812px", "812px", "shown", false],
      ["400px", "", "812px", "hidden", false],
      ["400px", "325px", "812px", "shown", false],
      ["469px", "812px", "812px", "shown", false],
    ],
    5,
  ]);
});

test("at 380 by 820, with a conversation far taller than the screen, every step press changes the bubble's size, it is never taller than the room above the Tendy, and the composer alone draws no transcript", () => {
  const seen = stepsSeen(380, 820, 3);
  expect([
    seen,
    new Set(seen.map((one) => `${one[0]} ${one[1]}`)).size,
  ]).toEqual([
    [
      ["348px", "732px", "732px", "shown", false],
      ["348px", "", "732px", "hidden", false],
      ["348px", "410px", "732px", "shown", false],
      ["348px", "732px", "732px", "shown", false],
    ],
    3,
  ]);
});

test("the bubble's head holds two glyph presses, the step and a fold, each named by its plain action, with Esc's key in the fold's tip where Esc folds; the fold folds and gives the keyboard to the Tendy", async () => {
  const presses = (data: Data) => {
    const { view } = drawnAt(1000, 600, data);
    fireEvent.click(tendyOf(view));
    const head = bubbleOf(view)!.firstElementChild as HTMLElement;
    const seen = [...head.querySelectorAll("button")].map((one) => [
      one.getAttribute("aria-label"),
      one.querySelector("svg")?.getAttribute("data-glyph"),
      one.textContent,
    ]);
    return { view, head, seen };
  };
  const working = presses(NOTHING_WAITS()).seen;
  cleanup();
  const { view, head, seen } = presses(RESTING());
  const fold = within(head).getByRole("button", { name: "Fold Moss's bubble" });
  fireEvent.focus(fold);
  const tip = tipSaid(await view.findByRole("tooltip"));
  fireEvent.click(fold);
  expect([
    working,
    seen,
    tip,
    bubbleOf(view) === null,
    document.activeElement === tendyOf(view),
  ]).toEqual([
    [
      ["Make it bigger", "grow", ""],
      ["Fold Moss's bubble", "fold", ""],
    ],
    [
      ["Make it bigger", "grow", ""],
      ["Fold Moss's bubble", "fold", ""],
    ],
    ["Fold Moss's bubble", "Esc"],
    true,
    true,
  ]);
});

test("a grab bar stands at the top centre of the bubble and drags its height, and its own touch capture passing to the grip does not end the drag", () => {
  const { view } = drawnKept(
    1000,
    600,
    NOTHING_WAITS(),
    keptIn({ [MOSS_KEY]: JSON.stringify(KEPT_OPEN) }).stashes,
    MOSS_GARDEN,
  );
  const bar = view.container.querySelector<HTMLElement>(
    "[data-bubble] [data-grab-bar]",
  )!;
  fireEvent.pointerDown(bar, {
    pointerId: 1,
    button: 0,
    buttons: 1,
    clientX: 500,
    clientY: 500,
    pointerType: "touch",
  });
  fireEvent.pointerMove(bar, {
    pointerId: 1,
    buttons: 1,
    clientX: 500,
    clientY: 480,
    pointerType: "touch",
  });
  fireEvent.lostPointerCapture(bar, { pointerId: 1, pointerType: "touch" });
  const grip = bar.closest<HTMLElement>("[data-grip]")!;
  fireEvent.pointerMove(grip, {
    pointerId: 1,
    buttons: 1,
    clientX: 500,
    clientY: 400,
    pointerType: "touch",
  });
  fireEvent.pointerUp(grip, {
    pointerId: 1,
    clientX: 500,
    clientY: 400,
    pointerType: "touch",
  });
  expect([
    grip.getAttribute("data-grip"),
    bar.getAttribute("aria-hidden"),
    sizeOf(view),
  ]).toEqual(["top", "true", ["484px", "228px"]]);
});

test("a grip's pointer down keeps the pointer for the drag, so the page behind the bubble selects nothing", () => {
  const { view } = drawnKept(
    1000,
    600,
    NOTHING_WAITS(),
    keptIn({ [MOSS_KEY]: JSON.stringify(KEPT_OPEN) }).stashes,
    MOSS_GARDEN,
  );
  const grips = [
    ...view.container.querySelectorAll<HTMLElement>(
      "[data-bubble] [data-grip]",
    ),
  ];
  expect(
    grips.map((grip) => [
      grip.getAttribute("data-grip"),
      fireEvent.pointerDown(grip, {
        pointerId: 1,
        button: 0,
        buttons: 1,
        clientX: 500,
        clientY: 500,
      }),
    ]),
  ).toEqual([
    ["corner", false],
    ["top", false],
    ["side", false],
  ]);
});

test("on a phone the half step is half the room under the head strip: on an 820 px canvas the bubble is 410 px tall", () => {
  const { view } = drawnAt(380, 820, NOTHING_WAITS());
  fireEvent.click(tendyOf(view));
  step(view);
  step(view);
  expect(sizeOf(view)).toEqual(["348px", "410px"]);
});

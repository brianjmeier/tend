import { tipSaid } from "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  waitFor,
  within,
} from "@testing-library/react";
import { useState } from "react";

import { answered, fakeClient } from "../../../../packages/client/src/fake";
import {
  PageId,
  RegionId,
  TendyId,
  ThreadId,
  withProposal,
  type Thread,
} from "../../../../packages/protocol/src/index";
import {
  CATALOGUE,
  FIXTURE_NOW,
  fixture,
  fixtureBodies,
} from "../../../../packages/view/src/fake";
import type { Data } from "../../../../packages/view/src/index";
import { seqIds } from "../../../../packages/world/src/fake";
import { useDrafting } from "./book";
import { FOCUS_RING } from "../kit/primitives";
import { NOWHERE } from "../shell/tabs";
import { namingIn } from "./naming";
import { Surface } from "../descriptions/description";
import { GARDEN_IN_VIEW } from "../descriptions/live";
import { windowOf } from "../descriptions/window";
import type { Box } from "../transcript/scroll";
import {
  portsFor,
  SEEN_SEATS,
  windowFactsOn,
} from "../../test-support/descriptions/ports";
import { recordedPresses } from "../../test-support/descriptions/seen-live";
import { answersBodies } from "../../test-support/pages";
import { fakeScroll } from "../../test-support/scroll";

import { readsOf } from "../../test-support/comments";

afterEach(cleanup);

const REED = TendyId.spelled("t-reed");

const TALK = 'root = Stack("stack", [Conversation("Talk", [Regions()])])';

const NOTHING: Box = { x: 0, y: 0, width: 0, height: 0 };

const whoOf =
  (data: Data) => (hand: { readonly kind: string; readonly tendy?: TendyId }) =>
    data.tendies.find((one) => one.id === hand.tendy)?.name ?? hand.kind;

const PREVIEW = PageId.spelled("invoice-preview");

const DRAWN_AT = "2026-11-11T11:25:00.000Z";

const SIZES: Readonly<
  Record<string, { readonly width: number; readonly height: number }>
> = {
  "data-card-bar": { width: 80, height: 32 },
  "data-spot-box": { width: 300, height: 200 },
  "data-spot-held": { width: 300, height: 200 },
  "data-composer-at": { width: 320, height: 140 },
};

const drawnAt = (data: Data, at: string): Data => ({
  ...data,
  drawn: data.drawn.map((one) => (one.by === REED ? { ...one, at } : one)),
});

const threadAt = (id: string, x: number, y: number, at: string): Thread => ({
  id: ThreadId.spelled(id),
  tendy: REED,
  from: { kind: "person" },
  about: {
    kind: "page",
    page: PREVIEW,
    on: { kind: "spot", x, y, words: "", heading: "" },
  },
  body: `words of ${id}`,
  at,
  replies: [],
  resolved: null,
});

const withThreads = (threads: readonly Thread[]): Data => ({
  ...drawnAt(fixture(), DRAWN_AT),
  threads,
});

const scaleIn = (element: HTMLElement): number =>
  Number(
    element
      .closest<HTMLElement>("[data-board-column]")
      ?.style.transform.match(/scale\(([\d.e-]+)\)/)?.[1] ?? 1,
  );

const MOUSE_PIN = 24;

const TOUCH_PIN = 44;

const SEEN_PIN = 24;

const mounted = async (
  first: Data,
  boxes: Readonly<Record<string, Box>>,
  pinPx: number,
) => {
  const client = fakeClient({
    live: [],
    reachable: true,
    stream: [],
    script: {
      "comments.send": () => answered({ sent: 1 }),
      "boards.page": answersBodies(fixtureBodies()),
    },
  });
  const scroll = fakeScroll();
  scroll.wide = 1000;
  scroll.tall = 600;
  scroll.extent = { width: 600, height: 900 };
  scroll.boxOf = (element) =>
    boxes[
      ["drawing", "bubble", "card"].find((mark) =>
        element.hasAttribute(`data-${mark}`),
      ) ?? ""
    ] ?? NOTHING;
  const pinLaid = (element: HTMLElement) =>
    pinPx * Number(element.style.getPropertyValue("--pin-grow"));
  scroll.sizeOf = (element) => {
    if (!element.hasAttribute("data-spot-pin"))
      return (
        Object.entries(SIZES).find(([mark]) =>
          element.hasAttribute(mark),
        )?.[1] ?? null
      );
    const shown = pinLaid(element) * scaleIn(element);
    return { width: shown, height: shown };
  };
  const seenLaid = (element: HTMLElement) =>
    SEEN_PIN *
    Number(
      element
        .closest<HTMLElement>("[data-spot-pin]")
        ?.style.getPropertyValue("--pin-grow") ?? 1,
    );
  scroll.placeOf = (element) => {
    if (element.hasAttribute("data-spot-pin"))
      return { width: pinLaid(element), height: pinLaid(element) };
    if (element.hasAttribute("data-pin-seen"))
      return { width: seenLaid(element), height: seenLaid(element) };
    return null;
  };
  const recorded = recordedPresses(client.call);
  const ids = seqIds();
  const given: { set: (data: Data) => void } = { set: () => {} };
  const facts = windowFactsOn(client.call, first.pages);
  function Drawn() {
    const [data, setData] = useState(first);
    given.set = setData;
    const drafting = useDrafting(client.call, ids, data, NOWHERE);
    const window = windowOf({
      ...facts,
      scroll,
      comments: {
        drafting,
        threads: data.threads,
        waiting: [],
        whoOf: whoOf(data),
        naming: namingIn(data),
        now: FIXTURE_NOW,
      },
    });
    return (
      <Surface
        text={TALK}
        ports={{
          ...portsFor(
            { data, now: FIXTURE_NOW, here: REED, inView: GARDEN_IN_VIEW },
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
  await waitFor(() =>
    expect(view.container.querySelector("iframe")).not.toBeNull(),
  );
  const card = view.container.querySelector<HTMLElement>(
    '[data-card="canvas"]',
  )!;
  return {
    view,
    scroll,
    card,
    rerender: (data: Data) => act(() => given.set(data)),
    sent: () =>
      client.calls
        .filter((call) => call.name === "comments.send")
        .map((call) => call.input),
    acts: recorded.seen,
  };
};

type Mounted = Awaited<ReturnType<typeof mounted>>;

const barOf = (shown: Mounted) =>
  shown.view.container.querySelector<HTMLElement>("[data-card-bar]")!;

const layerOf = (shown: Mounted) =>
  shown.view.container.querySelector<HTMLElement>("[data-spot-layer]");

const pinsOf = (shown: Mounted) =>
  [
    ...shown.view.container.querySelectorAll<HTMLElement>("[data-spot-pin]"),
  ].map((pin) => [pin.textContent, pin.style.left, pin.style.top]);

const boxOf = (shown: Mounted) =>
  shown.view.container.querySelector<HTMLElement>("[data-spot-box]");

const commentOn = (shown: Mounted) => {
  fireEvent.click(shown.card);
  fireEvent.click(
    within(barOf(shown)).getByRole("button", {
      name: "Comment on Invoice preview",
    }),
    { detail: 1 },
  );
};

const pressAt = (shown: Mounted, offsetX: number, offsetY: number) =>
  fireEvent.click(layerOf(shown)!, { offsetX, offsetY });

const typed = (where: HTMLElement, words: string) => {
  const box = within(where).getByRole("textbox", { name: "Comment" });
  fireEvent.change(box, { target: { value: words } });
  fireEvent.keyDown(box, { key: "Enter", metaKey: true });
};

test("after Comment, a press on the drawing places pin 1 at that percent, and its draft says the spot's sentence; Send sends the spot", async () => {
  const shown = await mounted(withThreads([]), {}, MOUSE_PIN);
  commentOn(shown);
  pressAt(shown, 150, 450);
  const asked = [
    layerOf(shown),
    pinsOf(shown),
    within(boxOf(shown)!).getByText("On Invoice preview") !== null,
  ];
  typed(boxOf(shown)!, "Make the door blue.");
  fireEvent.click(
    shown.view.container.querySelector<HTMLElement>("[data-spot-pin]")!,
  );
  const draft = boxOf(shown)!.querySelector<HTMLElement>("[data-draft]")!;
  expect([asked, readsOf(draft)]).toEqual([
    [null, [["1", "150px", "450px"]], true],
    "On Invoice preview: Make the door blue.",
  ]);
  fireEvent.click(
    within(
      shown.view.container.querySelector<HTMLElement>("[data-canvas-send]")!,
    ).getByRole("button", { name: "Send" }),
  );
  expect(shown.sent()).toEqual([
    {
      letter: {
        kind: "comments",
        to: REED,
        comments: [
          {
            about: {
              kind: "page",
              page: PREVIEW,
              on: { kind: "spot", x: 25, y: 50, words: "", heading: "" },
            },
            body: "Make the door blue.",
          },
        ],
      },
      key: "id-2",
    },
  ]);
});

test("the draft, then the thread from the data, sit behind that same pin", async () => {
  const shown = await mounted(withThreads([]), {}, MOUSE_PIN);
  commentOn(shown);
  pressAt(shown, 150, 450);
  typed(boxOf(shown)!, "Make the door blue.");
  const drafted = pinsOf(shown);
  fireEvent.click(
    within(
      shown.view.container.querySelector<HTMLElement>("[data-canvas-send]")!,
    ).getByRole("button", { name: "Send" }),
  );
  await waitFor(() =>
    expect(shown.view.container.querySelector("[data-draft]")).toBeNull(),
  );
  shown.rerender(
    withThreads([
      {
        ...threadAt("th-door", 25, 50, "2026-11-11T11:28:00.000Z"),
        body: "Make the door blue.",
      },
    ]),
  );
  const threaded = pinsOf(shown);
  const closed = boxOf(shown) === null;
  fireEvent.click(
    shown.view.container.querySelector<HTMLElement>(
      '[data-spot-pin="25% 50%"]',
    )!,
  );
  expect([
    drafted,
    threaded,
    closed,
    boxOf(shown)!.querySelector("[data-thread]")?.getAttribute("data-thread"),
  ]).toEqual([
    [["1", "150px", "450px"]],
    [["1", "150px", "450px"]],
    true,
    "th-door",
  ]);
});

for (const [how, pinPx] of [
  ["a mouse", MOUSE_PIN],
  ["touch", TOUCH_PIN],
] as const) {
  test(`with ${how}, two pins that would meet step apart by the size of the pin that is seen, numbered in the order they were made`, async () => {
    const shown = await mounted(
      withThreads([
        threadAt("th-low", 50, 80, "2026-11-11T11:26:00.000Z"),
        threadAt("th-a", 25, 50, "2026-11-11T11:27:00.000Z"),
        threadAt("th-b", 26, 50, "2026-11-11T11:28:00.000Z"),
      ]),
      {},
      pinPx,
    );
    expect(pinsOf(shown)).toEqual([
      ["1", "300px", "720px"],
      ["2", "150px", "450px"],
      ["3", `${150 + SEEN_PIN}px`, "450px"],
    ]);
  });
}

test("on touch, a pin tapped beside three that stand close together stands where it was tapped, not pushed aside by their finger room", async () => {
  const shown = await mounted(
    withThreads([
      threadAt("th-a", 25, 50, "2026-11-11T11:28:00.000Z"),
      threadAt("th-b", 29, 50, "2026-11-11T11:28:00.000Z"),
      threadAt("th-c", 33, 50, "2026-11-11T11:28:00.000Z"),
    ]),
    {},
    TOUCH_PIN,
  );
  commentOn(shown);
  pressAt(shown, 222, 450);
  expect(pinsOf(shown)).toEqual([
    ["1", "150px", "450px"],
    ["2", "174px", "450px"],
    ["3", "198px", "450px"],
    ["4", "222px", "450px"],
  ]);
});

test("on touch, a press where two pins' finger room overlaps opens the pin whose middle is nearer", async () => {
  const shown = await mounted(
    withThreads([
      threadAt("th-a", 25, 50, "2026-11-11T11:28:00.000Z"),
      threadAt("th-b", 29, 50, "2026-11-11T11:28:00.000Z"),
    ]),
    {},
    TOUCH_PIN,
  );
  const [first, second] = [
    ...shown.view.container.querySelectorAll<HTMLElement>("[data-spot-pin]"),
  ];
  fireEvent.click(first!, { detail: 1, offsetX: 40, offsetY: 22 });
  const nearSecond = boxOf(shown)
    ?.querySelector("[data-thread]")
    ?.getAttribute("data-thread");
  fireEvent.click(second!, { detail: 1, offsetX: 4, offsetY: 22 });
  expect([
    nearSecond,
    boxOf(shown)?.querySelector("[data-thread]")?.getAttribute("data-thread"),
  ]).toEqual(["th-b", "th-a"]);
});

test("two pins that meet at 50 % step apart there, and come back to their spots at 100 %, spread for the size they are drawn at now", async () => {
  const shown = await mounted(
    withThreads([
      threadAt("th-a", 25, 50, "2026-11-11T11:28:00.000Z"),
      threadAt("th-b", 29, 50, "2026-11-11T11:28:00.000Z"),
    ]),
    {},
    MOUSE_PIN,
  );
  const at100 = pinsOf(shown);
  zoomedTo(shown, 0.5);
  act(() => shown.scroll.resize());
  const at50 = pinsOf(shown);
  zoomedTo(shown, 1);
  act(() => shown.scroll.resize());
  expect([at100, at50, pinsOf(shown)]).toEqual([
    [
      ["1", "150px", "450px"],
      ["2", "174px", "450px"],
    ],
    [
      ["1", "150px", "450px"],
      ["2", "198px", "450px"],
    ],
    [
      ["1", "150px", "450px"],
      ["2", "174px", "450px"],
    ],
  ]);
});

const placeAt = (
  shown: Mounted,
  offsetX: number,
  offsetY: number,
  words: string,
) => {
  fireEvent.click(
    within(barOf(shown)).getByRole("button", {
      name: "Comment on Invoice preview",
    }),
    { detail: 1 },
  );
  pressAt(shown, offsetX, offsetY);
  typed(boxOf(shown)!, words);
};

const numbered = (shown: Mounted) =>
  [...shown.view.container.querySelectorAll<HTMLElement>("[data-spot-pin]")]
    .map((pin) => [pin.textContent, pin.getAttribute("data-spot-pin")])
    .sort();

test("a pin takes its comment's number on the board, as its panel row does: two drafts placed after one was sent are 1 and 2, and become 2 and 3 when the sent one comes back as 1", async () => {
  const shown = await mounted(withThreads([]), {}, MOUSE_PIN);
  fireEvent.click(shown.card);
  placeAt(shown, 150, 450, "First.");
  fireEvent.click(
    within(
      shown.view.container.querySelector<HTMLElement>("[data-canvas-send]")!,
    ).getByRole("button", { name: "Send" }),
  );
  await waitFor(() =>
    expect(shown.view.container.querySelector("[data-draft]")).toBeNull(),
  );
  placeAt(shown, 300, 90, "Second.");
  placeAt(shown, 450, 520, "Third.");
  const placed = numbered(shown);
  shown.rerender(
    withThreads([
      {
        ...threadAt("th-first", 25, 50, "2026-11-11T11:28:00.000Z"),
        body: "First.",
      },
    ]),
  );
  expect([placed, numbered(shown)]).toEqual([
    [
      ["1", "50% 10%"],
      ["2", "75% 57.8%"],
    ],
    [
      ["1", "25% 50%"],
      ["2", "50% 10%"],
      ["3", "75% 57.8%"],
    ],
  ]);
});

test("a dropped pin's number goes to the pin after it, as in the panel's rows; the pin's tooltip names it, and the draft beside the pin does not say its number again", async () => {
  const shown = await mounted(withThreads([]), {}, MOUSE_PIN);
  fireEvent.click(shown.card);
  placeAt(shown, 150, 450, "First.");
  placeAt(shown, 300, 90, "Second.");
  placeAt(shown, 450, 520, "Third.");
  const second = shown.view.container.querySelector<HTMLElement>(
    '[data-spot-pin="50% 10%"]',
  )!;
  const said = [second.getAttribute("aria-label"), boxOf(shown) === null];
  fireEvent.click(second);
  const named = within(boxOf(shown)!).queryAllByText("Comment 2").length;
  fireEvent.click(
    within(boxOf(shown)!).getByRole("button", { name: "Delete" }),
  );
  placeAt(shown, 540, 360, "Fourth.");
  expect([said, named, numbered(shown), boxOf(shown) === null]).toEqual([
    ["Comment 2, at a spot on the page", true],
    0,
    [
      ["1", "25% 50%"],
      ["2", "75% 57.8%"],
      ["3", "90% 40%"],
    ],
    true,
  ]);
});

test("a thread made before the drawing it is on was drawn again says so, and stays where it is", async () => {
  const shown = await mounted(
    withThreads([
      threadAt("th-old", 25, 50, "2026-11-11T11:20:00.000Z"),
      threadAt("th-new", 75, 10, "2026-11-11T11:28:00.000Z"),
    ]),
    {},
    MOUSE_PIN,
  );
  const pins = pinsOf(shown);
  const [older, newer] = [
    ...shown.view.container.querySelectorAll<HTMLElement>("[data-spot-pin]"),
  ].sort((one, other) => Number(one.textContent) - Number(other.textContent));
  fireEvent.click(newer!);
  const fresh = boxOf(shown)!.textContent;
  fireEvent.click(older!);
  expect([
    pins,
    fresh?.includes("The drawing changed after this comment."),
    within(boxOf(shown)!).getByText(
      "The drawing changed after this comment.",
    ) !== null,
  ]).toEqual([
    [
      ["1", "150px", "450px"],
      ["2", "450px", "90px"],
    ],
    false,
    true,
  ]);
});

test("Esc leaves the comment on the page as a whole, and a press on the card off the drawing ends the asking and opens no comment", async () => {
  const shown = await mounted(withThreads([]), {}, MOUSE_PIN);
  commentOn(shown);
  fireEvent.keyDown(layerOf(shown)!, { key: "Escape" });
  const escaped = [
    layerOf(shown),
    within(barOf(shown)).getByText("On the page as a whole") !== null,
    shown.card.hasAttribute("data-selected"),
  ];
  fireEvent.keyDown(
    within(barOf(shown)).getByRole("textbox", { name: "Comment" }),
    { key: "Escape" },
  );
  fireEvent.click(
    within(barOf(shown)).getByRole("button", {
      name: "Comment on Invoice preview",
    }),
    { detail: 1 },
  );
  fireEvent.click(
    within(shown.card).getByRole("heading", { name: "Invoice preview" }),
  );
  expect([
    escaped,
    layerOf(shown),
    within(shown.view.container).queryByText("On the page as a whole") !== null,
    shown.card.hasAttribute("data-selected"),
    pinsOf(shown),
  ]).toEqual([[null, true, true], null, false, true, []]);
});

const tendyPressOf = (shown: Mounted) =>
  shown.view.container.querySelector<HTMLButtonElement>("[data-tendy-press]")!;

test("a press outside the card while a spot is asked for does what it pressed and ends the asking, and opens no comment by itself", async () => {
  const shown = await mounted(withThreads([]), {}, MOUSE_PIN);
  commentOn(shown);
  fireEvent.click(tendyPressOf(shown));
  expect([
    layerOf(shown),
    tendyPressOf(shown).getAttribute("aria-expanded"),
    within(shown.view.container).queryByText("On the page as a whole") !== null,
  ]).toEqual([null, "true", false]);
});

test("Enter on a press elsewhere while a spot is asked for does what it pressed and ends the asking, and opens no comment by itself", async () => {
  const shown = await mounted(withThreads([]), {}, MOUSE_PIN);
  commentOn(shown);
  tendyPressOf(shown).focus();
  fireEvent.click(tendyPressOf(shown), { detail: 0 });
  expect([
    layerOf(shown),
    tendyPressOf(shown).getAttribute("aria-expanded"),
    within(shown.view.container).queryByText("On the page as a whole") !== null,
  ]).toEqual([null, "true", false]);
});

test("Comment by M never asks for a spot", async () => {
  const shown = await mounted(withThreads([]), {}, MOUSE_PIN);
  fireEvent.click(shown.card);
  fireEvent.keyDown(shown.card, { key: "m" });
  expect([
    layerOf(shown) !== null,
    within(barOf(shown)).queryByText("On the page as a whole") !== null,
  ]).toEqual([false, true]);
});

for (const key of ["Enter", " "]) {
  test(`${key === " " ? "Space" : key} on the bar's Comment never asks for a spot`, async () => {
    const shown = await mounted(withThreads([]), {}, MOUSE_PIN);
    fireEvent.click(shown.card);
    const press = within(barOf(shown)).getByRole("button", {
      name: "Comment on Invoice preview",
    });
    press.focus();
    fireEvent.keyDown(press, { key });
    fireEvent.click(press, { detail: 0 });
    expect([
      layerOf(shown) !== null,
      within(barOf(shown)).queryByText("On the page as a whole") !== null,
    ]).toEqual([false, true]);
  });
}

test("the comment's box stands beside its pin inside the open part, and with the bubble open it is never under the bubble", async () => {
  const shown = await mounted(
    withThreads([]),
    {
      drawing: { x: 300 - 176, y: 0, width: 600, height: 900 },
      bubble: { x: 600, y: 0, width: 400, height: 600 },
    },
    MOUSE_PIN,
  );
  commentOn(shown);
  pressAt(shown, 150, 300);
  const placed = () => {
    const style = boxOf(shown)!.parentElement!.style;
    return [style.left, style.top];
  };
  const alone = placed();
  fireEvent.click(
    shown.view.container.querySelector<HTMLButtonElement>(
      "[data-tendy-press]",
    )!,
  );
  const beside = placed();
  expect([alone, beside, Number.parseFloat(beside[0]!) + 300 <= 600]).toEqual([
    ["510px", "299.7px"],
    ["268.773333px", "303.732px"],
    true,
  ]);
});

const placedBox = (
  element: HTMLElement,
  size: { readonly width: number; readonly height: number },
): Box => {
  const style = element.parentElement!.style;
  return {
    x: Number.parseFloat(style.left),
    y: Number.parseFloat(style.top),
    ...size,
  };
};

const crossing = (one: Box, other: Box): boolean =>
  one.x < other.x + other.width &&
  other.x < one.x + one.width &&
  one.y < other.y + other.height &&
  other.y < one.y + one.height;

test("a pin by its card's top-right corner opens its comment's box where it never covers the card's bar", async () => {
  const shown = await mounted(
    withThreads([]),
    {
      card: { x: 0, y: 0, width: 600, height: 940 },
      drawing: { x: 0, y: 40, width: 600, height: 900 },
    },
    MOUSE_PIN,
  );
  commentOn(shown);
  pressAt(shown, 560, 8);
  const box = placedBox(boxOf(shown)!, SIZES["data-spot-box"]!);
  const bar = placedBox(barOf(shown), SIZES["data-card-bar"]!);
  expect([crossing(box, bar), box.x + box.width <= bar.x]).toEqual([
    false,
    true,
  ]);
});

test("with the open part narrower than the comment's box, the box takes the open part's width less its margins", async () => {
  const shown = await mounted(
    withThreads([]),
    {
      drawing: { x: 0, y: 0, width: 300, height: 900 },
      bubble: { x: 300, y: 0, width: 700, height: 600 },
    },
    MOUSE_PIN,
  );
  fireEvent.click(
    shown.view.container.querySelector<HTMLButtonElement>(
      "[data-tendy-press]",
    )!,
  );
  commentOn(shown);
  pressAt(shown, 150, 300);
  expect(boxOf(shown)!.parentElement!.style.maxWidth).toBe("284px");
});

test("pressing a pin brings its card into the open part, and its box goes while its card is wholly out of the open part and comes back with it", async () => {
  const boxes: Record<string, Box> = {
    drawing: { x: 1200, y: 0, width: 600, height: 400 },
    card: { x: 1200, y: 0, width: 600, height: 400 },
  };
  const threads = [threadAt("th-door", 25, 50, "2026-11-11T11:28:00.000Z")];
  const shown = await mounted(withThreads(threads), boxes, MOUSE_PIN);
  const before = cameraOn(shown).x;
  fireEvent.click(
    shown.view.container.querySelector<HTMLElement>("[data-spot-pin]")!,
  );
  const brought = [cameraOn(shown).x < before, boxOf(shown) !== null];
  boxes.card = { x: 9000, y: 0, width: 600, height: 400 };
  boxes.drawing = { x: 9000, y: 0, width: 600, height: 400 };
  shown.rerender(withThreads(threads));
  const out = boxOf(shown) !== null;
  boxes.card = { x: 1200, y: 0, width: 600, height: 400 };
  boxes.drawing = { x: 1200, y: 0, width: 600, height: 400 };
  shown.rerender(withThreads(threads));
  expect([brought, out, boxOf(shown) !== null]).toEqual([
    [true, true],
    false,
    true,
  ]);
});

test("a box goes with its pin: panned so its card is still in view but its pin is not, the box is not drawn, and it comes back with the pin, its words kept", async () => {
  const boxes: Record<string, Box> = {
    drawing: { x: 0, y: 0, width: 600, height: 400 },
    card: { x: 0, y: 0, width: 600, height: 400 },
  };
  const shown = await mounted(withThreads([]), boxes, MOUSE_PIN);
  commentOn(shown);
  pressAt(shown, 100, 200);
  fireEvent.change(
    within(boxOf(shown)!).getByRole("textbox", { name: "Comment" }),
    { target: { value: "Half a thought" } },
  );
  const camera = cameraOn(shown);
  const across = (-camera.x - 300) / camera.scale;
  boxes.card = { x: across, y: 0, width: 600, height: 400 };
  boxes.drawing = { x: across, y: 0, width: 600, height: 400 };
  shown.rerender(withThreads([]));
  const away = boxOf(shown) !== null;
  boxes.card = { x: 0, y: 0, width: 600, height: 400 };
  boxes.drawing = { x: 0, y: 0, width: 600, height: 400 };
  shown.rerender(withThreads([]));
  expect([
    away,
    (
      within(boxOf(shown)!).getByRole("textbox", {
        name: "Comment",
      }) as HTMLTextAreaElement
    ).value,
  ]).toEqual([false, "Half a thought"]);
});

test("a thread's box goes with its pin and comes back with the words typed into its Reply field kept", async () => {
  const boxes: Record<string, Box> = {
    drawing: { x: 0, y: 0, width: 600, height: 400 },
    card: { x: 0, y: 0, width: 600, height: 400 },
  };
  const threads = [threadAt("t-1", 20, 50, "2026-11-11T11:30:00.000Z")];
  const shown = await mounted(withThreads(threads), boxes, MOUSE_PIN);
  fireEvent.click(shown.card);
  fireEvent.click(
    shown.view.container.querySelector<HTMLElement>("[data-spot-pin]")!,
    { detail: 0 },
  );
  fireEvent.change(
    within(boxOf(shown)!).getByRole("textbox", { name: "Reply" }),
    { target: { value: "Half a reply" } },
  );
  const camera = cameraOn(shown);
  const across = (-camera.x - 300) / camera.scale;
  boxes.card = { x: across, y: 0, width: 600, height: 400 };
  boxes.drawing = { x: across, y: 0, width: 600, height: 400 };
  shown.rerender(withThreads(threads));
  const away = boxOf(shown) !== null;
  boxes.card = { x: 0, y: 0, width: 600, height: 400 };
  boxes.drawing = { x: 0, y: 0, width: 600, height: 400 };
  shown.rerender(withThreads(threads));
  expect([
    away,
    (
      within(boxOf(shown)!).getByRole("textbox", {
        name: "Reply",
      }) as HTMLTextAreaElement
    ).value,
  ]).toEqual([false, "Half a reply"]);
});

test("a thread too tall for any place clear of its card's bar stands below the bar's row and scrolls inside itself", async () => {
  const shown = await mounted(
    withThreads([]),
    {
      card: { x: 0, y: 0, width: 600, height: 940 },
      drawing: { x: 0, y: 40, width: 600, height: 900 },
    },
    MOUSE_PIN,
  );
  const tall = { width: 300, height: 700 };
  const sized = shown.scroll.sizeOf;
  shown.scroll.sizeOf = (element) =>
    element.hasAttribute("data-spot-box") ||
    element.hasAttribute("data-spot-held")
      ? tall
      : sized(element);
  shown.scroll.wide = 400;
  act(() => shown.scroll.resize());
  commentOn(shown);
  pressAt(shown, 100, 8);
  const style = boxOf(shown)!.parentElement!.style;
  const box = {
    x: Number.parseFloat(style.left),
    y: Number.parseFloat(style.top),
    width: tall.width,
    height: Math.min(tall.height, Number.parseFloat(style.maxHeight)),
  };
  const bar = placedBox(barOf(shown), SIZES["data-card-bar"]!);
  expect([
    crossing(box, { ...bar, x: 0, width: 400 }),
    Math.round((box.y + box.height) * 1000) / 1000 <= 600 - 8,
  ]).toEqual([false, true]);
});

test("a box with no place clear of its card's bar and its pin stands in the room left beside the pin below the bar's row, covering neither, and scrolls inside itself", async () => {
  const shown = await mounted(
    withThreads([]),
    {
      card: { x: 0, y: 0, width: 600, height: 940 },
      drawing: { x: 0, y: 40, width: 600, height: 900 },
    },
    MOUSE_PIN,
  );
  const tall = { width: 300, height: 450 };
  const sized = shown.scroll.sizeOf;
  shown.scroll.sizeOf = (element) =>
    element.hasAttribute("data-spot-box") ||
    element.hasAttribute("data-spot-held")
      ? tall
      : sized(element);
  shown.scroll.wide = 400;
  act(() => shown.scroll.resize());
  commentOn(shown);
  pressAt(shown, 100, 240);
  const style = boxOf(shown)!.parentElement!.style;
  const box = {
    x: Number.parseFloat(style.left),
    y: Number.parseFloat(style.top),
    width: tall.width,
    height: Math.min(tall.height, Number.parseFloat(style.maxHeight)),
  };
  const bar = placedBox(barOf(shown), SIZES["data-card-bar"]!);
  expect([
    crossing(box, { ...bar, x: 0, width: 400 }),
    crossing(box, pinSeenOn(shown)),
    Math.round(box.y + box.height) <= 600 - 8,
  ]).toEqual([false, false, true]);
});

test("a box measured at the height its place allows keeps that place: what it holds, not its frame, says how tall it is", async () => {
  const shown = await mounted(
    withThreads([]),
    {
      card: { x: 0, y: 0, width: 600, height: 940 },
      drawing: { x: 0, y: 40, width: 600, height: 900 },
    },
    MOUSE_PIN,
  );
  const tall = { width: 300, height: 450 };
  const sized = shown.scroll.sizeOf;
  shown.scroll.sizeOf = (element) => {
    const allowed = Number.parseFloat(
      element.parentElement?.style.maxHeight ?? "",
    );
    if (element.hasAttribute("data-spot-box"))
      return {
        width: tall.width,
        height: Number.isNaN(allowed)
          ? tall.height
          : Math.min(tall.height, allowed),
      };
    return element.hasAttribute("data-spot-held") ? tall : sized(element);
  };
  shown.scroll.wide = 400;
  act(() => shown.scroll.resize());
  commentOn(shown);
  pressAt(shown, 100, 700);
  const placed = () => boxOf(shown)!.parentElement!.getAttribute("style");
  const first = placed();
  act(() => shown.scroll.resize());
  const second = placed();
  act(() => shown.scroll.resize());
  expect([second === first, placed() === first]).toEqual([true, true]);
});

const cameraOn = (shown: Mounted) => {
  const world = shown.view.container.querySelector<HTMLElement>(
    "[data-board-column]",
  )!;
  const [x, y, scale] = (
    world.style.transform.match(/-?[\d.]+(e-?\d+)?/g) ?? []
  ).map(Number);
  return { x: x!, y: y!, scale: scale! };
};

const zoomedTo = (shown: Mounted, scale: number) => {
  fireEvent.click(shown.view.getByRole("button", { name: "Back to 100 %" }));
  const ground = shown.view.container.querySelector<HTMLElement>(
    "[data-conversation]",
  )!;
  if (scale !== 1)
    fireEvent.wheel(ground, {
      ctrlKey: true,
      deltaY: (-100 * Math.log(scale)) / Math.log(1.2),
      clientX: 0,
      clientY: 0,
    });
};

for (const [zoom, pinPx] of [
  [0.5, MOUSE_PIN],
  [1, MOUSE_PIN],
  [2, MOUSE_PIN],
  [1, TOUCH_PIN],
  [2, TOUCH_PIN],
] as const) {
  test(`at ${zoom * 100} % with a pin ${pinPx} px across at 100 %, the comment's box stands beside the pin that is seen and never covers it`, async () => {
    const shown = await mounted(
      withThreads([]),
      {
        drawing: { x: 0, y: 0, width: 600, height: 900 },
        card: { x: 0, y: 0, width: 600, height: 900 },
      },
      pinPx,
    );
    zoomedTo(shown, zoom);
    commentOn(shown);
    pressAt(shown, 60, 200);
    const camera = cameraOn(shown);
    const pin =
      shown.view.container.querySelector<HTMLElement>("[data-spot-pin]")!;
    const across =
      SEEN_PIN *
      Number(pin.style.getPropertyValue("--pin-grow")) *
      camera.scale;
    const pinLeft = camera.x + Number.parseFloat(pin.style.left) * camera.scale;
    const pinBottom =
      camera.y + Number.parseFloat(pin.style.top) * camera.scale;
    const style = boxOf(shown)!.parentElement!.style;
    const [boxLeft, boxTop] = [
      Number.parseFloat(style.left),
      Number.parseFloat(style.top),
    ];
    const covers =
      boxLeft < pinLeft + across &&
      boxLeft + 300 > pinLeft &&
      boxTop < pinBottom &&
      boxTop + 200 > pinBottom - across;
    expect([
      Math.round(camera.scale * 100),
      Math.round(across),
      covers,
      Math.round(boxLeft - (pinLeft + across)),
      Math.round(boxTop - (pinBottom - across)),
    ]).toEqual([zoom * 100, SEEN_PIN * Math.max(1, zoom), false, 12, 0]);
  });
}

test("a pin with the keyboard's focus is ringed by the app's accent ring standing off the seen pin, not drawn on the pin's own colour", async () => {
  const shown = await mounted(
    withThreads([threadAt("th-door", 25, 50, "2026-11-11T11:28:00.000Z")]),
    {},
    MOUSE_PIN,
  );
  const press =
    shown.view.container.querySelector<HTMLElement>("[data-spot-pin]")!;
  const seen = [...press.querySelector("span")!.classList];
  expect([
    FOCUS_RING.split(" ").filter((one) => press.classList.contains(one)),
    seen.some((one) => /focus-visible:outline-accent$/.test(one)),
    seen.some((one) => /focus-visible:outline-offset-[1-9]$/.test(one)),
    seen.some((one) => /focus-visible:outline-2$/.test(one)),
  ]).toEqual([[], true, true, true]);
});

test("a pin's box closes when Esc takes the selection off its card", async () => {
  const shown = await mounted(
    withThreads([threadAt("th-door", 25, 50, "2026-11-11T11:28:00.000Z")]),
    {},
    MOUSE_PIN,
  );
  fireEvent.click(shown.card);
  fireEvent.click(
    shown.view.container.querySelector<HTMLElement>("[data-spot-pin]")!,
  );
  const opened = boxOf(shown) !== null;
  fireEvent.keyDown(shown.card, { key: "Escape" });
  expect([
    opened,
    shown.card.hasAttribute("data-selected"),
    boxOf(shown) !== null,
  ]).toEqual([true, false, false]);
});

const wholePressOf = (shown: Mounted) =>
  within(barOf(shown)).getByRole("button", {
    name: "Comment on the page as a whole",
  });

const aboveTheDrawing = (shown: Mounted) =>
  shown.card.innerHTML.split("data-drawing")[0];

test("while a spot is asked for, the line and its press stand in the bar's place, and nothing in the card above its drawing changes before, during or after the asking", async () => {
  const shown = await mounted(withThreads([]), {}, MOUSE_PIN);
  fireEvent.click(shown.card);
  const before = aboveTheDrawing(shown);
  fireEvent.click(
    within(barOf(shown)).getByRole("button", {
      name: "Comment on Invoice preview",
    }),
    { detail: 1 },
  );
  const during = aboveTheDrawing(shown);
  const bar = [
    within(barOf(shown)).queryByRole("status")?.textContent,
    within(barOf(shown)).queryByRole("button", {
      name: "Comment on Invoice preview",
    }) !== null,
  ];
  pressAt(shown, 150, 450);
  expect([during === before, aboveTheDrawing(shown) === before, bar]).toEqual([
    true,
    true,
    ["Press the spot on the drawing you want to comment on.", false],
  ]);
});

test("the line asking for a spot is placed by its own size in the same drawing that brings it in, so it ends inside the pane", async () => {
  const shown = await mounted(
    withThreads([]),
    { card: { x: 20, y: 40, width: 960, height: 520 } },
    MOUSE_PIN,
  );
  const asking = { width: 320, height: 104 };
  const toolbar = shown.scroll.sizeOf;
  shown.scroll.sizeOf = (element) =>
    element.hasAttribute("data-card-bar") &&
    element.querySelector("[data-asking]") !== null
      ? asking
      : toolbar(element);
  commentOn(shown);
  const placed = barOf(shown).parentElement!;
  expect(
    parseFloat(placed.style.left) + asking.width <= shown.scroll.wide,
  ).toBe(true);
});

for (const pointerType of ["mouse", "touch"]) {
  test(`by ${pointerType}, while a spot is asked for, the press on the line opens the comment on the page as a whole and ends the asking`, async () => {
    const shown = await mounted(withThreads([]), {}, MOUSE_PIN);
    commentOn(shown);
    fireEvent.pointerDown(wholePressOf(shown), { pointerType });
    fireEvent.click(wholePressOf(shown), { detail: 1 });
    expect([
      layerOf(shown),
      within(barOf(shown)).queryByText("On the page as a whole") !== null,
      shown.card.hasAttribute("data-selected"),
      shown.view.container.querySelector("[role=status]") !== null,
      pinsOf(shown),
    ]).toEqual([null, true, true, false, []]);
  });
}

test("while a spot is asked for, the line asks for the spot once and names no key, and its press carries the comment glyph, its whole words, and a tooltip naming Esc", async () => {
  const shown = await mounted(withThreads([]), {}, MOUSE_PIN);
  commentOn(shown);
  const press = wholePressOf(shown);
  fireEvent.focus(press);
  const tip = tipSaid(await shown.view.findByRole("tooltip"));
  expect([
    within(barOf(shown)).getByRole("status").textContent,
    press.textContent,
    press.querySelector("[data-glyph]")?.getAttribute("data-glyph"),
    tip,
  ]).toEqual([
    "Press the spot on the drawing you want to comment on.",
    "Comment on the page as a whole",
    "comment",
    ["Comment on the page as a whole", "Esc"],
  ]);
});

test("Esc while a spot is asked for opens the comment on the page as a whole floating in the bar's place, and nothing in the card above its drawing moves", async () => {
  const shown = await mounted(withThreads([]), {}, MOUSE_PIN);
  fireEvent.click(shown.card);
  const before = aboveTheDrawing(shown);
  fireEvent.click(
    within(barOf(shown)).getByRole("button", {
      name: "Comment on Invoice preview",
    }),
    { detail: 1 },
  );
  fireEvent.keyDown(layerOf(shown)!, { key: "Escape" });
  const composing = [
    aboveTheDrawing(shown) === before,
    within(barOf(shown)).queryByText("On the page as a whole") !== null,
    document.activeElement ===
      within(barOf(shown)).queryByRole("textbox", { name: "Comment" }),
  ];
  fireEvent.keyDown(
    within(barOf(shown)).getByRole("textbox", { name: "Comment" }),
    { key: "Escape" },
  );
  expect([
    composing,
    within(barOf(shown)).queryByRole("textbox", { name: "Comment" }),
    within(barOf(shown)).queryByRole("button", {
      name: "Comment on Invoice preview",
    }) !== null,
  ]).toEqual([[true, true, true], null, true]);
});

test("a spot's box has one frame: the comment, the draft and the thread inside it draw none of their own", async () => {
  const shown = await mounted(
    withThreads([threadAt("th-door", 25, 50, "2026-11-11T11:28:00.000Z")]),
    {},
    MOUSE_PIN,
  );
  fireEvent.click(shown.card);
  fireEvent.click(
    shown.view.container.querySelector<HTMLElement>("[data-spot-pin]")!,
  );
  const threaded = boxOf(shown)!.querySelectorAll(".rounded-card").length;
  fireEvent.click(shown.card);
  commentOn(shown);
  pressAt(shown, 300, 450);
  const composing = boxOf(shown)!.querySelectorAll(".rounded-card").length;
  typed(boxOf(shown)!, "Make the door blue.");
  fireEvent.click(
    [
      ...shown.view.container.querySelectorAll<HTMLElement>("[data-spot-pin]"),
    ].find((pin) => pin.textContent === "2")!,
  );
  expect([
    threaded,
    composing,
    boxOf(shown)!.querySelectorAll(".rounded-card").length,
    boxOf(shown)!.classList.contains("rounded-card"),
  ]).toEqual([0, 0, 0, true]);
});

const wholeComposerOn = async (
  pane: { readonly width: number; readonly height: number },
  card: Box,
) => {
  const shown = await mounted(
    withThreads([]),
    { card, drawing: { ...card, y: card.y + 40, height: card.height - 40 } },
    MOUSE_PIN,
  );
  shown.scroll.wide = pane.width;
  shown.scroll.tall = pane.height;
  act(() => shown.scroll.resize());
  fireEvent.click(shown.card);
  fireEvent.keyDown(shown.card, { key: "m" });
  const camera = cameraOn(shown);
  const bar = barOf(shown).parentElement!.style;
  const at =
    shown.view.container.querySelector<HTMLElement>(
      "[data-composer-at]",
    )!.style;
  const placed = {
    x: Number.parseFloat(bar.left) + Number.parseFloat(at.left),
    y: Number.parseFloat(bar.top) + Number.parseFloat(at.top),
    ...SIZES["data-composer-at"]!,
  };
  return {
    placed,
    card: {
      x: camera.x + card.x * camera.scale,
      y: camera.y + card.y * camera.scale,
      width: card.width * camera.scale,
      height: card.height * camera.scale,
    },
    width: at.maxWidth,
    wide: shown.view.container
      .querySelector("[data-composer-at]")!
      .classList.contains("w-80"),
  };
};

test("the comment on a card as a whole keeps its own width and stands beside its card where the pane has room, not squeezed against the pane's edge", async () => {
  const { placed, card, width, wide } = await wholeComposerOn(
    { width: 1000, height: 600 },
    { x: 400, y: 0, width: 600, height: 300 },
  );
  expect([
    width,
    wide,
    crossing(placed, card),
    placed.x >= 8,
    placed.x + placed.width <= 1000 - 8,
  ]).toEqual(["984px", true, false, true, true]);
});

test("on the phone the comment on a card as a whole stands under its card, clear of its words", async () => {
  const { placed, card } = await wholeComposerOn(
    { width: 380, height: 820 },
    { x: 0, y: 0, width: 340, height: 300 },
  );
  expect([
    crossing(placed, card),
    placed.y >= card.y + card.height,
    placed.y + placed.height <= 820 - 8,
  ]).toEqual([false, true, true]);
});

const onThePhone = async (data: Data) => {
  const shown = await mounted(
    data,
    {
      card: { x: 0, y: 0, width: 340, height: 300 },
      drawing: { x: 0, y: 40, width: 340, height: 260 },
    },
    TOUCH_PIN,
  );
  const boxed = shown.scroll.boxOf;
  shown.scroll.boxOf = (element) => {
    if (!element.hasAttribute("data-aim-strip")) return boxed(element);
    const tall = element.querySelector("[data-asking]") === null ? 0 : 90;
    return { x: 12, y: 12, width: 356, height: tall };
  };
  shown.scroll.wide = 380;
  shown.scroll.tall = 820;
  act(() => shown.scroll.resize());
  return shown;
};

test("on the phone an open comment stands over the old dimmed backdrop, and a tap on it closes the comment and keeps its words as a draft at its pin, as in the old app", async () => {
  const shown = await onThePhone(withThreads([]));
  commentOn(shown);
  pressAt(shown, 150, 150);
  fireEvent.change(
    within(boxOf(shown)!).getByRole("textbox", { name: "Comment" }),
    { target: { value: "Per account." } },
  );
  const dimmed =
    shown.view.container.querySelector<HTMLElement>("[data-scrim]");
  const was = dimmed !== null;
  fireEvent.click(dimmed ?? shown.card);
  expect([
    was,
    boxOf(shown) === null,
    shown.view.container.querySelector("[data-scrim]") === null,
    pinsOf(shown).map(([number]) => number),
  ]).toEqual([true, true, true, ["1"]]);
});

test("on the phone a pin's thread opens over the dimmed backdrop, and a tap on it closes the thread", async () => {
  const shown = await onThePhone(
    withThreads([threadAt("th-a", 20, 30, "2026-11-11T11:26:00.000Z")]),
  );
  fireEvent.click(
    shown.view.container.querySelector<HTMLElement>("[data-spot-pin]")!,
  );
  const dimmed =
    shown.view.container.querySelector<HTMLElement>("[data-scrim]");
  const was = [dimmed !== null, boxOf(shown) !== null];
  fireEvent.click(dimmed ?? shown.card);
  expect([
    was,
    boxOf(shown) === null,
    shown.view.container.querySelector("[data-scrim]") === null,
  ]).toEqual([[true, true], true, true]);
});

test("off the phone an open comment dims nothing", async () => {
  const shown = await mounted(withThreads([]), {}, MOUSE_PIN);
  commentOn(shown);
  pressAt(shown, 150, 150);
  expect([
    boxOf(shown) !== null,
    shown.view.container.querySelector("[data-scrim]") === null,
  ]).toEqual([true, true]);
});

test("on the phone the line asking for a spot is one row at the top of the open part, off the drawing, and what was in view steps down by its height", async () => {
  const shown = await onThePhone(withThreads([]));
  fireEvent.click(shown.card);
  const before = cameraOn(shown).y;
  fireEvent.click(
    within(barOf(shown)).getByRole("button", {
      name: "Comment on Invoice preview",
    }),
    { detail: 1 },
  );
  act(() => shown.scroll.resize());
  const asking =
    shown.view.container.querySelector<HTMLElement>("[data-asking]");
  expect([
    asking?.closest<HTMLElement>("[data-aim-strip]")?.style.top,
    asking?.closest("[data-card-bar]") === null,
    cameraOn(shown).y - before,
  ]).toEqual(["12px", true, 90]);
});

test("adding a draft on a phone updates the toolbar without pushing the board down", async () => {
  const shown = await onThePhone(withThreads([]));
  fireEvent.click(shown.card);
  fireEvent.keyDown(shown.card, { key: "m" });
  const before = cameraOn(shown).y;
  typed(shown.view.container, "Shorter, please.");
  act(() => shown.scroll.resize());
  expect([
    shown.view.container.querySelector("[data-zoom] [data-comment-bar]") !==
      null,
    cameraOn(shown).y - before,
  ]).toEqual([true, 0]);
});

test("resizing to a phone keeps the comments control with zoom and leaves the top of the board free", async () => {
  const shown = await mounted(
    withThreads([threadAt("t-open", 20, 50, "2026-11-11T11:30:00.000Z")]),
    {
      card: { x: 0, y: 0, width: 340, height: 300 },
      drawing: { x: 0, y: 40, width: 340, height: 260 },
    },
    TOUCH_PIN,
  );
  const wide = cameraOn(shown).y;
  shown.scroll.wide = 380;
  shown.scroll.tall = 820;
  act(() => shown.scroll.resize());
  expect([
    shown.view.container.querySelector("[data-zoom] [data-comment-bar]") !==
      null,
    shown.view.container.querySelector(
      "[data-aim-strip] [data-comment-bar]",
    ) === null,
    cameraOn(shown).y - wide,
  ]).toEqual([true, true, 0]);
});

const bubbleOn = (shown: Mounted) =>
  shown.view.container.querySelector<HTMLElement>("[data-bubble]")!;

const atHalf = (shown: Mounted) => {
  fireEvent.click(tendyPressOf(shown));
  fireEvent.click(
    within(bubbleOn(shown)).getByRole("button", { name: "Make it smaller" }),
  );
  fireEvent.click(
    within(bubbleOn(shown)).getByRole("button", { name: "Make it bigger" }),
  );
  const boxed = shown.scroll.boxOf;
  const smallest = { x: 22, y: 640, width: 336, height: 80 };
  const half = { x: 22, y: 240, width: 336, height: 480 };
  shown.scroll.boxOf = (element) => {
    if (!element.hasAttribute("data-bubble")) return boxed(element);
    return element.style.height === "" ? smallest : half;
  };
  act(() => shown.scroll.resize());
  return bubbleOn(shown).style.height;
};

test("on the phone with the bubble at half, asking for a spot on a drawing taller than the open part first steps the bubble down to its smallest step", async () => {
  const shown = await onThePhone(withThreads([]));
  const boxed = shown.scroll.boxOf;
  shown.scroll.boxOf = (element) => {
    if (element.hasAttribute("data-card"))
      return { x: 0, y: 0, width: 340, height: 1000 };
    if (element.hasAttribute("data-drawing"))
      return { x: 0, y: 40, width: 340, height: 960 };
    return boxed(element);
  };
  const half = atHalf(shown);
  fireEvent.click(shown.card);
  fireEvent.click(
    within(barOf(shown)).getByRole("button", {
      name: "Comment on Invoice preview",
    }),
    { detail: 1 },
  );
  act(() => shown.scroll.resize());
  expect([
    half !== "",
    bubbleOn(shown).style.height,
    layerOf(shown) !== null,
  ]).toEqual([true, "", true]);
});

test("when even the composer leaves no room to tap a spot, the phone folds it and keeps the drawing ready", async () => {
  const shown = await onThePhone(withThreads([]));
  atHalf(shown);
  const boxed = shown.scroll.boxOf;
  shown.scroll.boxOf = (element) =>
    element.hasAttribute("data-bubble")
      ? { x: 22, y: 112, width: 336, height: 608 }
      : boxed(element);
  act(() => shown.scroll.resize());
  fireEvent.click(shown.card);
  fireEvent.click(
    within(barOf(shown)).getByRole("button", {
      name: "Comment on Invoice preview",
    }),
    { detail: 1 },
  );
  act(() => shown.scroll.resize());
  expect([bubbleOn(shown) === null, layerOf(shown) !== null]).toEqual([
    true,
    true,
  ]);
});

test("on the phone with the bubble at half, opening a pin's box that the open part cannot hold first steps the bubble down to its smallest step", async () => {
  const shown = await onThePhone(
    withThreads([threadAt("t-mid", 50, 20, "2026-11-11T11:30:00.000Z")]),
  );
  const sized = shown.scroll.sizeOf;
  shown.scroll.sizeOf = (element) =>
    element.hasAttribute("data-spot-box") ||
    element.hasAttribute("data-spot-held")
      ? { width: 300, height: 300 }
      : sized(element);
  const half = atHalf(shown);
  fireEvent.click(shown.card);
  fireEvent.click(
    shown.view.container.querySelector<HTMLElement>("[data-spot-pin]")!,
    { detail: 0 },
  );
  act(() => shown.scroll.resize());
  expect([
    half !== "",
    bubbleOn(shown).style.height,
    boxOf(shown) !== null,
  ]).toEqual([true, "", true]);
});

test("on the phone with the bubble at half, opening the box of a pin under the bubble first steps the bubble down to its smallest step, and the box stands by its pin", async () => {
  const shown = await onThePhone(
    withThreads([threadAt("t-low", 50, 80, "2026-11-11T11:30:00.000Z")]),
  );
  const half = atHalf(shown);
  fireEvent.click(shown.card);
  fireEvent.click(
    shown.view.container.querySelector<HTMLElement>("[data-spot-pin]")!,
    { detail: 0 },
  );
  act(() => shown.scroll.resize());
  expect([
    half !== "",
    bubbleOn(shown).style.height,
    boxOf(shown) !== null,
  ]).toEqual([true, "", true]);
});

test("on the phone with the bubble at half, a pin's box the open part holds leaves the bubble where it is", async () => {
  const shown = await onThePhone(
    withThreads([threadAt("t-mid", 50, 20, "2026-11-11T11:30:00.000Z")]),
  );
  const sized = shown.scroll.sizeOf;
  shown.scroll.sizeOf = (element) =>
    element.hasAttribute("data-spot-box") ||
    element.hasAttribute("data-spot-held")
      ? { width: 300, height: 120 }
      : sized(element);
  const half = atHalf(shown);
  fireEvent.click(shown.card);
  fireEvent.click(
    shown.view.container.querySelector<HTMLElement>("[data-spot-pin]")!,
    { detail: 0 },
  );
  act(() => shown.scroll.resize());
  expect([
    half !== "",
    bubbleOn(shown).style.height === half,
    boxOf(shown) !== null,
  ]).toEqual([true, true, true]);
});

test("on the phone, a pin placed after asking stays under the finger: what is in view does not step back up when the asking line goes", async () => {
  const shown = await onThePhone(withThreads([]));
  fireEvent.click(shown.card);
  fireEvent.click(
    within(barOf(shown)).getByRole("button", {
      name: "Comment on Invoice preview",
    }),
    { detail: 1 },
  );
  act(() => shown.scroll.resize());
  const asking = cameraOn(shown).y;
  pressAt(shown, 150, 100);
  act(() => shown.scroll.resize());
  expect([layerOf(shown) === null, cameraOn(shown).y]).toEqual([true, asking]);
});

test("on the phone with the bubble at half, a drawing that fits until the asking line takes its row steps the bubble down once the line is in", async () => {
  const shown = await onThePhone(withThreads([]));
  const boxed = shown.scroll.boxOf;
  shown.scroll.boxOf = (element) => {
    if (element.hasAttribute("data-card"))
      return { x: 0, y: 0, width: 340, height: 340 };
    if (element.hasAttribute("data-drawing"))
      return { x: 0, y: 40, width: 340, height: 300 };
    return boxed(element);
  };
  const half = atHalf(shown);
  fireEvent.click(shown.card);
  fireEvent.click(
    within(barOf(shown)).getByRole("button", {
      name: "Comment on Invoice preview",
    }),
    { detail: 1 },
  );
  act(() => shown.scroll.resize());
  expect([half !== "", bubbleOn(shown).style.height]).toEqual([true, ""]);
});

test("on the phone, asking for a spot on a drawing that lies wholly under the bubble brings the drawing into the open part", async () => {
  const shown = await onThePhone(withThreads([]));
  const boxed = shown.scroll.boxOf;
  shown.scroll.boxOf = (element) => {
    if (element.hasAttribute("data-card"))
      return { x: 0, y: 360, width: 340, height: 300 };
    if (element.hasAttribute("data-drawing"))
      return { x: 0, y: 520, width: 340, height: 120 };
    return boxed(element);
  };
  atHalf(shown);
  fireEvent.click(shown.card);
  fireEvent.click(
    within(barOf(shown)).getByRole("button", {
      name: "Comment on Invoice preview",
    }),
    { detail: 1 },
  );
  act(() => shown.scroll.resize());
  const camera = cameraOn(shown);
  const top = camera.y + 520 * camera.scale;
  expect([top >= 0, top + 120 * camera.scale <= 240]).toEqual([true, true]);
});

const coveredAndBack = (shown: Mounted) => {
  fireEvent.click(tendyPressOf(shown));
  const grow = () =>
    within(shown.view.container).queryByRole("button", {
      name: "Make it bigger",
    });
  const steps = [grow, grow, grow].map((press) => {
    const found = press();
    if (found !== null) fireEvent.click(found);
    return found !== null;
  });
  const covered = within(shown.view.container).queryByRole("textbox", {
    name: "Comment",
  });
  fireEvent.click(
    within(shown.view.container).getByRole("button", {
      name: "Make it smaller",
    }),
  );
  return [steps.includes(true), covered];
};

test("words typed into the comment on the page as a whole come back when the bubble grows over the canvas and shrinks again", async () => {
  const shown = await mounted(withThreads([]), {}, MOUSE_PIN);
  commentOn(shown);
  fireEvent.keyDown(layerOf(shown)!, { key: "Escape" });
  fireEvent.change(
    within(barOf(shown)).getByRole("textbox", { name: "Comment" }),
    { target: { value: "Half a thought" } },
  );
  const moved = coveredAndBack(shown);
  expect([
    moved,
    (
      within(shown.view.container).getByRole("textbox", {
        name: "Comment",
      }) as HTMLTextAreaElement
    ).value,
  ]).toEqual([[true, null], "Half a thought"]);
});

test("words typed into a spot's box come back when the bubble grows over the canvas and shrinks again", async () => {
  const shown = await mounted(withThreads([]), {}, MOUSE_PIN);
  commentOn(shown);
  pressAt(shown, 150, 450);
  fireEvent.change(
    within(boxOf(shown)!).getByRole("textbox", { name: "Comment" }),
    { target: { value: "Half a thought" } },
  );
  const moved = coveredAndBack(shown);
  expect([
    moved,
    (
      within(boxOf(shown)!).getByRole("textbox", {
        name: "Comment",
      }) as HTMLTextAreaElement
    ).value,
  ]).toEqual([[true, null], "Half a thought"]);
});

test("an open thread's Reply field comes next after its pin in Tab order, its last press goes on to the next pin, and Shift+Tab walks back the same way", async () => {
  const shown = await mounted(
    withThreads([
      threadAt("th-a", 20, 30, "2026-11-11T11:26:00.000Z"),
      threadAt("th-b", 50, 30, "2026-11-11T11:27:00.000Z"),
      threadAt("th-c", 80, 30, "2026-11-11T11:28:00.000Z"),
    ]),
    {},
    MOUSE_PIN,
  );
  fireEvent.click(shown.card);
  const pins = [
    ...shown.view.container.querySelectorAll<HTMLElement>("[data-spot-pin]"),
  ];
  fireEvent.click(pins[0]!, { detail: 0 });
  const reply = within(boxOf(shown)!).getByRole("textbox", { name: "Reply" });
  const last = within(boxOf(shown)!).getByRole("button", {
    name: "Delete this comment",
  });
  const tabbed = (from: HTMLElement, shiftKey: boolean) => {
    from.focus();
    fireEvent.keyDown(from, { key: "Tab", shiftKey });
    return document.activeElement;
  };
  expect([
    tabbed(pins[0]!, false) === reply,
    tabbed(reply, true) === pins[0],
    tabbed(last, false) === pins[1],
    tabbed(pins[1]!, true) === last,
  ]).toEqual([true, true, true, true]);
});

const pinSeenOn = (shown: Mounted): Box => {
  const camera = cameraOn(shown);
  const pin =
    shown.view.container.querySelector<HTMLElement>("[data-spot-pin]")!;
  const across =
    SEEN_PIN * Number(pin.style.getPropertyValue("--pin-grow")) * camera.scale;
  return {
    x: camera.x + Number.parseFloat(pin.style.left) * camera.scale,
    y: camera.y + Number.parseFloat(pin.style.top) * camera.scale - across,
    width: across,
    height: across,
  };
};

const overlapArea = (one: Box, other: Box): number =>
  Math.max(
    0,
    Math.min(one.x + one.width, other.x + other.width) -
      Math.max(one.x, other.x),
  ) *
  Math.max(
    0,
    Math.min(one.y + one.height, other.y + other.height) -
      Math.max(one.y, other.y),
  );

const inPane = async (
  pane: { readonly width: number; readonly height: number },
  zoom: number,
  box: { readonly width: number; readonly height: number },
) => {
  const shown = await mounted(
    withThreads([]),
    {
      drawing: { x: 0, y: 0, width: 600, height: 900 },
      card: { x: 0, y: 0, width: 600, height: 900 },
    },
    TOUCH_PIN,
  );
  const sized = shown.scroll.sizeOf;
  shown.scroll.sizeOf = (element) =>
    element.hasAttribute("data-spot-box") ||
    element.hasAttribute("data-spot-held")
      ? box
      : sized(element);
  shown.scroll.wide = pane.width;
  shown.scroll.tall = pane.height;
  act(() => shown.scroll.resize());
  zoomedTo(shown, zoom);
  commentOn(shown);
  return shown;
};

const placedAt = (
  shown: Mounted,
  screen: { readonly x: number; readonly y: number },
  box: { readonly width: number; readonly height: number },
) => {
  const camera = cameraOn(shown);
  pressAt(
    shown,
    (screen.x - camera.x) / camera.scale,
    (screen.y - camera.y) / camera.scale,
  );
  const style = boxOf(shown)!.parentElement!.style;
  const tall =
    style.maxHeight === ""
      ? box.height
      : Math.min(box.height, Number.parseFloat(style.maxHeight));
  return {
    placed: {
      x: Number.parseFloat(style.left),
      y: Number.parseFloat(style.top),
      width: box.width,
      height: tall,
    },
    pin: pinSeenOn(shown),
    maxHeight: style.maxHeight,
  };
};

const insideOf = (
  box: Box,
  pane: { readonly width: number; readonly height: number },
): boolean =>
  box.x >= 8 &&
  box.y >= 8 &&
  box.x + box.width <= pane.width - 8 &&
  box.y + box.height <= pane.height - 8;

test("on the phone with the keyboard up, a tall thread's box for a pin in the middle of the card covers its pin by less than the pin's own place would, and stays in the open part", async () => {
  const pane = { width: 380, height: 400 };
  const size = { width: 300, height: 240 };
  const shown = await inPane(pane, 1, size);
  const { placed, pin } = placedAt(shown, { x: 190, y: 170 }, size);
  expect([
    overlapArea(placed, pin) < pin.width * pin.height,
    insideOf(placed, pane),
  ]).toEqual([true, true]);
});

test("on the phone with the keyboard up, a thread taller than the open part opens a box no taller than the open part, inside it", async () => {
  const pane = { width: 380, height: 400 };
  const size = { width: 300, height: 500 };
  const shown = await inPane(pane, 1, size);
  const { placed, maxHeight } = placedAt(shown, { x: 190, y: 170 }, size);
  expect([
    Number.parseFloat(maxHeight) < pane.height,
    insideOf(placed, pane),
  ]).toEqual([true, true]);
});

for (const [corner, screen] of [
  ["top-left", { x: 20, y: 70 }],
  ["top-right", { x: 270, y: 70 }],
  ["bottom-left", { x: 20, y: 240 }],
  ["bottom-right", { x: 270, y: 240 }],
] as const) {
  test(`at 207 % in a small pane, a pin at its ${corner} corner opens a box that covers the pin by less than the pin's own place would, inside the pane and no taller than it`, async () => {
    const pane = { width: 340, height: 260 };
    const size = { width: 300, height: 200 };
    const shown = await inPane(pane, 2.07, size);
    const { placed, pin, maxHeight } = placedAt(shown, screen, size);
    expect([
      Math.round(cameraOn(shown).scale * 100),
      overlapArea(placed, pin) < pin.width * pin.height,
      insideOf(placed, pane),
      Number.parseFloat(maxHeight) < pane.height,
    ]).toEqual([207, true, true, true]);
  });
}

const proposedOn = (data: Data): Data => ({
  ...data,
  tendies: data.tendies.map((one) => {
    if (one.id !== REED) return one;
    const changed = withProposal(
      one.board,
      { kind: "remove", region: "canvas" },
      {
        id: "p-reed-1",
        by: { kind: "tendy", tendy: REED },
        at: "2026-11-11T11:10:00Z",
      },
      CATALOGUE,
    );
    if (changed.kind === "refused") throw new Error(changed.reasons.join("\n"));
    return { ...one, board: changed.board };
  }),
});

test("with the comment on a proposed drawing as a whole open after Esc, its bar still holds Comment and Copy", async () => {
  const shown = await mounted(proposedOn(withThreads([])), {}, MOUSE_PIN);
  commentOn(shown);
  fireEvent.keyDown(layerOf(shown)!, { key: "Escape" });
  const bar = within(barOf(shown));
  expect([
    bar.queryByRole("textbox", { name: "Comment" }) !== null,
    bar
      .queryAllByRole("button")
      .map((press) => press.getAttribute("aria-label"))
      .filter(
        (name) => name !== null && /^(Comment on|Copy|Keep|Drop)/.test(name),
      ),
  ]).toEqual([
    true,
    ["Comment on Invoice preview", "Copy the words of Invoice preview"],
  ]);
});

test("at 50 % a pin whose box would stand right of it on its card's bar opens the box where it does not cover the bar", async () => {
  const shown = await mounted(
    withThreads([]),
    {
      drawing: { x: 0, y: 0, width: 600, height: 900 },
      card: { x: 0, y: 0, width: 600, height: 900 },
    },
    MOUSE_PIN,
  );
  zoomedTo(shown, 0.5);
  commentOn(shown);
  pressAt(shown, 60, 100);
  expect(
    crossing(
      placedBox(boxOf(shown)!, SIZES["data-spot-box"]!),
      placedBox(barOf(shown), SIZES["data-card-bar"]!),
    ),
  ).toBe(false);
});

test("a resolved thread keeps its number from the pins after it, and its number is not given to a new pin", async () => {
  const done = {
    ...threadAt("th-b", 50, 30, "2026-11-11T11:27:00.000Z"),
    resolved: {
      by: { kind: "person" as const },
      at: "2026-11-11T11:29:00.000Z",
    },
  };
  const shown = await mounted(
    withThreads([
      threadAt("th-a", 20, 30, "2026-11-11T11:26:00.000Z"),
      done,
      threadAt("th-c", 80, 30, "2026-11-11T11:28:00.000Z"),
    ]),
    {},
    MOUSE_PIN,
  );
  const before = numbered(shown);
  commentOn(shown);
  pressAt(shown, 300, 600);
  expect([before, numbered(shown)]).toEqual([
    [
      ["1", "20% 30%"],
      ["3", "80% 30%"],
    ],
    [
      ["1", "20% 30%"],
      ["3", "80% 30%"],
      ["4", "50% 66.7%"],
    ],
  ]);
});

test("a page's pins take the board's numbers, the same as the panel's rows: a comment elsewhere on the board made first leaves the page's first pin 2, and a new pin takes the next", async () => {
  const elsewhere: Thread = {
    ...threadAt("th-elsewhere", 0, 0, "2026-11-11T11:20:00.000Z"),
    about: {
      kind: "region",
      region: RegionId.spelled("plan"),
      on: { kind: "page" },
    },
  };
  const shown = await mounted(
    withThreads([
      elsewhere,
      threadAt("th-a", 20, 30, "2026-11-11T11:26:00.000Z"),
    ]),
    {},
    MOUSE_PIN,
  );
  const before = numbered(shown);
  commentOn(shown);
  pressAt(shown, 300, 600);
  expect([before, numbered(shown)]).toEqual([
    [["2", "20% 30%"]],
    [
      ["2", "20% 30%"],
      ["3", "50% 66.7%"],
    ],
  ]);
});

test("a press on a page's words names those words and the heading above them, read through the page's frame, and the Tendy gets them, never a percent", async () => {
  const shown = await mounted(withThreads([]), {}, MOUSE_PIN);
  const pressed: { at: unknown } = { at: null };
  shown.scroll.pointedAt = (document, at) => {
    pressed.at = at;
    return document.querySelectorAll("td")[2] ?? null;
  };
  commentOn(shown);
  pressAt(shown, 150, 450);
  typed(boxOf(shown)!, "Per account, not per seat.");
  fireEvent.click(
    shown.view.container.querySelector<HTMLElement>("[data-spot-pin]")!,
  );
  const draft = boxOf(shown)!.querySelector<HTMLElement>("[data-draft]")!;
  fireEvent.click(
    within(
      shown.view.container.querySelector<HTMLElement>("[data-canvas-send]")!,
    ).getByRole("button", { name: "Send" }),
  );
  expect([pressed.at, readsOf(draft), shown.sent()]).toEqual([
    { x: 150, y: 450 },
    "On the words “Credits -12.25” under “Invoice 1042, as it will print” in Invoice preview: Per account, not per seat.",
    [
      {
        letter: {
          kind: "comments",
          to: REED,
          comments: [
            {
              about: {
                kind: "page",
                page: PREVIEW,
                on: {
                  kind: "spot",
                  x: 25,
                  y: 50,
                  words: "Credits -12.25",
                  heading: "Invoice 1042, as it will print",
                },
              },
              body: "Per account, not per seat.",
            },
          ],
        },
        key: "id-2",
      },
    ],
  ]);
});

test("an open comment on a page's words stands clear of the words it is on, not only of its pin", async () => {
  const shown = await mounted(
    withThreads([]),
    {
      drawing: { x: 0, y: 0, width: 600, height: 900 },
      card: { x: 0, y: 0, width: 600, height: 900 },
    },
    MOUSE_PIN,
  );
  const row: Box = { x: 0, y: 180, width: 600, height: 40 };
  shown.scroll.pointedAt = (document) =>
    document.querySelectorAll("td")[2] ?? null;
  const boxed = shown.scroll.boxOf;
  shown.scroll.boxOf = (element) =>
    element.tagName === "TR" ? row : boxed(element);
  commentOn(shown);
  pressAt(shown, 60, 200);
  const camera = cameraOn(shown);
  const words = {
    x: camera.x + row.x * camera.scale,
    y: camera.y + row.y * camera.scale,
    width: row.width * camera.scale,
    height: row.height * camera.scale,
  };
  const open = placedBox(boxOf(shown)!, { width: 300, height: 200 });
  expect([
    crossing(open, words),
    open.x + 300 <= 1000 - 8,
    open.y >= 8,
  ]).toEqual([false, true, true]);
});

test("the comment opened by a press on a page's words heads itself with what the Tendy will read, its number only in its chip; with no words it names the card", async () => {
  const shown = await mounted(withThreads([]), {}, MOUSE_PIN);
  shown.scroll.pointedAt = (document) =>
    document.querySelectorAll("td")[2] ?? null;
  commentOn(shown);
  pressAt(shown, 150, 450);
  const worded = boxOf(shown)!.querySelector(
    "[data-composer-head]",
  )?.textContent;
  fireEvent.keyDown(
    within(boxOf(shown)!).getByRole("textbox", { name: "Comment" }),
    { key: "Escape" },
  );
  shown.scroll.pointedAt = () => null;
  commentOn(shown);
  pressAt(shown, 300, 90);
  expect([
    worded,
    boxOf(shown)!.querySelector("[data-composer-head]")?.textContent,
  ]).toEqual([
    "1On the words “Credits -12.25” under “Invoice 1042, as it will print” in Invoice preview",
    "1On Invoice preview",
  ]);
});

test("a comment closed by Esc keeps its words as a draft and closes to its pin, as the old app did: nothing of it stays open over the page", async () => {
  const shown = await mounted(withThreads([]), {}, MOUSE_PIN);
  commentOn(shown);
  pressAt(shown, 150, 450);
  const field = within(boxOf(shown)!).getByRole("textbox", { name: "Comment" });
  fireEvent.change(field, { target: { value: "Make the door blue." } });
  fireEvent.keyDown(field, { key: "Escape" });
  expect([boxOf(shown) === null, pinsOf(shown).map((pin) => pin[0])]).toEqual([
    true,
    ["1"],
  ]);
});

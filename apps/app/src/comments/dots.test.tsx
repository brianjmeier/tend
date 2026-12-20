import "../../test-support/dom";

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
  ThreadId,
  type On,
  type Thread,
} from "../../../../packages/protocol/src/index";
import {
  FIXTURE_NOW,
  fixture,
  fixtureBodies,
} from "../../../../packages/view/src/fake";
import type { Data } from "../../../../packages/view/src/index";
import { seqIds } from "../../../../packages/world/src/fake";
import { useDrafting } from "./book";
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
import {
  MOSS_GARDEN,
  recordedPresses,
} from "../../test-support/descriptions/seen-live";
import { answersBodies } from "../../test-support/pages";
import { fakeScroll } from "../../test-support/scroll";
import { listOpened as opened } from "../../test-support/comment-board";

afterEach(cleanup);

const TALK = 'root = Stack("stack", [Conversation("Talk", [Page("canvas")])])';

const NOTES = PageId.spelled("rounding-notes");

const NOTHING: Box = { x: 0, y: 0, width: 0, height: 0 };

const thread = (id: string, on: On, more: Partial<Thread>): Thread => ({
  id: ThreadId.spelled(id),
  tendy: MOSS_GARDEN,
  from: { kind: "person" },
  about: { kind: "page", page: NOTES, on },
  body: `Words of ${id}.\nA second line.`,
  at: "2026-11-11T11:20:00.000Z",
  replies: [],
  resolved: null,
  ...more,
});

const WHOLE = thread("th-whole", { kind: "page" }, {});

const ON_WORDS = thread(
  "th-words",
  { kind: "element", selector: "p:nth-of-type(1)", quote: "half to even" },
  {
    replies: [
      {
        from: { kind: "tendy", tendy: MOSS_GARDEN },
        body: "Yes, as finance asked.",
        at: "2026-11-11T11:24:00.000Z",
      },
    ],
  },
);

const ON_HEAD = thread(
  "th-head",
  { kind: "element", selector: "h1:nth-of-type(1)", quote: "Rounding" },
  {},
);

const DONE = thread(
  "th-done",
  { kind: "page" },
  { resolved: { by: { kind: "person" }, at: "2026-11-11T11:26:00.000Z" } },
);

const withThreads = (threads: readonly Thread[]): Data => {
  const data = fixture();
  return {
    ...data,
    drawn: [
      ...data.drawn,
      {
        by: MOSS_GARDEN,
        region: RegionId.spelled("canvas"),
        view: { kind: "page", tendy: MOSS_GARDEN, page: NOTES },
        made: { kind: "tendy", tendy: MOSS_GARDEN },
        at: "2026-11-11T11:19:00.000Z",
      },
    ],
    threads,
  };
};

type Stashed = (key: string) => {
  readonly read: () => string | null;
  readonly write: (text: string) => void;
};

const inMemory = (): Stashed => {
  const stashed = new Map<string, string>();
  return (key) => ({
    read: () => stashed.get(key) ?? null,
    write: (text) => void stashed.set(key, text),
  });
};

const boxKey = (element: HTMLElement): string => {
  if (element.hasAttribute("data-zoom")) return "zoom";
  return element.getAttribute("data-comment-dot") === null
    ? (element.getAttribute("data-card") ?? "")
    : `dot ${element.getAttribute("data-comment-dot")}`;
};

const mounted = async (
  first: Data,
  boxes: Readonly<Record<string, Box>>,
  stashes: Stashed = inMemory(),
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
  scroll.boxOf = (element) => boxes[boxKey(element)] ?? NOTHING;
  scroll.sizeOf = (element) =>
    element.hasAttribute("data-card-bar") ? { width: 80, height: 32 } : null;
  const recorded = recordedPresses(client.call);
  const ids = seqIds();
  const given: { set: (next: Data) => void } = { set: () => {} };
  const facts = windowFactsOn(client.call, first.pages);
  function Drawn() {
    const [shown, setShown] = useState(first);
    given.set = setShown;
    const drafting = useDrafting(client.call, ids, shown, NOWHERE);
    const window = windowOf({
      ...facts,
      scroll,
      stashes,
      comments: {
        drafting,
        threads: shown.threads,
        waiting: [],
        whoOf: (hand) =>
          hand.kind === "person"
            ? "you"
            : (shown.tendies.find(
                (one) => hand.kind === "tendy" && one.id === hand.tendy,
              )?.name ?? hand.kind),
        naming: namingIn(shown),
        now: FIXTURE_NOW,
      },
    });
    return (
      <Surface
        text={TALK}
        ports={{
          ...portsFor(
            {
              data: shown,
              now: FIXTURE_NOW,
              here: MOSS_GARDEN,
              inView: GARDEN_IN_VIEW,
            },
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
    expect(
      view.container.querySelector('[data-card="canvas"] [data-page]'),
    ).not.toBeNull(),
  );
  return { view, scroll, redrawn: (next: Data) => act(() => given.set(next)) };
};

type View = Awaited<ReturnType<typeof mounted>>["view"];

const cardOf = (view: View) =>
  view.container.querySelector<HTMLElement>('[data-card="canvas"]')!;

const pageFlow = (view: View): string => {
  const flow = cardOf(view)
    .querySelector<HTMLElement>("[data-page]")!
    .cloneNode(true) as HTMLElement;
  flow
    .querySelectorAll("[data-comment-pins], [data-pin]")
    .forEach((one) => one.remove());
  return flow.innerHTML;
};

const dotOf = (view: View, spot: string) =>
  cardOf(view).querySelector<HTMLElement>(`[data-comment-dot="${spot}"]`);

const listOpened = (view: View): HTMLElement => {
  fireEvent.click(
    within(view.container.querySelector<HTMLElement>("[data-zoom]")!).getByRole(
      "button",
      { name: "Comment mode (N)" },
    ),
  );
  return opened(view.container);
};

const rowsIn = (list: HTMLElement): readonly HTMLElement[] =>
  within(list).queryAllByRole("button", { name: /^Open comment/ });

const cameraOf = (view: View) => {
  const [x, y, scale] = (
    view.container
      .querySelector<HTMLElement>("[data-board-column]")!
      .style.transform.match(/-?[\d.]+(e-?\d+)?/g) ?? []
  ).map(Number);
  return { x: x!, y: y!, scale: scale! };
};

test("comments on a page draw nothing in the page's flow: the page's content is the same with and without them, and each thread is behind a dot", async () => {
  const shown = await mounted(withThreads([]), {});
  const before = pageFlow(shown.view);
  shown.redrawn(withThreads([WHOLE, ON_WORDS, ON_HEAD]));
  const threadsInCard = cardOf(shown.view).querySelectorAll(
    "[data-thread]",
  ).length;
  expect([
    pageFlow(shown.view) === before,
    threadsInCard,
    dotOf(shown.view, "page") !== null,
    dotOf(shown.view, "p:nth-of-type(1)") !== null,
    dotOf(shown.view, "h1:nth-of-type(1)") !== null,
  ]).toEqual([true, 0, true, true, true]);
});

test("a dot is drawn inside the thing it marks at 100 % and zoomed out: the whole page's dot in the card's head, a block's dot in that block, and its thread opens floating beside it, outside the card", async () => {
  const shown = await mounted(withThreads([WHOLE, ON_WORDS]), {
    canvas: { x: 0, y: 0, width: 600, height: 400 },
    "dot p:nth-of-type(1)": { x: 560, y: 120, width: 24, height: 24 },
  });
  const placed = () => {
    const dot = dotOf(shown.view, "p:nth-of-type(1)");
    const whole = dotOf(shown.view, "page");
    return [
      dot?.closest('[data-block="p:nth-of-type(1)"]') !== null && dot !== null,
      whole !== null && whole.closest("header") !== null,
    ];
  };
  const atFull = placed();
  fireEvent.click(shown.view.getByRole("button", { name: /^Zoom out/ }));
  const zoomedOut = placed();
  fireEvent.click(dotOf(shown.view, "p:nth-of-type(1)")!);
  const box =
    shown.view.container.querySelector<HTMLElement>("[data-dot-thread]");
  expect([
    atFull,
    zoomedOut,
    box !== null && !cardOf(shown.view).contains(box),
    box?.querySelector('[data-thread="th-words"]') !== null,
  ]).toEqual([[true, true], [true, true], true, true]);
});

test("a thread's box is headed by the words it is on, said once, not by a count; its reply field asks for a reply, and Resolve and Delete stand by the author", async () => {
  const shown = await mounted(withThreads([ON_WORDS]), {
    canvas: { x: 0, y: 0, width: 600, height: 400 },
    "dot p:nth-of-type(1)": { x: 560, y: 120, width: 24, height: 24 },
  });
  fireEvent.click(dotOf(shown.view, "p:nth-of-type(1)")!);
  const box =
    shown.view.container.querySelector<HTMLElement>("[data-dot-thread]")!;
  const head = box.querySelector<HTMLElement>("[data-dot-head]")!;
  const presses = [...box.querySelectorAll<HTMLElement>("article button")].map(
    (one) => one.getAttribute("aria-label") ?? one.textContent,
  );
  expect([
    head.textContent,
    box.textContent?.split("half to even").length,
    within(box)
      .getByRole("textbox", { name: "Reply" })
      .getAttribute("placeholder"),
    presses,
    head.classList.contains("sticky"),
  ]).toEqual([
    "On the words “half to even”",
    2,
    "Reply…",
    ["Resolve", "Delete this comment", "Reply"],
    true,
  ]);
});

test("the list files the open comments under Open; resolved ones leave that group and are hidden until a press that says how many shows them", async () => {
  const shown = await mounted(withThreads([WHOLE, ON_WORDS, DONE]), {});
  const list = listOpened(shown.view);
  const sent = () =>
    within(list)
      .queryByRole("region", { name: "Open" })
      ?.querySelectorAll("[data-panel-comment]").length ?? 0;
  const first = [
    sent(),
    within(list).queryByRole("switch"),
    within(list)
      .queryByRole("button", { name: /resolved$/ })
      ?.getAttribute("aria-label"),
  ];
  fireEvent.click(
    within(list).getByRole("button", { name: /^Show \d+ resolved$/ }),
  );
  const resolvedRows = within(list)
    .getByRole("region", { name: "Resolved" })
    .querySelectorAll("[data-panel-comment]").length;
  shown.redrawn(
    withThreads([
      {
        ...WHOLE,
        resolved: { by: { kind: "person" }, at: "2026-11-11T11:27:00.000Z" },
      },
      ON_WORDS,
      DONE,
    ]),
  );
  expect([
    first,
    resolvedRows,
    sent(),
    within(list).queryByRole("button", { name: "Hide resolved" }) !== null,
  ]).toEqual([[2, null, "Show 1 resolved"], 1, 1, true]);
});

test("with no comment on the board the panel says how to leave one", async () => {
  const shown = await mounted(withThreads([]), {});
  expect(listOpened(shown.view).textContent).toContain(
    "Select words or press anywhere on the board in comment mode.",
  );
});

test("a row of the list brings a pin that was out of view into the open part, marks it open, and opens its thread in the panel, not in a box", async () => {
  const shown = await mounted(withThreads([WHOLE, ON_WORDS]), {
    canvas: { x: 0, y: 0, width: 600, height: 3000 },
    "dot p:nth-of-type(1)": { x: 560, y: 2800, width: 24, height: 24 },
  });
  const before = cameraOf(shown.view);
  const list = listOpened(shown.view);
  const row = rowsIn(list).find((one) =>
    one.textContent!.includes("Words of th-words"),
  )!;
  fireEvent.click(row);
  const camera = cameraOf(shown.view);
  const top = camera.y + 2800 * camera.scale;
  const box =
    shown.view.container.querySelector<HTMLElement>("[data-dot-thread]");
  const marked = shown.view.container
    .querySelector('[data-comment-pin="th-words"]')
    ?.getAttribute("aria-current");
  expect([
    before.y + 2800 * before.scale > 600,
    top >= 0 && top + 24 * camera.scale <= 600,
    box,
    marked,
    list.querySelector('[data-thread="th-words"]') !== null,
  ]).toEqual([true, true, null, "true", true]);
});

test("a dot whose thread holds a reply not yet opened is marked, and opening the thread clears the mark", async () => {
  const shown = await mounted(withThreads([WHOLE, ON_WORDS]), {});
  const marked = () => [
    dotOf(shown.view, "page")!.hasAttribute("data-unread"),
    dotOf(shown.view, "p:nth-of-type(1)")!.hasAttribute("data-unread"),
  ];
  const first = marked();
  fireEvent.click(dotOf(shown.view, "p:nth-of-type(1)")!);
  expect([first, marked()]).toEqual([
    [false, true],
    [false, false],
  ]);
});

test("the open thread closes with Escape and with its own Close press, and the dot gets the focus back", async () => {
  const shown = await mounted(withThreads([WHOLE]), {});
  fireEvent.click(dotOf(shown.view, "page")!);
  fireEvent.keyDown(
    shown.view.container.querySelector<HTMLElement>("[data-dot-thread]")!,
    { key: "Escape" },
  );
  const afterEscape = shown.view.container.querySelector("[data-dot-thread]");
  fireEvent.click(dotOf(shown.view, "page")!);
  fireEvent.click(
    within(
      shown.view.container.querySelector<HTMLElement>("[data-dot-thread]")!,
    ).getByRole("button", { name: "Close the comments" }),
  );
  expect([
    afterEscape,
    shown.view.container.querySelector("[data-dot-thread]"),
    document.activeElement === dotOf(shown.view, "page"),
  ]).toEqual([null, null, true]);
});

test("an open thread beside a selected card with no side free at its full height is placed once: its clamped height never moves it, frame after frame", async () => {
  const shown = await mounted(withThreads([WHOLE, ON_WORDS]), {
    canvas: { x: 0, y: 0, width: 100, height: 400 },
    "dot p:nth-of-type(1)": { x: 60, y: 76, width: 24, height: 24 },
  });
  const natural = 560;
  shown.scroll.sizeOf = (element) => {
    if (element.hasAttribute("data-card-bar")) return { width: 80, height: 32 };
    if (element.hasAttribute("data-dot-thread"))
      return {
        width: 320,
        height: Math.min(
          natural,
          Number.parseFloat(element.parentElement?.style.maxHeight ?? "") ||
            natural,
        ),
      };
    return element.hasAttribute("data-dot-held")
      ? { width: 320, height: natural }
      : null;
  };
  fireEvent.click(cardOf(shown.view));
  fireEvent.click(dotOf(shown.view, "p:nth-of-type(1)")!);
  const placed = () =>
    shown.view.container
      .querySelector<HTMLElement>("[data-dot-thread]")
      ?.parentElement?.getAttribute("style") ?? null;
  const first = placed();
  act(() => shown.scroll.resize());
  const second = placed();
  act(() => shown.scroll.resize());
  expect([first !== null, second, placed()]).toEqual([true, first, first]);
});

test("a saved record of replies read that does not decode, or storage that throws, still draws the board and reads as none read", async () => {
  const broken: Stashed = () => ({ read: () => "{not json", write: () => {} });
  const throwing: Stashed = () => ({
    read: () => {
      throw new Error("storage denied");
    },
    write: () => {
      throw new Error("storage full");
    },
  });
  const marks: (readonly boolean[])[] = [];
  for (const stashes of [broken, throwing]) {
    const shown = await mounted(withThreads([WHOLE, ON_WORDS]), {}, stashes);
    const first = dotOf(shown.view, "p:nth-of-type(1)")!.hasAttribute(
      "data-unread",
    );
    fireEvent.click(dotOf(shown.view, "p:nth-of-type(1)")!);
    marks.push([
      first,
      dotOf(shown.view, "p:nth-of-type(1)")!.hasAttribute("data-unread"),
    ]);
    cleanup();
  }
  expect(marks).toEqual([
    [true, false],
    [true, false],
  ]);
});

test("a thread does not open by itself: once its spot is resolved away, the spot coming back draws its dot closed", async () => {
  const shown = await mounted(withThreads([WHOLE, ON_WORDS]), {});
  fireEvent.click(dotOf(shown.view, "p:nth-of-type(1)")!);
  const opened =
    shown.view.container.querySelector("[data-dot-thread]") !== null;
  shown.redrawn(
    withThreads([
      WHOLE,
      {
        ...ON_WORDS,
        resolved: { by: { kind: "person" }, at: "2026-11-11T11:27:00.000Z" },
      },
    ]),
  );
  const gone = dotOf(shown.view, "p:nth-of-type(1)") === null;
  shown.redrawn(withThreads([WHOLE, ON_WORDS]));
  expect([
    opened,
    gone,
    dotOf(shown.view, "p:nth-of-type(1)")?.getAttribute("aria-expanded"),
    shown.view.container.querySelector("[data-dot-thread]") === null,
  ]).toEqual([true, true, "false", true]);
});

test("a reply that comes while its open thread is panned out of view is not read: its dot is marked", async () => {
  const shown = await mounted(
    withThreads([WHOLE, { ...ON_WORDS, replies: [] }]),
    {
      canvas: { x: 0, y: 0, width: 600, height: 400 },
      "dot p:nth-of-type(1)": { x: 560, y: 120, width: 24, height: 24 },
    },
  );
  fireEvent.click(dotOf(shown.view, "p:nth-of-type(1)")!);
  const drawn =
    shown.view.container.querySelector("[data-dot-thread]") !== null;
  fireEvent.wheel(
    shown.view.container.querySelector<HTMLElement>("[data-conversation]")!,
    { deltaX: 0, deltaY: 2000, deltaMode: 0 },
  );
  const away = shown.view.container.querySelector("[data-dot-thread]") === null;
  shown.redrawn(withThreads([WHOLE, ON_WORDS]));
  expect([
    drawn,
    away,
    dotOf(shown.view, "p:nth-of-type(1)")!.hasAttribute("data-unread"),
  ]).toEqual([true, true, true]);
});

const THREAD_SIZE = { width: 320, height: 200 };

const sizedThreads = (shown: Awaited<ReturnType<typeof mounted>>): void => {
  shown.scroll.sizeOf = (element) => {
    if (element.hasAttribute("data-card-bar")) return { width: 80, height: 32 };
    return element.hasAttribute("data-dot-thread") ||
      element.hasAttribute("data-dot-held")
      ? THREAD_SIZE
      : null;
  };
};

test("a dot in the band beside the zoom bar, outside the open part, opens its thread with one press: the press brings the dot in first", async () => {
  const drawn: boolean[] = [];
  for (const below of [6, 26]) {
    const boxes: Record<string, Box> = {
      canvas: { x: 0, y: 0, width: 600, height: 700 },
      zoom: { x: 0, y: 560, width: 300, height: 40 },
    };
    const shown = await mounted(withThreads([WHOLE, ON_WORDS]), boxes);
    sizedThreads(shown);
    const camera = cameraOf(shown.view);
    boxes["dot p:nth-of-type(1)"] = {
      x: 560,
      y: (560 + below - camera.y) / camera.scale,
      width: 24,
      height: 24,
    };
    fireEvent.click(dotOf(shown.view, "p:nth-of-type(1)")!);
    drawn.push(
      shown.view.container.querySelector("[data-dot-thread]") !== null,
    );
    cleanup();
  }
  expect(drawn).toEqual([true, true]);
});

test("a block's dot stands in the block's own right gutter, inside its card, so nothing beside the card covers it, and nothing between the dot and the card clips it", async () => {
  const shown = await mounted(withThreads([WHOLE, ON_WORDS]), {});
  const dot = dotOf(shown.view, "p:nth-of-type(1)")!;
  const card = cardOf(shown.view);
  const clipping: string[] = [];
  for (
    let at = dot.parentElement;
    at !== null && at !== card;
    at = at.parentElement
  )
    clipping.push(
      ...[...at.classList].filter((one) => one.startsWith("overflow-")),
    );
  const pins = dot.closest("[data-comment-pins]")!;
  expect([
    clipping,
    pins.className
      .split(" ")
      .filter((one) => ["left-full", "right-1"].includes(one)),
    pins.parentElement!.closest("[data-block]")!.className.includes("pr-8"),
  ]).toEqual([[], ["right-1"], true]);
});

test("the panel quotes the page as written, wraps every line, and names what a resolved comment is on the same way", async () => {
  const shown = await mounted(withThreads([WHOLE, ON_HEAD, DONE]), {});
  const list = listOpened(shown.view);
  const head = rowsIn(list).find((one) =>
    one.textContent!.includes("Words of th-head"),
  )!;
  const whole = rowsIn(list).find((one) =>
    one.textContent!.includes("Words of th-whole"),
  )!;
  fireEvent.click(
    within(list).getByRole("button", { name: /^Show \d+ resolved$/ }),
  );
  const resolved = rowsIn(list).find((one) =>
    one.textContent!.includes("Words of th-done"),
  )!;
  const placeOf = (row: HTMLElement): string =>
    row.querySelector("[data-panel-words]")!.previousElementSibling!
      .textContent!;
  expect([
    head.getAttribute("aria-label")!.includes("“Rounding”"),
    list.querySelectorAll(".truncate").length,
    placeOf(resolved) === placeOf(whole),
  ]).toEqual([true, 0, true]);
});

const pinsAt = (
  view: View,
  spot: string,
): readonly (readonly [string, string, string])[] =>
  [
    ...cardOf(view).querySelectorAll<HTMLElement>(
      `[data-comment-pins="${spot}"] [data-comment-pin]`,
    ),
  ].map((pin) => [
    pin.textContent ?? "",
    pin.getAttribute("data-state") ?? "",
    pin.getAttribute("aria-label") ?? "",
  ]);

test("each comment is its own numbered pin, numbered in the board's order, so one number names one comment on the board and in the panel", async () => {
  const later = thread(
    "th-second",
    { kind: "element", selector: "p:nth-of-type(1)", quote: "half to even" },
    { at: "2026-11-11T11:25:00.000Z" },
  );
  const shown = await mounted(withThreads([WHOLE, ON_WORDS, later]), {});
  const onWords = pinsAt(shown.view, "p:nth-of-type(1)");
  const panelNumbers = [
    ...listOpened(shown.view).querySelectorAll("[data-panel-comment]"),
  ].map((row) => [
    row.querySelector("[data-number]")?.textContent,
    row.querySelector("[data-panel-words]")?.textContent,
  ]);
  expect([
    onWords.map(([number, state]) => [number, state]),
    onWords[0]![2].startsWith(
      "Comment 2 (sent · 1 reply · a reply not yet read) on ",
    ),
    panelNumbers,
  ]).toEqual([
    [
      ["2", "sent"],
      ["3", "sent"],
    ],
    true,
    [
      ["1", "Words of th-whole.\nA second line."],
      ["2", "Words of th-words.\nA second line."],
      ["3", "Words of th-second.\nA second line."],
    ],
  ]);
});

test("crowded pins on one spot step aside 22 px each, 44 px on touch, as the old pins did", async () => {
  const later = thread(
    "th-second",
    { kind: "element", selector: "p:nth-of-type(1)", quote: "half to even" },
    { at: "2026-11-11T11:25:00.000Z" },
  );
  const shown = await mounted(withThreads([ON_WORDS, later]), {});
  const pins = [
    ...cardOf(shown.view).querySelectorAll<HTMLElement>(
      '[data-comment-pins="p:nth-of-type(1)"] [data-comment-pin]',
    ),
  ];
  const holder = cardOf(shown.view).querySelector<HTMLElement>(
    '[data-comment-pins="p:nth-of-type(1)"]',
  )!;
  expect([
    pins.map((pin) => pin.style.getPropertyValue("--pin-index")),
    ["[--pin-step:22px]", "touch:[--pin-step:44px]"].every((one) =>
      holder.classList.contains(one),
    ),
  ]).toEqual([["0", "1"], true]);
});

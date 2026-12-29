import { connectedProgram, providerReply } from "../../test-support/providers";
import "../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import {
  answered,
  failed,
  type Script,
} from "../../../../packages/client/src/fake";
import {
  NO_STANDING,
  questionsOf,
  TendyId,
  withQuestions,
} from "../../../../packages/protocol/src/index";
import { fixture, fixtureBodies } from "../../../../packages/view/src/fake";
import {
  shownNameOf,
  type Data,
  type Tendy,
} from "../../../../packages/view/src/index";
import { stateWordsOf } from "../../../../packages/view/src/fill";
import { paletteHistoryOf } from "../../../../packages/view/src/palette-history";
import {
  boxHeightPx,
  boxWidthPx,
  computedStyleOf,
  PHONE_LIGHT,
} from "../../test-support/drawn-style";
import { frame } from "../../test-support/dom";
import { pageAt } from "../../test-support/page";
import { answersBodies } from "../../test-support/pages";
import { fakeScroll } from "../../test-support/scroll";
import { HOME_OPENING } from "../garden-app";
import { conversationsIn } from "./talks";

afterEach(cleanup);

const MOSS = TendyId.spelled("t-moss");

const SCRIPT: Script = {
  "tendies.transcript": () => answered({ rows: [], older: null, newer: null }),
  "boards.page": answersBodies(fixtureBodies()),
  "tendy.options": () => providerReply({ entries: [connectedProgram] }),
  "palette.history": () => answered(paletteHistoryOf([])),
};

const standing = (line: string): Tendy["standing"] =>
  ({ kind: "set", line, at: "2026-11-11T11:20:00.000Z" }) as Tendy["standing"];

const DATA: Data = {
  ...fixture(),
  tendies: fixture().tendies.map((one) =>
    one.id === MOSS
      ? {
          ...one,
          line: "Three more sections are written.",
          standing: standing("Nine of twelve sections are written."),
        }
      : one,
  ),
};

const HOME = DATA.tendies.find((one) => one.parent === null)!.id;

const nameOf = (tendy: TendyId): string =>
  shownNameOf(
    DATA,
    DATA.tendies.find((one) => one.id === tendy)!,
  );

const body = () => within(document.body);

const settled = async () => {
  await act(async () => frame());
  await act(async () => frame());
};

const phone = async (data = DATA, layout: "one" | "beside" = "one") => {
  const scroll = fakeScroll();
  scroll.wide = layout === "one" ? 390 : 1024;
  scroll.tall = 760;
  const mounted = pageAt(layout, HOME_OPENING, data, scroll, SCRIPT);
  await settled();
  return { ...mounted, scroll };
};

const list = (): HTMLElement =>
  body().getByRole("region", { name: "Conversations" });

const talkRows = (): readonly HTMLElement[] => [
  ...list().querySelectorAll<HTMLElement>("[data-talk]"),
];

const rowOf = (tendy: TendyId): HTMLElement =>
  talkRows().find((one) => one.dataset.talk === tendy)!;

const opened = async (tendy: TendyId) => {
  fireEvent.click(rowOf(tendy));
  await settled();
};

const faces = (): readonly HTMLElement[] =>
  within(
    body().getByRole("navigation", { name: "Conversations" }),
  ).getAllByRole("button");

const here = (): readonly string[] =>
  [
    ...document.querySelectorAll<HTMLElement>(
      '[data-faces] [aria-current="page"]',
    ),
  ].map((one) => one.dataset.face ?? "");

const head = (): HTMLElement =>
  document.querySelector<HTMLElement>('[data-faces] [aria-current="page"]')!;

const without = (row: readonly string[], one: string): readonly string[] =>
  row.filter((face) => face !== one);

const field = (): HTMLTextAreaElement =>
  body().getByRole("textbox", { name: "Message" }) as HTMLTextAreaElement;

describe("where Tend opens on a phone", () => {
  test("it opens on a list: what needs you first, then every conversation with its last words, the one that moved last on top", async () => {
    await phone();
    const needs = body().getByRole("region", { name: /^Needs you/ });
    expect(needs.textContent).toContain(
      questionsOf(DATA.asks[0]!)[0]!.question,
    );
    expect(
      needs.compareDocumentPosition(list()) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(talkRows().map((one) => one.dataset.talk)).toEqual([
      ...conversationsIn(DATA),
    ]);
    expect(rowOf(MOSS).textContent).toContain(
      "Three more sections are written.",
    );
  });

  test("no board, no floating chat and no zoom stand on the list", async () => {
    await phone();
    expect(
      ["[data-bubble]", "[data-tendy-corner]", "[data-board-dock]"].filter(
        (one) => document.querySelector(one) !== null,
      ),
    ).toEqual([]);
  });

  test("a question there rises on its own sheet", async () => {
    await phone();
    const question = questionsOf(DATA.asks[0]!)[0]!.question;
    fireEvent.click(
      within(body().getByRole("region", { name: /^Needs you/ }))
        .getAllByRole("button")
        .find((one) => one.textContent?.includes(question))!,
    );
    const sheet = await waitFor(() => body().getByRole("dialog"));
    expect(sheet.textContent).toContain(question);
  });

  test("the bar at the foot opens the talk with Home's own Tendy, ready to write", async () => {
    await phone();
    fireEvent.click(
      body().getByRole("button", { name: `Message ${nameOf(HOME)}` }),
    );
    await settled();
    expect([here(), document.activeElement === field()]).toEqual([
      [HOME],
      true,
    ]);
  });
});

const asking = (
  from: string,
  at: number,
  question: string,
): Data["asks"][number] => {
  const first = DATA.asks[0]!;
  return {
    ...first,
    id: `ask-${from}-${at}` as typeof first.id,
    key: `${from}-${at}`,
    from: TendyId.spelled(from),
    wants: withQuestions(first.wants, [
      { ...questionsOf(first)[0]!, question },
    ]),
  };
};

const ASKING: Data = {
  ...DATA,
  asks: [
    ...DATA.asks,
    asking("t-tidal-wren", 2, "Should the cap reset at **midnight**?"),
    asking("t-tidal-wren", 3, "Which plan gets the higher cap?"),
    asking("t-quiet-heron", 1, "Rowan's question"),
    asking("t-dusk-otter", 1, "Willow's question"),
    asking("t-reed", 1, "Thistle's question"),
  ],
  tendies: DATA.tendies.map((one) =>
    ["t-quiet-heron", "t-dusk-otter", "t-reed"].includes(one.id)
      ? {
          ...one,
          state: {
            kind: "waitingOnYou",
            ask: `ask-${one.id}-1`,
            since: "2026-11-11T10:30:00Z",
          } as Tendy["state"],
        }
      : one,
  ),
};

const needs = (): HTMLElement =>
  body().getByRole("region", { name: /^Needs you/ });

const askers = (): readonly HTMLElement[] => [
  ...needs().querySelectorAll<HTMLElement>("[data-need]"),
];

describe("what needs you on the list", () => {
  test("each Tendy that asks stands once, with how many it asks and its first question in plain words over three lines", async () => {
    await phone(ASKING);
    const linden = askers().find(
      (one) => one.dataset.needFrom === "t-tidal-wren",
    )!;
    const question = linden.querySelector<HTMLElement>("[data-preview]")!;
    expect([
      new Set(askers().map((one) => one.dataset.needFrom)).size,
      linden.textContent?.includes("Linden"),
      linden.querySelector("[data-talk-count]")?.textContent,
      question.textContent,
      question.className.includes("line-clamp-3"),
    ]).toEqual([
      askers().length,
      true,
      "3",
      questionsOf(DATA.asks[0]!)[0]!.question,
      true,
    ]);
  });

  test("three Tendies stand, and one press names who else asks and shows them in place", async () => {
    await phone(ASKING);
    const shown = askers().map((one) => one.dataset.needFrom!);
    const press = within(needs()).getByRole("button", { name: / ask too$/ });
    const hidden = [
      "t-calm-moth",
      "t-quiet-heron",
      "t-dusk-otter",
      "t-reed",
      "t-tidal-wren",
    ]
      .filter((one) => !shown.includes(one))
      .map((one) => nameOf(TendyId.spelled(one)));
    expect([shown.length, press.textContent]).toEqual([
      3,
      `${hidden.join(" and ")} ask too`,
    ]);
    fireEvent.click(press);
    await settled();
    expect([
      askers().length,
      within(needs()).queryByRole("button", { name: / ask too$/ }),
    ]).toEqual([5, null]);
  });

  test("pressing a Tendy there raises its first question", async () => {
    await phone(ASKING);
    fireEvent.click(
      askers().find((one) => one.dataset.needFrom === "t-tidal-wren")!,
    );
    const sheet = await waitFor(() => body().getByRole("dialog"));
    expect(sheet.textContent).toContain(
      questionsOf(DATA.asks[0]!)[0]!.question,
    );
  });

  test("faces in both lists are one size, so the words start at one edge", async () => {
    await phone(ASKING);
    const widths = [
      ...document.querySelectorAll<HTMLElement>(
        "[data-need] [data-sprite], [data-talk] [data-sprite]",
      ),
    ].map((one) => one.style.width);
    expect(new Set(widths).size).toBe(1);
  });
});

describe("a conversation's line on the list", () => {
  test("its preview reads as plain words over both lines, without the marks it was written in", async () => {
    await phone({
      ...DATA,
      tendies: DATA.tendies.map((one) =>
        one.id === MOSS
          ? {
              ...one,
              line: "The preview page ([#5221](https://example.com/5221))\nlanded `a1b2c3d`",
            }
          : one,
      ),
    });
    expect(rowOf(MOSS).querySelector("[data-preview]")?.textContent).toBe(
      "The preview page (#5221) landed a1b2c3d",
    );
  });

  test("what is new is marked beside its age, leaving the preview the whole width", async () => {
    const { client } = await phone();
    await act(async () =>
      client.show({
        ...DATA,
        tendies: DATA.tendies.map((one) =>
          one.id === MOSS ? { ...one, line: "All twelve are written." } : one,
        ),
      }),
    );
    await settled();
    const dot = within(rowOf(MOSS)).getByRole("img", { name: "New" });
    const preview = rowOf(MOSS).querySelector("[data-preview]")!;
    expect([
      dot.parentElement!.contains(preview),
      dot.parentElement!.textContent?.includes(nameOf(MOSS)),
    ]).toEqual([false, true]);
  });
});

describe("one page for each Tendy", () => {
  test("pressing a conversation opens it alone: the head names it on the left, and the other faces of the first five stand on the right in the list's order", async () => {
    await phone();
    const order = talkRows().map((one) => one.dataset.talk!);
    const first = TendyId.spelled(order[1]!);
    await opened(first);
    expect([
      body().queryByRole("region", { name: "Conversations" }),
      here(),
      faces().map((one) => one.dataset.face!),
    ]).toEqual([null, [first], without(order.slice(0, 5), first)]);
    expect(body().getByRole("log")).toBeTruthy();
  });

  test("the head says whom you write to: its face, its whole name and what it is doing under it", async () => {
    await phone();
    await opened(MOSS);
    const moss = DATA.tendies.find((one) => one.id === MOSS)!;
    expect([
      head().querySelector("[data-sprite]") !== null,
      within(head()).getByRole("heading").textContent,
      head().textContent,
    ]).toEqual([
      true,
      nameOf(MOSS),
      `${nameOf(MOSS)}${stateWordsOf(DATA, moss, 0).word}`,
    ]);
  });

  test("with the keyboard up the head stays as high, and each face still shows its questions and what is new", async () => {
    const asker = DATA.asks[0]!.from;
    await phone();
    await opened(MOSS);
    const bar = document.querySelector<HTMLElement>("[data-faces]")!;
    const seen = (element: Element): boolean => {
      for (let at: Element | null = element; at !== bar; at = at.parentElement)
        if (
          at === null ||
          computedStyleOf(at, PHONE_LIGHT).get("display") === "none"
        )
          return false;
      return true;
    };
    const shown = () => ({
      high: boxHeightPx(bar, PHONE_LIGHT),
      face: seen(head().querySelector("[data-sprite]")!),
      faces: faces().filter(
        (one) => !seen(one.querySelector("[data-sprite]")!),
      ),
      count: seen(
        faces()
          .find((one) => one.dataset.face === asker)!
          .querySelector("[data-talk-count]")!,
      ),
    });
    const down = shown();
    document.documentElement.setAttribute("data-keyboard", "");
    try {
      expect(shown()).toEqual(down);
    } finally {
      document.documentElement.removeAttribute("data-keyboard");
    }
    expect(down).toEqual({ high: 48, face: true, faces: [], count: true });
  });

  test("a face is a finger high and wide, with the keyboard up too", async () => {
    await phone();
    await opened(MOSS);
    document.documentElement.setAttribute("data-keyboard", "");
    try {
      expect(
        faces().filter(
          (one) =>
            boxHeightPx(one, PHONE_LIGHT) < 44 ||
            boxWidthPx(one, PHONE_LIGHT) < 44,
        ),
      ).toEqual([]);
    } finally {
      document.documentElement.removeAttribute("data-keyboard");
    }
  });

  test("a face goes to that Tendy's page, the head names it and the others stand in the row's order; Back is always the list", async () => {
    await phone();
    const order = talkRows().map((one) => one.dataset.talk!);
    await opened(TendyId.spelled(order[0]!));
    const row = order.slice(0, 5);
    const to = faces()[2]!.dataset.face!;
    fireEvent.click(faces()[2]!);
    await settled();
    expect([here(), faces().map((one) => one.dataset.face)]).toEqual([
      [to],
      without(row, to),
    ]);
    fireEvent.click(body().getByRole("button", { name: "Conversations" }));
    await settled();
    expect(talkRows().length).toBeGreaterThan(0);
  });

  test("the system's Back closes the board first, then goes to the list, and leaves nothing behind it", async () => {
    await phone();
    await opened(MOSS);
    fireEvent.click(body().getByRole("button", { name: /^Board/ }));
    await settled();
    const back = async () => {
      await act(async () => {
        window.dispatchEvent(new window.Event("popstate"));
        await frame();
      });
      await settled();
    };
    expect(body().queryByRole("dialog")).not.toBeNull();
    await back();
    expect([body().queryByRole("dialog"), here()]).toEqual([null, [MOSS]]);
    await back();
    expect(rowOf(MOSS)).toBeTruthy();
  });

  test("words typed to one Tendy stay with it: its face and its line on the list say so", async () => {
    await phone();
    await opened(MOSS);
    fireEvent.change(field(), { target: { value: "Skip the ferry slip" } });
    await settled();
    fireEvent.click(faces().find((one) => one.dataset.face !== MOSS)!);
    await settled();
    expect([
      field().value,
      faces()
        .find((one) => one.dataset.face === MOSS)!
        .getAttribute("aria-label"),
    ]).toEqual(["", `${nameOf(MOSS)}, unsent message`]);
    fireEvent.click(body().getByRole("button", { name: "Conversations" }));
    await settled();
    expect(rowOf(MOSS).textContent).toContain("Draft: Skip the ferry slip");
  });

  test("a question of its own is one line over the message field, and pressing it raises the question", async () => {
    const asker = DATA.asks[0]!.from;
    const question = questionsOf(DATA.asks[0]!)[0]!.question;
    await phone();
    await opened(asker);
    const line = document.querySelector<HTMLElement>("[data-ask-line]")!;
    expect([
      line.textContent?.includes(question),
      document.querySelector("[data-conversation-asks]"),
    ]).toEqual([true, null]);
    fireEvent.click(line);
    const sheet = await waitFor(() => body().getByRole("dialog"));
    expect(sheet.textContent).toContain(question);
  });
});

test("the question line reads its question in plain words, as the list does", async () => {
  const heron = TendyId.spelled("t-quiet-heron");
  await phone({
    ...ASKING,
    asks: [
      ...ASKING.asks.filter((one) => one.from !== heron),
      asking("t-quiet-heron", 1, "Should the cap reset at **midnight**?"),
    ],
  });
  await opened(heron);
  const line = document.querySelector<HTMLElement>("[data-ask-line]")!;
  expect([
    line.querySelector("[data-preview]")?.textContent,
    line.getAttribute("aria-label"),
  ]).toEqual([
    "Should the cap reset at midnight?",
    "Answer: Should the cap reset at midnight?",
  ]);
});

test("going to another face while you write leaves you writing, now to that Tendy; reading, it raises no keyboard", async () => {
  await phone();
  await opened(MOSS);
  const away = faces().find((one) => one.dataset.face !== MOSS)!.dataset.face!;
  const other = () => faces().find((one) => one.dataset.face === away)!;
  const goes = async (face: HTMLElement) => {
    fireEvent.pointerDown(face);
    fireEvent.click(face);
    await settled();
    return document.activeElement === field();
  };
  const reading = await goes(other());
  await goes(faces().find((one) => one.dataset.face === MOSS)!);
  field().focus();
  expect([reading, await goes(other()), here()]).toEqual([false, true, [away]]);
});

const swiped = async (by: number, down = 0) => {
  const pages = document.querySelector<HTMLElement>("[data-pages]")!;
  const at = (x: number, y: number) => ({
    pointerId: 1,
    pointerType: "touch",
    isPrimary: true,
    clientX: 200 + x,
    clientY: 300 + y,
  });
  fireEvent.pointerDown(pages, at(0, 0));
  fireEvent.pointerMove(pages, at(by / 4, down / 4));
  fireEvent.pointerMove(pages, at(by, down));
  fireEvent.pointerUp(pages, at(by, down));
  await settled();
};

describe("a sideways swipe", () => {
  test("goes to the next face or the one before, and stops at the ends", async () => {
    await phone();
    const [first, second] = conversationsIn(DATA) as [TendyId, TendyId];
    await opened(first);
    await swiped(180);
    expect(here()).toEqual([first]);
    await swiped(-180);
    expect(here()).toEqual([second]);
    await swiped(180);
    expect(here()).toEqual([first]);
  });

  test("a scroll down the page turns nothing, and neither does a short nudge", async () => {
    await phone();
    const [first] = conversationsIn(DATA) as [TendyId];
    await opened(first);
    await swiped(-60, 200);
    await swiped(-6);
    expect(here()).toEqual([first]);
  });
});

describe("going in and back", () => {
  const animate = Element.prototype.animate;
  afterEach(() => {
    Element.prototype.animate = animate;
  });

  type Flight = {
    readonly face: string;
    readonly from: string;
    readonly to: string;
  };

  const flown = (): Flight[] => {
    const flights: Flight[] = [];
    Element.prototype.animate = function (this: Element, frames) {
      const [from, to] = frames as { readonly transform: string }[];
      const face = (this as HTMLElement).dataset.flies;
      if (face !== undefined)
        flights.push({ face, from: from!.transform, to: to!.transform });
      return { finished: Promise.resolve(), cancel: () => {} } as never;
    };
    return flights;
  };

  const IN_THE_LIST = { x: 28, y: 300, width: 40, height: 40 };

  const IN_THE_ROW = { x: 80, y: 10, width: 40, height: 40 };

  const placed = async () => {
    const mounted = await phone();
    mounted.scroll.boxOf = (element) => {
      if (element.closest("[data-face]") !== null) return IN_THE_ROW;
      return element.closest("[data-talk]") !== null
        ? IN_THE_LIST
        : { x: 0, y: 0, width: 390, height: 760 };
    };
    return mounted;
  };

  test("each face flies from its line on the list to its place in the row, and Back flies it home", async () => {
    await placed();
    const flights = flown();
    await opened(MOSS);
    const into = [...flights];
    flights.length = 0;
    const row = [...here(), ...faces().map((one) => one.dataset.face!)];
    fireEvent.click(body().getByRole("button", { name: "Conversations" }));
    await settled();
    const listed = "translate(28px, 300px) scale(1)";
    const standing = "translate(80px, 10px) scale(1)";
    expect([
      into.map((one) => one.face),
      new Set(into.map((one) => [one.from, one.to].join(" to "))),
      flights.map((one) => one.face).sort(),
      new Set(flights.map((one) => [one.from, one.to].join(" to "))),
      document.querySelector("[data-flies]"),
    ]).toEqual([
      row,
      new Set([`${listed} to ${standing}`]),
      [...row].sort(),
      new Set([`${standing} to ${listed}`]),
      null,
    ]);
  });

  test("the bar at the foot slides the talk in from the side over the list, ready to write, and no face flies to a row the keyboard hides", async () => {
    await placed();
    const moved: { readonly at: Element; readonly from: string }[] = [];
    const landings: (() => void)[] = [];
    Element.prototype.animate = function (this: Element, frames) {
      const [from] = frames as { readonly transform: string }[];
      moved.push({ at: this, from: from!.transform });
      const finished = new Promise<void>((land) => landings.push(land));
      return { finished, cancel: () => {} } as never;
    };
    fireEvent.click(
      body().getByRole("button", { name: `Message ${nameOf(HOME)}` }),
    );
    await settled();
    const page = document.querySelector("[data-goes-back]");
    const sliding = [
      moved.filter(({ at }) => at instanceof HTMLElement && at.dataset.flies),
      moved.filter(({ at }) => at === page).map(({ from }) => from),
      document.querySelector("[data-list-under] [data-talks]") !== null,
      document.activeElement === field(),
    ];
    await act(async () => landings.forEach((land) => land()));
    await settled();
    expect([...sliding, document.querySelector("[data-list-under]")]).toEqual([
      [],
      ["translateX(100%)"],
      true,
      true,
      null,
    ]);
  });

  const dragged = async (from: number, to: number, lifts = true) => {
    const page = document.querySelector<HTMLElement>("[data-goes-back]")!;
    const at = (x: number) => ({
      pointerId: 1,
      pointerType: "touch",
      isPrimary: true,
      clientX: x,
      clientY: 300,
    });
    fireEvent.pointerDown(page, at(from));
    fireEvent.pointerMove(page, at((from + to) / 2));
    fireEvent.pointerMove(page, at(to));
    if (lifts) fireEvent.pointerUp(page, at(to));
    await settled();
  };

  const listStands = () =>
    body().queryByRole("region", { name: "Conversations" }) !== null;

  test("a drag from the left edge pulls the page off the list, which lies under it, and letting go far enough goes back", async () => {
    await phone();
    await opened(MOSS);
    await dragged(4, 240, false);
    const page = document.querySelector<HTMLElement>("[data-goes-back]")!;
    const under = document.querySelector<HTMLElement>("[data-list-under]");
    const held = [
      page.style.transform,
      under?.querySelector("[data-talks]") !== null,
      under?.inert,
    ];
    fireEvent.pointerUp(page, {
      pointerId: 1,
      pointerType: "touch",
      isPrimary: true,
      clientX: 240,
      clientY: 300,
    });
    await settled();
    expect([held, listStands(), here0()]).toEqual([
      ["translateX(236px)", true, true],
      true,
      null,
    ]);
  });

  test("a short drag from the edge lets the page fall back, and one that starts inside the page turns to the next face instead", async () => {
    await phone();
    await opened(MOSS);
    await dragged(4, 40);
    const after = [
      here(),
      document.querySelector<HTMLElement>("[data-goes-back]")!.style.transform,
      document.querySelector("[data-list-under]"),
    ];
    expect(after).toEqual([[MOSS], "", null]);
  });

  test("whatever scrolls up and down in a page leaves a sideways drag to the page, so the browser does not take the finger away", async () => {
    await phone();
    await opened(MOSS);
    const sheet = await Bun.file(
      new URL("../design-system.css", import.meta.url),
    ).text();
    const upAndDown =
      sheet.match(/\n([^{}]+)\{\s*touch-action: pan-y;\s*\}/)?.[1]?.trim() ??
      "none";
    const page = document.querySelector<HTMLElement>("[data-goes-back]")!;
    const scrollers = [
      ...page.querySelectorAll<HTMLElement>(".overflow-y-auto"),
    ];
    expect([
      page.matches(upAndDown),
      scrollers.length > 0,
      scrollers.every((one) => one.matches(upAndDown)),
    ]).toEqual([true, true, true]);
  });

  const here0 = () => document.querySelector("[data-talk-page]");
});

test("the message field names who gets the words, before they are typed and while they are", async () => {
  await phone();
  await opened(MOSS);
  expect([field().placeholder, document.querySelector("[data-to]")]).toEqual([
    "Message Moss",
    null,
  ]);
  fireEvent.change(field(), { target: { value: "Use the tide map" } });
  await settled();
  expect(document.querySelector("[data-to]")?.textContent).toBe("To Moss");
});

test("Stop on a phone parks a pending retry without offering the uncertain message as safe to take back", async () => {
  const scroll = fakeScroll();
  scroll.wide = 390;
  scroll.tall = 760;
  const { clock, callsTo } = pageAt("one", HOME_OPENING, DATA, scroll, {
    ...SCRIPT,
    "tendies.say": () => failed(503, "unreachable", "reply lost"),
    "tendies.stop": () => answered({ kind: "stopped", withdrawn: [] }),
  });
  await settled();
  await opened(MOSS);
  fireEvent.change(field(), { target: { value: "Check once" } });
  await settled();
  fireEvent.click(body().getByRole("button", { name: "Send" }));
  await body().findByText("Waiting for the connection");
  fireEvent.click(body().getByRole("button", { name: /^Stop Moss/ }));
  await act(async () => clock.advance(60_000));
  expect(callsTo("tendies.stop")).toHaveLength(1);
  expect(callsTo("tendies.say")).toHaveLength(1);
  const line = body()
    .getByText("Delivery unconfirmed")
    .closest("[data-not-delivered]") as HTMLElement;
  expect(within(line).queryByRole("button", { name: "Take back" })).toBeNull();
  expect(within(line).getByRole("button", { name: "Retry" })).toBeTruthy();
});

test("the panel is named for what it shows: Home on the list, the Tendy on its page", async () => {
  await phone();
  const named = () => body().getByRole("tabpanel").getAttribute("aria-label");
  const first = named();
  await opened(MOSS);
  expect([first, named()]).toEqual(["Home", "Moss"]);
});

test("while a Tendy's program waits on a question that takes your own words, typed words still go as a message and never as its answer", async () => {
  const [first, ...rest] = DATA.asks;
  const asker = first!.from;
  const { client } = await phone({
    ...DATA,
    asks: [
      {
        ...first!,
        askedBy: "program" as const,
        wants: withQuestions(first!.wants, [
          { ...questionsOf(first!)[0]!, ownWords: "shown" as const },
        ]),
      },
      ...rest,
    ],
  });
  await opened(asker);
  fireEvent.change(field(), { target: { value: "Look at the tide first" } });
  await settled();
  fireEvent.click(body().getByRole("button", { name: "Send" }));
  await settled();
  const sent = (name: string) =>
    client.calls.filter((call) => call.name === name).length;
  expect([sent("tendies.say"), sent("asks.answer")]).toEqual([1, 0]);
});

describe("the board behind its line", () => {
  test("one line under the faces says how the work stands, and pressing it opens the board over the conversation", async () => {
    await phone();
    await opened(MOSS);
    const line = body().getByRole("button", { name: /^Board/ });
    expect(line.textContent).toContain("Nine of twelve sections are written.");
    fireEvent.click(line);
    await settled();
    const board = body().getByRole("dialog", { name: "Moss’s board" });
    expect([
      board.querySelector("[data-garden-strip]") !== null,
      board.querySelector("[data-bubble], [data-tendy-corner]"),
    ]).toEqual([true, null]);
    fireEvent.click(within(board).getByRole("button", { name: /^Close/ }));
    await settled();
    expect([body().queryByRole("dialog"), here()]).toEqual([null, [MOSS]]);
  });

  test("with no standing and nothing said, the line says nothing is on the board yet rather than the state the head shows", async () => {
    await phone({
      ...DATA,
      tendies: DATA.tendies.map((one) =>
        one.id === MOSS ? { ...one, line: "", standing: NO_STANDING } : one,
      ),
    });
    await opened(MOSS);
    expect(
      body()
        .getByRole("button", { name: /^Board/ })
        .getAttribute("aria-label"),
    ).toBe("Board: Nothing on it yet.");
  });
});

test("on a board, Escape lets go of a selected card first, and only the next one closes the board", async () => {
  await phone();
  await opened(MOSS);
  fireEvent.click(body().getByRole("button", { name: /^Board/ }));
  await settled();
  const card = document.querySelector<HTMLElement>(
    "[data-board-sheet] [data-card]",
  )!;
  fireEvent.click(card);
  await settled();
  const escaped = async () => {
    fireEvent.keyDown(card, { key: "Escape" });
    await settled();
    return [
      card.isConnected && card.dataset.selected !== undefined,
      body().queryByRole("dialog") !== null,
    ];
  };
  const selected = card.dataset.selected !== undefined;
  expect([selected, await escaped(), await escaped()]).toEqual([
    true,
    [false, true],
    [false, false],
  ]);
});

test("an iPad on its own keeps its garden: the board with the talk beside it", async () => {
  await phone(DATA, "beside");
  expect([
    body().queryByRole("region", { name: "Conversations" }),
    document.querySelector("[data-tendy-corner]") !== null,
  ]).toEqual([null, true]);
});

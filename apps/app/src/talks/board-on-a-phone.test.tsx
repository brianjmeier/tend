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

import { answered, type Script } from "../../../../packages/client/src/fake";
import { KIT_VERSION } from "../../../../packages/kit/src/index";
import {
  questionsOf,
  SettingId,
  TendyId,
  withQuestions,
  type At,
  type Call,
  type Json,
} from "../../../../packages/protocol/src/index";
import {
  fixture,
  fixtureBodies,
  LEASES,
} from "../../../../packages/view/src/fake";
import type { Data } from "../../../../packages/view/src/index";
import { paletteHistoryOf } from "../../../../packages/view/src/palette-history";
import { frame } from "../../test-support/dom";
import { pageAt } from "../../test-support/page";
import { answersBodies } from "../../test-support/pages";
import { fakeScroll, type FakeScroll } from "../../test-support/scroll";
import { HOME_OPENING } from "../garden-app";

afterEach(cleanup);

const MOSS = TendyId.spelled("t-moss");

const JUNIPER = TendyId.spelled("t-juniper");

const LINDEN = TendyId.spelled("t-tidal-wren");

const SCRIPT: Script = {
  "tendies.transcript": () => answered({ rows: [], older: null, newer: null }),
  "boards.page": answersBodies(fixtureBodies()),
  "tendy.options": () => providerReply({ entries: [connectedProgram] }),
  "palette.history": () => answered(paletteHistoryOf([])),
};

const WALK = [
  'root = Stack("stack", [talk])',
  'talk = Conversation("Talk", [dry, made])',
  'dry = Card([Title("When each stretch is dry"), Text("The Narrows is dry from 09:20.")])',
  'made = Card([Title("How a page is made"), map])',
  'map = Graph("How a page is made", [["walk", "Walk the stretch", "", "", "", ""], ["write", "Write the page", "", "", "", ""], ["draw", "Draw the map", "", "", "", ""], ["photo", "Pick the photos", "", "", "", ""], ["print", "Print the sheet", "", "", "", ""]], [["walk", "write", ""], ["walk", "draw", ""], ["walk", "photo", ""], ["write", "print", ""], ["draw", "print", ""], ["photo", "print", ""]])',
].join("\n");

const drawnBy = (tendy: TendyId, text: string): Data => ({
  ...fixture(),
  descriptions: [{ tendy, text, kit: KIT_VERSION }],
});

const body = () => within(document.body);

const settled = async () => {
  await act(async () => frame());
  await act(async () => frame());
};

const ROOM = 358;

const NODE = { width: 260, height: 64 };

const phoneWide = (): FakeScroll => {
  const scroll = fakeScroll();
  scroll.wide = 390;
  scroll.tall = 760;
  scroll.placeOf = (element) =>
    element.closest("[data-drawing-room]") !== null &&
    !element.hasAttribute("data-drawing-room")
      ? NODE
      : { width: ROOM, height: 400 };
  return scroll;
};

const phone = async (data: Data) => {
  const scroll = phoneWide();
  const mounted = pageAt("one", HOME_OPENING, data, scroll, SCRIPT);
  await settled();
  return { ...mounted, scroll };
};

const boardOpened = async (tendy: TendyId): Promise<HTMLElement> => {
  fireEvent.click(
    document.querySelector<HTMLElement>(`[data-talks] [data-talk="${tendy}"]`)!,
  );
  await settled();
  fireEvent.click(body().getByRole("button", { name: /^Board/ }));
  await settled();
  return await waitFor(() =>
    document.querySelector<HTMLElement>("[data-board-sheet]")!,
  );
};

const closed = async () => {
  fireEvent.click(body().getByRole("button", { name: "Close board" }));
  await settled();
};

describe("a board on a phone", () => {
  test("is one column of cards that scrolls with its head: nothing to zoom, nothing shrunk, and no card set aside", async () => {
    const data = drawnBy(MOSS, WALK);
    await phone({
      ...data,
      tendies: data.tendies.map((one) =>
        one.id === MOSS
          ? {
              ...one,
              board: {
                ...one.board,
                places: [
                  {
                    card: { kind: "note", name: "dry" },
                    x: 1400,
                    y: 900,
                  },
                ],
              },
            }
          : one,
      ),
    });
    const board = await boardOpened(MOSS);
    const cards = [
      ...board.querySelectorAll<HTMLElement>("[data-board-column] [data-note]"),
    ];
    expect([
      cards.map((one) => one.dataset.note),
      cards.filter((one) => one.hasAttribute("data-placed")),
      board.querySelector("[data-zoom], [data-board-dock]"),
      board.querySelector<HTMLElement>("[data-board-column]")!.style.transform,
      board
        .querySelector("[data-board-column]")!
        .closest("[data-board-page]") ===
        board
          .querySelector("[data-garden-strip]")!
          .closest("[data-board-page]"),
    ]).toEqual([["dry", "made"], [], null, "", true]);
  });

  test("has a head that stays while the cards scroll, with its way out in it and over no card, and then the whole of how the work stands", async () => {
    const STANDS =
      "Nine of twelve sections are written. The printer wants everything by Friday noon, and the last three still have to be walked at low tide.";
    const data = drawnBy(MOSS, WALK);
    await phone({
      ...data,
      tendies: data.tendies.map((one) =>
        one.id === MOSS
          ? {
              ...one,
              standing: {
                kind: "set" as const,
                line: STANDS,
                at: "2026-11-11T11:20:00.000Z" as At,
              },
            }
          : one,
      ),
    });
    const board = await boardOpened(MOSS);
    const page = board.querySelector<HTMLElement>("[data-board-page]")!;
    const head = board.querySelector<HTMLElement>("[data-sheet-head]")!;
    const close = within(board).getByRole("button", { name: "Close board" });
    expect([
      head.contains(close),
      page.contains(head),
      within(head).getByRole("heading").textContent,
      board.querySelector("[data-board-standing]")?.textContent,
    ]).toEqual([true, false, "Moss", STANDS]);
  });

  test("keeps its comments in reach: a press at its foot, which lies over no card, opens them", async () => {
    const data = drawnBy(MOSS, WALK);
    await phone({
      ...data,
      threads: [
        {
          ...data.threads[0]!,
          tendy: MOSS,
          about: { kind: "part", name: "dry", on: { kind: "page" } },
          body: "Is this for spring tide too?",
          replies: [],
          resolved: null,
        },
      ],
    });
    const board = await boardOpened(MOSS);
    const press = within(board).getByRole("button", { name: "Comments" });
    const overCards = press.closest("[data-board-page]") !== null;
    fireEvent.click(press);
    await settled();
    expect([
      overCards,
      board
        .querySelector("[data-comment-panel]")
        ?.textContent?.includes("Is this for spring tide too?"),
    ]).toEqual([false, true]);
  });

  const page = () => document.querySelector<HTMLElement>("[data-board-page]")!;

  const boardAgain = async () => {
    fireEvent.click(body().getByRole("button", { name: /^Board/ }));
    await settled();
  };

  test("keeps your place on it while Tend is open, also when the board is off the page before it is put away", async () => {
    const { scroll } = await phone(drawnBy(MOSS, WALK));
    await boardOpened(MOSS);
    scroll.top = 420;
    fireEvent.scroll(page());
    scroll.top = 0;
    await closed();
    scroll.moved.length = 0;
    await boardAgain();
    expect(scroll.moved.at(-1)).toBe(420);
  });

  test("returns to your place once its drawings have taken their room, and leaves you alone once you move", async () => {
    const { scroll } = await phone(drawnBy(MOSS, WALK));
    await boardOpened(MOSS);
    scroll.top = 420;
    fireEvent.scroll(page());
    scroll.top = 0;
    await closed();
    await boardAgain();
    const returned = async () => {
      scroll.moved.length = 0;
      await act(async () => scroll.resize());
      return scroll.moved.at(-1) ?? null;
    };
    const growing = await returned();
    fireEvent.pointerDown(page());
    expect([growing, await returned()]).toEqual([420, null]);
  });
});

describe("a drawing wider than the phone", () => {
  const drawing = () =>
    body().getByRole("button", { name: "Open How a page is made" });
  const alone = () =>
    body().queryByRole("dialog", { name: "How a page is made" });

  test("is shown whole on its card, where a press on it opens it alone and Back returns to the board", async () => {
    await phone(drawnBy(MOSS, WALK));
    const board = await boardOpened(MOSS);
    const room = board.querySelector<HTMLElement>("[data-drawing-room]")!;
    const shownWhole = Number(room.dataset.scale) < 1;
    fireEvent.click(drawing());
    await settled();
    const nodes = within(alone()!).getByText("Walk the stretch");
    fireEvent.click(within(alone()!).getByRole("button", { name: "Back" }));
    await settled();
    expect([
      shownWhole,
      nodes !== null,
      alone(),
      document.querySelector("[data-board-sheet]") !== null,
      within(room).getByText("Walk the stretch") !== null,
    ]).toEqual([true, true, null, true, true]);
  });

  test("opened alone, follows a finger and grows under two", async () => {
    await phone(drawnBy(MOSS, WALK));
    await boardOpened(MOSS);
    fireEvent.click(drawing());
    await settled();
    const world = alone()!.querySelector<HTMLElement>("[data-alone-drawing]")!;
    const ground = world.parentElement!;
    const standsAt = () => {
      const [x, y, scale] = [
        ...world.style.transform.matchAll(/-?\d+(?:\.\d+)?/g),
      ].map(Number);
      return { x: x!, y: y!, scale: scale! };
    };
    const finger = (pointerId: number, clientX: number, clientY: number) => ({
      pointerId,
      pointerType: "touch",
      button: 0,
      clientX,
      clientY,
    });
    const first = standsAt();
    fireEvent.pointerDown(ground, finger(1, 300, 400));
    fireEvent.pointerMove(ground, finger(1, 200, 360));
    fireEvent.pointerUp(ground, finger(1, 200, 360));
    const dragged = standsAt();
    fireEvent.pointerDown(ground, finger(1, 150, 400));
    fireEvent.pointerDown(ground, finger(2, 250, 400));
    fireEvent.pointerMove(ground, finger(1, 100, 400));
    fireEvent.pointerMove(ground, finger(2, 300, 400));
    const pinched = standsAt();
    expect([
      dragged.x - first.x,
      dragged.y - first.y,
      Math.round((pinched.scale / dragged.scale) * 100),
    ]).toEqual([-100, -40, 200]);
  });

  test("is left as it is when it fits", async () => {
    await phone(
      drawnBy(
        MOSS,
        WALK.replace(
          /^map = .*$/m,
          'map = Graph("One step", [["walk", "Walk", "", "", "", ""]], [])',
        ),
      ),
    );
    const board = await boardOpened(MOSS);
    expect([
      board.querySelector<HTMLElement>("[data-drawing-room]")!.dataset.scale,
      within(board).queryByRole("button", { name: /^Open One step/ }),
    ]).toEqual(["1", null]);
  });
});

describe("rows on a phone's board", () => {
  const TABLES = [
    'root = Stack("stack", [talk])',
    'talk = Conversation("Talk", [dry])',
    'dry = Card([Title("Tides"), Table("When each stretch is dry", ["Stretch", "Dry", "Bring"], [["The Narrows", "09:20 to 14:50", "Boots"], ["Kelp Beach", "08:40 to 15:30", ""]], false), Table("Gates", ["Gate", "Open"], [["North Wall", ["always", "good"]]], false)])',
  ].join("\n");

  test("a table's row is its first word and then the rest under it, each with the heading it had, so nothing is cut off or scrolls sideways", async () => {
    await phone(drawnBy(MOSS, TABLES));
    const board = await boardOpened(MOSS);
    expect([
      board.querySelector("[data-board-column] table"),
      [...board.querySelectorAll("[data-table-rows]")].map((table) =>
        [...table.querySelectorAll(":scope > li")].map((row) =>
          [...row.querySelectorAll("[data-cell]")].map(
            (cell) => cell.textContent,
          ),
        ),
      ),
    ]).toEqual([
      null,
      [
        [
          ["The Narrows", "Dry 09:20 to 14:50", "Bring Boots"],
          ["Kelp Beach", "Dry 08:40 to 15:30"],
        ],
        [["North Wall", "Open always"]],
      ],
    ]);
  });

  const row = (id: string, group: string, tone: "plain" | "ok"): Json => ({
    id,
    title: id,
    end: "",
    word: null,
    tone,
    press: null,
    also: null,
    address: null,
    opens: null,
    asks: null,
    group,
    tags: [],
    progress: null,
  });

  const listing = (value: Json): Data => {
    const data = drawnBy(
      MOSS,
      'root = Stack("stack", [talk])\ntalk = Conversation("Talk", [Columns("databases")])',
    );
    return {
      ...data,
      tendies: data.tendies.map((one) =>
        one.id === MOSS
          ? {
              ...one,
              board: data.tendies.find((held) => held.id === JUNIPER)!.board,
              readings: [
                {
                  source: { name: LEASES, params: {} },
                  every: 60_000,
                  read: {
                    at: "2026-11-11T11:30:00.000Z",
                    kind: "read" as const,
                    value,
                  },
                },
              ],
            }
          : one,
      ),
    };
  };

  test("columns stand one under another, and rows that are all well stay in view, since only their source knows whether they are finished", async () => {
    await phone(
      listing({
        from: "Orchard",
        groups: [
          { name: "To walk", waits: false },
          { name: "Boats", waits: false },
        ],
        items: [
          row("Sandpiper Bay", "To walk", "plain"),
          row("Harbour Office", "Boats", "ok"),
          row("Rope Works", "Boats", "ok"),
        ],
      }),
    );
    const board = await boardOpened(MOSS);
    const rowsIn = (name: string) =>
      [
        ...board.querySelectorAll<HTMLElement>(
          `[data-group="${name}"] [data-card]`,
        ),
      ].map((one) => one.dataset.card);
    expect([rowsIn("To walk"), rowsIn("Boats")]).toEqual([
      ["Sandpiper Bay"],
      ["Harbour Office", "Rope Works"],
    ]);
  });
});

describe("what needs you, on a phone's board", () => {
  const LONG =
    "Which of the two front pages should the walk open with, now that the printer wants the whole sheet by Friday noon and three of the twelve sections still have to be walked?";
  const [CAP, GATE] = fixture().asks as [Call, Call];
  const ASKED: Data = {
    ...fixture(),
    waiting: [],
    asks: [
      {
        ...CAP,
        wants: withQuestions(CAP.wants, [
          { ...questionsOf(CAP)[0]!, question: LONG },
        ]),
      },
      GATE,
    ],
  };

  test("comes first, as one short line that opens the question on its sheet, with no answer drawn on the board", async () => {
    await phone(ASKED);
    const board = await boardOpened(LINDEN);
    const lines = [...board.querySelectorAll<HTMLElement>("[data-call-line]")];
    const cards = board.querySelectorAll(
      "[data-board-column] [data-card], [data-board-column] [data-kit-card]",
    );
    expect([
      lines.length,
      lines[0]?.querySelector("[data-preview]")?.textContent,
      board.querySelector("[role=radio], textarea"),
      cards[0]?.contains(lines[0]!),
    ]).toEqual([1, LONG, null, true]);
    fireEvent.click(lines[0]!.querySelector("button") ?? lines[0]!);
    await settled();
    expect(
      document.querySelector("[data-question-sheet] [data-answering]"),
    ).not.toBeNull();
  });

  test("a shared map opens from one line rather than putting its editor on the board", async () => {
    const map = { name: "Access review", garden: MOSS, after: null };
    await phone({
      ...ASKED,
      asks: [
        { ...CAP, map },
        { ...GATE, from: TendyId.spelled("t-quiet-heron"), map },
      ],
    });
    const board = await boardOpened(LINDEN);
    const line = within(board).getByRole("button", { name: "Access review" });
    expect(
      within(board).queryByRole("group", { name: "Question map" }),
    ).toBeNull();
    fireEvent.click(line);
    await settled();
    const sheet = document.querySelector<HTMLElement>("[data-question-sheet]")!;
    expect(
      within(sheet).getByRole("group", { name: "Question map" }).textContent,
    ).toContain("Rowan");
  });

  test("opens in its place when no sheet can answer it, such as a change to settings", async () => {
    const SAVES: Call = {
      ...CAP,
      askedBy: "proposal",
      wants: withQuestions(CAP.wants, [
        {
          ...questionsOf(CAP)[0]!,
          question: "Change 1 setting in Home",
          options: [
            { label: "Save", consequence: "", lean: false, whole: null },
            { label: "Drop", consequence: "", lean: false, whole: null },
          ],
          ownWords: "each option",
          settings: {
            kind: "garden",
            garden: JUNIPER,
            rows: [
              {
                kind: "setting",
                id: SettingId.spelled("gate.safety"),
                value: "yolo",
                now: "Reviews each call",
                says: null,
              },
            ],
          },
        },
      ]),
    };
    await phone({ ...ASKED, asks: [SAVES] });
    const board = await boardOpened(LINDEN);
    const save = () => within(board).queryByRole("button", { name: "Save" });
    const before = save();
    fireEvent.click(board.querySelector<HTMLElement>("[data-call-line]")!);
    await settled();
    expect([before, save() !== null]).toEqual([null, true]);
  });

  test("is one short line under the garden that asks, too", async () => {
    await phone(ASKED);
    fireEvent.click(document.querySelector<HTMLElement>("[data-home-bar]")!);
    await settled();
    fireEvent.click(body().getByRole("button", { name: /^Board/ }));
    await settled();
    const needs = [
      ...document.querySelectorAll<HTMLElement>(
        "[data-board-sheet] [data-need=you]",
      ),
    ];
    expect([
      needs.length > 0,
      needs.filter((one) => one.querySelector("[data-preview]") === null),
    ]).toEqual([true, []]);
  });
});

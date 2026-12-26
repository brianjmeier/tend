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
import {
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
import { paletteHistoryOf } from "../../../../packages/view/src/palette-history";
import { boxHeightPx, PHONE_LIGHT } from "../../test-support/drawn-style";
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
  "tendies.picks": () => answered({ entries: [], ladders: ["agents"] }),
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
  return mounted;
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
  faces()
    .filter((one) => one.getAttribute("aria-current") === "page")
    .map((one) => one.dataset.face ?? "");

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

describe("one page for each Tendy", () => {
  test("pressing a conversation opens it alone, its face marked among at most five, in the list's order", async () => {
    await phone();
    const order = talkRows().map((one) => one.dataset.talk!);
    const first = TendyId.spelled(order[1]!);
    await opened(first);
    expect([
      body().queryByRole("region", { name: "Conversations" }),
      here(),
      faces().map((one) => one.dataset.face!),
    ]).toEqual([null, [first], order.slice(0, 5)]);
    expect(body().getByRole("log")).toBeTruthy();
  });

  test("a face is a finger high however little it shows, so it still is one with the keyboard up", async () => {
    await phone();
    await opened(MOSS);
    expect(faces().filter((one) => boxHeightPx(one, PHONE_LIGHT) < 44)).toEqual(
      [],
    );
  });

  test("a face goes to that Tendy's page and the faces keep their places; Back is always the list", async () => {
    await phone();
    const order = talkRows().map((one) => one.dataset.talk!);
    await opened(TendyId.spelled(order[0]!));
    const standingFaces = faces().map((one) => one.dataset.face);
    fireEvent.click(faces()[2]!);
    await settled();
    expect([here(), faces().map((one) => one.dataset.face)]).toEqual([
      [order[2]!],
      standingFaces,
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
        .querySelector('[aria-label="Unsent message"]') !== null,
    ]).toEqual(["", true]);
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

test("going to another face while you write leaves you writing, now to that Tendy; reading, it raises no keyboard", async () => {
  await phone();
  await opened(MOSS);
  const other = () => faces().find((one) => one.dataset.face !== MOSS)!;
  const goes = async (face: HTMLElement) => {
    fireEvent.pointerDown(face);
    fireEvent.click(face);
    await settled();
    return document.activeElement === field();
  };
  const reading = await goes(other());
  await goes(faces().find((one) => one.dataset.face === MOSS)!);
  field().focus();
  expect([reading, await goes(other()), here()]).toEqual([
    false,
    true,
    [other().dataset.face!],
  ]);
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

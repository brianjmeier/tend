import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react";

import { TendyId } from "../../../../packages/protocol/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import { boardWith } from "../../test-support/comment-board";

afterEach(cleanup);

const WILLOW = TendyId.spelled("t-dusk-otter");

const FERN = TendyId.spelled("t-fern");

type Board = Awaited<ReturnType<typeof boardWith>>;

const modePress = (board: Board): HTMLElement =>
  within(
    board.view.container.querySelector<HTMLElement>("[data-zoom]")!,
  ).getByRole("button", { name: "Comment mode (N)" });

const on = (board: Board): string | null =>
  modePress(board).getAttribute("aria-pressed");

const ground = (board: Board): HTMLElement =>
  board.view.container.querySelector<HTMLElement>("[data-conversation]")!;

const blocks = (board: Board): readonly HTMLElement[] => [
  ...board.view.container.querySelectorAll<HTMLElement>("[data-block]"),
];

const working = (board: Board): HTMLElement =>
  board.view.container.querySelector<HTMLElement>(
    '[data-card="Working here"]',
  )!;

const page = (board: Board): HTMLElement =>
  board.view.container.querySelector<HTMLElement>('[data-card="canvas"]')!;

const composer = (board: Board): HTMLElement | null =>
  board.view.container.ownerDocument.querySelector<HTMLElement>(
    "[data-composer]",
  );

const typeIn = (board: Board, words: string): void => {
  fireEvent.change(
    within(composer(board)!).getByRole("textbox", { name: "Comment" }),
    { target: { value: words } },
  );
};

const add = (board: Board, words: string): void => {
  typeIn(board, words);
  fireEvent.keyDown(
    within(composer(board)!).getByRole("textbox", { name: "Comment" }),
    { key: "Enter", metaKey: true },
  );
};

const unsentLine = (board: Board): string =>
  board.view.container.querySelector("[data-comment-panel], [data-comment-bar]")
    ?.textContent ?? "";

test("N turns the comment mode on, shown pressed in the zoom bar with a crosshair over the board; Esc leaves it, and so does the press", async () => {
  const board = await boardWith(fixture(), WILLOW, {}, 1440);
  const before = on(board);
  fireEvent.keyDown(document.body, { key: "n" });
  const keyed = [on(board), ground(board).hasAttribute("data-commenting")];
  fireEvent.keyDown(document.body, { key: "Escape" });
  const escaped = on(board);
  fireEvent.click(modePress(board));
  const pressed = on(board);
  fireEvent.click(modePress(board));
  expect([
    before,
    keyed,
    escaped,
    pressed,
    on(board),
    ground(board).hasAttribute("data-commenting"),
  ]).toEqual(["false", ["true", true], "false", "true", "false", false]);
});

test("in the mode one press on a block opens its composer at once, and after Add the mode stays: the next press opens the next comment", async () => {
  const board = await boardWith(fixture(), WILLOW, {}, 1440);
  fireEvent.keyDown(document.body, { key: "n" });
  fireEvent.click(blocks(board)[1]!);
  const first = composer(board) !== null;
  add(board, "Say which review.");
  fireEvent.click(blocks(board)[2]!);
  const second = composer(board) !== null;
  add(board, "Half to even, or half up?");
  expect([
    first,
    second,
    on(board),
    unsentLine(board).includes("2 to send"),
  ]).toEqual([true, true, "true", true]);
});

test("in the mode the words a comment is on are washed while it is written, and the wash goes once it is added", async () => {
  const board = await boardWith(fixture(), WILLOW, {}, 1440);
  fireEvent.keyDown(document.body, { key: "n" });
  fireEvent.click(
    blocks(board)[1]!.querySelector<HTMLElement>("[data-comment-target]")!,
  );
  const writing = document.querySelectorAll("[data-comment-wash]").length;
  add(board, "Say which review.");
  expect([
    writing,
    document.querySelectorAll("[data-comment-wash]").length,
  ]).toEqual([1, 0]);
});

test("a press on another card while words are typed keeps them as a draft on what they were about, and opens the next composer", async () => {
  const board = await boardWith(fixture(), FERN, {}, 1440);
  fireEvent.keyDown(document.body, { key: "n" });
  fireEvent.click(working(board));
  const first = composer(board)?.textContent?.includes("Working here");
  typeIn(board, "Is the second one still needed?");
  fireEvent.click(page(board));
  expect([
    first,
    composer(board) !== null,
    composer(board)?.textContent?.includes("Working here"),
    unsentLine(board).includes("1 to send"),
  ]).toEqual([true, true, false, true]);
});

test("Esc in the composer closes it and keeps the words as a draft; the next Esc leaves the mode", async () => {
  const board = await boardWith(fixture(), WILLOW, {}, 1440);
  fireEvent.keyDown(document.body, { key: "n" });
  fireEvent.click(blocks(board)[1]!);
  typeIn(board, "Say which review.");
  fireEvent.keyDown(
    within(composer(board)!).getByRole("textbox", { name: "Comment" }),
    { key: "Escape" },
  );
  const closed = [
    composer(board),
    on(board),
    unsentLine(board).includes("1 to send"),
  ];
  fireEvent.keyDown(document.body, { key: "Escape" });
  expect([closed, on(board)]).toEqual([[null, "true", true], "false"]);
});

test("comment mode pins empty space in board coordinates, while an ordinary press leaves no comment", async () => {
  const board = await boardWith(fixture(), WILLOW, {}, 1440);
  const press = () =>
    fireEvent.click(ground(board), { clientX: 844, clientY: 334 });
  press();
  expect(composer(board)).toBeNull();
  fireEvent.click(modePress(board));
  press();
  expect(composer(board)?.textContent).toContain("On the board");
  add(board, "Put the diagram here.");
  const pin = within(ground(board)).getByRole("button", {
    name: /Comment 1 .*on the board/,
  });
  fireEvent.click(pin);
  expect(document.querySelector("[data-dot-thread]")?.textContent).toContain(
    "Put the diagram here.",
  );
  fireEvent.click(within(ground(board)).getByRole("button", { name: "Send" }));
  expect(board.sent()[0]).toMatchObject({
    letter: {
      to: WILLOW,
      comments: [
        {
          about: { kind: "board", x: 844 - (1440 - 720) / 2, y: 310 },
          body: "Put the diagram here.",
        },
      ],
    },
  });
});

test("a drag on the ground still pans without making a pin", async () => {
  const board = await boardWith(fixture(), WILLOW, {}, 1440);
  fireEvent.click(modePress(board));
  const at = ground(board);
  fireEvent.pointerDown(at, {
    button: 0,
    pointerId: 1,
    clientX: 400,
    clientY: 350,
  });
  fireEvent.pointerMove(at, { pointerId: 1, clientX: 340, clientY: 320 });
  fireEvent.pointerUp(at, { pointerId: 1, clientX: 340, clientY: 320 });
  fireEvent.click(at, { clientX: 340, clientY: 320, detail: 1 });
  expect(composer(board)).toBeNull();
});

test("selected words offer Comment beside the selection and keep exactly that quote", async () => {
  const board = await boardWith(fixture(), WILLOW, {}, 1440);
  const words = blocks(board)[0]!.querySelector("p")!.firstChild!;
  const selection = document.getSelection()!;
  const range = document.createRange();
  range.setStart(words, 4);
  range.setEnd(words, 17);
  selection.removeAllRanges();
  selection.addRange(range);
  fireEvent(document, new window.Event("selectionchange"));
  fireEvent.click(
    within(document.body).getByRole("button", {
      name: "Comment on the selection",
    }),
  );
  expect(composer(board)?.textContent).toContain("“invoice lines”");
  add(board, "Make this bold.");
  expect(document.querySelector("[data-quote-press]")).toBeNull();
  fireEvent.click(within(ground(board)).getByRole("button", { name: "Send" }));
  expect(board.sent()[0]).toMatchObject({
    letter: {
      comments: [
        { about: { on: { kind: "element", quote: "invoice lines" } } },
      ],
    },
  });
});

test("turning the mode on with a card selected opens the composer on it", async () => {
  const board = await boardWith(fixture(), FERN, {}, 1440);
  fireEvent.click(working(board));
  fireEvent.click(modePress(board));
  expect(composer(board)?.textContent?.includes("Working here")).toBe(true);
});

test("in the mode no card is ringed and no card bar is drawn over a card's title, as in the old app; out of the mode a pressed card is ringed again", async () => {
  const board = await boardWith(fixture(), FERN, {}, 1440);
  fireEvent.keyDown(document.body, { key: "n" });
  fireEvent.click(working(board));
  const drawn = (): readonly [number, number] => [
    board.view.container.querySelectorAll("[data-selected]").length,
    board.view.container.ownerDocument.querySelectorAll("[data-card-bar]")
      .length,
  ];
  const inMode = [composer(board) !== null, drawn()];
  fireEvent.keyDown(
    within(composer(board)!).getByRole("textbox", { name: "Comment" }),
    { key: "Escape" },
  );
  fireEvent.keyDown(document.body, { key: "Escape" });
  fireEvent.click(page(board));
  expect([
    inMode,
    on(board),
    page(board).hasAttribute("data-selected"),
  ]).toEqual([[true, [0, 0]], "false", true]);
});

test("Comments is next to comment mode in the zoom toolbar and shares its surface, on a phone and a desktop", async () => {
  for (const width of [320, 390, 700, 1440]) {
    const board = await boardWith(fixture(), WILLOW, {}, width);
    fireEvent.click(modePress(board));
    fireEvent.click(blocks(board)[1]!);
    add(board, "Say which review.");
    const toolbar = ground(board).querySelector<HTMLElement>("[data-zoom]")!;
    const list = within(toolbar).getByRole("button", { name: /^Comments/ });
    expect(
      modePress(board).compareDocumentPosition(list) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      list.closest("[data-comment-bar]")?.classList.contains("shadow-card"),
    ).toBe(false);
    expect(within(toolbar).getByRole("button", { name: "Send" })).toBeTruthy();
    fireEvent.click(list);
    expect(
      board.view.container.querySelectorAll("[data-comment-panel]"),
    ).toHaveLength(1);
    board.view.unmount();
  }
});

test("in the mode, words typed into a comment on a page stay in its box: the board never takes the focus back while they are typed", async () => {
  const board = await boardWith(fixture(), TendyId.spelled("t-reed"), {}, 1440);
  fireEvent.keyDown(document.body, { key: "n" });
  await waitFor(() =>
    expect(page(board).querySelector("[data-spot-layer]")).not.toBeNull(),
  );
  fireEvent.click(
    page(board).querySelector<HTMLElement>("[data-spot-layer]")!,
    { offsetX: 40, offsetY: 40 },
  );
  const box = within(composer(board)!).getByRole("textbox", {
    name: "Comment",
  });
  box.focus();
  typeIn(board, "W");
  typeIn(board, "Wo");
  expect([document.activeElement === box, composer(board) !== null]).toEqual([
    true,
    true,
  ]);
});

test("in the mode a press on the next block of the same page while words are typed keeps them as a draft on the first block", async () => {
  const board = await boardWith(fixture(), WILLOW, {}, 1440);
  fireEvent.keyDown(document.body, { key: "n" });
  fireEvent.click(blocks(board)[1]!.querySelector("[data-comment-target]")!);
  typeIn(board, "Say which review.");
  fireEvent.click(blocks(board)[2]!.querySelector("[data-comment-target]")!);
  expect([
    composer(board) !== null,
    unsentLine(board).includes("1 to send"),
  ]).toEqual([true, true]);
});

test("in the mode a press beside an open comment closes it and keeps its typed words as a draft", async () => {
  const board = await boardWith(fixture(), WILLOW, {}, 1440);
  fireEvent.keyDown(document.body, { key: "n" });
  fireEvent.click(blocks(board)[1]!.querySelector("[data-comment-target]")!);
  typeIn(board, "Say which review.");
  fireEvent.click(ground(board));
  expect([composer(board), unsentLine(board).includes("1 to send")]).toEqual([
    null,
    true,
  ]);
});

test("a new comment's box is its composer alone: one Close, and no count of comments it does not hold", async () => {
  const board = await boardWith(fixture(), WILLOW, {}, 1440);
  fireEvent.keyDown(document.body, { key: "n" });
  fireEvent.click(blocks(board)[1]!.querySelector("[data-comment-target]")!);
  const box = document.querySelector<HTMLElement>("[data-dot-thread]")!;
  const closes = within(box)
    .getAllByRole("button")
    .filter((press) =>
      (press.getAttribute("aria-label") ?? "").startsWith("Close"),
    );
  expect([closes.length, box.textContent?.includes("1 comment")]).toEqual([
    1,
    false,
  ]);
});

test("on a phone a card's comment opens over the dimmed backdrop, and a tap on it closes the comment, keeping its words as a draft", async () => {
  const board = await boardWith(fixture(), FERN, {}, 390);
  fireEvent.keyDown(document.body, { key: "n" });
  fireEvent.click(working(board));
  typeIn(board, "Is the second one still needed?");
  const dimmed =
    board.view.container.querySelector<HTMLElement>("[data-scrim]");
  const was = dimmed !== null;
  fireEvent.click(dimmed ?? ground(board));
  expect([
    was,
    composer(board) === null,
    board.view.container.querySelector("[data-scrim]") === null,
    unsentLine(board).includes("1 to send"),
  ]).toEqual([true, true, true, true]);
});

test("in the mode a card that takes the focus back after Esc keeps its rounded corners, so its focus ring follows the card's shape", async () => {
  const board = await boardWith(fixture(), FERN, {}, 1440);
  fireEvent.keyDown(document.body, { key: "n" });
  fireEvent.click(working(board));
  fireEvent.keyDown(
    within(composer(board)!).getByRole("textbox", { name: "Comment" }),
    { key: "Escape" },
  );
  expect([
    document.activeElement === working(board),
    working(board).classList.contains("rounded-card"),
  ]).toEqual([true, true]);
});

test("pins on HTML previews open in the same list, and hiding pins removes them too", async () => {
  const base = fixture();
  const reed = TendyId.spelled("t-reed");
  const page = base.pages.find((one) => one.tendy === reed)!;
  const thread = {
    ...base.threads[0]!,
    tendy: reed,
    about: {
      kind: "page" as const,
      page: page.page,
      on: {
        kind: "spot" as const,
        x: 44,
        y: 33,
        words: "Invoice",
        heading: "",
      },
    },
  };
  const board = await boardWith({ ...base, threads: [thread] }, reed, {}, 1440);
  const pin = () =>
    board.view.container.querySelector<HTMLElement>("[data-spot-pin]");
  await waitFor(() => expect(pin()).not.toBeNull());
  fireEvent.click(
    within(ground(board)).getByRole("button", { name: /^Comments/ }),
  );
  fireEvent.click(pin()!);
  expect(
    board.view.container.querySelector("[data-comment-panel] article")
      ?.textContent,
  ).toContain(thread.body);
  expect(pin()?.getAttribute("aria-current")).toBe("true");
  fireEvent.click(
    within(board.view.container).getByRole("button", {
      name: "Hide comment pins",
    }),
  );
  expect(pin()).toBeNull();
});

test("a new comment on a paragraph with a thread opens one field and keeps the old reply unread", async () => {
  const base = fixture();
  const page = base.pages.find((one) => one.tendy === WILLOW)!;
  const thread = {
    ...base.threads[0]!,
    tendy: WILLOW,
    about: {
      kind: "page" as const,
      page: page.page,
      on: base.threads[0]!.about.on,
    },
  };
  const board = await boardWith(
    { ...base, threads: [thread] },
    WILLOW,
    {},
    1440,
  );
  fireEvent.click(modePress(board));
  fireEvent.click(blocks(board)[0]!.querySelector("p")!);
  const dialog = within(document.body).getByRole("dialog");
  expect(within(dialog).getAllByRole("textbox")).toHaveLength(1);
  expect(
    within(dialog).getAllByRole("button", { name: /^Close/ }),
  ).toHaveLength(1);
  expect(unsentLine(board)).toContain("1 new reply");
});

test("selecting words again on an already selected page moves Comment to the new quote", async () => {
  const board = await boardWith(fixture(), WILLOW, {}, 1440);
  fireEvent.click(page(board));
  const paragraph = blocks(board)[0]!.querySelector("p")!;
  fireEvent.pointerDown(paragraph, {
    button: 0,
    pointerType: "mouse",
    pointerId: 1,
  });
  const range = document.createRange();
  range.setStart(paragraph.firstChild!, 4);
  range.setEnd(paragraph.firstChild!, 11);
  const selection = document.getSelection()!;
  selection.removeAllRanges();
  selection.addRange(range);
  fireEvent(document, new window.Event("selectionchange"));
  fireEvent.pointerUp(paragraph, { pointerId: 1 });
  fireEvent.click(paragraph);
  fireEvent.click(
    within(document.body).getByRole("button", {
      name: "Comment on the selection",
    }),
  );
  expect(composer(board)?.textContent).toContain("“invoice”");
});

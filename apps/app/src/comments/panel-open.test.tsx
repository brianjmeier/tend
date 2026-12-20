import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, waitFor, within } from "@testing-library/react";

import {
  PageId,
  TendyId,
  ThreadId,
  type Thread,
} from "../../../../packages/protocol/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import type { Data } from "../../../../packages/view/src/index";
import { boardWith, listOpened } from "../../test-support/comment-board";

afterEach(cleanup);

const WILLOW = TendyId.spelled("t-dusk-otter");
const HANDOFF = PageId.spelled("handoff");

const threadOn = (
  id: string,
  quote: string,
  body: string,
  replies: Thread["replies"],
  resolved: Thread["resolved"],
): Thread => ({
  id: ThreadId.spelled(id),
  tendy: WILLOW,
  from: { kind: "person" },
  about: {
    kind: "page",
    page: HANDOFF,
    on: { kind: "element", selector: "p:nth-of-type(1)", quote },
  },
  body,
  at: "2026-11-11T11:20:00.000Z",
  replies,
  resolved,
});

const ASKED = threadOn(
  "th-asked",
  "half to even",
  "Who asked for this?\nFinance, or the bank?",
  [
    {
      from: { kind: "tendy", tendy: WILLOW },
      body: "Finance did, on the **3rd**.",
      at: "2026-11-11T11:24:00.000Z",
    },
    {
      from: { kind: "person" },
      body: "Link the thread.",
      at: "2026-11-11T11:25:00.000Z",
    },
    {
      from: { kind: "tendy", tendy: WILLOW },
      body: "Linked under the heading.",
      at: "2026-11-11T11:26:00.000Z",
    },
  ],
  null,
);

const SECOND = threadOn("th-second", "half to even", "Credits too?", [], null);

const CLOSED = threadOn("th-closed", "half to even", "Say it once.", [], {
  by: { kind: "person" },
  at: "2026-11-11T11:27:00.000Z",
});

const data = (): Data => ({ ...fixture(), threads: [ASKED, SECOND, CLOSED] });

type Board = Awaited<ReturnType<typeof boardWith>>;

const panel = (board: Board): HTMLElement =>
  board.view.container.querySelector<HTMLElement>("[data-comment-panel]")!;

const rowOf = (board: Board, id: string): HTMLElement =>
  panel(board).querySelector<HTMLElement>(`[data-panel-row="${id}"]`)!;

const opened = async (wide: number): Promise<Board> => {
  const board = await boardWith(data(), WILLOW, {}, wide);
  listOpened(board.view.container);
  return board;
};

const press = (board: Board, id: string): void => {
  fireEvent.click(
    within(rowOf(board, id)).getByRole("button", {
      name: /^Open comment|^Close comment/,
    }),
  );
};

test("a sent row unfolds where it stands: the place line once, his words whole, every reply whole with who said it, in order, and no box opens on the board", async () => {
  const board = await opened(1440);
  press(board, "th-asked");
  const row = rowOf(board, "th-asked");
  const entries = [...row.querySelectorAll<HTMLElement>("[data-said-by]")].map(
    (one) => [
      one.getAttribute("data-said-by"),
      one.querySelector("[data-said-words]")?.textContent,
    ],
  );
  expect([
    entries,
    row.textContent?.split("half to even").length,
    document.querySelector("[data-dot-thread]"),
  ]).toEqual([
    [
      ["You", "Who asked for this?\nFinance, or the bank?"],
      ["Willow", "Finance did, on the 3rd."],
      ["You", "Link the thread."],
      ["Willow", "Linked under the heading."],
    ],
    2,
    null,
  ]);
});

test("the list files open threads under Open, never under Sent, and each row names who opened it", async () => {
  const theirs = {
    ...threadOn(
      "th-theirs",
      "half to even",
      "Is half to even right here?",
      [],
      null,
    ),
    from: { kind: "tendy" as const, tendy: WILLOW },
  };
  const board = await boardWith(
    { ...data(), threads: [ASKED, theirs] },
    WILLOW,
    {},
    1440,
  );
  listOpened(board.view.container);
  const open = within(panel(board)).getByRole("region", { name: "Open" });
  const by = [...open.querySelectorAll("[data-panel-row]")].map((row) => [
    row.getAttribute("data-panel-row"),
    row.querySelector("[data-panel-by]")?.textContent,
  ]);
  expect([
    by,
    within(panel(board)).queryByRole("region", { name: "Sent" }),
  ]).toEqual([
    [
      ["th-asked", "You"],
      ["th-theirs", "Willow"],
    ],
    null,
  ]);
});

test("one row is open at a time, and its pin on the board is marked as the one open", async () => {
  const board = await opened(1440);
  press(board, "th-asked");
  press(board, "th-second");
  const open = [...panel(board).querySelectorAll("article")].map((one) =>
    one.closest("[data-panel-row]")?.getAttribute("data-panel-row"),
  );
  const marked = [
    ...document.querySelectorAll("[data-comment-pin][aria-current='true']"),
  ].map((one) => one.getAttribute("data-comment-pin"));
  expect([open, marked]).toEqual([["th-second"], ["th-second"]]);
});

test("opening a row marks its replies seen: folded again it says no new reply", async () => {
  const board = await opened(1440);
  const before = rowOf(board, "th-asked").querySelector(
    "[data-panel-unread]",
  )?.textContent;
  press(board, "th-asked");
  press(board, "th-asked");
  expect([
    before,
    rowOf(board, "th-asked").querySelector("[data-panel-unread]"),
  ]).toEqual(["2 new replies", null]);
});

test("a folded row previews the latest reply and its author", async () => {
  const board = await opened(1440);
  const row = rowOf(board, "th-asked");
  expect([
    row.querySelector("[data-panel-reply]")?.textContent,
    row.textContent?.includes("Linked under"),
  ]).toEqual(["Willow replied", true]);
});

test("with the panel shown, a thread's pin opens it in the panel and never in a box", async () => {
  const board = await opened(1440);
  fireEvent.click(
    document.querySelector<HTMLElement>('[data-comment-pin="th-second"]')!,
  );
  expect([
    document.querySelector("[data-dot-thread]"),
    rowOf(board, "th-second").querySelector("article") !== null,
  ]).toEqual([null, true]);
});

test("a resolved row opens in place, says who resolved it and when, and offers Reopen", async () => {
  const board = await opened(1440);
  fireEvent.click(
    within(panel(board)).getByRole("button", { name: /^Show \d+ resolved$/ }),
  );
  press(board, "th-closed");
  const row = rowOf(board, "th-closed");
  expect([
    row.textContent?.includes("Resolved by you at"),
    within(row).queryByRole("button", { name: "Reopen" }) !== null,
    within(row).queryByRole("textbox", { name: "Reply" }),
  ]).toEqual([true, true, null]);
});

test("under the open thread one reply field takes a reply, is empty and ready again, and takes the next one, the thread staying open", async () => {
  const board = await opened(1440);
  press(board, "th-asked");
  const field = (): HTMLTextAreaElement =>
    within(rowOf(board, "th-asked")).getByRole("textbox", {
      name: "Reply",
    }) as HTMLTextAreaElement;
  fireEvent.change(field(), { target: { value: "Thanks." } });
  fireEvent.keyDown(field(), { key: "Enter", metaKey: true });
  await waitFor(() => expect(field().value).toBe(""));
  fireEvent.change(field(), { target: { value: "One more thing." } });
  fireEvent.click(
    within(rowOf(board, "th-asked")).getByRole("button", { name: "Reply" }),
  );
  await waitFor(() => expect(board.called("comments.reply")).toHaveLength(2));
  expect([
    board.called("comments.reply"),
    field().value,
    rowOf(board, "th-asked").querySelector("article") !== null,
  ]).toEqual([
    [
      { thread: "th-asked", body: "Thanks." },
      { thread: "th-asked", body: "One more thing." },
    ],
    "",
    true,
  ]);
});

test("Resolve under the open thread resolves it from the panel", async () => {
  const board = await opened(1440);
  press(board, "th-second");
  fireEvent.click(
    within(rowOf(board, "th-second")).getByRole("button", { name: "Resolve" }),
  );
  await waitFor(() =>
    expect(board.called("comments.resolve")).toEqual([
      { thread: "th-second", resolved: true },
    ]),
  );
});

const blocks = (board: Board): readonly HTMLElement[] => [
  ...board.view.container.querySelectorAll<HTMLElement>("[data-block]"),
];

const drafted = async (): Promise<{
  readonly board: Board;
  readonly id: string;
}> => {
  const board = await opened(1440);
  fireEvent.keyDown(document.body, { key: "n" });
  fireEvent.click(blocks(board)[1]!);
  const field = within(
    document.querySelector<HTMLElement>("[data-composer]")!,
  ).getByRole("textbox", { name: "Comment" });
  fireEvent.change(field, { target: { value: "Name the bank." } });
  fireEvent.keyDown(field, { key: "Enter", metaKey: true });
  const row = panel(board)
    .querySelector<HTMLElement>("[data-panel-row] [data-panel-tick]")!
    .closest<HTMLElement>("[data-panel-row]")!;
  return { board, id: row.getAttribute("data-panel-row")! };
};

const draftWords = (board: Board, id: string): string | null | undefined =>
  rowOf(board, id).querySelector("[data-panel-words]")?.textContent;

test("a draft's Edit turns its words into a field in place; Save keeps the new words, and Cmd or Ctrl with Enter saves too", async () => {
  const { board, id } = await drafted();
  fireEvent.click(
    within(rowOf(board, id)).getByRole("button", { name: /^Edit draft/ }),
  );
  const field = within(rowOf(board, id)).getByRole("textbox", {
    name: /^Draft/,
  });
  fireEvent.change(field, { target: { value: "Name the bank and the rule." } });
  fireEvent.click(
    within(rowOf(board, id)).getByRole("button", { name: "Save" }),
  );
  const saved = draftWords(board, id);
  fireEvent.click(
    within(rowOf(board, id)).getByRole("button", { name: /^Edit draft/ }),
  );
  const again = within(rowOf(board, id)).getByRole("textbox", {
    name: /^Draft/,
  });
  fireEvent.change(again, { target: { value: "Say the rule." } });
  fireEvent.keyDown(again, { key: "Enter", ctrlKey: true });
  expect([
    saved,
    draftWords(board, id),
    within(rowOf(board, id)).queryByRole("textbox"),
  ]).toEqual(["Name the bank and the rule.", "Say the rule.", null]);
});

test("pressing a draft's words edits it too; Cancel leaves the words as they were; an empty save is refused in words and the field stays", async () => {
  const { board, id } = await drafted();
  fireEvent.click(
    within(rowOf(board, id)).getByRole("button", {
      name: /^Edit the words of draft/,
    }),
  );
  fireEvent.change(
    within(rowOf(board, id)).getByRole("textbox", { name: /^Draft/ }),
    { target: { value: "   " } },
  );
  fireEvent.click(
    within(rowOf(board, id)).getByRole("button", { name: "Save" }),
  );
  const refusal = within(rowOf(board, id)).getByRole("alert").textContent;
  fireEvent.click(
    within(rowOf(board, id)).getByRole("button", { name: "Cancel" }),
  );
  expect([
    refusal,
    draftWords(board, id),
    within(rowOf(board, id)).queryByRole("checkbox") !== null,
  ]).toEqual([
    "A comment needs words: write some, or remove the draft.",
    "Name the bank.",
    true,
  ]);
});

test("a draft being edited in the panel is not drawn in its box on the board; a press on Edit in the panel closes the board's editor of that draft, keeping what was typed there, and the panel edits those words", async () => {
  const { board, id } = await drafted();
  fireEvent.click(
    within(panel(board)).getByRole("button", { name: "Close comments" }),
  );
  fireEvent.keyDown(document.body, { key: "Escape" });
  fireEvent.click(
    within(
      board.view.container.querySelector<HTMLElement>("[data-comment-bar]")!,
    ).getByRole("button", { name: /^Comments/ }),
  );
  const pin = (): HTMLElement =>
    document.querySelector<HTMLElement>(`[data-comment-pin="${id}"]`)!;
  const boxed = () =>
    document.querySelector(`[data-dot-thread] [data-draft="${id}"]`);
  fireEvent.click(pin());
  const shownFirst = boxed() !== null;
  fireEvent.click(
    within(rowOf(board, id)).getByRole("button", { name: /^Edit draft/ }),
  );
  if (document.querySelector("[data-dot-thread]") === null)
    fireEvent.click(pin());
  const whilePanel = boxed();
  fireEvent.click(
    within(rowOf(board, id)).getByRole("button", { name: "Cancel" }),
  );
  if (document.querySelector("[data-dot-thread]") === null)
    fireEvent.click(pin());
  fireEvent.click(
    within(document.querySelector<HTMLElement>("[data-dot-thread]")!).getByRole(
      "button",
      { name: "Edit" },
    ),
  );
  const composer = (): HTMLElement | null =>
    document.querySelector<HTMLElement>("[data-composer]");
  fireEvent.change(
    within(composer()!).getByRole("textbox", { name: "Comment" }),
    { target: { value: "Typed on the board." } },
  );
  fireEvent.click(
    within(rowOf(board, id)).getByRole("button", { name: /^Edit draft/ }),
  );
  const field = within(rowOf(board, id)).getByRole("textbox", {
    name: /^Draft/,
  }) as HTMLTextAreaElement;
  expect([shownFirst, whilePanel, composer(), field.value]).toEqual([
    true,
    null,
    null,
    "Typed on the board.",
  ]);
});

test("Delete under an open thread, sent or resolved, deletes it without asking first", async () => {
  const board = await opened(1440);
  press(board, "th-second");
  fireEvent.click(
    within(rowOf(board, "th-second")).getByRole("button", {
      name: "Delete this comment",
    }),
  );
  fireEvent.click(
    within(panel(board)).getByRole("button", { name: /^Show \d+ resolved$/ }),
  );
  press(board, "th-closed");
  fireEvent.click(
    within(rowOf(board, "th-closed")).getByRole("button", {
      name: "Delete this comment",
    }),
  );
  await waitFor(() =>
    expect(board.called("comments.delete")).toEqual([
      { thread: "th-second" },
      { thread: "th-closed" },
    ]),
  );
});

test("a delete the daemon refuses says why under its thread, with Try again; one that waits for its machine says so there", async () => {
  const refused = threadOn("th-refused", "half to even", "Too late?", [], null);
  const waits = threadOn("th-waits", "half to even", "Still here?", [], null);
  const base = data();
  const board = await boardWith(
    {
      ...base,
      threads: [...base.threads, refused, waits],
      waiting: [
        {
          id: "call-9",
          procedure: "comments.delete",
          about: { kind: "kept", what: "thread", id: "th-waits" },
          machine: "devbox",
          at: "2026-11-11T11:28:00.000Z",
          hand: { kind: "person" },
          from: { kind: "person" },
          refused: null,
        },
      ],
    },
    WILLOW,
    {},
    1440,
  );
  listOpened(board.view.container);
  press(board, "th-refused");
  fireEvent.click(
    within(rowOf(board, "th-refused")).getByRole("button", {
      name: "Delete this comment",
    }),
  );
  const alert = await waitFor(() =>
    within(rowOf(board, "th-refused")).getByRole("alert"),
  );
  const tryAgain =
    within(rowOf(board, "th-refused")).queryByRole("button", {
      name: "Try again",
    }) !== null;
  press(board, "th-waits");
  expect([
    alert.textContent,
    tryAgain,
    within(rowOf(board, "th-waits")).getByRole("status").textContent,
  ]).toEqual([
    "the thread is kept in a shape this version cannot read",
    true,
    "Delete a comment to Willow waits for the link to devbox.",
  ]);
});

test("Clear resolved stands at the head of the Resolved group, shown with it, and clears that board's resolved comments without asking first", async () => {
  const board = await opened(1440);
  const hidden = within(panel(board)).queryByRole("button", {
    name: "Clear resolved",
  });
  fireEvent.click(
    within(panel(board)).getByRole("button", { name: /^Show \d+ resolved$/ }),
  );
  const group = within(panel(board)).getByRole("region", { name: "Resolved" });
  fireEvent.click(
    within(group).getByRole("button", { name: "Clear resolved" }),
  );
  await waitFor(() =>
    expect(board.called("comments.clear")).toEqual([{ tendy: WILLOW }]),
  );
  expect(hidden).toBeNull();
});

test("a clear that waits for its machine says so under the Resolved group", async () => {
  const base = data();
  const board = await boardWith(
    {
      ...base,
      waiting: [
        {
          id: "call-8",
          procedure: "comments.clear",
          about: { kind: "tendy", tendy: WILLOW },
          machine: "devbox",
          at: "2026-11-11T11:28:00.000Z",
          hand: { kind: "person" },
          from: { kind: "person" },
          refused: null,
        },
      ],
    },
    WILLOW,
    {},
    1440,
  );
  listOpened(board.view.container);
  fireEvent.click(
    within(panel(board)).getByRole("button", { name: /^Show \d+ resolved$/ }),
  );
  const group = within(panel(board)).getByRole("region", { name: "Resolved" });
  expect(within(group).getByRole("status").textContent).toBe(
    "Clear the resolved comments to Willow waits for the link to devbox.",
  );
});

test("at phone width a reply field being written stays in view when the keyboard takes the room under the sheet", async () => {
  const board = await boardWith(data(), WILLOW, {}, 390);
  fireEvent.click(
    within(
      board.view.container.querySelector<HTMLElement>("[data-comment-bar]")!,
    ).getByRole("button", { name: /^Comments/ }),
  );
  press(board, "th-asked");
  const field = within(rowOf(board, "th-asked")).getByRole("textbox", {
    name: "Reply",
  });
  const shown: string[] = [];
  field.scrollIntoView = (how) => shown.push(JSON.stringify(how));
  field.focus();
  board.scroll.resize();
  expect(shown).toEqual([JSON.stringify({ block: "nearest" })]);
});

test("resolving the thread being read keeps its conversation open and gives a way back", async () => {
  const board = await opened(1440);
  press(board, "th-asked");
  board.rerender({
    ...data(),
    threads: [{ ...ASKED, resolved: CLOSED.resolved }, SECOND, CLOSED],
  });
  const row = rowOf(board, "th-asked");
  expect(row.querySelector("article")?.textContent).toContain(
    "Linked under the heading.",
  );
  expect(within(row).getByRole("button", { name: "Reopen" })).toBeTruthy();
  press(board, "th-asked");
  expect(row.textContent).toContain("Linked under the heading.");
  board.rerender(data());
  expect(rowOf(board, "th-asked").textContent).toContain(
    "Linked under the heading.",
  );
});

test("hiding pins leaves the list and drafts intact, showing them restores their numbers", async () => {
  const { board, id } = await drafted();
  const pins = () =>
    [...board.view.container.querySelectorAll("[data-comment-pin]")].map((el) =>
      el.getAttribute("data-comment-pin"),
    );
  const before = pins();
  expect(before).toContain(id);
  fireEvent.click(
    within(panel(board)).getByRole("button", { name: "Hide comment pins" }),
  );
  expect(pins()).toEqual([]);
  expect(draftWords(board, id)).toBe("Name the bank.");
  fireEvent.click(
    within(panel(board)).getByRole("button", { name: "Close comments" }),
  );
  fireEvent.click(
    within(board.view.container).getByRole("button", {
      name: "Show comment pins",
    }),
  );
  expect(pins()).toEqual(before);
});

test("a new reply on a resolved thread is visible and unread until the thread is opened", async () => {
  const board = await boardWith(
    { ...data(), threads: [{ ...ASKED, resolved: CLOSED.resolved }] },
    WILLOW,
    {},
    1440,
  );
  const list = listOpened(board.view.container);
  expect(list.textContent).toContain("Linked under the heading.");
  expect(list.querySelector("[data-panel-unread]")).not.toBeNull();
  press(board, "th-asked");
  expect(list.querySelector("[data-panel-unread]")).toBeNull();
  expect(list.querySelectorAll("[data-said-by]")).toHaveLength(4);
});

test("search finds a reply inside a hidden resolved thread, without offering to clear other results", async () => {
  const kept = {
    ...CLOSED,
    replies: [
      {
        from: { kind: "person" as const },
        at: CLOSED.at,
        body: "Reconciled yesterday.",
      },
    ],
  };
  const board = await boardWith(
    { ...data(), threads: [ASKED, kept] },
    WILLOW,
    {},
    1440,
  );
  const list = listOpened(board.view.container);
  const field = within(list).getByRole("searchbox", {
    name: "Search comments",
  });
  fireEvent.change(field, { target: { value: "reconciled" } });
  expect(list.querySelectorAll("[data-panel-row]")).toHaveLength(1);
  expect(list.textContent).toContain("Reconciled yesterday.");
  expect(
    within(list).queryByRole("button", { name: "Clear resolved" }),
  ).toBeNull();
  fireEvent.keyDown(field, { key: "Escape" });
  expect(list.textContent).toContain("Who asked for this?");
});

test("a reply outside the visible part of a long conversation is still unread when folded", async () => {
  const board = await opened(1440);
  board.scroll.isNearView = () => false;
  press(board, "th-asked");
  press(board, "th-asked");
  expect(
    rowOf(board, "th-asked").querySelector("[data-panel-unread]")?.textContent,
  ).toBe("2 new replies");
});

test("a draft cannot send its old words while its editor is open", async () => {
  const { board, id } = await drafted();
  fireEvent.click(
    within(rowOf(board, id)).getByRole("button", { name: /^Edit draft/ }),
  );
  fireEvent.change(
    within(rowOf(board, id)).getByRole("textbox", { name: /^Draft/ }),
    { target: { value: "Use the new words." } },
  );
  const send = () =>
    within(panel(board)).getByRole("button", { name: "Send 1" });
  fireEvent.click(send());
  expect(board.sent()).toHaveLength(0);
  fireEvent.click(
    within(rowOf(board, id)).getByRole("button", { name: "Save" }),
  );
  fireEvent.click(send());
  expect(board.sent()[0]).toMatchObject({
    letter: { comments: [{ body: "Use the new words." }] },
  });
});

test("sending a reply keeps the next field and its actions visible in the sheet", async () => {
  const board = await opened(390);
  press(board, "th-asked");
  const actions = rowOf(board, "th-asked").querySelector<HTMLElement>(
    "[data-reply-actions]",
  )!;
  const seen: string[] = [];
  actions.scrollIntoView = (how) => seen.push(JSON.stringify(how));
  const sent = {
    from: { kind: "person" as const },
    body: "Tell me more.",
    at: "2026-11-11T11:29:00.000Z",
  };
  board.rerender({
    ...data(),
    threads: [{ ...ASKED, replies: [...ASKED.replies, sent] }, SECOND, CLOSED],
  });
  expect(seen).toEqual([JSON.stringify({ block: "nearest" })]);
});

test("an open thread keeps Resolve and Delete by the author, with the send arrow inside the reply field", async () => {
  const board = await opened(1440);
  press(board, "th-asked");
  const row = rowOf(board, "th-asked");
  const author = row.querySelector("[data-said-by]");
  const controls = row.querySelector("[data-reply-actions]")!;
  const send = within(row).getByRole("button", { name: "Reply" });
  expect(controls.contains(send)).toBe(true);
  expect(send.textContent).toBe("");
  expect(send.querySelector("[data-glyph]")?.getAttribute("data-glyph")).toBe(
    "up",
  );
  expect(send.hasAttribute("disabled")).toBe(true);
  for (const name of ["Resolve", "Delete this comment"]) {
    const action = within(row).getByRole("button", { name });
    expect(author?.contains(action)).toBe(true);
    expect(action.textContent).toBe("");
  }
  fireEvent.change(within(row).getByRole("textbox", { name: "Reply" }), {
    target: { value: "Thanks." },
  });
  expect(send.hasAttribute("disabled")).toBe(false);
  fireEvent.click(send);
  await waitFor(() =>
    expect(board.called("comments.reply")).toEqual([
      { thread: "th-asked", body: "Thanks." },
    ]),
  );
});

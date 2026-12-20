import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { act, cleanup, fireEvent, within } from "@testing-library/react";

import {
  PageId,
  TendyId,
  ThreadId,
} from "../../../../packages/protocol/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import { boardWith, listOpened } from "../../test-support/comment-board";

afterEach(cleanup);

const WILLOW = TendyId.spelled("t-dusk-otter");

type Board = Awaited<ReturnType<typeof boardWith>>;

const blocks = (board: Board): readonly HTMLElement[] => [
  ...board.view.container.querySelectorAll<HTMLElement>("[data-block]"),
];

const composer = (board: Board): HTMLElement | null =>
  board.view.container.ownerDocument.querySelector<HTMLElement>(
    "[data-composer]",
  );

const add = (board: Board, words: string): void => {
  const field = within(composer(board)!).getByRole("textbox", {
    name: "Comment",
  });
  fireEvent.change(field, { target: { value: words } });
  fireEvent.keyDown(field, { key: "Enter", metaKey: true });
};

const panel = (board: Board): HTMLElement | null =>
  board.view.container.querySelector<HTMLElement>("[data-comment-panel]");

const bar = (board: Board): HTMLElement | null =>
  board.view.container.querySelector<HTMLElement>("[data-comment-bar]");

const twoWritten = async (wide: number): Promise<Board> => {
  const board = await boardWith(fixture(), WILLOW, {}, wide);
  fireEvent.click(
    within(board.view.container).getByRole("button", {
      name: "Comment mode (N)",
    }),
  );
  fireEvent.click(blocks(board)[1]!);
  add(board, "Say which review.");
  fireEvent.click(blocks(board)[2]!);
  add(board, "Name the reviewer.");
  return board;
};

test("⌘Enter saves a comment, then a fresh press on the board sends the drafts", async () => {
  const board = await twoWritten(1440);
  const canvas = board.view.container.querySelector<HTMLElement>(
    "[data-conversation]",
  )!;
  const press = { key: "Enter", metaKey: true };
  fireEvent.keyDown(canvas, { ...press, repeat: true });
  fireEvent.keyDown(canvas, { ...press, shiftKey: true });
  fireEvent.keyDown(canvas, { ...press, altKey: true });
  fireEvent.keyDown(canvas, { ...press, ctrlKey: true });
  fireEvent.keyDown(canvas, { ...press, isComposing: true });
  fireEvent.keyDown(canvas, { key: "Enter" });
  expect(board.sent()).toEqual([]);
  await act(async () => void fireEvent.keyDown(document.activeElement!, press));
  expect(board.sent()).toMatchObject([
    {
      letter: {
        comments: [
          { body: "Say which review." },
          { body: "Name the reviewer." },
        ],
      },
    },
  ]);
});

test("the bar and panel show the shortcut after Send, and Ctrl+Enter on a draft tick sends only the checked drafts", async () => {
  const board = await twoWritten(1440);
  const send = within(bar(board)!).getByRole("button", { name: "Send" });
  expect(send.textContent).toBe("Send⌘↵");
  expect(send.getAttribute("aria-keyshortcuts")).toBe(
    "Meta+Enter Control+Enter",
  );
  const shown = listOpened(board.view.container);
  const tick = within(shown).getByRole("checkbox", { name: "Send draft 1" });
  fireEvent.click(tick);
  expect(
    within(shown).getByRole("button", { name: "Send 1" }).textContent,
  ).toBe("Send 1⌘↵");
  await act(
    async () => void fireEvent.keyDown(tick, { key: "Enter", ctrlKey: true }),
  );
  expect(board.sent()).toMatchObject([
    { letter: { comments: [{ body: "Name the reviewer." }] } },
  ]);
});

test("the send shortcut respects search, an open editor, and a disabled Send", async () => {
  const board = await twoWritten(700);
  const shown = listOpened(board.view.container);
  const search = within(shown).getByRole("searchbox", {
    name: "Search comments",
  });
  const press = { key: "Enter", metaKey: true };
  fireEvent.keyDown(search, press);
  fireEvent.change(search, { target: { value: "reviewer" } });
  fireEvent.keyDown(shown, press);
  fireEvent.change(search, { target: { value: "" } });
  fireEvent.click(within(shown).getByRole("button", { name: "Edit draft 1" }));
  fireEvent.keyDown(shown, press);
  const field = within(shown).getByRole("textbox", { name: "Draft 1" });
  fireEvent.change(field, { target: { value: "A new question." } });
  fireEvent.keyDown(field, press);
  expect(board.sent()).toEqual([]);
  await act(async () => void fireEvent.keyDown(document.body, press));
  expect(board.sent()).toMatchObject([
    {
      letter: {
        comments: [{ body: "A new question." }, { body: "Name the reviewer." }],
      },
    },
  ]);
});

test("only the board with focus sends, and a dialog keeps the shortcut", async () => {
  const first = await twoWritten(1440);
  const second = await twoWritten(1440);
  const panel = listOpened(second.view.container);
  const press = { key: "Enter", metaKey: true };
  const modal = document.createElement("div");
  modal.setAttribute("aria-modal", "true");
  second.view.container.append(modal);
  fireEvent.keyDown(panel, press);
  modal.remove();
  fireEvent.keyDown(document.body, press);
  expect([first.sent(), second.sent()]).toEqual([[], []]);
  await act(async () => void fireEvent.keyDown(panel, press));
  expect([first.sent().length, second.sent().length]).toEqual([0, 1]);
});

test("the mode opens no list: the bar names the comments and what waits, and the list opens in the bar's place, so one Send is in sight, with its drafts numbered and to whom they go", async () => {
  const board = await twoWritten(1440);
  const before = [
    panel(board),
    bar(board)?.querySelector("button")?.textContent,
  ];
  const shown = listOpened(board.view.container);
  const rows = [...shown.querySelectorAll("[data-panel-comment]")].map(
    (row) => [
      row.querySelector("[data-number]")?.textContent,
      row.querySelector("[data-panel-words]")?.textContent,
    ],
  );
  const facts = [
    shown.getAttribute("data-comment-panel"),
    shown.getAttribute("aria-label"),
    rows,
    within(shown).queryByText("2 comments to send") !== null,
    shown.querySelector("[data-panel-to]")?.textContent?.startsWith("To "),
    bar(board),
    within(board.view.container).getAllByRole("button", { name: /^Send/ })
      .length,
  ];
  fireEvent.click(within(shown).getByRole("button", { name: "Send 2" }));
  expect([...before, ...facts, board.sent().length]).toEqual([
    null,
    "Comments · 2 to send to Willow",
    "dock",
    "Board comments",
    [
      ["1", "Say which review."],
      ["2", "Name the reviewer."],
    ],
    true,
    true,
    null,
    1,
    1,
  ]);
});

test("a draft held back by its tick stays out of Send, and the count says so", async () => {
  const board = await twoWritten(1440);
  const shown = listOpened(board.view.container);
  fireEvent.click(
    within(shown).getByRole("checkbox", { name: "Send draft 1" }),
  );
  const words = within(shown).getByText(
    "1 comment to send · 1 held back",
  ).textContent;
  fireEvent.click(within(shown).getByRole("button", { name: "Send 1" }));
  const letters = board.sent() as readonly {
    readonly letter: {
      readonly comments: readonly { readonly body: string }[];
    };
  }[];
  expect([
    words,
    letters.map((one) => one.letter.comments.map((comment) => comment.body)),
  ]).toEqual(["1 comment to send · 1 held back", [["Name the reviewer."]]]);
});

test("the list's close brings the bar back and leaves the comment mode as it was", async () => {
  const board = await twoWritten(1440);
  listOpened(board.view.container);
  fireEvent.click(
    within(panel(board)!).getByRole("button", { name: "Close comments" }),
  );
  expect([
    panel(board),
    bar(board) !== null,
    board.view.container
      .querySelector("[data-conversation]")!
      .hasAttribute("data-commenting"),
  ]).toEqual([null, true, true]);
});

test("with every reply read and the mode off, the bar still stands while the board holds comments, and with nothing to send it offers no Send", async () => {
  const board = await boardWith(fixture(), TendyId.spelled("t-moss"), {}, 1440);
  listOpened(board.view.container);
  fireEvent.click(
    within(panel(board)!).getByRole("button", { name: /^Open comment/ }),
  );
  fireEvent.click(
    within(panel(board)!).getByRole("button", { name: "Close comments" }),
  );
  expect([
    bar(board)?.textContent,
    within(bar(board)!).queryByRole("button", { name: /^Send/ }),
    panel(board),
  ]).toEqual(["Comments", null, null]);
});

test("on a narrow board the bar at the foot says what waits and to whom, and opens the list as a sheet", async () => {
  const board = await twoWritten(700);
  const send = within(bar(board)!).getByRole("button", { name: "Send" });
  expect(send.querySelector("kbd")).toBeNull();
  expect(send.getAttribute("aria-keyshortcuts")).toBe(
    "Meta+Enter Control+Enter",
  );
  const before = [
    panel(board),
    bar(board)!.textContent?.includes("2 to send to "),
  ];
  expect([
    ...before,
    listOpened(board.view.container).getAttribute("data-comment-panel"),
  ]).toEqual([null, true, "sheet"]);
});

test("a comment whose page is no longer drawn stays in the panel in its own group, named by the words it was on, and opens there whole to take a reply", async () => {
  const gone = {
    id: ThreadId.spelled("th-gone-1"),
    tendy: WILLOW,
    from: { kind: "person" as const },
    about: {
      kind: "page" as const,
      page: PageId.spelled("old-plan"),
      on: {
        kind: "element" as const,
        selector: "p:nth-of-type(2)",
        quote: "ship on Friday",
      },
    },
    body: "Friday is too soon.",
    at: "2026-11-11T11:21:00.000Z",
    replies: [
      {
        from: { kind: "tendy" as const, tendy: WILLOW },
        body: "Moved to Monday.",
        at: "2026-11-11T11:23:00.000Z",
      },
    ],
    resolved: null,
  };
  const data = fixture();
  const board = await boardWith(
    { ...data, threads: [...data.threads, gone] },
    WILLOW,
    {},
    1440,
  );
  listOpened(board.view.container);
  const group = within(panel(board)!).getByRole("region", {
    name: "No longer on the board",
  });
  const row = within(group).getByRole("button", { name: /^Open comment 1: / });
  const said = row.querySelector("[data-panel-place]")?.textContent;
  fireEvent.click(row);
  const thread = within(group).getByRole("article");
  expect([
    said,
    thread.textContent?.includes("Friday is too soon."),
    thread.textContent?.includes("Moved to Monday."),
    within(thread).queryByRole("textbox", { name: "Reply" }) !== null,
  ]).toEqual(["On the words “ship on Friday”", true, true, true]);
});

test("with the mode off, a reply not yet seen is said by the bar at the board's foot, and its row in the panel says how many and who replied", async () => {
  const board = await boardWith(fixture(), TendyId.spelled("t-moss"), {}, 700);
  const said = bar(board)?.textContent ?? null;
  fireEvent.click(
    within(bar(board)!).getByRole("button", { name: /^Comments/ }),
  );
  const row = panel(board)!.querySelector<HTMLElement>(
    '[data-panel-comment="th-rounding-1"]',
  )!;
  expect([
    said?.includes("1 new reply"),
    row.querySelector("[data-panel-unread]")?.textContent,
    row.querySelector("[data-panel-reply]")?.textContent,
  ]).toEqual([true, "1 new reply", "Moss replied"]);
});

test("on the phone the list opens as a sheet over a dimmed backdrop, and tapping the backdrop closes it without reaching what is under it", async () => {
  const board = await boardWith(fixture(), TendyId.spelled("t-moss"), {}, 390);
  fireEvent.click(
    within(bar(board)!).getByRole("button", { name: /^Comments/ }),
  );
  const sheet = panel(board)?.getAttribute("data-comment-panel");
  const dimmed =
    board.view.container.querySelector<HTMLElement>("[data-scrim]");
  const was = dimmed !== null;
  fireEvent.click(dimmed ?? document.body);
  expect([
    sheet,
    was,
    panel(board),
    board.view.container.querySelectorAll("[data-selected]").length,
  ]).toEqual(["sheet", true, null, 0]);
});

test("a comment no longer on the board, opened in the panel, says where it was and what was said once each", async () => {
  const gone = {
    id: ThreadId.spelled("th-gone-1"),
    tendy: WILLOW,
    from: { kind: "person" as const },
    about: {
      kind: "page" as const,
      page: PageId.spelled("old-plan"),
      on: {
        kind: "element" as const,
        selector: "p:nth-of-type(2)",
        quote: "ship on Friday",
      },
    },
    body: "Friday is too soon.",
    at: "2026-11-11T11:21:00.000Z",
    replies: [],
    resolved: null,
  };
  const data = fixture();
  const board = await boardWith(
    { ...data, threads: [...data.threads, gone] },
    WILLOW,
    {},
    1440,
  );
  listOpened(board.view.container);
  const group = within(panel(board)!).getByRole("region", {
    name: "No longer on the board",
  });
  fireEvent.click(
    within(group).getByRole("button", { name: /^Open comment 1: / }),
  );
  const said = (words: string): number =>
    group.textContent?.split(words).length ?? 0;
  expect([
    said("“ship on Friday”") - 1,
    said("no longer on the board") - 1,
    said("Friday is too soon.") - 1,
  ]).toEqual([1, 0, 1]);
});

test("under No longer on the board a comment on a page as a whole is named by its page alone, the heading not said again", async () => {
  const gone = {
    id: ThreadId.spelled("th-gone-2"),
    tendy: WILLOW,
    from: { kind: "person" as const },
    about: {
      kind: "page" as const,
      page: PageId.spelled("old-plan"),
      on: { kind: "page" as const },
    },
    body: "Drop this page.",
    at: "2026-11-11T11:21:00.000Z",
    replies: [],
    resolved: null,
  };
  const data = fixture();
  const board = await boardWith(
    { ...data, threads: [...data.threads, gone] },
    WILLOW,
    {},
    1440,
  );
  listOpened(board.view.container);
  const group = within(panel(board)!).getByRole("region", {
    name: "No longer on the board",
  });
  const place = group.querySelector("[data-panel-place]")?.textContent ?? "";
  expect([place.startsWith("On "), place.includes("no longer")]).toEqual([
    true,
    false,
  ]);
});

test("an open thread's Reply field is a press on touch: at least 40 px high", async () => {
  const gone = {
    id: ThreadId.spelled("th-gone-3"),
    tendy: WILLOW,
    from: { kind: "person" as const },
    about: {
      kind: "page" as const,
      page: PageId.spelled("old-plan"),
      on: { kind: "element" as const, selector: "p", quote: "ship on Friday" },
    },
    body: "Friday is too soon.",
    at: "2026-11-11T11:21:00.000Z",
    replies: [],
    resolved: null,
  };
  const data = fixture();
  const board = await boardWith(
    { ...data, threads: [...data.threads, gone] },
    WILLOW,
    {},
    1440,
  );
  listOpened(board.view.container);
  const group = within(panel(board)!).getByRole("region", {
    name: "No longer on the board",
  });
  fireEvent.click(
    within(group).getByRole("button", { name: /^Open comment 1: / }),
  );
  expect(
    within(group)
      .getByRole("textbox", { name: "Reply" })
      .classList.contains("touch:min-h-11"),
  ).toBe(true);
});

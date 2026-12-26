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
  fakeClient,
  waiting,
  type Script,
} from "../../../../packages/client/src/fake";
import {
  formatOf,
  PageId,
  TendyId,
  ThreadId,
  type On,
  type PageBody,
  type Thread,
  type WaitingCall,
} from "../../../../packages/protocol/src/index";
import type { DrawingView } from "../../../../packages/view/src/index";
import { FIXTURE_NOW } from "../../../../packages/view/src/fake";
import { seqIds } from "../../../../packages/world/src/fake";
import { drawnWith } from "../../test-support/boards";
import { CommentsGiven } from "../../test-support/comments";
import { focusAskedWhile, noneScrolled } from "../../test-support/focus";
import { answersBodies, namedBy } from "../../test-support/pages";
import { RENDERS } from "../descriptions/region-kinds/regions";
import { WordsContext, type Words } from "../transcript/markdown";
import { NO_TENDY_REFS } from "../transcript/tendy-refs";

const OTTER = TendyId.spelled("t-dusk-otter");
const HANDOFF = PageId.spelled("handoff");

const MARKDOWN = [
  "# Rounding handed to review",
  "",
  "The invoice lines now round **half to even**.",
  "",
  "- Line totals round once, at the end.",
  "- Credits use the same rule.",
  "",
  "Ask finance before you change it.",
].join("\n");

const markdown: PageBody = { kind: "markdown", markdown: MARKDOWN };

const html: PageBody = { kind: "html", html: "<h1>Invoice 1042</h1>" };

afterEach(() => {
  document.getSelection()?.removeAllRanges();
  cleanup();
});

const threadOf = (id: string, on: On, more: Partial<Thread>): Thread => ({
  id: ThreadId.spelled(id),
  tendy: OTTER,
  from: { kind: "person" },
  about: { kind: "page", page: HANDOFF, on },
  body: `words of ${id}`,
  at: "2026-11-11T11:20:00.000Z",
  replies: [],
  resolved: null,
  ...more,
});

const on = (selector: string, quote: string): On => ({
  kind: "element",
  selector,
  quote,
});

const DONE: Script = {
  "comments.send": () => answered({ sent: 1 }),
  "comments.reply": () => answered({ replied: 1 }),
  "comments.resolve": () => answered({ resolved: 1 }),
};

const mounted = async (
  body: PageBody,
  threads: readonly Thread[],
  script: Script,
) => {
  let held = { revision: 1, body };
  const bodies = () => [{ tendy: OTTER, page: HANDOFF, ...held }];
  const client = fakeClient({
    live: [],
    reachable: true,
    script: {
      ...script,
      "boards.page": (asked) => answersBodies(bodies())(asked),
    },
    stream: [],
  });
  const ids = seqIds();
  const Drawn = RENDERS.drawn;
  const drawing = (): DrawingView => ({
    by: "Willow",
    maker: "Willow",
    line: "Drawn by Willow just now.",
    drawing: {
      kind: "page",
      tendy: OTTER,
      page: HANDOFF,
      format: formatOf(held.body),
      revision: held.revision,
      on: { board: { kind: "tendy", tendy: OTTER }, region: "canvas" as never },
    },
  });
  let shownWaiting: readonly WaitingCall[] = [];
  const ui = (shownThreads: readonly Thread[]) => (
    <CommentsGiven
      call={client.call}
      ids={ids}
      threads={shownThreads}
      waiting={shownWaiting}
      named={namedBy(bodies())}
      now={FIXTURE_NOW}
    >
      <Drawn title="Handoff" view={drawing()} />
    </CommentsGiven>
  );
  let lastThreads = threads;
  const { view, scroll } = drawnWith(ui(threads));
  const region = () =>
    view.container.querySelector("[data-commentable]") as HTMLElement;
  await waitFor(() => expect(region()).not.toBeNull());
  return {
    client,
    region,
    scroll,
    waits: (waiting: readonly WaitingCall[]) => {
      shownWaiting = waiting;
      act(() => view.rerender(ui(lastThreads)));
    },
    redraw: async (shownBody: PageBody, shownThreads: readonly Thread[]) => {
      const before = region().textContent;
      held = { revision: held.revision + 1, body: shownBody };
      lastThreads = shownThreads;
      view.rerender(ui(shownThreads));
      await waitFor(() => expect(region().textContent).not.toBe(before));
    },
    sent: (name: string) =>
      client.calls
        .filter((call) => call.name === name)
        .map((call) => call.input),
  };
};

const waitingOn = (
  id: string,
  procedure: WaitingCall["procedure"],
  about: WaitingCall["about"],
  refused: WaitingCall["refused"],
): WaitingCall => ({
  id,
  procedure,
  about,
  machine: "devbox",
  at: "2026-11-11T11:28:00.000Z",
  hand: { kind: "person" },
  from: { kind: "person" },
  refused,
});

const sendWaiting = (refused: WaitingCall["refused"]): WaitingCall =>
  waitingOn(
    "call-7",
    "comments.send",
    { kind: "tendy", tendy: OTTER },
    refused,
  );

const cardOf = (region: HTMLElement) =>
  region.closest<HTMLElement>("[data-card]")!;
const cardBarOf = (region: HTMLElement) =>
  cardOf(region).querySelector<HTMLElement>("[data-card-bar]")!;
const commentPress = (region: HTMLElement) =>
  within(cardOf(region)).getByRole("button", { name: /^Comment on/ });
const target = (region: HTMLElement, spot: string) =>
  region.querySelector(`[data-comment-target="${spot}"]`) as HTMLElement;
const composer = (region: HTMLElement) =>
  within(region).queryByRole("textbox", {
    name: "Comment",
  }) as HTMLTextAreaElement | null;
const type = (box: HTMLTextAreaElement, words: string) =>
  fireEvent.change(box, { target: { value: words } });
const commit = (box: HTMLTextAreaElement) =>
  fireEvent.keyDown(box, { key: "Enter", metaKey: true });
const drafts = (region: HTMLElement) =>
  [...region.querySelectorAll("[data-draft]")].map(
    (draft) => draft.querySelector("[data-draft-words]")?.textContent ?? "",
  );
const sentenceOf = (region: HTMLElement) => {
  const draft = region.querySelector<HTMLElement>("[data-draft]")!;
  return `${draft.querySelector("[data-draft-place]")?.textContent}: ${draft.querySelector("[data-draft-words]")?.textContent}`;
};
const sendLine = (region: HTMLElement) =>
  region.querySelector("[data-send-line]") as HTMLElement | null;

const opened = (region: HTMLElement, spot: string) => {
  fireEvent.click(target(region, spot));
  fireEvent.click(commentPress(region));
};

const drafted = (region: HTMLElement, spot: string, words: string) => {
  opened(region, spot);
  const box = composer(region)!;
  type(box, words);
  commit(box);
};

const onWhole = (region: HTMLElement) => {
  if (
    region.querySelector('[data-comment-target][aria-pressed="true"]') !== null
  )
    fireEvent.keyDown(cardOf(region), { key: "Escape" });
  fireEvent.click(commentPress(region));
};

const selectIn = (element: Element, words: string) => {
  const walker = document.createTreeWalker(
    element,
    document.defaultView!.NodeFilter.SHOW_TEXT,
  );
  let node = walker.nextNode();
  while (node !== null && !(node.textContent ?? "").includes(words))
    node = walker.nextNode();
  const start = node!.textContent!.indexOf(words);
  const range = document.createRange();
  range.setStart(node!, start);
  range.setEnd(node!, start + words.length);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(range);
};

describe("selecting the page", () => {
  test("no Comment press and no block control shows until the card is selected; selected, its bar's Comment is a glyph named with its whole action and its key, M comments on the page as a whole, and Esc clears the selection", async () => {
    const { region } = await mounted(markdown, [], DONE);
    const before = [
      within(cardOf(region())).queryAllByRole("button", { name: /Comment/ })
        .length,
      region().querySelector("[data-comment-target]"),
    ];
    fireEvent.click(cardOf(region()));
    const comment = commentPress(region());
    const shown = [
      comment.getAttribute("aria-label"),
      comment.textContent,
      comment.querySelector("svg") !== null,
    ];
    fireEvent.keyDown(cardOf(region()), { key: "n" });
    const afterN = composer(region());
    fireEvent.keyDown(cardOf(region()), { key: "m" });
    const onPage =
      within(cardBarOf(region())).getByText("On the page as a whole") !== null;
    fireEvent.keyDown(composer(cardBarOf(region()))!, { key: "Escape" });
    fireEvent.keyDown(cardOf(region()), { key: "Escape" });
    expect([
      before,
      shown,
      afterN,
      onPage,
      cardOf(region()).hasAttribute("data-selected"),
      within(cardOf(region())).queryAllByRole("button", { name: /^Comment on/ })
        .length,
    ]).toEqual([
      [0, null],
      ["Comment on Handoff", "", true],
      null,
      true,
      false,
      0,
    ]);
  });

  test("M typed into a text field, or with ⌘ held, opens nothing", async () => {
    const { region } = await mounted(
      markdown,
      [threadOf("th-1", { kind: "page" }, {})],
      DONE,
    );
    fireEvent.click(cardOf(region()));
    fireEvent.keyDown(
      within(region()).getByRole("textbox", { name: "Reply" }),
      { key: "m" },
    );
    fireEvent.keyDown(cardOf(region()), { key: "m", metaKey: true });
    expect(composer(region())).toBeNull();
  });

  test("a first press on a block selects the card, not the block, and opens nothing", async () => {
    const { region } = await mounted(markdown, [], DONE);
    fireEvent.click(
      region().querySelector('[data-block="p:nth-of-type(1)"] p')!,
    );
    expect([
      composer(region()),
      cardOf(region()).hasAttribute("data-selected"),
      region().querySelector('[data-comment-target][aria-pressed="true"]'),
    ]).toEqual([null, true, null]);
  });

  test("in the selected card a drag that selects words in a block selects that block and opens nothing until Comment", async () => {
    const { region } = await mounted(markdown, [], DONE);
    fireEvent.click(cardOf(region()));
    selectIn(target(region(), "p:nth-of-type(1)"), "half to even");
    fireEvent.click(target(region(), "p:nth-of-type(1)"));
    const before = composer(region());
    fireEvent.click(commentPress(region()));
    expect([
      before,
      commentPress(region()).getAttribute("aria-label"),
      within(region()).getByText("On the words “half to even”") !== null,
    ]).toEqual([null, "Comment on the words “half to even” in Handoff", true]);
  });

  test("a press on one list item picks that item, not its list: the bar comments on the item's words, the item alone is washed while its composer is open, and the comment is on the item", async () => {
    const { region } = await mounted(markdown, [], DONE);
    fireEvent.click(cardOf(region()));
    const item = within(target(region(), "ul:nth-of-type(1)")).getByText(
      "Credits use the same rule.",
    );
    fireEvent.click(item);
    const label = commentPress(region()).getAttribute("aria-label");
    fireEvent.click(commentPress(region()));
    const washed = [...region().querySelectorAll("[data-comment-wash]")].map(
      (one) => one.tagName.toLowerCase(),
    );
    expect([
      label,
      washed,
      within(region()).getByText(
        "On the words “Credits use the same rule.”",
      ) !== null,
    ]).toEqual([
      "Comment on the words “Credits use the same rule.” in Handoff",
      ["li"],
      true,
    ]);
  });

  test("a drag across words of a card that is not selected selects it, and its bar offers Comment on those words", async () => {
    const { region } = await mounted(markdown, [], DONE);
    const words = region().querySelector('[data-block="p:nth-of-type(1)"] p')!;
    fireEvent.pointerDown(words, {
      pointerId: 1,
      button: 0,
      pointerType: "mouse",
    });
    selectIn(words as HTMLElement, "now round");
    fireEvent.click(words);
    expect([
      cardOf(region()).hasAttribute("data-selected"),
      commentPress(region()).getAttribute("aria-label"),
    ]).toEqual([true, "Comment on the words “now round” in Handoff"]);
    fireEvent.click(commentPress(region()));
    expect(
      within(region()).getByText("On the words “now round”"),
    ).toBeDefined();
  });

  test("words selected in a card with no drag, as a long press on a phone does, select it and offer Comment on them", async () => {
    const { region } = await mounted(markdown, [], DONE);
    act(() => {
      selectIn(
        region().querySelector<HTMLElement>(
          '[data-block="p:nth-of-type(1)"] p',
        )!,
        "now round",
      );
      document.dispatchEvent(
        new document.defaultView!.Event("selectionchange"),
      );
    });
    expect([
      cardOf(region()).hasAttribute("data-selected"),
      commentPress(region()).getAttribute("aria-label"),
    ]).toEqual([true, "Comment on the words “now round” in Handoff"]);
  });

  test("Esc with nothing selected is left to the page", async () => {
    const { region } = await mounted(markdown, [], DONE);
    expect(fireEvent.keyDown(region(), { key: "Escape" })).toBe(true);
  });

  test("a page with no comments draws no thread space and no Resolved fold", async () => {
    const { region } = await mounted(markdown, [], DONE);
    expect(region().querySelector("[data-comments-on]")).toBeNull();
    expect(region().querySelector("[data-resolved-fold]")).toBeNull();
  });
});

describe("copying a markdown page", () => {
  test("a selected markdown page's bar copies the markdown the app already holds, by the same press with the same words as a words page, and says so", async () => {
    const copied: string[] = [];
    const said: unknown[] = [];
    const words: Words = {
      open: () => {},
      copy: async (text) => void copied.push(text),
      file: async () => ({ kind: "opened" }),
      notice: (notice) => void said.push(notice),
      tendies: NO_TENDY_REFS,
      machine: null,
    };
    const client = fakeClient({
      live: [],
      reachable: true,
      script: {
        "boards.page": answersBodies([
          { tendy: OTTER, page: HANDOFF, revision: 1, body: markdown },
        ]),
      },
      stream: [],
    });
    const Drawn = RENDERS.drawn;
    const drawing: DrawingView = {
      by: "Willow",
      maker: "Willow",
      line: "Drawn by Willow just now.",
      drawing: {
        kind: "page",
        tendy: OTTER,
        page: HANDOFF,
        format: "markdown",
        revision: 1,
        on: {
          board: { kind: "tendy", tendy: OTTER },
          region: "canvas" as never,
        },
      },
    };
    const { view } = drawnWith(
      <CommentsGiven
        call={client.call}
        ids={seqIds()}
        threads={[]}
        waiting={[]}
        named={namedBy([
          { tendy: OTTER, page: HANDOFF, revision: 1, body: markdown },
        ])}
        now={FIXTURE_NOW}
      >
        <WordsContext.Provider value={words}>
          <Drawn title="Handoff" view={drawing} />
        </WordsContext.Provider>
      </CommentsGiven>,
    );
    await waitFor(() =>
      expect(view.container.querySelector("[data-commentable]")).not.toBeNull(),
    );
    const card = cardOf(
      view.container.querySelector<HTMLElement>("[data-commentable]")!,
    );
    fireEvent.click(card);
    fireEvent.click(
      within(card).getByRole("button", { name: "Copy the words of Handoff" }),
    );
    await waitFor(() => expect(said.length).toBe(1));
    expect([copied, said]).toEqual([
      [MARKDOWN],
      [{ words: "Copied the words of Handoff", tone: "info" }],
    ]);
  });
});

describe("a comment on a markdown block", () => {
  test("opens its composer under the block, and ⌘↵ makes a draft whose sentence names the page and quotes the block's words", async () => {
    const { region } = await mounted(markdown, [], DONE);
    fireEvent.click(cardOf(region()));
    opened(region(), "p:nth-of-type(1)");
    const box = composer(region())!;
    expect(box.closest('[data-block="p:nth-of-type(1)"]')).not.toBeNull();
    expect(
      within(region()).getByText(
        "On the words “The invoice lines now round half to even.”",
      ),
    ).toBeDefined();
    type(box, "Who asked for this?");
    commit(box);
    const draft = region().querySelector(
      '[data-block="p:nth-of-type(1)"] [data-draft]',
    ) as HTMLElement;
    expect([
      composer(region()),
      `${draft.querySelector("[data-draft-place]")?.textContent}: ${draft.querySelector("[data-draft-words]")?.textContent}`,
      draft
        .querySelector("[data-draft-state]")
        ?.textContent?.startsWith("Not sent · to Willow"),
    ]).toEqual([
      null,
      "On the words “The invoice lines now round half to even.” in Rounding handed to review: Who asked for this?",
      true,
    ]);
  });

  test("quotes the words selected inside the block when Enter selects it", async () => {
    const { region, sent } = await mounted(markdown, [], DONE);
    fireEvent.click(cardOf(region()));
    const block = target(region(), "p:nth-of-type(1)");
    selectIn(block, "half to even");
    fireEvent.keyDown(block, { key: "Enter" });
    fireEvent.click(commentPress(region()));
    expect(
      within(region()).getByText("On the words “half to even”"),
    ).toBeDefined();
    type(composer(region())!, "Banker's rounding?");
    commit(composer(region())!);
    fireEvent.click(
      within(sendLine(region())!).getByRole("button", { name: "Send" }),
    );
    expect(sent("comments.send")).toEqual([
      {
        letter: {
          kind: "comments",
          to: OTTER,
          comments: [
            {
              about: {
                kind: "page",
                page: HANDOFF,
                on: on("p:nth-of-type(1)", "half to even"),
              },
              body: "Banker's rounding?",
            },
          ],
        },
        key: "id-2",
      },
    ]);
  });

  test("a press on one item of a list comments on that item, named under its list and quoting its words, and its thread stands with its list", async () => {
    const { region, sent } = await mounted(markdown, [], DONE);
    fireEvent.click(cardOf(region()));
    fireEvent.click(
      within(target(region(), "ul:nth-of-type(1)")).getByText(
        "Credits use the same rule.",
      ),
    );
    fireEvent.click(commentPress(region()));
    expect(
      within(region()).getByText("On the words “Credits use the same rule.”"),
    ).toBeDefined();
    type(composer(region())!, "Credit notes too?");
    commit(composer(region())!);
    const draft = region().querySelector(
      '[data-block="ul:nth-of-type(1)"] [data-draft]',
    );
    fireEvent.click(
      within(sendLine(region())!).getByRole("button", { name: "Send" }),
    );
    expect([draft !== null, sent("comments.send")]).toEqual([
      true,
      [
        {
          letter: {
            kind: "comments",
            to: OTTER,
            comments: [
              {
                about: {
                  kind: "page",
                  page: HANDOFF,
                  on: on(
                    "ul:nth-of-type(1) > li:nth-of-type(2)",
                    "Credits use the same rule.",
                  ),
                },
                body: "Credit notes too?",
              },
            ],
          },
          key: "id-2",
        },
      ],
    ]);
  });

  test("a selection in another block is not this block's quote", async () => {
    const { region } = await mounted(markdown, [], DONE);
    fireEvent.click(cardOf(region()));
    selectIn(target(region(), "p:nth-of-type(2)"), "finance");
    opened(region(), "h1:nth-of-type(1)");
    expect(
      within(region()).getByText("On the words “Rounding handed to review”"),
    ).toBeDefined();
  });

  test("blank words commit nothing and keep the composer open", async () => {
    const { region } = await mounted(markdown, [], DONE);
    fireEvent.click(cardOf(region()));
    opened(region(), "p:nth-of-type(1)");
    type(composer(region())!, "   ");
    commit(composer(region())!);
    fireEvent.click(
      within(region()).getByRole("button", { name: "Add comment" }),
    );
    expect(drafts(region())).toEqual([]);
    expect(composer(region())).not.toBeNull();
  });

  test("only Enter or Space on the block itself selects it: another key, or Enter on a press inside it, selects nothing", async () => {
    const { region } = await mounted(
      { kind: "markdown", markdown: "```ts\nconst rounded = 1\n```" },
      [],
      DONE,
    );
    fireEvent.click(cardOf(region()));
    fireEvent.keyDown(target(region(), "pre:nth-of-type(1)"), { key: "a" });
    fireEvent.keyDown(
      within(target(region(), "pre:nth-of-type(1)")).getByRole("button", {
        name: /Copy/,
      }),
      { key: "Enter" },
    );
    const before = target(region(), "pre:nth-of-type(1)").getAttribute(
      "aria-pressed",
    );
    fireEvent.keyDown(target(region(), "pre:nth-of-type(1)"), { key: " " });
    fireEvent.click(commentPress(region()));
    expect([
      before,
      within(region()).getByText("On the words “const rounded = 1”") !== null,
    ]).toEqual(["false", true]);
  });

  test("Esc closes the composer, keeps the card and the block selected, and keeps what was typed as a draft, as the old app did", async () => {
    const { region } = await mounted(markdown, [], DONE);
    fireEvent.click(cardOf(region()));
    opened(region(), "ul:nth-of-type(1)");
    type(composer(region())!, "half a thought");
    fireEvent.keyDown(composer(region())!, { key: "Escape" });
    expect([
      composer(region()),
      cardOf(region()).hasAttribute("data-selected"),
      target(region(), "ul:nth-of-type(1)").getAttribute("aria-pressed"),
    ]).toEqual([null, true, "true"]);
    expect(drafts(region())).toEqual(["half a thought"]);
  });

  test("Tab and the arrow keys move between every block of the selected card, in page order", async () => {
    const { region } = await mounted(markdown, [], DONE);
    fireEvent.click(cardOf(region()));
    const order = [...region().querySelectorAll("[data-comment-target]")].map(
      (each) => each.getAttribute("data-comment-target"),
    );
    expect(order).toEqual([
      "h1:nth-of-type(1)",
      "p:nth-of-type(1)",
      "ul:nth-of-type(1)",
      "p:nth-of-type(2)",
    ]);
    expect(
      [...region().querySelectorAll("[data-comment-target]")].every(
        (each) => (each as HTMLElement).tabIndex === 0,
      ),
    ).toBe(true);
    target(region(), "h1:nth-of-type(1)").focus({ preventScroll: true });
    fireEvent.keyDown(target(region(), "h1:nth-of-type(1)"), {
      key: "ArrowDown",
    });
    expect(document.activeElement).toBe(target(region(), "p:nth-of-type(1)"));
    fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" });
    fireEvent.keyDown(document.activeElement!, { key: "ArrowUp" });
    expect(document.activeElement).toBe(target(region(), "p:nth-of-type(1)"));
    target(region(), "p:nth-of-type(2)").focus({ preventScroll: true });
    expect(
      fireEvent.keyDown(document.activeElement!, { key: "ArrowDown" }),
    ).toBe(true);
    expect(document.activeElement).toBe(target(region(), "p:nth-of-type(2)"));
  });

  test("an arrow key typed in a box under a block moves nothing", async () => {
    const { region } = await mounted(markdown, [], DONE);
    fireEvent.click(cardOf(region()));
    opened(region(), "p:nth-of-type(1)");
    expect(fireEvent.keyDown(composer(region())!, { key: "ArrowDown" })).toBe(
      true,
    );
    expect(document.activeElement).toBe(composer(region()));
  });

  test("rewording a draft leaves the block's unsent words as they were, and Esc keeps the new wording, as the old app did", async () => {
    const { region } = await mounted(markdown, [], DONE);
    fireEvent.click(cardOf(region()));
    drafted(region(), "p:nth-of-type(2)", "first words");
    opened(region(), "p:nth-of-type(2)");
    type(composer(region())!, "unsent words");
    fireEvent.click(
      within(region().querySelector("[data-draft]") as HTMLElement).getByRole(
        "button",
        { name: "Edit" },
      ),
    );
    type(composer(region())!, "reworded");
    fireEvent.keyDown(composer(region())!, { key: "Escape" });
    opened(region(), "p:nth-of-type(2)");
    expect(composer(region())!.value).toBe("unsent words");
    expect(drafts(region())).toEqual(["reworded"]);
  });

  test("clearing the selection closes an open composer", async () => {
    const { region } = await mounted(markdown, [], DONE);
    fireEvent.click(cardOf(region()));
    opened(region(), "p:nth-of-type(1)");
    fireEvent.keyDown(cardOf(region()), { key: "Escape" });
    fireEvent.keyDown(cardOf(region()), { key: "Escape" });
    expect(composer(region())).toBeNull();
  });

  test("a draft is reworded and deleted from its own presses", async () => {
    const { region } = await mounted(markdown, [], DONE);
    fireEvent.click(cardOf(region()));
    drafted(region(), "p:nth-of-type(2)", "first words");
    fireEvent.click(
      within(region().querySelector("[data-draft]") as HTMLElement).getByRole(
        "button",
        { name: "Edit" },
      ),
    );
    expect(composer(region())!.value).toBe("first words");
    type(composer(region())!, "better words");
    commit(composer(region())!);
    expect(drafts(region())).toEqual(["better words"]);
    fireEvent.click(
      within(region().querySelector("[data-draft]") as HTMLElement).getByRole(
        "button",
        { name: "Delete" },
      ),
    );
    expect(drafts(region())).toEqual([]);
    expect(sendLine(region())).toBeNull();
  });
});

describe("an unsent comment, as it reads", () => {
  test("the person's words lead, then the line the Tendy reads them under in the same words; it says Not sent once, with its presses beside the state and never under words, and the send line says to send", async () => {
    const { region } = await mounted(markdown, [], DONE);
    fireEvent.click(cardOf(region()));
    drafted(region(), "p:nth-of-type(2)", "Say which review.");
    const draft = region().querySelector<HTMLElement>("[data-draft]")!;
    const state = draft.querySelector<HTMLElement>("[data-draft-state]")!;
    expect([
      [...draft.children].map((one) =>
        one.getAttribute("data-draft-words") !== null
          ? "words"
          : one.getAttribute("data-draft-place") !== null
            ? "place"
            : one.getAttribute("data-draft-state") !== null
              ? "state"
              : "other",
      ),
      draft.querySelector("[data-draft-words]")!.textContent,
      `${draft.querySelector("[data-draft-place]")!.textContent}: ${draft.querySelector("[data-draft-words]")!.textContent}`,
      (draft.textContent ?? "").split("Not sent").length - 1,
      (draft.textContent ?? "").includes("Comment 1"),
      state.querySelector("p, [data-draft-place]"),
      sendLine(region())!.textContent?.includes("1 comment to send"),
      (sendLine(region())!.textContent ?? "").includes("not sent"),
    ]).toEqual([
      ["words", "place", "state"],
      "Say which review.",
      sentenceOf(region()),
      1,
      false,
      null,
      true,
      false,
    ]);
  });
});

describe("a comment on the page as a whole", () => {
  test("on markdown is what Comment opens with no block selected, beside its card's bar and not in the page, and the bar keeps Comment and Copy", async () => {
    const { region } = await mounted(markdown, [], DONE);
    fireEvent.click(cardOf(region()));
    onWhole(region());
    expect([
      within(cardBarOf(region())).queryByText("On the page as a whole") !==
        null,
      composer(region()),
      within(cardBarOf(region()))
        .queryAllByRole("button")
        .map((press) => press.getAttribute("aria-label"))
        .filter((name) => name !== null && /^(Comment on|Copy)/.test(name)),
    ]).toEqual([
      true,
      null,
      ["Comment on Handoff", "Copy the words of Handoff"],
    ]);
    type(composer(cardBarOf(region()))!, "Good handoff.");
    commit(composer(cardBarOf(region()))!);
    expect(
      sentenceOf(
        region().querySelector<HTMLElement>('[data-comments-on="page"]')!,
      ),
    ).toBe(
      "On Rounding handed to review, on the page as a whole: Good handoff.",
    );
  });

  test("on html is what Comment opens, and the page offers no block to select", async () => {
    const { region, sent } = await mounted(html, [], DONE);
    fireEvent.click(cardOf(region()));
    fireEvent.keyDown(cardOf(region()), { key: "m" });
    expect(
      within(cardBarOf(region())).getByText("On the page as a whole"),
    ).toBeDefined();
    expect(region().querySelectorAll("[data-comment-target]").length).toBe(0);
    expect(region().querySelector("iframe")!.getAttribute("sandbox")).toBe(
      "allow-same-origin",
    );
    type(composer(cardBarOf(region()))!, "The total is right.");
    commit(composer(cardBarOf(region()))!);
    fireEvent.click(
      within(sendLine(region())!).getByRole("button", { name: "Send" }),
    );
    expect(sent("comments.send")).toEqual([
      {
        letter: {
          kind: "comments",
          to: OTTER,
          comments: [
            {
              about: { kind: "page", page: HANDOFF, on: { kind: "page" } },
              body: "The total is right.",
            },
          ],
        },
        key: "id-2",
      },
    ]);
  });
});

test("a pinned thread that rewraps above its pin scrolls to its final position only once", async () => {
  const spot = threadOf(
    "tall",
    { kind: "spot", x: 50, y: 60, words: "", heading: "" },
    {},
  );
  const { region, scroll } = await mounted(html, [spot], DONE);
  scroll.extent = { width: 305, height: 1736 };
  scroll.placeOf = (node) =>
    node.hasAttribute("data-pin-seen") ? { width: 24, height: 24 } : null;
  // When the thread fits above the pin, its scrollbar goes away and the
  // replies wrap to fewer lines. A later reply must leave the reader alone.
  let height = 800;
  scroll.sizeOf = (node) => {
    if (node.hasAttribute("data-spot-box")) return { width: 289, height };
    if (!node.hasAttribute("data-spot-held")) return null;
    const limit = Number.parseFloat(
      node.parentElement!.parentElement!.style.maxHeight,
    );
    return { width: 270, height: limit < height ? height + 96 : height };
  };
  const tops: string[] = [];
  Object.assign(scroll, {
    reveal: (box: HTMLElement) => tops.push(box.parentElement!.style.top),
  });
  act(() => scroll.resize());
  fireEvent.click(region().querySelector('[data-comment-pin="tall"]')!);
  const box = region().querySelector<HTMLElement>("[data-spot-box]")!;
  const opened = box.parentElement!.style.top;
  height += 80;
  act(() => scroll.resize());
  expect(tops).toEqual([opened]);
});

test("off the canvas, a pin by its card's top-right corner opens its comment's box where it never covers the card's bar", async () => {
  const { region, scroll } = await mounted(html, [], DONE);
  const bar = { x: 500, y: -8, width: 80, height: 32 };
  scroll.extent = { width: 600, height: 400 };
  scroll.sizeOf = (element) =>
    element.hasAttribute("data-spot-box") ||
    element.hasAttribute("data-spot-held")
      ? { width: 300, height: 200 }
      : null;
  scroll.placeOf = (element) =>
    element.hasAttribute("data-pin-seen") ? { width: 24, height: 24 } : null;
  scroll.boxOf = (element) =>
    element.hasAttribute("data-card-bar")
      ? bar
      : { x: 0, y: 0, width: 0, height: 0 };
  fireEvent.click(cardOf(region()));
  fireEvent.click(commentPress(region()), { detail: 1 });
  act(() => scroll.resize());
  fireEvent.click(cardOf(region()).querySelector("[data-spot-layer]")!, {
    offsetX: 560,
    offsetY: 40,
  });
  const style =
    cardOf(region()).querySelector<HTMLElement>("[data-spot-box]")!
      .parentElement!.style;
  const box = {
    x: Number.parseFloat(style.left),
    y: Number.parseFloat(style.top),
    width: 300,
    height: 200,
  };
  const crosses =
    box.x < bar.x + bar.width &&
    bar.x < box.x + box.width &&
    box.y < bar.y + bar.height &&
    bar.y < box.y + box.height;
  expect([crosses, box.x >= 8, box.x + box.width <= 592]).toEqual([
    false,
    true,
    true,
  ]);
});

describe("Send", () => {
  const three = (region: HTMLElement) => {
    fireEvent.click(cardOf(region));
    drafted(region, "h1:nth-of-type(1)", "one");
    drafted(region, "p:nth-of-type(2)", "two");
    onWhole(region);
    type(composer(cardBarOf(region))!, "three");
    commit(composer(cardBarOf(region))!);
  };

  test("puts every draft in one comments.send to the page's Tendy under a key from the ids handed in", async () => {
    const { region, sent } = await mounted(markdown, [], DONE);
    three(region());
    expect(
      within(sendLine(region())!).getByText("3 comments to send"),
    ).toBeDefined();
    expect(
      within(sendLine(region())!)
        .getByRole("button", { name: "Send" })
        .querySelector("svg"),
    ).not.toBeNull();
    fireEvent.click(
      within(sendLine(region())!).getByRole("button", { name: "Send" }),
    );
    expect(sent("comments.send")).toEqual([
      {
        letter: {
          kind: "comments",
          to: OTTER,
          comments: [
            {
              about: {
                kind: "page",
                page: HANDOFF,
                on: on("h1:nth-of-type(1)", "Rounding handed to review"),
              },
              body: "one",
            },
            {
              about: {
                kind: "page",
                page: HANDOFF,
                on: on("p:nth-of-type(2)", "Ask finance before you change it."),
              },
              body: "two",
            },
            {
              about: { kind: "page", page: HANDOFF, on: { kind: "page" } },
              body: "three",
            },
          ],
        },
        key: "id-4",
      },
    ]);
  });

  test("Ctrl+Enter on the card sends the same batch as its Send line and cannot send it twice", async () => {
    const { region, client, sent } = await mounted(markdown, [], DONE);
    three(region());
    const letGo = client.holds();
    const press = { key: "Enter", ctrlKey: true };
    fireEvent.keyDown(cardOf(region()), press);
    fireEvent.keyDown(cardOf(region()), press);
    await act(async () => letGo());
    expect(sent("comments.send")).toHaveLength(1);
    expect(drafts(region())).toEqual([]);
  });

  test("says it is going and cannot be pressed twice; done clears the drafts", async () => {
    const { region, client, sent } = await mounted(markdown, [], DONE);
    three(region());
    const letGo = client.holds();
    fireEvent.click(
      within(sendLine(region())!).getByRole("button", { name: "Send" }),
    );
    const going = within(sendLine(region())!).getByRole("button", {
      name: "Sending",
    }) as HTMLButtonElement;
    expect(going.disabled).toBe(true);
    fireEvent.click(going);
    await act(async () => letGo());
    await waitFor(() => expect(sendLine(region())).toBeNull());
    expect(sent("comments.send")).toHaveLength(1);
    expect(drafts(region())).toEqual([]);
  });

  test("a draft made while a send is going stays when it is done", async () => {
    const { region, client } = await mounted(markdown, [], DONE);
    three(region());
    const letGo = client.holds();
    fireEvent.click(
      within(sendLine(region())!).getByRole("button", { name: "Send" }),
    );
    drafted(region(), "ul:nth-of-type(1)", "four");
    await act(async () => letGo());
    await waitFor(() => expect(drafts(region())).toEqual(["four"]));
    expect(
      within(sendLine(region())!).getByText("1 comment to send"),
    ).toBeDefined();
  });

  test("refused keeps the drafts and shows why, and Try again sends the same letter under the same key", async () => {
    let answer = failed(409, "refused", "Willow is not running");
    const { region, sent } = await mounted(markdown, [], {
      ...DONE,
      "comments.send": () => answer,
    });
    three(region());
    fireEvent.click(
      within(sendLine(region())!).getByRole("button", { name: "Send" }),
    );
    expect(
      (await within(sendLine(region())!).findByRole("alert")).textContent,
    ).toBe("Willow is not running");
    expect(drafts(region())).toEqual(["three", "one", "two"]);
    answer = answered({ sent: 3 });
    fireEvent.click(
      within(sendLine(region())!).getByRole("button", { name: "Try again" }),
    );
    await waitFor(() => expect(sendLine(region())).toBeNull());
    const [first, again] = sent("comments.send");
    expect(again).toEqual(first);
  });

  test("a send that waits for a link keeps the drafts, says they wait for the link and cannot be sent again; the first frame with no send that waits clears them as a send answered does", async () => {
    const { region, sent, waits } = await mounted(markdown, [], {
      ...DONE,
      "comments.send": () => waiting("call-7", "devbox"),
    });
    three(region());
    fireEvent.click(
      within(sendLine(region())!).getByRole("button", { name: "Send" }),
    );
    expect(
      (await within(sendLine(region())!).findByRole("status")).textContent,
    ).toBe("3 comments wait for the link to devbox.");
    expect([
      within(sendLine(region())!).queryByRole("alert"),
      within(sendLine(region())!).queryAllByRole("button"),
    ]).toEqual([null, []]);
    expect(drafts(region())).toEqual(["three", "one", "two"]);
    waits([sendWaiting(null)]);
    expect(drafts(region())).toEqual(["three", "one", "two"]);
    expect(within(sendLine(region())!).getByRole("status").textContent).toBe(
      "3 comments wait for the link to devbox.",
    );
    waits([]);
    await waitFor(() => expect(sendLine(region())).toBeNull());
    expect([drafts(region()), sent("comments.send")]).toEqual([
      [],
      [expect.anything()],
    ]);
  });

  test("a send refused when it landed shows today's refused line with Try again, which sends the same letter under the same key", async () => {
    let answer = waiting("call-7", "devbox");
    const { region, sent, waits } = await mounted(markdown, [], {
      ...DONE,
      "comments.send": () => answer,
    });
    three(region());
    fireEvent.click(
      within(sendLine(region())!).getByRole("button", { name: "Send" }),
    );
    await within(sendLine(region())!).findByRole("status");
    waits([
      sendWaiting({
        kind: { kind: "gone" },
        why: "Willow has ended on devbox",
      }),
    ]);
    expect(
      (await within(sendLine(region())!).findByRole("alert")).textContent,
    ).toBe("Willow has ended on devbox");
    expect(drafts(region())).toEqual(["three", "one", "two"]);
    answer = answered({ sent: 3 });
    fireEvent.click(
      within(sendLine(region())!).getByRole("button", { name: "Try again" }),
    );
    await waitFor(() => expect(sendLine(region())).toBeNull());
    const [first, again] = sent("comments.send");
    expect(again).toEqual(first);
  });

  test("drafts made while an earlier send to the same Tendy waits cannot be sent until it no longer waits", async () => {
    const { region, waits } = await mounted(markdown, [], DONE);
    waits([sendWaiting(null)]);
    fireEvent.click(cardOf(region()));
    drafted(region(), "h1:nth-of-type(1)", "one");
    expect(within(sendLine(region())!).getByRole("status").textContent).toBe(
      "Earlier comments wait for the link to devbox.",
    );
    expect(
      within(sendLine(region())!).queryByRole("button", { name: "Send" }),
    ).toBeNull();
    waits([]);
    expect(
      within(sendLine(region())!).getByRole("button", { name: "Send" }),
    ).toBeDefined();
  });

  test("Try again sends the drafts as they are now, under the same key", async () => {
    let answer = failed(
      409,
      "refused",
      "a comment holds at most 4000 characters",
    );
    const { region, sent } = await mounted(markdown, [], {
      ...DONE,
      "comments.send": () => answer,
    });
    three(region());
    fireEvent.click(
      within(sendLine(region())!).getByRole("button", { name: "Send" }),
    );
    await within(sendLine(region())!).findByRole("alert");
    fireEvent.click(
      within(region().querySelector("[data-draft]") as HTMLElement).getByRole(
        "button",
        { name: "Delete" },
      ),
    );
    answer = answered({ sent: 2 });
    fireEvent.click(
      within(sendLine(region())!).getByRole("button", { name: "Try again" }),
    );
    await waitFor(() => expect(sendLine(region())).toBeNull());
    const [first, again] = sent("comments.send") as readonly {
      readonly key: string;
      readonly letter: { readonly comments: readonly unknown[] };
    }[];
    expect([
      first!.letter.comments.length,
      again!.letter.comments.length,
    ]).toEqual([3, 2]);
    expect(again!.key).toBe(first!.key);
    expect(drafts(region())).toEqual([]);
  });

  test("the line goes, and the next draft offers Send without the old refusal", async () => {
    const { region } = await mounted(markdown, [], {
      ...DONE,
      "comments.send": () => failed(409, "refused", "Willow is not running"),
    });
    fireEvent.click(cardOf(region()));
    drafted(region(), "h1:nth-of-type(1)", "one");
    fireEvent.click(
      within(sendLine(region())!).getByRole("button", { name: "Send" }),
    );
    await within(sendLine(region())!).findByRole("alert");
    fireEvent.click(
      within(region().querySelector("[data-draft]") as HTMLElement).getByRole(
        "button",
        { name: "Delete" },
      ),
    );
    expect(sendLine(region())).toBeNull();
    drafted(region(), "p:nth-of-type(2)", "two");
    expect(within(sendLine(region())!).queryByRole("alert")).toBeNull();
    expect(
      within(sendLine(region())!).getByRole("button", { name: "Send" }),
    ).toBeDefined();
  });
});

describe("threads from the data", () => {
  const onEven = threadOf("th-even", on("p:nth-of-type(1)", "half to even"), {
    replies: [
      {
        from: { kind: "tendy", tendy: OTTER },
        body: "Finance asked for it.",
        at: "2026-11-11T11:24:00.000Z",
      },
    ],
  });

  test("a thread shows on its block behind a pin, with what it is on, who said what and when", async () => {
    const { region } = await mounted(markdown, [onEven], DONE);
    const pin = within(
      region().querySelector('[data-block="p:nth-of-type(1)"]') as HTMLElement,
    ).getByRole("button", { name: "Comments 1" });
    expect(region().querySelector("[data-thread]")).toBeNull();
    fireEvent.click(pin);
    const thread = region().querySelector(
      '[data-block="p:nth-of-type(1)"] [data-thread="th-even"]',
    ) as HTMLElement;
    expect(
      within(thread).getByText("On the words “half to even”"),
    ).toBeDefined();
    expect(
      [...thread.querySelectorAll("[data-said-by]")].map(
        (said) => said.textContent,
      ),
    ).toEqual([
      "You11:20 AMwords of th-even",
      "Willow11:24 AMFinance asked for it.",
    ]);
  });

  test("is placed again by its quote when the page is redrawn with a block added above", async () => {
    const { region, redraw } = await mounted(markdown, [onEven], DONE);
    await redraw(
      { kind: "markdown", markdown: `A new first line.\n\n${MARKDOWN}` },
      [onEven],
    );
    expect(
      region().querySelector('[data-block="p:nth-of-type(2)"] [data-pin]'),
    ).not.toBeNull();
    expect(
      region().querySelector('[data-block="p:nth-of-type(1)"] [data-pin]'),
    ).toBeNull();
  });

  test("whose words are gone shows with the page-level threads and says the words changed", async () => {
    const { region } = await mounted(
      markdown,
      [threadOf("th-gone", on("p:nth-of-type(1)", "half up"), {})],
      DONE,
    );
    const thread = region().querySelector(
      '[data-comments-on="page"] [data-thread="th-gone"]',
    ) as HTMLElement;
    expect(
      within(thread).getByText("The words it was on have changed."),
    ).toBeDefined();
    expect(region().querySelector("[data-pin]")).toBeNull();
  });

  test("the heading counts nothing; resolved ones stay out of the flow and are listed in the Resolved fold with who resolved them", async () => {
    const resolved = threadOf("th-done", on("ul:nth-of-type(1)", "Credits"), {
      replies: [
        {
          from: { kind: "tendy", tendy: OTTER },
          at: "2026-11-11T11:24:00.000Z",
          body: "The same rule applies.",
        },
      ],
      resolved: {
        by: { kind: "tendy", tendy: OTTER },
        at: "2026-11-11T11:25:00.000Z",
      },
    });
    const { region } = await mounted(
      markdown,
      [onEven, resolved, threadOf("th-page", { kind: "page" }, {})],
      DONE,
    );
    expect(region().querySelector("header")!.textContent).not.toContain(
      "open thread",
    );
    expect(region().querySelector('[data-thread="th-done"]')).toBeNull();
    expect(
      region().querySelector('[data-block="ul:nth-of-type(1)"] [data-pin]'),
    ).toBeNull();
    const fold = within(
      region().querySelector("[data-resolved-fold]") as HTMLElement,
    ).getByRole("button", { name: /Resolved/ });
    expect(fold.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(fold);
    const row = region().querySelector(
      '[data-resolved-thread="th-done"]',
    ) as HTMLElement;
    expect(row.textContent).toContain("words of th-done");
    expect(row.textContent).toContain("The same rule applies.");
    expect(row.textContent).toContain("Resolved by Willow at 11:25 AM");
    expect(within(row).getByRole("button", { name: "Reopen" })).toBeDefined();
  });

  test("pins are numbered down the page and drawn inside their block's own box, counting drafts too", async () => {
    const later = threadOf("th-later", on("p:nth-of-type(2)", "finance"), {});
    const { region } = await mounted(markdown, [later, onEven], DONE);
    fireEvent.click(cardOf(region()));
    drafted(region(), "ul:nth-of-type(1)", "a draft");
    const pins = [...region().querySelectorAll("[data-pin]")].map((pin) => [
      pin.closest("[data-block]")!.getAttribute("data-block"),
      pin.textContent,
    ]);
    expect(pins).toEqual([
      ["p:nth-of-type(1)", "1"],
      ["ul:nth-of-type(1)", "2"],
      ["p:nth-of-type(2)", "3"],
    ]);
  });
});

describe("answering a thread", () => {
  const pageThread = threadOf("th-page", { kind: "page" }, {});

  test("Reply sends comments.reply with the words, by ⌘↵ or its press, and empties the box when done", async () => {
    const { region, sent } = await mounted(markdown, [pageThread], DONE);
    const box = within(region()).getByRole("textbox", {
      name: "Reply",
    }) as HTMLTextAreaElement;
    type(box, "Thanks.");
    fireEvent.keyDown(box, { key: "Enter", ctrlKey: true });
    await waitFor(() => expect(box.value).toBe(""));
    type(box, "One more.");
    fireEvent.click(within(region()).getByRole("button", { name: "Reply" }));
    await waitFor(() =>
      expect(sent("comments.reply")).toEqual([
        { thread: "th-page", body: "Thanks." },
        { thread: "th-page", body: "One more." },
      ]),
    );
  });

  test("a blank reply sends nothing", async () => {
    const { region, sent } = await mounted(markdown, [pageThread], DONE);
    fireEvent.change(within(region()).getByRole("textbox", { name: "Reply" }), {
      target: { value: "  " },
    });
    fireEvent.click(within(region()).getByRole("button", { name: "Reply" }));
    expect(sent("comments.reply")).toEqual([]);
  });

  test("Resolve pressed while a reply is going still sends, and the going press cannot be pressed twice", async () => {
    const { region, client, sent } = await mounted(
      markdown,
      [pageThread],
      DONE,
    );
    const letGo = client.holds();
    fireEvent.change(within(region()).getByRole("textbox", { name: "Reply" }), {
      target: { value: "Thanks." },
    });
    fireEvent.click(within(region()).getByRole("button", { name: "Reply" }));
    fireEvent.click(within(region()).getByRole("button", { name: "Reply" }));
    fireEvent.click(within(region()).getByRole("button", { name: "Resolve" }));
    await act(async () => letGo());
    await waitFor(() =>
      expect(sent("comments.resolve")).toEqual([
        { thread: "th-page", resolved: true },
      ]),
    );
    expect(sent("comments.reply")).toEqual([
      { thread: "th-page", body: "Thanks." },
    ]);
  });

  test("a refused reply keeps the words, shows why, and Try again sends them again", async () => {
    let answer = failed(409, "refused", "the thread is resolved");
    const { region, sent } = await mounted(markdown, [pageThread], {
      ...DONE,
      "comments.reply": () => answer,
    });
    const box = within(region()).getByRole("textbox", {
      name: "Reply",
    }) as HTMLTextAreaElement;
    type(box, "Still here?");
    fireEvent.click(within(region()).getByRole("button", { name: "Reply" }));
    expect((await within(region()).findByRole("alert")).textContent).toBe(
      "the thread is resolved",
    );
    expect(box.value).toBe("Still here?");
    answer = answered({ replied: 1 });
    fireEvent.click(
      within(region()).getByRole("button", { name: "Try again" }),
    );
    await waitFor(() => expect(box.value).toBe(""));
    expect(sent("comments.reply")).toEqual([
      { thread: "th-page", body: "Still here?" },
      { thread: "th-page", body: "Still here?" },
    ]);
  });

  test("a reply that waits empties the box with no Try again; the thread says it waits while the data lists it, and not once it no longer waits", async () => {
    const { region, waits } = await mounted(markdown, [pageThread], {
      ...DONE,
      "comments.reply": () => waiting("call-8", "devbox"),
    });
    const box = within(region()).getByRole("textbox", {
      name: "Reply",
    }) as HTMLTextAreaElement;
    type(box, "Still here?");
    fireEvent.click(within(region()).getByRole("button", { name: "Reply" }));
    await waitFor(() => expect(box.value).toBe(""));
    expect([
      within(region()).queryByRole("alert"),
      within(region()).queryByRole("button", { name: "Try again" }),
    ]).toEqual([null, null]);
    const thread = () =>
      region().querySelector('[data-thread="th-page"]') as HTMLElement;
    waits([
      waitingOn(
        "call-8",
        "comments.reply",
        { kind: "kept", what: "thread", id: "th-page" },
        null,
      ),
    ]);
    expect(within(thread()).getByRole("status").textContent).toBe(
      "A reply on a comment to Willow waits for the link to devbox.",
    );
    waits([]);
    expect(within(thread()).queryByRole("status")).toBeNull();
  });

  test("a resolve that waits says so on its thread with no Try again, and a refused one leaves the thread as it was, its reason in Needs you", async () => {
    const { region, waits } = await mounted(markdown, [pageThread], {
      ...DONE,
      "comments.resolve": () => waiting("call-8", "devbox"),
    });
    fireEvent.click(within(region()).getByRole("button", { name: "Resolve" }));
    const thread = () =>
      region().querySelector('[data-thread="th-page"]') as HTMLElement;
    waits([
      waitingOn(
        "call-8",
        "comments.resolve",
        { kind: "kept", what: "thread", id: "th-page" },
        null,
      ),
    ]);
    expect(within(thread()).getByRole("status").textContent).toBe(
      "Resolve or reopen a comment to Willow waits for the link to devbox.",
    );
    expect(
      within(thread()).queryByRole("button", { name: "Try again" }),
    ).toBeNull();
    waits([
      waitingOn(
        "call-8",
        "comments.resolve",
        { kind: "kept", what: "thread", id: "th-page" },
        { kind: { kind: "gone" }, why: "Willow has ended" },
      ),
    ]);
    expect([
      within(thread()).queryByRole("status"),
      within(thread()).queryByRole("alert"),
      within(thread()).queryByRole("button", { name: "Try again" }),
    ]).toEqual([null, null, null]);
  });

  test("Resolve and Reopen send comments.resolve, and a refusal shows with Try again", async () => {
    let answer = failed(409, "refused", "not yours to resolve");
    const resolved = threadOf(
      "th-done",
      { kind: "page" },
      { resolved: { by: { kind: "person" }, at: "2026-11-11T11:25:00.000Z" } },
    );
    const { region, sent } = await mounted(markdown, [pageThread, resolved], {
      ...DONE,
      "comments.resolve": () => answer,
    });
    fireEvent.click(within(region()).getByRole("button", { name: "Resolve" }));
    expect((await within(region()).findByRole("alert")).textContent).toBe(
      "not yours to resolve",
    );
    answer = answered({ resolved: 1 });
    fireEvent.click(
      within(region()).getByRole("button", { name: "Try again" }),
    );
    await waitFor(() =>
      expect(within(region()).queryByRole("alert")).toBeNull(),
    );
    fireEvent.click(within(region()).getByRole("button", { name: /Resolved/ }));
    expect(
      region().querySelector('[data-resolved-thread="th-done"]')!.textContent,
    ).toContain("Resolved by you at 11:25 AM");
    fireEvent.click(
      within(
        region().querySelector(
          '[data-resolved-thread="th-done"]',
        ) as HTMLElement,
      ).getByRole("button", { name: "Reopen" }),
    );
    await waitFor(() =>
      expect(sent("comments.resolve")).toEqual([
        { thread: "th-page", resolved: true },
        { thread: "th-page", resolved: true },
        { thread: "th-done", resolved: false },
      ]),
    );
  });
});

describe("focus", () => {
  test("opening, committing and closing ask every focus not to scroll", async () => {
    const asked = await focusAskedWhile(async () => {
      const { region } = await mounted(markdown, [], DONE);
      fireEvent.click(cardOf(region()));
      opened(region(), "p:nth-of-type(1)");
      expect(document.activeElement).toBe(composer(region()));
      type(composer(region())!, "words");
      commit(composer(region())!);
      expect(document.activeElement).toBe(target(region(), "p:nth-of-type(1)"));
      opened(region(), "ul:nth-of-type(1)");
      fireEvent.keyDown(composer(region())!, { key: "Escape" });
      expect(document.activeElement).toBe(
        target(region(), "ul:nth-of-type(1)"),
      );
    });
    expect([asked.length >= 4, noneScrolled(asked)]).toEqual([true, true]);
  });
});

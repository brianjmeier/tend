import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  waitFor,
  within,
} from "@testing-library/react";

import {
  questionsOf,
  withQuestions,
  CallId,
  RegionId,
  SAVE_REVIEW,
  TendyId,
  ToolkitId,
  type Call,
  type CallReply,
  type Question,
  type SignInLink,
} from "../../../../../../packages/protocol/src/index";
import { fixture, FIXTURE_NOW } from "../../../../../../packages/view/src/fake";
import type { Act, Data } from "../../../../../../packages/view/src/index";
import { GARDEN_TEMPLATE } from "../../../../../../toolkits/board/index";
import {
  drawnLiveAt,
  wrenHelpsMoss,
} from "../../../../test-support/descriptions/seen-live";
import { ownsLetters } from "../../../shell/keys";
import {
  boxHeightPx,
  computedStyleOf,
  DESKTOP_LIGHT,
  PHONE_LIGHT,
} from "../../../../test-support/drawn-style";

afterEach(cleanup);

const WREN = TendyId.spelled("t-tidal-wren");
const MOSS = TendyId.spelled("t-moss");
const CHOICES = [
  {
    label: "Per endpoint",
    consequence: "Each endpoint gets its own limit.",
    lean: false,
    whole: null,
  },
  {
    label: "Per plan",
    consequence: "One limit covers every call a plan makes.",
    lean: false,
    whole: null,
  },
];

type Wanted =
  | { readonly kind: "answer" }
  | { readonly kind: "secret"; readonly signIn: SignInLink | null };

const asked = (
  id: string,
  words: string,
  change: Partial<Question>,
  wanted: Wanted,
  askedBy: Call["askedBy"],
): Call => ({
  id: CallId.spelled(id),
  from: WREN,
  askedBy,
  key: null,
  version: 1,
  changes: [],
  context: `Why ${words}`,
  wants: {
    ...wanted,
    questions: [
      {
        question: words,
        options: CHOICES,
        several: false,
        ownWords: "none",
        settings: null,
        ...change,
      },
    ],
    wait: { kind: "blocks" },
    holdsUp: null,
    answerBy: "2026-11-11T13:00:00Z",
    overdue: false,
    argument: { kind: "none" },
  },
  raisedAt: "2026-11-11T10:50:00Z",
});

const CHOICE: Wanted = { kind: "answer" };

test("two peers contribute one map on their garden and on either Tendy, with private replies addressed by ask", async () => {
  const map = { name: "Rate limits", garden: MOSS, after: null };
  const root = {
    ...asked(
      "ask-first",
      "Where should the cap apply?",
      { ownWords: "each option" },
      CHOICE,
      "tendy",
    ),
    map,
  };
  const second = {
    ...asked(
      "ask-extra",
      "How many calls?",
      {
        ownWords: "each option",
        options: [{ ...CHOICES[0]!, label: "Fifty" }],
      },
      CHOICE,
      "tendy",
    ),
    from: TendyId.spelled("t-quiet-heron"),
    subject: "Request volume",
    map: {
      ...map,
      after: { ask: root.id, version: 1, question: 1, option: "Per plan" },
    },
  };
  const data = { ...fixture(), asks: [second, root] };
  for (const here of [MOSS, WREN, second.from]) {
    const { view, seen } = drawnLiveAt(
      'root = Stack("stack", [Asks("inside")])',
      data,
      here,
    );
    const tree = within(view.getByRole("group", { name: "Question map" }));
    expect(view.getAllByRole("heading", { name: "Rate limits" })).toHaveLength(
      1,
    );
    expect(tree.getByText("Linden")).toBeTruthy();
    expect(tree.getByText("Rowan")).toBeTruthy();
    const paths = within(tree.getByRole("group", { name: "Decision paths" }));
    expect(paths.getByText("Request volume")).toBeTruthy();
    expect(
      tree.getByText("Rowan also sees your answer. Notes stay with Linden."),
    ).toBeTruthy();
    expect(tree.queryByRole("radio", { name: "Fifty" })).toBeNull();
    fireEvent.click(tree.getByRole("radio", { name: "Per plan" }));
    expect(seen.acts).toEqual([]);
    expect(tree.queryByText(/also sees your answer/)).toBeNull();
    fireEvent.click(tree.getByRole("radio", { name: "Fifty" }));
    expect(paths.getByText("Fifty")).toBeTruthy();
    await act(async () => {
      fireEvent.click(view.getByRole("button", { name: "Answer" }));
    });
    expect(seen.acts).toMatchObject([
      {
        kind: "answer",
        together: [
          { ask: root.id, version: 1 },
          { ask: second.id, version: 1 },
        ],
        replies: [{ labels: ["Per plan"] }, { labels: ["Fifty"] }],
      },
    ]);
    cleanup();
  }
});

const EVERY_KIND: readonly Call[] = [
  asked("ask-one", "One cap?", {}, CHOICE, "tendy"),
  asked("ask-several", "Which caps?", { several: true }, CHOICE, "tendy"),
  asked(
    "ask-own",
    "Which cap, in your words?",
    { ownWords: "shown" },
    CHOICE,
    "tendy",
  ),
  asked(
    "ask-free",
    "How many a minute?",
    { options: [], ownWords: "shown" },
    CHOICE,
    "tendy",
  ),
  asked(
    "ask-secret",
    "The rate limiter's key?",
    { options: [], ownWords: "masked" },
    {
      kind: "secret",
      signIn: { url: "https://keys.example.test/new", opens: "fromTheCard" },
    },
    "tendy",
  ),
  asked("ask-program", "Let the tool run?", {}, CHOICE, "program"),
];

const withAsks = (asks: readonly Call[]): Data => {
  const data = fixture();
  return {
    ...data,
    asks: [...asks, ...data.asks.filter((ask) => ask.from !== WREN)],
  };
};

const answering = (id: string, replies: readonly CallReply[]): Act => ({
  kind: "answer",
  ask: CallId.spelled(id),
  version: 1,
  replies,
});

test("a worker's own look stands apart under To look at, beside its questions, with what it shows, a press to show its page, and Seen", () => {
  const look: Call = {
    ...asked("ask-look", "unused", {}, CHOICE, "tendy"),
    context: "",
    wants: {
      kind: "look",
      what: "The cap is in",
      at: { kind: "page", region: RegionId.spelled("nowhere") },
    },
  };
  const { view, seen } = drawnLiveAt(
    GARDEN_TEMPLATE,
    withAsks([asked("ask-one", "One cap?", {}, CHOICE, "tendy"), look]),
    WREN,
  );
  const looks = within(
    view.container.querySelector('[data-calls="looks"]') as HTMLElement,
  );
  expect([
    looks
      .getByRole("heading", { name: /^To look at/ })
      .getAttribute("aria-label"),
    looks.getByText("The cap is in") !== null,
    looks.getAllByRole("button").map((one) => one.textContent),
    view.getByRole("region", { name: "One cap?" }) !== null,
  ]).toEqual(["To look at: 1 to look at", true, ["Seen↵"], true]);
  fireEvent.click(
    looks.getByRole("button", {
      name: "Seen: it clears, and Linden is not told",
    }),
  );
  expect(seen.acts).toEqual([
    { kind: "dismiss", ask: CallId.spelled("ask-look") },
  ]);
});

test("a worker's template draws each of its own questions as a kit Decision, and every kind of answer reaches the asks call", () => {
  const { view, seen } = drawnLiveAt(
    GARDEN_TEMPLATE,
    withAsks(EVERY_KIND),
    WREN,
  );
  expect(view.container.querySelector("article[data-ask]")).toBeNull();
  const opened = (words: string) => {
    const line = view.container.querySelector(`[data-asks-line="${words}"]`);
    if (line !== null)
      fireEvent.click(
        within(line as HTMLElement).getByRole("button", { name: words }),
      );
    return within(view.getByRole("region", { name: words }));
  };
  fireEvent.click(opened("One cap?").getByRole("radio", { name: /Per plan/ }));
  const several = opened("Which caps?");
  fireEvent.click(several.getByRole("checkbox", { name: /Per endpoint/ }));
  fireEvent.click(several.getByRole("checkbox", { name: /Per plan/ }));
  fireEvent.click(several.getByRole("button", { name: "Answer" }));
  const own = opened("Which cap, in your words?");
  fireEvent.change(own.getByRole("textbox"), {
    target: { value: "Per plan, doubled" },
  });
  fireEvent.click(own.getByRole("button", { name: "Answer" }));
  const free = opened("How many a minute?");
  fireEvent.change(free.getByRole("textbox"), { target: { value: "Ten" } });
  fireEvent.click(free.getByRole("button", { name: "Answer" }));
  const secret = opened("Why The rate limiter's key?");
  expect(secret.getByText("https://keys.example.test/new")).toBeTruthy();
  fireEvent.change(secret.getByLabelText("The rate limiter's key?"), {
    target: { value: "sk-1" },
  });
  fireEvent.click(secret.getByRole("button", { name: "Keep" }));
  fireEvent.click(
    opened("Let the tool run?").getByRole("button", {
      name: /^Clear without answering/,
    }),
  );
  fireEvent.click(
    within(
      view.getByRole("group", { name: "Clear Linden's question?" }),
    ).getByRole("button", { name: "Clear" }),
  );
  expect(seen.acts).toEqual([
    answering("ask-one", [{ kind: "picked", labels: ["Per plan"], words: "" }]),
    answering("ask-several", [
      { kind: "picked", labels: ["Per endpoint", "Per plan"], words: "" },
    ]),
    answering("ask-own", [{ kind: "words", words: "Per plan, doubled" }]),
    answering("ask-free", [{ kind: "words", words: "Ten" }]),
    answering("ask-secret", [{ kind: "words", words: "sk-1" }]),
    { kind: "dismiss", ask: CallId.spelled("ask-program") },
  ]);
});

test("a question waiting as a line offers Clear beside Open, and the open card, as the oldest of its Tendy's Safety asks, offers to clear them together, which asks first and then clears each", async () => {
  const safety = [
    asked("ask-one", "One cap?", {}, CHOICE, "safety"),
    asked("ask-several", "Which caps?", { several: true }, CHOICE, "safety"),
  ];
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Asks("own")])',
    withAsks(safety),
    WREN,
  );
  const line = view.container.querySelector<HTMLElement>(
    '[data-asks-line="Which caps?"]',
  )!;
  fireEvent.click(
    within(line).getByRole("button", { name: /^Clear without answering/ }),
  );
  const card = within(view.getByRole("region", { name: "One cap?" }));
  fireEvent.click(
    card.getByRole("button", { name: "Clear the 2 Safety asks" }),
  );
  const confirm = within(
    view.getByRole("group", { name: "Clear these 2 Safety asks?" }),
  );
  expect(confirm.getByText(/without an answer/)).toBeTruthy();
  fireEvent.click(
    confirm.getByRole("button", { name: "Clear the 2 Safety asks" }),
  );
  await waitFor(() =>
    expect(seen.acts).toEqual([
      { kind: "dismiss", ask: CallId.spelled("ask-several") },
      { kind: "dismiss", ask: CallId.spelled("ask-one") },
      { kind: "dismiss", ask: CallId.spelled("ask-several") },
    ]),
  );
});

test("on a phone a question waiting as a line keeps room for its words, so its presses wrap under it", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Asks("own")])',
    withAsks(EVERY_KIND.slice(0, 2)),
    WREN,
  );
  const line = view.container.querySelector<HTMLElement>(
    '[data-asks-line="Which caps?"]',
  )!;
  expect(
    within(line)
      .getByRole("button", { name: "Which caps?" })
      .className.split(" "),
  ).toContain("touch:basis-[16rem]");
});

test("a Tendy's own questions are cleared one at a time, with no press clearing several", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Asks("own")])',
    withAsks(EVERY_KIND.slice(0, 2)),
    WREN,
  );
  expect(view.queryByRole("button", { name: /^Clear (the|all)/ })).toBeNull();
});

test("the first question is open and the rest wait as lines that open in place", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Asks("own")])',
    withAsks(EVERY_KIND.slice(0, 2)),
    WREN,
  );
  expect([
    view.getByRole("region", { name: "One cap?" }) !== null,
    view.queryByRole("region", { name: "Which caps?" }),
    view.container.querySelector('[data-asks-line="Which caps?"]') !== null,
  ]).toEqual([true, null, true]);
});

test("a question waiting as a line carries the alert mark, and in the asker's own garden does not say who asks", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Asks("own")])',
    withAsks(EVERY_KIND.slice(0, 2)),
    WREN,
  );
  const line = view.container.querySelector<HTMLElement>(
    '[data-asks-line="Which caps?"]',
  )!;
  expect([
    line.querySelector("[data-alert-mark]") !== null,
    line.textContent?.includes("Linden asks"),
  ]).toEqual([true, false]);
});

test("a helper's program ask waiting as a line is its question, with the Tendy that asks named once below it", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Asks("own")])',
    wrenHelpsMoss(
      withAsks([
        asked("ask-one", "One cap?", {}, CHOICE, "program"),
        asked("ask-two", "Which caps?", {}, CHOICE, "program"),
      ]),
    ),
    MOSS,
  );
  const line = view.container.querySelector<HTMLElement>("[data-asks-line]")!;
  expect([line.dataset.asksLine, line.textContent]).toEqual([
    "Which caps?",
    "Which caps?Safety reviewer for Moss asksClear",
  ]);
});

test("with inside, a question asked further in is a line that steps into the garden it arose in, never answered here", () => {
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Asks("inside")])',
    fixture(),
    MOSS,
  );
  expect(view.queryByRole("radio")).toBeNull();
  const lines = [...view.container.querySelectorAll("[data-need]")];
  expect(lines.map((line) => line.textContent)).toEqual([
    "Linden asks: Cap per endpoint, or per plan?",
    "Maple asks: Let Maple run bun install?",
  ]);
  fireEvent.click(lines[0]!);
  expect(seen.acts).toEqual([
    { kind: "ask", tendy: WREN, ask: CallId.spelled("ask-cap") },
  ]);
});

const LOOK_IN: Call = {
  ...asked("ask-demo", "unused", {}, CHOICE, "tendy"),
  context: "So you see the copy before the release.",
  wants: {
    kind: "look",
    what: "The refunds page with the new copy",
    at: { kind: "link", url: "https://example.com/refunds-demo" },
  },
};

const looksIn = (container: HTMLElement) =>
  within(container.querySelector('[data-calls="looks"]') as HTMLElement);

test("with inside, a look alone further in stands under To look at with what it shows, a press to open it, Seen and a press into its Tendy, and no line says it asks", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Asks("inside")])',
    { ...fixture(), asks: [LOOK_IN] },
    MOSS,
  );
  const looks = looksIn(view.container);
  expect([
    looks
      .getByRole("heading", { name: /^To look at/ })
      .getAttribute("aria-label"),
    looks.getByText("The refunds page with the new copy") !== null,
    looks.getAllByRole("button").map((one) => one.textContent),
    looks.getByRole("link").getAttribute("href"),
    [...view.container.querySelectorAll("[data-need]")].map((stop) =>
      stop.getAttribute("data-call"),
    ),
    view.container.textContent?.includes("asks"),
  ]).toEqual([
    "To look at: 1 to look at",
    true,
    ["Seen↵", "Open"],
    "https://example.com/refunds-demo",
    ["ask-demo"],
    false,
  ]);
});

test("with inside, a look beside questions further in is counted apart from them, the questions as lines and the look under To look at", () => {
  const data = fixture();
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Asks("inside")])',
    { ...data, asks: [...data.asks, LOOK_IN] },
    MOSS,
  );
  expect([
    [...view.container.querySelectorAll("[data-need]:not([data-call])")].map(
      (line) => line.textContent,
    ),
    looksIn(view.container)
      .getByRole("heading", { name: /^To look at/ })
      .getAttribute("aria-label"),
    looksIn(view.container).queryAllByText(/Cap per endpoint/).length,
  ]).toEqual([
    [
      "Linden asks: Cap per endpoint, or per plan?",
      "Maple asks: Let Maple run bun install?",
    ],
    "To look at: 1 to look at",
    0,
  ]);
});

test("with inside, Seen on a look further in dismisses it, and once it is gone To look at goes and the questions stay", () => {
  const data = fixture();
  const { view, seen, movedTo } = drawnLiveAt(
    'root = Stack("stack", [Asks("inside")])',
    { ...data, asks: [...data.asks, LOOK_IN] },
    MOSS,
  );
  fireEvent.click(
    looksIn(view.container).getByRole("button", {
      name: "Seen: it clears, and Linden is not told",
    }),
  );
  movedTo(data, FIXTURE_NOW);
  expect([
    seen.acts,
    view.container.querySelector("[data-calls]"),
    view.container.querySelectorAll("[data-need]").length,
  ]).toEqual([[{ kind: "dismiss", ask: CallId.spelled("ask-demo") }], null, 2]);
});

const lookCard = (view: ReturnType<typeof drawnLiveAt>["view"]) =>
  view.getByRole("region", {
    name: "Linden shows: The refunds page with the new copy",
  });

const selectedLook = (view: ReturnType<typeof drawnLiveAt>["view"]) => {
  fireEvent.click(lookCard(view));
  return lookCard(view);
};

const DEMO_SEEN: Act = { kind: "dismiss", ask: CallId.spelled("ask-demo") };

const drawnLook = (look: Call) =>
  drawnLiveAt(
    'root = Stack("stack", [Asks("own")])',
    { ...fixture(), asks: [look] },
    WREN,
  );

const looking = (change: Partial<Extract<Call["wants"], { kind: "look" }>>) =>
  ({ ...LOOK_IN, wants: { ...LOOK_IN.wants, ...change } }) as Call;

test("Enter on a look marks it seen, once however long it is held", () => {
  const { view, seen } = drawnLook(LOOK_IN);
  const card = selectedLook(view);
  fireEvent.keyDown(card, { key: "Enter", repeat: true });
  expect(seen.acts).toEqual([]);
  fireEvent.keyDown(card, { key: "Enter" });
  fireEvent.keyDown(card, { key: "Enter" });
  expect(seen.acts).toEqual([DEMO_SEEN]);
});

test("Enter on a press inside a look stays with that press, and a chord is never the look's", () => {
  const { view, seen } = drawnLook(LOOK_IN);
  const card = selectedLook(view);
  expect([
    fireEvent.keyDown(within(card).getByRole("link"), { key: "Enter" }),
    fireEvent.keyDown(card, { key: "Enter", metaKey: true }),
    fireEvent.keyDown(card, { key: "o", ctrlKey: true }),
    seen.acts,
  ]).toEqual([true, true, true, []]);
});

test("an address in a look's words opens itself and keeps its own Enter, while O still opens what the look shows", () => {
  const plan = "https://shop.example/plan";
  const { view, seen } = drawnLook({ ...LOOK_IN, context: `As in ${plan}.` });
  const link = within(selectedLook(view)).getByRole("link", { name: plan });
  expect(fireEvent.keyDown(link, { key: "Enter" })).toBe(true);
  fireEvent.click(link);
  expect(seen.opened).toEqual([plan]);
  fireEvent.keyDown(link, { key: "o" });
  expect(seen.opened).toEqual([plan, "https://example.com/refunds-demo"]);
  expect(seen.acts).toEqual([]);
});

test("O opens what a look shows without marking it seen, and does nothing on a look that shows nothing", () => {
  const { view, seen } = drawnLook(LOOK_IN);
  const card = selectedLook(view);
  const opened: string[] = [];
  within(card)
    .getByRole("link", { name: "Open link" })
    .addEventListener("click", () => opened.push("link"));
  expect([fireEvent.keyDown(card, { key: "o" }), opened, seen.acts]).toEqual([
    false,
    ["link"],
    [],
  ]);
  cleanup();
  const bare = drawnLook(looking({ at: { kind: "none" } }));
  expect([
    fireEvent.keyDown(selectedLook(bare.view), { key: "o" }),
    bare.seen.acts,
  ]).toEqual([true, []]);
});

test("a look leaves T and the garden's other letters to the garden", () => {
  const { view } = drawnLook(LOOK_IN);
  expect([
    fireEvent.keyDown(selectedLook(view), { key: "t" }),
    ownsLetters(lookCard(view)),
  ]).toEqual([true, false]);
});

test("a look to approve and save is never dismissed by Enter", () => {
  const { view, seen } = drawnLook({ ...LOOK_IN, key: SAVE_REVIEW });
  fireEvent.keyDown(selectedLook(view), { key: "Enter" });
  expect([
    seen.acts,
    within(lookCard(view)).queryByRole("button", { name: /^Seen/ }),
  ]).toEqual([[], null]);
});

const lookOf = (
  id: string,
  what: string,
  from: TendyId,
  url: string,
): Call => ({
  ...LOOK_IN,
  id: CallId.spelled(id),
  key: id,
  from,
  wants: { kind: "look", what, at: { kind: "link", url } },
});

const COPY_URL = "https://example.com/refunds#copy";
const COPY = lookOf("ask-copy", "The copy is in", WREN, COPY_URL);
const PLAN = lookOf(
  "ask-plan",
  "The plan is in",
  WREN,
  "https://example.com/refunds#plan",
);
const THIRD = lookOf(
  "ask-third",
  "The page is up",
  MOSS,
  "https://example.com/refunds",
);

const seenOf = (...ids: readonly string[]): Act[] =>
  ids.map((id) => ({ kind: "dismiss", ask: CallId.spelled(id) }));

const drawnLooks = (asks: readonly Call[]) =>
  drawnLiveAt(
    'root = Stack("stack", [Asks("inside")])',
    { ...fixture(), asks },
    MOSS,
  );

const lookCards = (container: HTMLElement) =>
  [
    ...container.querySelectorAll(
      '[data-calls="looks"] > :is([data-card], [role="group"])',
    ),
  ].map((card) =>
    [...card.querySelectorAll("[data-call]")].map((look) =>
      look.getAttribute("data-call"),
    ),
  );

const SUMMARY = lookOf("ask-summary", "Check the new wording", MOSS, COPY_URL);

test("a parent and child showing the same link share one card and link, with both senders and their own Seen", () => {
  const { view, seen } = drawnLooks([COPY, SUMMARY]);
  expect(lookCards(view.container)).toEqual([["ask-summary", "ask-copy"]]);
  const looks = looksIn(view.container);
  expect(
    looks.getByRole("link", { name: "Open link" }).getAttribute("href"),
  ).toBe(COPY_URL);
  expect(looks.getByText("Moss")).toBeTruthy();
  expect(looks.getByText("Linden")).toBeTruthy();
  expect(looks.getByRole("button", { name: "Open Linden" })).toBeTruthy();
  const parent = looks.getByRole("region", {
    name: "Moss shows: Check the new wording",
  });
  const child = looks.getByRole("region", {
    name: "Linden shows: The copy is in",
  });
  for (const row of [parent, child]) {
    fireEvent.click(row);
    fireEvent.keyDown(row, { key: "o" });
  }
  expect(seen.opened).toEqual([COPY_URL, COPY_URL]);
  fireEvent.click(within(child).getByRole("button", { name: /^Seen/ }));
  expect(seen.acts).toEqual(seenOf("ask-copy"));
});

test("a comment on the child's description targets its own notice even after the parent shares the link", () => {
  const { view, movedTo } = drawnLooks([COPY]);
  movedTo({ ...fixture(), asks: [COPY, SUMMARY] }, FIXTURE_NOW);
  fireEvent.click(view.getByText("The copy is in"));
  expect(
    view
      .getByRole("button", { name: /^Comment on / })
      .getAttribute("aria-label"),
  ).toContain("The copy is in");
});

test("Seen all on a shared link leaves each sender's other links alone", async () => {
  const { view, seen } = drawnLooks([SUMMARY, THIRD, PLAN, COPY]);
  expect(lookCards(view.container)).toEqual([
    ["ask-summary", "ask-copy"],
    ["ask-third"],
    ["ask-plan"],
  ]);
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "Seen all 2" }));
  });
  expect(seen.acts).toEqual(seenOf("ask-summary", "ask-copy"));
});

test("siblings showing the same link keep separate cards", () => {
  const sibling = lookOf(
    "ask-sibling",
    "Review the wording",
    TendyId.spelled("t-quiet-heron"),
    COPY_URL,
  );
  const { view } = drawnLooks([COPY, sibling]);
  expect(lookCards(view.container)).toEqual([["ask-copy"], ["ask-sibling"]]);
});

test("looks from one Tendy share a card, each with its own Seen, and another Tendy's look keeps its own card", () => {
  const { view, seen } = drawnLooks([COPY, THIRD, PLAN]);
  expect(lookCards(view.container)).toEqual([
    ["ask-third"],
    ["ask-copy", "ask-plan"],
  ]);
  fireEvent.click(
    within(
      view.getByRole("region", { name: "Linden shows: The plan is in" }),
    ).getByRole("button", { name: /^Seen/ }),
  );
  expect(seen.acts).toEqual(seenOf("ask-plan"));
});

test("Seen all marks every look in its card seen, and no other Tendy's", () => {
  const { view, seen } = drawnLooks([COPY, THIRD, PLAN]);
  fireEvent.click(view.getByRole("button", { name: "Seen all 2" }));
  expect(seen.acts).toEqual(seenOf("ask-copy", "ask-plan"));
});

test("in a shared card Enter marks only the look that holds the focus, and the focus goes on to the next look", () => {
  const { view, seen, movedTo } = drawnLooks([COPY, PLAN]);
  const copy = view.getByRole("region", {
    name: "Linden shows: The copy is in",
  });
  copy.focus();
  fireEvent.keyDown(copy, { key: "Enter" });
  expect(seen.acts).toEqual(seenOf("ask-copy"));
  movedTo({ ...fixture(), asks: [PLAN] }, FIXTURE_NOW);
  expect(document.activeElement?.getAttribute("aria-label")).toBe(
    "Linden shows: The plan is in",
  );
});

test("moving the focus from one card's look into a shared card leaves only the shared card selected", () => {
  const { view } = drawnLooks([THIRD, COPY, PLAN]);
  const selected = () =>
    [...view.container.querySelectorAll("[data-card][data-selected]")].map(
      (card) => card.getAttribute("data-card"),
    );
  fireEvent.click(
    view.getByRole("region", { name: "Moss shows: The page is up" }),
  );
  const before = selected();
  act(() =>
    view.getByRole("region", { name: "Linden shows: The plan is in" }).focus(),
  );
  expect([before, selected()]).toEqual([
    ["The page is up"],
    ["The copy is in"],
  ]);
  expect(document.activeElement?.getAttribute("aria-label")).toBe(
    "Linden shows: The plan is in",
  );
});

test("once a question answered by keyboard is gone, the focus goes on to the look after it", () => {
  const cap = asked("ask-one", "One cap?", {}, CHOICE, "tendy");
  const { view, seen, movedTo } = drawnLiveAt(
    'root = Stack("stack", [Asks("own")])',
    { ...fixture(), asks: [cap, COPY] },
    WREN,
  );
  fireEvent.click(view.getByRole("region", { name: "One cap?" }));
  const plan = view.getByRole("radio", { name: /Per plan/ });
  act(() => plan.focus());
  fireEvent.keyDown(plan, { key: "b" });
  fireEvent.keyDown(plan, { key: "Enter" });
  movedTo({ ...fixture(), asks: [COPY] }, FIXTURE_NOW);
  expect([
    seen.acts,
    document.activeElement?.getAttribute("aria-label"),
  ]).toEqual([
    [
      answering("ask-one", [
        { kind: "picked", labels: ["Per plan"], words: "" },
      ]),
    ],
    "Linden shows: The copy is in",
  ]);
});

test("answering the first of two questions takes the focus to the second, not to the look after them", () => {
  const { view, movedTo } = drawnLiveAt(
    'root = Stack("stack", [Asks("own")])',
    { ...fixture(), asks: [EVERY_KIND[0]!, EVERY_KIND[1]!, COPY] },
    WREN,
  );
  act(() => view.getByRole("radio", { name: /Per plan/ }).focus());
  movedTo({ ...fixture(), asks: [EVERY_KIND[1]!, COPY] }, FIXTURE_NOW);
  expect(focusedName()).toBe("Which caps?");
});

test("a question in a layer that holds the page answers its letters", () => {
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Asks("own")])',
    { ...fixture(), asks: [EVERY_KIND[1]!] },
    WREN,
  );
  view.container.setAttribute("aria-modal", "true");
  const box = view.getByRole("checkbox", { name: /Per endpoint/ });
  fireEvent.click(view.getByRole("region", { name: "Which caps?" }));
  act(() => box.focus());
  fireEvent.keyDown(box, { key: "a" });
  fireEvent.keyDown(document.activeElement!, { key: "Enter" });
  expect(seen.acts).toEqual([
    answering("ask-several", [
      { kind: "picked", labels: ["Per endpoint"], words: "" },
    ]),
  ]);
});

test("in a note's shared card a letter picks in the question that holds the focus", () => {
  const board = [
    'root = Stack("stack", [Asks("own"), queue])',
    'queue = Card([Title("Queue"), Decision("ask-one", []), Decision("ask-two", [])])',
  ].join("\n");
  const { view } = drawnLiveAt(
    board,
    withAsks([
      asked("ask-one", "One cap?", { several: true }, CHOICE, "tendy"),
      asked("ask-two", "Two caps?", { several: true }, CHOICE, "tendy"),
    ]),
    WREN,
  );
  const asks = within(
    view.container.querySelector("[data-asks-note]") as HTMLElement,
  );
  const picked = (name: string) =>
    within(asks.getByRole("region", { name }))
      .getAllByRole("checkbox")
      .map((one) => one.getAttribute("aria-checked"));
  const first = within(
    asks.getByRole("region", { name: "One cap?" }),
  ).getAllByRole("checkbox")[0]!;
  fireEvent.click(asks.getByRole("heading", { name: "One cap?" }));
  act(() => first.focus());
  fireEvent.keyDown(first, { key: "b" });
  expect([picked("One cap?"), picked("Two caps?")]).toEqual([
    ["false", "true"],
    ["false", "false"],
  ]);
});

const focusedName = () => document.activeElement?.getAttribute("aria-label");

const lookNamed = (
  view: ReturnType<typeof drawnLiveAt>["view"],
  what: string,
) => view.getByRole("region", { name: `Linden shows: ${what}` });

const NOTES = lookOf(
  "ask-notes",
  "The notes are in",
  WREN,
  "https://example.com/notes",
);
const DEMO = lookOf(
  "ask-tour",
  "The tour is in",
  WREN,
  "https://example.com/tour",
);

test("a focused look keeps the focus when the look before it goes, down to the last one", () => {
  const { view, movedTo } = drawnLooks([COPY, PLAN, NOTES]);
  act(() => lookNamed(view, "The notes are in").focus());
  movedTo({ ...fixture(), asks: [PLAN, NOTES] }, FIXTURE_NOW);
  const withTwo = focusedName();
  movedTo({ ...fixture(), asks: [NOTES] }, FIXTURE_NOW);
  expect([withTwo, focusedName()]).toEqual([
    "Linden shows: The notes are in",
    "Linden shows: The notes are in",
  ]);
});

test("when several looks go at once the focus lands on the first one after them", () => {
  const { view, movedTo } = drawnLooks([COPY, PLAN, NOTES, DEMO]);
  act(() => lookNamed(view, "The plan is in").focus());
  movedTo({ ...fixture(), asks: [NOTES, DEMO] }, FIXTURE_NOW);
  expect(focusedName()).toBe("Linden shows: The notes are in");
});

test("after Seen all the focus goes on to the next card", () => {
  const { view, movedTo } = drawnLooks([COPY, PLAN, THIRD]);
  const all = view.getByRole("button", { name: "Seen all 2" });
  act(() => all.focus());
  fireEvent.click(all);
  movedTo({ ...fixture(), asks: [THIRD] }, FIXTURE_NOW);
  expect(focusedName()).toBe("Moss shows: The page is up");
});

test("the focus goes on to an ask for a secret", () => {
  const { view, movedTo } = drawnLiveAt(
    'root = Stack("stack", [Asks("own")])',
    { ...fixture(), asks: [EVERY_KIND[4]!, COPY] },
    WREN,
  );
  act(() => lookNamed(view, "The copy is in").focus());
  movedTo({ ...fixture(), asks: [EVERY_KIND[4]!] }, FIXTURE_NOW);
  expect(focusedName()).toBe("Why The rate limiter's key?");
});

test("a look in a layer that holds the page answers its keys, and one behind such a layer does not", () => {
  const { view, seen } = drawnLooks([COPY]);
  const copy = lookNamed(view, "The copy is in");
  fireEvent.click(copy);
  const layer = document.createElement("div");
  layer.setAttribute("aria-modal", "true");
  document.body.append(layer);
  fireEvent.keyDown(copy, { key: "Enter" });
  const behind = seen.acts.length;
  layer.remove();
  view.container.setAttribute("aria-modal", "true");
  fireEvent.keyDown(copy, { key: "Enter" });
  expect([behind, seen.acts]).toEqual([0, seenOf("ask-copy")]);
});

test("a look that goes while the focus is elsewhere leaves the focus alone", () => {
  const { view, movedTo } = drawnLooks([COPY, PLAN]);
  view.getByRole("region", { name: "Linden shows: The copy is in" }).focus();
  view.getByRole("button", { name: "Seen all 2" }).focus();
  (document.activeElement as HTMLElement).blur();
  movedTo({ ...fixture(), asks: [PLAN] }, FIXTURE_NOW);
  expect(document.activeElement).toBe(document.body);
});

test("a look to approve and save never joins a shared card", () => {
  const save = { ...PLAN, key: SAVE_REVIEW };
  const { view } = drawnLooks([COPY, save]);
  expect([
    lookCards(view.container),
    view.queryByRole("button", { name: /^Seen all/ }),
  ]).toEqual([[["ask-copy"], ["ask-plan"]], null]);
});

test("a look placed in a note is drawn as a look, with Seen, and not as a question to decide", () => {
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Decision("ask-demo", [])])',
    { ...fixture(), asks: [LOOK_IN] },
    WREN,
  );
  const card = lookCard(view);
  const seenPress = within(card).getByRole("button", { name: /^Seen/ });
  expect([
    within(card).queryByText(/^Waits for your/),
    seenPress.textContent,
  ]).toEqual([null, "Seen↵"]);
  fireEvent.click(seenPress);
  expect(seen.acts).toEqual([DEMO_SEEN]);
});

test("with own, nothing asked further in is drawn, and a garden with no question of its own draws nothing", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Asks("own")])',
    fixture(),
    MOSS,
  );
  expect([
    view.container.querySelector("[data-need]"),
    view.container.querySelector("[data-asks]"),
  ]).toEqual([null, null]);
});

test("on a touch screen each question waiting further in is a line at least 40 px tall", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Asks("inside")])',
    fixture(),
    MOSS,
  );
  const lines = [...view.container.querySelectorAll("[data-need]")];
  expect(lines.map((line) => boxHeightPx(line, PHONE_LIGHT) >= 40)).toEqual([
    true,
    true,
  ]);
});

test("a card a toolkit drew in the region named for it stands with the asks on any board, its words and presses whole and what each press runs folded", () => {
  const card: Data["drawn"][number] = {
    by: WREN,
    region: RegionId.spelled("settings"),
    view: {
      kind: "card",
      items: [
        {
          kind: "prose",
          markdown: "Change in Linden:\n\n- **Automations**: On (now Off)",
        },
        {
          kind: "press",
          label: "Save",
          tool: "settings.change",
          input: { garden: WREN, changes: [] },
          open: [],
          glyph: "play",
        },
        {
          kind: "press",
          label: "Drop",
          tool: "settings.change",
          input: { garden: WREN, changes: [] },
          open: [],
          glyph: "trash",
        },
      ],
    },
    made: { kind: "toolkit", toolkit: ToolkitId.spelled("settings") },
    at: "2026-11-11T11:00:00Z",
  };
  const data = fixture();
  const { view } = drawnLiveAt(
    GARDEN_TEMPLATE,
    { ...data, drawn: [...data.drawn, card] },
    WREN,
  );
  const asks = view.container.querySelector("[data-asks]") as HTMLElement;
  const presses = within(asks)
    .getAllByRole("button")
    .map((one) => one.textContent);
  expect([
    within(asks).getByText("Automations").closest("[data-drawing-card]") !==
      null,
    presses.includes("Save"),
    presses.includes("Drop"),
    presses.filter((one) => one === "Show what these run").length,
    asks.querySelector("[data-runs]"),
  ]).toEqual([true, true, true, 1, null]);
});

test("a Tendy's ask for two secrets is titled by the garden that needs them, takes each hidden as it is typed beside its name, says the Tendy never hears the words, and sends them only in the one answer Keep gives", () => {
  const typed = asked(
    "ask-secrets",
    "Linear API key",
    { options: [], ownWords: "masked" },
    { kind: "secret", signIn: null },
    "tendy",
  );
  const secrets: Call = {
    ...typed,
    context: "Shed needs 2 secrets",
    wants: withQuestions(typed.wants, [
      {
        question: "Linear API key",
        options: [],
        several: false,
        ownWords: "masked",
        settings: null,
      },
      {
        question: "GitHub token",
        options: [],
        several: false,
        ownWords: "masked",
        settings: null,
      },
    ]),
  };
  const { view, seen } = drawnLiveAt(
    GARDEN_TEMPLATE,
    withAsks([secrets]),
    WREN,
  );
  const card = within(
    view.getByRole("region", { name: "Shed needs 2 secrets" }),
  );
  const fields = [
    card.getByLabelText("Linear API key"),
    card.getByLabelText("GitHub token"),
  ] as HTMLInputElement[];
  const keep = card.getByRole("button", { name: "Keep" }) as HTMLButtonElement;
  const unready = keep.disabled;
  expect([
    fields.map((field) => [field.type, field.placeholder]),
    unready,
    card.getByText(/hears that you typed them, never what they are\.$/) !==
      null,
  ]).toEqual([
    [
      ["password", "Paste…"],
      ["password", "Paste…"],
    ],
    true,
    true,
  ]);
  fireEvent.change(fields[0]!, { target: { value: "lin_made_up" } });
  fireEvent.change(fields[1]!, { target: { value: "ghp_made_up" } });
  expect(view.container.textContent?.includes("made_up")).toBe(false);
  fireEvent.click(keep);
  expect(seen.acts).toEqual([
    answering("ask-secrets", [
      { kind: "words", words: "lin_made_up" },
      { kind: "words", words: "ghp_made_up" },
    ]),
  ]);
});

const keyboardAsk = (questions: readonly Partial<Question>[]) => {
  const ask = asked(
    "ask-keys",
    "Which cap?",
    { ownWords: "each option" },
    CHOICE,
    "tendy",
  );
  const data = withAsks([
    {
      ...ask,
      wants: withQuestions(
        ask.wants,
        questions.map((change) => ({ ...questionsOf(ask)[0]!, ...change })),
      ),
    },
  ]);
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Asks("own")])',
    data,
    WREN,
  );
  const card = view.container.querySelector<HTMLElement>("[data-card]")!;
  fireEvent.click(card);
  return { card, seen, view };
};

const pressKey = (key: string, shiftKey = false) =>
  fireEvent.keyDown(document.activeElement!, { key, shiftKey });
const activeQuestion = () =>
  document.activeElement?.closest<HTMLElement>("[data-question]")?.dataset
    .question;
const writeHere = (words: string) =>
  fireEvent.change(document.activeElement!, { target: { value: words } });

test("selecting the board card gives the ask the keys, and Escape releases them without forgetting the pick", () => {
  const { card, seen, view } = keyboardAsk([{}]);
  const plan = view.getByRole("radio", { name: /Per plan/ });
  expect(card.hasAttribute("data-selected")).toBe(true);
  pressKey("b");
  expect(plan.getAttribute("aria-checked")).toBe("true");
  expect(seen.acts).toEqual([]);
  pressKey("Tab");
  expect(
    document.activeElement === view.getByLabelText("Your words on Per plan"),
  ).toBe(true);
  expect(pressKey("s")).toBe(true);
  expect(pressKey("Enter", true)).toBe(true);
  writeHere("For teams only");
  pressKey("Escape");
  expect(document.activeElement === plan).toBe(true);
  pressKey("Escape");
  expect(card.hasAttribute("data-selected")).toBe(false);
  pressKey("a");
  pressKey("Enter");
  expect(seen.acts).toEqual([]);
  fireEvent.click(card);
  pressKey("Enter");
  expect(seen.acts).toEqual([
    answering("ask-keys", [
      { kind: "picked", labels: ["Per plan"], words: "For teams only" },
    ]),
  ]);
});

test("single picks advance, Shift opens the right words field, and all four answers leave together on a final Enter", () => {
  const { seen } = keyboardAsk([
    {},
    { question: "Second?" },
    { question: "Third?" },
    { question: "Fourth?" },
  ]);
  pressKey("b");
  expect(activeQuestion()).toBe("1");
  pressKey("A", true);
  expect(document.activeElement?.getAttribute("data-option-words")).toBe(
    "Per endpoint",
  );
  writeHere("After lunch");
  pressKey("Enter");
  expect(activeQuestion()).toBe("2");
  pressKey("ArrowLeft");
  expect(document.activeElement?.textContent).toBe("Leave this one out");
  pressKey(" ");
  expect(activeQuestion()).toBe("3");
  pressKey("w");
  expect(document.activeElement?.getAttribute("data-aside-words")).toBe("own");
  writeHere("Neither");
  pressKey("Enter");
  expect(seen.acts).toEqual([]);
  pressKey("Enter");
  expect(seen.acts).toEqual([
    answering("ask-keys", [
      { kind: "picked", labels: ["Per plan"], words: "" },
      { kind: "picked", labels: ["Per endpoint"], words: "After lunch" },
      { kind: "skipped", words: "" },
      { kind: "words", words: "Neither" },
    ]),
  ]);
});

test("multiple picks stay put, horizontal arrows move without choosing, and vertical arrows revisit questions", () => {
  const { seen } = keyboardAsk([
    { several: true, ownWords: "none" },
    { question: "Second?" },
  ]);
  pressKey("a");
  fireEvent.keyDown(document.activeElement!, { key: "a", repeat: true });
  pressKey("ArrowRight");
  expect(document.activeElement?.getAttribute("data-option")).toBe("B");
  expect(document.activeElement?.getAttribute("aria-checked")).toBe("false");
  pressKey(" ");
  expect(activeQuestion()).toBe("0");
  pressKey("ArrowDown");
  expect(activeQuestion()).toBe("1");
  pressKey("ArrowUp");
  expect(activeQuestion()).toBe("0");
  pressKey("ArrowDown");
  pressKey("b");
  pressKey("Enter");
  expect(seen.acts).toEqual([
    answering("ask-keys", [
      { kind: "picked", labels: ["Per endpoint", "Per plan"], words: "" },
      { kind: "picked", labels: ["Per plan"], words: "" },
    ]),
  ]);
});

test("keyboard shortcuts respect modifiers, composition and questions without extra answers", () => {
  const { seen, view } = keyboardAsk([{ ownWords: "none" }]);
  for (const modifier of [
    { metaKey: true },
    { ctrlKey: true },
    { altKey: true },
    { isComposing: true },
  ])
    fireEvent.keyDown(document.activeElement!, { key: "a", ...modifier });
  pressKey("s");
  pressKey("w");
  expect(
    view
      .getAllByRole("radio")
      .map((option) => option.getAttribute("aria-checked")),
  ).toEqual(["false", "false"]);
  expect(seen.acts).toEqual([]);
});

test("M still comments on the whole card while Shift plus an option adds words only to that option", () => {
  const { seen, view } = keyboardAsk([{}]);
  pressKey("B", true);
  expect(pressKey("m")).toBe(true);
  pressKey("Escape");
  pressKey("m");
  expect(view.getByRole("textbox", { name: "Comment" })).toBeDefined();
  expect(seen.acts).toEqual([]);
});

test("M leaves the Clear confirm on the card in control of the keyboard", () => {
  const { view } = keyboardAsk([{}]);
  fireEvent.click(
    view.getByRole("button", { name: /^Clear without answering/ }),
  );
  const cancel = within(
    view.getByRole("group", { name: "Clear Linden's question?" }),
  ).getByRole("button", {
    name: "Cancel",
  });
  pressKey("m");
  expect(document.activeElement === cancel).toBe(true);
  expect(view.queryByRole("textbox", { name: "Comment" })).toBeNull();
});

test("leaving a question out after writing an own answer does not send the abandoned draft as a comment", () => {
  const { seen, view } = keyboardAsk([{}, { question: "Second?" }]);
  pressKey("w");
  writeHere("Not ready to share");
  fireEvent.click(
    view.getAllByRole("radio", { name: "Leave this one out" })[0]!,
  );
  fireEvent.click(view.getAllByRole("radio", { name: /Per plan/ })[1]!);
  fireEvent.click(view.getByRole("button", { name: "Answer" }));
  expect(seen.acts).toEqual([
    answering("ask-keys", [
      { kind: "skipped", words: "" },
      { kind: "picked", labels: ["Per plan"], words: "" },
    ]),
  ]);
});

test("a card of one question offers no way to leave it out, and S picks nothing on it", () => {
  const { seen, view } = keyboardAsk([{}]);
  expect(pressKey("s")).toBe(true);
  expect([
    view.queryByRole("radio", { name: "Leave this one out" }),
    view.container.querySelectorAll('[aria-checked="true"]').length,
    seen.acts,
  ]).toEqual([null, 0, []]);
});

test("an ask with a long list reserves the skip, My own answer and the board comment shortcut", () => {
  const options = Array.from({ length: 36 }, (_, index) => ({
    ...CHOICES[0]!,
    label: String(index + 1),
  }));
  const { view } = keyboardAsk([{ options }]);
  const keys = view
    .getAllByRole("radio")
    .flatMap((option) => option.getAttribute("aria-keyshortcuts") ?? []);
  expect(new Set(keys).size).toBe(keys.length);
  expect(keys).not.toContain("M");
  expect(keys).not.toContain("S");
  expect(keys.every((key) => key.length === 1)).toBe(true);
  const last = view.getByRole("radio", { name: "36" });
  expect(last.querySelector("kbd")).toBeNull();
  pressKey("ArrowLeft");
  pressKey("ArrowLeft");
  pressKey(" ");
  expect(last.getAttribute("aria-checked")).toBe("true");
});

test("opening a second question hands its card the keys without changing the first", () => {
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Asks("own")])',
    withAsks(EVERY_KIND.slice(0, 2)),
    WREN,
  );
  fireEvent.click(view.getByText("One cap?"));
  pressKey("a");
  fireEvent.click(view.getByText("Which caps?"));
  pressKey("b");
  pressKey("Enter");
  expect(seen.acts).toEqual([
    answering("ask-several", [
      { kind: "picked", labels: ["Per plan"], words: "" },
    ]),
  ]);
  expect(
    view
      .getByRole("radio", { name: /Per endpoint/ })
      .getAttribute("aria-checked"),
  ).toBe("true");
});

test("W reaches a free answer, and the last field in a group hands the focus to Answer, which sends", () => {
  const { seen } = keyboardAsk([
    {},
    { question: "What time?", ownWords: "shown", options: [] },
  ]);
  pressKey("b");
  expect(document.activeElement?.getAttribute("placeholder")).toBe(
    "Your own words",
  );
  pressKey("Escape");
  expect(activeQuestion()).toBe("1");
  pressKey("w");
  writeHere("Tomorrow");
  pressKey("Enter");
  expect(document.activeElement?.textContent).toStartWith("Answer");
  expect(seen.acts).toEqual([]);
  fireEvent.click(document.activeElement!);
  expect(seen.acts).toEqual([
    answering("ask-keys", [
      { kind: "picked", labels: ["Per plan"], words: "" },
      { kind: "words", words: "Tomorrow" },
    ]),
  ]);
});

test("the selected card still takes the keys when focus returns to its outer frame", () => {
  const { card, seen } = keyboardAsk([{}]);
  pressKey("a");
  card.focus();
  pressKey("b");
  pressKey("Enter");
  expect(seen.acts).toEqual([
    answering("ask-keys", [
      { kind: "picked", labels: ["Per plan"], words: "" },
    ]),
  ]);
});

test("the action comes first, with the sidebar's key hint after its name and outside its accessible label", () => {
  const { view } = keyboardAsk([{}]);
  const actions = [
    ["Per endpoint", "A"],
    ["Per plan", "B"],
    ["My own answer", "W"],
  ] as const;
  for (const [name, key] of actions) {
    const action = view.getByRole("radio", { name });
    expect(action.querySelector('[aria-hidden="true"] kbd')?.textContent).toBe(
      key,
    );
    expect(action.textContent?.indexOf(name)).toBeLessThan(
      action.textContent!.lastIndexOf(key),
    );
  }
  pressKey("b");
  expect(
    view.getByRole("button", { name: "Answer" }).querySelector("kbd")
      ?.textContent,
  ).toBe("↵");
});

test("questions drawn in one note wait together on one card titled by the note, each with its own Clear and Show in context, which reveals that question on the board", () => {
  const inNote = (id: string, words: string): Call => ({
    ...asked(id, words, {}, CHOICE, "tendy"),
    context: "Queue check: two choices for you",
  });
  const board = [
    'root = Stack("stack", [Asks("own"), queueCheck])',
    'queueCheck = Card([Title("Queue check: two choices for you"), Markdown("The check runs in the merge queue."), Decision("ask-ci", []), Decision("ask-repo", [])])',
  ].join("\n");
  const { view, seen } = drawnLiveAt(
    board,
    withAsks([
      inNote("ask-ci", "Also on PR CI?"),
      inNote("ask-repo", "Set up a sandbox repo?"),
      asked("ask-one", "One cap?", {}, CHOICE, "tendy"),
    ]),
    WREN,
  );
  const asks = within(
    view.container.querySelector("[data-asks]") as HTMLElement,
  );
  const card = view.container
    .querySelector("[data-asks] [data-asks-note]")!
    .closest<HTMLElement>("[data-card]")!;
  const inCard = within(card);
  const shown = [
    card.getAttribute("data-card"),
    inCard.getAllByRole("heading", { level: 3 }).map((one) => one.textContent),
    inCard.getAllByRole("button", { name: /^Clear/ }).length,
    inCard.getAllByRole("button", { name: /Show in context/ }).length,
    inCard.queryAllByText("Queue check: two choices for you").length,
    asks.queryByText("One cap?") !== null,
    within(
      view.container.querySelector("[data-drawn-ask]") as HTMLElement,
    ).queryByRole("button", { name: /Show in context/ }),
  ];
  fireEvent.click(
    inCard.getAllByRole("button", { name: /Show in context/ })[1]!,
  );
  expect([...shown, seen.acts.at(-1)]).toEqual([
    "Queue check: two choices for you",
    ["Also on PR CI?", "Set up a sandbox repo?"],
    2,
    2,
    1,
    true,
    null,
    {
      kind: "viewBoard",
      garden: WREN,
      view: { kind: "ask", ask: CallId.spelled("ask-repo") },
    },
  ]);
});

test("a secret drawn in a note and a closed question drawn in another each keep Show in context in the asks region, and a look drawn in a note keeps its own card", () => {
  const look: Call = {
    ...asked("ask-look", "unused", {}, CHOICE, "tendy"),
    context: "",
    wants: {
      kind: "look",
      what: "The cap is in",
      at: { kind: "page", region: RegionId.spelled("nowhere") },
    },
  };
  const otherLook: Call = {
    ...look,
    id: CallId.spelled("ask-look-two"),
    wants: { ...look.wants, what: "The plan is in" } as Call["wants"],
  };
  const board = [
    'root = Stack("stack", [Asks("own"), keys, caps])',
    'keys = Card([Title("Keys"), Decision("ask-secret", []), Decision("ask-look", []), Decision("ask-look-two", [])])',
    'caps = Card([Title("Caps"), Decision("ask-one", [])])',
  ].join("\n");
  const secret = asked(
    "ask-secret",
    "The rate limiter's key?",
    { options: [], ownWords: "masked" },
    { kind: "secret", signIn: null },
    "tendy",
  );
  const { view, seen } = drawnLiveAt(
    board,
    withAsks([
      secret,
      asked("ask-one", "One cap?", {}, CHOICE, "tendy"),
      look,
      otherLook,
    ]),
    WREN,
  );
  const asks = view.container.querySelector("[data-asks]") as HTMLElement;
  const keysCard = within(
    within(asks).getByRole("region", { name: "Why The rate limiter's key?" }),
  );
  const closed = within(
    asks.querySelector('[data-asks-line="One cap?"]') as HTMLElement,
  );
  fireEvent.click(keysCard.getByRole("button", { name: /Show in context/ }));
  fireEvent.click(closed.getByRole("button", { name: /Show in context/ }));
  const looks = asks.querySelector('[data-calls="looks"]') as HTMLElement;
  expect([
    within(looks).getAllByText(/^The (cap|plan) is in$/).length,
    looks.querySelector("[data-asks-note]") === null,
    seen.acts.slice(-2),
  ]).toEqual([
    2,
    true,
    [
      {
        kind: "viewBoard",
        garden: WREN,
        view: { kind: "ask", ask: CallId.spelled("ask-secret") },
      },
      {
        kind: "viewBoard",
        garden: WREN,
        view: { kind: "ask", ask: CallId.spelled("ask-one") },
      },
    ],
  ]);
});

const stalledWren = (asks: readonly Call[]): Data => ({
  ...fixture(),
  asks,
  waiting: [],
  tendies: fixture().tendies.map((one) =>
    one.id === WREN
      ? {
          ...one,
          state: {
            kind: "missed" as const,
            owes: "the rebase",
            owedTo: null,
            failure: "it went idle again after its reminder",
            at: one.activeAt,
          },
        }
      : one,
  ),
});

const drawnStall = (asks: readonly Call[]) => {
  const drawn = drawnLiveAt(
    'root = Stack("stack", [Asks("own")])',
    stalledWren(asks),
    WREN,
  );
  return {
    ...drawn,
    line: drawn.view.container.querySelector<HTMLElement>("[data-trouble]")!,
  };
};

test("Enter on a stall line goes to its first press, and sends nothing by itself", () => {
  const { line, seen } = drawnStall([]);
  line.focus();
  fireEvent.keyDown(line, { key: "Enter" });
  expect([document.activeElement?.textContent, seen.acts]).toEqual([
    "Remind it",
    [],
  ]);
});

test("on a phone a stall's words take the whole width, with its presses under them at a finger's size, and in a window they stay on one line", () => {
  const { line } = drawnStall([]);
  const [, , words, presses] = [...line.children] as HTMLElement[];
  const basis = (env: typeof PHONE_LIGHT) =>
    [words!, presses!].map(
      (one) => computedStyleOf(one, env).get("flex-basis") === "100%",
    );
  expect([
    basis(PHONE_LIGHT),
    basis(DESKTOP_LIGHT),
    within(line)
      .getAllByRole("button")
      .every((one) => boxHeightPx(one, PHONE_LIGHT) >= 44),
  ]).toEqual([[true, true], [false, false], true]);
});

test("once a stall is let rest by keyboard and its line is gone, the focus goes on to the question after it", async () => {
  const cap = asked("ask-one", "One cap?", {}, CHOICE, "tendy");
  const { line, movedTo } = drawnStall([cap]);
  const rest = within(line).getByRole("button", { name: "Let it rest" });
  rest.focus();
  await act(async () => void fireEvent.click(rest));
  movedTo({ ...fixture(), waiting: [], asks: [cap] }, FIXTURE_NOW);
  expect(
    document.activeElement?.closest("[data-call]")?.getAttribute("data-call"),
  ).toBe("ask-one");
});

test("a stall takes one press: Let it rest right after Remind it sends nothing", async () => {
  const { line, seen } = drawnStall([]);
  await act(async () => {
    fireEvent.click(within(line).getByRole("button", { name: "Remind it" }));
    fireEvent.click(within(line).getByRole("button", { name: "Let it rest" }));
  });
  expect(seen.acts).toEqual([{ kind: "unstall", tendy: WREN, how: "remind" }]);
});

test("the first click on Open link opens what a look shows, though its card is not selected", () => {
  const { view, seen } = drawnLook(LOOK_IN);
  const link = view.getByRole("link", { name: "Open link" });
  fireEvent.click(link);
  const first = [...seen.opened];
  fireEvent.click(link);
  expect([first, seen.opened.length]).toEqual([
    ["https://example.com/refunds-demo"],
    2,
  ]);
});

test("a look at an address Tend will not open, as an older machine may send, says the address as words and offers nothing to open", () => {
  const seen = [
    "javascript:alert(1)",
    "file:///etc/hosts",
    "data:text/html,x",
  ].map((url) => {
    const { view, seen: did } = drawnLook(
      looking({ at: { kind: "link", url } }),
    );
    const card = selectedLook(view);
    fireEvent.keyDown(card, { key: "o" });
    const drawn = [
      card.querySelector("[data-look-words]")?.textContent,
      view.container.querySelectorAll("a").length,
      did.opened,
      did.acts,
    ];
    cleanup();
    return drawn;
  });
  expect(seen).toEqual([
    ["javascript:alert(1)", 0, [], []],
    ["file:///etc/hosts", 0, [], []],
    ["data:text/html,x", 0, [], []],
  ]);
});

test("W goes into a secret's field, as into any answer to write, and the row and the field both say so", () => {
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Asks("own")])',
    withAsks([EVERY_KIND.find((one) => one.id === "ask-secret")!]),
    WREN,
  );
  const row = view.container.querySelector<HTMLElement>("[data-question]")!;
  const field = view.getByLabelText("The rate limiter's key?");
  row.focus();
  expect(fireEvent.keyDown(row, { key: "w" })).toBe(false);
  expect([
    document.activeElement === field,
    row.querySelector("kbd")?.textContent,
    field.getAttribute("aria-keyshortcuts"),
    fireEvent.keyDown(field, { key: "w" }),
    seen.acts,
  ]).toEqual([true, "W", "W", true, []]);
});

test("a double click on Open link opens it once", () => {
  const { view, seen } = drawnLook(LOOK_IN);
  const link = view.getByRole("link", { name: "Open link" });
  fireEvent.click(link, { detail: 1 });
  fireEvent.click(link, { detail: 2 });
  expect(seen.opened).toEqual(["https://example.com/refunds-demo"]);
});

test("a stall line is a group a reader names by who stopped and why", () => {
  const { view } = drawnStall([]);
  expect(
    within(
      view.getByRole("group", {
        name: /^Linden: Stopped before this was done: the rebase/,
      }),
    ).getAllByRole("button").length,
  ).toBeGreaterThan(1);
});

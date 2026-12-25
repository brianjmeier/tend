import "../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import { act, cleanup, fireEvent, within } from "@testing-library/react";

import { CallId, TendyId } from "../../../../../packages/protocol/src/index";
import type { Act as Acted } from "../acts";
import type {
  Act,
  AskQuestionView,
  AsksView,
  AskView,
  TroubleView,
  WaitingLine,
} from "../../../../../packages/view/src/index";
import { drawnWith } from "../../../test-support/boards";
import { PressesIn } from "../presses";
import {
  pressPort,
  UNSCRIPTED,
} from "../../../test-support/descriptions/ports";
import { RENDERS } from "./regions";

afterEach(cleanup);

const TIDAL_WREN = TendyId.spelled("tidal-wren");
const CALM_MOTH = TendyId.spelled("calm-moth");
const CAP = CallId.spelled("ask-cap");
const SPLIT = CallId.spelled("ask-split");

const lettered = (labels: readonly string[]): AskQuestionView["options"] =>
  labels.map((label, at) => ({
    key: "ABCDEF"[at]!,
    label,
    consequence: "",
    lean: false,
  }));

const CAP_ASK: AskView = {
  key: CAP,
  ask: CAP,
  who: {
    id: TIDAL_WREN,
    name: "Linden",
    role: "Fixer",
    palette: "role-2",
    garden: "Moss",
  },
  at: "41 min",
  version: 1,
  holdsUp: "the rate limiter",
  changed: null,
  overdue: null,
  title: "Cap per endpoint, or per plan?",
  line: "Cap per endpoint, or per plan?",
  why: null,
  wordsDrawn: "linked",
  wants: { kind: "answer" },
  questions: [
    {
      key: "cap-0",
      words: "Cap per endpoint, or per plan?",
      options: lettered(["Per endpoint", "Per plan"]),
      several: false,
      ownWords: "none",
      asides: "none",
      settings: null,
    },
  ],
  forAll: [],
  sendsOnPick: true,
  raisedBy: "itself",
  clear: {
    act: { kind: "dismiss", ask: CAP },
    word: "Clear",
    says: "Clear without answering: Linden is told you cleared it",
    asks: {
      title: "Clear Linden's question?",
      body: "It closes without an answer, and Linden is told you cleared it.",
    },
  },
  clearAll: null,
  open: { kind: "ask", tendy: TIDAL_WREN, ask: CAP },
  argument: null,
  waitsFor: null,
  wentAheadOn: null,
};

const SPLIT_ASK: AskView = {
  key: SPLIT,
  ask: SPLIT,
  who: {
    id: CALM_MOTH,
    name: "Maple",
    role: "Plan",
    palette: "role-3",
    garden: "Rowan",
  },
  at: "2 h",
  version: 1,
  holdsUp: "the rate limiter",
  changed: null,
  overdue: null,
  title: "Two questions",
  line: "Which slice goes first? And one more question.",
  why: null,
  wordsDrawn: "linked",
  wants: { kind: "answer" },
  questions: [
    {
      key: "split-0",
      words: "Which slice goes first?",
      options: lettered(["Schema", "Pages"]),
      several: false,
      ownWords: "none",
      asides: "none",
      settings: null,
    },
    {
      key: "split-1",
      words: "Who reviews it?",
      options: lettered(["Fern", "Moss"]),
      several: false,
      ownWords: "none",
      asides: "none",
      settings: null,
    },
  ],
  forAll: [],
  sendsOnPick: false,
  raisedBy: "itself",
  clear: {
    act: { kind: "dismiss", ask: SPLIT },
    word: "Clear",
    says: "Clear without answering: Maple is told you cleared it",
    asks: {
      title: "Clear Maple's question?",
      body: "It closes without an answer, and Maple is told you cleared it.",
    },
  },
  clearAll: null,
  open: { kind: "ask", tendy: CALM_MOTH, ask: SPLIT },
  argument: null,
  waitsFor: null,
  wentAheadOn: null,
};

const DEMO = CallId.spelled("ask-demo");

const LOOK: AskView = {
  ...CAP_ASK,
  key: DEMO,
  ask: DEMO,
  holdsUp: null,
  title: "The refunds page demo is up",
  line: "The refunds page demo is up",
  why: "It covers the partial refund path.",
  wants: {
    kind: "look",
    shows: { kind: "link", url: "https://example.com/refunds-demo" },
  },
  questions: [],
  forAll: [],
  sendsOnPick: false,
  clear: {
    act: { kind: "dismiss", ask: DEMO },
    word: "Seen",
    says: "Seen: it clears, and Linden is not told",
    asks: null,
  },
};

const LOOKS_NONE = "Nothing to look at.";

const PANTRY: TroubleView = {
  key: "trouble-pantry-stalled",
  wants: {
    kind: "trouble",
    shown: { kind: "state", who: "Pantry", words: "disk 94%", acts: [] },
  },
};

const picked = (ask: CallId, ...labels: readonly string[]): Act => ({
  kind: "answer",
  ask,
  version: 1,
  replies: labels.map((label) => ({
    kind: "picked",
    labels: [label],
    words: "",
  })),
});

const labelOf = (each: Acted): string =>
  each.kind === "answer" && each.replies[0]?.kind === "picked"
    ? each.replies[0].labels.join(", ")
    : each.kind;

type Pending = { readonly settle: () => void; readonly refuse: () => void };

const drawn = (view: AsksView) => {
  const acts: Acted[] = [];
  const pending: Pending[] = [];
  const onAct = (each: Acted): Promise<void> => {
    acts.push(each);
    return new Promise<void>((resolve, reject) =>
      pending.push({
        settle: resolve,
        refuse: () => reject(new Error("refused")),
      }),
    );
  };
  const { view: rendered } = drawnWith(
    <PressesIn presses={pressPort({ sent: onAct, answers: UNSCRIPTED })}>
      <section data-region="asks">
        <NeedsYouOf view={view} />
      </section>
    </PressesIn>,
  );
  return { acts, pending, rendered };
};

function NeedsYouOf({ view }: { readonly view: AsksView }) {
  const NeedsYou = RENDERS["needs-you"];
  return <NeedsYou title="Needs you" view={view} />;
}

const region = (): HTMLElement =>
  document.querySelector('[data-region="asks"]') as HTMLElement;
const card = (key: string): HTMLElement =>
  region().querySelector(`[data-ask="${key}"]`) as HTMLElement;

describe("To look at", () => {
  test("a look draws its own card with who shows it, what to look at and why, a press to open what it points at, and Seen, which clears it at once; the heading counts it as to look at", async () => {
    const { acts } = drawn({ calls: [LOOK], waiting: [], none: LOOKS_NONE });
    const look = within(
      region().querySelector(`[data-call="${DEMO}"]`) as HTMLElement,
    );
    expect([
      region().querySelector("[aria-label]")?.getAttribute("aria-label"),
      look.getByText("Linden") !== null,
      look.getByText("The refunds page demo is up") !== null,
      look.getByText("It covers the partial refund path.") !== null,
    ]).toEqual(["Needs you: 1 to look at", true, true, true]);
    expect([
      look.getByRole("link", { name: "Open link" }).getAttribute("href"),
      look.getAllByRole("button").map((button) => button.textContent),
      region().querySelectorAll("[data-ask]").length,
    ]).toEqual(["https://example.com/refunds-demo", ["Seen↵", "Open"], 0]);
    await act(async () => {
      fireEvent.click(
        look.getByRole("button", {
          name: "Seen: it clears, and Linden is not told",
        }),
      );
    });
    expect(acts).toEqual([{ kind: "dismiss", ask: DEMO }]);
  });

  test("Enter on a look in the list marks it seen, and a refused press can be tried again", async () => {
    const { acts, pending } = drawn({
      calls: [LOOK],
      waiting: [],
      none: LOOKS_NONE,
    });
    const look = region().querySelector(`[data-call="${DEMO}"]`) as HTMLElement;
    fireEvent.keyDown(look, { key: "Enter" });
    fireEvent.keyDown(look, { key: "Enter" });
    expect(acts).toEqual([{ kind: "dismiss", ask: DEMO }]);
    await act(async () => pending[0]!.refuse());
    fireEvent.keyDown(look, { key: "Enter" });
    expect(acts.length).toBe(2);
  });

  test("a look whose Seen waits for a link says which one, and takes no second press", () => {
    const { acts } = drawn({
      calls: [{ ...LOOK, waitsFor: "devbox" }],
      waiting: [],
      none: LOOKS_NONE,
    });
    const look = region().querySelector(`[data-call="${DEMO}"]`) as HTMLElement;
    fireEvent.keyDown(look, { key: "Enter" });
    expect([
      acts,
      within(look).getByRole("status").textContent,
      within(look)
        .getByRole("button", { name: /^Seen/ })
        .hasAttribute("disabled"),
    ]).toEqual([[], "Seen waits for the link to devbox.", true]);
  });

  test("a region with no look says there is nothing to look at", () => {
    drawn({ calls: [], waiting: [], none: LOOKS_NONE });
    expect(region().textContent).toContain(LOOKS_NONE);
  });

  test("beside asks and troubles, the heading counts what waits on you and what is to look at apart", () => {
    drawn({
      calls: [CAP_ASK, LOOK, PANTRY],
      waiting: [],
      none: "Nothing waits on you.",
    });
    expect([
      region().querySelector("[aria-label]")?.getAttribute("aria-label"),
      region().querySelectorAll("[data-ask]").length,
      region().querySelectorAll("[data-call]:not([data-ask], [data-trouble])")
        .length,
    ]).toEqual(["Needs you: 2 questions, 1 to look at", 1, 1]);
  });

  test("an ask holding three questions counts as three questions beside one look, and the number agrees with the words", () => {
    const three: AskView = {
      ...SPLIT_ASK,
      questions: [
        ...SPLIT_ASK.questions,
        {
          ...SPLIT_ASK.questions[0]!,
          key: "split-2",
          words: "When does it ship?",
        },
      ],
    };
    drawn({ calls: [three, LOOK], waiting: [], none: "Nothing waits on you." });
    expect([
      region().querySelector("[aria-label]")?.getAttribute("aria-label"),
      region().querySelector("header span")!.textContent,
    ]).toEqual(["Needs you: 3 questions, 1 to look at", "4"]);
  });

  test("an ask holding one question counts as one question", () => {
    drawn({ calls: [CAP_ASK], waiting: [], none: "Nothing waits on you." });
    expect([
      region().querySelector("[aria-label]")?.getAttribute("aria-label"),
      region().querySelector("header span")!.textContent,
    ]).toEqual(["Needs you: 1 question", "1"]);
  });
});

describe("Needs you", () => {
  test("an ask that went ahead counts its questions as went ahead, so both phrases count questions", () => {
    drawn({
      calls: [CAP_ASK, { ...SPLIT_ASK, wentAheadOn: "it ships tonight" }],
      waiting: [],
      none: "Nothing waits on you.",
    });
    expect([
      region().querySelector("[aria-label]")?.getAttribute("aria-label"),
      region().querySelector("header span")!.textContent,
    ]).toEqual(["Needs you: 3 questions, 2 went ahead", "3"]);
  });

  test("draws a card for each open ask with who asks, how long ago, the question and its lettered options, under a heading that counts the questions of every ask and the troubles together", () => {
    drawn({
      calls: [CAP_ASK, SPLIT_ASK, PANTRY],
      waiting: [],
      none: "Nothing waits on you.",
    });
    expect(region().querySelector("header")!.textContent).toBe("Needs you4");
    expect([
      region()
        .querySelector("header span")!
        .className.includes("text-waits-text"),
      region().querySelector("header span")!.className.includes("amber"),
    ]).toEqual([true, false]);
    expect(region().textContent).not.toContain("Nothing waits on you.");
    const cap = within(card(CAP));
    expect(cap.getByText("Linden")).toBeDefined();
    expect(cap.getByText("Fixer")).toBeDefined();
    expect(cap.getByText("Moss")).toBeDefined();
    expect(cap.getByText("41 min")).toBeDefined();
    expect(cap.getByText("Cap per endpoint, or per plan?")).toBeDefined();
    expect(
      cap
        .getAllByRole("radio")
        .map((radio) => radio.getAttribute("aria-keyshortcuts")),
    ).toEqual(["A", "B"]);
    expect(
      cap.getAllByRole("button").map((button) => button.textContent),
    ).toEqual(["Clear", "Open"]);
    expect(region().querySelectorAll("[data-ask]").length).toBe(2);
    expect(card(SPLIT)).not.toBeNull();
  });

  test("a lettered option pressed sends exactly one answer with its ask and label, and the card holds the other options until it leaves", async () => {
    const { acts } = drawn({
      calls: [CAP_ASK],
      waiting: [],
      none: "Nothing waits on you.",
    });
    const press = within(card(CAP)).getByRole("radio", { name: "Per plan" });
    await act(async () => {
      fireEvent.click(press);
      fireEvent.click(press);
      fireEvent.click(
        within(card(CAP)).getByRole("radio", { name: "Per endpoint" }),
      );
    });
    expect(acts).toEqual([picked(CAP, "Per plan")]);
    expect(press.getAttribute("aria-busy")).toBe("true");
    expect(
      (
        within(card(CAP)).getByRole("radio", {
          name: "Per endpoint",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
  });

  test("letters can change the keyboard pick until Enter sends exactly once", async () => {
    const { acts } = drawn({
      calls: [CAP_ASK],
      waiting: [],
      none: "Nothing waits on you.",
    });
    card(CAP).focus();
    await act(async () => {
      fireEvent.keyDown(card(CAP), { key: "a" });
      fireEvent.keyDown(card(CAP), { key: "b" });
      fireEvent.keyDown(card(CAP), { key: "z" });
    });
    expect(acts).toEqual([]);
    await act(async () => {
      fireEvent.keyDown(document.activeElement!, { key: "Enter" });
      fireEvent.keyDown(document.activeElement!, {
        key: "Enter",
        repeat: true,
      });
    });
    expect(acts).toEqual([picked(CAP, "Per plan")]);
  });

  test("a refused answer frees the card for another press", async () => {
    const { acts, pending } = drawn({
      calls: [CAP_ASK],
      waiting: [],
      none: "Nothing waits on you.",
    });
    await act(async () => {
      fireEvent.click(
        within(card(CAP)).getByRole("radio", { name: "Per endpoint" }),
      );
    });
    await act(async () => {
      pending[0]!.refuse();
    });
    const per = within(card(CAP)).getByRole("radio", {
      name: "Per plan",
    }) as HTMLButtonElement;
    expect(per.disabled).toBe(false);
    await act(async () => {
      fireEvent.click(per);
    });
    expect(acts.map(labelOf)).toEqual(["Per endpoint", "Per plan"]);
  });

  test("a group is titled by how many questions it holds, shows every question once with its own lettered options and one Send answer, which says how many are left and sends a reply for each question once all are picked", async () => {
    const { acts } = drawn({
      calls: [SPLIT_ASK],
      waiting: [],
      none: "Nothing waits on you.",
    });
    const split = within(card(SPLIT));
    expect([
      split.getByText("Two questions"),
      split.getAllByText("Which slice goes first?").length,
      split.getByText("Who reviews it?"),
    ]).toEqual([expect.anything(), 1, expect.anything()]);
    expect(
      split.getAllByRole("radio").map((radio) => radio.textContent),
    ).toEqual(["SchemaA", "PagesB", "FernA", "MossB"]);
    expect(
      split.getAllByRole("button").map((button) => button.textContent),
    ).toEqual(["Send answer · 2 left", "Clear", "Open"]);
    const send = split.getByRole("button", {
      name: "Send answer · 2 left",
    }) as HTMLButtonElement;
    await act(async () => {
      fireEvent.click(split.getByRole("radio", { name: "Pages" }));
    });
    expect([send.textContent, send.disabled, acts]).toEqual([
      "Send answer · 1 left",
      true,
      [],
    ]);
    await act(async () => {
      fireEvent.click(split.getByRole("radio", { name: "Fern" }));
    });
    await act(async () => {
      fireEvent.click(send);
      fireEvent.click(send);
    });
    expect(acts).toEqual([picked(SPLIT, "Pages", "Fern")]);
  });

  test("who asks, pressed, opens the asker of an ask the card can answer too", async () => {
    const { acts } = drawn({
      calls: [CAP_ASK],
      waiting: [],
      none: "Nothing waits on you.",
    });
    await act(async () => {
      fireEvent.click(
        within(card(CAP)).getByRole("button", { name: "Open Linden" }),
      );
    });
    expect(acts).toEqual([{ kind: "ask", tendy: TIDAL_WREN, ask: CAP }]);
  });

  test("with no ask and no trouble, the quiet line", () => {
    drawn({ calls: [], waiting: [], none: "Nothing waits on you." });
    expect(region().textContent).toBe("Needs you0Nothing waits on you.");
    expect(region().querySelector("[data-ask]")).toBeNull();
  });
});

const SAYING: WaitingLine = {
  key: "call-1",
  what: "Words to Thistle",
  machine: "devbox",
  since: "5m",
  refused: null,
  drop: { kind: "dropWaiting", waiting: "call-1" },
};

const RENAMING: WaitingLine = {
  key: "call-2",
  what: "Rename Thistle",
  machine: "devbox",
  since: "4m",
  refused: "Thistle has ended on devbox",
  drop: { kind: "dropWaiting", waiting: "call-2" },
};

const REFUSED: TroubleView = {
  key: "trouble-t-thistle-refused-call-2",
  wants: { kind: "trouble", shown: { kind: "refused", line: RENAMING } },
};

const callLine = (key: string): HTMLElement =>
  region().querySelector(`[data-waiting-call="${key}"]`) as HTMLElement;

describe("Needs you, calls that wait for a link", () => {
  test("a waiting call reads as pending: what it is, the link it waits for and how long, and no alert; it is not counted as needing you", () => {
    drawn({ calls: [], waiting: [SAYING], none: "Nothing waits on you." });
    const line = callLine("call-1");
    expect(line.textContent).toBe(
      "Words to ThistleWaits for the link to devbox5mDrop",
    );
    expect(line.getAttribute("data-refused")).toBeNull();
    expect(within(line).queryByRole("alert")).toBeNull();
    expect(region().querySelector("header")!.textContent).toBe("Needs you0");
    expect(region().textContent).not.toContain("Nothing waits on you.");
  });

  test("a call refused when it landed is a trouble that says why and is counted as needing you", () => {
    drawn({
      calls: [CAP_ASK, REFUSED],
      waiting: [SAYING],
      none: "Nothing waits on you.",
    });
    const line = callLine("call-2");
    expect(line.getAttribute("data-refused")).toBe("");
    expect(within(line).getByRole("alert").textContent).toBe(
      "Refused on devbox: Thistle has ended on devbox",
    );
    expect(region().querySelector("header")!.textContent).toBe("Needs you2");
  });

  test("each line has one press with a glyph that drops it, sent once and held until it settles; a refused drop frees it", async () => {
    const { acts, pending } = drawn({
      calls: [REFUSED],
      waiting: [SAYING],
      none: "Nothing waits on you.",
    });
    const drop = within(callLine("call-1")).getByRole("button", {
      name: "Drop Words to Thistle",
    });
    expect([
      within(callLine("call-1")).getAllByRole("button").length,
      drop.querySelector("svg") !== null,
    ]).toEqual([1, true]);
    await act(async () => {
      fireEvent.click(drop);
      fireEvent.click(drop);
    });
    expect([acts, drop.getAttribute("aria-busy")]).toEqual([
      [{ kind: "dropWaiting", waiting: "call-1" }],
      "true",
    ]);
    await act(async () => {
      pending[0]!.refuse();
    });
    expect(drop.getAttribute("aria-busy")).toBeNull();
    await act(async () => {
      fireEvent.click(
        within(callLine("call-2")).getByRole("button", {
          name: "Drop Rename Thistle",
        }),
      );
    });
    expect(
      acts.map((each) =>
        each.kind === "dropWaiting" ? each.waiting : each.kind,
      ),
    ).toEqual(["call-1", "call-2"]);
  });
});

describe("Needs you, an ask whose answer waits", () => {
  test("is shown as answered and waiting: it says so and holds its presses, and frees them when the answer no longer waits", async () => {
    const { acts, rendered } = drawn({
      calls: [{ ...CAP_ASK, waitsFor: "devbox" }],
      waiting: [],
      none: "Nothing waits on you.",
    });
    expect(within(card(CAP)).getByRole("status").textContent).toBe(
      "Your answer waits for the link to devbox.",
    );
    const per = within(card(CAP)).getByRole("radio", {
      name: "Per plan",
    }) as HTMLButtonElement;
    expect(per.disabled).toBe(true);
    card(CAP).focus();
    await act(async () => {
      fireEvent.keyDown(card(CAP), { key: "a" });
    });
    expect(acts).toEqual([]);
    rendered.rerender(
      <PressesIn presses={pressPort({ sent: () => {}, answers: UNSCRIPTED })}>
        <section data-region="asks">
          <NeedsYouOf
            view={{
              calls: [CAP_ASK],
              waiting: [],
              none: "Nothing waits on you.",
            }}
          />
        </section>
      </PressesIn>,
    );
    expect(within(card(CAP)).queryByRole("status")).toBeNull();
    expect(
      (
        within(card(CAP)).getByRole("radio", {
          name: "Per plan",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });

  test("an answer pressed and answered as waiting stays held, and is freed again when the waiting answer is refused", async () => {
    const { pending, rendered, acts } = drawn({
      calls: [CAP_ASK],
      waiting: [],
      none: "Nothing waits on you.",
    });
    await act(async () => {
      fireEvent.click(
        within(card(CAP)).getByRole("radio", { name: "Per endpoint" }),
      );
    });
    await act(async () => {
      pending[0]!.settle();
    });
    const redraw = (ask: AskView) =>
      rendered.rerender(
        <PressesIn
          presses={pressPort({
            sent: (each: Acted) => void acts.push(each),
            answers: UNSCRIPTED,
          })}
        >
          <section data-region="asks">
            <NeedsYouOf
              view={{
                calls: [ask],
                waiting: [],
                none: "Nothing waits on you.",
              }}
            />
          </section>
        </PressesIn>,
      );
    redraw({ ...CAP_ASK, waitsFor: "devbox" });
    expect(
      (
        within(card(CAP)).getByRole("radio", {
          name: "Per plan",
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(true);
    redraw(CAP_ASK);
    const per = within(card(CAP)).getByRole("radio", {
      name: "Per plan",
    }) as HTMLButtonElement;
    expect(per.disabled).toBe(false);
    await act(async () => {
      fireEvent.click(per);
    });
    expect(acts.map(labelOf)).toEqual(["Per endpoint", "Per plan"]);
  });
});

describe("a stall the person ends", () => {
  test("a stalled Tendy's card says what is not done and offers Remind it and Let it rest; a press sends that, and the card is a stop T lands on", async () => {
    const stalled: TroubleView = {
      key: "trouble-tidal-wren-stalled",
      wants: {
        kind: "trouble",
        shown: {
          kind: "state",
          who: "Linden",
          words:
            "Stopped before this was done: the rebase o/r#1 still needs. It stopped again after one reminder.",
          acts: [
            {
              word: "Remind it",
              act: { kind: "unstall", tendy: TIDAL_WREN, how: "remind" },
            },
            {
              word: "Let it rest",
              act: { kind: "unstall", tendy: TIDAL_WREN, how: "rest" },
            },
          ],
        },
      },
    };
    const { acts } = drawn({
      calls: [stalled],
      waiting: [],
      none: "Nothing waits on you.",
    });
    const line = region().querySelector(
      '[data-trouble="Linden"]',
    ) as HTMLElement;
    expect([
      line.hasAttribute("data-need"),
      line.hasAttribute("data-stop"),
      within(line)
        .getAllByRole("button")
        .map((button) => button.textContent),
    ]).toEqual([true, true, ["Remind it", "Let it rest"]]);
    await act(async () => {
      fireEvent.click(
        within(line).getByRole("button", { name: "Let it rest" }),
      );
    });
    expect(acts).toEqual([{ kind: "unstall", tendy: TIDAL_WREN, how: "rest" }]);
  });
});

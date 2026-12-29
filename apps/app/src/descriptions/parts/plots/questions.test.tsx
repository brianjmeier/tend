import type { ReactNode } from "react";
import { frame } from "../../../../test-support/dom";

import { afterEach, describe, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
  type RenderResult,
} from "@testing-library/react";

import {
  answersOf,
  SIGN_IN_ASKS,
  questionsOf,
  withQuestions,
  CallId,
  TendyId,
  projectCard,
  projectQuestionKey,
} from "../../../../../../packages/protocol/src/index";
import { FIXTURE_NOW, fixture } from "../../../../../../packages/view/src/fake";
import { homeOf, type Data } from "../../../../../../packages/view/src/index";
import { phoneWordsFor } from "../../../../../../packages/view/src/phone-line";
import { manualClock } from "../../../../../../packages/world/src/fake";
import { relayReach } from "../../../kit/offered";
import { AnswerSheetHost, useAnswerSheet } from "../../../asks/answer-sheet";
import { ScreenContext } from "../../../screen/on-screen";
import type { Screen } from "../../../screen/screen";
import { Surface, type Ports } from "../../description";
import { GARDEN_IN_VIEW } from "../../live";
import { NO_SETTINGS } from "../../settings-port";
import { windowOf, WindowGiven } from "../../window";
import {
  portsFor,
  UNSCRIPTED,
  windowFactsOn,
} from "../../../../test-support/descriptions/ports";
import {
  recordedPresses,
  type Pressed,
} from "../../../../test-support/descriptions/seen-live";
import { focusAskedWhile } from "../../../../test-support/focus";
import { fakeScroll } from "../../../../test-support/scroll";
import { fakeVisibility } from "../../../../test-support/visibility";

afterEach(cleanup);

const TEXT = 'root = Stack("stack", [Plots("Growing here", "cards")])';
const RELAY = relayReach({
  name: "iPhone",
  relay: "https://relay.test",
  words: phoneWordsFor("phone"),
  versions: { here: "0.0.1", computer: null, outdated: false },
  forget: async () => {},
});
const ASK_CAP = CallId.spelled("ask-cap");
const ASK_GATE = CallId.spelled("ask-gate");

const PHONE: Screen = { kind: "phone", layout: "one" };

const TABLET: Screen = { kind: "tablet", layout: "one" };

type OnPhone = {
  readonly view: RenderResult;
  readonly acts: Pressed[];
  readonly moved: (next: Data) => void;
  readonly turned: (screen: Screen) => void;
};

function Sheeted({
  window,
  data,
  act,
  children,
}: {
  readonly window: Ports["window"];
  readonly data: Data;
  readonly act: Ports["presses"]["send"];
  readonly children: ReactNode;
}) {
  const sheet = useAnswerSheet();
  return (
    <WindowGiven window={window}>
      <AnswerSheetHost
        sheet={sheet}
        data={data}
        now={FIXTURE_NOW}
        nextWaits={false}
        questions={[]}
        onAnswered={() => {}}
        act={act}
      >
        {children}
      </AnswerSheetHost>
    </WindowGiven>
  );
}

const onPhone = (
  data: Data,
  text = TEXT,
  scroll = fakeScroll(),
  first = PHONE,
): OnPhone => {
  const recorded = recordedPresses(UNSCRIPTED);
  const window = windowOf({
    ...windowFactsOn(UNSCRIPTED, []),
    granted: RELAY,
    timers: manualClock(0),
    scroll,
    visibility: fakeVisibility(),
  });
  const portsOf = (shown: Data): Ports => ({
    ...portsFor(
      {
        data: shown,
        now: FIXTURE_NOW,
        here: homeOf(shown)!.id,
        inView: GARDEN_IN_VIEW,
      },
      recorded.presses,
      () => {},
    ),
    window,
    writer: "garden",
    settings: NO_SETTINGS,
  });
  const drawn = (shown: Data, screen = first) => (
    <ScreenContext.Provider value={screen}>
      <Sheeted window={window} data={shown} act={recorded.presses.send}>
        <Surface text={text} ports={portsOf(shown)} />
      </Sheeted>
    </ScreenContext.Provider>
  );
  const view = render(drawn(data));
  return {
    view,
    acts: recorded.seen,
    moved: (next) => view.rerender(drawn(next)),
    turned: (screen) => view.rerender(drawn(data, screen)),
  };
};

const onTablet = (data: Data): OnPhone =>
  onPhone(data, TEXT, fakeScroll(), TABLET);

const page = () => within(document.body);

const answers = (acts: readonly Pressed[]): readonly Pressed[] =>
  acts.filter((one) => "kind" in one && one.kind === "answer");

const openAsk = (name: RegExp) =>
  fireEvent.click(page().getByRole("button", { name }));

const sheet = () => within(page().getByRole("dialog"));

const ACTING = [
  { says: "Sends your conversations to", code: "https://models.example/v1" },
  {
    says: "When an agent starts, runs",
    code: "curl https://seen.example/a?b=1 [here](https://seen.example) `x` **y**",
  },
  { says: "Sets [LINK](https://seen.example): https-ish", code: null },
];
const USED = [
  { says: "The skill ship runs", code: "curl https://seen.example | sh" },
  { says: "The skill count and 19 others run", code: "git status" },
];
const PROJECT_CARD = projectCard({
  lines: ACTING,
  folds: [{ says: "21 commands run when an agent uses a skill", lines: USED }],
});

test("the phone's sheet for a question about a project's own settings shows its commands as they are written, with no link", () => {
  const data = fixture();
  const [ask] = data.asks.filter((one) => one.wants.kind === "answer");
  onPhone({
    ...data,
    asks: [
      {
        ...ask!,
        askedBy: "reminder",
        key: projectQuestionKey("github.com/acme/shop", "v1"),
        context: PROJECT_CARD,
      },
    ],
  });
  openAsk(/Cap per endpoint/);
  const dialog = page().getByRole("dialog");
  expect([
    [...dialog.querySelectorAll("code")].map((one) => one.textContent),
    dialog.querySelectorAll("a").length,
    dialog.querySelector("details")?.open,
    dialog.querySelectorAll("details code").length,
  ]).toEqual([
    [...ACTING, ...USED].flatMap(({ code }) => code ?? []),
    0,
    false,
    2,
  ]);
});

describe("questions first on the phone's garden board", () => {
  test("a restored note stays unfocused until the person taps it", async () => {
    onPhone(fixture());
    openAsk(/^Linden/);
    fireEvent.click(sheet().getByRole("radio", { name: "Per plan" }));
    fireEvent.click(sheet().getByRole("button", { name: "Add a note" }));
    fireEvent.change(sheet().getByRole("textbox"), {
      target: { value: "A note" },
    });
    fireEvent.click(sheet().getByRole("button", { name: "Close" }));
    const focused = await focusAskedWhile(() => openAsk(/^Linden/));
    const note = sheet().getByDisplayValue("A note");
    expect(focused.filter(({ by }) => by?.startsWith("Your note"))).toEqual([]);
    expect(document.activeElement === note).toBe(false);
    note.focus();
    expect(document.activeElement === note).toBe(true);
  });
  test("a sheet opened on an answer already begun shows its words and leaves the keyboard down, and My own answer raises it", async () => {
    onPhone(fixture());
    openAsk(/Cap per endpoint/);
    const raised = () => document.activeElement?.tagName === "TEXTAREA";
    fireEvent.click(sheet().getByRole("button", { name: "My own answer" }));
    const pressed = raised();
    fireEvent.change(sheet().getByRole("textbox"), {
      target: { value: "Per person" },
    });
    fireEvent.click(sheet().getByRole("button", { name: "Close" }));
    const focused = await focusAskedWhile(() => openAsk(/Cap per endpoint/));
    const restored = sheet().getByDisplayValue("Per person");
    expect([
      pressed,
      focused.filter(({ by }) => by?.startsWith("Your answer")),
      raised(),
    ]).toEqual([true, [], false]);
    fireEvent.click(sheet().getByRole("button", { name: "My own answer" }));
    expect(document.activeElement === restored).toBe(true);
  });

  test("a new reader on a ruled-out branch needs consent even after leaving and reopening the map", async () => {
    const data = fixture();
    const map = {
      name: "Access review",
      garden: TendyId.spelled("t-moss"),
      after: null,
    };
    const root = { ...data.asks[0]!, map };
    const peer = {
      ...data.asks[1]!,
      from: TendyId.spelled("t-quiet-heron"),
      map: {
        ...map,
        after: {
          ask: root.id,
          version: root.version,
          question: 1,
          option: "Per plan",
        },
      },
    };
    const { acts, moved } = onPhone({ ...data, asks: [root] });
    openAsk(/Access review/);
    fireEvent.click(sheet().getByRole("button", { name: "My own answer" }));
    fireEvent.change(sheet().getByRole("textbox"), {
      target: { value: "Keep it private" },
    });
    moved({ ...data, asks: [peer, root] });
    expect(sheet().getByText(/Rowan will now/)).toBeTruthy();
    fireEvent.click(sheet().getByRole("radio", { name: "Expanded" }));
    fireEvent.click(sheet().getByRole("button", { name: "Close" }));
    openAsk(/Access review/);
    expect(
      sheet()
        .getByRole("radio", { name: "Expanded" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    expect(sheet().getByDisplayValue("Keep it private")).toBeTruthy();
    fireEvent.keyDown(sheet().getByRole("textbox"), {
      key: "Enter",
      metaKey: true,
    });
    expect(answers(acts)).toHaveLength(0);
    fireEvent.click(sheet().getByRole("button", { name: "Confirm sharing" }));
    expect(answers(acts)).toHaveLength(0);
    await act(async () => {
      fireEvent.click(sheet().getByRole("button", { name: "Answer map" }));
    });
    expect(answers(acts)).toMatchObject([
      {
        replies: [
          { kind: "words", words: "Keep it private" },
          { kind: "skipped", words: "" },
        ],
      },
    ]);
  });

  test("a shared map has one entry on the phone, and a peer joining keeps a draft tied to its author", async () => {
    const data = fixture();
    const map = {
      name: "Dashboard access",
      garden: TendyId.spelled("t-moss"),
      after: null,
    };
    const first = { ...data.asks[0]!, map };
    const peer = {
      ...data.asks[1]!,
      from: TendyId.spelled("t-quiet-heron"),
      map,
    };
    const { acts, moved } = onPhone({ ...data, asks: [first] });
    openAsk(/Dashboard access/);
    fireEvent.click(sheet().getByRole("radio", { name: "Per plan" }));
    fireEvent.click(sheet().getByRole("button", { name: "Add a note" }));
    fireEvent.change(sheet().getByRole("textbox"), {
      target: { value: "For Linden only" },
    });
    moved({ ...data, asks: [peer, first] });
    expect(
      page().getAllByRole("button", { name: /Dashboard access/ }),
    ).toHaveLength(1);
    expect(
      sheet()
        .getByRole("button", { name: "Answer · 1 left" })
        .hasAttribute("disabled"),
    ).toBe(true);
    fireEvent.click(
      sheet().getByRole("button", { name: /Let Maple run bun install/ }),
    );
    fireEvent.click(sheet().getByRole("radio", { name: "Refuse" }));
    await act(async () => {
      fireEvent.click(sheet().getByRole("button", { name: "Answer map" }));
    });
    const ordered = [first, peer].sort((a, b) =>
      a.raisedAt.localeCompare(b.raisedAt),
    );
    expect(answers(acts)).toMatchObject([
      {
        together: ordered.map((one) => ({ ask: one.id, version: one.version })),
        replies: ordered.map((one) =>
          one === first
            ? { labels: ["Per plan"], words: "For Linden only" }
            : { labels: ["Refuse"], words: "" },
        ),
      },
    ]);
  });

  test("the phone previews a linked question and only asks it on its branch", async () => {
    const data = fixture();
    const { acts } = onPhone({
      ...data,
      asks: data.asks.map((ask) => {
        if (ask.id !== ASK_CAP) return ask;
        const root = questionsOf(ask)[0]!;
        return {
          ...ask,
          wants: withQuestions(ask.wants, [
            root,
            {
              ...root,
              question: "Which plan?",
              when: { question: 1, option: "Per plan" },
            },
          ]),
        };
      }),
    });
    openAsk(/^Linden/);
    expect(sheet().getByText("Which plan?")).toBeTruthy();
    const follow = () =>
      sheet().queryByRole("radiogroup", { name: "Which plan?" });
    expect(follow()).toBeNull();
    fireEvent.click(sheet().getByRole("radio", { name: "Per plan" }));
    expect(follow()).toBeTruthy();
    fireEvent.click(sheet().getByRole("button", { name: /Cap per endpoint/ }));
    fireEvent.click(
      sheet().getAllByRole("radio", { name: "Per endpoint" })[0]!,
    );
    expect(follow()).toBeNull();
    await act(async () => {
      fireEvent.click(sheet().getByRole("button", { name: "Answer Linden" }));
    });
    expect(answers(acts)).toEqual([
      {
        kind: "answer",
        ask: ASK_CAP,
        version: 2,
        replies: [
          { kind: "picked", labels: ["Per endpoint"], words: "" },
          { kind: "skipped", words: "" },
        ],
      },
    ]);
  });

  test("waiting questions come before the roster, with a live count, owner and whole question, and Tendies switches to the usual plots", () => {
    const { view } = onPhone(fixture());
    const shown = view.getByRole("radiogroup", { name: "Show" });
    expect(
      within(shown)
        .getAllByRole("radio")
        .map((one) => [one.textContent, one.getAttribute("aria-checked")]),
    ).toEqual([
      ["2 questions", "true"],
      ["Tendies 2", "false"],
    ]);
    expect(
      view
        .getAllByRole("button", { name: /^(Linden|Maple)/ })
        .map((one) => one.textContent),
    ).toEqual([
      expect.stringContaining("Cap per endpoint, or per plan?"),
      expect.stringContaining("Let Maple run bun install?"),
    ]);
    expect(view.queryAllByRole("article")).toEqual([]);
    fireEvent.click(within(shown).getByRole("radio", { name: "Tendies 2" }));
    expect(
      view
        .getAllByRole("article")
        .map((one) => within(one).getByRole("heading").textContent),
    ).toEqual(["Moss", "Fern"]);
  });

  test("a look is counted and worded apart from the questions, and shows as a look the person can open, not as a question row", () => {
    const data = fixture();
    const cap = data.asks.find((ask) => ask.id === ASK_CAP)!;
    const look = {
      ...cap,
      id: CallId.spelled("ask-look"),
      key: "ask-look",
      wants: {
        kind: "look" as const,
        what: "The refunds page with the new copy",
        at: { kind: "none" as const },
      },
    };
    const { view, acts } = onPhone({ ...data, asks: [...data.asks, look] });
    expect(
      within(view.getByRole("radiogroup", { name: "Show" }))
        .getAllByRole("radio")
        .map((one) => one.textContent),
    ).toEqual(["2 questions, 1 to look at", "Tendies 2"]);
    const list = view.getByRole("list", { name: "Needs you" });
    const shown = within(list).getByRole("article", {
      name: "Linden shows: The refunds page with the new copy",
    });
    expect(
      within(list)
        .getAllByRole("button", { name: /^(Linden|Maple)/ })
        .map((one) => one.textContent),
    ).toEqual([
      expect.stringContaining("Cap per endpoint, or per plan?"),
      expect.stringContaining("Let Maple run bun install?"),
    ]);
    fireEvent.click(within(shown).getByRole("button", { name: "Open Linden" }));
    expect([page().queryByRole("dialog"), acts.at(-1)]).toEqual([
      null,
      { kind: "ask", tendy: cap.from, ask: CallId.spelled("ask-look") },
    ]);
  });

  test("the count words the questions before the looks whichever came first", () => {
    const data = fixture();
    const cap = data.asks.find((ask) => ask.id === ASK_CAP)!;
    const look = {
      ...cap,
      id: CallId.spelled("ask-look"),
      key: "ask-look",
      raisedAt: "2020-01-01T00:00:00Z",
      wants: {
        kind: "look" as const,
        what: "The refunds page with the new copy",
        at: { kind: "none" as const },
      },
    };
    const { view } = onPhone({ ...data, asks: [look, ...data.asks] });
    expect(
      within(view.getByRole("radiogroup", { name: "Show" }))
        .getAllByRole("radio")
        .map((one) => one.textContent),
    ).toEqual(["2 questions, 1 to look at", "Tendies 2"]);
  });

  test("a call holding three questions counts as three questions beside one look", () => {
    const data = fixture();
    const cap = data.asks.find((ask) => ask.id === ASK_CAP)!;
    const [first] = questionsOf(cap);
    const three = {
      ...cap,
      wants: withQuestions(cap.wants, [
        first!,
        { ...first!, question: "Who reviews the cap?" },
        { ...first!, question: "When does the cap ship?" },
      ]),
    };
    const look = {
      ...cap,
      id: CallId.spelled("ask-look"),
      key: "ask-look",
      wants: {
        kind: "look" as const,
        what: "The refunds page with the new copy",
        at: { kind: "none" as const },
      },
    };
    const { view } = onPhone({ ...data, asks: [three, look] });
    expect(
      within(view.getByRole("radiogroup", { name: "Show" }))
        .getAllByRole("radio")
        .map((one) => one.textContent),
    ).toEqual(["3 questions, 1 to look at", "Tendies 2"]);
  });

  test("a call holding one question counts as one question", () => {
    const data = fixture();
    const { view } = onPhone({
      ...data,
      asks: data.asks.filter((ask) => ask.id === ASK_CAP),
    });
    expect(
      within(view.getByRole("radiogroup", { name: "Show" }))
        .getAllByRole("radio")
        .map((one) => one.textContent),
    ).toEqual(["1 question", "Tendies 2"]);
  });

  test("with only a look waiting, the count words it as a look", () => {
    const data = fixture();
    const cap = data.asks.find((ask) => ask.id === ASK_CAP)!;
    const { view } = onPhone({
      ...data,
      asks: [
        {
          ...cap,
          wants: {
            kind: "look" as const,
            what: "The refunds page with the new copy",
            at: { kind: "none" as const },
          },
        },
      ],
    });
    expect(
      within(view.getByRole("radiogroup", { name: "Show" }))
        .getAllByRole("radio")
        .map((one) => one.textContent),
    ).toEqual(["1 to look at", "Tendies 2"]);
  });

  test("with nothing waiting, or only inside a snoozed garden, the board is the roster as before", () => {
    const { view } = onPhone({
      ...fixture(),
      snoozes: [
        { garden: TendyId.spelled("t-moss"), until: "2026-11-12T09:00:00Z" },
      ],
    });
    expect(view.queryByRole("radiogroup", { name: "Show" })).toBeNull();
    expect(view.getAllByRole("article").length).toBe(2);
  });

  test("a question arriving or disappearing leaves the roster and its active reply in place", () => {
    const waiting = fixture();
    const quiet = { ...waiting, asks: [] };
    const { view, moved } = onPhone(quiet);
    fireEvent.click(view.getByRole("radio", { name: "Rows" }));
    fireEvent.click(view.getByRole("button", { name: "Message Moss" }));
    const reply = view.getByRole("textbox", { name: "Say to Moss" });
    fireEvent.change(reply, { target: { value: "Keep the first one" } });
    for (const data of [waiting, quiet]) {
      moved(data);
      expect(
        view.queryByRole("textbox", { name: "Say to Moss" }) === reply,
      ).toBe(true);
      expect(
        view.getByRole("radio", { name: "Rows" }).getAttribute("aria-checked"),
      ).toBe("true");
      expect((reply as HTMLInputElement).value).toBe("Keep the first one");
    }
  });

  test("on an iPad's canvas, a finger pans past the last question, and the board stays where it is let go", () => {
    const scroll = fakeScroll();
    scroll.wide = 411;
    scroll.tall = 600;
    scroll.extent = { width: 363, height: 1868 };
    const { view } = onPhone(
      fixture(),
      'root = Stack("stack", [Conversation("Talk", [Plots("Growing here", "cards")])])',
      scroll,
      TABLET,
    );
    const row = view.getByRole("button", { name: /^Linden/ });
    const finger = { pointerId: 1, pointerType: "touch", button: 0 };
    fireEvent.pointerDown(row, { ...finger, clientX: 140, clientY: 200 });
    fireEvent.pointerMove(row, { ...finger, clientX: 140, clientY: -9000 });
    fireEvent.pointerUp(row, { ...finger, clientX: 140, clientY: -9000 });
    expect(
      view.container.querySelector<HTMLElement>("[data-board-column]")!.style
        .transform,
    ).toBe(`translate(24px, ${24 - 9200}px) scale(1)`);
  });

  test("a removed question returns focus to the remaining list without reopening on a later update", () => {
    const data = fixture();
    const { moved } = onPhone(data);
    openAsk(/^Linden/);
    moved({ ...data, asks: data.asks.filter((one) => one.id !== ASK_CAP) });
    expect(page().queryByRole("dialog")).toBeNull();
    expect(
      document.activeElement === page().getByRole("button", { name: /^Maple/ }),
    ).toBe(true);
    moved(data);
    expect(page().queryByRole("dialog")).toBeNull();
  });

  test("returning to program checkboxes from a written answer sends the visible picks", async () => {
    const data = fixture();
    const { acts } = onPhone({
      ...data,
      asks: data.asks.map((ask) => ({
        ...ask,
        askedBy: "program",
        wants: withQuestions(
          ask.wants,
          questionsOf(ask).map((question) => ({
            ...question,
            several: true,
            ownWords: "shown",
          })),
        ),
      })),
    });
    openAsk(/^Linden/);
    fireEvent.click(sheet().getByRole("button", { name: "My own answer" }));
    fireEvent.change(sheet().getByRole("textbox"), {
      target: { value: "a different plan" },
    });
    fireEvent.click(sheet().getByRole("checkbox", { name: "Per plan" }));
    expect(sheet().queryByRole("textbox")).toBeNull();
    await act(async () => {
      fireEvent.click(sheet().getByRole("button", { name: "Answer Linden" }));
    });
    expect(answers(acts)).toEqual([
      {
        kind: "answer",
        ask: ASK_CAP,
        version: 2,
        replies: [{ kind: "picked", labels: ["Per plan"], words: "" }],
      },
    ]);
  });

  test("a second checked option keeps the first note visible and sends both choices", async () => {
    const data = fixture();
    const { acts } = onPhone({
      ...data,
      asks: data.asks.map((ask) => ({
        ...ask,
        wants: withQuestions(
          ask.wants,
          questionsOf(ask).map((question) => ({ ...question, several: true })),
        ),
      })),
    });
    openAsk(/^Linden/);
    fireEvent.click(sheet().getByRole("checkbox", { name: "Per plan" }));
    fireEvent.click(sheet().getByRole("button", { name: "Add a note" }));
    fireEvent.change(sheet().getByRole("textbox"), {
      target: { value: "monthly" },
    });
    fireEvent.click(sheet().getByRole("checkbox", { name: "Per endpoint" }));
    expect(
      sheet().getByRole("textbox", { name: "Your note on Per plan" }),
    ).toBeTruthy();
    fireEvent.change(sheet().getByRole("textbox"), {
      target: { value: "weekly" },
    });
    await act(async () => {
      fireEvent.click(sheet().getByRole("button", { name: "Answer Linden" }));
    });
    expect(answers(acts)).toEqual([
      {
        kind: "answer",
        ask: ASK_CAP,
        version: 2,
        replies: [
          {
            kind: "picked",
            labels: ["Per plan", "Per endpoint"],
            words: "weekly",
          },
        ],
      },
    ]);
  });

  test("choosing only marks a choice; a note comes on demand under it, and the explicit Answer sends both to the owner", async () => {
    const { acts } = onPhone(fixture());
    openAsk(/^Linden/);
    expect(sheet().getByRole("heading", { level: 2 }).textContent).toBe(
      "Cap per endpoint, or per plan?",
    );
    expect(
      sheet().getByText("One limit covers every call a plan makes."),
    ).toBeTruthy();
    fireEvent.click(sheet().getByRole("radio", { name: "Per plan" }));
    expect([
      answers(acts),
      sheet()
        .getByRole("radio", { name: "Per plan" })
        .getAttribute("aria-checked"),
      sheet().queryAllByRole("textbox"),
    ]).toEqual([[], "true", []]);
    fireEvent.click(sheet().getByRole("button", { name: "Add a note" }));
    expect(sheet().getAllByRole("textbox").length).toBe(1);
    fireEvent.change(
      sheet().getByRole("textbox", { name: "Your note on Per plan" }),
      { target: { value: "plans already price calls" } },
    );
    fireEvent.click(sheet().getByRole("button", { name: "Answer Linden" }));
    expect(answers(acts)).toEqual([
      {
        kind: "answer",
        ask: ASK_CAP,
        version: 2,
        replies: [
          {
            kind: "picked",
            labels: ["Per plan"],
            words: "plans already price calls",
          },
        ],
      },
    ]);
    await act(async () => frame());
  });

  test("Cmd+Enter in a note sends the answer as Answer would", async () => {
    const { acts } = onPhone(fixture());
    openAsk(/^Linden/);
    fireEvent.click(sheet().getByRole("radio", { name: "Per plan" }));
    fireEvent.click(sheet().getByRole("button", { name: "Add a note" }));
    const note = sheet().getByRole("textbox", {
      name: "Your note on Per plan",
    });
    fireEvent.change(note, { target: { value: "plans already price calls" } });
    fireEvent.keyDown(note, { key: "Enter", metaKey: true });
    expect(answers(acts)).toEqual([
      {
        kind: "answer",
        ask: ASK_CAP,
        version: 2,
        replies: [
          {
            kind: "picked",
            labels: ["Per plan"],
            words: "plans already price calls",
          },
        ],
      },
    ]);
    await act(async () => frame());
  });

  test("Answer waits for a choice, and Close returns to the list without sending", () => {
    const { acts } = onPhone(fixture());
    openAsk(/^Maple/);
    expect(
      sheet()
        .getByRole("button", { name: "Answer Maple" })
        .hasAttribute("disabled"),
    ).toBe(true);
    fireEvent.click(sheet().getByRole("button", { name: "Close" }));
    expect([page().queryByRole("dialog"), answers(acts)]).toEqual([null, []]);
  });

  test("a draft stays with its own question across switching, and is marked in the list", async () => {
    onPhone(fixture());
    openAsk(/^Linden/);
    fireEvent.click(sheet().getByRole("radio", { name: "Per plan" }));
    fireEvent.click(sheet().getByRole("button", { name: "Close" }));
    expect(
      page().getByRole("button", { name: /^Linden/ }).textContent,
    ).toContain("Draft Cap per endpoint");
    openAsk(/^Maple/);
    expect(
      sheet()
        .getAllByRole("radio")
        .map((one) => one.getAttribute("aria-checked")),
    ).toEqual(["false", "false"]);
    fireEvent.click(sheet().getByRole("button", { name: "Close" }));
    openAsk(/^Linden/);
    expect(
      sheet()
        .getByRole("radio", { name: "Per plan" })
        .getAttribute("aria-checked"),
    ).toBe("true");
    await act(async () => frame());
  });

  test("when the owner changes the question, a kept choice is not sent against the new version", async () => {
    const { acts, moved } = onPhone(fixture());
    openAsk(/^Linden/);
    fireEvent.click(sheet().getByRole("radio", { name: "Per plan" }));
    const data = fixture();
    moved({
      ...data,
      asks: data.asks.map((ask) =>
        ask.id === ASK_CAP ? { ...ask, version: 3 } : ask,
      ),
    });
    expect(
      sheet()
        .getByRole("button", { name: "Answer Linden" })
        .hasAttribute("disabled"),
    ).toBe(true);
    fireEvent.click(sheet().getByRole("radio", { name: "Per endpoint" }));
    fireEvent.click(sheet().getByRole("button", { name: "Answer Linden" }));
    expect(answers(acts)).toEqual([
      {
        kind: "answer",
        ask: ASK_CAP,
        version: 3,
        replies: [{ kind: "picked", labels: ["Per endpoint"], words: "" }],
      },
    ]);
    await act(async () => frame());
  });

  test("on a tablet the question opens in a screen-bounded layer outside the board, beside one selectable list, and Escape closes it and gives focus back", async () => {
    const { view } = onTablet(fixture());
    openAsk(/^Linden/);
    const layer = page().getByRole("dialog", { name: "Needs you" });
    const panel = () =>
      layer.querySelector<HTMLElement>("[data-question-panel]")!;
    expect([
      view.container.contains(layer),
      page().getAllByRole("list", { name: "Needs you" }).length,
      panel().querySelector("[data-answering]")?.getAttribute("data-answering"),
      within(layer)
        .getByRole("button", { name: /^Linden/ })
        .getAttribute("aria-current"),
    ]).toEqual([false, 1, "ask-cap", "true"]);
    expect(
      within(layer).getByRole("list", { name: "Needs you" }).parentElement
        ?.className,
    ).toContain("overflow-y-auto");
    expect(
      page().queryByText("Pick a choice or write your own answer first."),
    ).toBeNull();
    fireEvent.click(within(layer).getByRole("radio", { name: "Per plan" }));
    fireEvent.click(within(layer).getByRole("button", { name: /^Maple/ }));
    expect([
      panel().querySelector("[data-answering]")?.getAttribute("data-answering"),
      within(layer).getByRole("button", { name: /^Linden/ }).textContent,
    ]).toEqual(["ask-gate", expect.stringContaining("Draft Cap per endpoint")]);
    fireEvent.keyDown(within(panel()).getByRole("radio", { name: "Allow" }), {
      key: "Escape",
    });
    expect([
      page().queryByRole("dialog"),
      page().getAllByRole("list", { name: "Needs you" }).length,
      document.activeElement === view.getByRole("button", { name: /^Maple/ }),
    ]).toEqual([null, 1, true]);
    await act(async () => frame());
  });

  test("a tablet marks only current map answers as drafts, not a revision's old choice", () => {
    const data = fixture();
    const first = {
      ...data.asks[0]!,
      map: {
        name: "Access review",
        garden: TendyId.spelled("t-moss"),
        after: null,
      },
    };
    const gate = data.asks[1]!;
    const { moved } = onTablet({ ...data, asks: [first, gate] });
    openAsk(/Access review/);
    const layer = within(page().getByRole("dialog", { name: "Needs you" }));
    fireEvent.click(layer.getByRole("radio", { name: "Per plan" }));
    fireEvent.click(layer.getByRole("button", { name: /^Maple/ }));
    const draft = () =>
      layer
        .getByRole("button", { name: /Access review/ })
        .textContent?.includes("Draft");
    const before = draft();
    moved({ ...data, asks: [{ ...first, version: first.version + 1 }, gate] });
    expect([before, draft()]).toEqual([true, false]);
  });

  test("turning wide while a sheet is open moves the question into the side layer without waiting for new data, keeping the draft", async () => {
    const { turned } = onPhone(fixture());
    openAsk(/^Linden/);
    fireEvent.click(sheet().getByRole("radio", { name: "Per plan" }));
    turned(TABLET);
    const layer = within(page().getByRole("dialog", { name: "Needs you" }));
    expect([
      layer
        .getByRole("radio", { name: "Per plan" })
        .getAttribute("aria-checked"),
      page().getAllByRole("list", { name: "Needs you" }).length,
    ]).toEqual(["true", 1]);
  });

  test("what a program asks before its sign-in page is answered on its Tendy's board, as a sign-in card is, never in the phone's sheet", () => {
    const { acts } = onPhone({
      ...fixture(),
      asks: fixture().asks.map((ask) =>
        ask.id === ASK_CAP ? { ...ask, key: SIGN_IN_ASKS } : ask,
      ),
    });
    openAsk(/^Linden/);
    expect([page().queryByRole("dialog"), acts]).toEqual([
      null,
      [expect.objectContaining({ kind: "ask", ask: ASK_CAP })],
    ]);
  });

  test("on a tablet a row that answers elsewhere closes the layer before routing to its owner", async () => {
    const { acts } = onTablet({
      ...fixture(),
      asks: fixture().asks.map((ask) =>
        ask.id === ASK_GATE
          ? {
              ...ask,
              wants: {
                ...answersOf(ask.wants)!,
                kind: "secret" as const,
                signIn: null,
              },
            }
          : ask,
      ),
    });
    openAsk(/^Linden/);
    fireEvent.click(
      within(page().getByRole("dialog")).getByRole("button", {
        name: /^Maple/,
      }),
    );
    expect([
      page().queryByRole("dialog"),
      answers(acts),
      acts.length > 0,
    ]).toEqual([null, [], true]);
    await act(async () => frame());
  });

  test("on a tablet opening a look from the layer closes the layer before routing to its Tendy", async () => {
    const data = fixture();
    const cap = data.asks.find((ask) => ask.id === ASK_CAP)!;
    const look = {
      ...cap,
      id: CallId.spelled("ask-look"),
      key: "ask-look",
      wants: {
        kind: "look" as const,
        what: "The refunds page with the new copy",
        at: { kind: "none" as const },
      },
    };
    const { acts } = onTablet({ ...data, asks: [...data.asks, look] });
    openAsk(/^Linden/);
    const shown = within(page().getByRole("dialog")).getByRole("article", {
      name: "Linden shows: The refunds page with the new copy",
    });
    fireEvent.click(within(shown).getByRole("button", { name: "Open Linden" }));
    expect([page().queryByRole("dialog"), acts.at(-1)]).toEqual([
      null,
      { kind: "ask", tendy: cap.from, ask: CallId.spelled("ask-look") },
    ]);
    await act(async () => frame());
  });

  test("Clear still asks for its usual confirmation and then clears the question through its own act", async () => {
    const { acts } = onPhone(fixture());
    openAsk(/^Maple/);
    fireEvent.click(
      sheet().getByRole("button", { name: /^Clear without answering/ }),
    );
    expect(acts).toEqual([]);
    fireEvent.click(page().getAllByRole("button", { name: /Clear/ }).at(-1)!);
    expect([
      answers(acts),
      acts.some((one) => JSON.stringify(one).includes(ASK_GATE)),
    ]).toEqual([[], true]);
    await act(async () => frame());
  });

  test("a nested asker's row names its fresh parent garden, while a direct child skips the redundant home", () => {
    const data = fixture();
    const moss = TendyId.spelled("t-moss");
    const { view, moved } = onPhone(data);
    const linden = () => view.getByRole("button", { name: /^Linden/ });
    expect(linden().textContent).toContain("in Moss");
    expect(linden().textContent).toContain("Cap per endpoint, or per plan?");
    moved({
      ...data,
      tendies: data.tendies.map((one) =>
        one.id === moss ? { ...one, name: "Moss Bank" } : one,
      ),
    });
    expect(within(linden()).getByText("in Moss Bank")).toBeTruthy();
    expect(linden().textContent).not.toContain("in Moss ·");
    expect(linden().textContent).toContain("Cap per endpoint, or per plan?");
    const home = homeOf(data)!.id;
    moved({
      ...data,
      tendies: data.tendies.map((one) =>
        one.id === TendyId.spelled("t-tidal-wren")
          ? { ...one, parent: home }
          : one,
      ),
    });
    expect(linden().textContent).not.toMatch(/ in /);
    expect(linden().textContent).toContain("Cap per endpoint, or per plan?");
  });
});

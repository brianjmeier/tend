import type { ReactNode } from "react";
import { frame, openMenu } from "../../../../test-support/dom";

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
  questionsOf,
  withQuestions,
  CallId,
  TendyId,
} from "../../../../../../packages/protocol/src/index";
import { FIXTURE_NOW, fixture } from "../../../../../../packages/view/src/fake";
import { homeOf, type Data } from "../../../../../../packages/view/src/index";
import { phoneWordsFor } from "../../../../../../packages/view/src/phone-line";
import { manualClock } from "../../../../../../packages/world/src/fake";
import { relayReach } from "../../../kit/offered";
import {
  AnswerSheetHost,
  useAnswerSheet,
  useWide,
} from "../../../asks/answer-sheet";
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
import { fakeScroll } from "../../../../test-support/scroll";
import { fakeVisibility } from "../../../../test-support/visibility";

afterEach(cleanup);

const TEXT = 'root = Stack("stack", [Plots("Growing here", "cards")])';
const RELAY = relayReach({
  name: "iPhone",
  relay: "https://relay.test",
  words: phoneWordsFor("phone"),
  versions: { here: "0.0.1", computer: null },
  forget: async () => {},
});
const ASK_CAP = CallId.spelled("ask-cap");
const ASK_GATE = CallId.spelled("ask-gate");

type OnPhone = {
  readonly view: RenderResult;
  readonly acts: Pressed[];
  readonly moved: (next: Data) => void;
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
  const wide = useWide();
  return (
    <WindowGiven window={window}>
      <AnswerSheetHost
        sheet={sheet}
        data={data}
        now={FIXTURE_NOW}
        wide={wide}
        nextWaits={false}
        act={act}
      >
        {children}
      </AnswerSheetHost>
    </WindowGiven>
  );
}

const onPhone = (data: Data, text = TEXT, scroll = fakeScroll()): OnPhone => {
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
  const drawn = (shown: Data) => (
    <Sheeted window={window} data={shown} act={recorded.presses.send}>
      <Surface text={text} ports={portsOf(shown)} />
    </Sheeted>
  );
  const view = render(drawn(data));
  return {
    view,
    acts: recorded.seen,
    moved: (next) => view.rerender(drawn(next)),
  };
};

const page = () => within(document.body);

const answers = (acts: readonly Pressed[]): readonly Pressed[] =>
  acts.filter((one) => "kind" in one && one.kind === "answer");

const openAsk = (name: RegExp) =>
  fireEvent.click(page().getByRole("button", { name }));

const sheet = () => within(page().getByRole("dialog"));

describe("questions first on the phone's garden board", () => {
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
    ).toEqual(["2 questions · 1 to look at", "Tendies 2"]);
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
    ).toEqual(["2 questions · 1 to look at", "Tendies 2"]);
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
    ).toEqual(["3 questions · 1 to look at", "Tendies 2"]);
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

  test("under a drawing on the canvas, a finger pans to the foot of the questions", () => {
    const scroll = fakeScroll();
    scroll.wide = 411;
    scroll.tall = 600;
    scroll.extent = { width: 363, height: 1868 };
    scroll.boxOf = (element) => {
      if (element.hasAttribute("data-kit-card"))
        return { x: 0, y: 0, width: 363, height: 300 };
      if (element.hasAttribute("data-questions-first"))
        return { x: 0, y: 360, width: 363, height: 1508 };
      return { x: 0, y: 0, width: 0, height: 0 };
    };
    const { view } = onPhone(
      fixture(),
      'root = Stack("stack", [Conversation("Talk", [Card([Title("What needs you")]), Plots("Growing here", "cards")])])',
      scroll,
    );
    const row = view.getByRole("button", { name: /^Linden/ });
    const finger = { pointerId: 1, pointerType: "touch", button: 0 };
    fireEvent.pointerDown(row, { ...finger, clientX: 140, clientY: 200 });
    fireEvent.pointerMove(row, { ...finger, clientX: 140, clientY: -9000 });
    const [, y, scale] = view.container
      .querySelector<HTMLElement>("[data-board-column]")!
      .style.transform.match(/-?[\d.]+/g)!
      .map(Number);
    expect(y).toBeCloseTo(48 - 1868 * scale!, 3);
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
    ).toContain("Draft · Cap per endpoint");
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
    document.documentElement.setAttribute("data-tablet", "");
    try {
      const { view } = onPhone(fixture());
      openAsk(/^Linden/);
      const layer = page().getByRole("dialog", { name: "Needs you" });
      const panel = () =>
        layer.querySelector<HTMLElement>("[data-question-panel]")!;
      expect([
        view.container.contains(layer),
        page().getAllByRole("list", { name: "Needs you" }).length,
        panel()
          .querySelector("[data-answering]")
          ?.getAttribute("data-answering"),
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
        panel()
          .querySelector("[data-answering]")
          ?.getAttribute("data-answering"),
        within(layer).getByRole("button", { name: /^Linden/ }).textContent,
      ]).toEqual([
        "ask-gate",
        expect.stringContaining("Draft · Cap per endpoint"),
      ]);
      fireEvent.keyDown(within(panel()).getByRole("radio", { name: "Allow" }), {
        key: "Escape",
      });
      expect([
        page().queryByRole("dialog"),
        page().getAllByRole("list", { name: "Needs you" }).length,
        document.activeElement === view.getByRole("button", { name: /^Maple/ }),
      ]).toEqual([null, 1, true]);
    } finally {
      await act(async () =>
        document.documentElement.removeAttribute("data-tablet"),
      );
    }
    await act(async () => frame());
  });

  test("turning wide while a sheet is open moves the question into the side layer without waiting for new data, keeping the draft", async () => {
    onPhone(fixture());
    openAsk(/^Linden/);
    fireEvent.click(sheet().getByRole("radio", { name: "Per plan" }));
    try {
      await act(async () =>
        document.documentElement.setAttribute("data-tablet", ""),
      );
      const layer = within(page().getByRole("dialog", { name: "Needs you" }));
      expect([
        layer
          .getByRole("radio", { name: "Per plan" })
          .getAttribute("aria-checked"),
        page().getAllByRole("list", { name: "Needs you" }).length,
      ]).toEqual(["true", 1]);
    } finally {
      await act(async () =>
        document.documentElement.removeAttribute("data-tablet"),
      );
    }
  });

  test("on a tablet a row that answers elsewhere closes the layer before routing to its owner", async () => {
    document.documentElement.setAttribute("data-tablet", "");
    try {
      const { acts } = onPhone({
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
    } finally {
      await act(async () =>
        document.documentElement.removeAttribute("data-tablet"),
      );
    }
    await act(async () => frame());
  });

  test("on a tablet opening a look from the layer closes the layer before routing to its Tendy", async () => {
    document.documentElement.setAttribute("data-tablet", "");
    try {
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
      const { acts } = onPhone({ ...data, asks: [...data.asks, look] });
      openAsk(/^Linden/);
      const shown = within(page().getByRole("dialog")).getByRole("article", {
        name: "Linden shows: The refunds page with the new copy",
      });
      fireEvent.click(
        within(shown).getByRole("button", { name: "Open Linden" }),
      );
      expect([page().queryByRole("dialog"), acts.at(-1)]).toEqual([
        null,
        { kind: "ask", tendy: cap.from, ask: CallId.spelled("ask-look") },
      ]);
    } finally {
      await act(async () =>
        document.documentElement.removeAttribute("data-tablet"),
      );
    }
    await act(async () => frame());
  });

  test("choosing Skip in More puts aside my own answer until I explicitly submit", async () => {
    const { acts } = onPhone(fixture());
    openAsk(/^Linden/);
    fireEvent.click(sheet().getByRole("button", { name: "My own answer" }));
    fireEvent.change(sheet().getByRole("textbox"), {
      target: { value: "Only at night" },
    });
    openMenu(sheet().getByRole("button", { name: "More for Linden" }));
    await act(async () => frame());
    fireEvent.click(sheet().getByRole("menuitem", { name: "Skip question" }));
    expect(answers(acts)).toEqual([]);
    expect(sheet().queryByRole("textbox")).toBeNull();
    await act(async () => {
      fireEvent.click(
        sheet().getByRole("button", { name: "Skip question for Linden" }),
      );
    });
    expect(answers(acts)).toEqual([
      {
        kind: "answer",
        ask: ASK_CAP,
        version: 2,
        replies: [{ kind: "skipped", words: "" }],
      },
    ]);
    await act(async () => frame());
  });

  test("Clear still asks for its usual confirmation and then clears the question through its own act", async () => {
    const { acts } = onPhone(fixture());
    openAsk(/^Maple/);
    openMenu(sheet().getByRole("button", { name: "More for Maple" }));
    await act(async () => frame());
    fireEvent.click(
      sheet().getByRole("menuitem", { name: /Clear without answering/ }),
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

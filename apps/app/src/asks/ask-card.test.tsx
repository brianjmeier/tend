import { ringOf } from "../../test-support/dom";
import { wordsGiven } from "../../test-support/words";

import type { ReactElement } from "react";
import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render as renderBare,
  waitFor,
  within,
} from "@testing-library/react";

import {
  isKept,
  questionsOf,
  withQuestions,
  CallId,
  PageId,
  RegionId,
  TendyId,
} from "../../../../packages/protocol/src/index";
import { askViewOf, tendyAsks } from "../../../../packages/view/src/asks";
import { FIXTURE_NOW, fixture } from "../../../../packages/view/src/fake";
import type { Act, AskView } from "../../../../packages/view/src/index";
import { draftsOf, KeptDrafts } from "./answering";
import { AskCard } from "./ask-card";
import { fakeStored, storedOn } from "../stored/fake";
import { TimersContext } from "../kit/timers";
import { manualClock } from "../../../../packages/world/src/fake";

const opened: string[] = [];

const render = (card: ReactElement) =>
  renderBare(card, { wrapper: wordsGiven(opened) });

afterEach(() => {
  cleanup();
  opened.length = 0;
});

const WREN = TendyId.spelled("t-tidal-wren");
const CAP = CallId.spelled("ask-cap");

const CARD: AskView = {
  key: CAP,
  ask: CAP,
  who: {
    id: WREN,
    name: "Linden",
    role: "Fixer",
    palette: "role-2",
    garden: "Moss",
  },
  at: "41m",
  version: 3,
  holdsUp: "the rate limiter and the plans page",
  changed:
    "Changed 10m ago: a cap per user was measured too costly, so a cap per plan replaces it",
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
      options: [
        { key: "A", label: "Per endpoint", consequence: "", lean: false },
        { key: "B", label: "Per plan", consequence: "", lean: true },
      ],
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
  open: { kind: "ask", tendy: WREN, ask: CAP },
  argument: null,
  waitsFor: null,
  wentAheadOn: null,
};

test("an ask card says what waiting on it holds up and what changed in it last, and a pick answers the version it shows", () => {
  const acts: Act[] = [];
  const view = render(
    <AskCard
      ask={CARD}
      onAct={(act) => void acts.push(act)}
      opens={false}
      rows={null}
    />,
  );
  expect(
    view.getByText("Holds up: the rate limiter and the plans page."),
  ).toBeTruthy();
  expect(
    view.getByText(
      "Changed 10m ago: a cap per user was measured too costly, so a cap per plan replaces it.",
    ),
  ).toBeTruthy();
  fireEvent.click(view.getByRole("radio", { name: /Per plan/ }));
  expect(acts).toEqual([
    {
      kind: "answer",
      ask: CAP,
      version: 3,
      replies: [{ kind: "picked", labels: ["Per plan"], words: "" }],
    },
  ]);
});

const asked = (name: string): AskView["questions"][number] => ({
  ...CARD.questions[0]!,
  key: name,
  words: `Delete ${name} for good?`,
  options: [
    { key: "A", label: "Delete", consequence: "", lean: false },
    { key: "B", label: "Keep", consequence: "", lean: false },
  ],
});

const ENDED: AskView = {
  ...CARD,
  questions: [asked("Clover"), asked("Sorrel")],
  forAll: [
    { label: "Delete", word: "Delete all 2", says: "All 2." },
    { label: "Keep", word: "Keep all 2", says: "All 2." },
  ],
  sendsOnPick: false,
  raisedBy: "tend",
};

const answeredAll = (label: string): Act => ({
  kind: "answer",
  ask: CAP,
  version: 3,
  replies: [
    { kind: "picked", labels: [label], words: "" },
    { kind: "picked", labels: [label], words: "" },
  ],
});

const drawnCard = (ask: AskView) => {
  const acts: Act[] = [];
  const view = render(
    <AskCard
      ask={ask}
      onAct={(act) => void acts.push(act)}
      opens={false}
      rows={null}
    />,
  );
  return { acts, view };
};

test("Delete all answers every question on the card with Delete, whatever was picked, and sends it once", async () => {
  const { acts, view } = drawnCard(ENDED);
  fireEvent.click(view.getAllByRole("radio", { name: "Keep" })[0]!);
  expect(acts).toEqual([]);
  const all = view.getByRole("button", { name: "Delete all 2" });
  await act(async () => {
    fireEvent.click(all);
    fireEvent.click(all);
  });
  expect(acts).toEqual([answeredAll("Delete")]);
});

test("Shift+D and Shift+K on the card or one of its options press Delete all and Keep all, once, and each press shows its key", async () => {
  for (const [key, label] of [
    ["D", "Delete"],
    ["K", "Keep"],
  ] as const)
    for (const from of ["card", "option"]) {
      const { acts, view } = drawnCard(ENDED);
      const option = view.getAllByRole("radio", { name: "Keep" })[1]!;
      const target =
        from === "option" ? option : option.closest<HTMLElement>("[data-ask]")!;
      const keys = view
        .getAllByRole("button", { name: / all 2$/ })
        .map((one) => one.getAttribute("aria-keyshortcuts"));
      await act(async () => {
        fireEvent.keyDown(target, { key, shiftKey: true, repeat: true });
        fireEvent.keyDown(target, { key: key.toLowerCase() });
      });
      const before = [...acts];
      await act(async () => {
        fireEvent.keyDown(target, { key, shiftKey: true });
        fireEvent.keyDown(target, { key, shiftKey: true });
      });
      expect([from, keys, before, acts]).toEqual([
        from,
        ["Shift+D", "Shift+K"],
        [],
        [answeredAll(label)],
      ]);
      cleanup();
    }
});

test("Shift+D and Shift+K send nothing on a card without those presses, and nothing while the card waits for its link", async () => {
  for (const ask of [
    { ...ENDED, forAll: [] },
    { ...ENDED, waitsFor: "devbox" },
  ]) {
    const { acts, view } = drawnCard(ask);
    const card = view
      .getAllByRole("radio", { name: "Keep" })[0]!
      .closest("[data-ask]")!;
    await act(async () => {
      fireEvent.keyDown(card, { key: "D", shiftKey: true });
      fireEvent.keyDown(card, { key: "K", shiftKey: true });
    });
    expect(acts).toEqual([]);
    cleanup();
  }
});

test("an address in a card's words opens outside and answers nothing", () => {
  const acts: Act[] = [];
  const view = render(
    <AskCard
      ask={{ ...CARD, why: "The demo is at https://shop.example/demo." }}
      onAct={(act) => void acts.push(act)}
      opens={false}
      rows={null}
    />,
  );
  fireEvent.click(
    view.getByRole("link", { name: "https://shop.example/demo" }),
  );
  expect([opened, acts]).toEqual([["https://shop.example/demo"], []]);
});

test("every option of a Tendy's question has its own words field, words typed under one turn its pill to send, and a pick sends the words written under that option", () => {
  const acts: Act[] = [];
  const eachOption: AskView = {
    ...CARD,
    questions: CARD.questions.map((one) => ({
      ...one,
      ownWords: "each option",
    })),
  };
  const view = render(
    <AskCard
      ask={eachOption}
      onAct={(act) => void acts.push(act)}
      opens={false}
      rows={null}
    />,
  );
  const glyphs = () =>
    ["Per endpoint", "Per plan"].map((label) =>
      view
        .getByRole("radio", { name: new RegExp(label) })
        .querySelector("[data-glyph]")
        ?.getAttribute("data-glyph"),
    );
  expect(
    view.getAllByRole("textbox").map((one) => one.getAttribute("aria-label")),
  ).toEqual(["Your words on Per endpoint", "Your words on Per plan"]);
  expect(
    view
      .getAllByRole("textbox")
      .every((box) => box.closest("[data-question]") !== null),
  ).toBe(true);
  expect(glyphs()).toEqual(["circle", "circle"]);
  fireEvent.change(
    view.getByRole("textbox", { name: "Your words on Per plan" }),
    { target: { value: "and the free plan gets half" } },
  );
  expect(glyphs()).toEqual(["circle", "send"]);
  fireEvent.click(view.getByRole("radio", { name: /Per plan/ }));
  expect(acts).toEqual([
    {
      kind: "answer",
      ask: CAP,
      version: 3,
      replies: [
        {
          kind: "picked",
          labels: ["Per plan"],
          words: "and the free plan gets half",
        },
      ],
    },
  ]);
});

test("a Tendy's own Skip option and leaving a question out send distinct replies", async () => {
  const question = {
    ...CARD.questions[0]!,
    asides: "offered" as const,
    options: [
      { ...CARD.questions[0]!.options[0]!, label: "Add" },
      { ...CARD.questions[0]!.options[1]!, label: "Skip" },
    ],
  };
  const acts: Act[] = [];
  const view = render(
    <AskCard
      ask={{
        ...CARD,
        forAll: [],
        sendsOnPick: false,
        questions: [question, { ...question, key: "second" }],
      }}
      onAct={(act) => void acts.push(act)}
      opens={false}
      rows={null}
    />,
  );
  const option = view.getAllByRole("radio", { name: "Skip" })[0]!;
  const out = view.getAllByRole("radio", { name: "Leave this one out" })[1]!;
  expect(
    [option, out].map((button) => button.getAttribute("aria-keyshortcuts")),
  ).toEqual(["B", null]);
  fireEvent.click(option);
  fireEvent.click(out);
  expect(acts).toEqual([]);
  await act(
    async () =>
      void fireEvent.click(view.getByRole("button", { name: "Send answer" })),
  );
  expect(acts).toEqual([
    {
      kind: "answer",
      ask: CAP,
      version: 3,
      replies: [
        { kind: "picked", labels: ["Skip"], words: "" },
        { kind: "skipped", words: "" },
      ],
    },
  ]);
});

test("a card of a Tendy's question offers My own answer, sent with Enter once it has words", () => {
  const offered: AskView = {
    ...CARD,
    questions: CARD.questions.map((one) => ({
      ...one,
      ownWords: "each option",
      asides: "offered",
    })),
  };
  const acts: Act[] = [];
  const view = render(
    <AskCard
      ask={offered}
      onAct={(act) => void acts.push(act)}
      opens={false}
      rows={null}
    />,
  );
  fireEvent.click(view.getByRole("radio", { name: "My own answer" }));
  const field = view.getByPlaceholderText("Your answer");
  fireEvent.keyDown(field, { key: "Enter" });
  expect(acts).toEqual([]);
  fireEvent.change(field, { target: { value: "Per plan, after launch" } });
  fireEvent.keyDown(field, { key: "Enter" });
  expect(acts).toEqual([
    {
      kind: "answer",
      ask: CAP,
      version: 3,
      replies: [{ kind: "words", words: "Per plan, after launch" }],
    },
  ]);
});

const TWO_QUESTIONS: AskView = {
  ...CARD,
  forAll: [],
  sendsOnPick: false,
  questions: [
    { ...CARD.questions[0]!, ownWords: "each option" },
    {
      key: "cap-1",
      words: "Who reviews it?",
      options: [
        { key: "A", label: "Fern", consequence: "", lean: false },
        { key: "B", label: "Moss", consequence: "", lean: true },
      ],
      several: false,
      ownWords: "each option",
      asides: "none",
      settings: null,
    },
  ],
};

const BOTH_ANSWERED: Act = {
  kind: "answer",
  ask: CAP,
  version: 3,
  replies: [
    { kind: "picked", labels: ["Per endpoint"], words: "" },
    { kind: "picked", labels: ["Moss"], words: "after lunch" },
  ],
};

test("compact and expanded paths keep the editor and notes, preview blocked choices, and require review on return", async () => {
  const acts: Act[] = [];
  const [first, second] = TWO_QUESTIONS.questions;
  const ask = {
    ...TWO_QUESTIONS,
    questions: [
      first!,
      { ...second!, when: { question: 1, option: "Per plan" } },
      {
        ...second!,
        key: "follow",
        words: "Which team?",
        topic: "Team",
        when: { question: 2, option: "Moss" },
        options: [
          {
            key: "A",
            label: "Platform",
            consequence: "Platform gets the report.",
            lean: false,
          },
        ],
      },
    ],
  };
  const view = render(
    <AskCard
      ask={ask}
      onAct={(one) => void acts.push(one)}
      opens={false}
      rows={null}
    />,
  );
  const paths = view.getByRole("group", { name: "Decision paths" });
  const nodes = () => paths.querySelectorAll("button[data-map-node]");
  const radio = (name: string) => view.getByRole("radio", { name });
  const editRoot = () =>
    fireEvent.click(
      within(paths).getByRole("button", { name: /Cap per endpoint/ }),
    );
  expect(radio("Compact").getAttribute("aria-checked")).toBe("true");
  expect(nodes()).toHaveLength(2);
  expect(paths.className).not.toContain("overflow-auto");
  expect(paths.className).not.toContain("overscroll-contain");
  const explore = within(paths).getByRole("button", { name: /Who reviews it/ });
  explore.focus();
  fireEvent.click(explore);
  const preview = view.getByRole("dialog", { name: "Branch preview" });
  expect(preview.textContent).toContain("Which team?");
  expect(preview.textContent).toContain("Platform gets the report.");
  expect(within(preview).queryAllByRole("radio")).toHaveLength(0);
  fireEvent.keyDown(within(preview).getByRole("button", { name: "Done" }), {
    key: "Escape",
  });
  expect(document.activeElement === explore).toBe(true);
  fireEvent.click(radio("Expanded"));
  expect(nodes()).toHaveLength(3);
  fireEvent.click(radio("Per plan"));
  fireEvent.click(radio("Moss"));
  fireEvent.change(
    view.getByRole("textbox", { name: "Your words on Platform" }),
    { target: { value: "After lunch" } },
  );
  fireEvent.click(radio("Compact"));
  expect(nodes()).toHaveLength(3);
  expect(view.getByDisplayValue("After lunch")).toBeTruthy();
  editRoot();
  fireEvent.click(radio("Per endpoint"));
  expect(nodes()).toHaveLength(2);
  fireEvent.click(radio("Expanded"));
  expect(nodes()).toHaveLength(3);
  fireEvent.click(within(paths).getByRole("button", { name: /Which team/ }));
  const reason = view.getByRole("dialog", { name: "Branch preview" });
  expect(reason.textContent).toContain("Per endpoint");
  expect(reason.textContent).not.toContain("After lunch");
  fireEvent.click(within(reason).getByRole("button", { name: "Done" }));
  fireEvent.click(radio("Per plan"));
  expect(view.getByText(/active again/)).toBeTruthy();
  fireEvent.keyDown(radio("Moss"), { key: "Enter" });
  expect(acts).toEqual([]);
  fireEvent.click(view.getByRole("button", { name: "Keep answer" }));
  expect(view.getByDisplayValue("After lunch")).toBeTruthy();
  fireEvent.click(view.getByRole("button", { name: "Keep answer" }));
  expect(acts).toEqual([]);
  await act(async () => {
    fireEvent.click(view.getByRole("button", { name: "Send answer" }));
  });
  expect(acts).toMatchObject([
    {
      kind: "answer",
      replies: [
        { labels: ["Per plan"] },
        { labels: ["Moss"] },
        { labels: ["Platform"], words: "After lunch" },
      ],
    },
  ]);
});

test("letter keys follow the newly opened branch even with a gap in question numbers", () => {
  const acts: Act[] = [];
  const follow = TWO_QUESTIONS.questions[1]!;
  const ask = {
    ...TWO_QUESTIONS,
    questions: [
      TWO_QUESTIONS.questions[0]!,
      { ...follow, when: { question: 1, option: "Per plan" } },
      {
        ...follow,
        key: "cap-2",
        words: "Who checks the endpoint?",
        when: { question: 1, option: "Per endpoint" },
      },
    ],
  };
  const view = render(
    <AskCard
      ask={ask}
      onAct={(act) => void acts.push(act)}
      opens={false}
      rows={null}
    />,
  );
  expect(
    view.getByRole("button", { name: "Send answer · 1 left" }),
  ).toBeTruthy();
  const first = view.getByRole("radio", { name: "Per endpoint" });
  first.focus();
  fireEvent.keyDown(first, { key: "a" });
  expect(
    document.activeElement === view.getByRole("radio", { name: "Fern" }),
  ).toBe(true);
  fireEvent.keyDown(document.activeElement!, { key: "b" });
  fireEvent.keyDown(document.activeElement!, { key: "Enter" });
  expect(acts).toEqual([
    {
      kind: "answer",
      ask: CAP,
      version: 3,
      replies: [
        { kind: "picked", labels: ["Per endpoint"], words: "" },
        { kind: "skipped", words: "" },
        { kind: "picked", labels: ["Moss"], words: "" },
      ],
    },
  ]);
});

test("showing and clearing the save notice keeps focus in the option note", async () => {
  const failed = Promise.withResolvers<string | null>();
  const saved = Promise.withResolvers<string | null>();
  const writes = [failed, saved];
  const drafts = draftsOf(
    storedOn({ ...fakeStored(), write: () => writes.shift()!.promise }),
  );
  const view = render(
    <KeptDrafts.Provider value={drafts}>
      <AskCard
        ask={{ ...TWO_QUESTIONS, keepsPicks: true }}
        onAct={() => {}}
        opens={false}
        rows={null}
      />
    </KeptDrafts.Provider>,
  );
  const note = () => view.getByRole("textbox", { name: "Your words on Moss" });
  fireEvent.click(view.getByRole("radio", { name: /Moss/ }));
  note().focus();
  fireEvent.change(note(), { target: { value: "after lunch" } });
  await act(async () => failed.resolve("offline"));
  const warned = view.queryByText(/only on this screen/) !== null;
  const kept = document.activeElement === note();
  fireEvent.click(view.getByRole("radio", { name: /Per plan/ }));
  note().focus();
  await act(async () => saved.resolve(null));
  expect([
    warned,
    kept,
    view.queryByText(/only on this screen/),
    document.activeElement === note(),
  ]).toEqual([true, true, null, true]);
});

test("on a card of several questions, words written under an option pick it, and a final Enter sends the whole card", () => {
  const acts: Act[] = [];
  const view = render(
    <AskCard
      ask={TWO_QUESTIONS}
      onAct={(act) => void acts.push(act)}
      opens={false}
      rows={null}
    />,
  );
  fireEvent.click(view.getByRole("radio", { name: /Per endpoint/ }));
  fireEvent.change(view.getByRole("textbox", { name: "Your words on Moss" }), {
    target: { value: "after lunch" },
  });
  fireEvent.keyDown(view.getByRole("textbox", { name: "Your words on Moss" }), {
    key: "Enter",
  });
  expect(acts).toEqual([]);
  fireEvent.keyDown(document.activeElement!, { key: "Enter" });
  expect(acts).toEqual([BOTH_ANSWERED]);
});

test.each([
  ["Cmd", { metaKey: true }],
  ["Ctrl", { ctrlKey: true }],
])(
  "%s+Enter while writing sends a card of several questions at once",
  (_, chord) => {
    const acts: Act[] = [];
    const view = render(
      <AskCard
        ask={TWO_QUESTIONS}
        onAct={(act) => void acts.push(act)}
        opens={false}
        rows={null}
      />,
    );
    fireEvent.click(view.getByRole("radio", { name: /Per endpoint/ }));
    const words = view.getByRole("textbox", { name: "Your words on Moss" });
    fireEvent.change(words, { target: { value: "after lunch" } });
    fireEvent.keyDown(words, { key: "Enter", ...chord });
    expect(acts).toEqual([BOTH_ANSWERED]);
  },
);

test("Cmd+Enter before every question is answered sends nothing and picks nothing", () => {
  const acts: Act[] = [];
  const view = render(
    <AskCard
      ask={TWO_QUESTIONS}
      onAct={(act) => void acts.push(act)}
      opens={false}
      rows={null}
    />,
  );
  const words = view.getByRole("textbox", { name: "Your words on Moss" });
  fireEvent.change(words, { target: { value: "after lunch" } });
  fireEvent.keyDown(words, { key: "Enter", metaKey: true });
  const fern = view.getByRole("radio", { name: /Fern/ });
  fireEvent.keyDown(fern, { key: "Enter", metaKey: true });
  expect([acts, fern.getAttribute("aria-checked")]).toEqual([[], "false"]);
});

test("the words field takes lines: Shift+Enter writes a new line and sends nothing, and the field rests at one row", () => {
  const acts: Act[] = [];
  const two: AskView = {
    ...CARD,
    forAll: [],
    sendsOnPick: false,
    questions: CARD.questions.map((one) => ({
      ...one,
      ownWords: "each option",
    })),
  };
  const view = render(
    <AskCard
      ask={two}
      onAct={(act) => void acts.push(act)}
      opens={false}
      rows={null}
    />,
  );
  const field = view.getByRole("textbox", { name: "Your words on Per plan" });
  fireEvent.change(field, {
    target: { value: "half for free\nand double for teams" },
  });
  fireEvent.keyDown(field, { key: "Enter", shiftKey: true });
  expect([
    field.tagName,
    field.getAttribute("rows"),
    (field as HTMLTextAreaElement).value,
    acts,
  ]).toEqual(["TEXTAREA", "1", "half for free\nand double for teams", []]);
});

test("a program's question on a card says nothing of what it holds up or of a change", () => {
  const view = render(
    <AskCard
      ask={{ ...CARD, holdsUp: null, changed: null }}
      onAct={() => {}}
      opens={false}
      rows={null}
    />,
  );
  expect([
    view.queryByText(/^Holds up/),
    view.queryByText(/^Changed /),
  ]).toEqual([null, null]);
});

test("an ask past its time says on its card how far past it is", () => {
  const view = render(
    <AskCard
      ask={{ ...CARD, overdue: "Past its time by 12m, and still waiting" }}
      onAct={() => {}}
      opens={false}
      rows={null}
    />,
  );
  expect(
    view.getByText("Past its time by 12m, and still waiting."),
  ).toBeTruthy();
});

test("a card whose question changed starts its picks over and keeps the words being typed", () => {
  const several: AskView = {
    ...CARD,
    forAll: [],
    sendsOnPick: false,
    questions: CARD.questions.map((one) => ({
      ...one,
      several: true,
      ownWords: "shown",
    })),
  };
  const view = render(
    <AskCard ask={several} onAct={() => {}} opens={false} rows={null} />,
  );
  fireEvent.click(view.getByRole("checkbox", { name: /Per endpoint/ }));
  fireEvent.change(view.getByRole("textbox"), {
    target: { value: "per endpoint, but only for writes" },
  });
  expect(
    view
      .getByRole("checkbox", { name: /Per endpoint/ })
      .getAttribute("aria-checked"),
  ).toBe("true");
  view.rerender(
    <AskCard
      ask={{ ...several, version: 4 }}
      onAct={() => {}}
      opens={false}
      rows={null}
    />,
  );
  expect([
    view
      .getByRole("checkbox", { name: /Per endpoint/ })
      .getAttribute("aria-checked"),
    (view.getByRole("textbox") as HTMLInputElement).value,
  ]).toEqual(["false", "per endpoint, but only for writes"]);
});

test("a card whose questions moved keeps the words under each option with its own question, and a question new at that place starts with none", () => {
  const deleting = (name: string) => ({
    key: `delete-${name}`,
    words: `Delete ${name} for good?`,
    options: [
      { key: "A", label: "Delete", consequence: "", lean: false },
      { key: "B", label: "Keep", consequence: "", lean: false },
    ],
    several: false,
    ownWords: "each option" as const,
    asides: "none" as const,
    settings: null,
  });
  const card: AskView = {
    ...CARD,
    forAll: [],
    sendsOnPick: false,
    questions: [deleting("Clover"), deleting("Sorrel")],
  };
  const view = render(
    <AskCard ask={card} onAct={() => {}} opens={false} rows={null} />,
  );
  const keepField = (at: number) =>
    within(
      view.container.querySelectorAll<HTMLElement>("[data-ask-question]")[at]!,
    ).getByRole("textbox", {
      name: "Your words on Keep",
    }) as HTMLTextAreaElement;
  fireEvent.change(keepField(0), { target: { value: "Clover is still read" } });
  fireEvent.change(keepField(1), { target: { value: "Sorrel is still read" } });
  view.rerender(
    <AskCard
      ask={{
        ...card,
        version: 4,
        questions: [deleting("Yarrow"), deleting("Clover")],
      }}
      onAct={() => {}}
      opens={false}
      rows={null}
    />,
  );
  expect([keepField(0).value, keepField(1).value]).toEqual([
    "",
    "Clover is still read",
  ]);
});

test("a card whose question was reworded in place keeps the words being typed and the words under each option", () => {
  const shown: AskView = {
    ...CARD,
    forAll: [],
    sendsOnPick: false,
    questions: CARD.questions.map((one) => ({ ...one, ownWords: "shown" })),
  };
  const view = render(
    <AskCard ask={shown} onAct={() => {}} opens={false} rows={null} />,
  );
  fireEvent.change(view.getByRole("textbox"), {
    target: { value: "only for writes" },
  });
  view.rerender(
    <AskCard
      ask={{
        ...shown,
        version: 4,
        questions: shown.questions.map((one) => ({
          ...one,
          words: `${one.words} (reworded)`,
        })),
      }}
      onAct={() => {}}
      opens={false}
      rows={null}
    />,
  );
  const typed = (view.getByRole("textbox") as HTMLInputElement).value;
  cleanup();
  const under: AskView = {
    ...CARD,
    forAll: [],
    sendsOnPick: false,
    questions: CARD.questions.map((one) => ({
      ...one,
      ownWords: "each option",
    })),
  };
  const other = render(
    <AskCard ask={under} onAct={() => {}} opens={false} rows={null} />,
  );
  fireEvent.change(
    other.getByRole("textbox", { name: "Your words on Per plan" }),
    { target: { value: "half for free" } },
  );
  other.rerender(
    <AskCard
      ask={{
        ...under,
        version: 4,
        questions: under.questions.map((one) => ({
          ...one,
          words: `${one.words} (reworded)`,
        })),
      }}
      onAct={() => {}}
      opens={false}
      rows={null}
    />,
  );
  expect([
    typed,
    (
      other.getByRole("textbox", {
        name: "Your words on Per plan",
      }) as HTMLTextAreaElement
    ).value,
  ]).toEqual(["only for writes", "half for free"]);
});

test("two questions worded alike each keep their own words when the card changes", () => {
  const deleting = {
    key: "delete",
    words: "Delete it for good?",
    options: [
      { key: "A", label: "Delete", consequence: "", lean: false },
      { key: "B", label: "Keep", consequence: "", lean: false },
    ],
    several: false,
    ownWords: "each option" as const,
    asides: "none" as const,
    settings: null,
  };
  const card: AskView = {
    ...CARD,
    forAll: [],
    sendsOnPick: false,
    questions: [deleting, { ...deleting, key: "delete-2" }],
  };
  const view = render(
    <AskCard ask={card} onAct={() => {}} opens={false} rows={null} />,
  );
  const keepField = (at: number) =>
    within(
      view.container.querySelectorAll<HTMLElement>("[data-ask-question]")[at]!,
    ).getByRole("textbox", {
      name: "Your words on Keep",
    }) as HTMLTextAreaElement;
  fireEvent.change(keepField(0), {
    target: { value: "the first is still read" },
  });
  fireEvent.change(keepField(1), {
    target: { value: "the second is still read" },
  });
  view.rerender(
    <AskCard
      ask={{ ...card, version: 4 }}
      onAct={() => {}}
      opens={false}
      rows={null}
    />,
  );
  expect([keepField(0).value, keepField(1).value]).toEqual([
    "the first is still read",
    "the second is still read",
  ]);
});

test("a card's field for a person's own words draws the app's one focus ring and nothing takes it off", () => {
  const view = render(
    <AskCard
      ask={{
        ...CARD,
        questions: CARD.questions.map((one) => ({ ...one, ownWords: "shown" })),
      }}
      onAct={() => {}}
      opens={false}
      rows={null}
    />,
  );
  expect(ringOf(view.getByRole("textbox"))).toEqual([[], false]);
});

test("an ask's title of one long unbroken run may break anywhere, so it wraps inside its card", () => {
  const title =
    "cap-per-endpoint-or-per-plan-for-the-rate-limiter-and-the-plans-page-and-the-refunds-queue";
  const view = render(
    <AskCard
      ask={{ ...CARD, title }}
      onAct={() => {}}
      opens={false}
      rows={null}
    />,
  );
  expect(view.getByText(title).className.split(" ")).toContain(
    "[overflow-wrap:anywhere]",
  );
});

test("a program's ask on a card names the Tendy that asks once on screen and once for a screen reader, before the question", () => {
  const data = fixture();
  const found = data.asks.filter(isKept).find((one) => one.id === CAP)!;
  const ask = {
    ...found,
    askedBy: "program" as const,
    context: "Quill asks",
    wants: withQuestions(
      found.wants,
      questionsOf(found).map((question) => ({
        ...question,
        options: question.options.map((option) => ({ ...option, lean: false })),
      })),
    ),
  };
  const view = render(
    <AskCard
      ask={askViewOf(
        data,
        data.tendies.find((one) => one.id === WREN)!,
        ask,
        FIXTURE_NOW,
      )}
      onAct={() => {}}
      opens={false}
      rows={null}
    />,
  );
  const card = view.container.querySelector("article")!;
  expect([
    card.getAttribute("aria-label"),
    card.textContent!.split("Linden").length - 1,
    card.textContent!.includes("Quill"),
  ]).toEqual(["Linden asks: Cap per endpoint, or per plan?", 1, false]);
});

const SHOWS_NOTES: AskView["argument"] = {
  show: { kind: "show", tendy: WREN, region: RegionId.spelled("canvas") },
  title: "Pond notes",
  page: { tendy: WREN, page: PageId.spelled("rounding-notes") },
};

test("an ask naming a page offers Show and the page's name with a glyph, reached by keyboard in the card's order, its tooltip saying where that brings the card, and the press shows the page; an ask naming none offers no such press", async () => {
  const acts: Act[] = [];
  const view = render(
    <TimersContext.Provider value={manualClock(0)}>
      <AskCard
        ask={{ ...CARD, argument: SHOWS_NOTES }}
        onAct={(act) => void acts.push(act)}
        opens={false}
        rows={null}
      />
    </TimersContext.Provider>,
  );
  const press = view.getByRole("button", { name: "Show Pond notes" });
  await act(async () => void fireEvent.focus(press));
  const tip = (await view.findByRole("tooltip")).textContent;
  fireEvent.click(press);
  const glyphs = press.querySelectorAll("svg").length;
  const reached = [press.tabIndex, (press as HTMLButtonElement).disabled];
  cleanup();
  const none = render(
    <AskCard ask={CARD} onAct={() => {}} opens={false} rows={null} />,
  ).queryByRole("button", { name: /^Show / });
  expect([tip, glyphs, reached, acts, none]).toEqual([
    "Bring Pond notes into view on Linden's canvas",
    1,
    [0, false],
    [SHOWS_NOTES!.show],
    null,
  ]);
});

test("a card offers Clear with a glyph and never a press clearing several, which sits with the list the cards are in", async () => {
  const data = fixture();
  const own = data.asks.find((one) => one.id === CAP)!;
  const safety = (id: string) => ({
    ...own,
    id: CallId.spelled(id),
    key: id,
    askedBy: "safety" as const,
  });
  const [first, second] = tendyAsks(
    { ...data, asks: [safety("ask-jam"), safety("ask-fig")] },
    WREN,
    FIXTURE_NOW,
  );
  const acts: Act[] = [];
  const view = render(
    <AskCard
      ask={first!}
      onAct={(act) => void acts.push(act)}
      opens={false}
      rows={null}
    />,
  );
  const clear = view.getByRole("button", {
    name: "Clear without answering: the call stays refused and Linden is not told",
  });
  fireEvent.click(clear);
  await waitFor(() =>
    expect(acts).toEqual([{ kind: "dismiss", ask: CallId.spelled("ask-jam") }]),
  );
  expect([
    first!.clearAll === null,
    second!.clearAll,
    view.queryByRole("button", { name: /Safety asks/ }),
    clear.querySelectorAll("svg").length,
  ]).toEqual([false, null, null, 1]);
});

test("Clear on a Tendy's own question states its whole message and asks first: Cancel sends nothing, and only the confirm clears it", async () => {
  const acts: Act[] = [];
  const view = render(
    <AskCard
      ask={CARD}
      onAct={(act) => void acts.push(act)}
      opens={false}
      rows={null}
    />,
  );
  const clear = view.getByRole("button", {
    name: "Clear without answering: Linden is told you cleared it",
  });
  fireEvent.click(clear);
  const asked = () =>
    within(view.getByRole("group", { name: "Clear Linden's question?" }));
  expect(
    asked().getByText(
      "It closes without an answer, and Linden is told you cleared it.",
    ),
  ).toBeTruthy();
  fireEvent.click(asked().getByRole("button", { name: "Cancel" }));
  expect(acts).toEqual([]);
  fireEvent.click(clear);
  fireEvent.click(asked().getByRole("button", { name: "Clear" }));
  await waitFor(() => expect(acts).toEqual([{ kind: "dismiss", ask: CAP }]));
  expect([clear.textContent, clear.getAttribute("title")]).toEqual([
    "Clear",
    "Clear without answering: Linden is told you cleared it",
  ]);
});

test("a question's lines after its first stand under the card's title as words on the card, not behind a tooltip", () => {
  const reasoned: AskView = {
    ...CARD,
    title: "Delete Clover for good?",
    questions: [
      {
        ...CARD.questions[0]!,
        words: "Delete Clover for good?\nIts branch was merged.",
      },
    ],
  };
  const view = render(
    <AskCard ask={reasoned} onAct={() => {}} opens={false} rows={null} />,
  );
  expect([
    view.getAllByText("Delete Clover for good?").length,
    view.getByText("Its branch was merged.").tagName,
  ]).toEqual([1, "P"]);
});

test("an ask distinguishes an unpicked choice, the current pick and the action that sends it", () => {
  const view = render(
    <AskCard
      ask={{ ...CARD, sendsOnPick: false }}
      onAct={() => {}}
      opens={false}
      rows={null}
    />,
  );
  const pick = view.getByRole("radio", { name: /Per plan/ });
  expect(pick.classList.contains("bg-control")).toBe(true);
  fireEvent.click(pick);
  expect(pick.getAttribute("aria-checked")).toBe("true");
  expect(pick.className.split(" ")).toEqual(
    expect.arrayContaining(["bg-accent-wash", "ring-accent", "touch:min-h-11"]),
  );
  expect(pick.classList.contains("bg-accent")).toBe(false);
});

test("in chat the option the asker leans to says so on screen and to a screen reader, as on the board", () => {
  const view = render(
    <AskCard ask={CARD} onAct={() => {}} opens={false} rows={null} />,
  );
  const group = within(
    view.getByRole("radiogroup", { name: "Cap per endpoint, or per plan?" }),
  );
  const leaned = group.getByRole("radio", { name: "Per plan" });
  expect([
    group.getAllByRole("radio").map((one) => one.getAttribute("aria-checked")),
    group.queryAllByRole("button").length,
  ]).toEqual([["false", "false"], 0]);
  expect([
    view.getAllByText("Linden would take this one.").length,
    leaned.getAttribute("aria-describedby") === null,
    group
      .getByRole("radio", { name: "Per endpoint" })
      .getAttribute("aria-describedby"),
  ]).toEqual([1, false, null]);
  expect(
    document.getElementById(leaned.getAttribute("aria-describedby")!)!
      .textContent,
  ).toBe("Linden would take this one.");
});

test("in chat what an option leads to stays on its option as words and as its description", () => {
  const leading: AskView = {
    ...CARD,
    questions: [
      {
        ...CARD.questions[0]!,
        options: [
          {
            key: "A",
            label: "Per endpoint",
            consequence: "Each route gets its own limit.",
            lean: false,
          },
          CARD.questions[0]!.options[1]!,
        ],
      },
    ],
  };
  const view = render(
    <AskCard ask={leading} onAct={() => {}} opens={false} rows={null} />,
  );
  const option = view.getByRole("radio", { name: "Per endpoint" });
  expect([
    option.textContent!.includes("Each route gets its own limit."),
    document.getElementById(option.getAttribute("aria-describedby")!)!
      .textContent,
    option.hasAttribute("title"),
  ]).toEqual([true, "Each route gets its own limit.", false]);
});

test("a single click on a chat option that sends on pick still answers once, and the other options wait while it sends", () => {
  const acts: Act[] = [];
  const view = render(
    <AskCard
      ask={CARD}
      onAct={(act) => void acts.push(act)}
      opens={false}
      rows={null}
    />,
  );
  fireEvent.click(view.getByRole("radio", { name: "Per endpoint" }));
  expect(acts).toEqual([
    {
      kind: "answer",
      ask: CAP,
      version: 3,
      replies: [{ kind: "picked", labels: ["Per endpoint"], words: "" }],
    },
  ]);
});

test("a several-pick question in chat offers checkboxes in a group", () => {
  const several: AskView = {
    ...CARD,
    forAll: [],
    sendsOnPick: false,
    questions: CARD.questions.map((one) => ({ ...one, several: true })),
  };
  const view = render(
    <AskCard ask={several} onAct={() => {}} opens={false} rows={null} />,
  );
  const group = within(
    view.getByRole("group", { name: "Cap per endpoint, or per plan?" }),
  );
  fireEvent.click(group.getByRole("checkbox", { name: "Per endpoint" }));
  fireEvent.click(group.getByRole("checkbox", { name: "Per plan" }));
  expect(
    group
      .getAllByRole("checkbox")
      .map((one) => one.getAttribute("aria-checked")),
  ).toEqual(["true", "true"]);
});

test("a chat question's own-words field sits right under its options, inside the question, not after the card's sends", () => {
  const shown: AskView = {
    ...CARD,
    forAll: [],
    sendsOnPick: false,
    questions: CARD.questions.map((one) => ({ ...one, ownWords: "shown" })),
  };
  const view = render(
    <AskCard ask={shown} onAct={() => {}} opens={false} rows={null} />,
  );
  const question = view.container.querySelector<HTMLElement>(
    "[data-ask-question]",
  )!;
  const field = view.getByRole("textbox");
  expect([
    question.contains(field),
    field.previousElementSibling?.querySelector('[role="radiogroup"]') !== null,
    field.className.split(" ").some((one) => /^mt-/.test(one)),
  ]).toEqual([true, true, false]);
});

test("Clear asks first on the card itself, and Escape takes the question back without clearing it", () => {
  const acts: Act[] = [];
  const view = render(
    <AskCard
      ask={CARD}
      onAct={(act) => void acts.push(act)}
      opens={false}
      rows={null}
    />,
  );
  fireEvent.click(
    view.getByRole("button", {
      name: "Clear without answering: Linden is told you cleared it",
    }),
  );
  const asked = view.getByRole("group", { name: "Clear Linden's question?" });
  expect(view.container.contains(asked)).toBe(true);
  fireEvent.keyDown(within(asked).getByRole("button", { name: "Cancel" }), {
    key: "Escape",
  });
  expect([
    view.queryByRole("group", { name: "Clear Linden's question?" }),
    acts,
  ]).toEqual([null, []]);
});

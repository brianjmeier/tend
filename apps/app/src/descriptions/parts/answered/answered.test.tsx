import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent, within } from "@testing-library/react";

import {
  CallId,
  TendyId,
  type AnsweredCall,
  type Call,
  type KeptReply,
  type Question,
} from "../../../../../../packages/protocol/src/index";
import { fixture, standInName } from "../../../../../../packages/view/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import {
  drawnLiveAt,
  wrenHelpsMoss,
} from "../../../../test-support/descriptions/seen-live";
import {
  computedStyleOf,
  DESKTOP_LIGHT,
} from "../../../../test-support/drawn-style";

afterEach(cleanup);

const WREN = TendyId.spelled("t-tidal-wren");
const MOSS = TendyId.spelled("t-moss");

const CHOICES: Question["options"] = [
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

const asked = (id: string, words: string, change: Partial<Question>): Call => ({
  id: CallId.spelled(id),
  from: WREN,
  askedBy: "tendy",
  key: null,
  version: 1,
  changes: [],
  context: `Why ${words}`,
  wants: {
    kind: "answer",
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
    overdue: false,
    argument: { kind: "none" },
    answerBy: "2026-11-11T13:00:00Z",
  },
  raisedAt: "2026-11-11T10:50:00Z",
});

const answered = (
  ask: Call,
  at: string,
  replies: readonly KeptReply[],
): AnsweredCall => ({ ask, at, replies, closed: "answered" });

const THREE: readonly AnsweredCall[] = [
  answered(
    asked("ask-key", "The rate limiter's key?", {
      options: [],
      ownWords: "masked",
    }),
    "2026-11-11T11:25:00Z",
    [{ kind: "withheld" }],
  ),
  answered(
    asked("ask-words", "How many a minute?", {
      options: [],
      ownWords: "shown",
    }),
    "2026-11-11T11:10:00Z",
    [{ kind: "words", words: "Ten, and twenty at night" }],
  ),
  answered(asked("ask-cap", "One cap?", {}), "2026-11-11T09:30:00Z", [
    { kind: "picked", labels: ["Per plan"], words: "" },
  ]),
];

const withAnswered = (data: Data, answers: readonly AnsweredCall[]): Data => ({
  ...data,
  answered: answers,
});

const linesIn = (container: HTMLElement): readonly string[] =>
  [...container.querySelectorAll<HTMLElement>("[data-answered-line]")].map(
    (line) => line.textContent ?? "",
  );

test("each question the person answered is a line of its title, what he answered and when, newest first, a hidden answer in the words the decision uses", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Answered("own")])',
    withAnswered(fixture(), THREE),
    WREN,
  );
  expect(linesIn(view.container)).toEqual([
    "The rate limiter's key?You answered: your own words, kept hiddenanswered 5m agoShow the question",
    "How many a minute?You answered: Ten, and twenty at nightanswered 20m agoShow the question",
    "One cap?You answered: Per plananswered 2h agoShow the question",
  ]);
});

test("Show the question opens a line in place to the question as it stood, each option with its consequence and his answer marked, nothing in it can be answered, and Hide folds it", () => {
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Answered("own")])',
    withAnswered(fixture(), THREE),
    WREN,
  );
  const line = view.container.querySelector<HTMLElement>(
    '[data-answered-line="One cap?"]',
  )!;
  fireEvent.click(
    within(line).getByRole("button", { name: /^Show the question/ }),
  );
  const options = [
    ...line.querySelectorAll<HTMLElement>("[data-answered-option]"),
  ].map((one) => [one.textContent, one.dataset.answeredOption]);
  expect([line.textContent?.includes("Why One cap?"), options]).toEqual([
    true,
    [
      ["Per endpointEach endpoint gets its own limit.", "other"],
      [
        "Your answerPer planOne limit covers every call a plan makes.",
        "picked",
      ],
    ],
  ]);
  expect([
    line.textContent?.includes("You answered: Per plan"),
    within(line).queryAllByRole("radio"),
    within(line).queryAllByRole("checkbox"),
    within(line).queryAllByRole("textbox"),
    within(line)
      .getAllByRole("button")
      .map((one) => [
        one.textContent,
        [...one.querySelectorAll("svg")].map((glyph) => glyph.dataset.glyph),
      ]),
  ]).toEqual([false, [], [], [], [["Hide", ["chevron_u"]]]]);
  fireEvent.click(within(line).getByRole("button", { name: /^Hide/ }));
  expect([line.querySelector("[data-answered-option]"), seen.acts]).toEqual([
    null,
    [],
  ]);
});

test("opened, an answer in his own words shows them as his answer, and a hidden one says it is kept hidden", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Answered("own")])',
    withAnswered(fixture(), THREE),
    WREN,
  );
  const opened = (title: string) => {
    const line = view.container.querySelector<HTMLElement>(
      `[data-answered-line="${title}"]`,
    )!;
    fireEvent.click(
      within(line).getByRole("button", { name: /^Show the question/ }),
    );
    return line.querySelector<HTMLElement>("[data-answered-reply]")
      ?.textContent;
  };
  expect([
    opened("How many a minute?"),
    opened("The rate limiter's key?"),
  ]).toEqual([
    "Your answerTen, and twenty at night",
    "Your answeryour own words, kept hidden",
  ]);
});

test("with own, a question a helper asked names who asked it, and one asked further in is not drawn; with inside it is, naming who asked it", () => {
  const data = withAnswered(fixture(), THREE.slice(2));
  const own = drawnLiveAt(
    'root = Stack("stack", [Answered("own")])',
    data,
    MOSS,
  );
  const ownLines = linesIn(own.view.container);
  cleanup();
  const helped = drawnLiveAt(
    'root = Stack("stack", [Answered("own")])',
    wrenHelpsMoss(data),
    MOSS,
  );
  const helpedLines = linesIn(helped.view.container);
  cleanup();
  const inside = drawnLiveAt(
    'root = Stack("stack", [Answered("inside")])',
    data,
    MOSS,
  );
  const asker = `${standInName(WREN)} asked`;
  expect([ownLines, helpedLines, linesIn(inside.view.container)]).toEqual([
    [],
    [
      `One cap?You answered: Per planSafety reviewer for Moss asked · answered 2h agoShow the question`,
    ],
    [
      `One cap?You answered: Per plan${asker} · answered 2h agoShow the question`,
    ],
  ]);
});

test("a closed line's press reads Show the question with a chevron down, never a word an open ask or the sheet's Close uses", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Answered("own")])',
    withAnswered(fixture(), THREE),
    WREN,
  );
  const presses = [
    ...view.container.querySelectorAll<HTMLElement>(
      "[data-answered-line] button",
    ),
  ].map((one) => [
    one.textContent,
    [...one.querySelectorAll("svg")].map((glyph) => glyph.dataset.glyph),
  ]);
  expect(presses).toEqual(
    THREE.map(() => ["Show the question", ["chevron_d"]]),
  );
});

test("on a narrow screen a line's press goes under its words rather than squeezing them: the words keep 16rem before the press wraps", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Answered("own")])',
    withAnswered(fixture(), THREE),
    WREN,
  );
  const line = view.container.querySelector<HTMLElement>(
    "[data-answered-line]",
  )!;
  const press = within(line).getByRole("button", {
    name: /^Show the question/,
  });
  const row = [...line.children].find((one) => one.contains(press))!;
  const words = [...row.children].find((one) => !one.contains(press))!;
  expect([
    row.className.split(" ").includes("flex-wrap"),
    words.className.split(" ").includes("basis-[16rem]"),
  ]).toEqual([true, true]);
});

test("a garden with nothing answered draws nothing", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Answered("inside")])',
    withAnswered(fixture(), []),
    MOSS,
  );
  expect(view.container.querySelector("[data-answered]")).toBeNull();
});

test("opened, why it was asked keeps its lines and indents", () => {
  const context =
    "Fern made a call, and Safety refused it: it is held.\n  set in\n│ item: jam";
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Answered("own")])',
    withAnswered(fixture(), [
      answered(
        { ...asked("ask-cap", "One cap?", {}), context },
        "2026-11-11T09:30:00Z",
        [{ kind: "picked", labels: ["Per plan"], words: "" }],
      ),
    ]),
    WREN,
  );
  const line = view.container.querySelector<HTMLElement>(
    '[data-answered-line="One cap?"]',
  )!;
  fireEvent.click(
    within(line).getByRole("button", { name: /^Show the question/ }),
  );
  const why = within(line).getByText(
    (_, element) => element?.tagName === "P" && element.textContent === context,
  );
  expect(computedStyleOf(why, DESKTOP_LIGHT).get("white-space")).toBe(
    "pre-wrap",
  );
});

test("a question the person cleared is a line of its title, how it closed without an answer and when", () => {
  const cleared = (
    ask: Call,
    at: string,
    closed: AnsweredCall["closed"],
  ): AnsweredCall => ({ ask, at, replies: [], closed });
  const CLEARED: readonly AnsweredCall[] = [
    cleared(
      asked("ask-tool", "Let the tool run?", {}),
      "2026-11-11T11:25:00Z",
      "cleared",
    ),
    cleared(
      asked("ask-shelf", "Put jam on the shelf?", {}),
      "2026-11-11T11:10:00Z",
      "wrote",
    ),
    cleared(
      asked("ask-fig", "Put figs on the shelf?", {}),
      "2026-11-11T09:30:00Z",
      "ran",
    ),
  ];
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Answered("own")])',
    withAnswered(fixture(), CLEARED),
    WREN,
  );
  expect(linesIn(view.container)).toEqual([
    "Let the tool run?Cleared by you5m agoShow the question",
    "Put jam on the shelf?Cleared when you wrote again20m agoShow the question",
    "Put figs on the shelf?Cleared: Safety let the same call through2h agoShow the question",
  ]);
});

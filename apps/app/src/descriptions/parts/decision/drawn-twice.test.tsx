import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import {
  act,
  cleanup,
  fireEvent,
  render,
  within,
} from "@testing-library/react";

import {
  CallId,
  questionsOf,
  SettingId,
  withQuestions,
  type Question,
} from "../../../../../../packages/protocol/src/index";
import { FIXTURE_NOW, fixture } from "../../../../../../packages/view/src/fake";
import type { Data } from "../../../../../../packages/view/src/index";
import { manualClock } from "../../../../../../packages/world/src/fake";
import { draftsOf, KeptDrafts } from "../../../asks/answering";
import { Surface } from "../../description";
import { GARDEN_IN_VIEW } from "../../live";
import { windowOf } from "../../window";
import {
  portsFor,
  UNSCRIPTED,
  windowFactsOn,
} from "../../../../test-support/descriptions/ports";
import {
  MOSS_GARDEN,
  recordedPresses,
} from "../../../../test-support/descriptions/seen-live";
import { fakeScroll } from "../../../../test-support/scroll";

afterEach(cleanup);

const CAP = CallId.spelled("ask-cap");

const DRAWN = (copies: number): string => {
  const names = Array.from({ length: copies }, (_, at) => `copy${at}`);
  return [
    `root = Stack("stack", [Conversation("Talk", [${names.join(", ")}])])`,
    ...names.map((name) => `${name} = Card([Decision("${CAP}", [])])`),
  ].join("\n");
};

const asking = (changed: (question: Question) => readonly Question[]): Data => {
  const data = fixture();
  const ask = data.asks.find((one) => one.id === CAP)!;
  return {
    ...data,
    asks: [
      {
        ...ask,
        from: MOSS_GARDEN,
        wants: withQuestions(ask.wants, changed(questionsOf(ask)[0]!)),
      },
    ],
  };
};

const TWO_QUESTIONS = asking((question) => [
  question,
  { ...question, question: "And for the free tier?" },
]);

const PROPOSAL = asking((question) => [
  {
    ...question,
    options: ["Save", "Drop"].map((label) => ({
      label,
      consequence: "It stands as you leave it.",
      lean: false,
      whole: null,
    })),
    settings: {
      kind: "garden",
      garden: MOSS_GARDEN,
      rows: [
        {
          kind: "setting",
          id: SettingId.spelled("agents.sound"),
          value: true,
          now: "Off",
          says: null,
        },
      ],
    },
  },
]);

const APART_PX = 3_000;
const TALL_PX = 400;

const drawn = (data: Data, copies: number, drafts = draftsOf()) => {
  const scroll = fakeScroll();
  scroll.wide = 1_000;
  scroll.tall = 600;
  scroll.extent = { width: 600, height: copies * APART_PX };
  const text = DRAWN(copies);
  const { presses, seen } = recordedPresses(UNSCRIPTED);
  const view = render(
    <KeptDrafts.Provider value={drafts}>
      <Surface
        text={text}
        ports={{
          ...portsFor(
            {
              data,
              now: FIXTURE_NOW,
              here: MOSS_GARDEN,
              inView: GARDEN_IN_VIEW,
            },
            presses,
            () => {},
          ),
          window: windowOf({
            ...windowFactsOn(UNSCRIPTED, []),
            scroll,
            timers: manualClock(0),
          }),
        }}
      />
    </KeptDrafts.Provider>,
  );
  const cards = [
    ...view.container.querySelectorAll<HTMLElement>("[data-note]"),
  ];
  scroll.boxOf = (element) => ({
    x: 0,
    y: cards.findIndex((card) => card.contains(element)) * APART_PX,
    width: 600,
    height: TALL_PX,
  });
  return {
    cards,
    seen,
    scroll,
    place: () =>
      view.container.querySelector<HTMLElement>("[data-board-column]")!.style
        .transform,
    focusedIn: () =>
      cards.findIndex((card) => card.contains(document.activeElement)),
  };
};

const press = (card: HTMLElement, choice: string, question = 0) =>
  fireEvent.click(
    card.querySelectorAll("[data-question]")[question]!.querySelector(choice)!,
  );

const OWN = "[data-aside=own]";

const fieldsIn = (cards: readonly HTMLElement[]) =>
  cards.map((card) =>
    card.querySelector<HTMLTextAreaElement>("[data-aside-words]"),
  );

const ownIsChosen = (cards: readonly HTMLElement[]) =>
  cards.map(
    (card) => card.querySelector(OWN)?.getAttribute("aria-checked") === "true",
  );

for (const at of [0, 1, 2])
  test(`My own answer pressed on copy ${at + 1} of 3 opens its field with the keyboard in it, and the others show it as chosen and open nothing`, () => {
    const { cards, focusedIn } = drawn(TWO_QUESTIONS, 3);
    press(cards[at]!, OWN);
    expect([focusedIn(), document.activeElement?.tagName]).toEqual([
      at,
      "TEXTAREA",
    ]);
    fireEvent.change(document.activeElement!, {
      target: { value: "Per person" },
    });
    expect([
      fieldsIn(cards).map((field) => field?.value ?? null),
      ownIsChosen(cards),
      focusedIn(),
    ]).toEqual([
      [0, 1, 2].map((copy) => (copy === at ? "Per person" : null)),
      [true, true, true],
      at,
    ]);
  });

test("answering across two copies shows the shared words without a second editor and sends exactly those words", async () => {
  const { cards, seen } = drawn(TWO_QUESTIONS, 2);
  const [first, second] = cards;
  press(first!, OWN);
  fireEvent.change(document.activeElement!, {
    target: { value: "Per person" },
  });
  press(second!, "[data-option]", 1);
  const passive = within(second!);
  const words = passive.getByText("Per person").textContent;
  expect(passive.queryByRole("textbox", { name: /^Your answer:/ })).toBeNull();
  await act(async () => {
    fireEvent.click(passive.getByRole("button", { name: "Answer" }));
  });
  expect(seen).toContainEqual({
    kind: "answer",
    ask: CAP,
    version: 2,
    replies: [
      { kind: "words", words },
      { kind: "picked", labels: ["Per endpoint"], words: "" },
    ],
  });
});

test("a passive copy exposes every word of a multiline answer on its radio", () => {
  const { cards } = drawn(TWO_QUESTIONS, 2);
  const answer =
    "First line\n" + "A long answer with more words. ".repeat(12) + "Last line";
  press(cards[0]!, OWN);
  fireEvent.change(document.activeElement!, { target: { value: answer } });
  const radio = within(cards[1]!).getByRole("radio", {
    name: (name) =>
      name.replace(/\s+/g, " ") ===
      `My own answer: ${answer.replace(/\s+/g, " ")}`,
  });
  expect(radio.textContent).toContain(answer);
  expect(radio.querySelector("[data-shared-answer]")).toBeTruthy();
  expect(
    within(cards[1]!).queryByRole("textbox", { name: /^Your answer:/ }),
  ).toBeNull();
  const words = radio.querySelector<HTMLElement>("[data-shared-answer]")!;
  Object.defineProperty(words, "scrollHeight", { value: 500 });
  fireEvent.keyDown(radio, { key: "End" });
  expect(words.scrollTop).toBe(500);
});

test("a copy that opened nothing for an answer written on another shows its words once My own answer is pressed there, and only for that question", () => {
  const { cards, focusedIn } = drawn(TWO_QUESTIONS, 2);
  press(cards[0]!, OWN);
  fireEvent.change(document.activeElement!, { target: { value: "Mine" } });
  press(cards[1]!, "[data-option]", 1);
  const elsewhere = fieldsIn(cards).map((field) => field?.value ?? null);
  press(cards[1]!, OWN);
  expect([
    elsewhere,
    fieldsIn(cards).map((field) => field?.value ?? null),
    focusedIn(),
  ]).toEqual([["Mine", null], [null, "Mine"], 1]);
});

test("W on the selected copy of a question opens and focuses that copy's field, also when another copy opened it first", () => {
  const { cards, focusedIn } = drawn(TWO_QUESTIONS, 2);
  const typesW = (card: HTMLElement) => {
    fireEvent.click(card.querySelector("[data-card-title]") ?? card);
    fireEvent.keyDown(document.activeElement!, { key: "w" });
    return [focusedIn(), document.activeElement?.tagName];
  };
  expect([typesW(cards[0]!), typesW(cards[1]!)]).toEqual([
    [0, "TEXTAREA"],
    [1, "TEXTAREA"],
  ]);
});

test("an answer already begun is drawn again with its words, and takes neither the keyboard nor the view", () => {
  const drafts = draftsOf();
  const first = drawn(TWO_QUESTIONS, 1, drafts);
  press(first.cards[0]!, OWN);
  fireEvent.change(document.activeElement!, { target: { value: "Mine" } });
  cleanup();
  const { cards, focusedIn } = drawn(TWO_QUESTIONS, 2, drafts);
  expect([fieldsIn(cards).map((field) => field?.value), focusedIn()]).toEqual([
    ["Mine", "Mine"],
    -1,
  ]);
  const [upper, lower] = fieldsIn(cards);
  press(cards[1]!, OWN);
  expect(document.activeElement === lower).toBe(true);
  fireEvent.change(lower!, { target: { value: "Mine too" } });
  expect([
    upper!.isConnected,
    ownIsChosen(cards),
    lower!.value,
    focusedIn(),
  ]).toEqual([false, [true, true], "Mine too", 1]);
});

for (const last of ["[data-option]", "[data-aside=out]"])
  test(`the choice that completes the answer, ${last}, keeps the board on the copy it was made on`, () => {
    const { cards, place } = drawn(TWO_QUESTIONS, 3);
    const before = place();
    press(cards[0]!, "[data-option]");
    press(cards[0]!, last, 1);
    expect(place()).toBe(before);
  });

test("words written with a settings proposal open a field only where they are written, and the other copy offers to change them", () => {
  const { cards, focusedIn } = drawn(PROPOSAL, 2);
  const pressed = (card: HTMLElement, name: string) =>
    fireEvent.click(card.querySelector<HTMLElement>(`[aria-label="${name}"]`)!);
  const seen = () => [
    focusedIn(),
    ...cards.map((card) => card.querySelector("textarea")?.value ?? null),
  ];
  pressed(cards[0]!, "Add words");
  fireEvent.change(document.activeElement!, {
    target: { value: "A note to show before saving" },
  });
  const written = seen();
  expect(cards[1]!.textContent).toContain("A note to show before saving");
  pressed(cards[1]!, "Change your words");
  expect([written, seen()]).toEqual([
    [0, "A note to show before saving", null],
    [1, null, "A note to show before saving"],
  ]);
});

test("a copy keeps its height from an answer given on another until it is pressed or answered, takes the focus or gets another width", () => {
  const { cards, scroll } = drawn(TWO_QUESTIONS, 2);
  const card = cards[1]!.querySelector<HTMLElement>("article")!;
  const option = card.querySelector<HTMLElement>("[data-option]")!;
  const heldAfter = (then: () => unknown): readonly boolean[] => {
    const held = () => Boolean(card.style.minHeight);
    press(cards[0]!, OWN);
    const before = held();
    then();
    return [before, held()];
  };
  expect([
    heldAfter(() => act(() => scroll.resize())),
    heldAfter(() => fireEvent.pointerDown(option)),
    heldAfter(() => press(cards[1]!, "[data-aside=out]")),
    heldAfter(() => {
      scroll.sizeOf = () => ({ width: 300, height: 900 });
      act(() => scroll.resize());
    }),
    heldAfter(() => act(() => option.focus())),
  ]).toEqual([
    [true, true],
    [true, false],
    [true, false],
    [true, false],
    [true, false],
  ]);
});

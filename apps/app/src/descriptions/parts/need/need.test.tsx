import "../../../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup, fireEvent } from "@testing-library/react";

import {
  questionsOf,
  withQuestions,
  CallId,
  TendyId,
} from "../../../../../../packages/protocol/src/index";
import { fixture } from "../../../../../../packages/view/src/fake";
import {
  drawnLiveAt,
  MOSS_GARDEN,
  wrenHelpsMoss,
} from "../../../../test-support/descriptions/seen-live";

afterEach(cleanup);

test("a Need shows the question its garden's own helper asks, and the whole question opens the garden that asks", () => {
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Need("ask-cap")])',
    wrenHelpsMoss(fixture()),
    MOSS_GARDEN,
  );
  expect(
    view.getByText(
      "Safety reviewer for Moss asks: Cap per endpoint, or per plan?",
    ),
  ).toBeTruthy();
  const question = view.getByRole("button", {
    name: "Safety reviewer for Moss asks: Cap per endpoint, or per plan?",
  });
  expect(question.hasAttribute("data-stop")).toBe(true);
  fireEvent.click(question);
  expect(seen.acts).toEqual([
    {
      kind: "ask",
      tendy: TendyId.spelled("t-tidal-wren"),
      ask: CallId.spelled("ask-cap"),
    },
  ]);
});

test("a link in a question can open separately from the row", () => {
  const data = wrenHelpsMoss(fixture());
  const { view, seen } = drawnLiveAt(
    'root = Stack("stack", [Need("ask-cap")])',
    {
      ...data,
      asks: data.asks.map((ask) =>
        ask.id === "ask-cap"
          ? {
              ...ask,
              wants: withQuestions(ask.wants, [
                {
                  ...questionsOf(ask)[0]!,
                  question: "Ship [the preview](https://example.org/preview)?",
                },
              ]),
            }
          : ask,
      ),
    },
    MOSS_GARDEN,
  );
  const link = view.getByRole("link", { name: "the preview" });
  expect(link.closest("button")).toBeNull();
  fireEvent.click(link);
  expect(seen.acts).toEqual([]);
  fireEvent.click(view.getByRole("button", { name: /Ship the preview/ }));
  expect(seen.acts).toHaveLength(1);
});

test("a link in a sign-in question, whose words a program writes, stays plain words", () => {
  const data = wrenHelpsMoss(fixture());
  const words = "Sign in at [the page](https://example.org/sign-in)";
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Need("ask-cap")])',
    {
      ...data,
      asks: data.asks.map((ask) =>
        ask.id === "ask-cap"
          ? {
              ...ask,
              wants: {
                ...withQuestions(ask.wants, [
                  { ...questionsOf(ask)[0]!, question: words },
                ]),
                kind: "signIn",
                url: "https://example.org/sign-in",
              } as typeof ask.wants,
            }
          : ask,
      ),
    },
    MOSS_GARDEN,
  );
  expect(view.queryByRole("link")).toBeNull();
  expect(
    view.getByRole("button", { name: /Sign in at/ }).textContent,
  ).toContain(words);
});

test("a Need for a program's ask says what is asked, not the program's title", () => {
  const shown = wrenHelpsMoss(fixture());
  const program = {
    ...shown,
    asks: shown.asks.map((ask) =>
      ask.id === "ask-cap"
        ? {
            ...ask,
            askedBy: "program" as const,
            context: "Pi asks",
            wants: withQuestions(ask.wants, [
              { ...questionsOf(ask)[0]!, question: "Go on?" },
            ]),
          }
        : ask,
    ),
  };
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Need("ask-cap")])',
    program,
    MOSS_GARDEN,
  );
  expect(view.getByText("Safety reviewer for Moss asks: Go on?")).toBeTruthy();
  expect(view.queryByText(/Pi asks/)).toBeNull();
});

test("a Need whose ask is no longer there draws one plain line in words, with no id and nothing to press", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Need("ask-gone")])',
    fixture(),
    MOSS_GARDEN,
  );
  expect(view.queryByRole("button")).toBeNull();
  expect([
    view.container.querySelector("[data-unread]")?.textContent,
    view.queryByText("ask-gone"),
  ]).toEqual(["That question is no longer there.", null]);
});

test("a Need for a question asked outside its garden's own Tendy and helpers names the question by its words and the garden it waits in, and draws nothing to press", () => {
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Need("ask-cap")])',
    fixture(),
    MOSS_GARDEN,
  );
  expect(view.queryByRole("button")).toBeNull();
  expect(view.container.querySelector("[data-unread]")?.textContent).toBe(
    "The question “Cap per endpoint, or per plan?” waits on you in Linden.",
  );
});

test("a Need for a question with no questions asked in another garden names it by the first line of what it says, whole", () => {
  const shown = fixture();
  const told = {
    ...shown,
    asks: shown.asks.map((ask) =>
      ask.id === "ask-cap"
        ? {
            ...ask,
            context: "Ship the rounding slice?\nIt rounds half to even.",
            wants: withQuestions(ask.wants, []),
          }
        : ask,
    ),
  };
  const { view } = drawnLiveAt(
    'root = Stack("stack", [Need("ask-cap")])',
    told,
    MOSS_GARDEN,
  );
  expect(view.container.querySelector("[data-unread]")?.textContent).toBe(
    "The question “Ship the rounding slice?” waits on you in Linden.",
  );
});

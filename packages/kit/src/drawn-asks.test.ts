import { describe, expect, test } from "bun:test";

import {
  askedAboutIn,
  askedIn,
  askNotesIn,
  boundIn,
  drawnAsksIn,
} from "./drawn-asks";
import { said } from "./said";

const NOTE = [
  'root = Stack("stack", [plan, first])',
  'plan = Branches("Which dashboard first", "options", [ke, ops])',
  'ke = Branch("K&E report", "Built this cycle.", "recommended", [])',
  'ops = Branch("Ops overview", "Waits on two tickets.", "trade-off", [])',
  'first = Ask("first-dashboard", "Which dashboard is built first?", [["K&E report", "Built this cycle.", "lean"], ["Ops overview", "Waits on two tickets.", ""]], "the cycle plan", "", 1440, [ke, ops])',
].join("\n");

describe("an Ask drawn in a note", () => {
  test("is read with its key, question, options, what it holds up, how it waits, its time and the statements it is about", () => {
    expect(drawnAsksIn(NOTE)).toEqual({
      kind: "drawn",
      asks: [
        {
          statement: "first",
          key: "first-dashboard",
          question: "Which dashboard is built first?",
          options: [
            {
              label: "K&E report",
              consequence: "Built this cycle.",
              lean: true,
            },
            {
              label: "Ops overview",
              consequence: "Waits on two tickets.",
              lean: false,
            },
          ],
          holdsUp: "the cycle plan",
          assumption: "",
          minutes: 1440,
          about: ["ke", "ops"],
        },
      ],
    });
  });

  test("is bound to its ask as a live Decision about the same statements, and the rest of the note is kept", () => {
    const bound = boundIn(NOTE, [
      { statement: "first", ask: "ask-12", about: ["ke", "ops"] },
    ]);
    expect(bound).toContain('first = Decision("ask-12", [ke, ops])');
    expect(bound).toContain('ke = Branch("K&E report"');
    expect(askedIn(bound)).toEqual(["ask-12"]);
    expect(said(bound)).toEqual([]);
  });

  test("is not read from words that only say Ask( inside a text", () => {
    expect(drawnAsksIn('Text("Ask (later) about the plan", "body")')).toEqual({
      kind: "drawn",
      asks: [],
    });
  });

  test("is refused written inline, with two leaning options, about words that name no statement, or under a key used twice", () => {
    expect(
      drawnAsksIn('Ask("k", "Go?", [["Yes", "", ""]], "the plan", "", 60, [])'),
    ).toEqual({
      kind: "refused",
      reasons: [expect.stringContaining("its own statement")],
    });
    const leaning = NOTE.replace(
      '"Waits on two tickets.", ""]], "the cycle',
      '"Waits on two tickets.", "lean"]], "the cycle',
    );
    expect(drawnAsksIn(leaning)).toEqual({
      kind: "refused",
      reasons: [expect.stringContaining("2 options lean")],
    });
    const worded = NOTE.replace("1440, [ke, ops])", '1440, ["ke"])');
    expect(drawnAsksIn(worded)).toEqual({
      kind: "refused",
      reasons: [expect.stringContaining("about names statements")],
    });
    const twice =
      `${NOTE}\nsecond = Ask("first-dashboard", "Again?", [["Yes", "", ""]], "the plan", "", 60, [])`.replace(
        "[plan, first]",
        "[plan, first, second]",
      );
    expect(drawnAsksIn(twice)).toEqual({
      kind: "refused",
      reasons: [
        'the key "first-dashboard" names two Asks in this note: give each its own key',
      ],
    });
  });

  test("a note with no Ask is read as drawing none", () => {
    expect(
      drawnAsksIn('root = Stack("stack", [Text("Nothing to ask.")])'),
    ).toEqual({ kind: "drawn", asks: [] });
  });
});

test("a board reads which of its statements each drawn question is about", () => {
  const bound = boundIn(NOTE, [
    { statement: "first", ask: "ask-12", about: ["ke", "ops"] },
  ]);
  expect([...askedAboutIn(bound)]).toEqual([
    ["ke", ["ask-12"]],
    ["ops", ["ask-12"]],
  ]);
});

test("a board reads which note each drawn question sits in, and a question in no note in none", () => {
  const board = [
    'root = Stack("stack", [queueCheck, Decision("ask-loose", [])])',
    'queueCheck = Card([Title("Queue check"), Decision("ask-ci", []), Stack("stack", [Decision("ask-repo", [])])])',
  ].join("\n");
  expect([...askNotesIn(board)]).toEqual([
    ["ask-ci", "queue-check"],
    ["ask-repo", "queue-check"],
  ]);
});

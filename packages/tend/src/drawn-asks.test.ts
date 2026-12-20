import { describe, expect, test } from "bun:test";

import { CallId } from "../../protocol/src/index";
import type { DrawnAsk } from "./describe";
import { bindingOf, type KnownAsk } from "./drawn-asks";

const OPTIONS = [
  { label: "K&E report", consequence: "Built this cycle.", lean: true },
  { label: "Ops overview", consequence: "Waits on two tickets.", lean: false },
];

const drawn: DrawnAsk = {
  statement: "first",
  key: "first-dashboard",
  question: "Which dashboard is built first?",
  options: OPTIONS,
  holdsUp: "the cycle plan",
  assumption: "",
  minutes: 1440,
  about: [],
};

const known = (id: string, open: boolean): KnownAsk => ({
  id: CallId.spelled(id),
  key: "first-dashboard",
  open,
  question: drawn.question,
  options: OPTIONS,
});

describe("an Ask drawn again under its key", () => {
  test("keeps the open ask under that key, whether or not the board draws it", () => {
    expect([
      bindingOf(drawn, [], known("ask-1", true)),
      bindingOf(drawn, [known("ask-0", false)], known("ask-1", true)),
    ]).toEqual([
      { kind: "keep", ask: CallId.spelled("ask-1") },
      { kind: "keep", ask: CallId.spelled("ask-1") },
    ]);
  });

  test("keeps an answered ask the board already shows, so a redrawn note never asks it again", () => {
    expect(bindingOf(drawn, [known("ask-0", false)], null)).toEqual({
      kind: "keep",
      ask: CallId.spelled("ask-0"),
    });
  });

  test("is raised as a new ask when no ask under its key is open or shown", () => {
    expect(bindingOf(drawn, [], null)).toEqual({ kind: "raise" });
  });

  test("in other words is refused: an open ask is revised first, and a settled one leaves the new question a key of its own", () => {
    const reworded = {
      ...drawn,
      options: [
        OPTIONS[0]!,
        { ...OPTIONS[1]!, consequence: "Ships next week." },
      ],
    };
    const [open, settled] = [
      bindingOf(reworded, [], known("ask-1", true)),
      bindingOf(reworded, [known("ask-0", false)], null),
    ];
    expect([
      open.kind === "refused" && open.reason.includes("messages.revise"),
      settled.kind === "refused" && settled.reason.includes("a key of its own"),
    ]).toEqual([true, true]);
  });
});

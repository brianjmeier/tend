import "../../test-support/dom";

import { afterEach, expect, test } from "bun:test";
import { cleanup } from "@testing-library/react";

import { CallId } from "../../../../packages/protocol/src/index";
import { fixture } from "../../../../packages/view/src/fake";
import type { Data } from "../../../../packages/view/src/index";
import { drawnLiveAt, WREN } from "../../test-support/descriptions/seen-live";

afterEach(cleanup);

const CAP = CallId.spelled("ask-cap");

const ABOUT = [
  'root = Stack("stack", [options, pick])',
  'options = Branches("Which cap", "options", [endpoint, plan])',
  'endpoint = Branch("Per endpoint", "Each call has its own cap.", "trade-off", [])',
  'plan = Branch("Per plan", "One limit covers every call a plan makes.", "recommended", [])',
  'pick = Decision("ask-cap", [endpoint])',
].join("\n");

const settled = (closed: "answered" | "cleared"): Data => {
  const data = fixture();
  const ask = data.asks.find((one) => one.id === CAP)!;
  return {
    ...data,
    asks: data.asks.filter((one) => one.id !== CAP),
    answered: [
      ...data.answered,
      { ask, at: ask.raisedAt, replies: [], closed },
    ],
  };
};

const marksOn = (data: Data): readonly string[] => {
  const { view } = drawnLiveAt(ABOUT, data, WREN);
  return [...view.container.querySelectorAll("[data-asked-about]")].map(
    (mark) => {
      const marked = mark.parentElement?.parentElement?.textContent ?? "";
      return `${mark.textContent} on ${["Per endpoint", "Per plan"].filter((title) => marked.includes(title)).join(", ")}`;
    },
  );
};

test("the part an Ask is about carries the ask's live standing: waiting, answered, closed or withdrawn", () => {
  const withdrawn = fixture();
  expect([
    marksOn(fixture()),
    marksOn(settled("answered")),
    marksOn(settled("cleared")),
    marksOn({
      ...withdrawn,
      asks: withdrawn.asks.filter((one) => one.id !== CAP),
    }),
  ]).toEqual([
    ["Waits on your answer on Per endpoint"],
    ["Answered on Per endpoint"],
    ["Question closed on Per endpoint"],
    ["Question withdrawn on Per endpoint"],
  ]);
});

import { describe, expect, test } from "bun:test";

import type { Json } from "../../../../packages/protocol/src/index";
import type { Change, Doc, PartKey } from "../state/index";
import { RENAMED_TOOLKITS, renamedParts } from "./renamed-toolkits";

const docOf = (parts: Readonly<Record<string, Json>>): Doc => ({
  revision: 1,
  part: (key) => parts[key] ?? null,
  keys: () => Object.keys(parts) as PartKey[],
});

const applied = (
  parts: Readonly<Record<string, Json>>,
  change: Change,
): Readonly<Record<string, Json>> => {
  const after: Record<string, Json> = { ...parts };
  for (const [key, value] of change) {
    if (value === null) delete after[key];
    else after[key] = value;
  }
  return after;
};

const LOOP = "t-head";

const before: Readonly<Record<string, Json>> = {
  "settings/home": {
    "roles.carry": [
      { role: "gardener", toolkit: "review-loop" },
      { role: "builder", toolkit: "databases" },
    ],
  },
  [`tools/review-loop/x.0${"74".repeat(3)}`]: { round: 2 },
  [`listeners/tools/${LOOP}/review-loop/look`]: { looked: 1 },
  [`listeners/ran/${LOOP}/tools/review-loop/look`]: { ran: 1 },
  [`boards/${LOOP}`]: {
    shown: [
      {
        id: "review-loop",
        component: "bound-graph",
        source: { name: "review-loop.flow", params: {} },
      },
    ],
  },
  "asks/ask-1": {
    runs: { toolkit: "review-loop", calls: [null] },
    options: [{ call: { tool: "review-loop.reviewAgain", input: {} } }],
    context: "The review-loop ask stays as written.",
  },
  [`listeners/written/${LOOP}/hold`]: {
    when: 'async (tend) => tend.call("review-loop.flow", {})',
  },
  [`starts/${LOOP}/brief`]: { brief: "start Builders with review-loop.start" },
  "tools/pr/x.0aa": { line: "review-loop.flow" },
};

describe("a toolkit renamed in code is renamed in the kept state too", () => {
  test("it names Review loop's new name, Build and land", () => {
    expect(RENAMED_TOOLKITS).toEqual([
      { from: "review-loop", to: "build-and-land", now: "Build and land" },
    ]);
  });

  test("its store, its listeners' records, roles that carry it, boards that show it, asks that call it and listeners Tendies wrote that call it move to the new id", () => {
    const after = applied(before, renamedParts(docOf(before)));
    expect(after).toEqual({
      "settings/home": {
        "roles.carry": [
          { role: "gardener", toolkit: "build-and-land" },
          { role: "builder", toolkit: "databases" },
        ],
      },
      [`tools/build-and-land/x.0${"74".repeat(3)}`]: { round: 2 },
      [`listeners/tools/${LOOP}/build-and-land/look`]: { looked: 1 },
      [`listeners/ran/${LOOP}/tools/build-and-land/look`]: { ran: 1 },
      [`boards/${LOOP}`]: {
        shown: [
          {
            id: "build-and-land",
            component: "bound-graph",
            source: { name: "build-and-land.flow", params: {} },
          },
        ],
      },
      "asks/ask-1": {
        runs: { toolkit: "build-and-land", calls: [null] },
        options: [{ call: { tool: "build-and-land.reviewAgain", input: {} } }],
        context: "The review-loop ask stays as written.",
      },
      [`listeners/written/${LOOP}/hold`]: {
        when: 'async (tend) => tend.call("build-and-land.flow", {})',
      },
      [`starts/${LOOP}/brief`]: {
        brief: "start Builders with review-loop.start",
      },
      "tools/pr/x.0aa": { line: "review-loop.flow" },
    });
  });

  test("state that names no renamed toolkit is left as it is, so a second start changes nothing", () => {
    const once = applied(before, renamedParts(docOf(before)));
    expect(renamedParts(docOf(once)).size).toBe(0);
  });
});

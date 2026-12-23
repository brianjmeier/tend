import { describe, expect, test } from "bun:test";

import type { Json } from "../../../../packages/protocol/src/index";
import type { Change, Doc, PartKey, Writer } from "../state/index";
import {
  RENAMED_NOTICE,
  renamedParts,
  renameToolkits,
} from "./renamed-toolkits";
import { RENAMED_TOOLKITS, unknownCallWords } from "./old-calls";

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
        title: "Review loop",
        component: "bound-graph",
        source: { name: "review-loop.flow", params: {} },
      },
    ],
  },
  "asks/ask-1": {
    runs: { toolkit: "review-loop", calls: [null] },
    options: [{ call: { tool: "review-loop.reviewAgain", input: {} } }],
    context: "The review-loop ask waits in region review-loop-flow.",
  },
  [`listeners/written/${LOOP}/hold`]: {
    when: 'async (tend) => tend.call("review-loop.flow", {})',
  },
  [`starts/${LOOP}/brief`]: { brief: "start Builders with review-loop.start" },
  "tools/pr/x.0aa": { line: "review-loop.flow" },
  "tools/memory/x.0bb": {
    words: "the review-loop toolkit waits on review-loop.flow",
  },
};

describe("a toolkit renamed in code is renamed in the kept state too", () => {
  test("it names Review loop's new name, Build and land", () => {
    expect(RENAMED_TOOLKITS).toEqual([
      {
        from: "review-loop",
        to: "build-and-land",
        was: "Review loop",
        now: "Build and land",
      },
    ]);
  });

  test("its store, its listeners' records, roles that carry it, boards that show it and asks that call it move to the new id, and every word naming it kept anywhere, in listeners Tendies wrote, briefs and memories, is spelled anew; a longer name that only starts with it stays", () => {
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
            title: "Build and land",
            component: "bound-graph",
            source: { name: "build-and-land.flow", params: {} },
          },
        ],
      },
      "asks/ask-1": {
        runs: { toolkit: "build-and-land", calls: [null] },
        options: [{ call: { tool: "build-and-land.reviewAgain", input: {} } }],
        context: "The build-and-land ask waits in region review-loop-flow.",
      },
      [`listeners/written/${LOOP}/hold`]: {
        when: 'async (tend) => tend.call("build-and-land.flow", {})',
      },
      [`starts/${LOOP}/brief`]: {
        brief: "start Builders with build-and-land.start",
      },
      "tools/pr/x.0aa": { line: "build-and-land.flow" },
      "tools/memory/x.0bb": {
        words: "the build-and-land toolkit waits on build-and-land.flow",
      },
    });
  });

  test("a folder, branch or remote that only shares the old name keeps its name", () => {
    const kept: Readonly<Record<string, Json>> = {
      [`worktrees/${LOOP}`]: {
        branch: "tend/review-loop",
        remote: "https://github.com/acme/review-loop.git",
        folder: "/Users/x/dev/review-loop",
        pr: "fix/review-loop",
      },
    };
    expect(renamedParts(docOf(kept)).size).toBe(0);
  });

  test("state that names no renamed toolkit is left as it is, so a second start changes nothing", () => {
    const once = applied(before, renamedParts(docOf(before)));
    expect(renamedParts(docOf(once)).size).toBe(0);
  });
});

describe("a call by a renamed toolkit's old name", () => {
  test("is refused naming the tool it is now, by its call name and by its MCP name", () => {
    expect([
      unknownCallWords(
        "review-loop.start",
        "no tool is called review-loop.start",
      ),
      unknownCallWords(
        "review-loop_take",
        "review-loop_take is not one of your tools",
      ),
    ]).toEqual([
      "no tool is called review-loop.start: review-loop is now build-and-land, so call build-and-land.start",
      "review-loop_take is not one of your tools: review-loop is now build-and-land, so call build-and-land_take",
    ]);
  });

  test("leaves the refusal of any other unknown call as it was", () => {
    expect(unknownCallWords("pr.nope", "no tool is called pr.nope")).toBe(
      "no tool is called pr.nope",
    );
  });
});

describe("the move at start", () => {
  const writerOver = (parts: Record<string, Json>) => {
    let commits = 0;
    const doc = docOf(parts);
    return {
      parts,
      commits: () => commits,
      writer: {
        doc: () => doc,
        commit: async (change: (now: Doc) => Change) => {
          commits += 1;
          for (const [key, value] of change(doc)) {
            if (value === null) delete parts[key];
            else parts[key] = value;
          }
          return doc;
        },
      } as unknown as Writer,
    };
  };

  test("moves once and leaves Home a notice; a later start reads only its mark", async () => {
    const kept = writerOver({ ...before });
    await renameToolkits(kept.writer);
    await renameToolkits(kept.writer);
    expect([
      kept.commits(),
      typeof kept.parts[RENAMED_NOTICE],
      kept.parts["settings/home"],
    ]).toEqual([
      1,
      "string",
      {
        "roles.carry": [
          { role: "gardener", toolkit: "build-and-land" },
          { role: "builder", toolkit: "databases" },
        ],
      },
    ]);
  });

  test("on state with nothing to move it only marks itself done, with no notice", async () => {
    const kept = writerOver({ "settings/home": { "roles.carry": [] } });
    await renameToolkits(kept.writer);
    await renameToolkits(kept.writer);
    expect([kept.commits(), kept.parts[RENAMED_NOTICE]]).toEqual([1, true]);
  });
});

import { describe, expect, test } from "bun:test";

import { TendyId, type Json } from "../../../../packages/protocol/src/index";
import type { Change, Doc, PartKey, Writer } from "../state/index";
import {
  carryRenames,
  RENAMES,
  tellRenames,
  toolkitRename,
  TOOLKIT_RENAMES,
  toolRename,
  TOOL_RENAMES,
} from "./renamed-toolkits";
import { RENAMED_TOOLKITS, unknownCallWords } from "./old-calls";

const docOf = (parts: Readonly<Record<string, Json>>): Doc => ({
  revision: 1,
  part: (key) => parts[key] ?? null,
  keys: () => Object.keys(parts) as PartKey[],
});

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

const DONE = "upgrades/renamed-toolkits/review-loop";
const TOOL_DONE = "upgrades/renamed-tools/x.067617264656e2e73746172744f6e6365";

const moved = async (
  parts: Readonly<Record<string, Json>>,
): Promise<Readonly<Record<string, Json>>> => {
  const kept = writerOver({ ...parts });
  await carryRenames(kept.writer, TOOLKIT_RENAMES);
  const { [DONE]: _, ...rest } = kept.parts;
  return rest;
};

const heard = async (
  writer: Writer,
  renames: Parameters<typeof tellRenames>[1],
): Promise<readonly string[]> => {
  const told: string[] = [];
  await tellRenames(
    {
      writer,
      root: () => TendyId.spelled("t-home"),
      tell: async (_, words) => {
        told.push(words);
      },
    },
    renames,
  );
  return told;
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

  test("its store, its listeners' records, roles that carry it, boards that show it and asks that call it move to the new id, and every word naming it kept anywhere, in listeners Tendies wrote, briefs and memories, is spelled anew; a longer name that only starts with it stays", async () => {
    expect(await moved(before)).toEqual({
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

  test("a folder, branch or remote that only shares the old name keeps its name", async () => {
    const kept: Readonly<Record<string, Json>> = {
      [`worktrees/${LOOP}`]: {
        branch: "tend/review-loop",
        remote: "https://github.com/acme/review-loop.git",
        clone: "review-loop.git",
        folder: "/Users/x/dev/review-loop",
        pr: "fix/review-loop",
      },
    };
    expect(await moved(kept)).toEqual(kept);
  });

  test("state that names no renamed toolkit is left as it is, so a second start changes nothing", async () => {
    const once = await moved(before);
    expect(await moved(once)).toEqual(once);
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
  test("moves once and leaves Home a notice; a later start reads only its mark", async () => {
    const kept = writerOver({ ...before });
    await carryRenames(kept.writer, TOOLKIT_RENAMES);
    await carryRenames(kept.writer, TOOLKIT_RENAMES);
    expect([
      kept.commits(),
      typeof kept.parts[DONE],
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
    await carryRenames(kept.writer, TOOLKIT_RENAMES);
    await carryRenames(kept.writer, TOOLKIT_RENAMES);
    expect([kept.commits(), kept.parts[DONE]]).toEqual([1, true]);
  });

  test("a tool renamed in code is renamed wherever state keeps its name, once, and Home is told once; a longer name that only ends with it stays, and so does the brief a start was asked with, which asking again must match", async () => {
    const kept = writerOver({
      [DONE]: true,
      [`boards/${LOOP}`]: {
        press: { tool: "garden.startOnce", input: { once: "jam" } },
      },
      "tools/reading/x.0aa": { then: "garden.startOnce" },
      "tools/shelf/x.0bb": { then: "my-garden.startOnce" },
      [`starts/${LOOP}/jam`]: { brief: "Use garden.startOnce." },
    });
    await carryRenames(kept.writer, TOOLKIT_RENAMES);
    await carryRenames(kept.writer, TOOL_RENAMES);
    await carryRenames(kept.writer, TOOL_RENAMES);
    const told = [
      ...(await heard(kept.writer, RENAMES)),
      ...(await heard(kept.writer, RENAMES)),
    ];
    expect(kept.parts).toEqual({
      [DONE]: true,
      [TOOL_DONE]: true,
      [`boards/${LOOP}`]: {
        press: { tool: "garden.start", input: { once: "jam" } },
      },
      "tools/reading/x.0aa": { then: "garden.start" },
      "tools/shelf/x.0bb": { then: "my-garden.startOnce" },
      [`starts/${LOOP}/jam`]: { brief: "Use garden.startOnce." },
    });
    expect(told).toEqual([
      "During the update, Tend renamed the tool garden.startOnce to garden.start, which takes the same input: the boards, settings, memories and listeners Tend keeps now say the new name. A call by the old name is refused with the new one.",
    ]);
  });

  test.each([
    {
      kind: "toolkit",
      old: toolkitRename({
        from: "kettle",
        to: "teapot",
        was: "Kettle",
        now: "Teapot",
      }),
      added: toolkitRename({
        from: "shelf",
        to: "pantry",
        was: "Shelf",
        now: "Pantry",
      }),
      after: "kettle.pour, pantry.peek",
      says: ["renamed the toolkit kettle to", "renamed the toolkit shelf to"],
    },
    {
      kind: "tool",
      old: toolRename({ from: "kettle.pour", to: "kettle.serve" }),
      added: toolRename({ from: "shelf.peek", to: "shelf.look" }),
      after: "kettle.pour, shelf.look",
      says: [
        "renamed the tool kettle.pour to",
        "renamed the tool shelf.peek to",
      ],
    },
  ])(
    "a $kind renamed by a later release is carried and told alone: one carried before is neither run nor told again",
    async ({ old, added, after, says }) => {
      const memory = "tools/memory/x.0aa";
      const words = "kettle.pour, shelf.peek";
      const kept = writerOver({ [memory]: words });
      await carryRenames(kept.writer, [old]);
      const first = await heard(kept.writer, [old]);
      kept.parts[memory] = words;
      await carryRenames(kept.writer, [old, added]);
      const next = await heard(kept.writer, [old, added]);
      expect([kept.parts[memory], first, next]).toEqual([
        after,
        [expect.stringContaining(says[0]!)],
        [expect.stringContaining(says[1]!)],
      ]);
    },
  );
});

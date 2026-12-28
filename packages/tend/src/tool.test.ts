import { describe, expect, test } from "bun:test";

import { done, valueOf, whole } from "tend";
import { defineTool } from "./tool";
import { defineToolkit } from "./toolkit";

const add = defineTool({
  says: "Adds to a count.",
  input: {
    name: "string",
    by: { type: "number", optional: true },
    mode: { type: "string", enum: ["one", "all"] },
  },
  onlyReads: false,
  calledBy: "anyone",
  call: async (_tend, input) => {
    const name: string = input.name;
    const by: number | undefined = input.by;
    const mode: "one" | "all" = input.mode;
    // @ts-expect-error
    const missing = input.missing;
    return done("added", [name, by ?? 1, mode, String(missing)]);
  },
});

const count = defineTool({
  says: "The count.",
  input: {},
  onlyReads: true,
  calledBy: "anyone",
  call: async () => done("count", 3),
});

const REST = {
  id: "tally",
  name: "Tally",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: {},
  results: [],
  ended: async () => {},
} as const;

describe("defineTool checks one tool where it is declared", () => {
  test("a tool declared on its own has its input typed by its schema, and keeps its words, its schema and whether it only reads", () => {
    expect([add.says, add.onlyReads, add.input, count.onlyReads]).toEqual([
      "Adds to a count.",
      false,
      {
        name: "string",
        by: { type: "number", optional: true },
        mode: { type: "string", enum: ["one", "all"] },
      },
      true,
    ]);
  });

  test("words that say nothing, an input outside the schema grammar, an onlyReads that is not true or false, a calledBy that is not a valid caller and a call that is no function are each refused, naming the field", () => {
    const good = {
      says: "Now.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async () => done("working", true),
    } as const;
    expect(() => defineTool({ ...good, says: " " })).toThrow(
      "a tool: says must say something",
    );
    expect(() =>
      defineTool({ ...good, input: { when: { type: "date" } } as never }),
    ).toThrow("a tool: input");
    expect(() => defineTool({ ...good, onlyReads: "yes" as never })).toThrow(
      "a tool: onlyReads must be true or false",
    );
    expect(() => defineTool({ ...good, calledBy: "tendies" as never })).toThrow(
      'a tool: calledBy must be "anyone", "toolkits", "any-toolkit" or "toolkit:<id>"',
    );
    expect(() => defineTool({ ...good, calledBy: undefined as never })).toThrow(
      'a tool: calledBy must be "anyone", "toolkits", "any-toolkit" or "toolkit:<id>"',
    );
    expect(() => defineTool({ ...good, call: "now" as never })).toThrow(
      "a tool: call must be a function",
    );
  });

  test("a tool says that what it changes is outside Tend, and one that only reads, or says it any other way, is refused", () => {
    const outside = {
      says: "Clicks.",
      input: {},
      onlyReads: false,
      changesOutsideTend: true,
      calledBy: "anyone",
      call: async () => done("clicked", true),
    } as const;
    expect([
      defineTool(outside).changesOutsideTend,
      add.changesOutsideTend,
    ]).toEqual([true, undefined]);
    const why =
      "a tool: changesOutsideTend must be true, on a tool that changes something, or left out";
    expect(() => defineTool({ ...outside, onlyReads: true })).toThrow(why);
    expect(() =>
      defineTool({ ...outside, changesOutsideTend: "yes" as never }),
    ).toThrow(why);
  });

  test("a tool says that it reaches other Tendies, and one that only reads, or says it any other way, is refused", () => {
    const ringing = {
      says: "Rings another Tendy.",
      input: {},
      onlyReads: false,
      reachesTendies: true,
      calledBy: "anyone",
      call: async () => done("rung", true),
    } as const;
    expect([
      defineTool(ringing).reachesTendies,
      defineTool({ ...ringing, reachesTendies: false }).reachesTendies,
      add.reachesTendies,
    ]).toEqual([true, false, undefined]);
    const why =
      "a tool: reachesTendies must be true or false, on a tool that changes something, or left out";
    expect(() => defineTool({ ...ringing, onlyReads: true })).toThrow(why);
    expect(() =>
      defineTool({ ...ringing, reachesTendies: "yes" as never }),
    ).toThrow(why);
  });

  test("a tool says that it is meant to be called unasked, and one that only toolkits call, or that says it any other way, is refused", () => {
    const recalling = {
      says: "Read this before you start.",
      input: {},
      onlyReads: true,
      calledUnasked: true,
      calledBy: "anyone",
      call: async () => done("read", true),
    } as const;
    expect([defineTool(recalling).calledUnasked, add.calledUnasked]).toEqual([
      true,
      undefined,
    ]);
    const why =
      "a tool: calledUnasked must be true, on a tool anyone calls, or left out";
    expect(() => defineTool({ ...recalling, calledBy: "toolkits" })).toThrow(
      why,
    );
    expect(() =>
      defineTool({ ...recalling, calledUnasked: false as never }),
    ).toThrow(why);
  });

  test("the tool comes back deeply frozen", () => {
    expect([
      Object.isFrozen(add),
      Object.isFrozen(add.input),
      Object.isFrozen(add.input.mode.enum),
    ]).toEqual([true, true, true]);
  });

  test("a toolkit holds a declared tool under the name an agent calls, exactly as it holds one written inline", async () => {
    const inline = {
      says: "The count.",
      input: {},
      onlyReads: true,
      calledBy: "anyone",
      call: async () => done("count", 3),
    } as const;
    const toolkit = defineToolkit({
      ...REST,
      tools: { add, count, written: inline },
    });
    expect(Object.keys(toolkit.tools)).toEqual(["add", "count", "written"]);
    expect([
      toolkit.tools.count.says,
      toolkit.tools.count.input,
      toolkit.tools.count.onlyReads,
    ]).toEqual([
      toolkit.tools.written.says,
      toolkit.tools.written.input,
      toolkit.tools.written.onlyReads,
    ]);
    expect(
      valueOf(
        await toolkit.tools.count.call(null as never, {}),
        "count",
        whole,
      ),
    ).toEqual({ kind: "value", value: 3 });
    expect(toolkit.tools.add.input).toEqual(add.input);
  });

  test("a toolkit that holds a declared tool under a name no agent could call refuses it, naming the toolkit and the name", () => {
    expect(() =>
      defineToolkit({ ...REST, tools: { "Not A Name": count } }),
    ).toThrow('toolkit "tally": tools.Not A Name');
  });
});

import { expect, test } from "bun:test";

import {
  oldInputWords,
  oldNameNotes,
  undeclaredWords,
  unknownCallWords,
} from "./old-calls";

test("code that calls what tend no longer has is noted once by name; code that looks for it first, or only writes about it, is not", () => {
  const notes = (code: string) => oldNameNotes("Shelf", code).length;
  expect([
    notes("tend.proposeDeletion(id, why)"),
    notes("await held.tend\n  .proposeDeletion (id); tend.proposeDeletion(id)"),
    notes("tend.proposeDeletion?.(id, why)"),
    notes('"call `garden.proposeDeletion` for it"'),
    notes("proposeDeletion(id)"),
    notes("tend.end(id, why)"),
    notes('tend.offer([one]); tend2.step("read", read)'),
    notes("shop.offer(price); wizard.step(2); legend.offered()"),
    notes("garden.proposeDeletion(id, why)"),
  ]).toEqual([1, 1, 0, 0, 0, 0, 2, 0, 1]);
});

test("a call to the tool that is gone is answered with who asks now", () => {
  expect(unknownCallWords("garden.proposeDeletion", "no such tool")).toBe(
    "no such tool: Tend now asks the person itself whether to delete or keep a Tendy that ended",
  );
});

test("a call that sends a tool its old input is answered with what replaced it; one that sends the new input is not", () => {
  expect([
    oldInputWords("pr.proved", {
      number: 1,
      block: "preview",
      link: "x",
    })?.includes("pr.agree"),
    oldInputWords("pr.proved", { what: "a demo", head: "a1", evidence: "x" }),
    oldInputWords("pr.view", { block: "preview" }),
    oldInputWords("pr.sayNotYet", { number: 1, asked: [] })?.includes("anew"),
  ]).toEqual([true, null, null, true]);
});

test("a call by a tool's old name, or its MCP name, is answered with the name to call and that the input stays the same", () => {
  expect([
    unknownCallWords("garden.startOnce", "no such tool"),
    unknownCallWords("garden_startOnce", "no such tool"),
    unknownCallWords("garden.startOnceMore", "no such tool"),
  ]).toEqual([
    "no such tool: garden.startOnce is now garden.start, so call garden.start with the same input",
    "no such tool: garden.startOnce is now garden.start, so call garden_start with the same input",
    "no such tool",
  ]);
});

test("code that names a tool by its old name, in a call or in words an agent reads, is noted once with the new one", () => {
  const notes = (code: string) => oldNameNotes("Shelf", code);
  expect([
    notes('tend.call("garden.startOnce", a); tend.call("garden.startOnce", b)'),
    notes('body: "Start it with `garden.startOnce`."'),
    notes('tend.call("garden.start", a)'),
    notes('tend.call("my-garden.startOnce", a)'),
  ]).toEqual([
    [
      "Shelf names garden.startOnce, which is now garden.start: where it calls that or tells an agent to, write garden.start and leave the input as it is",
    ],
    [
      "Shelf names garden.startOnce, which is now garden.start: where it calls that or tells an agent to, write garden.start and leave the input as it is",
    ],
    [],
    [],
  ]);
});

test("a setting that moved from a garden to its machine is answered with its new name, and any other undeclared one as before", () => {
  expect([
    undeclaredWords("databases.maxRunning"),
    undeclaredWords("commands.held"),
    undeclaredWords("queue"),
    undeclaredWords("hours.lunch"),
  ]).toEqual([
    "nothing declares the setting databases.maxRunning, which is resources.databases.maxRunning now, set for each machine and not for a garden",
    "nothing declares the setting commands.held, which is resources.queue now, set for each machine and not for a garden",
    "nothing declares the setting queue",
    "nothing declares the setting hours.lunch",
  ]);
});

test("code that names such a setting is noted once with its new name; its new name, and a field that reads the same, are not", () => {
  const notes = (code: string) => oldNameNotes("Shelf", code);
  expect([
    notes(
      'tend.setting("browsers.idleLimit", whole); `SettingRow("browsers.idleLimit")`',
    ),
    notes('tend.setting("resources.browsers.idleLimit", whole)'),
    notes("const { idleLimit } = browsers; browsers.idleLimit; queue.push(1)"),
  ]).toEqual([
    [
      "Shelf names the setting browsers.idleLimit, which is resources.browsers.idleLimit now, set for each machine and not for a garden: write that in its place",
    ],
    [],
    [],
  ]);
});

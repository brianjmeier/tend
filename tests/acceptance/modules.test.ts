import { expect, test } from "bun:test";

import { everyModule, waitsOn, type ModuleId } from "./modules";

test("every module is named once, under the cluster that owns it", () => {
  const modules = everyModule();
  expect(new Set(modules).size).toBe(modules.length);
  expect(modules).toContain("contracts/sdk");
  expect(modules).toContain("conversations/asks");
  expect(modules).toContain("app/asks");
  expect(modules).toContain("roles/builder");
  expect(modules).toContain("runtime/listeners");
  expect(modules).toContain("runtime/isolate");
  expect(modules).toContain("roles/safety-reviewer");
  expect(
    modules.filter((module) =>
      [
        "roles/pantry",
        "roles/tunnels",
        "roles/safety-gate",
        "roles/safety",
      ].includes(module),
    ),
  ).toEqual([]);
});

test("a scenario waits on the modules it needs that are not wired yet, in the order it names them", () => {
  const needs: ModuleId[] = [
    "runtime/runtime",
    "tendies/tendies",
    "conversations/turns",
  ];
  expect(waitsOn(needs, [])).toEqual(needs);
  expect(waitsOn(needs, ["tendies/tendies"])).toEqual([
    "runtime/runtime",
    "conversations/turns",
  ]);
  expect(
    waitsOn(needs, [
      "conversations/turns",
      "runtime/runtime",
      "tendies/tendies",
      "state/state",
    ]),
  ).toEqual([]);
});

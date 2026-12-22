import { expect, test } from "bun:test";

import { decodeWith } from "./decode";
import { TendyId } from "./ids";
import {
  GATE_SAFETY,
  GATE_WORDS,
  letsThrough,
  typesGateWords,
} from "./safety-gate";
import { settingsChange, typedIn, type SettingChange } from "./settings-change";

const MOSS = TendyId.spelled("t-moss");

test("only a change that leaves the gate known to review each call is not one that lets every call through", () => {
  expect([
    letsThrough(GATE_SAFETY, "yolo", "reviewing"),
    letsThrough(GATE_SAFETY, null, "yolo"),
    letsThrough(GATE_SAFETY, null, null),
    letsThrough(GATE_SAFETY, "a value of another build", "reviewing"),
    letsThrough(GATE_SAFETY, "reviewing", "yolo"),
    letsThrough(GATE_SAFETY, null, "reviewing"),
    letsThrough("automations", "yolo", null),
  ]).toEqual([true, true, true, true, false, false, false]);
});

test("the typed words match on a line of their own, whatever their case and spacing, and nothing short of them does", () => {
  expect(
    [
      GATE_WORDS,
      "  Let every  call through ",
      "we are only testing\nlet every call through",
      "",
      "let every call",
      "do not let every call through",
      "yolo",
    ].map(typesGateWords),
  ).toEqual([true, true, true, false, false, false, false]);
});

test("a change carries the words the person typed, a change without them reads as before, and what a Tendy is shown says nothing of them", () => {
  const plain = { id: GATE_SAFETY, value: "yolo", was: null };
  const typed = { ...plain, typed: GATE_WORDS };
  const read = decodeWith(settingsChange, {
    garden: MOSS,
    changes: [plain, typed],
  });
  if (read.kind === "refused") throw new Error(read.why);
  expect([
    read.value.changes,
    read.value.changes.map((one) => typedIn(one as SettingChange)),
    JSON.stringify(settingsChange.schema).includes("typed"),
  ]).toEqual([[plain, typed], ["", GATE_WORDS], false]);
});

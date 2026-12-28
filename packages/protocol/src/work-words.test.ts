import { expect, test } from "bun:test";

import { decodeWith } from "./decode";
import { beforeQuiet, workState, type WorkState } from "./state";
import { wholeWorkWords, workWords } from "./work-words";

const AT = "2026-12-17T09:00:00.000Z";

const IDLE_AGAIN = "it went idle again with no result after its reminder";

test("one sentence says what a Tendy does, waits for or owes, from the state its row, its peers and the phone all read", () => {
  const states: readonly WorkState[] = [
    { kind: "working", verb: "reading", silentFor: null },
    { kind: "working", verb: "working", silentFor: 18 * 60_000 },
    { kind: "working", verb: "working", silentFor: 150 * 60_000 },
    { kind: "waits", forStep: "Fern" },
    {
      kind: "missed",
      owes: "garden.leaveResult",
      owedTo: "Juniper",
      failure: IDLE_AGAIN,
      at: AT,
    },
    {
      kind: "missed",
      owes: "review.post",
      owedTo: null,
      failure: "its reminder could not be delivered: the mail was refused",
      at: AT,
    },
    { kind: "idle" },
  ];
  expect(states.map(workWords)).toEqual([
    "working",
    "working · quiet 18 min",
    "working · quiet 2 h",
    "waits for Fern",
    `Stalled · owes garden.leaveResult to Juniper · ${IDLE_AGAIN}`,
    "Stalled · owes review.post · its reminder could not be delivered: the mail was refused",
    "idle",
  ]);
});

test("a missed result travels on the wire with what is owed, to whom or nobody, why it stalled and when", () => {
  const read = (json: unknown) => decodeWith(workState, json);
  const owed: WorkState = {
    kind: "missed",
    owes: "build.handIn or build.stop",
    owedTo: "Juniper",
    failure: IDLE_AGAIN,
    at: AT,
  };
  expect([
    read(owed),
    read({ ...owed, owedTo: null }),
    read({ kind: "missed", owedTo: "Juniper" }).kind,
  ]).toEqual([
    { kind: "decoded", value: owed },
    { kind: "decoded", value: { ...owed, owedTo: null } },
    "refused",
  ]);
});

test("a turn that went quiet reads working with how long it has been quiet, and a stalled turn an older machine or kept line still says decodes as that working", () => {
  const read = (json: unknown) => decodeWith(workState, json);
  const quiet: WorkState = {
    kind: "working",
    verb: "working",
    silentFor: 18 * 60_000,
  };
  expect([
    read(quiet),
    read({ kind: "stalled", silentFor: 18 * 60_000 }),
    read({ kind: "working", verb: "reading", silentFor: null }),
    read({ kind: "stalled" }).kind,
  ]).toEqual([
    { kind: "decoded", value: quiet },
    { kind: "decoded", value: quiet },
    {
      kind: "decoded",
      value: { kind: "working", verb: "reading", silentFor: null },
    },
    "refused",
  ]);
});

test("code that reads states from before a quiet turn read as working reads it stalled, and a working turn without its silence, as it read them then", () => {
  expect([
    beforeQuiet({ kind: "working", verb: "working", silentFor: 18 * 60_000 }),
    beforeQuiet({ kind: "working", verb: "reading", silentFor: null }),
    beforeQuiet({ kind: "idle" }),
  ]).toEqual([
    { kind: "stalled", silentFor: 18 * 60_000 },
    { kind: "working", verb: "reading" },
    { kind: "idle" },
  ]);
});

test("what a Tendy waits for reads as one short line, however much was written for it, and whole where the whole is asked for", () => {
  const waits = (forStep: string) => ({ kind: "waits" as const, forStep });
  const lines = Array.from({ length: 100 }, (_, n) => `lid ${n} to land`);
  const long = waits(lines.join("; "));
  const said = workWords(long);
  expect([
    [...said].length,
    said.startsWith("waits for lid 0 to land; lid 1 to land"),
    said.endsWith("…"),
    workWords(waits("a".repeat(70))),
    wholeWorkWords(long),
  ]).toEqual([
    80,
    true,
    true,
    `waits for ${"a".repeat(70)}`,
    `waits for ${long.forStep}`,
  ]);
});

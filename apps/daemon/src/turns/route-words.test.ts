import { describe, expect, test } from "bun:test";

import {
  ModelId,
  ProgramName,
  type KeptModels,
} from "../../../../packages/protocol/src/index";
import {
  ADAPTERS,
  shownNamesOf,
} from "../../../../packages/programs/src/adapters";
import {
  CredentialName,
  Effort,
} from "../../../../packages/programs/src/index";
import type { ProgramEntry } from "../../../../packages/programs/src/entries";
import {
  parseMachineId,
  type MachineId,
} from "../../../../packages/world/src/index";
import { routeNamesOf, routeWords } from "./index";

const machine = (name: string): MachineId => parseMachineId(name) as MachineId;

const entry = (
  name: string,
  kind: ProgramEntry["kind"],
  on: string,
): ProgramEntry => ({
  name: ProgramName.spelled(name),
  kind,
  machine: machine(on),
  executable: "/opt/bin/program",
  on: true,
});

const ENTRIES = [
  entry("claude-code", "claude-code", "mac"),
  entry("claude-code-box", "claude-code", "box"),
  entry("pi", "pi", "box"),
];

const OFFER = {
  route: null,
  price: null,
  context: null,
  output: null,
  reasoning: null,
  images: null,
  efforts: [],
  defaultEffort: null,
  preferred: false,
};

const KEPT: KeptModels = {
  listed: {
    models: [{ ...OFFER, id: ModelId.spelled("opus-x"), name: "Opus X" }],
    at: "2026-11-30T09:00:00.000Z",
  },
  failed: null,
};

const names = routeNamesOf(shownNamesOf(ADAPTERS, ENTRIES), (program) =>
  program === ProgramName.spelled("claude-code-box") ? KEPT : null,
);

describe("the words Tend says about a route", () => {
  test("name a second machine's program by its kind and its model by the label its program lists", () => {
    const route = {
      program: ProgramName.spelled("claude-code-box"),
      credential: { kind: "home", name: CredentialName.spelled("second") },
      model: ModelId.spelled("opus-x"),
      effort: null,
    } as const;
    expect(routeWords(route, names)).toBe(
      "Claude Code on the provider second (Opus X)",
    );
  });

  test("name a model by the short name the composer shows when its program lists no label for it", () => {
    const route = {
      program: ProgramName.spelled("pi"),
      credential: { kind: "own" },
      model: ModelId.spelled("lab/deep"),
      effort: null,
    } as const;
    expect(routeWords(route, names)).toBe("Pi on its own sign-in (deep)");
  });

  test("name the effort beside the model, so a pick that changes only the level reads as a change", () => {
    const route = {
      program: ProgramName.spelled("claude-code-box"),
      credential: { kind: "own" },
      model: ModelId.spelled("opus-x"),
      effort: Effort.spelled("high"),
    } as const;
    expect(routeWords(route, names)).toBe(
      "Claude Code on its own sign-in (Opus X · high)",
    );
    expect(routeWords({ ...route, model: null }, names)).toBe(
      "Claude Code on its own sign-in (high)",
    );
  });
});

import { describe, expect, test } from "bun:test";

import {
  ModelId,
  ProgramName,
  TendyId,
  type PickEntry,
} from "../../../../packages/protocol/src/index";
import type { Picks } from "../kit/route-picker";
import { allPicks } from "./machine-picks";

const entry = (name: string): PickEntry => ({
  name: ProgramName.spelled(name),
  kind: "pi",
  shown: name,
  on: true,
  models: null,
  accounts: [],
});

const readOn = (machine: string, names: readonly string[]): Picks => ({
  kind: "read",
  pickable: { entries: names.map(entry), ladders: [], maps: [], banned: [] },
  readFor: new Map(
    names.map(
      (name) =>
        [
          ProgramName.spelled(name),
          { kind: "garden", garden: TendyId.spelled("t-juniper"), machine },
        ] as const,
    ),
  ),
});

describe("the picks of several machines together", () => {
  test("a program read on one machine is asked again there, and one read on two machines is asked on neither", () => {
    const together = allPicks(
      new Map([
        ["mac", readOn("mac", ["work-pi", "claude"])],
        ["devbox", readOn("devbox", ["claude"])],
      ]),
    );
    const asked =
      together.kind === "read"
        ? [...together.readFor].map(
            ([program, of]) =>
              `${program} ${of.kind === "garden" ? of.machine : ""}`,
          )
        : [];
    expect(asked).toEqual(["work-pi mac"]);
  });

  test("a model banned on any machine is banned in the picks together, named once", () => {
    const bannedOn = (machine: string, models: readonly string[]): Picks => {
      const read = readOn(machine, ["claude"]);
      return read.kind === "read"
        ? {
            ...read,
            pickable: {
              ...read.pickable,
              banned: models.map((model) => ModelId.spelled(model)),
            },
          }
        : read;
    };
    const together = allPicks(
      new Map([
        ["mac", bannedOn("mac", ["oak"])],
        ["devbox", bannedOn("devbox", ["oak", "elm"])],
      ]),
    );
    expect(together.kind === "read" ? together.pickable.banned : null).toEqual([
      ModelId.spelled("oak"),
      ModelId.spelled("elm"),
    ]);
  });
});

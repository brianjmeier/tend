import { optionsFor } from "../../test-support/providers";
import { describe, expect, test } from "bun:test";

import {
  ModelId,
  ProgramName,
  TendyId,
  type PickEntry,
} from "../../../../packages/protocol/src/index";
import type { Picks } from "../kit/route-picker";
import { allPicks, retainPicks } from "./machine-picks";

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
  options: optionsFor({ entries: names.map(entry) }, { machine }),
  pickable: { entries: names.map(entry), banned: [] },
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

test("returning to Settings keeps the last model names while a fresh devbox answer is pending", async () => {
  const last = readOn("devbox", ["work"]);
  const fresh = readOn("devbox", ["personal"]);
  const answer = Promise.withResolvers<Picks>();
  let reads = 0;
  const read = retainPicks(async () => (++reads === 1 ? last : answer.promise));
  await read("devbox");
  const next = read("devbox");
  expect(read.last("devbox")).toBe(last);
  expect(read.last("local")).toBeUndefined();
  answer.resolve(fresh);
  await next;
  expect(read.last("devbox")).toBe(fresh);
});

test("an older response never replaces new account choices and a refusal clears them", async () => {
  const first = Promise.withResolvers<Picks>();
  const latest = readOn("devbox", ["latest"]);
  let reads = 0;
  const read = retainPicks(async () =>
    ++reads === 1
      ? first.promise
      : reads === 2
        ? latest
        : { kind: "refused", why: "unavailable" },
  );
  const old = read("devbox");
  await read("devbox");
  first.resolve(readOn("devbox", ["old"]));
  await old;
  expect(read.last("devbox")).toBe(latest);
  await read("devbox");
  expect(read.last("devbox")).toBeUndefined();
});

test("the first model list shares the read started while the settings rows were loading", async () => {
  const answer = Promise.withResolvers<Picks>();
  let calls = 0;
  const read = retainPicks(() => {
    calls++;
    return answer.promise;
  });
  read.preload("devbox");
  read.preload("devbox");
  const first = read("devbox");
  expect(calls).toBe(1);
  answer.resolve(readOn("devbox", ["work"]));
  const loaded = await first;
  expect(read.last("devbox")).toBe(loaded);
  await read("devbox");
  expect(calls).toBe(2);
});

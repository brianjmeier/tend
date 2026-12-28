import { expect, test } from "bun:test";

import { TendyId, type Json } from "../../../../packages/protocol/src/index";
import { toolkitCaller } from "../../../../packages/tend/src/ports";
import type { Opening } from "../../../../packages/tend/src/tend";
import {
  defineToolkit,
  type Toolkit,
} from "../../../../packages/tend/src/toolkit";
import { FAKE_START, fakeWorld } from "../../../../packages/world/src/fake";
import { openResources } from "./index";

test("a disk that does not answer is left out after 5 seconds, and the rest of the machine is still told", async () => {
  const { world, clock } = fakeWorld(FAKE_START);
  const reports: string[] = [];
  const resources = openResources({
    world: {
      ...world,
      files: { ...world.files, free: () => new Promise<number>(() => {}) },
    },
    under: "/tend",
    toolkits: () => [],
    hand: () => {
      throw new Error("no toolkit is read");
    },
    inputOf: () => null,
    press: () => {
      throw new Error("nothing is pressed");
    },
    report: (what, error) => void reports.push(`${what}: ${String(error)}`),
  });
  const read = resources.read(TendyId.spelled("t-home"));
  clock.advance(5_000);
  expect(await read).toEqual({
    load: { average: 1, cores: 8 },
    memory: { total: 32 * 2 ** 30, free: 16 * 2 ** 30 },
    disk: null,
    kinds: [],
  });
  expect(reports).toEqual([
    "reading how full this machine's disk is: Error: it did not answer in 5 s",
  ]);
});

const poolOf = (id: string, read: () => Promise<Json>): Toolkit =>
  defineToolkit({
    id,
    name: id,
    needs: "Needs nothing beside it.",
    jobs: [],
    settings: [],
    secrets: [],
    tools: {},
    listens: [],
    words: {},
    publishes: {
      leases: {
        shape: "list",
        every: 60_000,
        params: [],
        lists: "leases",
        read,
      },
    },
    base: false,
    supervises: null,
    skills: [],
    components: {},
    results: [],
    ended: async () => {},
  });

test("a kind is named as its own list says, and by its toolkit while that list cannot be read", async () => {
  const { world } = fakeWorld(FAKE_START);
  const resources = openResources({
    world,
    under: "/tend",
    toolkits: () => [
      poolOf("resources", async () => ({
        from: "Heavy commands",
        groups: [],
        items: [],
      })),
      poolOf("looms", async () => {
        throw new Error("no loom answers");
      }),
    ],
    hand: (garden, toolkit) =>
      ({
        caller: toolkitCaller(garden),
        madeBy: { kind: "toolkit", toolkit },
        world,
        toolkit,
      }) as Opening,
    inputOf: () => null,
    press: () => {
      throw new Error("nothing is pressed");
    },
    report: () => {},
  });
  expect(
    (await resources.kinds(TendyId.spelled("t-home"))).map(
      ({ toolkit, name }) => [String(toolkit), name],
    ),
  ).toEqual([
    ["resources", "Heavy commands"],
    ["looms", "looms"],
  ]);
});

test("a list that hangs is said not to answer after 8 seconds and holds up no other, and an address loses the login it carries", async () => {
  const { world, clock } = fakeWorld(FAKE_START);
  const resources = openResources({
    world,
    under: "/tend",
    toolkits: () => [
      poolOf("kilns", async () => ({
        from: "kilns",
        groups: [],
        items: [
          {
            id: "k-1",
            reference: null,
            title: "Moss",
            end: "",
            word: null,
            tone: "ok",
            press: null,
            also: null,
            address: "http://moss:hunter2@localhost:3000/?token=hunter2",
            opens: null,
            asks: null,
            group: null,
            tags: [],
            progress: null,
          },
        ],
      })),
      poolOf("looms", () => new Promise<Json>(() => {})),
    ],
    hand: (garden, toolkit) =>
      ({
        caller: toolkitCaller(garden),
        madeBy: { kind: "toolkit", toolkit },
        world,
        toolkit,
      }) as Opening,
    inputOf: () => null,
    press: () => {
      throw new Error("nothing is pressed");
    },
    report: () => {},
  });
  const read = resources.kinds(TendyId.spelled("t-home"));
  await new Promise<void>((resolve) => setImmediate(resolve));
  clock.advance(8_000);
  expect(
    (await read).map(({ name, leases }) =>
      leases.kind === "failed"
        ? [name, leases.why]
        : [name, ...leases.rows.map((row) => row.address)],
    ),
  ).toEqual([
    ["kilns", "http://localhost:3000/"],
    ["looms", "it did not answer in 8 s"],
  ]);
});

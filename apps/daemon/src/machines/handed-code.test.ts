import { describe, expect, test } from "bun:test";

import { defineRole, defineToolkit } from "../../../../packages/tend/src/index";
import {
  fakeWorld,
  FAKE_START,
  type ManualClock,
} from "../../../../packages/world/src/fake";
import type { Files } from "../../../../packages/world/src/index";
import {
  BEAT_MS,
  loadCode,
  type Build,
  type BuiltEntry,
  type Code,
} from "../loader/index";
import type { Registry } from "../registry/index";
import { handedAt, handedFolders } from "./handed";

const CODE = "/code";
const PLACE = "/home/you/.local/lib/dev.tend/b1/own";
const NAMES = ["Hx7Qa2Lm9P", "Rb4Tz8Wn1K", "Jc6Vd3Ys5M", "Fe2Nu7Gh4R"];

const write = (files: Files, path: string, text: string): Promise<void> =>
  files.writeAtomic(path, new TextEncoder().encode(text));

const roleText = (id: string): string => JSON.stringify({ role: id });

const unpackedStamps = (files: Files): Files => ({
  ...files,
  stamp: async (path) => {
    const size = await files.size(path);
    return size === null ? null : `${size}:0`;
  },
});

type Handing = { readonly name: string; readonly roles: readonly string[] };

const handOff = async (files: Files, handing: Handing): Promise<void> => {
  const current = await handedAt(files, PLACE);
  for (const path of await files.list(PLACE).catch(() => [])) {
    const kind = (await files.kind(path)).kind;
    if (kind === "folder" && !handedFolders(current).includes(path))
      await files.remove(path);
  }
  for (const [at, role] of handing.roles.entries())
    await write(
      files,
      `${PLACE}/${handing.name}/roles/${at}.ts`,
      roleText(role),
    );
  await write(
    files,
    `${PLACE}/handed`,
    `${handing.name}\n${"a".repeat(64)}\n/Users/you/tend-code\n`,
  );
};

const BOARD_KIT = defineToolkit({
  id: "board",
  name: "Board",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: {},
  listens: [],
  words: {},
  publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: { garden: [] },
  results: [],
  ended: async () => {},
});

type Gate = { readonly build: Build; hold(): () => void };

const gated = (files: Files): Gate => {
  const gate: { held: Promise<void> | null } = { held: null };
  const build: Build = async (_code, entries) => {
    const found = new Map<string, BuiltEntry>();
    for (const [at, entry] of entries.entries()) {
      if (at === 1 && gate.held !== null) await gate.held;
      const spec = JSON.parse(
        new TextDecoder().decode(await files.read(entry)),
      ) as { readonly role: string };
      found.set(entry, {
        kind: "built",
        module: {
          default: defineRole({
            id: spec.role,
            tools: [],
            listens: [],
            skills: [],
            settings: [],
            secrets: [],
            board: "board.garden",
            helpers: [],
            carries: [],
            worksIn: { kind: "folder" },
            programTools: "all",
            palette: "role-1",
            offeredFirst: false,
          }),
        },
        needs: [],
      });
    }
    return { kind: "built", entries: found, notes: [] };
  };
  return {
    build,
    hold: () => {
      let open = (): void => {};
      gate.held = new Promise((done) => {
        open = () => {
          gate.held = null;
          done();
        };
      });
      return () => open();
    },
  };
};

const idsOf = (registry: Registry): readonly string[] =>
  registry
    .roles()
    .map((role) => role.id)
    .sort();

type Far = {
  readonly files: Files;
  readonly clock: ManualClock;
  readonly gate: Gate;
  readonly code: Code;
  readonly served: (readonly string[])[];
  readonly stop: AbortController;
};

const far = async (first: Handing): Promise<Far> => {
  const fake = fakeWorld(FAKE_START);
  const files = unpackedStamps(fake.files);
  await write(files, `${CODE}/roles/gardener.ts`, roleText("gardener"));
  await files.createDirAll(`${CODE}/toolkits`);
  await handOff(files, first);
  const gate = gated(files);
  const stop = new AbortController();
  const loaded = await loadCode(
    { files, clock: fake.clock },
    gate.build,
    async () => [CODE, ...handedFolders(await handedAt(files, PLACE))],
    [BOARD_KIT],
    stop.signal,
  );
  if (loaded.kind === "refused") throw new Error(loaded.why);
  const served: (readonly string[])[] = [];
  loaded.code.watch((registry) => served.push(idsOf(registry)), stop.signal);
  return { files, clock: fake.clock, gate, code: loaded.code, served, stop };
};

const drain = async (): Promise<void> => {
  for (let turn = 0; turn < 2_000; turn += 1) await Promise.resolve();
};

const beat = async (clock: ManualClock): Promise<void> => {
  clock.advance(BEAT_MS);
  await drain();
};

describe("what a linked daemon runs of what Home handed, on files stamped as the far machine's unpacked files are", () => {
  test("hand-offs that land while a build of what was handed runs never yield a registry from mixed or half contents: the code that ran keeps running, and the next beat builds the last one", async () => {
    const at = await far({ name: NAMES[0]!, roles: ["x-one", "x-two"] });
    await handOff(at.files, { name: NAMES[1]!, roles: ["y-one", "y-two"] });
    const release = at.gate.hold();
    await beat(at.clock);
    await handOff(at.files, { name: NAMES[2]!, roles: ["z-one", "z-two"] });
    await handOff(at.files, { name: NAMES[3]!, roles: ["q-one", "q-two"] });
    release();
    await drain();
    const after = idsOf(at.code.now());
    await beat(at.clock);
    at.stop.abort();
    expect([after, idsOf(at.code.now()), at.served]).toEqual([
      ["gardener", "x-one", "x-two"],
      ["gardener", "q-one", "q-two"],
      [["gardener", "q-one", "q-two"]],
    ]);
  });

  test("two hand-offs between two beats, the second as large as what runs, are built", async () => {
    const at = await far({ name: NAMES[0]!, roles: ["aaa-one", "aaa-two"] });
    await handOff(at.files, { name: NAMES[1]!, roles: ["bbb-one", "bbb-two"] });
    await handOff(at.files, { name: NAMES[2]!, roles: ["ccc-one", "ccc-two"] });
    await beat(at.clock);
    await beat(at.clock);
    at.stop.abort();
    expect([idsOf(at.code.now()), at.served]).toEqual([
      ["ccc-one", "ccc-two", "gardener"],
      [["ccc-one", "ccc-two", "gardener"]],
    ]);
  });

  test("a hand-off of an edit that keeps every file's size is built", async () => {
    const at = await far({ name: NAMES[0]!, roles: ["aaa-one", "aaa-two"] });
    await beat(at.clock);
    await handOff(at.files, { name: NAMES[1]!, roles: ["aaa-one", "aab-two"] });
    await beat(at.clock);
    at.stop.abort();
    expect([idsOf(at.code.now()), at.served]).toEqual([
      ["aaa-one", "aab-two", "gardener"],
      [["aaa-one", "aab-two", "gardener"]],
    ]);
  });
});

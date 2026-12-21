import { afterEach, describe, expect, test } from "bun:test";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";

import { NONE } from "../../../packages/programs/src/index";
import type {
  Json,
  KeptGarden,
  RoleInfo,
  TendyLine,
} from "../../../packages/protocol/src/index";
import {
  intoKeptWords,
  keptStaysWords,
  TEND_GIVES_WORDS,
  UNPLANTED_WORDS,
} from "./tendies/kept";
import { fakeSecretStore } from "./settings/fake";
import {
  buildersAtHome,
  buildersOn,
  cleanupScratch,
  FAKE_REPO,
  homeCallerOn,
  homeOf,
  kindOfBody,
  launched,
  leapedUntil,
  linkedPairOn,
  linesOf,
  realRolesCode,
  refusedWhy,
  rpc,
  rpcAnswer,
  sayOf,
  scratch,
  until,
  type Daemon,
} from "./test-support/compose-harness";
import { BEAT_MS } from "./loader/index";
import {
  BUILT,
  homeIdle,
  homeOnly,
  movedTo,
  rootCode,
} from "./test-support/compose-peer-harness";

afterEach(cleanupScratch);

describe("the settings role", () => {
  test("is offered to nobody, and a person who starts a Tendy in it is told Tend alone gives it", async () => {
    const daemon = await buildersAtHome();
    const roles = (await rpcAnswer(
      daemon,
      "roles.list",
      daemon.app,
      {},
    )) as readonly RoleInfo[];
    const started = await rpc(daemon, "tendies.start", daemon.app, {
      name: null,
      role: "settings-keeper",
      parent: daemon.home,
      brief: "",
      machine: "local",
      route: null,
      works: { kind: "garden" },
      once: null,
      reads: { kind: "tip" },
      tells: "nobody",
    });
    await daemon.stop();
    expect([
      roles.find((one) => one.id === "settings-keeper")?.pickable,
      refusedWhy(started.body),
    ]).toEqual([
      false,
      `settings-keeper ${TEND_GIVES_WORDS}: a Tendy or the person never starts it`,
    ]);
  });
});

type Shape = readonly [string, string | null, string, number];

const shapeOf = (lines: readonly TendyLine[]): readonly Shape[] => {
  const named = new Map(lines.map((one) => [one.id, one.name]));
  return lines
    .filter((one) => one.role === "settings-keeper")
    .map((one) => [
      one.name,
      one.parent === null ? null : (named.get(one.parent) ?? one.parent),
      one.role,
      one.turns,
    ]);
};

const PLANTED: readonly Shape[] = [
  ["Settings", "Home", "settings-keeper", 0],
  ["Safety", "Settings", "settings-keeper", 0],
];

const homeNamed = (lines: readonly TendyLine[]): readonly TendyLine[] =>
  lines.map((one) => (one.parent === null ? { ...one, name: "Home" } : one));

describe("the gardens Tend keeps for Settings", () => {
  test("are planted under Home when Home is first made, with no program started, and a restart plants nothing more", async () => {
    const daemon = await buildersAtHome();
    const first = await linesOf(daemon);
    const kept = first.filter((one) => one.role === "settings-keeper");
    const launches = daemon.program
      .launches()
      .filter((plan) => kept.some((one) => plan.cwd.includes(one.id)));
    const again = await daemon.restart();
    const after = await linesOf(again);
    await again.stop();
    expect([
      shapeOf(homeNamed(first)),
      first.find((one) => one.name === "Settings")?.parent,
      launches.length,
      after
        .filter((one) => one.role === "settings-keeper")
        .map((one) => one.id)
        .sort(),
    ]).toEqual([PLANTED, daemon.home, 0, kept.map((one) => one.id).sort()]);
  });

  test("are planted at start in an install whose Home was made before them", async () => {
    const code = await realRolesCode();
    const role = await readFile(
      `${code}/roles/settings-keeper/index.ts`,
      "utf8",
    );
    await rm(`${code}/roles/settings-keeper`, { recursive: true });
    const daemon = await buildersOn(await scratch(), NONE, code);
    const before = shapeOf(await linesOf(daemon));
    await daemon.stop();
    await mkdir(`${code}/roles/settings-keeper`);
    await writeFile(`${code}/roles/settings-keeper/index.ts`, role);
    const again = await daemon.restart();
    const after = shapeOf(homeNamed(await linesOf(again)));
    await again.stop();
    expect([before, after]).toEqual([[], PLANTED]);
  });

  test("wake their Tendy on its first message, as any Tendy no program has started yet", async () => {
    const daemon = await buildersAtHome();
    const safety = (await linesOf(daemon)).find(
      (one) => one.name === "Safety",
    )!;
    const was = daemon.program.launches().length;
    daemon.program.play([{ kind: "say", text: "here" }]);
    const said = await rpc(daemon, "tendies.say", daemon.app, {
      tendy: safety.id,
      words: "what does Safety do?",
      id: sayOf("safety asks"),
      goes: "now",
      files: [],
      pointed: [],
    });
    await launched(daemon, was + 1);
    await daemon.stop();
    expect(kindOfBody(said.body)).toBe("done");
  });
});

const SETTINGS_ROLE_FILE = `import { defineRole } from "tend"

export default defineRole({
  id: "settings-keeper",
  tools: [],
  listens: [],
  skills: [],
  settings: [],
  secrets: [],
  board: "board.garden",
  helpers: [],
  carries: [],
  worksIn: { kind: "reading" },
  programTools: "all",
  palette: "home",
  offeredFirst: false,
})
`;

describe("the gardens Tend keeps for Settings, when Home moves", () => {
  test("are dropped by the machine Home leaves and planted on the machine it moves to, so one Settings stands, under Home", async () => {
    const code = await rootCode();
    await writeFile(`${code}/roles/settings-keeper.ts`, SETTINGS_ROLE_FILE);
    const pair = await linkedPairOn(code, BUILT, FAKE_REPO, "yolo", "dialing");
    const root = await homeOf(pair.home);
    await homeIdle(pair.home, root);
    const before = (await linesOf(pair.home)).filter(
      (one) => one.role === "settings-keeper",
    );
    const moved = await movedTo(pair.home, "devbox");
    await homeOnly(pair, pair.home, "devbox");
    const after = await leapedUntil(
      pair.clock,
      async () =>
        (await linesOf(pair.home)).filter(
          (one) => one.role === "settings-keeper",
        ),
      (seen) =>
        seen.length === 2 && seen.every((one) => one.machine === "devbox"),
    );
    const settings = after.find((one) => one.name === "Settings");
    await pair.stop();
    expect([
      moved.kind,
      before.map((one) => one.machine),
      after.map((one) => one.name),
      settings?.parent,
      after.find((one) => one.name === "Safety")?.parent,
      after.some((one) => before.some((was) => was.id === one.id)),
    ]).toEqual([
      "done",
      ["local", "local"],
      ["Settings", "Safety"],
      root,
      settings?.id,
      false,
    ]);
  });
});

describe("what the gardens Tend keeps for Settings refuse", () => {
  test("neither is ended, snoozed, moved, ordered, renamed or given another role, nothing starts inside one or moves into one, and each refusal says what the garden is", async () => {
    const daemon = await buildersAtHome();
    const lines = await linesOf(daemon);
    const settings = lines.find((one) => one.name === "Settings")!;
    const safety = lines.find((one) => one.name === "Safety")!;
    const builder = lines.find((one) => one.id === daemon.builder)!;
    const why = async (procedure: string, input: Json): Promise<string> =>
      refusedWhy((await rpc(daemon, procedure, daemon.app, input)).body);
    const refusals = async (garden: TendyLine): Promise<readonly string[]> => [
      await why("tendies.end", { tendy: garden.id, why: "tidy" }),
      await why("tendies.snooze", {
        of: garden.id,
        until: { kind: "preset", preset: "laterToday" },
        why: "",
      }),
      await why("tendies.move", {
        tendy: garden.id,
        parent: daemon.builder,
        why: "tidy",
      }),
      await why("tendies.order", { tendy: garden.id, after: "first" }),
      await why("tendies.rename", { tendy: garden.id, name: "Elsewhere" }),
      await why("tendies.takeRole", { tendy: garden.id, role: "builder" }),
      await why("tendies.start", {
        name: null,
        role: "builder",
        parent: garden.id,
        brief: "",
        machine: "local",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
      }),
      await why("tendies.move", {
        tendy: daemon.builder,
        parent: garden.id,
        why: "tidy",
      }),
    ];
    const seen = [await refusals(settings), await refusals(safety)];
    await daemon.stop();
    const expected = (garden: TendyLine, kept: KeptGarden) => [
      keptStaysWords(garden.name, kept, "ended"),
      keptStaysWords(garden.name, kept, "snoozed"),
      keptStaysWords(garden.name, kept, "moved"),
      keptStaysWords(garden.name, kept, "ordered"),
      keptStaysWords(garden.name, kept, "renamed"),
      keptStaysWords(garden.name, kept, "given another role"),
      `${intoKeptWords(garden.name, kept)}: start it in a garden`,
      `${intoKeptWords(garden.name, kept)}: give ${builder.name} another garden`,
    ];
    expect(seen).toEqual([
      expected(settings, { kind: "settings" }),
      expected(safety, { kind: "job", job: "safety" }),
    ]);
  });
});

describe("who sees the gardens Tend keeps for Settings", () => {
  test("Home's Tendy finds neither among its peers, though the roster holds both", async () => {
    const { daemon, call } = await homeCallerOn(
      await realRolesCode(),
      fakeSecretStore(),
    );
    const peers = await call("garden.peers", {});
    const lines = await linesOf(daemon);
    await daemon.stop();
    expect([
      peers.kind === "done"
        ? (peers.done.peers as readonly { readonly id: string }[]).map(
            (one) => one.id,
          )
        : peers,
      lines.filter((one) => one.kept.kind !== "none").map((one) => one.kept),
    ]).toEqual([
      [daemon.home, daemon.builder],
      [{ kind: "settings" }, { kind: "job", job: "safety" }],
    ]);
  });
});

const troubleWords = async (daemon: Daemon): Promise<readonly string[]> =>
  (
    (await rpc(daemon, "daemon.report", daemon.app, { machine: "local" }))
      .body as { readonly groups: readonly { readonly words: string }[] }
  ).groups.map((group) => group.words);

describe("when Tend cannot plant the gardens it keeps for Settings", () => {
  test("a code folder without their role is reported in Health in words, and once the folder holds it again they are planted without a restart", async () => {
    const code = await realRolesCode();
    const role = await readFile(
      `${code}/roles/settings-keeper/index.ts`,
      "utf8",
    );
    await rm(`${code}/roles/settings-keeper`, { recursive: true });
    const daemon = await buildersOn(await scratch(), NONE, code);
    const said = await troubleWords(daemon);
    await mkdir(`${code}/roles/settings-keeper`);
    await writeFile(`${code}/roles/settings-keeper/index.ts`, role);
    daemon.clock.advance(BEAT_MS);
    const planted = await until(
      async () => shapeOf(homeNamed(await linesOf(daemon))),
      (seen) => seen.length === 2,
    );
    await daemon.stop();
    expect([said.includes(UNPLANTED_WORDS), planted]).toEqual([true, PLANTED]);
  });
});

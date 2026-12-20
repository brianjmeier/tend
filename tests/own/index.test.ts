import { afterAll, describe, expect, test } from "bun:test";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import {
  ComponentId,
  componentsShown,
  decodeView,
  DRAWN_KINDS,
  lockedBoard,
  pressesOf,
  RoleId,
  troublesOf,
  undrawnIn,
} from "../../packages/protocol/src/index";
import { CallName } from "../../packages/tend/src/ids";
import * as sdk from "../../packages/tend/src/index";
import { componentOf, startedBoard } from "../../packages/tend/src/starts";
import { garden } from "../../packages/tend/src/testing/garden";
import { fakeWorld, FAKE_START } from "../../packages/world/src/fake";
import { realWorld } from "../../packages/world/src/real";
import { loadCode, type Code } from "../../apps/daemon/src/loader/index";
import { realBuild } from "../../apps/daemon/src/loader/real";
import { pointsAt } from "../../apps/daemon/src/loader/sdk";
import { DERIVED_PROVIDED } from "../../apps/daemon/src/settings/test-support/provided";
import { loadedCatalogue } from "../../apps/daemon/src/registry/index";
import { drawnAt } from "./toolkits/presses/index";

const loadedKit = (
  registry: { readonly toolkits: () => readonly sdk.Toolkit[] },
  id: string,
): readonly sdk.Toolkit[] => registry.toolkits().filter((kit) => kit.id === id);

const DRAWN = drawnAt("2026-11-24T09:30:00.000Z");

const SHIPPED = resolve(import.meta.dir, "../..");
const OWN = import.meta.dir;
const scratches: string[] = [];

afterAll(async () => {
  await Promise.all(
    scratches.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

const loadOnce = async (): Promise<Code> => {
  const builds = await mkdtemp(join(tmpdir(), "tend-own-"));
  scratches.push(builds);
  const stop = new AbortController();
  const answer = await loadCode(
    { files: realWorld().files, clock: fakeWorld(FAKE_START).clock },
    realBuild(builds, {
      modules: { tend: sdk },
      point: pointsAt(realWorld().files, { kind: "tree", root: SHIPPED }),
    }),
    async () => [SHIPPED, OWN],
    DERIVED_PROVIDED,
    stop.signal,
  );
  stop.abort();
  if (answer.kind === "refused") throw new Error(answer.why);
  return answer.code;
};

let cached: Promise<Code> | null = null;

const loaded = (): Promise<Code> => {
  if (cached === null) cached = loadOnce();
  return cached;
};

describe("tests/own, a folder laid out as yours, loaded the way a daemon loads it", () => {
  test("built by the real loader beside the shipped folder, both folders are current", async () => {
    const code = await loaded();
    expect([
      code.state().kind,
      code
        .state()
        .folders.map((folder): readonly string[] => [
          folder.folder.kind,
          folder.folder.path,
          folder.kind,
        ]),
    ]).toEqual([
      "current",
      [
        ["shipped", SHIPPED, "current"],
        ["yours", OWN, "current"],
      ],
    ]);
  }, 30_000);

  test("its role is listed among the shipped ones and holds a tool of its own toolkit beside a shipped one, and that tool answers", async () => {
    const code = await loaded();
    const registry = code.now();
    expect([
      registry.roles().some((role) => role.id === "greeter"),
      registry.roles().some((role) => role.id === "builder"),
    ]).toEqual([true, true]);
    expect(
      registry
        .listing(RoleId.spelled("greeter"))
        .slice(0, 2)
        .map((one) => one.call),
    ).toEqual([
      CallName.spelled("greeting.greet"),
      CallName.spelled("messages.mail"),
    ]);
    const g = garden({ toolkits: loadedKit(registry, "greeting"), roles: [] });
    expect(
      await g.press(g.home).call("greeting.greet", { name: "Ada" }),
    ).toEqual(sdk.done("greeting", "Hello, Ada."));
  }, 30_000);

  test("its presses toolkit loads, its tools answer what they are sent, and what its listener draws holds presses, the first leaving fields open", async () => {
    const code = await loaded();
    const g = garden({ toolkits: loadedKit(code.now(), "presses"), roles: [] });
    const person = g.press(g.home);
    expect(
      await person.call("presses.merge", { pr: 42, method: "squash" }),
    ).toEqual(sdk.done("merged", 42));
    expect(await person.call("presses.release", { version: "0.1.3" })).toEqual(
      sdk.queued("the release window on Thursday", "gate"),
    );
    expect(
      pressesOf(decodeView(DRAWN)).map((one) => [
        one.label,
        one.tool,
        one.open,
      ]),
    ).toEqual([
      ["Approve", "presses.merge", ["method", "note"]],
      ["Post the summary", "presses.comment", []],
      ["Release 0.1.3", "presses.release", []],
      ["Merge #41", "presses.merge", []],
      ["Close #41", "presses.close", []],
    ]);
  }, 30_000);

  test("its presses toolkit's tools that draw what it keeps load beside the tool their press runs, and what they draw holds only kinds the board draws", async () => {
    const registry = (await loaded()).now();
    const merger = sdk.defineRole({
      id: "merger",
      tools: ["presses.card", "presses.handoff"],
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
    });
    const g = garden({
      toolkits: loadedKit(registry, "presses"),
      roles: [merger],
    });
    const tendy = g.wear("merger");
    const answers = [
      await tendy.call("presses.card", { region: "canvas" }),
      await tendy.call("presses.handoff", { region: "canvas" }),
    ];
    const [card] = g.record().draws.map((one) => decodeView(one.view));
    expect([
      answers.map((one) => one.kind),
      card === undefined
        ? null
        : [undrawnIn(card), pressesOf(card).map((one) => one.tool)],
    ]).toEqual([
      ["done", "done"],
      [[], ["presses.merge"]],
    ]);
  }, 30_000);

  test("what its presses toolkit draws holds every kind the board draws inside a view, and none it does not", () => {
    const written = JSON.stringify(DRAWN);
    expect([
      DRAWN_KINDS.filter((kind) => !written.includes(`"kind":"${kind}"`)),
      undrawnIn(decodeView(DRAWN)),
    ]).toEqual([[], []]);
  });

  test("two of its roles start their boards from one component its own toolkit declares, and a shipped role still starts from the board toolkit's", async () => {
    const registry = (await loaded()).now();
    const regionsOf = (role: string): readonly string[] =>
      startedBoard(registry, RoleId.spelled(role), []).template.regions.map(
        (region) => region.id,
      );
    expect([
      startedBoard(registry, RoleId.spelled("greeter"), []).template.id,
      regionsOf("greeter"),
      regionsOf("welcomer"),
      regionsOf("builder"),
    ]).toEqual([
      "greeting.desk",
      ["asks", "looks", "conversation", "holds"],
      ["asks", "looks", "conversation", "holds"],
      ["canvas", "asks", "looks", "conversation"],
    ]);
    expect(
      troublesOf(
        startedBoard(registry, RoleId.spelled("greeter"), []),
        loadedCatalogue(registry.toolkits()),
      ),
    ).toEqual([]);
  }, 30_000);
});

describe("tests/own's components that show one another", () => {
  test("two of its components show the same small one in different places, each board listing it as the toolkit declares it, in no trouble", async () => {
    const registry = (await loaded()).now();
    const catalogue = loadedCatalogue(registry.toolkits());
    const note = ComponentId.spelled("greeting.note");
    const boardOf = (name: string) =>
      lockedBoard({
        id: name,
        regions: [...componentOf(registry, ComponentId.spelled(name))!],
      });
    const placeOfNote = (name: string) =>
      boardOf(name).template.regions.findIndex(
        (region) => region.component === note,
      );
    expect(
      ["greeting.wide", "greeting.tall"].map((name) => [
        placeOfNote(name),
        componentsShown(boardOf(name), catalogue),
        troublesOf(boardOf(name), catalogue),
      ]),
    ).toEqual([
      [
        0,
        [
          {
            id: note,
            params: [],
            regions: componentOf(registry, note)!,
            troubles: [],
          },
        ],
        [],
      ],
      [
        1,
        [
          {
            id: note,
            params: [],
            regions: componentOf(registry, note)!,
            troubles: [],
          },
        ],
        [],
      ],
    ]);
  }, 30_000);
});

type Options = { readonly compilerOptions: Record<string, unknown> };

const optionsAt = async (folder: string): Promise<Record<string, unknown>> => {
  const options = (
    JSON.parse(
      new TextDecoder().decode(
        await realWorld().files.read(join(folder, "tsconfig.json")),
      ),
    ) as Options
  ).compilerOptions;
  const paths = Object.entries(
    options.paths as Record<string, readonly string[]>,
  ).map(([name, targets]) => [
    name,
    targets.map((one) => resolve(folder, one)),
  ]);
  return {
    ...options,
    typeRoots: (options.typeRoots as readonly string[]).map((one) =>
      resolve(folder, one),
    ),
    paths: Object.fromEntries(paths),
  };
};

describe("tests/own/tsconfig.json, the settings the app carries to check the examples where it carries them", () => {
  test("it holds the root's own options, each folder and path in it reaching the same place", async () => {
    expect(await optionsAt(OWN)).toEqual(await optionsAt(SHIPPED));
  });
});

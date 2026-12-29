import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

import { RoleId } from "../../../../packages/protocol/src/index";
import { done } from "../../../../packages/tend/src/answers";
import { CallName, ToolkitId } from "../../../../packages/tend/src/ids";
import type { Toolkit } from "../../../../packages/tend/src/toolkit";
import { defineRole, defineToolkit } from "../../../../packages/tend/src/index";
import { SDK_INTERFACE } from "../../../../packages/tend/src/version";
import {
  fakeWorld,
  FAKE_START,
  type ManualClock,
} from "../../../../packages/world/src/fake";
import {
  nameOf,
  thrownWords,
  type Files,
} from "../../../../packages/world/src/index";
import { realWorld } from "../../../../packages/world/src/real";
import { loadRegistry, type Registry } from "../registry/index";
import {
  BEAT_MS,
  loadCode,
  type Build,
  type BuiltEntry,
  type Code,
  type CodeState,
} from "./index";
import { NOT_EXTENDED, pointsAt } from "./sdk";
import { DERIVED_PROVIDED } from "../settings/test-support/provided";

const ACCEPTANCE = resolve(
  import.meta.dir,
  "../../../../tests/acceptance/code",
);

type Spec =
  | { readonly role: string; readonly tools: readonly string[] }
  | {
      readonly toolkit: string;
      readonly base: boolean;
      readonly tools: readonly string[];
      readonly says: string | null;
    };

const roleFile = (id: string, tools: readonly string[]): string =>
  JSON.stringify({ role: id, tools });

const toolkitFile = (
  id: string,
  tools: readonly string[],
  says: string | null,
  base = false,
): string => JSON.stringify({ toolkit: id, tools, says, base });

const moduleOf = async (files: Files, text: string): Promise<unknown> => {
  const spec = JSON.parse(text) as Spec;
  if ("role" in spec)
    return {
      default: defineRole({
        id: spec.role,
        tools: spec.tools,
        listens: [],
        skills: [],
        settings: [],
        secrets: [],
        board: "shelf.garden",
        helpers: [],
        carries: [],
        worksIn: { kind: "folder" },
        programTools: "all",
        palette: "role-1",
        offeredFirst: false,
      }),
    };
  const says =
    spec.says === null
      ? "Counts."
      : new TextDecoder().decode(await files.read(spec.says));
  const tools = Object.fromEntries(
    spec.tools.map((name) => [
      name,
      {
        says,
        input: {},
        onlyReads: true,
        calledBy: "anyone" as const,
        call: async () => done("count", 0),
      },
    ]),
  );
  return {
    default: defineToolkit({
      id: spec.toolkit,
      name: `Toolkit ${spec.toolkit}`,
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools,
      listens: [],
      words: {},
      publishes: {},
      base: spec.base,
      supervises: null,
      skills: [],
      components: { garden: [] },
      results: [],
      ended: async () => {},
    }),
  };
};

const SHELF = toolkitFile("shelf", ["peek", "count"], null);

type Builds = {
  readonly build: Build;
  readonly seen: (readonly string[])[];
  running(): number;
  most(): number;
  hold(): () => void;
};

const fakeBuild = (files: Files): Builds => {
  const seen: (readonly string[])[] = [];
  let running = 0;
  let most = 0;
  let held: Promise<void> | null = null;
  const build: Build = async (_code, entries, signal) => {
    running += 1;
    most = Math.max(most, running);
    try {
      const texts = await Promise.all(
        entries.map(async (entry) =>
          new TextDecoder().decode(await files.read(entry)),
        ),
      );
      seen.push(texts);
      if (held !== null)
        await Promise.race([
          held,
          new Promise((done) =>
            signal.addEventListener("abort", done, { once: true }),
          ),
        ]);
      const found = new Map<string, BuiltEntry>();
      for (const [at, entry] of entries.entries()) {
        try {
          found.set(entry, {
            kind: "built",
            module: await moduleOf(files, texts[at]!),
            needs: [],
          });
        } catch (error) {
          found.set(entry, {
            kind: "refused",
            why: (error as Error).message,
            needs: [],
          });
        }
      }
      return { kind: "built", entries: found, notes: [] };
    } finally {
      running -= 1;
    }
  };
  return {
    build,
    seen,
    running: () => running,
    most: () => most,
    hold: () => {
      let release = (): void => {};
      held = new Promise((done) => {
        release = () => {
          held = null;
          done();
        };
      });
      return release;
    },
  };
};

const drain = async (): Promise<void> => {
  for (let turn = 0; turn < 2_000; turn += 1) await Promise.resolve();
};

const write = (files: Files, path: string, text: string): Promise<void> =>
  files.writeAtomic(path, new TextEncoder().encode(text));

type Planted = {
  readonly files: Files;
  readonly clock: ManualClock;
  readonly builds: Builds;
  readonly code: Code;
  readonly stop: AbortController;
};

const planted = async (
  extra: Readonly<Record<string, string>>,
  provided: readonly Toolkit[],
  folders: readonly string[],
): Promise<Planted> => {
  const fake = fakeWorld(FAKE_START);
  const files = fake.files;
  await write(
    files,
    "/code/toolkits/shelf.ts",
    toolkitFile("shelf", ["peek", "count"], null),
  );
  await write(files, "/code/roles/gardener.ts", roleFile("gardener", []));
  await write(
    files,
    "/code/roles/builder.ts",
    roleFile("builder", ["shelf.peek"]),
  );
  for (const [path, text] of Object.entries(extra))
    await write(files, path, text);
  const builds = fakeBuild(files);
  const stop = new AbortController();
  const loaded = await loadCode(
    { files, clock: fake.clock },
    builds.build,
    async () => folders,
    provided,
    stop.signal,
  );
  if (loaded.kind === "refused") throw new Error(loaded.why);
  return { files, clock: fake.clock, builds, code: loaded.code, stop };
};

const beat = async (clock: ManualClock): Promise<void> => {
  clock.advance(BEAT_MS);
  await drain();
};

const refusalsIn = (state: CodeState): readonly string[] =>
  state.folders.flatMap((folder) =>
    folder.kind === "refused"
      ? [folder.why]
      : folder.refused.map(
          (one) => `${folder.folder.path}/${one.name}: ${one.why}`,
        ),
  );

const shapeOf = (state: CodeState): readonly (readonly string[])[] =>
  state.folders.map((folder) => [
    folder.folder.kind,
    folder.folder.path,
    folder.kind,
  ]);

const builderCalls = (registry: Registry): readonly string[] =>
  registry.listing(RoleId.spelled("builder")).map((one) => one.call);

describe("the loader", () => {
  test("starts with the registry loadRegistry answers for the same code", async () => {
    const stop = new AbortController();
    const world = realWorld();
    const loaded = await loadCode(
      world,
      async (_code, entries) => ({
        kind: "built",
        entries: new Map(
          await Promise.all(
            entries.map(
              async (entry) =>
                [
                  entry,
                  { kind: "built", module: await import(entry), needs: [] },
                ] as const,
            ),
          ),
        ),
        notes: [],
      }),
      async () => [ACCEPTANCE],
      DERIVED_PROVIDED,
      stop.signal,
    );
    stop.abort();
    const direct = await loadRegistry(
      world.files,
      (path) => import(path),
      [ACCEPTANCE],
      DERIVED_PROVIDED,
    );
    if (loaded.kind === "refused" || direct.kind === "refused")
      throw new Error("the acceptance code did not load");
    expect([loaded.code.now().roles(), loaded.code.state().kind]).toEqual([
      direct.registry.roles(),
      "current",
    ]);
    expect(loaded.code.now().listing(RoleId.spelled("builder"))).toEqual(
      direct.registry.listing(RoleId.spelled("builder")),
    );
  });

  test("a role edited to pick one more call is served after the next beat, heard once, and current", async () => {
    const { files, clock, code, stop } = await planted({}, [], ["/code"]);
    const heard: Registry[] = [];
    code.watch((registry) => heard.push(registry), stop.signal);
    await write(
      files,
      "/code/roles/builder.ts",
      roleFile("builder", ["shelf.peek", "shelf.count"]),
    );
    await beat(clock);
    await beat(clock);
    stop.abort();
    expect([builderCalls(code.now()), heard.length, code.state().kind]).toEqual(
      [["shelf.peek", "shelf.count"], 1, "current"],
    );
  });

  test("a broken edit keeps the last good registry and says which file; the next good edit swaps in and clears it", async () => {
    const { files, clock, code, stop } = await planted({}, [], ["/code"]);
    const refusals: string[] = [];
    const breakWith = async (path: string, text: string): Promise<void> => {
      await write(files, path, text);
      await beat(clock);
      refusals.push(...refusalsIn(code.state()));
      expect(builderCalls(code.now())).toEqual(["shelf.peek"]);
    };
    await breakWith("/code/roles/builder.ts", "{ not code");
    await breakWith(
      "/code/roles/builder.ts",
      roleFile("builder", ["shelf.nope"]),
    );
    await write(
      files,
      "/code/roles/builder.ts",
      roleFile("builder", ["shelf.peek"]),
    );
    await breakWith(
      "/code/toolkits/again.ts",
      toolkitFile("shelf", ["peek"], null),
    );
    await files.remove("/code/toolkits/again.ts");
    await write(
      files,
      "/code/roles/builder.ts",
      roleFile("builder", ["shelf.count"]),
    );
    await beat(clock);
    stop.abort();
    expect(refusals.map((why) => why.split(":")[0])).toEqual([
      "/code/roles/builder.ts",
      "/code/roles/builder.ts",
      "/code/toolkits/again.ts and /code/toolkits/shelf.ts are both the toolkit shelf",
    ]);
    expect([builderCalls(code.now()), code.state().kind]).toEqual([
      ["shelf.count"],
      "current",
    ]);
  });

  test("reads building while a build runs; changes made meanwhile end in one more build of the latest content, never two at once", async () => {
    const { files, clock, builds, code, stop } = await planted(
      {},
      [],
      ["/code"],
    );
    const release = builds.hold();
    await write(
      files,
      "/code/roles/builder.ts",
      roleFile("builder", ["shelf.count"]),
    );
    await beat(clock);
    const during = code.state().kind;
    await write(
      files,
      "/code/roles/builder.ts",
      roleFile("builder", ["shelf.peek", "shelf.count"]),
    );
    await beat(clock);
    await write(
      files,
      "/code/roles/builder.ts",
      roleFile("builder", ["shelf.count", "shelf.peek"]),
    );
    await beat(clock);
    const whileHeld = builds.seen.length;
    release();
    await drain();
    const between = builderCalls(code.now());
    await beat(clock);
    await beat(clock);
    stop.abort();
    expect([
      during,
      whileHeld,
      between,
      builds.seen.length,
      builds.most(),
    ]).toEqual(["building", 2, ["shelf.count"], 3, 1]);
    expect([builderCalls(code.now()), code.state().kind]).toEqual([
      ["shelf.count", "shelf.peek"],
      "current",
    ]);
  });

  test("a file changed after a beat looked but before the build read it is built again on a later beat, even once it is put back as that beat saw it", async () => {
    const fake = fakeWorld(FAKE_START);
    const files = fake.files;
    await write(
      files,
      "/code/toolkits/shelf.ts",
      toolkitFile("shelf", ["peek", "count"], null),
    );
    await write(files, "/code/roles/gardener.ts", roleFile("gardener", []));
    await write(
      files,
      "/code/roles/builder.ts",
      roleFile("builder", ["shelf.peek"]),
    );
    const builds = fakeBuild(files);
    let meanwhile: string | null = null;
    const build: Build = async (folder, entries, signal) => {
      const text = meanwhile;
      meanwhile = null;
      if (text !== null) await write(files, "/code/roles/builder.ts", text);
      return builds.build(folder, entries, signal);
    };
    const stop = new AbortController();
    const loaded = await loadCode(
      { files, clock: fake.clock },
      build,
      async () => ["/code"],
      [],
      stop.signal,
    );
    if (loaded.kind === "refused") throw new Error(loaded.why);
    const looked = roleFile("builder", ["shelf.count"]);
    await write(files, "/code/roles/builder.ts", looked);
    meanwhile = roleFile("builder", ["shelf.peek", "shelf.count"]);
    await beat(fake.clock);
    const read = builderCalls(loaded.code.now());
    await write(files, "/code/roles/builder.ts", looked);
    await beat(fake.clock);
    await beat(fake.clock);
    stop.abort();
    expect([read, builderCalls(loaded.code.now())]).toEqual([
      ["shelf.peek", "shelf.count"],
      ["shelf.count"],
    ]);
  });

  test("a file changed while the first build read it is built again on the next beat", async () => {
    const fake = fakeWorld(FAKE_START);
    const files = fake.files;
    await write(
      files,
      "/code/toolkits/shelf.ts",
      toolkitFile("shelf", ["peek", "count"], null),
    );
    await write(files, "/code/roles/gardener.ts", roleFile("gardener", []));
    await write(
      files,
      "/code/roles/builder.ts",
      roleFile("builder", ["shelf.peek"]),
    );
    const builds = fakeBuild(files);
    let meanwhile: string | null = roleFile("builder", [
      "shelf.peek",
      "shelf.count",
    ]);
    const build: Build = async (folder, entries, signal) => {
      const built = await builds.build(folder, entries, signal);
      const text = meanwhile;
      meanwhile = null;
      if (text !== null) await write(files, "/code/roles/builder.ts", text);
      return built;
    };
    const stop = new AbortController();
    const loaded = await loadCode(
      { files, clock: fake.clock },
      build,
      async () => ["/code"],
      [],
      stop.signal,
    );
    if (loaded.kind === "refused") throw new Error(loaded.why);
    const first = builderCalls(loaded.code.now());
    await beat(fake.clock);
    stop.abort();
    expect([first, builderCalls(loaded.code.now())]).toEqual([
      ["shelf.peek"],
      ["shelf.peek", "shelf.count"],
    ]);
  });

  test("a file saved wrong and saved back while a build read it is built again on the next beat, so what serves is what is on disk", async () => {
    const fake = fakeWorld(FAKE_START);
    const files = fake.files;
    const looked = roleFile("builder", ["shelf.peek"]);
    await write(
      files,
      "/code/toolkits/shelf.ts",
      toolkitFile("shelf", ["peek", "count"], null),
    );
    await write(files, "/code/roles/gardener.ts", roleFile("gardener", []));
    await write(files, "/code/roles/builder.ts", looked);
    const builds = fakeBuild(files);
    let wrong: string | null = null;
    const build: Build = async (folder, entries, signal) => {
      const text = wrong;
      wrong = null;
      if (text === null) return builds.build(folder, entries, signal);
      await write(files, "/code/roles/builder.ts", text);
      const built = await builds.build(folder, entries, signal);
      await write(files, "/code/roles/builder.ts", looked);
      return built;
    };
    const stop = new AbortController();
    const loaded = await loadCode(
      { files, clock: fake.clock },
      build,
      async () => ["/code"],
      [],
      stop.signal,
    );
    if (loaded.kind === "refused") throw new Error(loaded.why);
    wrong = roleFile("builder", ["shelf.count"]);
    await write(
      files,
      "/code/roles/gardener.ts",
      roleFile("gardener", ["shelf.peek"]),
    );
    await loaded.code.reread();
    const read = builderCalls(loaded.code.now());
    await beat(fake.clock);
    stop.abort();
    expect([read, builderCalls(loaded.code.now())]).toEqual([
      ["shelf.count"],
      ["shelf.peek"],
    ]);
  });

  test("reread builds the folders as they are now and resolves once that build serves, with no beat, and a beat with nothing new after it builds nothing", async () => {
    const { files, clock, builds, code, stop } = await planted(
      {},
      [],
      ["/code"],
    );
    await write(
      files,
      "/code/roles/builder.ts",
      roleFile("builder", ["shelf.peek", "shelf.count"]),
    );
    await code.reread();
    const served = builderCalls(code.now());
    const built = builds.seen.length;
    await beat(clock);
    stop.abort();
    expect([
      served,
      code.state().kind,
      builds.seen.length - built,
      builds.most(),
    ]).toEqual([["shelf.peek", "shelf.count"], "current", 0, 1]);
  });

  test("a beat still looking when a file is saved and reread builds nothing after the reread answers", async () => {
    const fake = fakeWorld(FAKE_START);
    const looking = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    let holds = false;
    const files: Files = {
      ...fake.files,
      stamp: async (path) => {
        const stamp = await fake.files.stamp(path);
        if (holds && path === "/code/roles/builder.ts") {
          holds = false;
          looking.resolve();
          await release.promise;
        }
        return stamp;
      },
    };
    await write(files, "/code/toolkits/shelf.ts", SHELF);
    await write(files, "/code/roles/gardener.ts", roleFile("gardener", []));
    await write(
      files,
      "/code/roles/builder.ts",
      roleFile("builder", ["shelf.peek"]),
    );
    const builds = fakeBuild(files);
    const stop = new AbortController();
    const loaded = await loadCode(
      { files, clock: fake.clock },
      builds.build,
      async () => ["/code"],
      [],
      stop.signal,
    );
    if (loaded.kind === "refused") throw new Error(loaded.why);
    const { code } = loaded;
    const before = builds.seen.length;
    holds = true;
    fake.clock.advance(BEAT_MS);
    await looking.promise;
    await write(
      files,
      "/code/roles/builder.ts",
      roleFile("builder", ["shelf.count"]),
    );
    const reread = code.reread();
    await drain();
    release.resolve();
    await reread;
    const answered = [builderCalls(code.now()), code.state().kind];
    await beat(fake.clock);
    await beat(fake.clock);
    stop.abort();
    expect([answered, builds.seen.length - before]).toEqual([
      [["shelf.count"], "current"],
      1,
    ]);
  });

  test("a file saved while a build runs is built once more by the reread that follows, and no beat after it builds again", async () => {
    const { files, clock, builds, code, stop } = await planted(
      {},
      [],
      ["/code"],
    );
    const before = builds.seen.length;
    const release = builds.hold();
    await write(
      files,
      "/code/roles/gardener.ts",
      roleFile("gardener", ["shelf.peek"]),
    );
    await beat(clock);
    await write(
      files,
      "/code/roles/builder.ts",
      roleFile("builder", ["shelf.count"]),
    );
    const reread = code.reread();
    await drain();
    release();
    await reread;
    const answered = [builderCalls(code.now()), code.state().kind];
    await beat(clock);
    await beat(clock);
    stop.abort();
    expect([answered, builds.seen.length - before]).toEqual([
      [["shelf.count"], "current"],
      2,
    ]);
  });

  test("reread with nothing new since the last build builds nothing, and serves what it served", async () => {
    const { builds, code, stop } = await planted({}, [], ["/code"]);
    const built = builds.seen.length;
    await code.reread();
    await code.reread();
    stop.abort();
    expect([
      builds.seen.length - built,
      builderCalls(code.now()),
      code.state().kind,
    ]).toEqual([0, ["shelf.peek"], "current"]);
  });

  test("a hundred beats with no change build nothing and stay current", async () => {
    const { clock, builds, code, stop } = await planted({}, [], ["/code"]);
    for (let beats = 0; beats < 100; beats += 1) await beat(clock);
    stop.abort();
    expect([builds.seen.length, code.state().kind]).toEqual([1, "current"]);
  });

  test("a beat with no change reads no file's content, and a change reads only the file that changed", async () => {
    const fake = fakeWorld(FAKE_START);
    const reads: string[] = [];
    const files: Files = {
      ...fake.files,
      read: (path) => {
        reads.push(path);
        return fake.files.read(path);
      },
    };
    await write(
      files,
      "/code/toolkits/shelf.ts",
      toolkitFile("shelf", ["peek"], null),
    );
    await write(files, "/code/roles/gardener.ts", roleFile("gardener", []));
    await write(files, "/code/notes/long.md", "notes");
    const stop = new AbortController();
    const loaded = await loadCode(
      { files, clock: fake.clock },
      fakeBuild(fake.files).build,
      async () => ["/code"],
      [],
      stop.signal,
    );
    reads.length = 0;
    for (let beats = 0; beats < 10; beats += 1) await beat(fake.clock);
    const quiet = [...reads];
    await write(files, "/code/notes/long.md", "notes, changed");
    await beat(fake.clock);
    stop.abort();
    expect([loaded.kind, quiet, reads]).toEqual([
      "loaded",
      [],
      ["/code/notes/long.md"],
    ]);
  });

  test("editing only a helper a toolkit imports reloads the tool under the same id and call names", async () => {
    const { files, clock, code, stop } = await planted(
      {
        "/code/lib/says.txt": "Counts the shelf.",
        "/code/toolkits/shelf.ts": toolkitFile(
          "shelf",
          ["peek", "count"],
          "/code/lib/says.txt",
        ),
      },
      [],
      ["/code"],
    );
    await write(files, "/code/lib/says.txt", "Counts every item on the shelf.");
    await beat(clock);
    stop.abort();
    expect([
      code.now().toolkit(ToolkitId.spelled("shelf"))?.id,
      code.now().tool(CallName.spelled("shelf.count"))?.says,
    ]).toEqual(["shelf", "Counts every item on the shelf."]);
  });

  test("a toolkit the daemon provides is held after a reload as before it", async () => {
    const lamp = defineToolkit({
      id: "lamp",
      name: "Lamp",
      needs: "Needs nothing beside it.",
      jobs: [],
      settings: [],
      secrets: [],
      tools: {
        light: {
          says: "Lights the lamp.",
          input: {},
          onlyReads: false,
          calledBy: "anyone",
          call: async () => done("lit", true),
        },
      },
      listens: [],
      words: {},
      publishes: {},
      base: true,
      supervises: null,
      skills: [],
      components: {},
      results: [],
      ended: async () => {},
    });
    const { files, clock, code, stop } = await planted({}, [lamp], ["/code"]);
    const before = builderCalls(code.now());
    await write(
      files,
      "/code/roles/builder.ts",
      roleFile("builder", ["shelf.count"]),
    );
    await beat(clock);
    stop.abort();
    expect([
      before,
      builderCalls(code.now()),
      code.now().tool(CallName.spelled("lamp.light"))?.says,
    ]).toEqual([
      ["shelf.peek", "lamp.light"],
      ["shelf.count", "lamp.light"],
      "Lights the lamp.",
    ]);
  });

  test("aborting ends the loader within a beat: no timer left armed, the running build is cancelled and swaps nothing in", async () => {
    const { files, clock, builds, code, stop } = await planted(
      {},
      [],
      ["/code"],
    );
    const release = builds.hold();
    await write(
      files,
      "/code/roles/builder.ts",
      roleFile("builder", ["shelf.count"]),
    );
    await beat(clock);
    const building = builds.running();
    stop.abort();
    await drain();
    release();
    await drain();
    expect([
      building,
      builds.running(),
      clock.pending(),
      builderCalls(code.now()),
    ]).toEqual([1, 0, [], ["shelf.peek"]]);
  });

  test("stopping between beats leaves no timer armed", async () => {
    const { clock, stop } = await planted({}, [], ["/code"]);
    const armed = clock.pending();
    stop.abort();
    await drain();
    expect([armed, clock.pending()]).toEqual([[BEAT_MS], []]);
  });
});

describe("the loader over your folder beside the shipped one", () => {
  const BOTH = ["/code", "/mine"];
  const LAMP = toolkitFile("lamp", ["on"], null);
  const LIGHTER = roleFile("lighter", ["lamp.on", "shelf.peek"]);
  const lighterCalls = (registry: Registry): readonly string[] =>
    registry.listing(RoleId.spelled("lighter")).map((one) => one.call);

  test("the shipped role omits a personal base toolkit and follows changes to the shipped code", async () => {
    const { files, clock, code, stop } = await planted(
      { "/mine/toolkits/lamp.ts": toolkitFile("lamp", ["on"], null, true) },
      [],
      BOTH,
    );
    expect(builderCalls(code.now())).toEqual(["shelf.peek", "lamp.on"]);
    expect(builderCalls(code.shipped())).toEqual(["shelf.peek"]);
    await write(
      files,
      "/code/roles/builder.ts",
      roleFile("builder", ["shelf.count"]),
    );
    await beat(clock);
    stop.abort();
    expect(builderCalls(code.now())).toEqual(["shelf.count", "lamp.on"]);
    expect(builderCalls(code.shipped())).toEqual(["shelf.count"]);
  });

  test("an entry of your folder refused at the start, by a broken file or by an id the shipped folder holds, is refused by name while the shipped code loads, and the refusal is kept in words for your folder alone", async () => {
    const broken = await planted(
      { "/mine/toolkits/lamp.ts": "{ not code" },
      [],
      BOTH,
    );
    const clash = await planted(
      { "/mine/toolkits/shelf.ts": toolkitFile("shelf", ["peek"], null) },
      [],
      BOTH,
    );
    broken.stop.abort();
    clash.stop.abort();
    expect([
      builderCalls(broken.code.now()),
      builderCalls(clash.code.now()),
    ]).toEqual([["shelf.peek"], ["shelf.peek"]]);
    expect([broken.code.state().kind, shapeOf(broken.code.state())]).toEqual([
      "current",
      [
        ["shipped", "/code", "current"],
        ["yours", "/mine", "current"],
      ],
    ]);
    expect([
      refusalsIn(broken.code.state()).map((why) => why.split(":")[0]),
      refusalsIn(clash.code.state()),
    ]).toEqual([
      ["/mine/toolkits/lamp.ts"],
      [
        "/mine/toolkits/shelf.ts: has the id shelf, as a toolkit of Tend's own does: give it an id of its own",
      ],
    ]);
  });

  test("a later fix in your folder loads after the next beat, with no restart, heard once, and every folder is current", async () => {
    const { files, clock, code, stop } = await planted(
      { "/mine/toolkits/lamp.ts": "{ not code" },
      [],
      BOTH,
    );
    const heard: Registry[] = [];
    code.watch((registry) => heard.push(registry), stop.signal);
    await write(files, "/mine/toolkits/lamp.ts", LAMP);
    await write(files, "/mine/roles/lighter.ts", LIGHTER);
    await beat(clock);
    stop.abort();
    expect([
      lighterCalls(code.now()),
      builderCalls(code.now()),
      heard.length,
      code.state().kind,
      shapeOf(code.state()),
    ]).toEqual([
      ["lamp.on", "shelf.peek"],
      ["shelf.peek"],
      1,
      "current",
      [
        ["shipped", "/code", "current"],
        ["yours", "/mine", "current"],
      ],
    ]);
  });

  test("two toolkits of yours with one id are both refused naming both, whether the second arrives while the first serves or both are there at the start", async () => {
    const { files, clock, code, stop } = await planted(
      { "/mine/toolkits/lamp.ts": LAMP, "/mine/roles/lighter.ts": LIGHTER },
      [],
      BOTH,
    );
    await write(
      files,
      "/mine/toolkits/torch/index.ts",
      toolkitFile("lamp", ["off"], null),
    );
    await beat(clock);
    stop.abort();
    const fresh = await planted(
      {
        "/mine/toolkits/lamp.ts": LAMP,
        "/mine/roles/lighter.ts": LIGHTER,
        "/mine/toolkits/torch/index.ts": toolkitFile("lamp", ["off"], null),
      },
      [],
      BOTH,
    );
    fresh.stop.abort();
    const both = [
      "/mine/roles/lighter.ts: lighter picks lamp.on, and toolkits/lamp.ts, which holds it, is refused",
      "/mine/toolkits/lamp.ts: toolkits/lamp.ts and toolkits/torch both have the id lamp: give each an id of its own",
      "/mine/toolkits/torch: toolkits/lamp.ts and toolkits/torch both have the id lamp: give each an id of its own",
    ];
    expect([
      code.now().tool(CallName.spelled("lamp.off")),
      refusalsIn(code.state()),
      refusalsIn(fresh.code.state()),
    ]).toEqual([null, both, both]);
  });

  test("an edit to plugins.lock alone is read on the next beat: a line written for a newer interface refuses what it placed, with no code file touched", async () => {
    const { files, clock, code, stop } = await planted(
      { "/mine/toolkits/lamp.ts": LAMP },
      [],
      BOTH,
    );
    const line = {
      name: "Lamps",
      version: "1.0.0",
      writtenFor: SDK_INTERFACE + 1,
      source: { kind: "folder", path: "/plugins/lamps" },
      toolkits: ["lamp"],
      roles: [],
      files: ["toolkits/lamp.ts"],
      sha256: "ab".repeat(32),
    };
    await write(
      files,
      "/mine/plugins.lock",
      JSON.stringify({ plugins: [line] }),
    );
    await beat(clock);
    stop.abort();
    expect(refusalsIn(code.state()).map((why) => why.split(":")[0])).toEqual([
      "/mine/toolkits/lamp.ts",
    ]);
  });

  test("a broken edit in your folder keeps the last good version of the entry that broke, and says so for that entry alone", async () => {
    const { files, clock, code, stop } = await planted(
      { "/mine/toolkits/lamp.ts": LAMP, "/mine/roles/lighter.ts": LIGHTER },
      [],
      BOTH,
    );
    const heard: Registry[] = [];
    code.watch((registry) => heard.push(registry), stop.signal);
    await write(
      files,
      "/mine/roles/lighter.ts",
      roleFile("lighter", ["lamp.off"]),
    );
    await beat(clock);
    stop.abort();
    expect([
      lighterCalls(code.now()),
      heard.length,
      shapeOf(code.state()),
      refusalsIn(code.state()),
    ]).toEqual([
      ["lamp.on", "shelf.peek"],
      1,
      [
        ["shipped", "/code", "current"],
        ["yours", "/mine", "current"],
      ],
      [
        "/mine/roles/lighter.ts: lighter picks lamp.off, which no toolkit has; the last version that loaded runs until this one does",
      ],
    ]);
  });

  test("an entry of yours that served, edited into one that does not build, is listed refused and its last good version serves on; an entry edited beside it serves its new version, and the next good edit clears the refusal", async () => {
    const { files, clock, code, stop } = await planted(
      {
        "/mine/toolkits/lamp.ts": LAMP,
        "/mine/roles/lighter.ts": LIGHTER,
        "/mine/toolkits/bell.ts": toolkitFile("bell", ["ring"], null),
      },
      [],
      BOTH,
    );
    const heard: Registry[] = [];
    code.watch((registry) => heard.push(registry), stop.signal);
    await write(files, "/mine/toolkits/lamp.ts", "{ not code");
    await write(
      files,
      "/mine/toolkits/bell.ts",
      toolkitFile("bell", ["ring", "chime"], null),
    );
    await beat(clock);
    const refused = (state: CodeState) =>
      state.folders.flatMap((line) =>
        line.kind === "current"
          ? line.refused.map((one) => [
              one.name,
              one.why.endsWith(
                "; the last version that loaded runs until this one does",
              ),
            ])
          : [[line.why]],
      );
    const broken = [
      lighterCalls(code.now()),
      code.now().tool(CallName.spelled("bell.chime")) !== null,
      heard.length,
      refused(code.state()),
    ];
    await write(
      files,
      "/mine/toolkits/lamp.ts",
      toolkitFile("lamp", ["on", "off"], null),
    );
    await beat(clock);
    stop.abort();
    expect([
      broken,
      code.now().tool(CallName.spelled("lamp.off")) !== null,
      refused(code.state()),
      code.state().kind,
    ]).toEqual([
      [["lamp.on", "shelf.peek"], true, 1, [["toolkits/lamp.ts", true]]],
      true,
      [],
      "current",
    ] as never);
  });

  test("a build that answers for a path your folder does not list, importing a refused entry, still ends: the refusals are said and the rest loads", async () => {
    const { files, clock } = fakeWorld(FAKE_START);
    for (const [path, text] of Object.entries({
      "/code/toolkits/shelf.ts": SHELF,
      "/code/roles/gardener.ts": roleFile("gardener", []),
      "/mine/toolkits/lamp.ts": LAMP,
      "/mine/toolkits/broken.ts": "{ not code",
      "/mine/toolkits/fan.ts": toolkitFile("fan", ["spin"], null),
    }))
      await write(files, path, text);
    const { build } = fakeBuild(files);
    let listings = 0;
    const stop = new AbortController();
    const loaded = await loadCode(
      {
        files: {
          ...files,
          list: async (path) => {
            listings += 1;
            if (listings > 1_000) throw new Error("the load never ends");
            return files.list(path);
          },
        },
        clock,
      },
      async (folder, entries, signal) => {
        const answer = await build(folder, entries, signal);
        if (answer.kind === "refused") return answer;
        const found = new Map(answer.entries);
        const fan = found.get("/mine/toolkits/fan.ts");
        if (fan !== undefined) {
          found.delete("/mine/toolkits/fan.ts");
          found.set("/mine/lib/fan.ts", {
            ...fan,
            needs: ["/mine/toolkits/broken.ts"],
          });
        }
        return { ...answer, entries: found };
      },
      async () => BOTH,
      [],
      stop.signal,
    );
    stop.abort();
    if (loaded.kind === "refused") throw new Error(loaded.why);
    expect([
      refusalsIn(loaded.code.state()),
      loaded.code.now().tool(CallName.spelled("lamp.on")) !== null,
    ]).toEqual([
      [
        expect.stringMatching(/^\/mine\/toolkits\/broken\.ts: /),
        "/mine/toolkits/fan.ts: does not default-export a toolkit made by defineToolkit",
      ],
      true,
    ]);
  });

  test("each folder's line says what runs from it: its roles by id and toolkits by name when current, what still runs from it after a broken edit, and nothing when refused from the start", async () => {
    const holdsOf = (state: CodeState) =>
      state.folders.map((folder) => [folder.folder.path, folder.holds]);
    const empty = await planted(
      { "/mine/toolkits/lamp.ts": "{ not code" },
      [],
      BOTH,
    );
    const { files, clock, code, stop } = await planted(
      { "/mine/toolkits/lamp.ts": LAMP, "/mine/roles/lighter.ts": LIGHTER },
      [],
      BOTH,
    );
    empty.stop.abort();
    const loaded = holdsOf(code.state());
    await write(
      files,
      "/mine/roles/lighter.ts",
      roleFile("lighter", ["lamp.off"]),
    );
    await beat(clock);
    stop.abort();
    expect([
      holdsOf(empty.code.state()),
      loaded,
      holdsOf(code.state()),
    ]).toEqual([
      [
        [
          "/code",
          { roles: ["builder", "gardener"], toolkits: ["Toolkit shelf"] },
        ],
        ["/mine", { roles: [], toolkits: [] }],
      ],
      [
        [
          "/code",
          { roles: ["builder", "gardener"], toolkits: ["Toolkit shelf"] },
        ],
        ["/mine", { roles: ["lighter"], toolkits: ["Toolkit lamp"] }],
      ],
      [
        [
          "/code",
          { roles: ["builder", "gardener"], toolkits: ["Toolkit shelf"] },
        ],
        ["/mine", { roles: ["lighter"], toolkits: ["Toolkit lamp"] }],
      ],
    ] as never);
  });

  test("a refused change to the shipped folder keeps the last good code running, yours in it, and says so for the shipped folder", async () => {
    const { files, clock, code, stop } = await planted(
      { "/mine/toolkits/lamp.ts": LAMP, "/mine/roles/lighter.ts": LIGHTER },
      [],
      BOTH,
    );
    await write(files, "/code/roles/builder.ts", "{ not code");
    await beat(clock);
    stop.abort();
    expect([
      builderCalls(code.now()),
      lighterCalls(code.now()),
      shapeOf(code.state()),
    ]).toEqual([
      ["shelf.peek"],
      ["lamp.on", "shelf.peek"],
      [
        ["shipped", "/code", "refused"],
        ["yours", "/mine", "current"],
      ],
    ]);
    expect(refusalsIn(code.state()).map((why) => why.split(":")[0])).toEqual([
      "/code/roles/builder.ts",
    ]);
  });

  test("the shipped folder refused at the start refuses the load, naming its file", async () => {
    const fake = fakeWorld(FAKE_START);
    await write(fake.files, "/code/toolkits/shelf.ts", "{ not code");
    await write(
      fake.files,
      "/code/roles/gardener.ts",
      roleFile("gardener", []),
    );
    await write(fake.files, "/mine/toolkits/lamp.ts", LAMP);
    const stop = new AbortController();
    const loaded = await loadCode(
      { files: fake.files, clock: fake.clock },
      fakeBuild(fake.files).build,
      async () => BOTH,
      [],
      stop.signal,
    );
    stop.abort();
    expect(
      loaded.kind === "refused" ? loaded.why.split(":")[0] : loaded.kind,
    ).toBe("/code/toolkits/shelf.ts");
  });

  test("each folder is built on its own, the shipped one first", async () => {
    const { builds, stop } = await planted(
      { "/mine/toolkits/lamp.ts": LAMP },
      [],
      BOTH,
    );
    stop.abort();
    expect(builds.seen.map((texts) => texts.length)).toEqual([3, 1]);
  });
});

describe("the loader asks which folders on every beat", () => {
  const LAMP = toolkitFile("lamp", ["on"], null);
  const LIGHTER = roleFile("lighter", ["lamp.on"]);
  const roleIds = (code: Code): readonly string[] =>
    code
      .now()
      .roles()
      .map((role) => role.id);

  const recorded = (files: Files, touched: string[]): Files =>
    new Proxy(files, {
      get: (target, name) => {
        const value: unknown = Reflect.get(target, name);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => {
          if (typeof args[0] === "string") touched.push(args[0]);
          return Reflect.apply(value, target, args);
        };
      },
    });

  const sown = async (): Promise<{
    readonly fake: ReturnType<typeof fakeWorld>;
    readonly asked: { folders: readonly string[] };
  }> => {
    const fake = fakeWorld(FAKE_START);
    await write(
      fake.files,
      "/code/toolkits/shelf.ts",
      toolkitFile("shelf", ["peek"], null),
    );
    await write(
      fake.files,
      "/code/roles/gardener.ts",
      roleFile("gardener", []),
    );
    await write(fake.files, "/mine/toolkits/lamp.ts", LAMP);
    await write(fake.files, "/mine/roles/lighter.ts", LIGHTER);
    await write(fake.files, "/other/roles/broken.ts", "{ not code");
    return { fake, asked: { folders: ["/code"] } };
  };

  test("a folder added to the list is joined on the next beat and heard; taken off it again, its roles are gone", async () => {
    const { fake, asked } = await sown();
    const stop = new AbortController();
    const loaded = await loadCode(
      { files: fake.files, clock: fake.clock },
      fakeBuild(fake.files).build,
      async () => asked.folders,
      [],
      stop.signal,
    );
    if (loaded.kind === "refused") throw new Error(loaded.why);
    const heard: Registry[] = [];
    loaded.code.watch((registry) => heard.push(registry), stop.signal);
    const alone = roleIds(loaded.code);
    asked.folders = ["/code", "/mine"];
    await beat(fake.clock);
    const joined = [roleIds(loaded.code), shapeOf(loaded.code.state())];
    asked.folders = ["/code"];
    await beat(fake.clock);
    stop.abort();
    expect([
      alone,
      joined,
      roleIds(loaded.code),
      heard.length,
      shapeOf(loaded.code.state()),
    ]).toEqual([
      ["gardener"],
      [
        ["gardener", "lighter"],
        [
          ["shipped", "/code", "current"],
          ["yours", "/mine", "current"],
        ],
      ],
      ["gardener"],
      2,
      [["shipped", "/code", "current"]],
    ]);
  });

  test("a build the list changed under is not served: the code that ran keeps running, and the next beat builds what is asked now", async () => {
    const { fake, asked } = await sown();
    await write(fake.files, "/third/roles/third.ts", roleFile("third", []));
    const builds = fakeBuild(fake.files);
    const stop = new AbortController();
    const loaded = await loadCode(
      { files: fake.files, clock: fake.clock },
      builds.build,
      async () => asked.folders,
      [],
      stop.signal,
    );
    if (loaded.kind === "refused") throw new Error(loaded.why);
    const heard: (readonly string[])[] = [];
    loaded.code.watch(
      (registry) => heard.push(registry.roles().map((role) => role.id)),
      stop.signal,
    );
    asked.folders = ["/code", "/mine"];
    const release = builds.hold();
    await beat(fake.clock);
    asked.folders = ["/code", "/third"];
    release();
    await drain();
    const after = [roleIds(loaded.code), loaded.code.state().kind, [...heard]];
    await beat(fake.clock);
    stop.abort();
    expect([after, roleIds(loaded.code), heard]).toEqual([
      [["gardener"], "current", []],
      ["gardener", "third"],
      [["gardener", "third"]],
    ]);
  });

  test("the first load the list changed under is built again for what is asked now, and the daemon starts on that", async () => {
    const { fake, asked } = await sown();
    await write(fake.files, "/third/roles/third.ts", roleFile("third", []));
    const builds = fakeBuild(fake.files);
    const stop = new AbortController();
    asked.folders = ["/code", "/mine"];
    const release = builds.hold();
    const loading = loadCode(
      { files: fake.files, clock: fake.clock },
      builds.build,
      async () => asked.folders,
      [],
      stop.signal,
    );
    await drain();
    asked.folders = ["/code", "/third"];
    release();
    const loaded = await loading;
    stop.abort();
    expect(
      loaded.kind === "loaded"
        ? [
            roleIds(loaded.code),
            loaded.code.state().folders.map((line) => line.folder.path),
          ]
        : loaded,
    ).toEqual([
      ["gardener", "third"],
      ["/code", "/third"],
    ]);
  });

  test("a build the list changed under, and changed back to before the next beat, is built again on that beat", async () => {
    const { fake, asked } = await sown();
    await write(fake.files, "/third/roles/third.ts", roleFile("third", []));
    const builds = fakeBuild(fake.files);
    const stop = new AbortController();
    const loaded = await loadCode(
      { files: fake.files, clock: fake.clock },
      builds.build,
      async () => asked.folders,
      [],
      stop.signal,
    );
    if (loaded.kind === "refused") throw new Error(loaded.why);
    asked.folders = ["/code", "/mine"];
    const release = builds.hold();
    await beat(fake.clock);
    asked.folders = ["/code", "/third"];
    release();
    await drain();
    asked.folders = ["/code", "/mine"];
    await beat(fake.clock);
    stop.abort();
    expect(roleIds(loaded.code)).toEqual(["gardener", "lighter"]);
  });

  test("asked for the shipped folder alone, the loader touches no path outside it, through the start and many beats", async () => {
    const { fake } = await sown();
    const touched: string[] = [];
    const files = recorded(fake.files, touched);
    const stop = new AbortController();
    const loaded = await loadCode(
      { files, clock: fake.clock },
      fakeBuild(files).build,
      async () => ["/code"],
      [],
      stop.signal,
    );
    for (let beats = 0; beats < 10; beats += 1) await beat(fake.clock);
    stop.abort();
    expect([
      loaded.kind,
      touched.length > 0,
      touched.filter((path) => path !== "/code" && !path.startsWith("/code/")),
    ]).toEqual(["loaded", true, []]);
  });

  test("a list changed to a folder whose entry is refused takes what joins, not the code that ran before, and names the entry in the new folder", async () => {
    const { fake, asked } = await sown();
    asked.folders = ["/code", "/mine"];
    const stop = new AbortController();
    const loaded = await loadCode(
      { files: fake.files, clock: fake.clock },
      fakeBuild(fake.files).build,
      async () => asked.folders,
      [],
      stop.signal,
    );
    if (loaded.kind === "refused") throw new Error(loaded.why);
    asked.folders = ["/code", "/other"];
    await beat(fake.clock);
    stop.abort();
    expect([
      roleIds(loaded.code),
      shapeOf(loaded.code.state()),
      refusalsIn(loaded.code.state()).map((why) => why.split(":")[0]),
    ]).toEqual([
      ["gardener"],
      [
        ["shipped", "/code", "current"],
        ["yours", "/other", "current"],
      ],
      ["/other/roles/broken.ts"],
    ]);
  });

  test("a folder named that is not there yet is refused, and joined on the beat after it appears", async () => {
    const { fake } = await sown();
    const stop = new AbortController();
    const loaded = await loadCode(
      { files: fake.files, clock: fake.clock },
      fakeBuild(fake.files).build,
      async () => ["/code", "/later"],
      [],
      stop.signal,
    );
    if (loaded.kind === "refused") throw new Error(loaded.why);
    const before = refusalsIn(loaded.code.state());
    await write(
      fake.files,
      "/later/roles/lighter.ts",
      roleFile("later", ["shelf.peek"]),
    );
    await beat(fake.clock);
    stop.abort();
    expect([before, roleIds(loaded.code), loaded.code.state().kind]).toEqual([
      ["/later does not exist: your folder holds toolkits/, roles/ or both"],
      ["gardener", "later"],
      "current",
    ]);
  });

  test("a folder named that is not there, taken off the list, leaves the shipped folder alone and current", async () => {
    const { fake, asked } = await sown();
    asked.folders = ["/code", "/later"];
    const stop = new AbortController();
    const loaded = await loadCode(
      { files: fake.files, clock: fake.clock },
      fakeBuild(fake.files).build,
      async () => asked.folders,
      [],
      stop.signal,
    );
    if (loaded.kind === "refused") throw new Error(loaded.why);
    const before = loaded.code.state().kind;
    asked.folders = ["/code"];
    await beat(fake.clock);
    stop.abort();
    expect([
      before,
      loaded.code.state().kind,
      shapeOf(loaded.code.state()),
    ]).toEqual(["refused", "current", [["shipped", "/code", "current"]]]);
  });

  test("taken off the list while the shipped folder is refused, your folder's roles are gone and the shipped code that ran is kept", async () => {
    const { fake, asked } = await sown();
    asked.folders = ["/code", "/mine"];
    const stop = new AbortController();
    const loaded = await loadCode(
      { files: fake.files, clock: fake.clock },
      fakeBuild(fake.files).build,
      async () => asked.folders,
      [],
      stop.signal,
    );
    if (loaded.kind === "refused") throw new Error(loaded.why);
    const heard: Registry[] = [];
    loaded.code.watch((registry) => heard.push(registry), stop.signal);
    await write(fake.files, "/code/roles/gardener.ts", "{ not code");
    await beat(fake.clock);
    const broken = roleIds(loaded.code);
    asked.folders = ["/code"];
    await beat(fake.clock);
    stop.abort();
    expect([
      broken,
      roleIds(loaded.code),
      heard.length,
      shapeOf(loaded.code.state()),
    ]).toEqual([
      ["gardener", "lighter"],
      ["gardener"],
      1,
      [["shipped", "/code", "refused"]],
    ]);
  });

  test("a folder named that holds neither toolkits/ nor roles/ is refused, and nothing under it is listed or read on the beats", async () => {
    const { fake } = await sown();
    await write(fake.files, "/big/photos/2019/one.raw", "a lot");
    const touched: string[] = [];
    const files = recorded(fake.files, touched);
    const stop = new AbortController();
    const loaded = await loadCode(
      { files, clock: fake.clock },
      fakeBuild(files).build,
      async () => ["/code", "/big"],
      [],
      stop.signal,
    );
    if (loaded.kind === "refused") throw new Error(loaded.why);
    for (let beats = 0; beats < 3; beats += 1) await beat(fake.clock);
    stop.abort();
    expect([
      refusalsIn(loaded.code.state()),
      touched.filter((path) => path.startsWith("/big/photos")),
    ]).toEqual([
      [
        "/big holds neither toolkits/ nor roles/ yet, so Tend loads nothing from it: install a plugin into it, or make toolkits/ or roles/ in it",
      ],
      [],
    ]);
  });

  test("a folder named that is not there, then made with nothing in it, says what it lacks on the next beat", async () => {
    const { fake } = await sown();
    const stop = new AbortController();
    const loaded = await loadCode(
      { files: fake.files, clock: fake.clock },
      fakeBuild(fake.files).build,
      async () => ["/code", "/later"],
      [],
      stop.signal,
    );
    if (loaded.kind === "refused") throw new Error(loaded.why);
    const before = refusalsIn(loaded.code.state());
    await fake.files.createDirAll("/later");
    await beat(fake.clock);
    stop.abort();
    expect([before, refusalsIn(loaded.code.state())]).toEqual([
      ["/later does not exist: your folder holds toolkits/, roles/ or both"],
      [
        "/later holds neither toolkits/ nor roles/ yet, so Tend loads nothing from it: install a plugin into it, or make toolkits/ or roles/ in it",
      ],
    ]);
  });
  test("an empty folder named is readied for tests before it is refused, so the lines that check it work as soon as something is written; a folder that holds something else, and one that is not there, are left as they are", async () => {
    const { fake } = await sown();
    await fake.files.createDirAll("/empty");
    await fake.files.writeAtomic(
      "/documents/taxes.pdf",
      new TextEncoder().encode("yours"),
    );
    const point = pointsAt(fake.files, { kind: "tree", root: "/sdk" });
    const plain = fakeBuild(fake.files).build;
    const build: Build = async (folder, entries, signal) => {
      if (folder.kind === "yours") await point(folder.path);
      return plain(folder, entries, signal);
    };
    const stop = new AbortController();
    const loaded = await loadCode(
      { files: fake.files, clock: fake.clock },
      build,
      async () => ["/code", "/empty", "/documents", "/later"],
      [],
      stop.signal,
    );
    stop.abort();
    if (loaded.kind === "refused") throw new Error(loaded.why);
    expect([
      refusalsIn(loaded.code.state()),
      await fake.files.kind("/empty/.tend/sdk"),
      (await fake.files.kind("/empty/tsconfig.json")).kind,
      (await fake.files.list("/documents")).map(nameOf),
      (await fake.files.kind("/later")).kind,
    ]).toEqual([
      [
        "/empty holds neither toolkits/ nor roles/ yet, so Tend loads nothing from it: install a plugin into it, or make toolkits/ or roles/ in it",
        "/documents holds neither toolkits/ nor roles/ yet, so Tend loads nothing from it: install a plugin into it, or make toolkits/ or roles/ in it",
        "/later does not exist: your folder holds toolkits/, roles/ or both",
      ],
      { kind: "symlink", to: "/sdk" },
      "file",
      ["taxes.pdf"],
      "missing",
    ]);
  });
});

describe("your folder's .tend, which is this machine's alone", () => {
  test("another daemon setting the link in .tend, and .tend's other files, cost no build: the loader never watches .tend", async () => {
    const { files, clock, builds, code, stop } = await planted(
      {
        "/mine/toolkits/lamp.ts": toolkitFile("lamp", ["light"], null),
        "/mine/tsconfig.json": `{ "extends": "./.tend/sdk/tsconfig.json" }\n`,
      },
      [],
      ["/code", "/mine"],
    );
    await beat(clock);
    const before = builds.seen.length;
    expect(
      await pointsAt(files, { kind: "tree", root: "/another/checkout" })(
        "/mine",
      ),
    ).toEqual([]);
    for (let beats = 0; beats < 3; beats += 1) await beat(clock);
    stop.abort();
    expect([
      builds.seen.length,
      await files.kind("/mine/.tend/sdk"),
      code.state().kind,
    ]).toEqual([
      before,
      { kind: "symlink", to: "/another/checkout" },
      "current",
    ]);
  });
});

describe("the tsconfig.json a build places in your folder", () => {
  const pointed = async (folders: () => readonly string[]) => {
    const { files, clock } = fakeWorld(FAKE_START);
    await write(files, "/code/toolkits/shelf.ts", SHELF);
    await write(files, "/code/roles/gardener.ts", roleFile("gardener", []));
    await write(
      files,
      "/mine/toolkits/lamp.ts",
      toolkitFile("lamp", ["light"], null),
    );
    const builds = fakeBuild(files);
    const point = pointsAt(files, { kind: "tree", root: "/sdk" });
    const stop = new AbortController();
    const loaded = await loadCode(
      { files, clock },
      async (folder, entries, signal) => {
        const notes = folder.kind === "yours" ? await point(folder.path) : [];
        const built = await builds.build(folder, entries, signal);
        return built.kind === "built" ? { ...built, notes } : built;
      },
      async () => folders(),
      [],
      stop.signal,
    );
    if (loaded.kind === "refused") throw new Error(loaded.why);
    return { files, clock, builds, code: loaded.code, stop };
  };
  const POINTER = "/mine/tsconfig.json";

  test("is no edit of yours: after the reread that joins the folder, or a start with it, the code stays current and no beat builds it again", async () => {
    let folders = ["/code"];
    const joined = await pointed(() => folders);
    folders = ["/code", "/mine"];
    await joined.code.reread();
    const started = await pointed(() => ["/code", "/mine"]);
    for (const { files, clock, builds, code, stop } of [joined, started]) {
      expect((await files.kind(POINTER)).kind).toBe("file");
      const before = builds.seen.length;
      builds.hold();
      await beat(clock);
      const kind = code.state().kind;
      stop.abort();
      expect([kind, builds.seen.length - before]).toEqual(["current", 0]);
    }
  });

  test("is yours to change: edited, the next beat says what it lost; taken away, the next beat places it again", async () => {
    const { files, clock, code, stop } = await pointed(() => [
      "/code",
      "/mine",
    ]);
    const notes = () => code.state().folders[1];
    await write(files, POINTER, "{}\n");
    await beat(clock);
    expect(notes()).toMatchObject({ kind: "current", notes: [NOT_EXTENDED] });
    await files.remove(POINTER);
    await beat(clock);
    stop.abort();
    expect(notes()).toMatchObject({ kind: "current", notes: [] });
    expect((await files.kind(POINTER)).kind).toBe("file");
  });
});

describe("the loader over what a toolkit writes in a component's region", () => {
  test("whatever a toolkit writes in a component's region, at the top, one deep, or one deep taking parameters, it loads or is refused in words naming the file, the toolkit, the component and the region, and never a thrown error's", async () => {
    const MISSING = Symbol("missing");
    const ODDS = [
      "null",
      "a string",
      "a number",
      "a list",
      "{}",
      "a record with a wrong-typed member",
      "missing",
    ] as const;
    type Odd = (typeof ODDS)[number];
    const valueOf = (odd: Odd, member: unknown): unknown =>
      ({
        null: null,
        "a string": "words",
        "a number": 3,
        "a list": ["words"],
        "{}": {},
        "a record with a wrong-typed member": member,
        missing: MISSING,
      })[odd];
    type Field = {
      readonly kind: "binds" | "shows";
      readonly path: readonly string[];
      readonly member: unknown;
      readonly loads: readonly Odd[];
    };
    const FIELDS: readonly Field[] = [
      {
        kind: "binds",
        path: ["id"],
        member: { words: 3 },
        loads: ["a string"],
      },
      {
        kind: "binds",
        path: ["title"],
        member: { words: 3 },
        loads: ["null", "a string"],
      },
      { kind: "binds", path: ["component"], member: { words: 3 }, loads: [] },
      {
        kind: "binds",
        path: ["source"],
        member: { name: 3, params: { kind: "todo" } },
        loads: [],
      },
      {
        kind: "binds",
        path: ["source", "name"],
        member: { words: 3 },
        loads: [],
      },
      {
        kind: "binds",
        path: ["source", "params"],
        member: { kind: 3 },
        loads: [],
      },
      {
        kind: "shows",
        path: ["id"],
        member: { words: 3 },
        loads: ["a string"],
      },
      {
        kind: "shows",
        path: ["title"],
        member: { words: 3 },
        loads: ["null", "a string"],
      },
      { kind: "shows", path: ["component"], member: { words: 3 }, loads: [] },
      { kind: "shows", path: ["params"], member: { kind: 3 }, loads: [] },
    ];
    const WHERE = [
      "at the top",
      "one deep",
      "one deep, taking parameters",
    ] as const;
    type Where = (typeof WHERE)[number];
    const set = (
      record: Record<string, unknown>,
      path: readonly string[],
      value: unknown,
    ): Record<string, unknown> => {
      const [head, ...rest] = path as [string, ...string[]];
      if (rest.length > 0)
        return {
          ...record,
          [head]: set(record[head] as Record<string, unknown>, rest, value),
        };
      if (value === MISSING)
        return Object.fromEntries(
          Object.entries(record).filter(([key]) => key !== head),
        );
      return { ...record, [head]: value };
    };
    const baseOf = (
      id: string,
      field: Field,
      where: Where,
    ): Record<string, unknown> => {
      const given = where === "one deep, taking parameters" ? "{kind}" : "todo";
      if (field.kind === "binds")
        return {
          id: "list",
          title: null,
          component: "bound-list",
          source: { name: `${id}.kept`, params: { kind: given } },
        };
      return {
        id: "todo",
        title: null,
        component: `${id}.plain`,
        params: { kind: given },
      };
    };
    const componentsWith = (
      id: string,
      where: Where,
      region: unknown,
    ): Record<string, unknown> => {
      const plain = {
        params: ["kind"],
        regions: [
          {
            id: "list",
            title: null,
            component: "bound-list",
            source: { name: `${id}.kept`, params: { kind: "{kind}" } },
          },
        ],
      };
      const middle = { id: "middle", title: null, component: `${id}.inner` };
      if (where === "at the top") return { plain, desk: [region] };
      if (where === "one deep")
        return { plain, inner: [region], desk: [middle] };
      return {
        plain,
        inner: { params: ["kind"], regions: [region] },
        desk: [{ ...middle, params: { kind: "todo" } }],
      };
    };
    const cases = FIELDS.flatMap((field) =>
      ODDS.flatMap((odd) => WHERE.map((where) => ({ field, odd, where }))),
    ).map((one, index) => {
      const id = `odd${index}`;
      const region = set(
        baseOf(id, one.field, one.where),
        one.field.path,
        valueOf(one.odd, one.field.member),
      );
      return {
        ...one,
        id,
        file: `/cases/toolkits/case${index}.ts`,
        region,
        loads: one.field.loads.includes(one.odd),
      };
    });
    const declare = defineToolkit as (declaration: unknown) => unknown;
    const declared = new Map<string, () => unknown>([
      [
        "/code/toolkits/shelf.ts",
        () =>
          defineToolkit({
            id: "shelf",
            name: "Shelf",
            needs: "Needs nothing beside it.",
            jobs: [],
            settings: [],
            secrets: [],
            tools: {
              count: {
                says: "Counts.",
                input: {},
                onlyReads: true,
                calledBy: "anyone",
                call: async () => done("count", 0),
              },
            },
            listens: [],
            words: {},
            publishes: {},
            base: false,
            supervises: null,
            skills: [],
            components: { desk: [] },
            results: [],
            ended: async () => {},
          }),
      ],
      [
        "/code/roles/gardener.ts",
        () =>
          defineRole({
            id: "gardener",
            tools: ["shelf.count"],
            listens: [],
            skills: [],
            settings: [],
            secrets: [],
            board: "shelf.desk",
            helpers: [],
            carries: [],
            worksIn: { kind: "folder" },
            programTools: "all",
            palette: "home",
            offeredFirst: false,
          }),
      ],
      ...cases.map(
        (one) =>
          [
            one.file,
            () =>
              declare({
                id: one.id,
                name: "Notes",
                needs: "Needs nothing beside it.",
                jobs: [],
                settings: [],
                secrets: [],
                tools: {},
                listens: [],
                words: {},
                publishes: {
                  kept: {
                    shape: "list",
                    every: 60000,
                    params: ["kind"],
                    read: async () => ({ from: "notes", items: [] }),
                  },
                },
                base: false,
                supervises: null,
                skills: [],
                components: structuredClone(
                  componentsWith(one.id, one.where, one.region),
                ),
                results: [],
                ended: async () => {},
              }),
          ] as const,
      ),
    ]);
    const evaluated = (entry: string): BuiltEntry => {
      try {
        return {
          kind: "built",
          module: { default: declared.get(entry)!() },
          needs: [],
        };
      } catch (error) {
        return { kind: "refused", why: thrownWords(error), needs: [] };
      }
    };
    const fake = fakeWorld(FAKE_START);
    for (const path of declared.keys()) await write(fake.files, path, path);
    const build: Build = async (_code, entries) => ({
      kind: "built",
      entries: new Map(entries.map((entry) => [entry, evaluated(entry)])),
      notes: [],
    });
    const stop = new AbortController();
    const loaded = await loadCode(
      { files: fake.files, clock: fake.clock },
      build,
      async () => ["/code", "/cases"],
      [],
      stop.signal,
    );
    stop.abort();
    if (loaded.kind === "refused")
      throw new Error(`the code did not load: ${loaded.why}`);
    const refusals = refusalsIn(loaded.code.state());
    const THROWN =
      /is not an object|undefined is not|is not a function|Cannot read|TypeError|"undefined"/;
    const untrue = cases.flatMap((one) => {
      const why =
        refusals.find((line) => line.startsWith(`${one.file}: `)) ?? null;
      const label = `${one.field.kind} ${one.field.path.join(".")} as ${one.odd}, ${one.where}`;
      if (why === null) return one.loads ? [] : [`${label}: loaded`];
      if (one.loads) return [`${label}: refused, in "${why}"`];
      const component = one.where === "at the top" ? "desk" : "inner";
      const region =
        one.field.path[0] === "id"
          ? /\bregion 1\b/i
          : new RegExp(`"${one.field.kind === "binds" ? "list" : "todo"}"`);
      const named = [
        new RegExp(`\\b${one.id}\\b`).test(why),
        new RegExp(`\\b${component}\\b`).test(why),
        region.test(why),
        !THROWN.test(why),
      ];
      return named.every(Boolean) ? [] : [`${label}: "${why}"`];
    });
    expect([
      loaded.code.state().folders.map((folder) => folder.kind),
      cases.length,
      cases.filter((one) => one.loads).length,
      untrue,
    ]).toEqual([["current", "current"], 210, 18, []]);
  });
});

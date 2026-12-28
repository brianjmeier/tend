import { afterAll, describe, expect, spyOn, test } from "bun:test";
import { existsSync } from "node:fs";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  readlink,
  rename,
  rm,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { RoleId } from "../../../../packages/protocol/src/index";
import { CallName, ToolkitId } from "../../../../packages/tend/src/ids";
import { garden } from "../../../../packages/tend/src/testing/index";
import * as sdk from "../../../../packages/tend/src/index";
import { fakeWorld, FAKE_START } from "../../../../packages/world/src/fake";
import { realWorld } from "../../../../packages/world/src/real";
import { ownFoldersOf } from "../settings/tend";
import { loadCode, type CodeState } from "./index";
import { realBuild } from "./real";
import { POINTER_TEXT, pointsAt, type HeldSdk } from "./sdk";
import type { Files } from "../../../../packages/world/src/index";

const TREE: HeldSdk = {
  kind: "tree",
  root: resolve(import.meta.dir, "../../../.."),
};
const SDK = {
  modules: { tend: sdk },
  point: pointsAt(realWorld().files, TREE),
};
const never = new AbortController().signal;
const folders: string[] = [];

afterAll(async () => {
  await Promise.all(
    folders.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

const scratch = async (): Promise<string> => {
  const folder = await mkdtemp(join(tmpdir(), "tend-loader-"));
  folders.push(folder);
  await mkdir(join(folder, "code/toolkits"), { recursive: true });
  await mkdir(join(folder, "code/lib"), { recursive: true });
  return folder;
};

const TOOL = `import { defineToolkit, done } from "tend"
import { says } from "../lib/says"

export default defineToolkit({
  id: "shelf",
  name: "Shelf",
  needs: "Needs nothing beside it.",
  jobs: [],
  settings: [],
  secrets: [],
  tools: { count: { says, input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("count", 0) } },
  listens: [],
  words: {}, publishes: {},
  base: false,
  supervises: null,
  skills: [],
  components: { desk: [] },
  results: [],
  ended: async () => {},
})
`;

const GARDENER_ROLE = `import {defineRole} from "tend"
export default defineRole({id:"gardener",tools:["shelf.count"],listens:[],skills:[],settings:[],secrets:[],board:"shelf.desk",helpers:[],carries:[],worksIn:{kind:"folder"},programTools:"all",palette:"home",offeredFirst:false})`;

const helper = (says: string): string =>
  `export const says = ${JSON.stringify(says)}\n`;

type Shelf = {
  readonly default: {
    readonly id: string;
    readonly tools: { readonly count: { readonly says: string } };
  };
  readonly marker: unknown;
};

const built = async (
  build: ReturnType<typeof realBuild>,
  entry: string,
): Promise<Shelf> => {
  const answer = await build(
    { kind: "shipped", path: entry.slice(0, entry.indexOf("/toolkits/")) },
    [entry],
    never,
  );
  if (answer.kind === "refused") throw new Error(answer.why);
  const found = answer.entries.get(entry);
  if (found?.kind !== "built") throw new Error(`${entry} was not built`);
  return found.module as Shelf;
};

const refusedIn = (state: CodeState): readonly string[] =>
  state.folders.flatMap((folder) =>
    folder.kind === "refused"
      ? [folder.why]
      : folder.refused.map(
          (one) => `${folder.folder.path}/${one.name}: ${one.why}`,
        ),
  );

const filesIn = async (folder: string): Promise<readonly string[]> =>
  (await readdir(folder, { recursive: true, withFileTypes: true }))
    .filter((entry) => entry.isFile())
    .map((entry) => entry.name)
    .sort();

describe("the real build", () => {
  test("a toolkit in your folder that calls what the SDK no longer has still loads and is listed, its other tools work, its folder notes the call by name, and the call says what is missing; a role whose skill names a renamed tool loads, and its folder notes the new name", async () => {
    const root = await scratch();
    const code = join(root, "code");
    const mine = join(root, "mine");
    for (const folder of ["roles", "toolkits", "lib"])
      await mkdir(join(mine, folder), { recursive: true });
    await mkdir(join(code, "roles"));
    await writeFile(
      join(code, "roles/gardener.ts"),
      GARDENER_ROLE.replaceAll("shelf.", "bench."),
    );
    await writeFile(join(code, "lib/says.ts"), helper("Counts"));
    await writeFile(
      join(code, "toolkits/bench.ts"),
      TOOL.replace(`"shelf"`, `"bench"`).replace(`"Shelf"`, `"Bench"`),
    );
    await writeFile(
      join(mine, "roles/keeper.ts"),
      GARDENER_ROLE.replace(`"gardener"`, `"keeper"`)
        .replace(`"shelf.count"`, `"shelf.count","shelf.tidy"`)
        .replace(
          "skills:[]",
          `skills:[{name:"start",description:"Read it before you start one.",body:"Start it with \`garden.startOnce\`."}]`,
        ),
    );
    await writeFile(join(mine, "lib/says.ts"), helper("Counts"));
    await writeFile(
      join(mine, "toolkits/shelf.ts"),
      TOOL.replace(
        "tools: {",
        `tools: { tidy: { says, input: {}, onlyReads: true, calledBy: "anyone", call: async (tend) => tend.proposeDeletion("t-moss", "tidy") },`,
      ),
    );
    const stop = new AbortController();
    try {
      const loaded = await loadCode(
        { files: realWorld().files, clock: fakeWorld(FAKE_START).clock },
        realBuild(join(root, "builds"), SDK),
        async () => [code, mine],
        [],
        stop.signal,
      );
      if (loaded.kind === "refused") throw new Error(loaded.why);
      const now = loaded.code.now();
      const tend = garden({
        toolkits: [now.toolkit(ToolkitId.spelled("shelf"))!],
        roles: [now.role(RoleId.spelled("keeper"))!],
      }).wear("keeper");
      expect(refusedIn(loaded.code.state())).toEqual([]);
      expect(
        loaded.code
          .state()
          .folders.map((folder) => [
            folder.kind,
            folder.kind === "current"
              ? folder.notes.filter((note) => /tend\.|garden\./.test(note))
              : [],
          ]),
      ).toEqual([
        ["current", []],
        [
          "current",
          [
            expect.stringContaining(
              "Shelf (toolkits/shelf.ts) calls tend.proposeDeletion, which Tend no longer has",
            ),
            "roles/keeper.ts names garden.startOnce, which is now garden.start: where it calls that or tells an agent to, write garden.start and leave the input as it is",
          ],
        ],
      ]);
      expect(await tend.call("shelf.count", {})).toEqual(sdk.done("count", 0));
      expect(JSON.stringify(await tend.call("shelf.tidy", {}))).toContain(
        "tend.proposeDeletion is not a function",
      );
    } finally {
      stop.abort();
    }
  });

  test("a linked toolkit recovers after a missing external import appears and follows a retargeted helper", async () => {
    const root = await scratch();
    const code = join(root, "code");
    const folder = join(root, "outside");
    await mkdir(folder);
    const source = join(folder, "tool.ts");
    const say = join(folder, "says.ts");
    const first = join(root, "first.ts");
    const second = join(root, "second.ts");
    await writeFile(first, helper("First"));
    await writeFile(second, helper("Second"));
    await symlink(first, say);
    await writeFile(source, TOOL.replace("../lib/says", "./says.js"));
    await symlink(source, join(code, "toolkits/shelf.ts"));
    await mkdir(join(code, "roles"));
    await writeFile(join(code, "roles/gardener.ts"), GARDENER_ROLE);
    const stop = new AbortController();
    try {
      const loaded = await loadCode(
        { files: realWorld().files, clock: fakeWorld(FAKE_START).clock },
        realBuild(join(root, "builds"), SDK),
        async () => [code],
        [],
        stop.signal,
      );
      if (loaded.kind === "refused") throw new Error(loaded.why);
      const { code: live } = loaded;
      const says = () => live.now().tool(CallName.spelled("shelf.count"))?.says;
      expect(says()).toBe("First");
      await unlink(say);
      await symlink(second, say);
      await live.reread();
      expect(says()).toBe("Second");
      await writeFile(source, TOOL.replace("../lib/says", "./newer.js"));
      await live.reread();
      expect(live.state().kind).toBe("refused");
      expect(says()).toBe("Second");
      await live.reread();
      await live.reread();
      await writeFile(join(folder, "newer.ts"), helper("Restored"));
      await live.reread();
      expect(live.state().kind).toBe("current");
      expect(says()).toBe("Restored");
    } finally {
      stop.abort();
    }
  });

  test("a changed helper reloads the tool that imports it, under the same id", async () => {
    const root = await scratch();
    const entry = join(root, "code/toolkits/shelf.ts");
    await writeFile(entry, TOOL);
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."));
    const build = realBuild(join(root, "builds"), SDK);
    const first = await built(build, entry);
    await writeFile(
      join(root, "code/lib/says.ts"),
      helper("Counts every item."),
    );
    const second = await built(build, entry);
    expect([
      first.default.tools.count.says,
      second.default.id,
      second.default.tools.count.says,
    ]).toEqual(["Counts.", "shelf", "Counts every item."]);
  });

  test("the tend a built tool imports is the daemon's own copy, so its values pass the daemon's checks", async () => {
    const root = await scratch();
    const entry = join(root, "code/toolkits/shelf.ts");
    await writeFile(
      entry,
      `${TOOL}export { defineToolkit as marker } from "tend"\n`,
    );
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."));
    const shelf = await built(realBuild(join(root, "builds"), SDK), entry);
    expect(shelf.marker).toBe(sdk.defineToolkit);
  });

  test("tend is what the running program holds, not a file: a toolkit built in a folder with no path to packages/tend gets the values it is handed, and its output names no file of the SDK", async () => {
    const root = await scratch();
    const entry = join(root, "code/toolkits/shelf.ts");
    await writeFile(
      entry,
      `${TOOL}export { defineToolkit as marker } from "tend"\n`,
    );
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."));
    const held = {
      ...sdk,
      defineToolkit: (tool: unknown) => ({
        ...(tool as object),
        heldBy: "the running program",
      }),
    };
    const shelf = await built(
      realBuild(join(root, "builds"), { ...SDK, modules: { tend: held } }),
      entry,
    );
    const outputs = (
      await readdir(join(root, "builds"), {
        recursive: true,
        withFileTypes: true,
      })
    ).filter((one) => one.isFile());
    const texts = await Promise.all(
      outputs.map((one) => readFile(join(one.parentPath, one.name), "utf8")),
    );
    expect([shelf.marker === held.defineToolkit, shelf.default]).toMatchObject([
      true,
      { heldBy: "the running program" },
    ]);
    expect(
      texts.filter(
        (text) =>
          text.includes("packages/tend") ||
          text.includes(resolve(import.meta.dir, "../../../..")),
      ),
    ).toEqual([]);
  });

  test("a specifier under tend that the program does not hold is refused at the build, naming it", async () => {
    const root = await scratch();
    const entry = join(root, "code/toolkits/shelf.ts");
    await writeFile(entry, `${TOOL}export { garden } from "tend/testing"\n`);
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."));
    const answer = await realBuild(join(root, "builds"), SDK)(
      { kind: "shipped", path: join(root, "code") },
      [entry],
      never,
    );
    expect(
      answer.kind === "refused"
        ? answer.why.includes("tend/testing")
        : answer.kind,
    ).toBe(true);
  });

  test("a folder of yours that is built gets its tsconfig.json and this machine's .tend, and built again nothing in it is written", async () => {
    const root = await scratch();
    const entry = join(root, "code/toolkits/shelf.ts");
    await writeFile(entry, TOOL);
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."));
    const real = realWorld().files;
    const touched: string[] = [];
    const files: Files = {
      ...real,
      writeAtomic: async (path, bytes) => {
        touched.push(path);
        await real.writeAtomic(path, bytes);
      },
      placeNew: async (from, to) => {
        touched.push(to);
        return real.placeNew(from, to);
      },
      symlink: async (original, link) => {
        touched.push(link);
        await real.symlink(original, link);
      },
    };
    const build = realBuild(join(root, "builds"), {
      ...SDK,
      point: pointsAt(files, TREE),
    });
    const yours = { kind: "yours", path: join(root, "code") } as const;
    const first = await build(yours, [entry], never);
    const once = touched.splice(0);
    const second = await build(yours, [entry], never);
    expect([
      first.kind,
      second.kind,
      once.length > 0,
      touched,
      await readFile(join(root, "code/tsconfig.json"), "utf8"),
      await readlink(join(root, "code/.tend/sdk")),
    ]).toEqual(["built", "built", true, [], POINTER_TEXT, TREE.root]);
  });

  test("a toolkit of yours that imports tend/testing is refused in words, though your folder's tsconfig points tend/testing at the SDK's files: a loaded toolkit gets tend alone, from the daemon", async () => {
    const root = await scratch();
    const entry = join(root, "code/toolkits/shelf.ts");
    await writeFile(entry, `${TOOL}export { garden } from "tend/testing"\n`);
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."));
    const answer = await realBuild(join(root, "builds"), SDK)(
      { kind: "yours", path: join(root, "code") },
      [entry],
      never,
    );
    const refused =
      answer.kind === "built" ? answer.entries.get(entry) : undefined;
    expect(refused?.kind === "refused" ? refused.why : answer.kind).toContain(
      'tend/testing is not loaded with a toolkit or a role: they import from "tend", and "tend/testing" is for their tests',
    );
  });

  test("a tsconfig.json of your own is left as it is, and one naming an SDK that is not on this machine, as a folder handed to another machine does, still builds against the tend the daemon holds", async () => {
    const root = await scratch();
    const entry = join(root, "code/toolkits/shelf.ts");
    const yours = `{ "extends": "/Applications/Elsewhere.app/Contents/Resources/code/tsconfig.json" }\n`;
    await writeFile(
      entry,
      `${TOOL}export { defineToolkit as marker } from "tend"\n`,
    );
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."));
    await writeFile(join(root, "code/tsconfig.json"), yours);
    const answer = await realBuild(join(root, "builds"), SDK)(
      { kind: "yours", path: join(root, "code") },
      [entry],
      never,
    );
    const found =
      answer.kind === "built" ? answer.entries.get(entry) : undefined;
    const shelf = found?.kind === "built" ? (found.module as Shelf) : null;
    expect([
      shelf?.marker === sdk.defineToolkit,
      await readFile(join(root, "code/tsconfig.json"), "utf8"),
    ]).toEqual([true, yours]);
  });

  test("an SDK carried beside the daemon that is not the one it was built with does not decide the load: your folder builds against the daemon's tend, and the build says what happened", async () => {
    const root = await scratch();
    const entry = join(root, "code/toolkits/shelf.ts");
    await writeFile(entry, TOOL);
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."));
    await mkdir(join(root, "app/code"), { recursive: true });
    await writeFile(join(root, "app/code/tsconfig.json"), "{}\n");
    const carried: HeldSdk = {
      kind: "carried",
      root: join(root, "app/code"),
      digest: "another",
    };
    const answer = await realBuild(join(root, "builds"), {
      ...SDK,
      point: pointsAt(realWorld().files, carried),
    })({ kind: "yours", path: join(root, "code") }, [entry], never);
    expect(
      answer.kind === "built"
        ? [answer.entries.get(entry)?.kind === "built", answer.notes]
        : answer,
    ).toEqual([
      true,
      [
        expect.stringContaining(
          `the SDK carried in ${join(root, "app/code")} is not the one this daemon was built with`,
        ),
      ],
    ]);
  });

  test("a folder of yours Tend may not write in loads as it did, and the build says it could not be readied for tests", async () => {
    const root = await scratch();
    const entry = join(root, "code/toolkits/shelf.ts");
    await writeFile(entry, TOOL);
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."));
    await chmod(join(root, "code"), 0o555);
    try {
      const answer = await realBuild(join(root, "builds"), SDK)(
        { kind: "yours", path: join(root, "code") },
        [entry],
        never,
      );
      expect(
        answer.kind === "built"
          ? [answer.entries.get(entry)?.kind === "built", answer.notes]
          : answer,
      ).toEqual([
        true,
        [
          expect.stringMatching(
            /^your folder could not be readied for tests: /,
          ),
        ],
      ]);
    } finally {
      await chmod(join(root, "code"), 0o755);
    }
  });

  test("a tool in a folder of its own is built from its index.ts with the files beside it, and answered under that path", async () => {
    const root = await scratch();
    const entry = join(root, "code/toolkits/shelf/index.ts");
    await mkdir(join(root, "code/toolkits/shelf"), { recursive: true });
    await writeFile(entry, TOOL.replace("../lib/says", "./says"));
    await writeFile(
      join(root, "code/toolkits/shelf/says.ts"),
      helper("Counts the folder's items."),
    );
    const shelf = await built(realBuild(join(root, "builds"), SDK), entry);
    expect([shelf.default.id, shelf.default.tools.count.says]).toEqual([
      "shelf",
      "Counts the folder's items.",
    ]);
  });

  test("keeps only the last build's output", async () => {
    const root = await scratch();
    const entry = join(root, "code/toolkits/shelf.ts");
    await writeFile(entry, TOOL);
    const build = realBuild(join(root, "builds"), SDK);
    for (const says of ["One.", "Two.", "Three."]) {
      await writeFile(join(root, "code/lib/says.ts"), helper(says));
      await built(build, entry);
    }
    const left = await filesIn(join(root, "builds"));
    expect(left.length).toBe(1);
    expect(left[0]!.startsWith("shelf-")).toBe(true);
  });

  test("the output of a folder that is gone, and output left by a daemon before this one, is removed at the next build; a folder still there keeps its own", async () => {
    const root = await scratch();
    const folderOf = async (name: string): Promise<string> => {
      await mkdir(join(root, name, "toolkits"), { recursive: true });
      await mkdir(join(root, name, "lib"), { recursive: true });
      await writeFile(join(root, name, "toolkits", `${name}.ts`), TOOL);
      await writeFile(join(root, name, "lib/says.ts"), helper("Counts."));
      return join(root, name, "toolkits", `${name}.ts`);
    };
    const [first, second, kept] = [
      await folderOf("first"),
      await folderOf("second"),
      await folderOf("kept"),
    ];
    await mkdir(join(root, "builds/left"), { recursive: true });
    await writeFile(join(root, "builds/left/old-abc.js"), "export {}\n");
    const build = realBuild(join(root, "builds"), SDK);
    await built(build, kept);
    await built(build, first);
    const withFirst = await filesIn(join(root, "builds"));
    await rm(join(root, "first"), { recursive: true });
    await built(build, second);
    expect([withFirst, await filesIn(join(root, "builds"))]).toEqual([
      [expect.stringMatching(/^first-/), expect.stringMatching(/^kept-/)],
      [expect.stringMatching(/^kept-/), expect.stringMatching(/^second-/)],
    ]);
  });

  test("a toolkit of yours that imports what the SDK no longer has is refused naming it plainly, and the one beside it loads", async () => {
    const root = await scratch();
    const code = join(root, "code");
    const [pool, shelf] = ["pool", "shelf"].map((name) =>
      join(code, `toolkits/${name}.ts`),
    ) as [string, string];
    await writeFile(
      pool,
      'import { defineLeasePool } from "tend"\nexport default defineLeasePool({})\n',
    );
    await writeFile(shelf, TOOL);
    await writeFile(join(code, "lib/says.ts"), 'export const says = "hi"\n');
    const answer = await realBuild(join(root, "builds"), SDK)(
      { kind: "yours", path: code },
      [pool, shelf],
      never,
    );
    if (answer.kind !== "built") throw new Error(answer.why);
    const refused = answer.entries.get(pool);
    expect([
      refused?.kind === "refused" ? refused.why.split(": ").at(-1) : refused,
      answer.entries.get(shelf)?.kind,
    ]).toEqual([
      "it imports defineLeasePool, which Tend's SDK does not have",
      "built",
    ]);
  });

  test("a syntax error is refused naming the file it is in", async () => {
    const root = await scratch();
    const entry = join(root, "code/toolkits/shelf.ts");
    await writeFile(entry, TOOL);
    await writeFile(join(root, "code/lib/says.ts"), "export const says = ");
    const answer = await realBuild(join(root, "builds"), SDK)(
      { kind: "shipped", path: join(root, "code") },
      [entry],
      never,
    );
    expect(
      answer.kind === "refused"
        ? answer.why.includes("/code/lib/says.ts:")
        : answer.kind,
    ).toBe(true);
  });

  test("your folder written before skills and carries: the refusal names each file and what to write in it", async () => {
    const root = await scratch();
    await writeFile(join(root, "code/toolkits/shelf.ts"), TOOL);
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."));
    await mkdir(join(root, "code/roles"), { recursive: true });
    await writeFile(
      join(root, "code/roles/gardener.ts"),
      `import { defineRole } from "tend"\nexport default defineRole({ id: "gardener", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], board: "shelf.desk", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "home", offeredFirst: false })\n`,
    );
    await mkdir(join(root, "old/roles"), { recursive: true });
    await writeFile(
      join(root, "old/roles/counter.ts"),
      `import { defineRole } from "tend"\nexport default defineRole({ id: "counter", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], board: "shelf.desk", helpers: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })\n`,
    );
    await mkdir(join(root, "older/toolkits"), { recursive: true });
    await writeFile(
      join(root, "older/toolkits/lamp.ts"),
      `import { defineToolkit, done } from "tend"\nexport default defineToolkit({ id: "lamp", settings: [], secrets: [], tools: { light: { says: "Lights the lamp.", input: {}, onlyReads: false, calledBy: "anyone", call: async () => done("lit", true) } }, listens: [], words: {}, publishes: {}, base: false, supervises: null, results: [], ended: async () => {} })\n`,
    );
    const world = {
      files: realWorld().files,
      clock: fakeWorld(FAKE_START).clock,
    };
    const stop = new AbortController();
    const loaded = await loadCode(
      world,
      realBuild(join(root, "builds"), SDK),
      async () => [join(root, "code"), join(root, "old"), join(root, "older")],
      [],
      stop.signal,
    );
    stop.abort();
    if (loaded.kind === "refused")
      throw new Error("the shipped code did not load");
    const refused = refusedIn(loaded.code.state());
    expect(refused).toEqual([
      `${join(root, "old/roles/counter.ts")}: role "counter": carries must be a list of the toolkits the role carries whole: [] when it carries none`,
      `${join(root, "older/toolkits/lamp.ts")}: toolkit "lamp": skills must be a list of the skills every Tendy that carries this toolkit, or holds it as a base toolkit, holds, each { name, description, body }: [] when the toolkit gives none`,
    ]);
  });

  test("your folder written before components: the refusal names the file and what to write in it", async () => {
    const root = await scratch();
    await writeFile(join(root, "code/toolkits/shelf.ts"), TOOL);
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."));
    await writeFile(
      join(root, "code/toolkits/board.ts"),
      `import { defineToolkit } from "tend"\nexport default defineToolkit({ id: "board", name: "Board", needs: "Needs nothing beside it.", jobs: [], settings: [], secrets: [], tools: {}, listens: [], words: {}, publishes: {}, base: false, supervises: null, skills: [], components: { garden: [] }, results: [], ended: async () => {} })\n`,
    );
    await mkdir(join(root, "code/roles"), { recursive: true });
    await writeFile(
      join(root, "code/roles/gardener.ts"),
      `import { defineRole } from "tend"\nexport default defineRole({ id: "gardener", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], board: "shelf.desk", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "home", offeredFirst: false })\n`,
    );
    await mkdir(join(root, "older/toolkits"), { recursive: true });
    await writeFile(
      join(root, "older/toolkits/lamp.ts"),
      `import { defineToolkit, done } from "tend"\nexport default defineToolkit({ id: "lamp", name: "Lamp", needs: "Needs nothing beside it.", jobs: [], settings: [], secrets: [], tools: { light: { says: "Lights the lamp.", input: {}, onlyReads: false, calledBy: "anyone", call: async () => done("lit", true) } }, listens: [], words: {}, publishes: {}, base: false, supervises: null, skills: [], results: [], ended: async () => {} })\n`,
    );
    await mkdir(join(root, "oldest/roles"), { recursive: true });
    await writeFile(
      join(root, "oldest/roles/counter.ts"),
      `import { defineRole } from "tend"\nexport default defineRole({ id: "counter", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], template: "garden", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })\n`,
    );
    const world = {
      files: realWorld().files,
      clock: fakeWorld(FAKE_START).clock,
    };
    const stop = new AbortController();
    const loaded = await loadCode(
      world,
      realBuild(join(root, "builds"), SDK),
      async () => [
        join(root, "code"),
        join(root, "older"),
        join(root, "oldest"),
      ],
      [],
      stop.signal,
    );
    stop.abort();
    if (loaded.kind === "refused")
      throw new Error("the shipped code did not load");
    expect(refusedIn(loaded.code.state())).toEqual([
      `${join(root, "older/toolkits/lamp.ts")}: toolkit "lamp": components must be a record of components, each a list of regions: {} when the toolkit declares none`,
      `${join(root, "oldest/roles/counter.ts")}: role "counter": template is named board now, and names the component the board starts from with its toolkit: write board: "board.garden" where you wrote template: "garden"`,
    ]);
  });

  test("a wrong region in a toolkit that was really built is refused in words naming its file, the toolkit, the component and the region", async () => {
    const root = await scratch();
    await writeFile(join(root, "code/toolkits/shelf.ts"), TOOL);
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."));
    await mkdir(join(root, "code/roles"), { recursive: true });
    await writeFile(
      join(root, "code/roles/gardener.ts"),
      `import { defineRole } from "tend"\nexport default defineRole({ id: "gardener", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], board: "shelf.desk", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "home", offeredFirst: false })\n`,
    );
    await mkdir(join(root, "mine/toolkits"), { recursive: true });
    const inner = `{ params: ["kind"], regions: [{ id: null, title: null, component: "bound-list", source: { name: "notes.kept", params: { kind: "{kind}" } } }] }`;
    const desk = `[{ id: "middle", title: null, component: "notes.inner", params: { kind: "todo" } }]`;
    await writeFile(
      join(root, "mine/toolkits/notes.ts"),
      `import { defineToolkit } from "tend"\nexport default defineToolkit({ id: "notes", name: "Notes", needs: "Needs nothing beside it.", jobs: [], settings: [], secrets: [], tools: {}, listens: [], words: {}, publishes: { kept: { shape: "list", every: 60000, params: ["kind"], read: async () => ({ from: "notes", items: [] }) } }, base: false, supervises: null, skills: [], components: { inner: ${inner}, desk: ${desk} }, results: [], ended: async () => {} })\n`,
    );
    const world = {
      files: realWorld().files,
      clock: fakeWorld(FAKE_START).clock,
    };
    const stop = new AbortController();
    const loaded = await loadCode(
      world,
      realBuild(join(root, "builds"), { ...SDK, point: async () => [] }),
      async () => [join(root, "code"), join(root, "mine")],
      [],
      stop.signal,
    );
    stop.abort();
    if (loaded.kind === "refused")
      throw new Error(`the code did not load: ${loaded.why}`);
    expect(refusedIn(loaded.code.state())).toEqual([
      `${join(root, "mine/toolkits/notes.ts")}: toolkit "notes": components.inner.regions holds region 1, where its id is written as words, not null`,
    ]);
  });

  test("your folder written before a toolkit named itself in words: the refusal names the file and what to write in it", async () => {
    const root = await scratch();
    await writeFile(join(root, "code/toolkits/shelf.ts"), TOOL);
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."));
    await mkdir(join(root, "code/roles"), { recursive: true });
    await writeFile(
      join(root, "code/roles/gardener.ts"),
      `import { defineRole } from "tend"\nexport default defineRole({ id: "gardener", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], board: "shelf.desk", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "home", offeredFirst: false })\n`,
    );
    await mkdir(join(root, "older/toolkits"), { recursive: true });
    await writeFile(
      join(root, "older/toolkits/lamp.ts"),
      `import { defineToolkit, done } from "tend"\nexport default defineToolkit({ id: "lamp", settings: [], secrets: [], tools: { light: { says: "Lights the lamp.", input: {}, onlyReads: false, calledBy: "anyone", call: async () => done("lit", true) } }, listens: [], words: {}, publishes: {}, base: false, supervises: null, skills: [], components: {}, results: [], ended: async () => {} })\n`,
    );
    const world = {
      files: realWorld().files,
      clock: fakeWorld(FAKE_START).clock,
    };
    const stop = new AbortController();
    const loaded = await loadCode(
      world,
      realBuild(join(root, "builds"), SDK),
      async () => [join(root, "code"), join(root, "older")],
      [],
      stop.signal,
    );
    stop.abort();
    if (loaded.kind === "refused")
      throw new Error("the shipped code did not load");
    expect(refusedIn(loaded.code.state())).toEqual([
      `${join(root, "older/toolkits/lamp.ts")}: toolkit "lamp": name must be the toolkit's name in the words a person reads, as name: "Pull requests" for a toolkit with the id pr`,
    ]);
  });

  test("your folder written before a toolkit said what it needs: the refusal names its folder and what to write in it", async () => {
    const root = await scratch();
    await writeFile(join(root, "code/toolkits/shelf.ts"), TOOL);
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."));
    await mkdir(join(root, "code/roles"), { recursive: true });
    await writeFile(
      join(root, "code/roles/gardener.ts"),
      `import { defineRole } from "tend"\nexport default defineRole({ id: "gardener", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], board: "shelf.desk", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "home", offeredFirst: false })\n`,
    );
    await mkdir(join(root, "older/toolkits/lamp"), { recursive: true });
    await writeFile(
      join(root, "older/toolkits/lamp/index.ts"),
      `import { defineToolkit, done } from "tend"\nexport default defineToolkit({ id: "lamp", name: "Lamp", settings: [], secrets: [], tools: { light: { says: "Lights the lamp.", input: {}, onlyReads: false, calledBy: "anyone", call: async () => done("lit", true) } }, listens: [], words: {}, publishes: {}, base: false, supervises: null, skills: [], components: {}, ended: async () => {} })\n`,
    );
    const world = {
      files: realWorld().files,
      clock: fakeWorld(FAKE_START).clock,
    };
    const stop = new AbortController();
    const loaded = await loadCode(
      world,
      realBuild(join(root, "builds"), SDK),
      async () => [join(root, "code"), join(root, "older")],
      [],
      stop.signal,
    );
    stop.abort();
    if (loaded.kind === "refused")
      throw new Error("the shipped code did not load");
    expect(refusedIn(loaded.code.state())).toEqual([
      `${join(root, "older/toolkits/lamp")}: toolkit "lamp": needs must say in a sentence what this toolkit needs beside it to work, which another Tendy reads before it sets the toolkit up, as needs: "Carried by the head of a garden with pr and github; the garden needs a repository and Automations on", or needs: "Needs nothing beside it."`,
    ]);
  });

  test("your folder written before a toolkit listed its jobs: the refusal names its folder and what to write in it", async () => {
    const root = await scratch();
    await writeFile(join(root, "code/toolkits/shelf.ts"), TOOL);
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."));
    await mkdir(join(root, "code/roles"), { recursive: true });
    await writeFile(
      join(root, "code/roles/gardener.ts"),
      `import { defineRole } from "tend"\nexport default defineRole({ id: "gardener", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], board: "shelf.desk", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "home", offeredFirst: false })\n`,
    );
    await mkdir(join(root, "older/toolkits/lamp"), { recursive: true });
    await writeFile(
      join(root, "older/toolkits/lamp/index.ts"),
      `import { defineToolkit, done } from "tend"\nexport default defineToolkit({ id: "lamp", name: "Lamp", needs: "Needs nothing beside it.", settings: [], secrets: [], tools: { light: { says: "Lights the lamp.", input: {}, onlyReads: false, calledBy: "anyone", call: async () => done("lit", true) } }, listens: [], words: {}, publishes: {}, base: false, supervises: null, skills: [], components: {}, results: [], ended: async () => {} })\n`,
    );
    const world = {
      files: realWorld().files,
      clock: fakeWorld(FAKE_START).clock,
    };
    const stop = new AbortController();
    const loaded = await loadCode(
      world,
      realBuild(join(root, "builds"), SDK),
      async () => [join(root, "code"), join(root, "older")],
      [],
      stop.signal,
    );
    stop.abort();
    if (loaded.kind === "refused")
      throw new Error("the shipped code did not load");
    expect(refusedIn(loaded.code.state())).toEqual([
      `${join(root, "older/toolkits/lamp")}: toolkit "lamp": jobs is missing: a toolkit lists the jobs it owns, each { id, name, skill }, its id the toolkit's id or under it, like jobs: [{ id: "lamp.watering", name: "Watering", skill: { name: "watering", description: "...", body: "..." } }], or jobs: [] when it owns none`,
    ]);
  });

  test("your folder written before a list's fields had words, when and trims: the refusal names each file and what to write in it", async () => {
    const root = await scratch();
    await writeFile(join(root, "code/toolkits/shelf.ts"), TOOL);
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."));
    await mkdir(join(root, "code/roles"), { recursive: true });
    await writeFile(
      join(root, "code/roles/gardener.ts"),
      `import { defineRole } from "tend"\nexport default defineRole({ id: "gardener", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], board: "shelf.desk", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "home", offeredFirst: false })\n`,
    );
    const listing = (id: string, field: string): string =>
      `import { defineToolkit } from "tend"\nexport default defineToolkit({ id: "${id}", name: "Lamp", needs: "Needs nothing beside it.", jobs: [], settings: [{ shownOn: "page", job: "gardens", id: "${id}.shades", label: "Shades", default: [], control: { kind: "list", titledBy: "tone", shows: [], starts: { tone: "" }, fields: [${field}] }, refuses: () => null, critical: null }], secrets: [], tools: {}, listens: [], words: {}, publishes: {}, base: false, supervises: null, skills: [], components: {}, results: [], ended: async () => {} })\n`;
    const older = {
      worded: listing(
        "worded",
        `{ path: ["tone"], label: "Tone", control: { kind: "select", options: ["warm", "cold"] }, when: null }`,
      ),
      whened: listing(
        "whened",
        `{ path: ["tone"], label: "Tone", control: { kind: "text", trims: true } }`,
      ),
      trimmed: listing(
        "trimmed",
        `{ path: ["tone"], label: "Tone", control: { kind: "text" }, when: null }`,
      ),
    };
    await Promise.all(
      Object.entries(older).map(async ([folder, source]) => {
        await mkdir(join(root, `${folder}/toolkits`), { recursive: true });
        await writeFile(join(root, `${folder}/toolkits/lamp.ts`), source);
      }),
    );
    const world = {
      files: realWorld().files,
      clock: fakeWorld(FAKE_START).clock,
    };
    const stop = new AbortController();
    const loaded = await loadCode(
      world,
      realBuild(join(root, "builds"), SDK),
      async () => [
        join(root, "code"),
        ...Object.keys(older).map((folder) => join(root, folder)),
      ],
      [],
      stop.signal,
    );
    stop.abort();
    if (loaded.kind === "refused")
      throw new Error("the shipped code did not load");
    const refused = refusedIn(loaded.code.state());
    expect(refused).toEqual([
      `${join(root, "worded/toolkits/lamp.ts")}: toolkit "worded": settings[0].control.fields[0].control.options[0] has no words: a select says what a person calls each option, like options: [{ value: "readOnlyGit", words: "Read-only git" }]`,
      `${join(root, "whened/toolkits/lamp.ts")}: toolkit "whened": settings[0].control.fields[0].when is missing: a field says when it applies, null for always, or the field and values it applies at, like when: { path: ["grants", "kind"], is: ["allow", "refuse"] }`,
      `${join(root, "trimmed/toolkits/lamp.ts")}: toolkit "trimmed": settings[0].control.fields[0].control.trims is missing: a text field says whether what is typed is trimmed, true for a name, an address or a path and false for a person's own words, like control: { kind: "text", trims: true }`,
    ]);
  });

  test("a folder toolkit whose critical setting does not say whether Tend runs its value later is refused at load by name, in words that say what to add, while the rest of the code loads", async () => {
    const root = await scratch();
    await writeFile(join(root, "code/toolkits/shelf.ts"), TOOL);
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."));
    await mkdir(join(root, "code/roles"), { recursive: true });
    await writeFile(
      join(root, "code/roles/gardener.ts"),
      `import { defineRole } from "tend"\nexport default defineRole({ id: "gardener", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], board: "shelf.desk", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "home", offeredFirst: false })\n`,
    );
    await mkdir(join(root, "mine/toolkits"), { recursive: true });
    await writeFile(
      join(root, "mine/toolkits/lamp.ts"),
      `import { defineToolkit } from "tend"\nexport default defineToolkit({ id: "lamp", name: "Lamp", needs: "Needs nothing beside it.", jobs: [], settings: [{ shownOn: "page", job: "gardens", id: "lamp.script", label: "The script that lights the lamp", default: "", control: { kind: "text", trims: true }, refuses: () => null, critical: { why: "it names the script run to light the lamp" } }], secrets: [], tools: {}, listens: [], words: {}, publishes: {}, base: false, supervises: null, skills: [], components: {}, results: [], ended: async () => {} })\n`,
    );
    const world = {
      files: realWorld().files,
      clock: fakeWorld(FAKE_START).clock,
    };
    const stop = new AbortController();
    const loaded = await loadCode(
      world,
      realBuild(join(root, "builds"), SDK),
      async () => [join(root, "code"), join(root, "mine")],
      [],
      stop.signal,
    );
    stop.abort();
    if (loaded.kind === "refused")
      throw new Error("the shipped code did not load");
    expect(refusedIn(loaded.code.state())).toEqual([
      `${join(root, "mine/toolkits/lamp.ts")}: toolkit "lamp": settings[0].critical.runs lamp.script does not say whether Tend runs its value later as a command or code: add runs: "later" to its critical when it does, runs: "reviewed" when its toolkit has Safety review it first with tend.keptCommand, or runs: "never" when it does not`,
    ]);
  });

  test("your folder with one toolkit that does not build beside one that does: the one that builds serves its tool, and the other is listed refused by name with the build's words", async () => {
    const root = await scratch();
    await writeFile(join(root, "code/toolkits/shelf.ts"), TOOL);
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."));
    await mkdir(join(root, "code/roles"), { recursive: true });
    await writeFile(
      join(root, "code/roles/gardener.ts"),
      `import { defineRole } from "tend"\nexport default defineRole({ id: "gardener", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], board: "shelf.desk", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "home", offeredFirst: false })\n`,
    );
    await mkdir(join(root, "mine/toolkits/lamp"), { recursive: true });
    await writeFile(
      join(root, "mine/toolkits/lamp/index.ts"),
      `import { defineToolkit, done } from "tend"\nexport default defineToolkit({ id: "lamp", name: "Lamp", needs: "Needs nothing beside it.", jobs: [], settings: [], secrets: [], tools: { light: { says: "Lights the lamp.", input: {}, onlyReads: false, calledBy: "anyone", call: async () => done("lit", true) } }, listens: [], words: {}, publishes: {}, base: false, supervises: null, skills: [], components: {}, results: [], ended: async () => {} })\n`,
    );
    await writeFile(
      join(root, "mine/toolkits/kettle.ts"),
      "export default defineToolkit({ id: \n",
    );
    const world = {
      files: realWorld().files,
      clock: fakeWorld(FAKE_START).clock,
    };
    const stop = new AbortController();
    const loaded = await loadCode(
      world,
      realBuild(join(root, "builds"), { ...SDK, point: async () => [] }),
      async () => [join(root, "code"), join(root, "mine")],
      [],
      stop.signal,
    );
    stop.abort();
    if (loaded.kind === "refused") throw new Error(loaded.why);
    const line = loaded.code.state().folders[1];
    const said =
      line?.kind === "current"
        ? line.refused.map((one) => [
            one.name,
            one.why.includes(`${join(root, "mine/toolkits/kettle.ts")}:`),
          ])
        : line?.why;
    expect([
      line?.kind,
      said,
      await loaded.code
        .now()
        .tool(CallName.spelled("lamp.light"))
        ?.call({} as never, {}),
    ]).toEqual([
      "current",
      [["toolkits/kettle.ts", true]],
      sdk.done("lit", true),
    ] as never);
  });

  test("a toolkit of yours that imports a refused sibling by path is refused naming it, whether the sibling does not build or declares something faulty, and a toolkit that imports none still serves", async () => {
    const root = await scratch();
    await writeFile(join(root, "code/toolkits/shelf.ts"), TOOL);
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."));
    await mkdir(join(root, "code/roles"), { recursive: true });
    await writeFile(
      join(root, "code/roles/gardener.ts"),
      `import { defineRole } from "tend"\nexport default defineRole({ id: "gardener", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], board: "shelf.desk", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "home", offeredFirst: false })\n`,
    );
    const kit = (id: string, name: string, head: string) =>
      `import { defineToolkit, done } from "tend"\n${head}\nexport default defineToolkit({ id: "${id}", name: "${name}", needs: "Needs nothing beside it.", jobs: [], settings: [], secrets: [], tools: { ask: { says: "Asks.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("asked", true) } }, listens: [], words: {}, publishes: {}, base: false, supervises: null, skills: [], components: {}, results: [], ended: async () => {} })\n`;
    for (const id of ["broken", "nameless", "plans", "tasks", "lamp"])
      await mkdir(join(root, `mine/toolkits/${id}`), { recursive: true });
    await writeFile(
      join(root, "mine/toolkits/broken/index.ts"),
      "export const asked = \n",
    );
    await writeFile(
      join(root, "mine/toolkits/nameless/index.ts"),
      kit("nameless", "", "export const asked = true"),
    );
    await writeFile(
      join(root, "mine/toolkits/plans/index.ts"),
      kit(
        "plans",
        "Plans",
        `import { asked } from "../broken/index"\nexport const again = asked`,
      ),
    );
    await writeFile(
      join(root, "mine/toolkits/tasks/index.ts"),
      kit(
        "tasks",
        "Tasks",
        `import { asked } from "../nameless/index"\nexport const again = asked`,
      ),
    );
    await writeFile(
      join(root, "mine/toolkits/lamp/index.ts"),
      kit("lamp", "Lamp", ""),
    );
    const world = {
      files: realWorld().files,
      clock: fakeWorld(FAKE_START).clock,
    };
    const stop = new AbortController();
    const loaded = await loadCode(
      world,
      realBuild(join(root, "builds"), { ...SDK, point: async () => [] }),
      async () => [join(root, "code"), join(root, "mine")],
      [],
      stop.signal,
    );
    stop.abort();
    if (loaded.kind === "refused") throw new Error(loaded.why);
    const line = loaded.code.state().folders[1];
    expect([
      line?.kind === "current"
        ? line.refused.map((one) => [
            one.name,
            one.name === "toolkits/broken" || one.name === "toolkits/nameless"
              ? "its own"
              : one.why,
          ])
        : line?.why,
      loaded.code
        .now()
        .toolkits()
        .map((toolkit) => toolkit.id),
    ]).toEqual([
      [
        ["toolkits/broken", "its own"],
        ["toolkits/nameless", "its own"],
        ["toolkits/plans", "imports toolkits/broken, which is refused"],
        ["toolkits/tasks", "imports toolkits/nameless, which is refused"],
      ],
      ["lamp", "shelf"],
    ] as never);
  });

  describe("a toolkit of yours that is a link to a file elsewhere", () => {
    const kit = (id: string, head: string) =>
      `import { defineToolkit, done } from "tend"\n${head}\nexport default defineToolkit({ id: "${id}", name: "${id}", needs: "Needs nothing beside it.", jobs: [], settings: [], secrets: [], tools: { ask: { says: "Asks.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("asked", true) } }, listens: [], words: {}, publishes: {}, base: false, supervises: null, skills: [], components: {}, results: [], ended: async () => {} })\n`;

    const loadedWith = async (
      written: Readonly<Record<string, string>>,
      links: Readonly<Record<string, string>>,
      typed = "mine",
    ) => {
      const root = await scratch();
      for (const folder of ["code/roles", "mine/toolkits/fan", "mine/lib"])
        await mkdir(join(root, folder), { recursive: true });
      await writeFile(join(root, "code/toolkits/shelf.ts"), TOOL);
      await writeFile(join(root, "code/lib/says.ts"), helper("Counts."));
      await writeFile(join(root, "code/roles/gardener.ts"), GARDENER_ROLE);
      for (const [path, text] of Object.entries(written))
        await writeFile(join(root, path), text);
      for (const [path, target] of Object.entries(links))
        await symlink(target, join(root, path));
      const stop = new AbortController();
      const loaded = await loadCode(
        { files: realWorld().files, clock: fakeWorld(FAKE_START).clock },
        realBuild(join(root, "builds"), { ...SDK, point: async () => [] }),
        async () => [join(root, "code"), join(root, typed)],
        [],
        stop.signal,
      );
      stop.abort();
      if (loaded.kind === "refused") throw new Error(loaded.why);
      const line = loaded.code.state().folders[1];
      return {
        refused: line?.kind === "current" ? line.refused : line?.why,
        toolkits: loaded.code
          .now()
          .toolkits()
          .map((toolkit): string => toolkit.id),
      };
    };

    test("loads under the link's own name, with what it imports beside the real file", async () => {
      expect(
        await loadedWith(
          {
            "mine/lib/speed.ts": "export const speed = 3\n",
            "mine/lib/fan.ts": kit("fan", `export { speed } from "./speed"`),
          },
          { "mine/toolkits/fan.ts": "../lib/fan.ts" },
        ),
      ).toEqual({ refused: [], toolkits: ["fan", "shelf"] });
    }, 2_000);

    test.skipIf(!existsSync(import.meta.dir.toUpperCase()))(
      "loads, as the toolkit beside it does, when your folder's path is typed in another case",
      async () => {
        expect(
          await loadedWith(
            {
              "mine/lib/fan.ts": kit("fan", ""),
              "mine/toolkits/vase.ts": kit("vase", ""),
            },
            { "mine/toolkits/fan.ts": "../lib/fan.ts" },
            "MINE",
          ),
        ).toEqual({ refused: [], toolkits: ["fan", "shelf", "vase"] });
      },
      2_000,
    );

    test("is refused naming the refused sibling it imports, and so is a toolkit that imports the link", async () => {
      const { refused, toolkits } = await loadedWith(
        {
          "mine/toolkits/broken.ts": "export const asked = true\n",
          "mine/lib/fan.ts": kit(
            "fan",
            `import { asked } from "../toolkits/broken"\nexport const again = asked`,
          ),
          "mine/toolkits/lamp.ts": kit("lamp", `export { again } from "./fan"`),
          "mine/toolkits/vase.ts": kit("vase", ""),
        },
        { "mine/toolkits/fan.ts": "../lib/fan.ts" },
      );
      expect({ refused, toolkits }).toEqual({
        refused: [
          {
            name: "toolkits/broken.ts",
            why: "does not default-export a toolkit made by defineToolkit",
          },
          {
            name: "toolkits/fan.ts",
            why: "imports toolkits/broken.ts, which is refused",
          },
          {
            name: "toolkits/lamp.ts",
            why: expect.stringMatching(
              /^imports toolkits\/(broken|fan)\.ts, which is refused$/,
            ),
          },
        ],
        toolkits: ["shelf", "vase"],
      });
    }, 2_000);

    test("is refused with the toolkit it repeats when two links reach one file", async () => {
      const why =
        "toolkits/breeze.ts and toolkits/fan.ts both have the id fan: give each an id of its own";
      expect(
        await loadedWith(
          { "mine/lib/fan.ts": kit("fan", "") },
          {
            "mine/toolkits/breeze.ts": "../lib/fan.ts",
            "mine/toolkits/fan.ts": "../lib/fan.ts",
          },
        ),
      ).toEqual({
        refused: [
          { name: "toolkits/breeze.ts", why },
          { name: "toolkits/fan.ts", why },
        ],
        toolkits: ["shelf"],
      });
    }, 2_000);

    test("is refused alone when it is a second name for a toolkit already in the folder, which still loads with what imports it", async () => {
      expect(
        await loadedWith(
          {
            "mine/toolkits/fan.ts": kit("fan", "export const speed = 3"),
            "mine/toolkits/lamp.ts": kit(
              "lamp",
              `export { speed } from "./fan"`,
            ),
          },
          { "mine/toolkits/breeze.ts": "fan.ts" },
        ),
      ).toEqual({
        refused: [
          {
            name: "toolkits/breeze.ts",
            why: "is a link to toolkits/fan.ts, which Tend already reads: remove the link",
          },
        ],
        toolkits: ["fan", "lamp", "shelf"],
      });
    }, 2_000);

    test("is refused naming the refused sibling that files under its own name import", async () => {
      const { refused, toolkits } = await loadedWith(
        {
          "mine/toolkits/broken.ts": "export const asked = true\n",
          "mine/toolkits/fan/helper.ts": `export { asked } from "../broken"\n`,
          "mine/lib/fan.ts": kit(
            "fan",
            `export { asked } from "../toolkits/fan/helper"`,
          ),
        },
        { "mine/toolkits/fan.ts": "../lib/fan.ts" },
      );
      expect({ refused, toolkits }).toEqual({
        refused: [
          {
            name: "toolkits/broken.ts",
            why: "does not default-export a toolkit made by defineToolkit",
          },
          {
            name: "toolkits/fan.ts",
            why: "imports toolkits/broken.ts, which is refused",
          },
        ],
        toolkits: ["shelf"],
      });
    }, 2_000);

    test("is refused alone when the file it points to is gone, and the toolkits beside it load", async () => {
      const { refused, toolkits } = await loadedWith(
        {
          "mine/lib/fan.ts": kit("fan", ""),
          "mine/toolkits/vase.ts": kit("vase", ""),
        },
        {
          "mine/toolkits/fan.ts": "../lib/fan.ts",
          "mine/toolkits/gone.ts": "../lib/gone.ts",
        },
      );
      expect({ refused, toolkits }).toEqual({
        refused: [
          {
            name: "toolkits/gone.ts",
            why: expect.stringContaining("gone.ts"),
          },
        ],
        toolkits: ["fan", "shelf", "vase"],
      });
    }, 2_000);
  });

  test("your folder beside the shipped one: with one entry broken, the shipped code and the entry beside it load and the refusal names the file and line; built, each folder keeps its own output", async () => {
    const root = await scratch();
    await writeFile(join(root, "code/toolkits/shelf.ts"), TOOL);
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts."));
    await mkdir(join(root, "code/roles"), { recursive: true });
    await writeFile(
      join(root, "code/roles/gardener.ts"),
      `import { defineRole } from "tend"\nexport default defineRole({ id: "gardener", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], board: "shelf.desk", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "home", offeredFirst: false })\n`,
    );
    await mkdir(join(root, "mine/roles"), { recursive: true });
    await writeFile(
      join(root, "mine/roles/counter.ts"),
      `import { defineRole } from "tend"\nexport default defineRole({ id: "counter", tools: ["shelf.count"], listens: [], skills: [], settings: [], secrets: [], board: "shelf.desk", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "role-1", offeredFirst: false })\n`,
    );
    await writeFile(
      join(root, "mine/roles/broken.ts"),
      "export default defineRole({ id: \n",
    );
    const world = {
      files: realWorld().files,
      clock: fakeWorld(FAKE_START).clock,
    };
    const stop = new AbortController();
    const broken = await loadCode(
      world,
      realBuild(join(root, "builds"), SDK),
      async () => [join(root, "code"), join(root, "mine")],
      [],
      stop.signal,
    );
    await rm(join(root, "mine/roles/broken.ts"));
    const built = await loadCode(
      world,
      realBuild(join(root, "builds"), SDK),
      async () => [join(root, "code"), join(root, "mine")],
      [],
      stop.signal,
    );
    stop.abort();
    if (broken.kind === "refused" || built.kind === "refused")
      throw new Error("the shipped code did not load");
    const refused = refusedIn(broken.code.state());
    expect([
      broken.code
        .now()
        .roles()
        .map((role) => role.id),
      refused.length,
      refused[0]?.includes(`${join(root, "mine/roles/broken.ts")}:`),
    ]).toEqual([["gardener", "counter"], 1, true] as never);
    expect([
      built.code.state().kind,
      built.code
        .now()
        .listing(RoleId.spelled("counter"))
        .map((one) => one.call),
    ]).toEqual(["current", ["shelf.count"]] as never);
    expect(await filesIn(join(root, "builds"))).toEqual([
      expect.stringMatching(/^counter-/),
      expect.stringMatching(/^gardener-/),
      expect.stringMatching(/^shelf-/),
    ]);
  });
});

describe("your folder, however its path is typed", () => {
  const placed = async (): Promise<string> => {
    const root = await scratch();
    for (const folder of [
      "code/roles",
      "mine/toolkits",
      "mine/lib",
      "other/deep",
    ])
      await mkdir(join(root, folder), { recursive: true });
    await writeFile(join(root, "code/lib/says.ts"), helper("Counts"));
    await writeFile(join(root, "code/toolkits/shelf.ts"), TOOL);
    await writeFile(join(root, "code/roles/gardener.ts"), GARDENER_ROLE);
    await writeFile(join(root, "mine/lib/says.ts"), helper("Shines"));
    await writeFile(
      join(root, "mine/toolkits/lamp.ts"),
      TOOL.replace(`"shelf"`, `"lamp"`).replace(`"Shelf"`, `"Lamp"`),
    );
    await symlink(join(root, "mine"), join(root, "link"));
    await symlink(join(root, "other/deep"), join(root, "away"));
    return root;
  };

  const SHAPES = [
    ["mine", "mine"],
    ["mine/", "mine"],
    ["mine//", "mine"],
    ["/mine", "mine"],
    ["./mine", "mine"],
    ["mine/.", "mine"],
    ["other/../mine", "mine"],
    ["link", "link"],
    ["link/", "link"],
    ["away/../mine", "mine"],
  ] as const;

  test.each(SHAPES)(
    "%s loads as %s at start, and again when it is chosen while the daemon runs",
    async (typed, plain) => {
      const root = await placed();
      const stop = new AbortController();
      const loadedWith = async (asking: () => readonly string[]) => {
        const loaded = await loadCode(
          { files: realWorld().files, clock: fakeWorld(FAKE_START).clock },
          realBuild(join(root, "builds"), SDK),
          async () => [join(root, "code"), ...asking()],
          [],
          stop.signal,
        );
        if (loaded.kind === "refused") throw new Error(loaded.why);
        return loaded.code;
      };
      const yours = (state: CodeState) =>
        state.folders.slice(1).map(({ folder, kind, toolkits }) => ({
          path: folder.path,
          kind,
          toolkits,
        }));
      const chosen = ownFoldersOf(`${root}/${typed}`);
      const atStart = await loadedWith(() => chosen);
      let named: readonly string[] = [];
      const later = await loadedWith(() => named);
      named = chosen;
      await later.reread();
      stop.abort();
      const loaded = [
        {
          path: join(root, plain),
          kind: "current" as const,
          toolkits: [ToolkitId.spelled("lamp")],
        },
      ];
      expect([yours(atStart.state()), yours(later.state())]).toEqual([
        loaded,
        loaded,
      ]);
    },
  );
});

// A file system may stamp files only every few milliseconds, and a build is kept only when its files are older than it.
const stamped = (): Promise<void> => Bun.sleep(20);

describe("on-disk build cache", () => {
  test("a second build of an unchanged folder reuses its cached outputs without calling Bun.build, and invalidates on edits, shadowing files, symlink retargets and pruning", async () => {
    const root = await scratch();
    const builds = join(root, "builds");
    const entry = join(root, "code/toolkits/shelf.ts");
    const helperDir = join(root, "code/lib/says");
    const realTargetA = join(root, "external/a.ts");
    const realTargetB = join(root, "external/b.ts");
    await mkdir(helperDir, { recursive: true });
    await mkdir(join(root, "external"), { recursive: true });
    await writeFile(realTargetA, 'export const mark = "A"\n');
    await writeFile(realTargetB, 'export const mark = "B"\n');
    await symlink(realTargetA, join(root, "code/lib/link.ts"));
    await writeFile(join(helperDir, "index.ts"), helper("From index."));
    await writeFile(
      entry,
      'import { says } from "../lib/says"\nimport { mark } from "../lib/link"\nexport const value = `${says}:${mark}`\n',
    );
    const folder = { kind: "shipped" as const, path: join(root, "code") };

    const builtSpy = spyOn(Bun, "build");
    try {
      await stamped();
      const first = await realBuild(builds, SDK)(folder, [entry], never);
      expect(first.kind).toBe("built");
      expect(builtSpy).toHaveBeenCalledTimes(1);

      // Fresh realBuild instance hits the on-disk cache without invoking Bun.build.
      const second = await realBuild(builds, SDK)(folder, [entry], never);
      expect(second.kind).toBe("built");
      expect(builtSpy).toHaveBeenCalledTimes(1);
      const readValue = (res: typeof first): string => {
        if (res.kind !== "built") return res.kind;
        const one = res.entries.get(entry);
        return one?.kind === "built"
          ? ((one.module as { value: string }).value ?? "")
          : (one?.kind ?? "missing");
      };
      expect(readValue(first)).toBe("From index.:A");
      expect(readValue(second)).toBe("From index.:A");

      // Editing a source file invalidates the cache.
      await writeFile(join(helperDir, "index.ts"), helper("Edited."));
      await stamped();
      const third = await realBuild(builds, SDK)(folder, [entry], never);
      expect(builtSpy).toHaveBeenCalledTimes(2);
      expect(readValue(third)).toBe("Edited.:A");

      // Adding a file that shadows directory/index.ts invalidates the cache.
      await writeFile(join(root, "code/lib/says.ts"), helper("Shadowed."));
      await stamped();
      const fourth = await realBuild(builds, SDK)(folder, [entry], never);
      expect(builtSpy).toHaveBeenCalledTimes(3);
      expect(readValue(fourth)).toBe("Shadowed.:A");

      // Retargeting a symlink invalidates the cache.
      await unlink(join(root, "code/lib/link.ts"));
      await symlink(realTargetB, join(root, "code/lib/link.ts"));
      await stamped();
      const fifth = await realBuild(builds, SDK)(folder, [entry], never);
      expect(builtSpy).toHaveBeenCalledTimes(4);
      expect(readValue(fifth)).toBe("Shadowed.:B");

      // Pruning a deleted folder also removes its cache manifest.
      const otherDir = join(root, "other");
      const otherEntry = join(otherDir, "toolkits/lamp.ts");
      await mkdir(join(otherDir, "toolkits"), { recursive: true });
      await writeFile(otherEntry, 'export const value = "Shines."\n');
      const shared = realBuild(builds, SDK);
      await shared({ kind: "shipped", path: otherDir }, [otherEntry], never);
      await rm(otherDir, { recursive: true, force: true });
      await shared(folder, [entry], never);
      const cacheFiles = await readdir(`${builds}-cache`);
      expect(cacheFiles).toHaveLength(1);
    } finally {
      builtSpy.mockRestore();
    }
  });

  test.each([
    ["written in place", "entry"],
    ["put there by a rename", "entry"],
    ["written in place", "shared"],
    ["put there new, before the one that was read", "shadow"],
    ["whose folder was replaced by another", "folder"],
  ])(
    "a file %s while its folder is built (%s) is what the next build serves",
    async (how, which) => {
      const root = await mkdtemp(join(tmpdir(), "tend-loader-cache-race-"));
      folders.push(root);
      const builds = join(root, "builds");
      const entry = join(root, "code/toolkits/gate.ts");
      const shared = join(root, "code/lib/says/index.ts");
      await mkdir(join(root, "code/toolkits"), { recursive: true });
      await mkdir(join(root, "code/lib/says"), { recursive: true });
      const gate = `gate-${crypto.randomUUID()}`;
      const reached = Promise.withResolvers<void>();
      const goesOn = Promise.withResolvers<void>();
      Reflect.set(globalThis, gate, () => {
        reached.resolve();
        return goesOn.promise;
      });
      const source = (own: string): string =>
        `import { says } from "../lib/says"\nawait globalThis[${JSON.stringify(gate)}]?.()\nexport const value = \`${own}:\${says}\`\n`;
      await writeFile(shared, 'export const says = "old"\n');
      await mkdir(join(root, "other"), { recursive: true });
      await writeFile(
        join(root, "other/index.ts"),
        'export const says = "new"\n',
      );
      const next = join(root, "next.ts");
      await writeFile(next, source("new"));
      await writeFile(entry, source("old"));
      const folder = { kind: "shipped" as const, path: join(root, "code") };
      const valueOf = async (): Promise<string> => {
        const built = await realBuild(builds, SDK)(folder, [entry], never);
        const one = built.kind === "built" ? built.entries.get(entry) : null;
        return one?.kind === "built"
          ? (one.module as { value: string }).value
          : "not built";
      };
      try {
        await stamped();
        const first = valueOf();
        await reached.promise;
        if (which === "shared")
          await writeFile(shared, 'export const says = "new"\n');
        else if (which === "shadow")
          await writeFile(
            join(root, "code/lib/says.ts"),
            'export const says = "new"\n',
          );
        else if (which === "folder") {
          await rename(join(root, "code/lib/says"), join(root, "was"));
          await rename(join(root, "other"), join(root, "code/lib/says"));
        } else if (how.includes("rename")) await rename(next, entry);
        else await writeFile(entry, source("new"));
        goesOn.resolve();
        expect(await first).toBe("old:old");
        expect(await valueOf()).toBe(which === "entry" ? "new:old" : "old:new");
      } finally {
        Reflect.deleteProperty(globalThis, gate);
      }
    },
  );

  test("a file of the person's own folder saved while it is built is what the next build serves", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-loader-cache-own-"));
    folders.push(root);
    const entry = join(root, "own/toolkits/lamp.ts");
    await mkdir(join(root, "own/toolkits"), { recursive: true });
    await writeFile(entry, 'export const value = "old"\n');
    const build = realBuild(join(root, "builds"), SDK);
    const valueOf = async (): Promise<string> => {
      const built = await build(
        { kind: "yours", path: join(root, "own") },
        [entry],
        never,
      );
      const one = built.kind === "built" ? built.entries.get(entry) : null;
      return one?.kind === "built"
        ? (one.module as { value: string }).value
        : "not built";
    };
    const bundle = Bun.build;
    const spy = spyOn(Bun, "build").mockImplementationOnce(async (asked) => {
      const output = await bundle(asked);
      await writeFile(entry, 'export const value = "new"\n');
      return output;
    });
    try {
      expect([await valueOf(), await valueOf()]).toEqual(["old", "new"]);
    } finally {
      spy.mockRestore();
    }
  });

  test("a damaged cached output file heals automatically and runtime version changes invalidate the build cache", async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-loader-cache-heal-"));
    folders.push(root);
    const builds = join(root, "builds");
    const entryA = join(root, "code/toolkits/alpha.ts");
    const entryB = join(root, "code/toolkits/beta.ts");
    const sharedLib = join(root, "code/lib/shared.ts");
    await mkdir(join(root, "code/toolkits"), { recursive: true });
    await mkdir(join(root, "code/lib"), { recursive: true });
    await writeFile(sharedLib, 'export const shared = "ok"\n');
    await writeFile(
      entryA,
      'import { shared } from "../lib/shared"\nexport const value = `a:${shared}`\n',
    );
    await writeFile(
      entryB,
      'import { shared } from "../lib/shared"\nexport const value = `b:${shared}`\n',
    );
    const folder = { kind: "shipped" as const, path: join(root, "code") };
    const entries = [entryA, entryB];
    const valueOf = (
      res: Awaited<ReturnType<ReturnType<typeof realBuild>>>,
      entry: string,
    ): string => {
      if (res.kind !== "built") return res.kind;
      const one = res.entries.get(entry);
      return one?.kind === "built"
        ? ((one.module as { value: string }).value ?? "")
        : (one?.kind ?? "missing");
    };

    const builtSpy = spyOn(Bun, "build");
    try {
      const sdkV1 = { ...SDK, runtime: "0.1.0:digest-a" };
      await stamped();
      const first = await realBuild(builds, sdkV1)(folder, entries, never);
      expect([
        valueOf(first, entryA),
        valueOf(first, entryB),
        builtSpy.mock.calls.length,
      ]).toEqual(["a:ok", "b:ok", 1]);

      // Locate the cached manifest and truncate one of the emitted outputs.
      const cacheFiles = await readdir(`${builds}-cache`);
      expect(cacheFiles).toHaveLength(1);
      const manifestPath = join(`${builds}-cache`, cacheFiles[0]!);
      const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as {
        readonly files: readonly (readonly [string, string])[];
        bunVersion: string;
      };
      expect(manifest.files.length).toBeGreaterThanOrEqual(2);
      await writeFile(manifest.files[0]![0], "export const broken =");

      // A fresh realBuild detects the damaged output, rebuilds, and loads cleanly.
      await stamped();
      const healed = await realBuild(builds, sdkV1)(folder, entries, never);
      expect([
        valueOf(healed, entryA),
        valueOf(healed, entryB),
        builtSpy.mock.calls.length,
      ]).toEqual(["a:ok", "b:ok", 2]);

      // Subsequent call hits the healed cache.
      const hit = await realBuild(builds, sdkV1)(folder, entries, never);
      expect([
        valueOf(hit, entryA),
        valueOf(hit, entryB),
        builtSpy.mock.calls.length,
      ]).toEqual(["a:ok", "b:ok", 2]);

      // Changing the Tend runtime version invalidates the cache.
      const sdkV2 = { ...SDK, runtime: "0.2.0:digest-b" };
      const upgraded = await realBuild(builds, sdkV2)(folder, entries, never);
      expect([
        valueOf(upgraded, entryA),
        valueOf(upgraded, entryB),
        builtSpy.mock.calls.length,
      ]).toEqual(["a:ok", "b:ok", 3]);

      // A cache manifest recorded under a different Bun version is rejected.
      const manifestV2 = JSON.parse(await readFile(manifestPath, "utf8")) as {
        bunVersion: string;
      };
      manifestV2.bunVersion = "0.0.0-other";
      await writeFile(manifestPath, JSON.stringify(manifestV2));
      await stamped();
      const rebuilt = await realBuild(builds, sdkV2)(folder, entries, never);
      expect([
        valueOf(rebuilt, entryA),
        valueOf(rebuilt, entryB),
        builtSpy.mock.calls.length,
      ]).toEqual(["a:ok", "b:ok", 4]);
    } finally {
      builtSpy.mockRestore();
    }
  });
});

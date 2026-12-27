import { afterAll, describe, expect, test } from "bun:test";
import {
  mkdir,
  mkdtemp,
  realpath,
  rename,
  rm,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

import * as sdk from "../../../../packages/tend/src/index";
import {
  fakeWorld,
  FAKE_START,
  seededRandom,
  type ManualClock,
} from "../../../../packages/world/src/fake";
import type { Files } from "../../../../packages/world/src/index";
import { realWorld } from "../../../../packages/world/src/real";
import { BEAT_MS, loadCode, WHOLE_BEATS, type Build, type Code } from "./index";
import { realBuild } from "./real";

const SDK = { modules: { tend: sdk }, point: async () => [] };
const folders: string[] = [];

afterAll(async () => {
  await Promise.all(
    folders.map((folder) => rm(folder, { recursive: true, force: true })),
  );
});

const toolkit = (
  id: string,
  from: string,
  how = "",
): string => `import { defineToolkit, done } from "tend"
import ${how === "" ? "{ says }" : "says"} from "${from}"${how}
export default defineToolkit({
  id: "${id}", name: "${id}", needs: "Needs nothing beside it.",
  jobs: [], settings: [], secrets: [],
  tools: { count: { says, input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("count", 0) } },
  listens: [], words: {}, publishes: {}, base: false, supervises: null,
  skills: [], components: { desk: [] }, results: [], ended: async () => {},
})
`;
const role = (
  id: string,
  tool: string,
): string => `import { defineRole } from "tend"
export default defineRole({ id: "${id}", tools: ["${tool}.count"], listens: [], skills: [], settings: [], secrets: [], board: "${tool}.desk", helpers: [], carries: [], worksIn: { kind: "folder" }, programTools: "all", palette: "home", offeredFirst: false })
`;
const helper = (says: string): string =>
  `export const says = ${JSON.stringify(says)}\n`;
const TEXT = ` with { type: "text" }`;

const put = async (path: string, text: string): Promise<void> => {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text);
};

const planted = async (
  mine: Readonly<Record<string, string>>,
): Promise<{ readonly root: string; readonly own: string }> => {
  const root = await realpath(await mkdtemp(join(tmpdir(), "tend-watched-")));
  folders.push(root);
  await put(`${root}/code/toolkits/shelf.ts`, toolkit("shelf", "../says"));
  await put(`${root}/code/says.ts`, helper("Shelf"));
  await put(`${root}/code/roles/gardener.ts`, role("gardener", "shelf"));
  for (const [path, text] of Object.entries(mine))
    await put(`${root}/own/${path}`, text);
  return { root, own: `${root}/own` };
};

type Running = {
  readonly code: Code;
  readonly calls: string[];
  builds(): number;
  beat(): Promise<void>;
  stop(): void;
};

const CALLS = ["list", "kind", "stamp", "canonicalize", "read"] as const;

const counting = (calls: string[]): Files => {
  const { files } = realWorld();
  const counted = CALLS.map((name) => [
    name,
    (path: string) => {
      calls.push(path);
      return files[name](path);
    },
  ]);
  return { ...files, ...Object.fromEntries(counted) };
};

const looked = async (clock: ManualClock): Promise<void> => {
  while (clock.pending().length === 0)
    await new Promise((done) => setImmediate(done));
};

const running = async (
  root: string,
  name: string,
  wrapped: (build: Build) => Build,
): Promise<Running> => {
  const { clock } = fakeWorld(FAKE_START);
  const calls: string[] = [];
  const stop = new AbortController();
  let builds = 0;
  const build = wrapped(realBuild(`${root}/builds-${name}`, SDK));
  const loaded = await loadCode(
    { files: counting(calls), clock },
    (...asked) => {
      builds += 1;
      return build(...asked);
    },
    async () => [`${root}/code`, `${root}/own`],
    [],
    stop.signal,
  );
  if (loaded.kind === "refused") throw new Error(loaded.why);
  return {
    code: loaded.code,
    calls,
    builds: () => builds,
    beat: async () => {
      await looked(clock);
      clock.advance(BEAT_MS);
      await looked(clock);
    },
    stop: () => stop.abort(),
  };
};

// What a compiled daemon answers for its shipped folder: no file was read.
const compiled =
  (build: Build): Build =>
  async (folder, entries, signal) => {
    const built = await build(folder, entries, signal);
    return folder.kind === "shipped" && built.kind === "built"
      ? { ...built, reads: [], dependencies: undefined }
      : built;
  };

const everyFile =
  (build: Build): Build =>
  async (folder, entries, signal) => ({
    ...(await build(folder, entries, signal)),
    reads: undefined,
  });

const wordsOf = (code: Code): Readonly<Record<string, string>> =>
  Object.fromEntries(
    code
      .now()
      .toolkits()
      .flatMap((one) =>
        Object.values(one.tools).map((tool) => [one.id, tool.says]),
      ),
  );

const servedBy = (code: Code): unknown => ({
  words: wordsOf(code),
  roles: code
    .now()
    .roles()
    .map((one) => one.id),
  kind: code.state().kind,
  folders: code.state().folders,
});

const NOTES = Object.fromEntries(
  Array.from({ length: 300 }, (_, at) => [`notes/${at % 7}/${at}.md`, "note"]),
);

describe("what an ordinary look reads", () => {
  test("with nothing changed, looks between whole ones read nothing of the compiled shipped folder and none of the files no toolkit reads", async () => {
    const { root, own } = await planted({
      ...NOTES,
      "toolkits/lamp.ts": toolkit("lamp", "../lib/deep/says"),
      "lib/deep/says.ts": helper("Lamp"),
    });
    const live = await running(root, "one", compiled);
    await live.beat();
    live.calls.length = 0;
    await live.beat();
    const ordinary = [...live.calls];
    for (let at = 3; at < WHOLE_BEATS; at += 1) await live.beat();
    live.calls.length = 0;
    await live.beat();
    const whole = [...live.calls];
    live.stop();
    expect([
      ordinary.filter((path) => path.startsWith(`${root}/code/`)),
      ordinary.filter((path) => path.startsWith(`${own}/notes/`)),
      ordinary.length < 20,
      whole.filter((path) => path.startsWith(`${own}/notes/`)).length > 600,
      whole.includes(`${root}/code/says.ts`),
      live.builds(),
    ]).toEqual([[], [], true, true, true, 2]);
  });

  test("a build that does not say what it read, and a folder with anything refused, are looked at whole on every beat", async () => {
    const { root, own } = await planted({
      ...NOTES,
      "toolkits/lamp.ts": "export default 1",
      "lib/says.ts": helper("Lamp"),
    });
    const live = await running(root, "one", (build) => build);
    await live.beat();
    live.calls.length = 0;
    await live.beat();
    const refused = [...live.calls];
    await put(`${own}/toolkits/lamp.ts`, toolkit("lamp", "../lib/says"));
    await live.beat();
    live.calls.length = 0;
    await live.beat();
    live.stop();
    expect([
      refused.filter((path) => path.startsWith(`${own}/notes/`)).length > 600,
      live.calls.filter((path) => path.startsWith(`${own}/notes/`)),
      live.calls.includes(`${root}/code/says.ts`),
      wordsOf(live.code).lamp,
    ]).toEqual([true, [], true, "Lamp"]);
  });
});

type Case = {
  readonly what: string;
  readonly mine: Readonly<Record<string, string>>;
  readonly links?: Readonly<Record<string, string>>;
  readonly change: (own: string) => Promise<unknown>;
  readonly lamp: string | undefined;
};

const LAMP = {
  "toolkits/lamp.ts": toolkit("lamp", "../lib/says"),
  "lib/says.ts": helper("Before"),
};

const CASES: readonly Case[] = [
  {
    what: "an edit in place to a file a toolkit imports",
    mine: LAMP,
    change: (own) => put(`${own}/lib/says.ts`, helper("After")),
    lamp: "After",
  },
  {
    what: "an atomic save by rename",
    mine: LAMP,
    change: async (own) => {
      await put(`${own}/lib/.says.tmp`, helper("After"));
      await rename(`${own}/lib/.says.tmp`, `${own}/lib/says.ts`);
    },
    lamp: "After",
  },
  {
    what: "a new toolkit",
    mine: {
      "toolkits/other.ts": toolkit("other", "./part/x"),
      "toolkits/part/x.ts": helper("x"),
    },
    change: async (own) => {
      await put(`${own}/shared/new/says.ts`, helper("After"));
      await put(
        `${own}/toolkits/lamp/index.ts`,
        toolkit("lamp", "../../shared/new/says"),
      );
    },
    lamp: "After",
  },
  {
    what: "the first toolkit of a folder that held none",
    mine: { "toolkits/README.md": "none yet" },
    change: async (own) => {
      await put(`${own}/lib/says.ts`, helper("After"));
      await put(`${own}/toolkits/lamp.ts`, toolkit("lamp", "../lib/says"));
    },
    lamp: "After",
  },
  {
    what: "a deleted toolkit",
    mine: LAMP,
    change: (own) => unlink(`${own}/toolkits/lamp.ts`),
    lamp: undefined,
  },
  {
    what: "a checkout that changes many files",
    mine: { ...NOTES, ...LAMP },
    change: async (own) => {
      await Promise.all(
        Object.keys(NOTES).map((path) => put(`${own}/${path}`, "other")),
      );
      await rm(`${own}/lib`, { recursive: true });
      await put(`${own}/words/says.ts`, helper("After"));
      await put(`${own}/toolkits/lamp.ts`, toolkit("lamp", "../words/says"));
    },
    lamp: "After",
  },
  {
    what: "a retargeted link outside toolkits/",
    mine: {
      "toolkits/lamp.ts": toolkit("lamp", "../linked/says"),
      "vault/one.ts": helper("Before"),
      "vault/two.ts": helper("After"),
    },
    links: { "linked/says.ts": "../vault/one.ts" },
    change: async (own) => {
      await unlink(`${own}/linked/says.ts`);
      await symlink("../vault/two.ts", `${own}/linked/says.ts`);
    },
    lamp: "After",
  },
  {
    what: "an edit to the file a link names",
    mine: { ...LAMP, "vault/deep/one.ts": helper("Before") },
    links: { "lib/says.ts": "../vault/deep/one.ts" },
    change: (own) => put(`${own}/vault/deep/one.ts`, helper("After")),
    lamp: "After",
  },
  {
    what: "a new file that takes the place of a folder's index",
    mine: {
      "toolkits/lamp.ts": toolkit("lamp", "../lib/deep/says"),
      "lib/deep/says/index.ts": helper("Before"),
    },
    change: (own) => put(`${own}/lib/deep/says.ts`, helper("After")),
    lamp: "After",
  },
  {
    what: "a note imported as text",
    mine: {
      "toolkits/lamp.ts": toolkit("lamp", "../notes/says.md", TEXT),
      "notes/says.md": "Before",
    },
    change: (own) => put(`${own}/notes/says.md`, "After"),
    lamp: "After",
  },
  {
    what: "a file reached by a path of tsconfig.json",
    mine: {
      "toolkits/lamp.ts": toolkit("lamp", "@words/says"),
      "tsconfig.json": `{ "compilerOptions": { "paths": { "@words/*": ["./far/words/*"] } } }`,
      "far/words/says.ts": helper("Before"),
    },
    change: (own) => put(`${own}/far/words/says.ts`, helper("After")),
    lamp: "After",
  },
  {
    what: "an import that was missing",
    mine: { "toolkits/lamp.ts": toolkit("lamp", "../far/off/says") },
    change: (own) => put(`${own}/far/off/says.ts`, helper("After")),
    lamp: "After",
  },
  {
    what: "a folder taken away and made again",
    mine: LAMP,
    change: async (own) => {
      await rename(own, `${own}-was`);
      await put(`${own}/toolkits/lamp.ts`, toolkit("lamp", "../lib/says"));
      await put(`${own}/lib/says.ts`, helper("After"));
    },
    lamp: "After",
  },
];

describe("a change to your folder is served by the next look", () => {
  test.each(CASES)("$what", async ({ mine, links, change, lamp }) => {
    const { root, own } = await planted(mine);
    for (const [path, to] of Object.entries(links ?? {})) {
      await rm(`${own}/${path}`, { force: true });
      await mkdir(dirname(`${own}/${path}`), { recursive: true });
      await symlink(to, `${own}/${path}`);
    }
    const live = await running(root, "one", compiled);
    for (let at = 0; at < 2; at += 1) await live.beat();
    await change(own);
    await live.beat();
    live.stop();
    expect([wordsOf(live.code).lamp, live.code.state().kind]).toEqual([
      lamp,
      "current",
    ]);
  });

  test("a file imported by other capitals than the disk lists is served where the disk answers to both", async () => {
    const { root, own } = await planted({
      "toolkits/lamp.ts": toolkit("lamp", "../LIB/Says"),
      "lib/says.ts": helper("Before"),
    });
    const answers =
      (await realWorld().files.kind(`${own}/LIB/Says.ts`)).kind === "file";
    const live = await running(root, "one", compiled);
    await live.beat();
    await put(`${own}/lib/says.ts`, helper("After"));
    await live.beat();
    live.stop();
    expect(wordsOf(live.code).lamp).toBe(answers ? "After" : undefined);
  });

  test("a file saved while its build runs is built again by the next look", async () => {
    const { root, own } = await planted(LAMP);
    let during: (() => Promise<void>) | null = null;
    const live = await running(root, "one", (build) => async (...asked) => {
      const answer = await compiled(build)(...asked);
      if (asked[0].kind === "yours") {
        await during?.();
        during = null;
      }
      return answer;
    });
    await live.beat();
    during = () => put(`${own}/lib/says.ts`, helper("Second"));
    await put(`${own}/lib/says.ts`, helper("First"));
    await live.beat();
    const first = wordsOf(live.code).lamp;
    await live.beat();
    live.stop();
    expect([first, wordsOf(live.code).lamp]).toEqual(["First", "Second"]);
  });

  test("an edit to the shipped folder of a compiled daemon is served by the next whole look, and each edit after it by the next look", async () => {
    const { root } = await planted(LAMP);
    let edited = false;
    const live = await running(
      root,
      "one",
      (build) =>
        (...asked) =>
          (edited ? build : compiled(build))(...asked),
    );
    edited = true;
    await put(`${root}/code/says.ts`, helper("One"));
    let beats = 0;
    while (wordsOf(live.code).shelf !== "One" && beats < 100) {
      await live.beat();
      beats += 1;
    }
    await put(`${root}/code/says.ts`, helper("Two"));
    await live.beat();
    live.stop();
    expect([beats, wordsOf(live.code).shelf]).toEqual([WHOLE_BEATS, "Two"]);
  });
});

const FILES = [
  "toolkits/lamp.ts",
  "toolkits/desk/index.ts",
  "toolkits/part/words.ts",
  "roles/keeper.ts",
  "lib/says.ts",
  "lib/says/index.ts",
  "far/off/words.ts",
  "notes/says.md",
  "notes/other.md",
  "tsconfig.json",
] as const;
const IMPORTS = [
  "../lib/says",
  "../far/off/words",
  "../toolkits/part/words",
  "../linked/one",
] as const;

const TREE = {
  "toolkits/lamp.ts": toolkit("lamp", "../lib/says"),
  "toolkits/desk/index.ts": toolkit("desk", "../../far/off/words"),
  "toolkits/part/words.ts": helper("Words of part"),
  "roles/keeper.ts": role("keeper", "lamp"),
  "lib/says.ts": helper("Words of lib"),
  "far/off/words.ts": helper("Words far off"),
  "notes/says.md": "Words of a note",
};

const shuffled = (seed: number) => {
  const random = seededRandom(BigInt(seed));
  const word = new Uint32Array(1);
  return <T>(from: readonly T[]): T => {
    random.fill(new Uint8Array(word.buffer));
    return from[word[0]! % from.length]!;
  };
};

const changed = async (
  own: string,
  pick: ReturnType<typeof shuffled>,
  turn: number,
): Promise<string> => {
  const file = pick(FILES);
  const path = `${own}/${file}`;
  const textOf = (): string => {
    if (file === "tsconfig.json") return `{ "compilerOptions": {} }`;
    if (file.endsWith(".md")) return `Note ${turn}`;
    if (file.startsWith("roles/"))
      return role(pick(["keeper", "sweeper"]), pick(["lamp", "shelf", "gone"]));
    if (file === "toolkits/lamp.ts" || file === "toolkits/desk/index.ts") {
      const up = file === "toolkits/lamp.ts" ? "" : "../";
      return pick([true, true, false])
        ? toolkit(pick(["lamp", "desk"]), up + pick(IMPORTS))
        : toolkit(pick(["lamp", "desk"]), `${up}../notes/says.md`, TEXT);
    }
    return pick([
      helper(`Words ${turn}`),
      helper(`Words ${turn}`),
      `export { says } from "${file.startsWith("far") ? "../../lib/says" : "../far/off/words"}"\n`,
      "export const says = ",
    ]);
  };
  const how = pick([
    "write",
    "write",
    "write",
    "save",
    "remove",
    "drop",
    "link",
    "checkout",
    "checkout",
  ] as const);
  const cleared = async (at: string): Promise<void> =>
    rm(at, { recursive: true, force: true });
  if (how === "remove") await cleared(path);
  if (how === "drop") await cleared(`${own}/${file.split("/")[0]!}`);
  if (how === "write") await put(path, textOf());
  if (how === "save") {
    await put(`${path}.draft`, textOf());
    await rename(`${path}.draft`, path);
  }
  if (how === "checkout")
    for (const [at, text] of Object.entries(TREE))
      await put(`${own}/${at}`, text.replace("Words", `Words ${turn}`));
  if (how === "link") {
    await mkdir(`${own}/linked`, { recursive: true });
    await cleared(`${own}/linked/one.ts`);
    await symlink(
      pick(["../far/off/words.ts", "../lib/says.ts", "../vault/x.ts"]),
      `${own}/linked/one.ts`,
    );
  }
  return `${how} ${file}`;
};

describe("over generated changes", () => {
  test.each([1, 2, 3, 4])(
    "a loader that knows what each build read serves what one that looks at every file serves, after each single look (%i)",
    async (seed) => {
      const pick = shuffled(seed);
      const { root, own } = await planted(LAMP);
      const near = await running(root, "near", compiled);
      const every = await running(root, "every", everyFile);
      const done: string[] = [];
      for (let turn = 0; turn < 40; turn += 1) {
        for (let at = pick([1, 1, 2, 5]); at > 0; at -= 1)
          done.push(await changed(own, pick, turn));
        await Promise.all([near.beat(), every.beat()]);
        expect({ done, served: servedBy(near.code) }).toEqual({
          done,
          served: servedBy(every.code),
        });
      }
      near.stop();
      every.stop();
    },
  );
});

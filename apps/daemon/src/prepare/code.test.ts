import { describe, expect, test } from "bun:test";

import { BuildId, type Json } from "../../../../packages/protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../../packages/world/src/fake";
import {
  parseCommitId,
  type Command,
  type Files,
  type Output,
  type Processes,
} from "../../../../packages/world/src/index";
import { sdkDigest } from "../../../pack/src/index";
import { wholeSdk } from "../../../pack/src/sdk-fixture";
import { openWriter, parsePartKey, type PartKey } from "../state/index";
import {
  CANDIDATE_WITHIN_MS,
  compilerOf,
  RUNNING_WITHIN_MS,
  type Against,
  type Compiler,
} from "./code";
import { prepare, type Prepared } from "./index";

const UNDER = "/home/someone/tend";
const STATE = `${UNDER}/state`;
const SCRATCH = "/tmp/someone";
const BUILD = BuildId.spelled("0.1.4+0123456789ab");
const APP = "/Applications/Invented.app";
const PROGRAM = `${APP}/Contents/MacOS/tend-daemon`;
const CODE = `${APP}/Contents/Resources/code`;
const TSC = `${CODE}/node_modules/typescript/lib/tsc.js`;
const RUNNING = "/Applications/Running.app/Contents/Resources/code";
const MINE = "/home/someone/own";
const OPENS = `${STATE} opens under build ${BUILD} as it is`;
const PREVIOUS: Against = { kind: "previous", under: UNDER };
const NAMED: Against = { kind: "against", code: RUNNING };

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text);
const decoded = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);

const key = (text: string): PartKey => {
  const parsed = parsePartKey(text);
  if (typeof parsed !== "string") throw new Error(`${text} is not a part key`);
  return parsed;
};

const named = async (fake: FakeWorld, folder: string | null): Promise<void> => {
  const opened = await openWriter(fake.world, STATE, "the daemon before");
  if (opened.kind !== "opened") throw new Error(JSON.stringify(opened));
  const parts: [PartKey, Json][] = [[key("tendies/t0"), { said: 0 }]];
  if (folder !== null)
    parts.push([key("settings/machine"), { "code.own": folder }]);
  await opened.writer.commit(() => new Map(parts));
  await opened.writer.close();
};

const bytesUnder = async (
  files: Files,
  dir: string,
): Promise<ReadonlyMap<string, string>> => {
  const found = new Map<string, string>();
  const walk = async (at: string): Promise<void> => {
    const kind = await files.kind(at);
    if (kind.kind === "folder")
      for (const one of await files.list(at)) await walk(one);
    if (kind.kind === "file") found.set(at, decoded(await files.read(at)));
    if (kind.kind === "symlink") found.set(at, `-> ${kind.to}`);
  };
  await walk(dir);
  return found;
};

const write = (files: Files, path: string, text: string): Promise<void> =>
  files.writeAtomic(path, encoded(text));

const own = async (files: Files): Promise<void> => {
  await write(
    files,
    `${MINE}/toolkits/greet/index.ts`,
    'import { defineToolkit } from "tend"\nimport { hello } from "../../lib/hello"\nimport words from "./words.json"\nimport { legacy } from "./legacy.js"\nimport { m } from "../../lib/mod.mjs"\nexport default defineToolkit({ id: "greet", name: "Greet", jobs: [], tools: { hello } })\n',
  );
  await write(
    files,
    `${MINE}/toolkits/greet/words.json`,
    '{ "hi": "hello" }\n',
  );
  await write(
    files,
    `${MINE}/toolkits/greet/legacy.js`,
    'export { deeper as legacy } from "./deeper.js"\n',
  );
  await write(
    files,
    `${MINE}/toolkits/greet/deeper.js`,
    "export const deeper = 1\n",
  );
  await write(
    files,
    `${MINE}/toolkits/greet/index.test.ts`,
    'import { test } from "bun:test"\nimport "../../private/notes"\n',
  );
  await write(files, `${MINE}/toolkits/notes.md`, "# notes\n");
  await write(
    files,
    `${MINE}/roles/helper.ts`,
    'import { defineRole } from "tend"\nexport default defineRole({ id: "helper" })\n',
  );
  await write(files, `${MINE}/lib/hello.ts`, 'export const hello = "hello"\n');
  await write(files, `${MINE}/lib/mod.mts`, "export const m = 1\n");
  await write(files, `${MINE}/lib/unused.ts`, "export const unused = 1\n");
  await write(files, `${MINE}/private/notes.ts`, "export const secret = 1\n");
  await write(files, `${MINE}/README.md`, "# mine\n");
  await write(
    files,
    `${MINE}/tsconfig.json`,
    '{ "extends": "./.tend/sdk/tsconfig.json" }\n',
  );
  await write(files, `${MINE}/node_modules/left/index.d.ts`, "export {}\n");
  await files.symlink(
    "/Applications/Older.app/Contents/Resources/code",
    `${MINE}/.tend/sdk`,
  );
  await files.symlink("/etc", `${MINE}/docs`);
  await files.symlink("/etc/hosts", `${MINE}/toolkits/hosts.md`);
};

const ends = (code: number, stdout: string): Output => ({
  exit: { kind: "code", code },
  stdout: encoded(stdout),
  stderr: new Uint8Array(),
});

const killed: Output = {
  exit: { kind: "signal", signal: 9 },
  stdout: new Uint8Array(),
  stderr: new Uint8Array(),
};

type Takes = { readonly takes: number; readonly output: Output };

type Answer = Output | Error | "hangs" | Takes;

type Seen = {
  readonly command: Command;
  readonly tree: ReadonlyMap<string, string>;
  readonly signal: AbortSignal | null;
};

type Runs = {
  readonly processes: Processes;
  readonly seen: Seen[];
  readonly started: (count: number) => Promise<void>;
};

const workOf = (command: Command): string =>
  command.cwd.slice(0, command.cwd.lastIndexOf("/"));

const isRunning = (command: Command): boolean =>
  command.args[2] === `${workOf(command)}/running.tsconfig.json`;

const tsc = (
  fake: FakeWorld,
  candidate: Answer,
  running: Answer = ends(0, ""),
): Runs => {
  const seen: Seen[] = [];
  const waiting: { readonly count: number; readonly go: () => void }[] = [];
  const run = async (
    command: Command,
    signal: AbortSignal | null,
  ): Promise<Output> => {
    seen.push({
      command,
      tree: await bytesUnder(fake.files, workOf(command)),
      signal,
    });
    for (const one of waiting.filter((wait) => wait.count <= seen.length))
      one.go();
    const answer = isRunning(command) ? running : candidate;
    if (answer instanceof Error) throw answer;
    if (answer === "hangs")
      return new Promise((resolve) =>
        signal?.addEventListener("abort", () => resolve(killed)),
      );
    if ("takes" in answer)
      return new Promise((resolve) =>
        fake.clock.setTimeout(() => resolve(answer.output), answer.takes),
      );
    return answer;
  };
  const started = (count: number): Promise<void> =>
    seen.length >= count
      ? Promise.resolve()
      : new Promise((go) => waiting.push({ count, go }));
  return {
    seen,
    started,
    processes: { ...fakeWorld(FAKE_START).world.processes, run },
  };
};

const SDK_CONFIG_TEXT =
  '{\n  // the SDK owns these\n  "compilerOptions": { "strict": true, "paths": { "tend": ["./packages/tend/src/index.ts"], "tend/testing": ["./packages/tend/src/testing/index.ts"], }, },\n}\n';

const sdkPaths = (root: string): Record<string, readonly string[]> => ({
  tend: [`${root}/packages/tend/src/index.ts`],
  "tend/testing": [`${root}/packages/tend/src/testing/index.ts`],
});

const CLONE = `${UNDER}/installs/previous/Tend.app/Contents/Resources/code`;

type Bench = { readonly fake: FakeWorld; readonly compiler: Compiler };

const bench = async (folder: string | null = MINE): Promise<Bench> => {
  const fake = fakeWorld(FAKE_START);
  await named(fake, folder);
  for (const root of [CODE, RUNNING]) {
    await wholeSdk(fake.files, root);
    await write(fake.files, `${root}/tsconfig.json`, SDK_CONFIG_TEXT);
  }
  const digested = await sdkDigest(fake.files, CODE);
  if (digested.kind === "refused") throw new Error(digested.why);
  if (folder !== null) await own(fake.files);
  return {
    fake,
    compiler: {
      sdk: { kind: "carried", root: CODE, digest: digested.digest },
      program: PROGRAM,
      env: [["BUN_BE_BUN", "1"]],
    },
  };
};

type With = {
  readonly against: Against;
  readonly files: Files;
  readonly compiler: Compiler;
};

const preparedWith = (
  bench: Bench,
  processes: Processes,
  given: Partial<With> = {},
): Promise<Prepared> =>
  prepare(
    { ...bench.fake.world, files: given.files ?? bench.fake.files, processes },
    {
      state: STATE,
      scratch: SCRATCH,
      build: BUILD,
      compiler: given.compiler ?? bench.compiler,
      against: given.against ?? PREVIOUS,
      upgrades: [],
    },
  );

const scratchLeft = async (files: Files): Promise<readonly string[]> =>
  (await files.kind(SCRATCH)).kind === "folder" ? files.list(SCRATCH) : [];

const whyOf = (prepared: Prepared): string => {
  if (prepared.kind !== "refused") throw new Error(JSON.stringify(prepared));
  return prepared.why;
};

const OLD =
  "toolkits/greet/index.ts(3,5): error TS2322: Type 'string' is not assignable to type 'number'.";
const OLD_MOVED =
  "toolkits/greet/index.ts(9,1): error TS2322: Type 'string' is not assignable to type 'number'.";
const FRESH =
  "roles/helper.ts(2,31): error TS2741: Property 'tools' is missing in type '{ id: string; }' but required in type 'RoleSpec'.";
const lines = (...said: readonly string[]): string => `${said.join("\n")}\n`;
const ASK =
  "Ask Home to review these files against the new SDK, then try the update again.";
const NO_CLONE_WORDS = `Whether the running build has these errors too is unknown (no running SDK was named, and ${UNDER}/installs is missing), so they all count.`;
const unknownWords = (why: string): string =>
  `whether the code in ${MINE} works under build ${BUILD} is unknown: ${why}. The current build keeps running; ask Home to look at ${MINE} with you, then try the update again.`;

describe("the compiler a dry run checks with is the staged program's own", () => {
  for (const [layout, program, code] of [
    [
      "Linux",
      "/tmp/.app.incoming/bin/tend-daemon",
      "/tmp/.app.incoming/share/tend/code",
    ],
    [
      "linked machine",
      "/tmp/peer/0.1.4+0123456789ab/tend-daemon",
      "/tmp/peer/0.1.4+0123456789ab/code",
    ],
  ] as const) {
    test(`${layout} can check an edited toolkit using the SDK in the actual package`, async () => {
      const here = await bench();
      const { files } = here.fake;
      await wholeSdk(files, code);
      await write(files, `${code}/tsconfig.json`, SDK_CONFIG_TEXT);
      const digest = await sdkDigest(files, code);
      if (digest.kind !== "digest") throw new Error(digest.why);
      const from = parseCommitId("0123456789abcdef0123456789abcdef01234567");
      if (typeof from !== "string") throw new Error(JSON.stringify(from));
      const compiler = compilerOf({
        kind: "compiled",
        file: program,
        build: BUILD,
        sdk: digest.digest,
        from,
      });
      const before = await bytesUnder(files, MINE);
      const { seen, processes } = tsc(here.fake, ends(0, ""));
      const checked = await preparedWith(here, processes, {
        compiler,
        against: NAMED,
      });
      expect(checked.kind).toBe("opens");
      expect(seen[0]?.command.program).toBe(program);
      expect(seen[0]?.command.args).toContain(
        `${code}/node_modules/typescript/lib/tsc.js`,
      );
      expect(await bytesUnder(files, MINE)).toEqual(before);
    });
  }

  test("compiled, it runs itself as Bun on the tsc in the SDK beside it; from source, the runtime and the tree's tsc", () => {
    const from = parseCommitId("0123456789abcdef0123456789abcdef01234567");
    if (typeof from !== "string") throw new Error(JSON.stringify(from));
    expect(
      compilerOf({
        kind: "compiled",
        file: PROGRAM,
        build: BUILD,
        sdk: "abc",
        from,
      }),
    ).toEqual({
      sdk: { kind: "carried", root: CODE, digest: "abc" },
      program: PROGRAM,
      env: [["BUN_BE_BUN", "1"]],
    });
    expect(
      compilerOf({
        kind: "source",
        runtime: "/somewhere/bun",
        entry: "/work/tend/apps/daemon/src/tend-daemon.ts",
      }),
    ).toEqual({
      sdk: { kind: "tree", root: "/work/tend" },
      program: "/somewhere/bun",
      env: [],
    });
  });
});

describe("the snapshot holds what the loader would load, and nothing else of your folder", () => {
  test("no folder named: the state check alone, no compiler run and no SDK read", async () => {
    const fake = fakeWorld(FAKE_START);
    await named(fake, null);
    const absent: Compiler = {
      sdk: { kind: "carried", root: "/nowhere/code", digest: "0" },
      program: PROGRAM,
      env: [],
    };
    const { processes, seen } = tsc(fake, ends(0, ""));
    expect(
      await prepare(
        { ...fake.world, processes },
        {
          state: STATE,
          scratch: SCRATCH,
          build: BUILD,
          compiler: absent,
          against: NAMED,
          upgrades: [],
        },
      ),
    ).toEqual({ kind: "opens", said: `${OPENS}.` });
    expect(seen).toEqual([]);
  });

  test("entries and what they import relatively, .js, .mjs to .mts and .json included, are checked by the carried tsc under Tend's config; unrelated files and links are never touched", async () => {
    const bench_ = await bench();
    const before = await bytesUnder(bench_.fake.files, MINE);
    const touched: string[] = [];
    const files = bench_.fake.files;
    const watched: Files = {
      ...files,
      read: (path) => {
        touched.push(`read ${path}`);
        return files.read(path);
      },
      copyPrivate: (from, to, most) => {
        touched.push(`copy ${from}`);
        return files.copyPrivate(from, to, most);
      },
      kind: (path) => {
        touched.push(`kind ${path}`);
        return files.kind(path);
      },
      list: (path) => {
        touched.push(`list ${path}`);
        return files.list(path);
      },
      canonicalize: (path) => {
        touched.push(`canonicalize ${path}`);
        return files.canonicalize(path);
      },
    };
    const { processes, seen } = tsc(bench_.fake, ends(0, ""));
    expect(
      await preparedWith(bench_, processes, { files: watched, against: NAMED }),
    ).toEqual({
      kind: "opens",
      said: `${OPENS}, and the code in ${MINE} type-checks against the SDK it carries.`,
    });
    expect(await bytesUnder(files, MINE)).toEqual(before);
    expect(await scratchLeft(files)).toEqual([]);
    expect(bench_.fake.clock.pending()).toEqual([]);
    const unrelated = [
      "private",
      "docs",
      "README.md",
      "lib/unused.ts",
      ".tend",
      "node_modules",
      "toolkits/greet/index.test.ts",
    ];
    expect(
      touched.filter((one) =>
        unrelated.some((part) =>
          one.split(" ")[1]!.startsWith(`${MINE}/${part}`),
        ),
      ),
    ).toEqual([]);
    expect(
      touched.filter((one) => one.endsWith(`${MINE}/toolkits/hosts.md`)),
    ).toEqual([`kind ${MINE}/toolkits/hosts.md`]);
    expect(seen).toHaveLength(1);
    const [{ command, tree }] = seen as [Seen];
    const work = workOf(command);
    expect(work.startsWith(`${SCRATCH}/`)).toBe(true);
    expect({
      program: command.program,
      args: command.args,
      env: command.env,
      cwd: command.cwd,
    }).toEqual({
      program: PROGRAM,
      args: [
        TSC,
        "--project",
        `${work}/candidate.tsconfig.json`,
        "--pretty",
        "false",
      ],
      env: [["BUN_BE_BUN", "1"]],
      cwd: `${work}/code`,
    });
    expect(
      [...tree.keys()]
        .filter((path) => path.startsWith(`${work}/code/`))
        .map((path) => path.slice(`${work}/code/`.length))
        .sort(),
    ).toEqual([
      "lib/hello.ts",
      "lib/mod.mts",
      "roles/helper.ts",
      "toolkits/greet/deeper.js",
      "toolkits/greet/index.ts",
      "toolkits/greet/legacy.js",
      "toolkits/greet/words.json",
    ]);
    expect(tree.get(`${work}/code/toolkits/greet/index.ts`)).toBe(
      before.get(`${MINE}/toolkits/greet/index.ts`),
    );
    expect(
      JSON.parse(tree.get(`${work}/candidate.tsconfig.json`) ?? "null"),
    ).toEqual({
      extends: `${CODE}/tsconfig.json`,
      compilerOptions: {
        noEmit: true,
        incremental: false,
        allowJs: true,
        checkJs: false,
        resolveJsonModule: true,
        allowImportingTsExtensions: true,
      },
      files: [
        `${work}/code/toolkits/greet/index.ts`,
        `${work}/code/roles/helper.ts`,
      ],
      include: [],
    });
  });

  test("an entry that is a link is unknown, and no compiler runs", async () => {
    const bench_ = await bench();
    await bench_.fake.files.symlink("/etc/passwd", `${MINE}/toolkits/peek.ts`);
    const { processes, seen } = tsc(bench_.fake, ends(0, ""));
    expect(await preparedWith(bench_, processes)).toEqual({
      kind: "refused",
      why: unknownWords(
        "toolkits/peek.ts is a link, and this check follows none",
      ),
    });
    expect(seen).toEqual([]);
    expect(await scratchLeft(bench_.fake.files)).toEqual([]);
  });

  test("an import reached through a linked folder is unknown, and no compiler runs", async () => {
    const bench_ = await bench();
    await write(
      bench_.fake.files,
      "/elsewhere/shared/x.ts",
      "export const x = 1\n",
    );
    await bench_.fake.files.symlink("/elsewhere/shared", `${MINE}/shared`);
    await write(
      bench_.fake.files,
      `${MINE}/roles/helper.ts`,
      'import { x } from "../shared/x"\nexport default x\n',
    );
    const { processes, seen } = tsc(bench_.fake, ends(0, ""));
    expect(await preparedWith(bench_, processes)).toEqual({
      kind: "refused",
      why: unknownWords(
        "shared/x.ts is reached through a link, and this check follows none",
      ),
    });
    expect(seen).toEqual([]);
  });

  test("an import outside your folder is unknown, and nothing outside is read", async () => {
    const bench_ = await bench();
    await write(
      bench_.fake.files,
      "/home/someone/other/x.ts",
      "export const x = 1\n",
    );
    await write(
      bench_.fake.files,
      `${MINE}/roles/helper.ts`,
      'import { x } from "../../other/x"\nexport default x\n',
    );
    const { processes, seen } = tsc(bench_.fake, ends(0, ""));
    expect(await preparedWith(bench_, processes)).toEqual({
      kind: "refused",
      why: unknownWords(
        `roles/helper.ts imports ../../other/x, which is outside ${MINE}`,
      ),
    });
    expect(seen).toEqual([]);
  });

  test("a folder that does not read is unknown, never a pass, and the scratch copy is gone", async () => {
    const bench_ = await bench();
    const files: Files = {
      ...bench_.fake.files,
      list: async (path) =>
        path === `${MINE}/roles`
          ? Promise.reject(new Error(`${path} is not permitted`))
          : bench_.fake.files.list(path),
    };
    const { processes, seen } = tsc(bench_.fake, ends(0, ""));
    expect(await preparedWith(bench_, processes, { files })).toEqual({
      kind: "refused",
      why: unknownWords(`${MINE}/roles is not permitted`),
    });
    expect(seen).toEqual([]);
    expect(await scratchLeft(bench_.fake.files)).toEqual([]);
  });

  test("code past the size this check reads is unknown", async () => {
    const bench_ = await bench();
    await bench_.fake.files.writeAtomic(
      `${MINE}/lib/hello.ts`,
      new Uint8Array(17 * 1024 * 1024),
    );
    const { processes, seen } = tsc(bench_.fake, ends(0, ""));
    expect(await preparedWith(bench_, processes)).toEqual({
      kind: "refused",
      why: unknownWords(
        `${MINE} reaches more than this check reads (5000 files or 16 MB)`,
      ),
    });
    expect(seen).toEqual([]);
    expect(await scratchLeft(bench_.fake.files)).toEqual([]);
  });

  test("a named folder that is gone or holds neither toolkits/ nor roles/ loads nothing under either build, so there is nothing to check", async () => {
    for (const set of [
      async (_files: Files) => {},
      async (files: Files) =>
        write(files, "/home/someone/bare/notes.md", "# notes\n"),
    ]) {
      const bench_ = await bench("/home/someone/bare");
      await set(bench_.fake.files);
      const { processes, seen } = tsc(bench_.fake, ends(0, ""));
      expect(await preparedWith(bench_, processes)).toEqual({
        kind: "opens",
        said: `${OPENS}, and /home/someone/bare holds no code Tend loads: no toolkit or role entry is in it.`,
      });
      expect(seen).toEqual([]);
    }
  });

  test("an SDK beside the program that is not the one it was built with is unknown, and no compiler runs", async () => {
    const bench_ = await bench();
    await write(
      bench_.fake.files,
      `${CODE}/packages/tend/src/index.ts`,
      "export const changed = 1\n",
    );
    const { processes, seen } = tsc(bench_.fake, ends(0, ""));
    expect(await preparedWith(bench_, processes)).toEqual({
      kind: "refused",
      why: unknownWords(
        `the SDK in ${CODE} is not the one build ${BUILD} was made with`,
      ),
    });
    expect(seen).toEqual([]);
  });
});

describe("with no running SDK named and no copy of the running app to compare with, every error the candidate finds counts", () => {
  test("broken code is refused, naming each file with its count and first error, one compiler run alone", async () => {
    const bench_ = await bench();
    const { processes, seen } = tsc(
      bench_.fake,
      ends(
        2,
        lines(
          OLD,
          "toolkits/greet/index.ts(1,10): error TS2305: Module '\"tend\"' has no exported member 'defineToolkit'.",
          "  The expected type comes from property 'hello'",
          FRESH,
        ),
      ),
    );
    expect(await preparedWith(bench_, processes)).toEqual({
      kind: "refused",
      why: `the code in ${MINE} does not type-check against the SDK build ${BUILD} carries, so the current build keeps running: toolkits/greet/index.ts (2 errors, first TS2322 at 3:5: Type 'string' is not assignable to type 'number'.); roles/helper.ts (1 error, first TS2741 at 2:31: Property 'tools' is missing in type '{ id: string; }' but required in type 'RoleSpec'.). ${NO_CLONE_WORDS} ${ASK}`,
    });
    expect(seen).toHaveLength(1);
    expect(await scratchLeft(bench_.fake.files)).toEqual([]);
  });

  test("an import the SDK does not have is named plainly, in each way the compiler says it, and one from a file of the folder keeps the compiler's words", async () => {
    const bench_ = await bench();
    const why = whyOf(
      await preparedWith(
        bench_,
        tsc(
          bench_.fake,
          ends(
            1,
            lines(
              "toolkits/a.ts(1,10): error TS2305: Module '\"tend\"' has no exported member 'defineLeasePool'.",
              "toolkits/b.ts(3,10): error TS2724: '\"tend/testing\"' has no exported member named 'gardn'. Did you mean 'garden'?",
              "toolkits/c.ts(2,10): error TS2305: Module '\"./a\"' has no exported member 'mine'.",
            ),
          ),
        ).processes,
      ),
    );
    expect(why).toContain(
      "toolkits/a.ts (1 error, first at 1:10: it imports defineLeasePool, which the new SDK does not have); toolkits/b.ts (1 error, first at 3:10: it imports gardn, which the new SDK does not have); toolkits/c.ts (1 error, first TS2305 at 2:10: Module '\"./a\"' has no exported member 'mine'.).",
    );
  });

  test("many broken files: the words stay bounded, naming the first five and counting the rest", async () => {
    const bench_ = await bench();
    const said = Array.from(
      { length: 40 },
      (_, at) => `toolkits/t${at}.ts(1,1): error TS2322: ${"x".repeat(5_000)}`,
    );
    const why = whyOf(
      await preparedWith(
        bench_,
        tsc(bench_.fake, ends(1, lines(...said))).processes,
      ),
    );
    expect(why.length).toBeLessThan(2_000);
    expect(why).toContain("toolkits/t4.ts (1 error");
    expect(why).not.toContain("toolkits/t5.ts");
    expect(why).toContain("and 35 more files");
  });

  test("an error the SDK itself raises, an exit tsc never gives, a signal or output that names no error is unknown, never a pass", async () => {
    const outputs: readonly Output[] = [
      ends(
        2,
        `../../../..${CODE}/packages/tend/src/index.ts(1,1): error TS1005: ';' expected.\n`,
      ),
      ends(2, "error TS5083: Cannot read file 'x'.\n"),
      ends(3, ""),
      ends(1, "something tsc never prints\n"),
      ends(0, lines(OLD)),
      killed,
      {
        exit: { kind: "not-started", why: "no such program" },
        stdout: new Uint8Array(),
        stderr: new Uint8Array(),
      },
    ];
    for (const output of outputs) {
      const bench_ = await bench();
      expect(
        whyOf(
          await preparedWith(bench_, tsc(bench_.fake, output).processes),
        ).startsWith(
          `whether the code in ${MINE} works under build ${BUILD} is unknown: `,
        ),
      ).toBe(true);
      expect(await scratchLeft(bench_.fake.files)).toEqual([]);
    }
  });

  test("a compiler that runs past its time is stopped by the clock: unknown, and the scratch copy is gone", async () => {
    const bench_ = await bench();
    const runs = tsc(bench_.fake, "hangs");
    const pending = preparedWith(bench_, runs.processes);
    await runs.started(1);
    bench_.fake.clock.advance(CANDIDATE_WITHIN_MS - 1);
    expect(runs.seen[0]!.signal?.aborted).toBe(false);
    bench_.fake.clock.advance(1);
    expect(await pending).toEqual({
      kind: "refused",
      why: unknownWords("tsc did not finish within 3 minutes"),
    });
    expect(runs.seen[0]!.signal?.aborted).toBe(true);
    expect(await scratchLeft(bench_.fake.files)).toEqual([]);
    expect(bench_.fake.clock.pending()).toEqual([]);
  });

  test("a compiler run that throws leaves no scratch copy or timer behind and reaches the caller", async () => {
    const bench_ = await bench();
    await expect(
      preparedWith(
        bench_,
        tsc(bench_.fake, new Error("the run was cut short")).processes,
      ),
    ).rejects.toThrow("the run was cut short");
    expect(await scratchLeft(bench_.fake.files)).toEqual([]);
    expect(bench_.fake.clock.pending()).toEqual([]);
  });
});

describe("with the running SDK named, only errors the running build lacks block", () => {
  test("a clean candidate never checks the running build", async () => {
    const bench_ = await bench();
    const { processes, seen } = tsc(
      bench_.fake,
      ends(0, ""),
      ends(2, lines(OLD)),
    );
    expect(
      (await preparedWith(bench_, processes, { against: NAMED })).kind,
    ).toBe("opens");
    expect(seen.map((one) => isRunning(one.command))).toEqual([false]);
  });

  test("errors the running build already has, even moved to another line, pass and are counted", async () => {
    const bench_ = await bench();
    const { processes, seen } = tsc(
      bench_.fake,
      ends(2, lines(OLD, OLD)),
      ends(2, lines(OLD_MOVED, OLD)),
    );
    expect(await preparedWith(bench_, processes, { against: NAMED })).toEqual({
      kind: "opens",
      said: `${OPENS}, and the code in ${MINE} gains no type error under the SDK it carries; it already has 2 errors under the running build.`,
    });
    expect(seen).toHaveLength(2);
    const [candidate, running] = seen as [Seen, Seen];
    const work = workOf(running.command);
    expect({
      program: running.command.program,
      args: running.command.args,
      env: running.command.env,
      cwd: running.command.cwd,
    }).toEqual({
      program: PROGRAM,
      args: [
        TSC,
        "--project",
        `${work}/running.tsconfig.json`,
        "--pretty",
        "false",
      ],
      env: [["BUN_BE_BUN", "1"]],
      cwd: candidate.command.cwd,
    });
    const config = JSON.parse(
      running.tree.get(`${work}/running.tsconfig.json`) ?? "null",
    );
    expect(config.extends).toBe(`${RUNNING}/tsconfig.json`);
    expect({ ...config, extends: null }).toEqual({
      ...JSON.parse(
        candidate.tree.get(`${work}/candidate.tsconfig.json`) ?? "null",
      ),
      extends: null,
    });
    expect(await scratchLeft(bench_.fake.files)).toEqual([]);
  });

  test("a new error among old ones is the only one named", async () => {
    const bench_ = await bench();
    const why = whyOf(
      await preparedWith(
        bench_,
        tsc(bench_.fake, ends(2, lines(OLD, FRESH)), ends(2, lines(OLD)))
          .processes,
        { against: NAMED },
      ),
    );
    expect(why).toBe(
      `the code in ${MINE} has type errors under the SDK build ${BUILD} carries that it does not have under the running build, so the current build keeps running: roles/helper.ts (1 error, first TS2741 at 2:31: Property 'tools' is missing in type '{ id: string; }' but required in type 'RoleSpec'.). ${ASK}`,
    );
  });

  test("a long toolkit declaration leaves room for the compiler's reason for refusing it", async () => {
    const bench_ = await bench();
    const shape = "{ name: string; " + "tools: object; ".repeat(25) + "}";
    const missing = lines(
      `toolkits/greet/index.ts(5,30): error TS2345: Argument of type '${shape}' is not assignable to parameter of type 'ToolkitDeclaration'.`,
      `  Type '${shape}' is not assignable to type 'ToolkitDeclaration'.`,
      `    Property 'results' is missing in type '${shape}' but required in type 'ToolkitDeclaration'.`,
    );
    const why = whyOf(
      await preparedWith(
        bench_,
        tsc(bench_.fake, ends(2, missing), ends(2, lines(OLD))).processes,
        { against: NAMED },
      ),
    );
    expect(why).toContain(
      "toolkits/greet/index.ts (1 error, first TS2345 at 5:30: Property 'results' is missing",
    );
    expect(why).toContain(ASK);
    expect(why).not.toContain("Argument of type");
  });

  test("a repeated error counts each time beyond what the running build has", async () => {
    const bench_ = await bench();
    const why = whyOf(
      await preparedWith(
        bench_,
        tsc(bench_.fake, ends(2, lines(OLD, OLD, OLD)), ends(2, lines(OLD)))
          .processes,
        { against: NAMED },
      ),
    );
    expect(why).toContain(
      ": toolkits/greet/index.ts (2 errors, first TS2322 at 3:5:",
    );
  });

  test("an old error masks nothing in another file, with another code, past the clipped words, or in its elaboration", async () => {
    const long = "x".repeat(300);
    const cases: readonly (readonly [string, string])[] = [
      [
        "roles/helper.ts(3,5): error TS2322: Type 'string' is not assignable to type 'number'.",
        OLD,
      ],
      [
        "toolkits/greet/index.ts(3,5): error TS2345: Type 'string' is not assignable to type 'number'.",
        OLD,
      ],
      [
        `toolkits/greet/index.ts(3,5): error TS2322: ${long}new tail`,
        `toolkits/greet/index.ts(3,5): error TS2322: ${long}old tail`,
      ],
      [
        lines(OLD, "  Types of property 'a' are incompatible."),
        lines(OLD, "  Types of property 'b' are incompatible."),
      ],
    ];
    for (const [candidate, running] of cases) {
      const bench_ = await bench();
      expect(
        (
          await preparedWith(
            bench_,
            tsc(bench_.fake, ends(2, `${candidate}\n`), ends(2, `${running}\n`))
              .processes,
            { against: NAMED },
          )
        ).kind,
      ).toBe("refused");
    }
  });

  test("the two SDK roots in a message are the same SDK for the comparison", async () => {
    const bench_ = await bench();
    const at = (root: string): string =>
      `toolkits/greet/index.ts(3,5): error TS2322: Type 'string' is not assignable to type 'import("${root}/packages/tend/src/index").Tool'.`;
    expect(
      (
        await preparedWith(
          bench_,
          tsc(
            bench_.fake,
            ends(2, lines(at(CODE))),
            ends(2, lines(at(RUNNING))),
          ).processes,
          { against: NAMED },
        )
      ).kind,
    ).toBe("opens");
  });

  test("a running build that cannot be checked masks nothing: every candidate error counts, with why", async () => {
    const cases: readonly {
      readonly why: string;
      readonly running: Answer;
      readonly set: (files: Files) => Promise<void>;
      readonly against: Against;
      readonly runs: number;
    }[] = [
      {
        why: "tsc ended with exit 3: it ended with code 3",
        running: ends(3, ""),
        set: async () => {},
        against: NAMED,
        runs: 2,
      },
      {
        why: `tsc found an error outside your folder, in ../../../..${RUNNING}/packages/tend/src/index.ts`,
        running: ends(
          2,
          lines(
            OLD,
            `../../../..${RUNNING}/packages/tend/src/index.ts(1,1): error TS1005: ';' expected.`,
          ),
        ),
        set: async () => {},
        against: NAMED,
        runs: 2,
      },
      {
        why: `${RUNNING}/tsconfig.json is not a plain file`,
        running: ends(2, lines(OLD)),
        set: (files) => files.remove(`${RUNNING}/tsconfig.json`),
        against: NAMED,
        runs: 1,
      },
      {
        why: `${RUNNING}/packages/tend/src/index.ts is not a plain file`,
        running: ends(2, lines(OLD)),
        set: async (files) => {
          await files.remove(`${RUNNING}/packages/tend/src/index.ts`);
          await files.symlink(
            `${CODE}/packages/tend/src/index.ts`,
            `${RUNNING}/packages/tend/src/index.ts`,
          );
        },
        against: NAMED,
        runs: 1,
      },
      {
        why: `${CODE} is the SDK this build carries, not the running build's`,
        running: ends(2, lines(OLD)),
        set: async () => {},
        against: { kind: "against", code: CODE },
        runs: 1,
      },
    ];
    for (const one of cases) {
      const bench_ = await bench();
      await one.set(bench_.fake.files);
      const { processes, seen } = tsc(
        bench_.fake,
        ends(2, lines(OLD)),
        one.running,
      );
      expect(
        whyOf(await preparedWith(bench_, processes, { against: one.against })),
      ).toBe(
        `the code in ${MINE} does not type-check against the SDK build ${BUILD} carries, so the current build keeps running: toolkits/greet/index.ts (1 error, first TS2322 at 3:5: Type 'string' is not assignable to type 'number'.). Whether the running build has these errors too is unknown (${one.why}), so they all count. ${ASK}`,
      );
      expect(seen).toHaveLength(one.runs);
      expect(await scratchLeft(bench_.fake.files)).toEqual([]);
    }
  });

  test("the running build's check has its own time bound, whatever the candidate took; past it, every candidate error counts", async () => {
    expect(CANDIDATE_WITHIN_MS + RUNNING_WITHIN_MS).toBeLessThanOrEqual(
      6 * 60_000,
    );
    const bench_ = await bench();
    const runs = tsc(
      bench_.fake,
      { takes: CANDIDATE_WITHIN_MS - 1, output: ends(2, lines(OLD)) },
      "hangs",
    );
    const pending = preparedWith(bench_, runs.processes, { against: NAMED });
    await runs.started(1);
    bench_.fake.clock.advance(CANDIDATE_WITHIN_MS - 1);
    await runs.started(2);
    bench_.fake.clock.advance(RUNNING_WITHIN_MS - 1);
    expect(runs.seen[1]!.signal?.aborted).toBe(false);
    bench_.fake.clock.advance(1);
    expect(whyOf(await pending)).toContain(
      "Whether the running build has these errors too is unknown (tsc did not finish within 3 minutes), so they all count.",
    );
    expect(runs.seen[1]!.signal?.aborted).toBe(true);
    expect(await scratchLeft(bench_.fake.files)).toEqual([]);
    expect(bench_.fake.clock.pending()).toEqual([]);
  });
});

describe("with no running SDK named, the copy of the running app an older shell made under the data folder is the running SDK", () => {
  const cloned = async (): Promise<Bench> => {
    const bench_ = await bench();
    await wholeSdk(bench_.fake.files, CLONE);
    await write(bench_.fake.files, `${CLONE}/tsconfig.json`, SDK_CONFIG_TEXT);
    return bench_;
  };

  test("old errors pass and a new one is named, checked under the copy's own config by the candidate's compiler", async () => {
    const bench_ = await cloned();
    const kept = tsc(bench_.fake, ends(2, lines(OLD)), ends(2, lines(OLD)));
    expect(await preparedWith(bench_, kept.processes)).toEqual({
      kind: "opens",
      said: `${OPENS}, and the code in ${MINE} gains no type error under the SDK it carries; it already has 1 error under the running build.`,
    });
    const running = kept.seen[1]!;
    expect(running.command.program).toBe(PROGRAM);
    expect(running.command.args[0]).toBe(TSC);
    expect(
      JSON.parse(
        running.tree.get(`${workOf(running.command)}/running.tsconfig.json`) ??
          "null",
      ).extends,
    ).toBe(`${CLONE}/tsconfig.json`);
    const fresh = tsc(
      bench_.fake,
      ends(2, lines(OLD, FRESH)),
      ends(2, lines(OLD)),
    );
    expect(whyOf(await preparedWith(bench_, fresh.processes))).toContain(
      "that it does not have under the running build, so the current build keeps running: roles/helper.ts (1 error",
    );
  });

  test("a copy reached through a link, or with its config linked, is no baseline: every error counts and it never runs", async () => {
    const cases: readonly {
      readonly why: string;
      readonly set: (files: Files) => Promise<void>;
    }[] = [
      {
        why: `no running SDK was named, and ${UNDER}/installs/previous is not a plain folder`,
        set: async (files) => {
          await files.remove(`${UNDER}/installs/previous`);
          await files.symlink(RUNNING, `${UNDER}/installs/previous`);
        },
      },
      {
        why: `${CLONE}/tsconfig.json is not a plain file`,
        set: async (files) => {
          await files.remove(`${CLONE}/tsconfig.json`);
          await files.symlink(
            `${RUNNING}/tsconfig.json`,
            `${CLONE}/tsconfig.json`,
          );
        },
      },
    ];
    for (const one of cases) {
      const bench_ = await cloned();
      await one.set(bench_.fake.files);
      const { processes, seen } = tsc(
        bench_.fake,
        ends(2, lines(OLD)),
        ends(2, lines(OLD)),
      );
      expect(whyOf(await preparedWith(bench_, processes))).toContain(
        `Whether the running build has these errors too is unknown (${one.why}), so they all count.`,
      );
      expect(seen).toHaveLength(1);
    }
  });
});

describe("an import the check cannot see the types of is never cancelled out", () => {
  test("a package already present in the named folder supplies its types to both checks without changing its files", async () => {
    const here = await bench();
    const files = here.fake.files;
    await write(
      files,
      `${MINE}/toolkits/using.ts`,
      'import { item } from "left"\nexport default item\n',
    );
    await write(
      files,
      `${MINE}/node_modules/left/index.d.ts`,
      "export declare const item: string",
    );
    const before = await bytesUnder(files, MINE);
    const { processes, seen } = tsc(
      here.fake,
      ends(2, lines(OLD)),
      ends(2, lines(OLD)),
    );
    expect((await preparedWith(here, processes, { against: NAMED })).kind).toBe(
      "opens",
    );
    expect(
      seen.map(({ tree, command }) =>
        tree.get(`${workOf(command)}/node_modules`),
      ),
    ).toEqual([`-> ${MINE}/node_modules`, `-> ${MINE}/node_modules`]);
    expect(await bytesUnder(files, MINE)).toEqual(before);
    expect(await scratchLeft(files)).toEqual([]);
  });

  test("a package both builds cannot find is unknown, naming the import, and the running build is not asked", async () => {
    for (const code of ["TS2307", "TS7016", "TS2792"]) {
      const bench_ = await bench();
      const unseen = `toolkits/greet/index.ts(2,20): error ${code}: Cannot find module 'zod' or its corresponding type declarations.`;
      const { processes, seen } = tsc(
        bench_.fake,
        ends(2, lines(OLD, unseen)),
        ends(2, lines(OLD, unseen)),
      );
      expect(await preparedWith(bench_, processes, { against: NAMED })).toEqual(
        {
          kind: "refused",
          why: unknownWords(
            `1 import this check cannot see the types of, so errors that depend on it would stay hidden: toolkits/greet/index.ts (${code} at 2:20: Cannot find module 'zod' or its corresponding type declarations.)`,
          ),
        },
      );
      expect(seen).toHaveLength(1);
    }
  });

  test("your tsconfig.json paths, comments and all, and package.json imports are followed into your folder and given to tsc beside the SDK's own", async () => {
    const bench_ = await bench();
    const files = bench_.fake.files;
    await write(
      files,
      `${MINE}/tsconfig.json`,
      '{\n  // mine\n  "extends": "./.tend/sdk/tsconfig.json",\n  "compilerOptions": { "baseUrl": ".", "paths": { "@lib/*": ["lib/*"], "tend": ["./.tend/sdk/packages/tend/src/index.ts"], }, },\n}\n',
    );
    await write(
      files,
      `${MINE}/package.json`,
      '{ "name": "mine", "imports": { "#words": "./toolkits/greet/words.json", "#deep/*": { "types": "./lib/deep/*.d.ts", "default": "./lib/deep/*.js" } } }\n',
    );
    await write(
      files,
      `${MINE}/lib/aliased.ts`,
      'import { d } from "#deep/one"\nexport const aliased = d\n',
    );
    await write(
      files,
      `${MINE}/lib/deep/one.d.ts`,
      "export declare const d: number\n",
    );
    await write(
      files,
      `${MINE}/roles/helper.ts`,
      'import { aliased } from "@lib/aliased"\nimport words from "#words"\nimport { z } from "zod"\nexport default { aliased, words, z }\n',
    );
    const { processes, seen } = tsc(bench_.fake, ends(0, ""));
    expect((await preparedWith(bench_, processes)).kind).toBe("opens");
    const [{ command, tree }] = seen as [Seen];
    const work = workOf(command);
    expect(tree.has(`${work}/code/lib/aliased.ts`)).toBe(true);
    expect(tree.has(`${work}/code/lib/deep/one.d.ts`)).toBe(true);
    expect(
      JSON.parse(tree.get(`${work}/candidate.tsconfig.json`) ?? "null")
        .compilerOptions.paths,
    ).toEqual({
      ...sdkPaths(CODE),
      "@lib/*": [`${work}/code/lib/*`],
      "#words": [`${work}/code/toolkits/greet/words.json`],
      "#deep/*": [`${work}/code/lib/deep/*.d.ts`],
    });
  });

  test("an alias that leaves your folder, a tsconfig.json that does not read, or an imports form this check does not read is unknown", async () => {
    const cases: readonly {
      readonly why: string;
      readonly file: string;
      readonly text: string;
    }[] = [
      {
        why: `tsconfig.json maps @out/* to ../elsewhere/*, outside ${MINE}`,
        file: "tsconfig.json",
        text: '{ "compilerOptions": { "paths": { "@out/*": ["../elsewhere/*"] } } }',
      },
      {
        why: "tsconfig.json does not read as JSON",
        file: "tsconfig.json",
        text: "{ nope",
      },
      {
        why: "package.json imports #x in a form this check does not read",
        file: "package.json",
        text: '{ "imports": { "#x": ["./a.ts"] } }',
      },
    ];
    for (const one of cases) {
      const bench_ = await bench();
      await write(bench_.fake.files, `${MINE}/${one.file}`, one.text);
      const { processes, seen } = tsc(bench_.fake, ends(0, ""));
      expect(await preparedWith(bench_, processes)).toEqual({
        kind: "refused",
        why: unknownWords(one.why),
      });
      expect(seen).toEqual([]);
    }
  });
});

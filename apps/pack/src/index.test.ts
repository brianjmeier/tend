import { LEASE_WORKER } from "./index";
import { describe, expect, test } from "bun:test";

import { BuildId } from "../../../packages/protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../packages/world/src/fake";
import {
  parseCommitId,
  type CommitId,
  type Command,
  type Output,
  type Processes,
} from "../../../packages/world/src/index";
import { VERSION_PIN } from "../../../packages/world/src/install";
import { FIXED_DIGEST, scriptedDigest } from "./digest-fixture";
import {
  filesUnder,
  hostTarget,
  pack,
  planHere,
  planOf,
  sdkDigest,
  shippedDigest,
  SOURCE_FOLDERS,
  type Asked,
  type PackWorld,
} from "./index";
import {
  RELAY_CARRIED,
  SDK_FIXTURE,
  wholeRelay,
  wholeSdk,
} from "./sdk-fixture";

const REPO = "/checkout";
const OUT = "/checkout/.cache/tend/build";
const BUN = "/opt/bun/bin/bun";
const ENV = [
  ["PATH", "/usr/bin:/bin"],
  ["HOME", "/Users/someone"],
  ["TMPDIR", "/tmp/someone"],
  ["BUN_INSTALL_CACHE_DIR", "/caches/bun"],
] as const;
const ASKED: Asked = {
  repo: REPO,
  out: OUT,
  bun: BUN,
  dirty: false,
  named: "by-source",
};
const NAME = `${VERSION_PIN}+${FIXED_DIGEST}`;
const HEAD = ((): CommitId => {
  const head = parseCommitId("7a3f9c1e5b2d4086a1c3e5f7092b4d6f8a0c2e4b");
  if (typeof head !== "string") throw new Error("the head is no commit");
  return head;
})();
const HEAD_ASKED = ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"];

const said = (text: string, code = 0): Output => ({
  exit: { kind: "code", code },
  stdout: new TextEncoder().encode(text),
  stderr: new TextEncoder().encode(code === 0 ? "" : text),
});

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text);

const sha256 = (bytes: Uint8Array): string =>
  new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

const benched = async (porcelain: string): Promise<FakeWorld> => {
  const bench = fakeWorld(FAKE_START);
  for (const [name, value] of ENV) bench.env.set(name, value);
  bench.env.set("SECRET_TOKEN", "never handed on");
  bench.processes.scriptArgs(
    "git",
    ["status", "--porcelain", "--untracked-files=all", "--", ...SOURCE_FOLDERS],
    { kind: "ends", output: said(porcelain) },
  );
  await scriptedDigest(bench, REPO, BUN);
  bench.processes.scriptArgs("git", HEAD_ASKED, {
    kind: "ends",
    output: said(`${HEAD}\n`),
  });
  await bench.files.writeAtomic(
    `${REPO}/roles/builder/index.ts`,
    encoded("export default 1\n"),
  );
  await bench.files.writeAtomic(
    `${REPO}/roles/builder/index.test.ts`,
    encoded("test\n"),
  );
  await bench.files.writeAtomic(
    `${REPO}/toolkits/shelf.ts`,
    encoded("export default 2\n"),
  );
  await bench.files.writeAtomic(
    `${REPO}/toolkits/shelf.test.ts`,
    encoded("test\n"),
  );
  await bench.files.writeAtomic(
    `${REPO}/toolkits/pr/fixtures.ts`,
    encoded("export const one = 1\n"),
  );
  await wholeSdk(bench.files, REPO);
  await wholeRelay(bench.files, REPO);
  return bench;
};

const compiled = (folder: string): Uint8Array =>
  encoded(`a compiled tend-daemon for ${folder}`);

const compiling = (
  bench: FakeWorld,
  failing: string | null,
  archiveFails = false,
): PackWorld => {
  const processes: Processes = {
    ...bench.processes,
    run: async (cmd: Command, signal) => {
      if (cmd.program !== BUN || cmd.args[0] === "--version")
        return bench.processes.run(cmd, signal);
      const outfile = cmd.args[cmd.args.indexOf("--outfile") + 1]!;
      const folder = outfile.split("/").at(-2)!;
      if (folder === failing)
        return said(`could not fetch the ${folder} runtime`, 1);
      await bench.files.writeProgram(outfile, compiled(folder));
      return said("");
    },
  };
  const files = archiveFails
    ? {
        ...bench.files,
        writeAtomic: async (path: string, bytes: Uint8Array) => {
          if (path.endsWith(".tar.gz")) throw new Error("disk full");
          await bench.files.writeAtomic(path, bytes);
        },
      }
    : bench.files;
  return { files, processes, env: bench.env };
};

const sdkOf = async (bench: FakeWorld): Promise<string> => {
  const digested = await sdkDigest(bench.files, REPO);
  return digested.kind === "digest" ? digested.digest : digested.why;
};

const SDK_SHIPPED = /^code\/(node_modules|packages|tests|tsconfig\.json)/;

const SORTED_SDK = [...SDK_FIXTURE].sort();

const RELAY_PATHS = RELAY_CARRIED.map(([path]) => path);

const compileOf = (
  target: string,
  folder: string,
  build: string,
  sdk: string,
): Command => ({
  program: BUN,
  args: [
    "build",
    "--compile",
    "--minify",
    `--target=${target}`,
    "--define",
    "TEND_SHIPPED_AS=null",
    "--define",
    `TEND_BUILT_AS=${JSON.stringify(build)}`,
    "--define",
    `TEND_SDK_AS=${JSON.stringify(sdk)}`,
    "--define",
    `TEND_FROM_AS=${JSON.stringify(HEAD)}`,
    "--outfile",
    `${OUT}/${build}/${folder}/tend-daemon`,
    `${REPO}/apps/daemon/src/tend-daemon.ts`,
  ],
  cwd: REPO,
  env: ENV,
  stdin: new Uint8Array(),
});

describe("the build command's plan", () => {
  test("a clean tree is named for its version and source digest and knows the commit it stands on: one compile per machine, each told that commit, and the code folder's files with the tests left out", async () => {
    const bench = await benched("");
    const sdk = await sdkOf(bench);
    expect(await planOf(bench.world, ASKED)).toEqual({
      kind: "planned",
      plan: {
        build: BuildId.spelled(NAME),
        commit: HEAD,
        at: `${OUT}/${NAME}`,
        native: expect.objectContaining({
          args: [
            "compile",
            "--no-script",
            "--aot-allow-code-from-disk",
            "--define",
            "TEND_AOT=true",
            "--define",
            `TEND_SHIPPED_AS=${JSON.stringify(await shippedDigest(bench.files, REPO))}`,
            ...compileOf("native", "native", NAME, sdk).args.slice(6, -1),
            `${REPO}/apps/pack/src/native.ts`,
          ],
        }),
        compiles: [
          {
            folder: "macos-arm64",
            command: compileOf("bun-darwin-arm64", "macos-arm64", NAME, sdk),
          },
          {
            folder: "linux-x64",
            command: compileOf("bun-linux-x64", "linux-x64", NAME, sdk),
          },
          {
            folder: "linux-arm64",
            command: compileOf("bun-linux-arm64", "linux-arm64", NAME, sdk),
          },
        ],
        copies: [
          {
            from: `${REPO}/roles/builder/index.ts`,
            to: `${OUT}/${NAME}/code/roles/builder/index.ts`,
          },
          {
            from: `${REPO}/toolkits/pr/fixtures.ts`,
            to: `${OUT}/${NAME}/code/toolkits/pr/fixtures.ts`,
          },
          {
            from: `${REPO}/toolkits/shelf.ts`,
            to: `${OUT}/${NAME}/code/toolkits/shelf.ts`,
          },
          ...SORTED_SDK.map((path) => ({
            from: `${REPO}/${path}`,
            to: `${OUT}/${NAME}/code/${path}`,
          })),
          ...LEASE_WORKER.map((path) => ({
            from: REPO + "/" + path,
            to: OUT + "/" + NAME + "/code/" + path,
          })),
          ...RELAY_PATHS.map((path) => ({
            from: `${REPO}/${path}`,
            to: `${OUT}/${NAME}/code/${path}`,
          })),
        ],
      },
    });
  });

  test("the native defaults digest tracks non-entry modules and skips test files", async () => {
    const bench = await benched("");
    const digest = () => shippedDigest(bench.files, REPO);
    const before = await digest();
    await bench.files.writeAtomic(
      `${REPO}/roles/builder/index.test.ts`,
      encoded("changed test"),
    );
    expect(await digest()).toBe(before);
    await bench.files.writeAtomic(
      `${REPO}/toolkits/pr/fixtures.ts`,
      encoded("changed dependency"),
    );
    expect(await digest()).not.toBe(before);
  });

  test("a local install takes the tree as it is, and is named -dirty only when it has changes", async () => {
    const { dirty: _, ...own } = ASKED;
    const named = async (porcelain: string) => {
      const answer = await planHere((await benched(porcelain)).world, own);
      return answer.kind === "planned" ? answer.plan.build : answer;
    };
    expect(await named("")).toBe(BuildId.spelled(NAME));
    expect(await named(" M apps/daemon/src/main.ts\n")).toBe(
      BuildId.spelled(`${NAME}-dirty`),
    );
  });

  test("a tree with changes in its source is refused, naming them and --dirty, and nothing is built", async () => {
    const bench = await benched(
      " M apps/daemon/src/main.ts\n?? toolkits/new.ts\n",
    );
    const answer = await planOf(compiling(bench, null), ASKED);
    expect(answer).toEqual({
      kind: "refused",
      why: "The source has changes not committed (apps/daemon/src/main.ts, toolkits/new.ts): commit them, or build with --dirty",
    });
    expect(await bench.files.kind(OUT)).toEqual({ kind: "missing" });
  });

  const countable = (bench: FakeWorld, shallow: string, commits: string) => {
    for (const [args, answer] of [
      [["rev-parse", "--is-shallow-repository"], shallow],
      [["rev-list", "--count", "HEAD"], commits],
    ] as const)
      bench.processes.scriptArgs("git", args, {
        kind: "ends",
        output: said(`${answer}\n`),
      });
  };

  test("a build cut from main says how many commits in it is and which commit it came from", async () => {
    const bench = await benched("");
    countable(bench, "false", "872");
    const answer = await planOf(bench.world, { ...ASKED, named: "by-cut" });
    expect(answer.kind === "planned" ? answer.plan.build : answer).toBe(
      BuildId.spelled(`${VERSION_PIN}+872.7a3f9c1e.${FIXED_DIGEST}`),
    );
  });

  test("a checkout without its whole history cuts nothing, since its commits would be counted wrong", async () => {
    const bench = await benched("");
    countable(bench, "true", "1");
    expect(await planOf(bench.world, { ...ASKED, named: "by-cut" })).toEqual({
      kind: "refused",
      why: "/checkout does not hold all of its history, so its commits cannot be counted",
    });
  });

  test("with --dirty the same tree builds, and its name ends -dirty", async () => {
    const bench = await benched(" M apps/daemon/src/main.ts\n");
    const answer = await planOf(bench.world, { ...ASKED, dirty: true });
    expect(
      answer.kind === "planned"
        ? [
            answer.plan.build,
            answer.plan.at,
            answer.plan.compiles[0]!.command.args.find((arg) =>
              arg.startsWith("TEND_BUILT_AS="),
            ),
          ]
        : answer,
    ).toEqual([
      `${NAME}-dirty`,
      `${OUT}/${NAME}-dirty`,
      `TEND_BUILT_AS="${NAME}-dirty"`,
    ]);
  });

  test("the SDK your folder tests against is carried in the code folder laid out as in the tree: its sources without their tests, the tsconfig, the declarations and licences of the type packages, the least of TypeScript that type-checks, and the examples with their own tests but not the tests of the folder or one that reaches into the daemon; the digest of what is carried is compiled into each daemon", async () => {
    const bench = await benched("");
    const added = [
      "packages/tend/src/testing/index.ts",
      "packages/protocol/src/cases.json",
      "node_modules/@types/node/ts5.6/index.d.ts",
      "node_modules/@types/node/LICENSE",
      "node_modules/typescript/ThirdPartyNoticeText.txt",
      "node_modules/typescript/lib/lib.es2022.full.d.ts",
      "tests/own/toolkits/notes/index.ts",
      "tests/own/toolkits/notes/index.test.ts",
      "tests/own/roles/greeter.ts",
      "tests/own/toolkits/notes/notes.md",
      "node_modules/@noble/curves/abstract/curve.js",
      "node_modules/@noble/curves/abstract/curve.d.ts",
      "node_modules/@noble/hashes/LICENSE",
    ];
    const left = [
      "packages/tend/src/tend.test.ts",
      "packages/view/src/index.ts",
      "node_modules/bun-types/docs/api.md",
      "node_modules/leasehold/src/standalone/daemon.ts",
      "node_modules/leasehold/src/cli.ts",
      "node_modules/leasehold/test/sdk.test.ts",
      "node_modules/typescript/README.md",
      "node_modules/typescript/lib/typescript.js",
      "node_modules/typescript/lib/tsserver.js",
      "node_modules/typescript/lib/de/diagnosticMessages.generated.json",
      "apps/daemon/src/main.ts",
      "tests/own/index.test.ts",
      "tests/own/readme.test.ts",
      "tests/own/toolkits/approval/index.test.ts",
      "tests/acceptance/code/roles/builder.ts",
      "node_modules/@noble/post-quantum/src/ml-kem.ts",
      "node_modules/@noble/hashes/README.md",
      "node_modules/@noble/curves/index.js.map",
    ];
    for (const path of [...added, ...left])
      await bench.files.writeAtomic(`${REPO}/${path}`, encoded(`${path}\n`));
    const carried = [...SDK_FIXTURE, ...added];
    const answer = await planOf(bench.world, ASKED);
    const at = `${OUT}/${NAME}`;
    const sdk = await sdkOf(bench);
    expect(
      answer.kind === "planned"
        ? [
            answer.plan.copies.filter(
              (copy) => !/\/code\/(roles|toolkits|apps)\//.test(copy.to),
            ),
            answer.plan.compiles.map((one) => one.command),
          ]
        : answer,
    ).toEqual([
      [...[...carried].sort(), ...LEASE_WORKER].map((path) => ({
        from: `${REPO}/${path}`,
        to: `${at}/code/${path}`,
      })),
      [
        compileOf("bun-darwin-arm64", "macos-arm64", NAME, sdk),
        compileOf("bun-linux-x64", "linux-x64", NAME, sdk),
        compileOf("bun-linux-arm64", "linux-arm64", NAME, sdk),
      ],
    ]);
  });

  test.each([
    [
      "a required Leasehold worker file missing from the distribution",
      "node_modules/leasehold/src/core/policy.ts",
      "/checkout/node_modules/leasehold/src/core/policy.ts is missing or not a plain file, so the Leasehold MCP worker cannot be carried",
    ],
    [
      "a type package with no package.json",
      "node_modules/@types/node/package.json",
      "/checkout/node_modules/@types/node holds no package.json as a plain file, so the SDK cannot be carried whole",
    ],
    [
      "a type package with no declarations",
      "node_modules/undici-types/index.d.ts",
      "/checkout/node_modules/undici-types holds no .d.ts as a plain file, so the SDK cannot be carried whole",
    ],
    [
      "TypeScript without its compiler",
      "node_modules/typescript/lib/tsc.js",
      "/checkout/node_modules/typescript holds no lib/tsc.js as a plain file, so the SDK cannot be carried whole",
    ],
    [
      "TypeScript without its licence",
      "node_modules/typescript/LICENSE.txt",
      "/checkout/node_modules/typescript holds no LICENSE.txt as a plain file, so the SDK cannot be carried whole",
    ],
    [
      "an SDK source folder with no source",
      "packages/world/src/index.ts",
      "/checkout/packages/world/src holds no TypeScript source as a plain file, so the SDK cannot be carried whole",
    ],
    [
      "no tsconfig.json",
      "tsconfig.json",
      "/checkout/tsconfig.json is not a plain file, so the SDK cannot be carried whole",
    ],
    [
      "examples with no README",
      "tests/own/README.md",
      "/checkout/tests/own holds no README.md as a plain file, so the SDK cannot be carried whole",
    ],
  ])(
    "%s is refused in words before anything compiles",
    async (_named, gone, why) => {
      const bench = await benched("");
      await bench.files.remove(`${REPO}/${gone}`);
      expect(await pack(compiling(bench, null), ASKED)).toEqual({
        kind: "refused",
        why,
      });
      expect(
        (await bench.files.kind(`${OUT}/${NAME}/macos-arm64/tend-daemon`)).kind,
      ).toBe("missing");
    },
  );

  test("a type package that is a link and not a folder of plain files is refused, as its files would not be carried", async () => {
    const bench = await benched("");
    await bench.files.remove(`${REPO}/node_modules/bun-types`);
    await bench.files.symlink(
      "/elsewhere/bun-types",
      `${REPO}/node_modules/bun-types`,
    );
    expect(await planOf(bench.world, ASKED)).toEqual({
      kind: "refused",
      why: "/checkout/node_modules/bun-types holds no package.json and no .d.ts as a plain file, so the SDK cannot be carried whole",
    });
  });

  test("the SDK's digest is of what is carried alone: a file left out does not move it, and one byte of a carried file does", async () => {
    const bench = await benched("");
    await bench.files.writeAtomic(`${REPO}/tsconfig.json`, encoded("{}\n"));
    await bench.files.writeAtomic(
      `${REPO}/packages/tend/src/index.ts`,
      encoded("export const one = 1\n"),
    );
    const first = await sdkOf(bench);
    await bench.files.writeAtomic(
      `${REPO}/packages/tend/src/index.test.ts`,
      encoded("test\n"),
    );
    await bench.files.writeAtomic(
      `${REPO}/packages/view/src/index.ts`,
      encoded("export const two = 2\n"),
    );
    const unmoved = await sdkOf(bench);
    await bench.files.writeAtomic(
      `${REPO}/packages/tend/src/index.ts`,
      encoded("export const one = 2\n"),
    );
    expect([unmoved, await sdkOf(bench)]).toEqual([
      first,
      expect.not.stringMatching(first),
    ]);
  });

  test("the code folder carries the relay's program, the files its main file imports, and no other file of the relay: its Worker, its tests and its README stay behind, and what it imports from the SDK is carried once", async () => {
    const bench = await benched("");
    const answer = await planOf(bench.world, ASKED);
    const carried =
      answer.kind === "planned"
        ? answer.plan.copies.map((copy) =>
            copy.to.slice(`${OUT}/${NAME}/code/`.length),
          )
        : [];
    expect([
      carried.filter((path) => path.startsWith("apps/")),
      carried.length - new Set(carried).size,
    ]).toEqual([RELAY_PATHS, 0]);
  });

  test.each([
    [
      "a package",
      'import { z } from "zod"\n',
      "the relay's apps/relay/src/core.ts imports zod, which is not a file of Tend's repository, so the relay cannot be carried with nothing installed",
    ],
    [
      "a file that is not there",
      'import { gone } from "./gone"\n',
      "the relay's apps/relay/src/core.ts imports ./gone, which is no file, so the relay cannot be carried",
    ],
  ])(
    "a relay that imports %s is refused in words before anything compiles",
    async (_named, text, why) => {
      const bench = await benched("");
      await bench.files.writeAtomic(
        `${REPO}/apps/relay/src/core.ts`,
        encoded(text),
      );
      expect(await pack(compiling(bench, null), ASKED)).toEqual({
        kind: "refused",
        why,
      });
    },
  );

  test("a checkout whose head git cannot name as a commit is refused in git's words before anything compiles", async () => {
    const bench = await benched("");
    bench.processes.scriptArgs("git", HEAD_ASKED, {
      kind: "ends",
      output: said("fatal: needed a single revision", 128),
    });
    expect(await pack(compiling(bench, null), ASKED)).toEqual({
      kind: "refused",
      why: "git rev-parse --verify --quiet HEAD^{commit} failed in /checkout: fatal: needed a single revision",
    });
    expect(
      (await bench.files.kind(`${OUT}/${NAME}/macos-arm64/tend-daemon`)).kind,
    ).toBe("missing");
  });

  test("a checkout git cannot name a tree in is refused in git's words", async () => {
    const bench = await benched("");
    bench.processes.scriptArgs("git", ["write-tree"], {
      kind: "ends",
      output: said("fatal: not a git repository", 128),
    });
    expect(await planOf(bench.world, ASKED)).toEqual({
      kind: "refused",
      why: "git write-tree failed in /checkout: fatal: not a git repository",
    });
  });
});

describe("what the build command writes", () => {
  test("both files, the code folder and a manifest naming the build and each file's size and sha256, with no key the placer does not read", async () => {
    const bench = await benched("");
    const answer = await pack(compiling(bench, null), ASKED);
    const at = `${OUT}/${NAME}`;
    const listed: readonly (readonly [string, Uint8Array])[] = [
      ["code/roles/builder/index.ts", encoded("export default 1\n")],
      ["code/toolkits/pr/fixtures.ts", encoded("export const one = 1\n")],
      ["code/toolkits/shelf.ts", encoded("export default 2\n")],
      ...[...SDK_FIXTURE, ...LEASE_WORKER].map(
        (path): readonly [string, Uint8Array] => [
          `code/${path}`,
          encoded(`${path}\n`),
        ],
      ),
      ...RELAY_CARRIED.map(([path, text]): readonly [string, Uint8Array] => [
        `code/${path}`,
        encoded(text),
      ]),
      ["linux-arm64/tend-daemon", compiled("linux-arm64")],
      ["linux-x64/tend-daemon", compiled("linux-x64")],
      ["macos-arm64/tend-daemon", compiled("macos-arm64")],
    ];
    const files = [...listed].sort(([one], [other]) =>
      one.localeCompare(other),
    );
    const archives = await Promise.all(
      ["linux-arm64", "linux-x64", "macos-arm64"].map(async (system) => {
        const bytes = await bench.files.read(`${at}/${system}.tar.gz`);
        return {
          system,
          path: `${system}.tar.gz`,
          bytes: bytes.length,
          sha256: sha256(bytes),
        };
      }),
    );
    const manifest = {
      build: BuildId.spelled(NAME),
      files: files.map(([path, bytes]) => ({
        path,
        bytes: bytes.length,
        sha256: sha256(bytes),
      })),
      archives,
      from: null,
    };
    expect(answer).toEqual({ kind: "packed", at, manifest, failed: [] });
    expect(
      JSON.parse(
        new TextDecoder().decode(await bench.files.read(`${at}/manifest.json`)),
      ),
    ).toEqual(manifest);
    expect(await bench.files.read(`${at}/code/toolkits/shelf.ts`)).toEqual(
      encoded("export default 2\n"),
    );
    expect(await bench.files.kind(`${at}/code/toolkits/shelf.test.ts`)).toEqual(
      { kind: "missing" },
    );
  });

  test("each system's archive is a deterministic gzip ustar holding the program and code folder, without spawning tar", async () => {
    const bench = await benched("");
    await pack(compiling(bench, null), ASKED);
    const at = `${OUT}/${NAME}`;
    const tar = Bun.gunzipSync(
      new Uint8Array(await bench.files.read(`${at}/macos-arm64.tar.gz`)),
    );
    const text = new TextDecoder().decode(tar);
    expect(text).toContain("./tend-daemon");
    expect(text).toContain("./code/roles/builder/index.ts");
    expect(text).toContain("ustar");
  });

  test("hostTarget picks the build target for macOS arm64, Linux x64 and Linux arm64", () => {
    expect([
      hostTarget("darwin", "arm64")?.folder,
      hostTarget("linux", "x64")?.folder,
      hostTarget("linux", "arm64")?.folder,
      hostTarget("win32", "x64"),
    ]).toEqual(["macos-arm64", "linux-x64", "linux-arm64", null]);
  });

  test("an archive that cannot be written is named with its error, and only the archives made are listed", async () => {
    const bench = await benched("");
    const answer = await pack(compiling(bench, "linux-x64", true), ASKED);
    expect(
      answer.kind === "packed"
        ? [answer.failed, answer.manifest.archives]
        : answer,
    ).toEqual([
      [
        { folder: "linux-x64", why: "could not fetch the linux-x64 runtime" },
        { folder: "macos-arm64", why: "its archive was not made: disk full" },
        { folder: "linux-arm64", why: "its archive was not made: disk full" },
      ],
      [],
    ]);
  });

  test("a compile that fails leaves the rest built, and is named with its words; the manifest holds only what was written", async () => {
    const bench = await benched("");
    const answer = await pack(compiling(bench, "linux-x64"), ASKED);
    expect(
      answer.kind === "packed"
        ? [
            answer.failed,
            answer.manifest.files
              .map((one) => one.path)
              .filter((path) => !SDK_SHIPPED.test(path)),
          ]
        : answer,
    ).toEqual([
      [{ folder: "linux-x64", why: "could not fetch the linux-x64 runtime" }],
      [
        ...RELAY_PATHS.map((path) => `code/${path}`),
        "code/roles/builder/index.ts",
        "code/toolkits/pr/fixtures.ts",
        "code/toolkits/shelf.ts",
        "linux-arm64/tend-daemon",
        "macos-arm64/tend-daemon",
      ],
    ]);
  });

  test("a build built again starts from an empty folder: nothing of the last one is left in it", async () => {
    const bench = await benched("");
    await bench.files.writeAtomic(
      `${OUT}/${NAME}/code/toolkits/gone.ts`,
      encoded("export default 3\n"),
    );
    await pack(compiling(bench, null), ASKED);
    expect(
      await bench.files.kind(`${OUT}/${NAME}/code/toolkits/gone.ts`),
    ).toEqual({ kind: "missing" });
  });
});

describe("the files under a folder", () => {
  test("every file at any depth that the filter keeps, and no folder", async () => {
    const bench = fakeWorld(FAKE_START);
    for (const path of [
      "/w/a.ts",
      "/w/a.test.ts",
      "/w/deep/b.ts",
      "/w/deep/deeper/c.test.ts",
    ])
      await bench.files.writeAtomic(path, encoded("x\n"));
    const kept = await filesUnder(
      bench.files,
      "/w",
      (path) => !path.endsWith(".test.ts"),
    );
    const all = await filesUnder(bench.files, "/w", () => true);
    expect([[...kept].sort(), [...all].sort()]).toEqual([
      ["/w/a.ts", "/w/deep/b.ts"],
      ["/w/a.test.ts", "/w/a.ts", "/w/deep/b.ts", "/w/deep/deeper/c.test.ts"],
    ]);
  });
});

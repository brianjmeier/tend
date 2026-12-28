import { afterAll, beforeAll, expect, test } from "bun:test";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const CHECKOUT = join(import.meta.dir, "..");
const RUNNER_FILES = [
  "apps/install/src/minimum-bun.ts",
  "tooling/bun-version.ts",
  "tooling/checks.ts",
  "tooling/lint-shell.ts",
  "tooling/local-run.ts",
  "tooling/run-folder.ts",
  "tooling/test-shell.ts",
  "tooling/tests.ts",
  "tooling/toolchain.ts",
  "tooling/worktree-cache.ts",
];
const LAST_ROW = "the last row of the report";
const printsAndFails = (stream: "stdout" | "stderr"): string =>
  `await Bun.write(Bun.${stream}, "a row of the report\\n".repeat(20_000) + "${LAST_ROW}\\n");\nprocess.exitCode = 3;\n`;

let root = "";

const repo = async (
  name: string,
  scripts: Readonly<Record<string, string>>,
  files: Readonly<Record<string, string>>,
): Promise<string> => {
  const dir = join(root, name);
  await mkdir(join(dir, "tooling"), { recursive: true });
  await mkdir(join(dir, "apps/install/src"), { recursive: true });
  await mkdir(join(dir, "bin"));
  for (const runner of RUNNER_FILES)
    await copyFile(join(CHECKOUT, runner), join(dir, runner));
  await writeFile(join(dir, "package.json"), JSON.stringify({ scripts }));
  for (const [path, text] of Object.entries(files)) {
    await mkdir(dirname(join(dir, path)), { recursive: true });
    await writeFile(join(dir, path), text);
    if (path.startsWith("bin/")) await chmod(join(dir, path), 0o755);
  }
  return dir;
};

const SLOW_READER = `
import { readSync } from "node:fs";
const chunk = Buffer.alloc(65_536);
for (let read = readSync(0, chunk); read > 0; read = readSync(0, chunk)) {
  await Bun.write(Bun.stdout, chunk.subarray(0, read));
  Bun.sleepSync(20);
}
`;

const pipedSlowly = async (dir: string, args: readonly string[]) => {
  await writeFile(join(dir, "slow-reader.ts"), SLOW_READER);
  const run = Bun.spawn(
    [
      "bash",
      "-c",
      'set -o pipefail; "$@" 2>&1 | "$0" slow-reader.ts',
      process.execPath,
      process.execPath,
      ...args,
    ],
    {
      cwd: dir,
      env: {
        ...process.env,
        PATH: `${join(dir, "bin")}:${process.env.PATH ?? ""}`,
      },
      stdout: "pipe",
      stderr: "inherit",
    },
  );
  const [report, code] = await Promise.all([
    new Response(run.stdout).text(),
    run.exited,
  ]);
  return { report, code };
};

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "tend-failing-report-"));
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

const BUILT = {
  "native/shell/tests/seal/build.ts": "",
  "native/shell/tests/kept/starts.ts": "",
};
const HAS_CLIPPY = `[ "$*" = "clippy --version" ] && exit 0\n`;
const CARGO = `#!/bin/sh\n${HAS_CLIPPY}echo "$@" >>cargo-calls\n`;
const CLIPPY = "clippy --manifest-path native/shell/Cargo.toml";
const LINTS_ALL = `${CLIPPY} --all-targets -- -D warnings\n`;
const LINTS_SEAL_AND_KEPT = `${CLIPPY} --test seal --test kept -- -D warnings\n`;

test("a failing seal run pipes its whole report", async () => {
  const dir = await repo(
    "seal",
    { "build:page": "true" },
    {
      ...BUILT,
      "tooling/check-built.ts": "",
      "bin/cargo": `#!${process.execPath}\n${printsAndFails("stdout")}`,
    },
  );

  const ran = await pipedSlowly(dir, ["tooling/tests.ts", "seal"]);

  expect(ran.report).toContain(LAST_ROW);
  expect(ran.code).toBe(3);
});

test("a seal run whose build fails pipes the build's whole output, and tests nothing", async () => {
  const dir = await repo(
    "build",
    { "build:page": "bun fails.ts" },
    {
      ...BUILT,
      "fails.ts": printsAndFails("stderr"),
      "bin/cargo": CARGO,
    },
  );

  const ran = await pipedSlowly(dir, ["tooling/tests.ts", "seal"]);

  expect(ran.report).toContain(LAST_ROW);
  expect(ran.code).toBe(3);
  expect(await Bun.file(join(dir, "cargo-calls")).exists()).toBeFalse();
});

test("every seal and kept test runs even after one fails, unless some windows are named", async () => {
  const dir = await repo(
    "named",
    { "build:page": "true" },
    { ...BUILT, "tooling/check-built.ts": "", "bin/cargo": CARGO },
  );

  await pipedSlowly(dir, ["tooling/tests.ts", "seal"]);
  await pipedSlowly(dir, ["tooling/tests.ts", "seal", "mac"]);

  const cargo = "test --manifest-path native/shell/Cargo.toml";
  expect(await Bun.file(join(dir, "cargo-calls")).text()).toBe(
    `${cargo} --no-fail-fast --test seal --test kept\n${cargo} --test seal -- mac\n`,
  );
});

test("a shell run lints the window with clippy once its page is built, then tests it", async () => {
  const dir = await repo(
    "lints",
    { "build:page": "true" },
    { "bin/cargo": CARGO },
  );

  const ran = await pipedSlowly(dir, ["tooling/tests.ts", "shell"]);

  expect([ran.code, await Bun.file(join(dir, "cargo-calls")).text()]).toEqual([
    0,
    `${LINTS_ALL}${LINTS_SEAL_AND_KEPT}test --manifest-path native/shell/Cargo.toml\n`,
  ]);
});

test.each([
  ["the window", "--all-targets", LINTS_ALL],
  ["the seal and kept tests", "--test", LINTS_ALL + LINTS_SEAL_AND_KEPT],
])(
  "a shell run tests nothing when clippy finds a warning in %s",
  async (_, refused, calls) => {
    const dir = await repo(
      `refuses${refused}`,
      { "build:page": "true" },
      {
        "bin/cargo": `#!/bin/sh\n${HAS_CLIPPY}echo "$@" >>cargo-calls\n[ "$1 $4" = "clippy ${refused}" ] && exit 101\nexit 0\n`,
      },
    );

    const ran = await pipedSlowly(dir, ["tooling/tests.ts", "shell"]);

    expect([ran.code, await Bun.file(join(dir, "cargo-calls")).text()]).toEqual(
      [101, calls],
    );
  },
);

test("a shell run on a Rust without clippy says so plainly, and builds and tests nothing", async () => {
  const dir = await repo(
    "no-clippy",
    { "build:page": "touch page-built" },
    {
      "bin/cargo": `#!/bin/sh\necho "$@" >>cargo-calls\n[ "$1" = clippy ] && { echo "error: 'cargo-clippy' is not installed for the toolchain" >&2; exit 1; }\nexit 0\n`,
    },
  );

  const ran = await pipedSlowly(dir, ["tooling/tests.ts", "shell"]);

  expect([
    ran.code,
    ran.report.includes("clippy is not installed for this Rust"),
    await Bun.file(join(dir, "cargo-calls")).text(),
    await Bun.file(join(dir, "page-built")).exists(),
  ]).toEqual([1, true, "clippy --version\n", false]);
});

test("the clippy check lints the window just as a shell run does, and tests nothing", async () => {
  const dir = await repo(
    "check",
    { "build:page": "true" },
    { "bin/cargo": CARGO },
  );

  const ran = await pipedSlowly(dir, ["tooling/checks.ts", "clippy"]);

  expect([ran.code, await Bun.file(join(dir, "cargo-calls")).text()]).toEqual([
    0,
    LINTS_ALL + LINTS_SEAL_AND_KEPT,
  ]);
});

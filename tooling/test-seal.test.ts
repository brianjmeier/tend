import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  copyFile,
  mkdir,
  mkdtemp,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { executablesFromCargoJson } from "./test-seal";

describe("test-seal cargo artifact parser", () => {
  test("extracts compiled integration test executables from cargo JSON lines", () => {
    const output = [
      "non-json warning line",
      JSON.stringify({
        reason: "compiler-artifact",
        target: { name: "tend_window" },
        executable: null,
      }),
      JSON.stringify({
        reason: "compiler-artifact",
        target: { name: "seal" },
        executable: "/repo/.cache/cargo/debug/deps/seal-abc",
      }),
      JSON.stringify({
        reason: "compiler-artifact",
        target: { name: "kept" },
        executable: "/repo/.cache/cargo/debug/deps/kept-def",
      }),
      JSON.stringify({ reason: "build-finished", success: true }),
    ].join("\n");

    const bins = executablesFromCargoJson(output);
    expect(bins.get("seal")).toBe("/repo/.cache/cargo/debug/deps/seal-abc");
    expect(bins.get("kept")).toBe("/repo/.cache/cargo/debug/deps/kept-def");
    expect(bins.has("tend_window")).toBe(false);
  });
});

const RUNNER_FILES = [
  "bun-version.ts",
  "test-seal.ts",
  "toolchain.ts",
  "worktree-cache.ts",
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
  await mkdir(join(dir, "bin"));
  for (const runner of RUNNER_FILES)
    await copyFile(join(import.meta.dir, runner), join(dir, "tooling", runner));
  await writeFile(join(dir, "package.json"), JSON.stringify({ scripts }));
  for (const [path, text] of Object.entries(files)) {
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

test("a failing seal run pipes its whole report", async () => {
  const dir = await repo(
    "seal",
    { "build:page": "true", "build:seal": "true" },
    {
      "tooling/check-built.ts": "",
      "bin/seal": `#!${process.execPath}\n${printsAndFails("stdout")}`,
      "bin/kept": "#!/bin/sh\n",
    },
  );
  const built = ["seal", "kept"].map((name) =>
    JSON.stringify({
      reason: "compiler-artifact",
      target: { name },
      executable: join(dir, "bin", name),
    }),
  );
  await writeFile(
    join(dir, "bin/cargo"),
    `#!/bin/sh\ncat <<'JSON'\n${built.join("\n")}\nJSON\n`,
  );
  await chmod(join(dir, "bin/cargo"), 0o755);

  const ran = await pipedSlowly(dir, ["tooling/test-seal.ts"]);

  expect(ran.report).toContain(LAST_ROW);
  expect(ran.code).toBe(3);
});

test("a seal run whose build fails pipes the build's whole output", async () => {
  const dir = await repo(
    "build",
    { "build:page": "bun fails.ts", "build:seal": "true" },
    { "fails.ts": printsAndFails("stderr") },
  );

  const ran = await pipedSlowly(dir, ["tooling/test-seal.ts"]);

  expect(ran.report).toContain(LAST_ROW);
  expect(ran.code).toBe(3);
});

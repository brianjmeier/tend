import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";

import { CODE, DAEMON_ENV, MAIN } from "./daemon";

let root = "";

beforeAll(async () => {
  root = await mkdtemp(`${tmpdir()}/tend-flags-`);
});

afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

const started = async (
  build: readonly string[],
): Promise<readonly [number, string, string]> => {
  const daemon = Bun.spawn(
    [
      process.execPath,
      MAIN,
      "--under",
      `${root}/under`,
      "--code",
      CODE,
      ...build,
    ],
    { env: DAEMON_ENV, stdin: "ignore", stdout: "pipe", stderr: "pipe" },
  );
  return [
    await daemon.exited,
    await new Response(daemon.stderr).text(),
    await new Response(daemon.stdout).text(),
  ];
};

const USAGE =
  "usage: bun apps/daemon/src/tend-daemon.ts --under <folder> [--worktrees <folder>] --code <folder> --build <name>";

describe("the daemon is told which build it is, never guesses", () => {
  test("a missing or empty --build is refused with the usage line naming it", async () => {
    const said = await Promise.all([started([]), started(["--build", ""])]);
    expect(said.map(([exit, , out]) => [exit, out])).toEqual([
      [2, ""],
      [2, ""],
    ]);
    for (const [, words] of said) {
      expect(words).toContain(USAGE);
      expect(words).toContain("(missing --build)");
    }
  });

  test("a build that is not a build's name, or a misspelled flag, is refused in words", async () => {
    const [spaced, misspelled] = await Promise.all([
      started(["--build", "next 7"]),
      started(["--built", "next-7"]),
    ]);
    expect([spaced[0], misspelled[0]]).toEqual([2, 2]);
    expect(spaced[1].trim()).toBe(
      `--build next 7 is not a build's name: 1 to 64 letters, digits, '.', '-', '_' or '+'`,
    );
    expect(misspelled[1]).toContain(`unknown flag --built; ${USAGE}`);
  });

  test("no program is named on the command line: --program is a flag the daemon does not know", async () => {
    const [exit, words] = await started([
      "--program",
      "/bin/claude",
      "--build",
      "next-7",
    ]);
    expect([exit, words.includes(`unknown flag --program; ${USAGE}`)]).toEqual([
      2,
      true,
    ]);
  });
});

describe("Home is told by --ships where the archives of its own build are", () => {
  const ships = async (name: string, manifest: unknown): Promise<string> => {
    const folder = `${root}/${name}`;
    await mkdir(folder, { recursive: true });
    await writeFile(`${folder}/manifest.json`, JSON.stringify(manifest));
    return folder;
  };

  test("--ships with --far, or --ships to a daemon started with --machine, is refused in words", async () => {
    const [both, linked] = await Promise.all([
      started([
        "--build",
        "next-7",
        "--ships",
        root,
        "--far",
        `${root}/far.json`,
      ]),
      started([
        "--build",
        "next-7",
        "--ships",
        root,
        "--machine",
        "devbox",
        "--link-credential-on-input",
      ]),
    ]);
    expect([both[0], linked[0]]).toEqual([2, 2]);
    expect(both[1]).toContain(
      "--ships and --far are two ways to say how a linked machine runs Tend: give one",
    );
    expect(linked[1]).toContain(
      "--ships is told to the daemon on the machine you sit at alone, never to a daemon started with --machine",
    );
  });

  test("a folder whose manifest is missing, or names another build, is refused before the daemon starts, saying why", async () => {
    const other = await ships("other", {
      build: "other-2",
      files: [],
      archives: [
        {
          system: "linux-x64",
          path: "linux-x64.tar.gz",
          bytes: 4,
          sha256: "a".repeat(64),
        },
      ],
    });
    const [missing, otherBuild] = await Promise.all([
      started(["--build", "next-7", "--ships", `${root}/nowhere`]),
      started(["--build", "next-7", "--ships", other]),
    ]);
    expect([missing[0], otherBuild[0]]).toEqual([2, 2]);
    expect(missing[1]).toContain(
      `--ships ${root}/nowhere/manifest.json could not be read`,
    );
    expect(otherBuild[1]).toContain(
      `--ships ${other} holds Tend other-2, and this daemon is next-7: the machine you sit at puts its own build on other machines`,
    );
  });
});

describe("a linked daemon is told by --own where your folder is", () => {
  test("--own to a daemon that was not started with --machine is refused in words: Home reads your folder from code.own", async () => {
    const [exit, words, out] = await started([
      "--build",
      "next-7",
      "--own",
      `${root}/yours`,
    ]);
    expect([exit, out]).toEqual([2, ""]);
    expect(words).toContain(
      "--own is told to a daemon started with --machine alone, by the machine you sit at, which reads your folder from its setting code.own",
    );
  });
});

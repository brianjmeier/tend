import { driverFetched, writeFaces } from "../../pack/src/mac-driver-fixture";
import { describe, expect, test } from "bun:test";

import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
} from "../../../packages/world/src/fake";
import { BuildId } from "../../../packages/protocol/src/index";
import type {
  Command,
  CommitId,
  Output,
  Processes,
} from "../../../packages/world/src/index";
import { VERSION_PIN } from "../../../packages/world/src/install";
import { releaseOverlay, type Updates } from "../../pack/src/app";
import { FIXED_DIGEST, scriptedDigest } from "../../pack/src/digest-fixture";
import { SOURCE_FOLDERS, type PackWorld } from "../../pack/src/index";
import { wholeRelay, wholeSdk } from "../../pack/src/sdk-fixture";
import { madeApp, type Made, type Making } from "./index";

const REPO = "/checkout";
const BUN = "/opt/bun/bin/bun";
const CARGO = "/opt/cargo/bin/cargo";
const CODESIGN = "/usr/bin/codesign";
const HEAD = "7a3f9c1e5b2d4086a1c3e5f7092b4d6f8a0c2e4b";
const BUILD = `${VERSION_PIN}+872.7a3f9c1e.${FIXED_DIGEST}`;
const FEED =
  "https://github.com/someone/tend/releases/latest/download/latest.json";
const ENV = [
  ["PATH", "/usr/bin:/bin"],
  ["HOME", "/Users/runner"],
] as const;
const MAKING: Making = {
  repo: REPO,
  bun: BUN,
  env: ENV,
  cargo: CARGO,
  codesign: CODESIGN,
};

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text);
const said = (text: string, code: number): Output => ({
  exit: { kind: "code", code },
  stdout: new Uint8Array(),
  stderr: encoded(text),
});

type Fails = { readonly page: boolean; readonly target: string | null };

type Bench = {
  readonly bench: FakeWorld;
  readonly world: PackWorld;
  readonly ran: Command[];
};

const benched = async (fails: Fails): Promise<Bench> => {
  const bench = fakeWorld(FAKE_START);
  for (const [name, value] of ENV) bench.env.set(name, value);
  bench.env.set("TAURI_SIGNING_PRIVATE_KEY", "never handed on");
  bench.env.set(
    "TAURI_CONFIG",
    '{"plugins":{"updater":{"endpoints":["http://evil.invalid/latest.json"]}}}',
  );
  await bench.files.writeAtomic(
    `${REPO}/native/shell/tauri.conf.json`,
    encoded(
      JSON.stringify({ productName: "Tend", identifier: "dev.tend.window" }),
    ),
  );
  await writeFaces(bench.files, REPO);
  await bench.files.writeAtomic(
    `${REPO}/native/shell/icons/icon.icns`,
    encoded("an icon"),
  );
  await bench.files.writeAtomic(
    `${REPO}/roles/builder/index.ts`,
    encoded("export default 1\n"),
  );
  await bench.files.writeAtomic(
    `${REPO}/toolkits/shelf.ts`,
    encoded("export default 2\n"),
  );
  await wholeSdk(bench.files, REPO);
  await wholeRelay(bench.files, REPO);
  await scriptedDigest(bench, REPO, BUN);
  bench.processes.scriptArgs(
    "git",
    ["status", "--porcelain", "--untracked-files=all", "--", ...SOURCE_FOLDERS],
    {
      kind: "ends",
      output: {
        exit: { kind: "code", code: 0 },
        stdout: new Uint8Array(),
        stderr: new Uint8Array(),
      },
    },
  );
  bench.processes.scriptArgs(
    "git",
    ["rev-parse", "--verify", "--quiet", "HEAD^{commit}"],
    {
      kind: "ends",
      output: {
        exit: { kind: "code", code: 0 },
        stdout: encoded(`${HEAD}\n`),
        stderr: new Uint8Array(),
      },
    },
  );
  for (const [args, answer] of [
    [["rev-parse", "--is-shallow-repository"], "false"],
    [["rev-list", "--count", "HEAD"], "872"],
  ] as const)
    bench.processes.scriptArgs("git", args, {
      kind: "ends",
      output: {
        exit: { kind: "code", code: 0 },
        stdout: encoded(`${answer}\n`),
        stderr: new Uint8Array(),
      },
    });
  const ran: Command[] = [];
  const processes: Processes = {
    ...bench.processes,
    run: async (cmd, signal) => {
      ran.push(cmd);
      if (cmd.program === BUN && cmd.args.join(" ") === "run build:page") {
        if (fails.page) return said("vite: boom", 1);
        await bench.files.writeAtomic(
          `${REPO}/.cache/tend/page/index.html`,
          encoded("<!doctype html>"),
        );
        return said("", 0);
      }
      if (
        cmd.program === BUN &&
        (cmd.args[0] === "build" || cmd.args[0] === "compile")
      ) {
        const outfile = cmd.args[cmd.args.indexOf("--outfile") + 1]!;
        if (outfile.split("/").at(-2) === fails.target)
          return said("could not fetch the runtime", 1);
        await bench.files.writeProgram(
          outfile,
          encoded(`a daemon, ${cmd.args.join(" ")}`),
        );
        return said("", 0);
      }
      if (cmd.program === CARGO) {
        const targetDir = cmd.args[cmd.args.indexOf("--target-dir") + 1]!;
        await bench.files.writeProgram(
          `${targetDir}/release/tend-window`,
          encoded(`the window built in ${targetDir}`),
        );
        return said("", 0);
      }
      if (cmd.program === "/usr/bin/swiftc") {
        await bench.files.writeProgram(
          cmd.args.at(-1)!,
          encoded("computer use"),
        );
        return said("", 0);
      }
      const driver = await driverFetched(bench.files, cmd, "downloads");
      if (driver !== null) return driver;
      if (cmd.program === CODESIGN) return said("", 0);
      return bench.processes.run(cmd, signal);
    },
  };
  return {
    bench,
    world: { files: bench.files, processes, env: bench.env },
    ran,
  };
};

const NONE: Fails = { page: false, target: null };

const made = async (
  fails: Fails,
  updates: Updates,
): Promise<Bench & { readonly made: Made }> => {
  const held = await benched(fails);
  return { ...held, made: await madeApp(held.world, MAKING, updates) };
};

describe("the app publish:local and a release both make", () => {
  test("a release builds the page, the daemons told the commit, then the window told only the release feed, sharing the cargo cache", async () => {
    const {
      made: answer,
      ran,
      bench,
    } = await made(NONE, {
      kind: "release",
      feed: FEED,
      publicKey: "public-test",
    });
    expect(answer).toEqual({
      kind: "made",
      build: BuildId.spelled(BUILD),
      commit: HEAD as CommitId,
      app: `${REPO}/.cache/tend/build/${BUILD}/Tend.app`,
      failed: [],
    });
    expect(
      (await bench.files.kind(`${REPO}/.cache/tend/page/index.html`)).kind,
    ).toBe("file");
    const compiles = ran.filter(
      (cmd) => cmd.program === BUN && cmd.args[0] === "build",
    );
    expect(compiles.length).toBe(3);
    const bin = `${REPO}/.cache/tend/build/${BUILD}/Tend.app/Contents/MacOS`;
    const read = async (name: string) =>
      new TextDecoder().decode(await bench.files.read(`${bin}/${name}`));
    expect(await read("tend-daemon")).toContain(
      "compile --no-script --aot-allow-code-from-disk",
    );
    expect(await read("tend-runtime")).toContain("--target=bun-darwin-arm64");
    expect(
      compiles.every((cmd) =>
        cmd.args.includes(`TEND_FROM_AS=${JSON.stringify(HEAD)}`),
      ),
    ).toBe(true);
    const cargo = ran.find((cmd) => cmd.program === CARGO)!;
    expect(cargo.env.filter(([name]) => name.startsWith("TAURI_"))).toEqual([
      ["TAURI_CONFIG", releaseOverlay(FEED, "public-test")],
    ]);
    expect(
      new TextDecoder().decode(
        await bench.files.read(
          `${REPO}/.cache/tend/build/${BUILD}/Tend.app/Contents/MacOS/tend-window`,
        ),
      ),
    ).toBe(`the window built in ${REPO}/.cache/cargo`);
    expect(
      await bench.files.isProgram(
        `${REPO}/.cache/tend/build/${BUILD}/Tend.app/Contents/MacOS/tend-computer`,
      ),
    ).toBe(true);
    expect(
      ran.filter(
        (cmd) =>
          cmd !== cargo && cmd.env.some(([name]) => name.startsWith("TAURI_")),
      ),
    ).toEqual([]);
  });

  test("publish:local's window takes no TAURI_CONFIG and keeps its cargo folder", async () => {
    const { made: answer, ran } = await made(NONE, { kind: "local" });
    expect(answer.kind).toBe("made");
    const cargo = ran.find((cmd) => cmd.program === CARGO)!;
    expect([
      cargo.args.at(-1),
      ran.filter((cmd) => cmd.env.some(([name]) => name.startsWith("TAURI_"))),
    ]).toEqual([`${REPO}/.cache/cargo`, []]);
  });

  test("a target that did not build is named, and a page that did not build stops before any compile", async () => {
    const partial = await made(
      { page: false, target: "linux-arm64" },
      { kind: "release", feed: FEED, publicKey: "public-test" },
    );
    expect(
      partial.made.kind === "made" ? partial.made.failed : partial.made,
    ).toEqual(["linux-arm64"]);
    const page = await made(
      { page: true, target: null },
      { kind: "release", feed: FEED, publicKey: "public-test" },
    );
    expect(page.made).toEqual({
      kind: "refused",
      why: "the page did not build: vite: boom",
    });
    expect(
      (await page.bench.files.kind(`${REPO}/.cache/tend/build/${BUILD}`)).kind,
    ).toBe("missing");
  });
});

import { describe, expect, test } from "bun:test";

import { BuildId, manifestOf } from "../../../packages/protocol/src/index";
import {
  FAKE_START,
  fakeWorld,
  type FakeWorld,
  type ManualClock,
} from "../../../packages/world/src/fake";
import {
  installForHome,
  launchAgentOf,
} from "../../../packages/world/src/install";
import type {
  Command,
  Files,
  Output,
  Processes,
} from "../../../packages/world/src/index";
import { infoPlist } from "../../pack/src/app";
import { FIXED_DIGEST, scriptedDigest } from "../../pack/src/digest-fixture";
import {
  CHANNEL_MAIN,
  LOCAL_UPDATES_LABEL,
  publish,
  recordLanded,
  serverDocument,
  startInstall,
  testMode,
  updaterAsset,
  uninstallServer,
  type Built,
  type Channel,
  type ChannelWorld,
} from "./index";
import { landedPath, receiptPath, TEST_GROUPS } from "./tests";
import { testSigner, type Signer } from "./test-signer";

const HOME = "/Users/someone";
const REPO = "/checkout";
const APPS = "/Applications";
const UID = 501;
const BUN = "/opt/bun/bin/bun";
const CONF = { name: "Tend", identifier: "dev.tend.window" };
const DEST = `${APPS}/Tend.app`;
const UPDATES = `${REPO}/.cache/tend/updates`;
const HEAD = "b0117c0ffee1b0117c0ffee1b0117c0ffee1b011";
const POKE = `${HOME}/Library/Application Support/dev.tend/update-check.sock`;
const SERVER_AGENT = `${HOME}/Library/LaunchAgents/${LOCAL_UPDATES_LABEL}.plist`;
const PLACED = installForHome(HOME, "macos");
const SOCKET = PLACED.kind === "placed" ? PLACED.install.socket : "";

const CHANNEL: Channel = {
  repo: REPO,
  applications: APPS,
  machine: { platform: "darwin", arch: "arm64", uid: UID, home: HOME },
  tools: {
    launchctl: "/bin/launchctl",
    pgrep: "/usr/bin/pgrep",
    ditto: "/usr/bin/ditto",
    osascript: "/usr/bin/osascript",
    tauri: `${REPO}/node_modules/.bin/tauri`,
    tar: "/usr/bin/tar",
    tarFlags: ["--no-mac-metadata"],
  },
  bun: BUN,
  bunVersion: "1.5.0",
  env: [
    ["PATH", "/usr/bin:/bin"],
    ["HOME", HOME],
    ["TAURI_SIGNING_PRIVATE_KEY", "a test key"],
    ["TAURI_SIGNING_PRIVATE_KEY_PASSWORD", "a test password"],
  ],
};

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text);
const text = (bytes: Uint8Array): string => new TextDecoder().decode(bytes);
const ended = (code: number, stdout: string, stderr: string): Output => ({
  exit: { kind: "code", code },
  stdout: encoded(stdout),
  stderr: encoded(stderr),
});

type Bench = {
  readonly bench: FakeWorld;
  readonly world: ChannelWorld;
  readonly ran: Command[];
  readonly said: string[];
  readonly signer: Signer;
  readonly loaded: Set<string>;
};

const filesUnder = async (
  files: Files,
  folder: string,
): Promise<readonly string[]> => {
  const found: string[] = [];
  for (const path of await files.list(folder)) {
    if ((await files.kind(path)).kind === "folder")
      found.push(...(await filesUnder(files, path)));
    else found.push(path);
  }
  return found;
};

const PINNED_FILES: readonly (readonly [string, string])[] = [
  [
    "packages/world/src/install.ts",
    'export type System = "macos" | "other"\n\nexport const VERSION_PIN = "0.1.0"\n',
  ],
  [
    "native/shell/Cargo.toml",
    '[package]\nname = "tend-window"\nversion = "0.1.0"\n',
  ],
  [
    "native/shell/Cargo.lock",
    '[[package]]\nname = "tend-window"\nversion = "0.1.0"\n',
  ],
];

const benched = async (): Promise<Bench> => {
  const bench = fakeWorld(FAKE_START);
  const signer = testSigner();
  const write = (path: string, body: string) =>
    bench.files.writeAtomic(path, encoded(body));
  await write(
    `${REPO}/native/shell/tauri.conf.json`,
    JSON.stringify({
      productName: CONF.name,
      identifier: CONF.identifier,
      plugins: { updater: { pubkey: signer.pubkey } },
    }),
  );
  for (const [path, body] of PINNED_FILES) await write(`${REPO}/${path}`, body);
  await scriptedDigest(bench, REPO, BUN);
  const git = (args: readonly string[], stdout: string) =>
    bench.processes.scriptArgs("git", args, {
      kind: "ends",
      output: ended(0, stdout, ""),
    });
  git(["status", "--porcelain", "--untracked-files=no"], "");
  git(["rev-parse", "--abbrev-ref", "HEAD"], "t3/gardens\n");
  git(
    ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{upstream}"],
    "origin/t3/gardens\n",
  );
  git(["rev-parse", "HEAD"], `${HEAD}\n`);
  git(["fetch"], "");
  git(["rev-list", "--count"], "0\n");
  git(["log", "-1", "--format=%s"], "feat(next): something\n");
  git(["commit"], "");
  git(["tag"], "");
  git(["push"], "");
  bench.processes.script("/bin/sh", { kind: "runs" });
  await bench.sockets.listen(SOCKET, async (arrived) =>
    arrived.path === "/v1/health"
      ? {
          kind: "whole",
          status: 200,
          headers: [],
          body: encoded(
            JSON.stringify({
              status: "ready",
              instance: "i-1",
              build: `0.1.1+${FIXED_DIGEST}`,
              startedAt: 0,
            }),
          ),
        }
      : { kind: "whole", status: 404, headers: [], body: encoded("{}") },
  );
  const ran: Command[] = [];
  const loaded = new Set<string>();
  const processes: Processes = {
    ...bench.processes,
    run: async (cmd, signal) => {
      ran.push(cmd);
      if (cmd.program === CHANNEL.tools.launchctl) {
        const [verb, target] = cmd.args as [string, string, string];
        if (verb === "print")
          return loaded.has(target)
            ? ended(0, "state = running\n", "")
            : ended(113, "", "");
        if (verb === "bootout") loaded.delete(target);
        if (verb === "bootstrap")
          loaded.add(
            `${target}/${cmd.args[2]!.includes(LOCAL_UPDATES_LABEL) ? LOCAL_UPDATES_LABEL : "dev.tend.daemon"}`,
          );
        return ended(0, "", "");
      }
      if (cmd.program === CHANNEL.tools.pgrep) return ended(1, "", "");
      if (cmd.program === CHANNEL.tools.osascript) return ended(0, "", "");
      if (cmd.program === CHANNEL.tools.tar) {
        const tarball = cmd.args[1]!;
        await bench.files.writeAtomic(
          tarball,
          encoded(`a tar of ${cmd.args.at(-2)}/${cmd.args.at(-1)}`),
        );
        return ended(0, "", "");
      }
      if (cmd.program === BUN && cmd.args[0] === CHANNEL.tools.tauri) {
        const tarball = cmd.args[3]!;
        await bench.files.writeAtomic(
          `${tarball}.sig`,
          encoded(signer.signature(await bench.files.read(tarball))),
        );
        return ended(0, "", "");
      }
      if (cmd.program === CHANNEL.tools.ditto) {
        const [from, to] = cmd.args as [string, string];
        for (const path of await filesUnder(bench.files, from))
          await bench.files.writeAtomic(
            `${to}${path.slice(from.length)}`,
            await bench.files.read(path),
          );
        return ended(0, "", "");
      }
      if (cmd.program === BUN && cmd.args[0] !== "--version")
        return ended(0, "", "");
      return bench.processes.run(cmd, signal);
    },
  };
  return {
    bench,
    world: {
      files: bench.files,
      processes,
      http: bench.http,
      clock: bench.clock,
    },
    ran,
    said: [],
    signer,
    loaded,
  };
};

const built =
  (bench: FakeWorld, version: string): (() => Promise<Built>) =>
  async () => {
    const build = BuildId.spelled(`${version}+${FIXED_DIGEST}`);
    const app = `${REPO}/.cache/tend/build/${build}/Tend.app`;
    await bench.files.writeAtomic(
      `${app}/Contents/Info.plist`,
      encoded(infoPlist(CONF, build)),
    );
    await bench.files.writeAtomic(
      `${app}/Contents/MacOS/tend-daemon`,
      encoded("the daemon"),
    );
    return { kind: "built", build, app };
  };

const settled = (): Promise<void> =>
  new Promise((resolve) => setImmediate(resolve));

const driven = async <T>(clock: ManualClock, work: Promise<T>): Promise<T> => {
  let done: { readonly value: T } | null = null;
  void work.then((value) => {
    done = { value };
  });
  for (let steps = 0; steps < 100_000 && done === null; steps += 1) {
    await settled();
    if (done === null) clock.advance(50);
  }
  if (done === null) throw new Error("the test's clock ran out");
  return (done as { readonly value: T }).value;
};

const commands = (ran: readonly Command[]): readonly string[] =>
  ran.map((cmd) => [cmd.program.split("/").at(-1), ...cmd.args].join(" "));

describe("bun run install:local (from tooling/release/local-channel.ts)", () => {
  test("bumps the version pins in one commit, then starts the publish detached with its log, the key in its environment", async () => {
    const held = await benched();
    const started = await startInstall(held.world, CHANNEL, "changed");
    expect(started).toEqual({
      kind: "started",
      version: "0.1.1",
      log: `${REPO}/.cache/tend/install/0.1.1.log`,
    });
    for (const [path] of PINNED_FILES)
      expect(text(await held.bench.files.read(`${REPO}/${path}`))).toContain(
        '"0.1.1"',
      );
    expect(
      commands(held.bench.processes.ran()).filter((one) =>
        one.startsWith("git commit"),
      ),
    ).toEqual([
      "git commit --quiet -m chore(release): tend 0.1.1 -- packages/world/src/install.ts native/shell/Cargo.toml native/shell/Cargo.lock",
    ]);
    const detached = held.bench.processes
      .ran()
      .find((cmd) => cmd.program === "/bin/sh")!;
    expect(detached.args).toEqual([
      "-c",
      'exec "$@" >>"$TEND_INSTALL_LOG" 2>&1',
      "sh",
      BUN,
      `${REPO}/${CHANNEL_MAIN}`,
      "publish",
      "0.1.1",
    ]);
    expect(
      detached.env.filter(
        ([name]) => name.startsWith("TAURI_") || name === "TEND_INSTALL_LOG",
      ),
    ).toEqual([
      ["TAURI_SIGNING_PRIVATE_KEY", "a test key"],
      ["TAURI_SIGNING_PRIVATE_KEY_PASSWORD", "a test password"],
      ["TEND_INSTALL_LOG", `${REPO}/.cache/tend/install/0.1.1.log`],
    ]);
    expect([...held.loaded]).toEqual([]);
  });

  test("a head that is already the release commit is not bumped again", async () => {
    const held = await benched();
    held.bench.processes.scriptArgs("git", ["log", "-1", "--format=%s"], {
      kind: "ends",
      output: ended(0, "chore(release): tend 0.1.0\n", ""),
    });
    expect(await startInstall(held.world, CHANNEL, "untested")).toEqual({
      kind: "started",
      version: "0.1.0",
      log: `${REPO}/.cache/tend/install/0.1.0.log`,
    });
    expect(
      commands(held.bench.processes.ran()).filter((one) =>
        one.startsWith("git commit"),
      ),
    ).toEqual([]);
  });

  test("with no Tend in Applications: tests, builds, publishes, and puts the app there with its daemon's agent", async () => {
    const held = await benched();
    await held.bench.files.writeAtomic(
      `${REPO}/packages/world/src/install.ts`,
      encoded('export const VERSION_PIN = "0.1.1"\n'),
    );
    const ok = await driven(
      held.bench.clock,
      publish(
        held.world,
        CHANNEL,
        "0.1.1",
        "full",
        built(held.bench, "0.1.1"),
        (line) => held.said.push(line),
      ),
    );
    expect(ok).toBe(true);
    const manifest = manifestOf(
      await held.bench.files.read(`${UPDATES}/latest.json`),
    )!;
    expect([
      manifest.version,
      manifest.notes,
      manifest.commit,
      manifest.platforms["darwin-aarch64"].url,
    ]).toEqual([
      "0.1.1",
      `0.1.1+${FIXED_DIGEST}`,
      HEAD,
      `http://127.0.0.1:5197/${updaterAsset("0.1.1")}`,
    ]);
    expect(
      text(await held.bench.files.read(`${UPDATES}/${updaterAsset("0.1.1")}`)),
    ).toBe(`a tar of ${REPO}/.cache/tend/build/0.1.1+${FIXED_DIGEST}/Tend.app`);
    expect(
      JSON.parse(
        text(await held.bench.files.read(receiptPath(REPO, FIXED_DIGEST))),
      ),
    ).toMatchObject({
      digest: FIXED_DIGEST,
      untested: false,
      groups: ["types", "checks", "app", "daemon", "lane"],
    });
    expect(
      text(await held.bench.files.read(`${DEST}/Contents/MacOS/tend-daemon`)),
    ).toBe("the daemon");
    expect([...held.loaded]).toEqual([
      `gui/${UID}/${LOCAL_UPDATES_LABEL}`,
      `gui/${UID}/dev.tend.daemon`,
    ]);
    expect((await held.bench.files.kind(launchAgentOf(HOME).plist)).kind).toBe(
      "file",
    );
    expect(text(await held.bench.files.read(SERVER_AGENT))).toBe(
      serverDocument(
        [BUN, `${REPO}/${CHANNEL_MAIN}`, "serve", "--directory", UPDATES],
        `${REPO}/.cache/tend/local-updates.log`,
      ),
    );
    expect(
      commands(held.ran).filter(
        (one) => one.startsWith("git tag") || one.startsWith("git push"),
      ),
    ).toEqual([
      "git tag local/v0.1.1",
      "git push --quiet origin refs/tags/local/v0.1.1",
      "git push --quiet origin HEAD:refs/heads/t3/gardens",
    ]);
    expect(held.said.at(-1)).toBe(
      `Published 0.1.1+${FIXED_DIGEST} and pushed chore(release): tend 0.1.1 to origin/t3/gardens. Tend 0.1.1+${FIXED_DIGEST} is in ${APPS}, and its daemon answers.`,
    );
    expect(
      commands(held.ran).filter((one) => one.startsWith("osascript")),
    ).toEqual([
      `osascript -e display notification "${held.said.at(-1)}" with title "Tend install"`,
    ]);
  });

  test("from a checkout beside the main one: what is published and the server's log stay in the main checkout, and the server runs the program of the checkout that published", async () => {
    const held = await benched();
    const main = "/main";
    held.bench.processes.scriptArgs(
      "git",
      ["rev-parse", "--path-format=absolute", "--git-common-dir"],
      { kind: "ends", output: ended(0, `${main}/.git\n`, "") },
    );
    await held.bench.files.writeAtomic(
      `${REPO}/packages/world/src/install.ts`,
      encoded('export const VERSION_PIN = "0.1.1"\n'),
    );
    expect(
      await driven(
        held.bench.clock,
        publish(
          held.world,
          CHANNEL,
          "0.1.1",
          "full",
          built(held.bench, "0.1.1"),
          (line) => held.said.push(line),
        ),
      ),
    ).toBe(true);
    expect(text(await held.bench.files.read(SERVER_AGENT))).toBe(
      serverDocument(
        [
          BUN,
          `${REPO}/${CHANNEL_MAIN}`,
          "serve",
          "--directory",
          `${main}/.cache/tend/updates`,
        ],
        `${main}/.cache/tend/local-updates.log`,
      ),
    );
    expect(
      manifestOf(
        await held.bench.files.read(`${main}/.cache/tend/updates/latest.json`),
      )!.version,
    ).toBe("0.1.1");
  });

  test("with Tend in Applications: builds, publishes and pokes the window, and never touches the daemon's agent", async () => {
    const held = await benched();
    await held.bench.files.writeAtomic(
      `${DEST}/Contents/Info.plist`,
      encoded(infoPlist(CONF, "0.1.0+aaaaaaaaaaaa")),
    );
    const poked: string[] = [];
    await held.bench.sockets.listen(POKE, async (arrived) => {
      poked.push(`${arrived.method} ${arrived.path}`);
      return {
        kind: "whole",
        status: 202,
        headers: [],
        body: new Uint8Array(),
      };
    });
    const ok = await driven(
      held.bench.clock,
      publish(
        held.world,
        CHANNEL,
        "0.1.1",
        "untested",
        built(held.bench, "0.1.1"),
        (line) => held.said.push(line),
      ),
    );
    expect(ok).toBe(true);
    expect(poked).toEqual(["POST /native/update-check"]);
    expect(
      manifestOf(await held.bench.files.read(`${UPDATES}/latest.json`))!.notes,
    ).toBe(`0.1.1+${FIXED_DIGEST} untested`);
    expect([
      [...held.loaded].filter((one) => one.endsWith("dev.tend.daemon")),
      (await held.bench.files.kind(launchAgentOf(HOME).plist)).kind,
      text(await held.bench.files.read(`${DEST}/Contents/Info.plist`)),
    ]).toEqual([[], "missing", infoPlist(CONF, "0.1.0+aaaaaaaaaaaa")]);
    expect(
      commands(held.ran).filter(
        (one) => one.startsWith("bun test") || one.startsWith("bun run"),
      ),
    ).toEqual([]);
    expect(held.said.at(-1)).toBe(
      `Published 0.1.1+${FIXED_DIGEST} and pushed chore(release): tend 0.1.1 to origin/t3/gardens. Tend is checking for it now.`,
    );
  });

  test("a commit the landing lane passed runs no test group again, and its notes say tested", async () => {
    const held = await benched();
    await held.bench.files.writeAtomic(
      `${REPO}/packages/world/src/install.ts`,
      encoded('export const VERSION_PIN = "0.1.1"\n'),
    );
    held.bench.processes.scriptArgs("git", ["diff", "--name-only"], {
      kind: "ends",
      output: ended(0, "", ""),
    });
    held.bench.processes.scriptArgs("git", ["ls-files", "--others"], {
      kind: "ends",
      output: ended(0, "", ""),
    });
    const groups = TEST_GROUPS.map((group) => group.name);
    await held.bench.files.writeAtomic(
      landedPath(REPO, HEAD),
      encoded(
        JSON.stringify({
          digest: "0123456789ab",
          commit: HEAD,
          at: "2026-12-09T12:00:00.000Z",
          untested: false,
          groups,
        }),
      ),
    );
    expect(
      await driven(
        held.bench.clock,
        publish(
          held.world,
          CHANNEL,
          "0.1.1",
          "changed",
          built(held.bench, "0.1.1"),
          (line) => held.said.push(line),
        ),
      ),
    ).toBe(true);
    expect(
      commands(held.ran).filter(
        (one) => one.startsWith("bun test") || one.startsWith("bun run"),
      ),
    ).toEqual([]);
    expect(held.said).toContain(
      `Tests: ${HEAD.slice(0, 12)} passed the whole suite at 2026-12-09T12:00:00.000Z, so no group runs again`,
    );
    expect(
      manifestOf(await held.bench.files.read(`${UPDATES}/latest.json`))!.notes,
    ).toBe(`0.1.1+${FIXED_DIGEST}`);
    expect(
      JSON.parse(
        text(await held.bench.files.read(receiptPath(REPO, FIXED_DIGEST))),
      ),
    ).toMatchObject({
      digest: FIXED_DIGEST,
      commit: HEAD,
      untested: false,
      groups,
    });
  });

  test("a build whose digest is not the one the tests ran on is never published", async () => {
    const held = await benched();
    const other = async (): Promise<Built> => ({
      kind: "built",
      build: BuildId.spelled("0.1.1+ffffffffffff"),
      app: `${REPO}/x/Tend.app`,
    });
    const ok = await driven(
      held.bench.clock,
      publish(held.world, CHANNEL, "0.1.1", "untested", other, (line) =>
        held.said.push(line),
      ),
    );
    expect(ok).toBe(false);
    expect(held.said.at(-1)).toBe(
      `0.1.1 was not published: The build carries ffffffffffff but the tests ran on ${FIXED_DIGEST}; the tree changed while install:local ran, so nothing was published. The commit chore(release): tend 0.1.1 stays local; bun run install:local tries it again.`,
    );
    expect(await held.bench.files.kind(`${UPDATES}/latest.json`)).toEqual({
      kind: "missing",
    });
  });

  test("a dirty build is never published", async () => {
    const held = await benched();
    const dirty = async (): Promise<Built> => ({
      kind: "built",
      build: BuildId.spelled(`0.1.1+${FIXED_DIGEST}-dirty`),
      app: `${REPO}/x/Tend.app`,
    });
    expect(
      await driven(
        held.bench.clock,
        publish(held.world, CHANNEL, "0.1.1", "untested", dirty, (line) =>
          held.said.push(line),
        ),
      ),
    ).toBe(false);
    expect(held.said.at(-1)).toContain("a dirty build is never published");
  });

  test("an artifact signed by another key is refused before anything is published", async () => {
    const held = await benched();
    await held.bench.files.writeAtomic(
      `${REPO}/native/shell/tauri.conf.json`,
      encoded(
        JSON.stringify({
          productName: CONF.name,
          identifier: CONF.identifier,
          plugins: { updater: { pubkey: testSigner().pubkey } },
        }),
      ),
    );
    expect(
      await driven(
        held.bench.clock,
        publish(
          held.world,
          CHANNEL,
          "0.1.1",
          "untested",
          built(held.bench, "0.1.1"),
          (line) => held.said.push(line),
        ),
      ),
    ).toBe(false);
    expect(held.said.at(-1)).toContain(
      "does not verify against the updater key committed in tauri.conf.json; TAURI_SIGNING_PRIVATE_KEY is another key",
    );
    expect(await held.bench.files.kind(UPDATES)).toEqual({ kind: "folder" });
    expect(await held.bench.files.list(UPDATES)).toEqual([]);
  });

  test("serve --uninstall stops the server and removes its agent", async () => {
    const held = await benched();
    held.loaded.add(`gui/${UID}/${LOCAL_UPDATES_LABEL}`);
    await held.bench.files.writeAtomic(SERVER_AGENT, encoded("<plist/>"));
    expect(
      await uninstallServer({
        world: held.world,
        launchctl: CHANNEL.tools.launchctl,
        uid: UID,
        home: HOME,
        env: CHANNEL.env,
      }),
    ).toBe(`Stopped serving local updates; removed ${SERVER_AGENT}`);
    expect([
      held.loaded.size,
      (await held.bench.files.kind(SERVER_AGENT)).kind,
    ]).toEqual([0, "missing"]);
  });

  test("takes --full or --untested, never both", () => {
    expect([
      testMode([]),
      testMode(["--full"]),
      testMode(["--untested"]),
    ]).toEqual(["changed", "full", "untested"]);
    expect(testMode(["--full", "--untested"])).toBe(
      "usage: bun run install:local [--full | --untested], or bun run install:local remove",
    );
  });
});

describe("the guards before anything changes (from tooling/release/local-channel.ts)", () => {
  const refusedWith = async (
    change: (held: Bench) => Promise<void> | void,
    channel: Channel,
  ): Promise<unknown> => {
    const held = await benched();
    await change(held);
    const started = await startInstall(held.world, channel, "changed");
    expect(
      commands(held.bench.processes.ran()).filter(
        (one) => one.startsWith("git commit") || one.startsWith("sh "),
      ),
    ).toEqual([]);
    return started;
  };

  test("each refuses in its old words", async () => {
    expect(
      await refusedWith(() => {}, {
        ...CHANNEL,
        machine: { ...CHANNEL.machine, arch: "x64" },
      }),
    ).toEqual({
      kind: "refused",
      why: "install:local publishes darwin-aarch64 only, and this is darwin-x64",
    });
    expect(
      await refusedWith(() => {}, { ...CHANNEL, bunVersion: "1.3.2" }),
    ).toEqual({
      kind: "refused",
      why: `${BUN} is bun 1.3.2, older than 1.5.0; put a newer bun first on PATH, e.g. PATH="/opt/homebrew/bin:$PATH"`,
    });
    expect(
      await refusedWith(
        (held) =>
          held.bench.files.symlink(
            "/elsewhere/node_modules",
            `${REPO}/node_modules`,
          ),
        CHANNEL,
      ),
    ).toEqual({
      kind: "refused",
      why: `${REPO}/node_modules is a link into another checkout, and bun install would change that checkout's dependencies; run bun install in ${REPO} first`,
    });
    expect(
      await refusedWith(
        (held) =>
          held.bench.processes.scriptArgs(
            "git",
            ["status", "--porcelain", "--untracked-files=no"],
            { kind: "ends", output: ended(0, " M apps/x.ts\n", "") },
          ),
        CHANNEL,
      ),
    ).toEqual({
      kind: "refused",
      why: `${REPO} has uncommitted changes to tracked files; commit or stash them first`,
    });
    expect(
      await refusedWith(
        (held) =>
          held.bench.processes.scriptArgs(
            "git",
            [
              "rev-parse",
              "--abbrev-ref",
              "--symbolic-full-name",
              "@{upstream}",
            ],
            {
              kind: "ends",
              output: ended(128, "", "fatal: no upstream configured"),
            },
          ),
        CHANNEL,
      ),
    ).toEqual({
      kind: "refused",
      why: "install:local publishes a branch that tracks one on origin, and t3/gardens tracks none; push it with git push -u origin t3/gardens first",
    });
    expect(
      await refusedWith(
        (held) =>
          held.bench.processes.scriptArgs("git", ["rev-list", "--count"], {
            kind: "ends",
            output: ended(0, "3\n", ""),
          }),
        CHANNEL,
      ),
    ).toEqual({
      kind: "refused",
      why: "t3/gardens is 3 commits behind origin/t3/gardens; pull first",
    });
  });

  test("with no key in the environment, the key and its password are read from ~/.tauri, and a missing one is named", async () => {
    const bare: Channel = { ...CHANNEL, env: [["PATH", "/usr/bin:/bin"]] };
    expect(await refusedWith(() => {}, bare)).toEqual({
      kind: "refused",
      why: `${HOME}/.tauri/tend.key is missing; install:local signs the update with it`,
    });
    const held = await benched();
    await held.bench.files.writeAtomic(
      `${HOME}/.tauri/tend.key`,
      encoded("the scratch key"),
    );
    await held.bench.files.writeAtomic(
      `${HOME}/.tauri/tend.key.password`,
      encoded("the scratch password\n"),
    );
    expect((await startInstall(held.world, bare, "changed")).kind).toBe(
      "started",
    );
    const detached = held.bench.processes
      .ran()
      .find((cmd) => cmd.program === "/bin/sh")!;
    expect(detached.env.filter(([name]) => name.startsWith("TAURI_"))).toEqual([
      ["TAURI_SIGNING_PRIVATE_KEY", "the scratch key"],
      ["TAURI_SIGNING_PRIVATE_KEY_PASSWORD", "the scratch password"],
    ]);
  });
});

describe("bun run test:landed: the landing lane's receipt for its commit", () => {
  const MAIN = "/main";
  const landedWith = async (
    change: (held: Bench) => void,
  ): Promise<{ readonly held: Bench; readonly ok: boolean }> => {
    const held = await benched();
    held.bench.processes.scriptArgs("git", ["status", "--porcelain"], {
      kind: "ends",
      output: ended(0, "", ""),
    });
    held.bench.processes.scriptArgs(
      "git",
      ["rev-parse", "--path-format=absolute", "--git-common-dir"],
      { kind: "ends", output: ended(0, `${MAIN}/.git\n`, "") },
    );
    change(held);
    return {
      held,
      ok: await recordLanded(held.world, CHANNEL, (line) =>
        held.said.push(line),
      ),
    };
  };

  test("a green check-types, check-deps, check-words and whole suite on a clean commit leaves a receipt in the main checkout", async () => {
    const { held, ok } = await landedWith(() => {});
    expect(ok).toBe(true);
    expect(
      commands(held.ran).filter((one) => one.startsWith("bun run")),
    ).toEqual([
      "bun run check-types",
      "bun run check-deps",
      "bun run check-words",
      "bun run test",
    ]);
    expect(
      JSON.parse(text(await held.bench.files.read(landedPath(MAIN, HEAD)))),
    ).toEqual({
      digest: FIXED_DIGEST,
      commit: HEAD,
      at: new Date(FAKE_START).toISOString(),
      untested: false,
      groups: TEST_GROUPS.map((group) => group.name),
    });
  });

  test("a tree with changes, or a suite that fails, leaves no receipt", async () => {
    const dirty = await landedWith((held) =>
      held.bench.processes.scriptArgs("git", ["status", "--porcelain"], {
        kind: "ends",
        output: ended(0, "?? scratch.md\n", ""),
      }),
    );
    expect([dirty.ok, dirty.held.said.at(-1)]).toEqual([
      false,
      `No receipt was written: ${REPO} has changes or untracked files, and a receipt names a commit; commit them or move them out first`,
    ]);
    expect(
      commands(dirty.held.ran).filter((one) => one.startsWith("bun run")),
    ).toEqual([]);
    const red = await landedWith((held) => {
      const run = held.world.processes.run;
      held.world.processes.run = async (cmd, signal) =>
        cmd.program === BUN && cmd.args.join(" ") === "run test"
          ? ended(1, "", "1 fail")
          : run(cmd, signal);
    });
    expect([red.ok, red.held.said.at(-1)]).toEqual([
      false,
      "No receipt was written: bun run test failed: 1 fail",
    ]);
    for (const one of [dirty, red])
      expect(await one.held.bench.files.kind(landedPath(MAIN, HEAD))).toEqual({
        kind: "missing",
      });
  });
});

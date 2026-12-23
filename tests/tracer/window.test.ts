import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtemp, readFile, realpath, rm } from "node:fs/promises";
import { userInfo } from "node:os";
import { resolve } from "node:path";

import {
  appBundleName,
  BUILD_FILE,
  packApp,
  PLACE,
  SHIPS,
  startWindowBuild,
  type AppPacked,
} from "../../apps/pack/src/app";
import { built, hostTarget, planOf, PROGRAM } from "../../apps/pack/src/index";
import { lines } from "../../packages/programs/src/lines";
import {
  daemonPlace,
  installForHome,
  installUnder,
  launchAgentOf,
} from "../../packages/world/src/install";
import { realWorld } from "../../packages/world/src/real";
import { DAEMON_ENV } from "./daemon";

const HOST = hostTarget(process.platform, process.arch)!;
const IS_MAC = HOST.folder === "macos-arm64";

const REPO = resolve(import.meta.dir, "../..");
const PROBE = `${REPO}/.cache/cargo/debug/examples/door`;
const READS = 400;

type Ran = { readonly code: number; readonly out: readonly string[] };

let root = "";
let app = "";
let packed: AppPacked | null = null;
const daemons: ReturnType<typeof Bun.spawn>[] = [];

const processesIn = (folder: string): readonly string[] =>
  Bun.spawnSync(["ps", "-axo", "pid=,command="])
    .stdout.toString()
    .split("\n")
    .filter((line) => line.includes(folder) && !line.includes("ps -axo"));

const settled = async (folder: string): Promise<readonly string[]> => {
  for (
    let reads = 0;
    reads < READS && processesIn(folder).length > 0;
    reads += 1
  )
    await Bun.sleep(25);
  return processesIn(folder);
};

const started = async (
  under: string,
): Promise<ReturnType<typeof Bun.spawn>> => {
  const layout = IS_MAC
    ? {
        daemon: `${app}/Contents/MacOS/${PROGRAM}`,
        code: `${app}/Contents/Resources/code`,
        ships: `${app}/Contents/Resources/${SHIPS}`,
      }
    : {
        daemon: `${app}/bin/${PROGRAM}`,
        code: `${app}/share/tend/code`,
        ships: `${app}/share/tend/${SHIPS}`,
      };
  const daemon = Bun.spawn(
    [
      layout.daemon,
      "--under",
      under,
      "--code",
      layout.code,
      "--ships",
      layout.ships,
    ],
    {
      cwd: root,
      env: DAEMON_ENV,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "inherit",
    },
  );
  daemons.push(daemon);
  const first = await lines(daemon.stdout as ReadableStream<Uint8Array>).next();
  if (first.done || !first.value.includes(installUnder(under).socket))
    throw new Error(
      `the packed daemon did not say it listens: ${first.done ? "it ended" : first.value}`,
    );
  return daemon;
};

const stopped = async (
  daemon: ReturnType<typeof Bun.spawn>,
): Promise<number> => {
  daemon.kill("SIGTERM");
  return daemon.exited;
};

const placePath = (): string =>
  IS_MAC ? `${app}/Contents/Resources/${PLACE}` : `${app}/share/tend/${PLACE}`;

const probe = (
  under: string,
  args: readonly string[],
): ReturnType<typeof Bun.spawn> =>
  Bun.spawn([PROBE, placePath(), under, ...args], {
    cwd: root,
    env: { PATH: process.env.PATH ?? "/usr/bin:/bin" },
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });

const probed = async (under: string, args: readonly string[]): Promise<Ran> => {
  const child = probe(under, args);
  const [out, code] = await Promise.all([
    new Response(child.stdout as ReadableStream<Uint8Array>).text(),
    child.exited,
  ]);
  return { code, out: out.trim().split("\n") };
};

const spawned = async (
  cmd: readonly string[],
  env: Readonly<Record<string, string | undefined>>,
): Promise<{ readonly exitCode: number; readonly stderr: string }> => {
  const child = Bun.spawn([...cmd], {
    cwd: REPO,
    env,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stderr, exitCode] = await Promise.all([
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { exitCode, stderr };
};

beforeAll(async () => {
  root = await realpath(await mkdtemp("/tmp/tgw-"));
  const world = realWorld();
  const needed = IS_MAC ? ["macos-arm64", "linux-x64"] : [HOST.folder];
  const cargo = Bun.which("cargo");
  const [nativeBuilt, packedDaemon] = await Promise.all([
    spawned([process.execPath, "run", "build:page"], {
      ...DAEMON_ENV,
      NODE_ENV: "production",
    }).then(async (page) => {
      if (page.exitCode !== 0)
        throw new Error(`the page did not build: ${page.stderr}`);
      const example = await spawned(
        [
          "cargo",
          "build",
          "--locked",
          "--example",
          "door",
          "--manifest-path",
          `${REPO}/native/shell/Cargo.toml`,
          "--target-dir",
          `${REPO}/.cache/cargo`,
        ],
        process.env,
      );
      if (example.exitCode !== 0)
        throw new Error(`the bridge's probe did not build: ${example.stderr}`);
      return startWindowBuild(world, REPO, cargo, { kind: "local" });
    }),
    (async () => {
      const planned = await planOf(world, {
        repo: REPO,
        out: `${root}/out`,
        bun: process.execPath,
        dirty: true,
        named: "by-source",
      });
      if (planned.kind === "refused") throw new Error(planned.why);
      return built(world, {
        ...planned.plan,
        compiles: planned.plan.compiles.filter((one) =>
          needed.includes(one.folder),
        ),
      });
    })(),
  ]);
  if (packedDaemon.kind === "refused") throw new Error(packedDaemon.why);
  packed = await packApp(world, packedDaemon, {
    repo: REPO,
    target: HOST.folder,
    cargo,
    codesign: "/usr/bin/codesign",
    windowBuilt: nativeBuilt,
  });
  if (packed.kind === "refused") throw new Error(packed.why);
  app = packed.app;
}, 600_000);

afterAll(async () => {
  for (const daemon of daemons) daemon.kill("SIGKILL");
  await Promise.all(daemons.map((daemon) => daemon.exited));
  await rm(root, { recursive: true, force: true });
});

describe("the packed app's daemon, reached by the shell's bridge with no window", () => {
  test("the app is the packed build's, carries its place file, and verifies on macOS", async () => {
    expect(
      app.endsWith(
        `/${appBundleName({ name: "Tend", identifier: "dev.tend.window" }, HOST.folder)}`,
      ),
    ).toBe(true);
    if (IS_MAC) {
      const verified = Bun.spawnSync(
        ["/usr/bin/codesign", "--verify", "--deep", "--strict", app],
        { stdout: "pipe", stderr: "pipe" },
      );
      expect([verified.exitCode, verified.stderr.toString()]).toEqual([0, ""]);
    } else {
      const meta = JSON.parse(
        await readFile(`${app}/share/tend/${BUILD_FILE}`, "utf8"),
      ) as { readonly identifier: string; readonly build: string };
      expect([meta.identifier, meta.build.length > 0]).toEqual([
        "dev.tend.window",
        true,
      ]);
    }
    expect(JSON.parse(await readFile(placePath(), "utf8"))).toEqual(
      daemonPlace(IS_MAC ? "macos" : "other"),
    );
  });

  test("a call and the data stream go through the bridge; the stream ends when the daemon stops, a stopped daemon is unreachable, and the stream is read again once it is started again", async () => {
    const under = `${root}/u`;
    const first = await started(under);
    const called = await probed(under, ["call", "tendies.list", "{}"]);
    expect(called).toEqual({
      code: 0,
      out: [JSON.stringify({ kind: "answered", status: 200, body: "[]" })],
    });
    expect(await probed(under, ["call", "../health", "{}"])).toEqual({
      code: 0,
      out: [
        JSON.stringify({
          kind: "refused",
          why: '"../health" is not the name of a procedure: words of letters, digits, - and _, joined by single dots, so nothing was sent to the daemon',
        }),
      ],
    });
    const following = probe(under, ["stream", "data", "0"]);
    const heard = lines(following.stdout as ReadableStream<Uint8Array>);
    const firstLine = await heard.next();
    expect(firstLine.done ? "" : firstLine.value).toMatch(/^line \d+$/);
    expect(await stopped(first)).toBe(0);
    const rest: string[] = [];
    for await (const line of heard) rest.push(line);
    expect([rest.at(-1), await following.exited]).toEqual([
      `ended ${JSON.stringify({ kind: "closed" })}`,
      0,
    ]);
    expect(await probed(under, ["call", "tendies.list", "{}"])).toEqual({
      code: 0,
      out: [JSON.stringify({ kind: "unreachable" })],
    });
    expect(await probed(under, ["stream", "data", "1"])).toEqual({
      code: 0,
      out: [`ended ${JSON.stringify({ kind: "unreachable" })}`],
    });
    const second = await started(under);
    const again = await probed(under, ["stream", "data", "1"]);
    expect(again.code).toBe(0);
    expect(again.out[0]).toMatch(/^line \d+$/);
    expect(again.out[1]).toBe(`ended ${JSON.stringify({ kind: "stopped" })}`);
    expect((await probed(under, ["call", "tendies.list", "{}"])).out).toEqual([
      JSON.stringify({ kind: "answered", status: 200, body: "[]" }),
    ]);
    expect(await stopped(second)).toBe(0);
    expect(await settled(root)).toEqual([]);
  }, 120_000);
});

// A first open uses the person's own home folder and launch agent.
const CLEAN_MAC =
  IS_MAC && process.env["RUNNER_ENVIRONMENT"] === "github-hosted";

test.if(CLEAN_MAC)(
  "on a Mac that never ran Tend, opening the app starts the daemon packed in it",
  async () => {
    const { homedir, uid } = userInfo();
    const placed = installForHome(homedir, "macos");
    if (placed.kind === "refused") throw new Error(placed.why);
    const { socket } = placed.install;
    const agent = launchAgentOf(homedir);
    expect(await Bun.file(agent.plist).exists()).toBe(false);
    const window = Bun.spawn([`${app}/Contents/MacOS/tend-window`], {
      env: { ...process.env, HOME: homedir },
      stdin: "ignore",
      stdout: "inherit",
      stderr: "inherit",
    });
    try {
      let build: unknown = null;
      for (let reads = 0; reads < READS && build === null; reads += 1) {
        build = await fetch("http://tend.local/v1/health", { unix: socket })
          .then(async (answer) => (await answer.json()) as { build: string })
          .then((health) => health.build)
          .catch(() => null);
        if (build === null) await Bun.sleep(100);
      }
      const plist = await readFile(`${app}/Contents/Info.plist`, "utf8");
      expect(typeof build === "string" && plist.includes(build)).toBe(true);
      expect(await readFile(agent.plist, "utf8")).toContain(
        `<string>${app}/Contents/MacOS/${PROGRAM}</string>`,
      );
    } finally {
      window.kill("SIGKILL");
      await window.exited;
      Bun.spawnSync(["launchctl", "bootout", `gui/${uid}/${agent.label}`]);
      await rm(agent.plist, { force: true });
    }
  },
  90_000,
);

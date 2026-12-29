import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  cp,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  unlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import {
  hostTarget,
  builtRelease,
  planOf,
  RUNTIME,
  PROGRAM,
  type Packed,
} from "../../apps/pack/src/index";
import { installDaemon } from "../../apps/pack/src/app";
import { lines } from "../../packages/programs/src/lines";
import {
  startedBy,
  type Answer,
  type RoleInfo,
  type TendyLine,
  type TranscriptPage,
  type TranscriptRow,
} from "../../packages/protocol/src/index";
import { installUnder } from "../../packages/world/src/install";
import { realWorld } from "../../packages/world/src/real";
import {
  programmed,
  sender,
  standingIn,
  type Sent,
  waiting,
  type Waiting,
} from "./daemon";
import { checkReload } from "./check-reload";
import { freePort, relayRun, type RelayRun } from "./relay-run";

const REPO = resolve(import.meta.dir, "../..");
const STAND_IN = resolve(import.meta.dir, "stand-in.ts");
const PATH =
  process.env.PATH ??
  "/usr/bin:/bin:/usr/sbin:/sbin:/opt/homebrew/bin:/usr/local/bin";
const HOST = hostTarget(process.platform, process.arch)!;
const elfMachine = (bytes: Uint8Array): number =>
  bytes.length >= 20 &&
  bytes[0] === 0x7f &&
  bytes[1] === 0x45 &&
  bytes[2] === 0x4c &&
  bytes[3] === 0x46
    ? bytes[18]! | (bytes[19]! << 8)
    : 0;
const READS = 400;
const HEARD = "the isolate called tendy.listeners";

type Seen = {
  readonly packed: Packed;
  readonly work: string;
  readonly entries: readonly string[];
  readonly built: readonly string[];
  readonly builtOnStart: boolean;
  readonly roles: readonly string[];
  readonly said: string;
  readonly mcp: string;
  readonly hook: string;
  readonly listening: Sent;
  readonly letters: readonly string[];
  readonly exit: number;
  readonly left: readonly string[];
  readonly linux: {
    readonly bytes: number;
    readonly sha256: string;
    readonly machine: number;
  };
  readonly linuxArm64: {
    readonly bytes: number;
    readonly sha256: string;
    readonly machine: number;
  };
  readonly relayHere: unknown;
  readonly relay: RelayRun;
  readonly relayPort: number;
};

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

const appeared = (waits: Waiting, path: string): Promise<boolean> =>
  waits.until(
    path,
    () => exists(path),
    (there) => there,
  );

const sha256Of = (bytes: Uint8Array): string =>
  new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

const processesIn = (folder: string): readonly string[] =>
  Bun.spawnSync(["ps", "-axo", "pid=,command="])
    .stdout.toString()
    .split("\n")
    .filter((line) => line.includes(folder) && !line.includes("ps -axo"));

const settledProcesses = async (folder: string): Promise<readonly string[]> => {
  for (
    let reads = 0;
    reads < READS && processesIn(folder).length > 0;
    reads += 1
  )
    await Bun.sleep(25);
  return processesIn(folder);
};

const git = async (args: readonly string[], cwd: string): Promise<void> => {
  const env = {
    PATH,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "Bench",
    GIT_AUTHOR_EMAIL: "bench@example.invalid",
    GIT_COMMITTER_NAME: "Bench",
    GIT_COMMITTER_EMAIL: "bench@example.invalid",
  };
  const child = Bun.spawn(["git", "-c", "core.hooksPath=/dev/null", ...args], {
    cwd,
    env,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "pipe",
  });
  const [err, code] = await Promise.all([
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (code !== 0) throw new Error(`git ${args.join(" ")} failed: ${err}`);
};

const madeRemote = async (root: string): Promise<string> => {
  const bare = `${root}/remote.git`;
  await git(
    ["init", "--quiet", "--bare", "--initial-branch=main", "--", bare],
    root,
  );
  await git(
    ["init", "--quiet", "--initial-branch=main", "--", `${root}/seed`],
    root,
  );
  await git(
    ["commit", "--quiet", "--allow-empty", "-m", "first"],
    `${root}/seed`,
  );
  await git(["push", "--quiet", bare, "main"], `${root}/seed`);
  return `file://${bare}`;
};

const entriesOf = async (code: string): Promise<readonly string[]> => {
  const found: string[] = [];
  for (const folder of ["roles", "toolkits"]) {
    for (const name of (await readdir(`${code}/${folder}`)).sort()) {
      if (name.endsWith(".ts") && !name.endsWith(".test.ts"))
        found.push(`${folder}/${name.slice(0, -3)}`);
      if (await exists(`${code}/${folder}/${name}/index.ts`))
        found.push(`${folder}/${name}/index`);
    }
  }
  return found.sort();
};

const builtOf = async (builds: string): Promise<readonly string[]> =>
  (await readdir(builds, { recursive: true, withFileTypes: true }))
    .filter((one) => one.isFile())
    .map(
      (one) =>
        `${one.parentPath.slice(builds.length + 1).replace(/^[^/]+\//, "")}/${one.name.replace(/-[a-z0-9]+\.js$/, "")}`,
    )
    .sort();

const placed = async (root: string, packed: Packed): Promise<string> => {
  if (packed.kind === "refused") throw new Error(packed.why);
  if (packed.failed.length)
    throw new Error(
      packed.failed.map(({ folder, why }) => `${folder}: ${why}`).join("\n"),
    );
  const work = `${root}/work`;
  await mkdir(work, { recursive: true });
  await installDaemon(
    realWorld().files,
    packed.at,
    work,
    HOST.folder,
    "release",
  );
  await cp(`${packed.at}/code`, `${work}/code`, { recursive: true });
  const bundled = await Bun.build({
    entrypoints: [STAND_IN],
    target: "bun",
    outdir: work,
    naming: "stand-in.js",
  });
  if (!bundled.success) throw new Error(bundled.logs.map(String).join("; "));
  await writeFile(
    `${work}/program`,
    `#!/bin/sh\nprintf '%s' "$TEND_TENDY_TOKEN" > token.writing\nmv token.writing token\nprintf '%s\\n' "$@" > args\nexec "${process.execPath}" "${work}/stand-in.js" "$@"\n`,
  );
  await chmod(`${work}/program`, 0o755);
  return realpath(work);
};

const lastWords = (rows: readonly TranscriptRow[]): string => {
  const said = rows.filter((row) => row.kind === "agent").at(-1);
  return said?.kind === "agent" ? said.words : "";
};

const ran = async (root: string): Promise<Seen> => {
  const world = realWorld();
  const planned = await planOf(world, {
    repo: REPO,
    out: `${root}/out`,
    bun: process.execPath,
    dirty: true,
    named: "by-source",
  });
  if (planned.kind === "refused") throw new Error(planned.why);
  const packed = await builtRelease(world, planned.plan);
  const work = await placed(root, packed);
  const home = `${root}/home`;
  await mkdir(home);
  const under = `${root}/u`;
  const socket = installUnder(under).socket;
  const daemon = Bun.spawn(
    [`${work}/${PROGRAM}`, "--under", under, "--code", `${work}/code`],
    {
      cwd: work,
      env: { PATH, HOME: home, TMPDIR: tmpdir() },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "inherit",
    },
  );
  try {
    const first = await lines(daemon.stdout).next();
    if (first.done || !first.value.includes(socket))
      throw new Error(
        `the compiled daemon did not say it listens on ${socket}: ${first.value ?? "it ended"}`,
      );
    const send = sender(socket);
    const app = await readFile(`${under}/credentials/app`, "utf8");
    await programmed(socket, app, standingIn(`${work}/program`, ["local"]));
    const waits = await waiting(socket, app, AbortSignal.timeout(100_000));
    const rpc = (
      procedure: string,
      credential: string,
      input: unknown,
    ): Promise<Sent> => send("POST", `/v1/rpc/${procedure}`, credential, input);
    const gardener = (
      (await rpc("tendies.list", app, {})).body as readonly TendyLine[]
    ).find((tendy) => tendy.parent === null)!;
    const rowsOf = async (tendy: string): Promise<readonly TranscriptRow[]> =>
      (
        (await rpc("tendies.transcript", app, { tendy, at: null }))
          .body as TranscriptPage
      ).rows
        .map((one) => one.row)
        .filter((row) => row.kind !== "turn");
    const agentRows = async (): Promise<number> =>
      (await rowsOf(gardener.id)).filter((row) => row.kind === "agent").length;
    const before = await agentRows();
    await rpc("tendies.say", app, {
      tendy: gardener.id,
      words: "run `touch hooked`",
      id: "say-123",
      goes: "now",
      files: [],
      pointed: [],
    });
    const said = lastWords(
      await waits.until(
        "the Gardener's answer",
        () => rowsOf(gardener.id),
        (seen) => seen.filter((row) => row.kind === "agent").length !== before,
      ),
    );
    const args = (
      await readFile(`${under}/worktrees/${gardener.id}/args`, "utf8")
    ).split("\n");
    const roles = (
      (await rpc("roles.list", app, {})).body as readonly RoleInfo[]
    ).map((role) => role.id);

    await rpc("settings.write", app, {
      tendy: gardener.id,
      id: "gate.safety",
      path: [],
      value: "yolo",
      typed: "let every call through",
    });
    await rpc("settings.write", app, {
      tendy: gardener.id,
      id: "automations",
      path: [],
      value: "on",
    });
    await rpc("settings.write", app, {
      tendy: gardener.id,
      id: "repository",
      path: [],
      value: await madeRemote(root),
    });
    const builder = startedBy(
      (
        await rpc("tendies.start", app, {
          name: null,
          role: "builder",
          parent: gardener.id,
          brief: "add the missing test on the shelf",
          machine: "local",
          route: null,
          works: { kind: "garden" },
          once: null,
          reads: { kind: "tip" },
          tells: "nobody",
          reach: "all",
        })
      ).body as Answer,
    );
    if (
      builder === null ||
      !(await appeared(waits, `${under}/worktrees/${builder}/token`))
    )
      throw new Error("the Builder was not launched");
    const token = await readFile(`${under}/worktrees/${builder}/token`, "utf8");
    const listener = {
      id: "isolated",
      every: 1_000,
      when: `async (tend) => ((await tend.call("tendy.listeners", {})).kind === "done" ? ${JSON.stringify(HEARD)} : null)`,
      then: "async (tend, seen) => tend.mail(tend.caller.who.tendy, seen)",
    };
    const listening = await rpc("tools.call", token, {
      call: "tendy.listen",
      input: listener,
    });
    const letters = async (): Promise<readonly string[]> =>
      (await rowsOf(builder)).flatMap((row) =>
        row.kind === "mail" && row.words.includes(HEARD) ? [row.words] : [],
      );
    const heard = await waits.until(
      "the isolate's letter",
      letters,
      (seen) => seen.length > 0,
    );

    const relayHere = (
      (await rpc("phone.state", app, { machine: "local" })).body as {
        readonly relayHere: unknown;
      }
    ).relayHere;
    const builtOnStart =
      (await exists(`${under}/builds`)) &&
      (await builtOf(`${under}/builds`)).length > 0;
    await checkReload(`${work}/code`, async () => {
      const result = await rpc("roles.words", app, { role: "builder" });
      return (result.body as { tools: string[] }).tools;
    });
    const built = await builtOf(`${under}/builds`);
    // Symlinks are outside the packaged digest. A new one must still fall
    // back to the disk loader, which preserves its public entry name.
    const target = `${work}/extra-role.ts`;
    const link = `${work}/code/roles/extra.ts`;
    const source = await readFile(
      `${work}/code/roles/safety-reviewer/index.ts`,
      "utf8",
    );
    const names = async () =>
      ((await rpc("roles.list", app, {})).body as RoleInfo[]).map((role) =>
        String(role.id),
      );
    const linkedSource =
      'import { id } from "./helpers/id";\n' +
      source.replace('"safety-reviewer"', "id");
    const sibling = async (folder: string, id: string) => {
      await mkdir(folder + "/helpers", { recursive: true });
      await writeFile(folder + "/helpers/id.ts", `export const id = "${id}";`);
    };
    await sibling(work, "extra");
    await sibling(work + "/code/roles", "decoy");
    await writeFile(target, linkedSource);
    await symlink(target, link);
    await waits.until("the newly linked role", names, (ids) =>
      ids.includes("extra"),
    );
    await sibling(work, "changed-extra");
    await waits.until(
      "a change to the external dependency",
      names,
      (ids) => ids.includes("changed-extra") && !ids.includes("extra"),
    );
    const other = work + "/other";
    await sibling(other, "retargeted-extra");
    await writeFile(other + "/alias.ts", linkedSource);
    await unlink(link);
    await symlink(other + "/alias.ts", link);
    await waits.until(
      "a link to identical source with different imports",
      names,
      (ids) =>
        ids.includes("retargeted-extra") && !ids.includes("changed-extra"),
    );
    await unlink(link);
    await waits.until(
      "removing the role link",
      names,
      (ids) => !ids.includes("retargeted-extra") && ids.includes("builder"),
    );
    const relayPort = freePort();
    const relay = await relayRun(
      `${work}/${RUNTIME}`,
      `${work}/code`,
      relayPort,
    );

    daemon.kill("SIGTERM");
    const exit = await daemon.exited;
    const linux =
      packed.kind === "packed"
        ? await readFile(`${packed.at}/linux-x64/${PROGRAM}`)
        : new Uint8Array();
    const linuxArm64 =
      packed.kind === "packed"
        ? await readFile(`${packed.at}/linux-arm64/${PROGRAM}`)
        : new Uint8Array();
    return {
      packed,
      work,
      entries: await entriesOf(`${work}/code`),
      builtOnStart,
      built,
      roles,
      said,
      mcp: args[args.indexOf("--mcp-config") + 1] ?? "",
      hook: args[args.indexOf("--settings") + 1] ?? "",
      listening,
      letters: heard,
      exit,
      left: await settledProcesses(root),
      linux: {
        bytes: linux.length,
        sha256: sha256Of(linux),
        machine: elfMachine(linux),
      },
      linuxArm64: {
        bytes: linuxArm64.length,
        sha256: sha256Of(linuxArm64),
        machine: elfMachine(linuxArm64),
      },
      relayHere,
      relay,
      relayPort,
    };
  } finally {
    daemon.kill("SIGKILL");
  }
};

describe("the tracer: the native package runs the daemon, helper, isolated child and relay away from the checkout", () => {
  let root = "";
  let seen: Seen;

  beforeAll(async () => {
    root = await mkdtemp(`${tmpdir()}/tend-compiled-`);
    seen = await ran(root);
  }, 240_000);

  afterAll(async () => {
    await rm(root, { recursive: true, force: true });
  });

  test("the build names itself -dirty, built both files, and its manifest lists the code folder with no test in it but the carried examples' own", () => {
    const packed = seen.packed;
    expect(
      packed.kind === "packed"
        ? [packed.failed, packed.manifest.build.endsWith("-dirty")]
        : packed,
    ).toEqual([[], true]);
    const paths =
      packed.kind === "packed"
        ? packed.manifest.files.map((one) => one.path)
        : [];
    expect([
      paths.includes(`macos-arm64/${PROGRAM}`),
      paths.includes(`linux-x64/${PROGRAM}`),
      paths.includes(`linux-arm64/${PROGRAM}`),
      paths.some(
        (path) =>
          path.endsWith(".test.ts") && !path.startsWith("code/tests/own/"),
      ),
      paths.includes("code/roles/builder/index.ts"),
      paths.includes("code/tests/own/toolkits/notes/index.test.ts"),
    ]).toEqual([true, true, true, false, true, true]);
  });

  test("it loads native defaults, then rebuilds the live role and toolkit after edits", () => {
    expect(seen.builtOnStart).toBe(false);
    expect(seen.built).toEqual(seen.entries);
    expect(seen.roles).toEqual([
      "agent",
      "builder",
      "fixer",
      "gardener",
      "reader",
      "reviewer",
      "safety-reviewer",
      "settings-keeper",
    ]);
  });

  test("the program's MCP server and its hook are the compiled file with the helper's mode word, and through them a command goes to the reviewer, who answers over MCP", () => {
    const servers = Object.values(
      (
        JSON.parse(seen.mcp) as {
          readonly mcpServers: Readonly<Record<string, unknown>>;
        }
      ).mcpServers,
    );
    expect(servers).toEqual([
      expect.objectContaining({
        args: expect.arrayContaining([
          `${seen.work}/${PROGRAM}`,
          "helper",
          "mcp",
          "--socket",
        ]),
      }),
    ]);
    expect(seen.hook).toContain(JSON.stringify(`${seen.work}/${PROGRAM}`));
    expect(seen.hook).toContain('"helper","hook"');
    expect(seen.said).toContain(
      "the stand-in reviewer refuses a call that does not say review-allows",
    );
  });

  test("a listener's code runs in the isolated child the compiled file starts, calls a tool from there, and its letter reaches the Builder", () => {
    expect(seen.listening).toMatchObject({
      status: 200,
      body: { kind: "done" },
    });
    expect(seen.letters.length >= 1).toBe(true);
  });

  test("the native relay starts on demand, answers its health check and stops when turned off", () => {
    expect([
      seen.relayHere,
      seen.relay.shown,
      seen.relay.health,
      seen.relay.stopped,
      seen.relay.after,
    ]).toEqual([
      { kind: "off" },
      { kind: "listening", url: `http://127.0.0.1:${seen.relayPort}` },
      '{"relay":"tend","routes":0}',
      { kind: "off" },
      "no answer",
    ]);
  });

  test("it stops on SIGTERM with nothing of it left running", () => {
    expect([seen.exit, seen.left]).toEqual([0, []]);
  });

  test("the Linux files are x86-64 and aarch64 ELFs, and their manifest lines name their sizes and sha256s", () => {
    const x64 =
      seen.packed.kind === "packed"
        ? seen.packed.manifest.files.find(
            (one) => one.path === `linux-x64/${PROGRAM}`,
          )
        : null;
    const arm64 =
      seen.packed.kind === "packed"
        ? seen.packed.manifest.files.find(
            (one) => one.path === `linux-arm64/${PROGRAM}`,
          )
        : null;
    expect(x64).toEqual({
      path: `linux-x64/${PROGRAM}`,
      bytes: seen.linux.bytes,
      sha256: seen.linux.sha256,
    });
    expect(arm64).toEqual({
      path: `linux-arm64/${PROGRAM}`,
      bytes: seen.linuxArm64.bytes,
      sha256: seen.linuxArm64.sha256,
    });
    expect([seen.linux.machine, seen.linuxArm64.machine]).toEqual([0x3e, 0xb7]);
  });
});

import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { resolve } from "node:path";

import {
  archiveName,
  built,
  hostTarget,
  planOf,
  PROGRAM as TEND,
  type Packed,
  type Plan,
} from "../../apps/pack/src/index";
import { standInSsh } from "../../packages/pipe/src/stand-in-ssh";
import { lines } from "../../packages/programs/src/lines";
import {
  BuildId,
  startedBy,
  type Answer,
  type MachineLink,
  type TendyLine,
  type TranscriptPage,
  type TranscriptRow,
} from "../../packages/protocol/src/index";
import {
  installForHome,
  installUnder,
  programPlace,
} from "../../packages/world/src/install";
import { realWorld } from "../../packages/world/src/real";
import {
  PROGRAM,
  programmed,
  sender,
  standingIn,
  waiting,
  type Waiting,
} from "./daemon";

const REPO = resolve(import.meta.dir, "../..");
const ALIAS = "devbox-host";
const LOOK_MS = 50;
const WAIT_MS = 60_000;
const SYSTEM = hostTarget(process.platform, process.arch)!.folder;
const PS = Bun.which("ps") ?? "/bin/ps";
const SYS_PATH = process.env.PATH ?? "/usr/bin:/bin:/usr/sbin:/sbin";

type Seen = {
  readonly pid: number;
  readonly pgid: number;
  readonly command: string;
};

type Home = {
  readonly daemon: Bun.Subprocess<"ignore", "pipe", "inherit">;
  readonly waits: Waiting;
  send(procedure: string, input: unknown): Promise<unknown>;
};

let root = "";
let farHome = "";
let first: Packed = { kind: "refused", why: "not built" };
let again: Packed = { kind: "refused", why: "not built" };
let other: Packed = { kind: "refused", why: "not built" };
let home: Home | null = null;

const processes = (): readonly Seen[] =>
  Bun.spawnSync([PS, "-ax", "-o", "pid=,pgid=,command="])
    .stdout.toString()
    .split("\n")
    .flatMap((line) => {
      const found = /^\s*(\d+)\s+(\d+)\s+(.*)$/.exec(line);
      return found === null
        ? []
        : [
            {
              pid: Number(found[1]),
              pgid: Number(found[2]),
              command: found[3] ?? "",
            },
          ];
    });

const ours = (): readonly Seen[] =>
  processes().filter((one) => root !== "" && one.command.includes(root));

const farDaemons = (): readonly Seen[] =>
  ours().filter(
    (one) =>
      one.command.includes("--machine devbox") &&
      !one.command.includes(" helper "),
  );

const until = async <T>(
  look: () => Promise<T> | T,
  holds: (seen: T) => boolean,
  waitMs: number,
): Promise<T> => {
  const ends = Date.now() + waitMs;
  let seen = await look();
  while (!holds(seen) && Date.now() < ends) {
    await Bun.sleep(LOOK_MS);
    seen = await look();
  }
  return seen;
};

const exists = (path: string): Promise<boolean> =>
  stat(path).then(
    () => true,
    () => false,
  );

const packedOf = (
  packed: Packed,
): Extract<Packed, { readonly kind: "packed" }> => {
  if (packed.kind === "refused") throw new Error(packed.why);
  return packed;
};

const macOnly = (plan: Plan, out: string, build: BuildId): Plan => {
  const at = `${out}/${build}`;
  const compile = plan.compiles.find((one) => one.folder === SYSTEM)!;
  const forBuild = (arg: string) =>
    arg.startsWith("TEND_BUILT_AS=")
      ? `TEND_BUILT_AS=${JSON.stringify(build)}`
      : arg.replace(plan.at, at);
  return {
    build,
    commit: plan.commit,
    at,
    native: { ...plan.native, args: plan.native.args.map(forBuild) },
    compiles: [
      {
        folder: SYSTEM,
        command: {
          ...compile.command,
          args: compile.command.args.map(forBuild),
        },
      },
    ],
    copies: plan.copies.map((copy) => ({
      from: copy.from,
      to: copy.to.replace(plan.at, at),
    })),
  };
};

const startHome = async (
  packed: Extract<Packed, { readonly kind: "packed" }>,
  under: string,
): Promise<Home> => {
  const daemon = Bun.spawn(
    [
      `${packed.at}/${SYSTEM}/${TEND}`,
      "--under",
      under,
      "--code",
      `${packed.at}/code`,
      "--ships",
      packed.at,
    ],
    {
      stdin: "ignore",
      stdout: "pipe",
      stderr: "inherit",
      env: {
        PATH: `${root}/bin:${SYS_PATH}`,
        HOME: `${root}/near`,
        TMPDIR: tmpdir(),
      },
    },
  );
  const said = await lines(daemon.stdout).next();
  if (said.done || !said.value.includes(installUnder(under).socket))
    throw new Error(`Home did not say it listens: ${said.value ?? "it ended"}`);
  const app = await readFile(`${under}/credentials/app`, "utf8");
  await programmed(
    installUnder(under).socket,
    app,
    standingIn(`${root}/program`, ["local", "devbox"]),
  );
  const send = sender(installUnder(under).socket);
  const waits = await waiting(
    installUnder(under).socket,
    app,
    AbortSignal.timeout(230_000),
  );
  return {
    daemon,
    waits,
    send: async (procedure, input) =>
      (await send("POST", `/v1/rpc/${procedure}`, app, input)).body,
  };
};

const running = (): Home => {
  if (home === null) throw new Error("Home is not running");
  return home;
};

const stopHome = async (): Promise<void> => {
  home?.daemon.kill("SIGTERM");
  await home?.daemon.exited;
  home = null;
};

const gardener = async (): Promise<string> =>
  ((await running().send("tendies.list", {})) as readonly TendyLine[]).find(
    (one) => one.parent === null,
  )!.id;

const linkAll = async (): Promise<void> => {
  const tendy = await gardener();
  await running().send("settings.write", {
    tendy,
    id: "gate.safety",
    path: [],
    value: "yolo",
  });
  const answer = (await running().send("settings.writeHere", {
    id: "machines.linked",
    path: [],
    value: { devbox: ALIAS },
  })) as Answer;
  if (answer.kind !== "done") throw new Error(JSON.stringify(answer));
};

const devbox = async (): Promise<MachineLink | null> =>
  ((await running().send("machines.links", {})) as readonly MachineLink[]).find(
    (one) => one.machine === "devbox",
  ) ?? null;

const linkedOn =
  (build: string) =>
  (one: MachineLink | null): boolean =>
    one?.link.kind === "connected" &&
    one.build === build &&
    one.start.kind === "steady";

const placeOf = (build: string): ReturnType<typeof programPlace> =>
  programPlace(farHome, build);

const git = async (args: readonly string[], cwd: string): Promise<void> => {
  const env = {
    PATH: SYS_PATH,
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

const madeRemote = async (): Promise<string> => {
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

const rowsOf = async (tendy: string): Promise<readonly TranscriptRow[]> =>
  (
    (await running().send("tendies.transcript", {
      tendy,
      at: null,
    })) as TranscriptPage
  ).rows
    .map((one) => one.row)
    .filter((row) => row.kind !== "turn");

beforeAll(async () => {
  root = await mkdtemp("/tmp/tend-placed-");
  farHome = `${root}/far`;
  await mkdir(farHome);
  await mkdir(`${root}/near`);
  await mkdir(`${root}/bin`);
  await writeFile(
    `${root}/bin/ssh`,
    standInSsh({ [ALIAS]: `HOME='${farHome}' exec /bin/sh -c "$command"` }),
  );
  await chmod(`${root}/bin/ssh`, 0o755);
  await writeFile(`${root}/program`, PROGRAM);
  await chmod(`${root}/program`, 0o755);
  const world = realWorld();
  const planned = await planOf(world, {
    repo: REPO,
    out: `${root}/one`,
    bun: process.execPath,
    dirty: true,
  });
  if (planned.kind === "refused") throw new Error(planned.why);
  const { plan } = planned;
  const [one, two, another] = await Promise.all([
    built(world, macOnly(plan, `${root}/one`, plan.build)),
    built(world, macOnly(plan, `${root}/two`, plan.build)),
    built(
      world,
      macOnly(plan, `${root}/other`, BuildId.spelled(`${plan.build}-other`)),
    ),
  ]);
  first = one;
  again = two;
  other = another;
}, 300_000);

afterAll(async () => {
  await stopHome();
  for (const group of new Set(ours().map((one) => one.pgid))) {
    try {
      process.kill(-group, "SIGKILL");
    } catch {
      expect(ours().filter((one) => one.pgid === group)).toEqual([]);
    }
  }
  const left = await until(ours, (seen) => seen.length === 0, 5_000);
  await rm(root, { recursive: true, force: true });
  expect(left).toEqual([]);
});

describe("the tracer: Home puts its own build on the machine it links, starts it there, and a Home of another build replaces it", () => {
  let farPid = 0;

  test("the build command, run twice on the same tree, makes the same archive, listed in its manifest with its size and sha256", async () => {
    const [one, two] = [packedOf(first), packedOf(again)];
    const archive = one.manifest.archives.find(
      (each) => each.system === SYSTEM,
    )!;
    const bytes = new Uint8Array(
      await readFile(`${one.at}/${archiveName(SYSTEM)}`),
    );
    expect([one.failed, archive.bytes, archive.sha256]).toEqual([
      [],
      bytes.length,
      new Bun.CryptoHasher("sha256").update(bytes).digest("hex"),
    ]);
    expect(two.manifest.archives).toEqual(one.manifest.archives);
  });

  test("a compiled Home started with --ships links devbox: the archive is placed under devbox's home, its daemon started from there links, and the row is steady on Home's build", async () => {
    const packed = packedOf(first);
    home = await startHome(packed, `${root}/home-one`);
    await linkAll();
    const linked = await running().waits.until(
      "devbox linked on Home's build",
      devbox,
      linkedOn(packed.manifest.build),
    );
    const place = placeOf(packed.manifest.build);
    const archive = packed.manifest.archives[0]!;
    expect([linked?.link.kind, linked?.build, linked?.start]).toEqual([
      "connected",
      packed.manifest.build,
      { kind: "steady" },
    ]);
    expect([
      await exists(place.program),
      (await readFile(`${place.folder}/placed`, "utf8")).trim(),
      (await readdir(place.root)).sort(),
    ]).toEqual([
      true,
      archive.sha256,
      ["daemon.log", packed.manifest.build].sort(),
    ]);
    const daemons = farDaemons();
    const farData = installForHome(
      farHome,
      process.platform === "darwin" ? "macos" : "other",
    );
    expect(
      daemons.map((one) =>
        one.command.startsWith(
          `${place.program} --under ${farData.kind === "placed" ? farData.install.dataDir : ""} --worktrees ${farData.kind === "placed" ? farData.install.worktrees : ""} --code ${place.code}`,
        ),
      ),
    ).toEqual([true]);
    farPid = daemons[0]?.pid ?? 0;
  }, 120_000);

  test("a Tendy started on devbox through Home runs its stand-in program there and answers", async () => {
    const tendy = await gardener();
    await running().send("settings.write", {
      tendy,
      id: "repository",
      path: [],
      value: await madeRemote(),
    });
    const start = async (): Promise<Answer> =>
      (await running().send("tendies.start", {
        name: null,
        role: "builder",
        parent: tendy,
        brief: "",
        machine: "devbox",
        route: null,
        works: { kind: "garden" },
        once: null,
        reads: { kind: "tip" },
        tells: "nobody",
      })) as Answer;
    const answer = await running().waits.until(
      "a Tendy started on devbox",
      start,
      (seen) => seen.kind === "done",
    );
    const id = startedBy(answer);
    if (id === null)
      throw new Error(`no Tendy started on devbox: ${JSON.stringify(answer)}`);
    await running().waits.until(
      "the far Tendy's safety written",
      async () =>
        (
          (await running().send("settings.write", {
            tendy: id,
            id: "gate.safety",
            path: [],
            value: "yolo",
          })) as Answer
        ).kind,
      (kind) => kind === "done",
    );
    await running().waits.until(
      "the words to the far Tendy taken",
      async () =>
        (
          (await running().send("tendies.say", {
            tendy: id,
            words: "hello devbox",
            id: "say-195",
            goes: "now",
            files: [],
            pointed: [],
          })) as Answer
        ).kind,
      (kind) => kind === "done",
    );
    const rows = await running().waits.until(
      "the far Tendy's answer",
      () => rowsOf(id),
      (seen) =>
        seen.some(
          (row) =>
            row.kind === "agent" && row.words === "I heard: hello devbox",
        ),
    );
    expect(
      rows
        .filter((row) => row.kind === "agent")
        .map((row) => (row.kind === "agent" ? row.words : "")),
    ).toContain("I heard: hello devbox");
    expect(
      ours().some(
        (one) =>
          one.command.includes(`${root}/program`) ||
          one.command.includes("stand-in.ts"),
      ),
    ).toBe(true);
  }, 120_000);

  test("a second Home of another build replaces it: its build is placed and started, the first daemon is gone, and the first build is removed once the new one has linked", async () => {
    await stopHome();
    expect(processes().some((one) => one.pid === farPid)).toBe(true);
    const packed = packedOf(other);
    home = await startHome(packed, `${root}/home-other`);
    await linkAll();
    const linked = await running().waits.until(
      "devbox linked on the other build",
      devbox,
      linkedOn(packed.manifest.build),
    );
    const firstBuild = packedOf(first).manifest.build;
    const gone = await until(
      async () => exists(placeOf(firstBuild).folder),
      (there) => !there,
      WAIT_MS,
    );
    expect([
      linked?.build,
      linked?.start,
      gone,
      await exists(placeOf(packed.manifest.build).program),
    ]).toEqual([packed.manifest.build, { kind: "steady" }, false, true]);
    expect([
      processes().some((one) => one.pid === farPid),
      farDaemons().map((one) =>
        one.command.startsWith(placeOf(packed.manifest.build).program),
      ),
    ]).toEqual([false, [true]]);
  }, 120_000);

  test("Home stopped and the far daemon stopped leave nothing running", async () => {
    await stopHome();
    for (const one of farDaemons()) process.kill(one.pid, "SIGTERM");
    expect(await until(ours, (seen) => seen.length === 0, 20_000)).toEqual([]);
  }, 30_000);
});

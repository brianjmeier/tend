#!/usr/bin/env bun
import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  realpath,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { isAbsolute, resolve } from "node:path";

import {
  hostTarget,
  runtimeBeside,
  MANIFEST,
  PROGRAM as TEND,
  type Archive,
  type TargetFolder,
} from "../../apps/pack/src/index";
import { handedAt } from "../../apps/daemon/src/machines/handed";
import { readShips } from "../../apps/daemon/src/machines/placer";
import { standInSsh } from "../../packages/pipe/src/stand-in-ssh";
import { lines } from "../../packages/programs/src/lines";
import {
  BuildId,
  decodeWith,
  newerVersion,
  startedBy,
  versionOfBuild,
  yourFolder,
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
  type System,
} from "../../packages/world/src/install";
import type { Files } from "../../packages/world/src/index";
import {
  endsIsolated,
  isolationOf,
  type Isolation,
} from "../../packages/repo/src/isolation";
import { realWorld } from "../../packages/world/src/real";
import {
  PROGRAM as STAND_IN_PROGRAM,
  sender,
  waiting,
  withoutGitHubSignIn,
  type Waiting,
} from "../../tests/tracer/daemon";
import type { HomeRequest, HomeRequests } from "./requests";
import { requestsIn } from "./requests-beside";

export const USAGE =
  "bun tooling/release/linked-upgrade.ts <absolute old build folder> <absolute new build folder> [--transport ssh|pipe]";

export type Transport = "ssh" | "pipe";

type Refused = { readonly kind: "refused"; readonly why: string };

export type Asked =
  | {
      readonly kind: "asked";
      readonly old: string;
      readonly next: string;
      readonly transport: Transport;
    }
  | Refused;

const refused = (why: string): Refused => ({ kind: "refused", why });

const TRANSPORTS: readonly Transport[] = ["ssh", "pipe"];

const isTransport = (word: string): word is Transport =>
  (TRANSPORTS as readonly string[]).includes(word);

export const askedOf = (args: readonly string[]): Asked => {
  const at = args.indexOf("--transport");
  const told = at < 0 ? "ssh" : (args[at + 1] ?? "");
  const folders =
    at < 0 ? args : args.filter((_, index) => index !== at && index !== at + 1);
  if (!isTransport(told))
    return refused(
      `--transport is ssh or pipe, and it was ${JSON.stringify(told)}; ${USAGE}`,
    );
  if (folders.length !== 2) return refused(USAGE);
  const [old, next] = folders as [string, string];
  const relative = [old, next].find((folder) => !isAbsolute(folder));
  if (relative !== undefined)
    return refused(`${relative} is not an absolute path; ${USAGE}`);
  if (resolve(old) === resolve(next))
    return refused(`the old and the new build folder are both ${old}`);
  return {
    kind: "asked",
    old: resolve(old),
    next: resolve(next),
    transport: told,
  };
};

export type From = "build folder" | "Tend.app" | "Tend";

export type Layout = {
  readonly from: From;
  readonly folder: string;
  readonly daemon: string;
  readonly code: string;
  readonly ships: string;
  readonly build: BuildId;
  readonly archive: Archive;
};

export type Laid = { readonly kind: "laid"; readonly layout: Layout } | Refused;

type Candidate = Omit<Layout, "build" | "archive">;

export const APP_NAME = "Tend";

export const candidatesOf = (
  folder: string,
  system: TargetFolder,
): readonly Candidate[] => {
  const built: Candidate = {
    from: "build folder",
    folder,
    daemon: `${folder}/${system}/${TEND}`,
    code: `${folder}/code`,
    ships: folder,
  };
  if (system === "macos-arm64") {
    const contents = `${folder}/${APP_NAME}.app/Contents`;
    return [
      built,
      {
        from: "Tend.app",
        folder,
        daemon: `${contents}/MacOS/${TEND}`,
        code: `${contents}/Resources/code`,
        ships: `${contents}/Resources/ships`,
      },
    ];
  }
  const app = `${folder}/${APP_NAME}`;
  return [
    built,
    {
      from: "Tend",
      folder,
      daemon: `${app}/bin/${TEND}`,
      code: `${app}/share/tend/code`,
      ships: `${app}/share/tend/ships`,
    },
  ];
};

type Readable = Pick<Files, "kind" | "read" | "list">;

const sha256Of = (bytes: Uint8Array): string =>
  new Bun.CryptoHasher("sha256").update(bytes).digest("hex");

const parsed = (bytes: Uint8Array): unknown => {
  try {
    return JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return undefined;
  }
};

const buildNamedIn = (bytes: Uint8Array): BuildId | null => {
  const raw = parsed(bytes);
  if (typeof raw !== "object" || raw === null) return null;
  const read = decodeWith(BuildId, (raw as { readonly build?: unknown }).build);
  return read.kind === "decoded" ? read.value : null;
};

type PeerDigest = (
  daemon: string,
  code: string,
  runtime?: string,
) => Promise<string>;

const bundledDigest: PeerDigest = async (daemon, code, runtime) => {
  const result = await ran(
    [
      runtime ?? daemon,
      resolve(import.meta.dir, "peer-digest.ts"),
      daemon,
      code,
      ...(runtime ? [runtime] : []),
    ],
    { PATH: SYS_PATH, BUN_BE_BUN: "1" },
    SAID_MS,
  );
  const digest = result.out.trim();
  if (result.code !== 0 || !/^[a-f0-9]{64}$/.test(digest))
    throw new Gate(
      `Cannot reproduce the linked archive using ${runtime ?? daemon}: ${result.err}`,
    );
  return digest;
};

const laidFrom = async (
  files: Readable,
  candidate: Candidate,
  system: TargetFolder,
  digest: PeerDigest,
): Promise<Laid> => {
  const where = `${candidate.folder} as a ${candidate.from}`;
  if ((await files.kind(candidate.daemon)).kind !== "file")
    return refused(`${where} holds no ${candidate.daemon}`);
  if ((await files.kind(candidate.code)).kind !== "folder")
    return refused(`${where} holds no code folder ${candidate.code}`);
  const manifest = `${candidate.ships}/${MANIFEST}`;
  if ((await files.kind(manifest)).kind !== "file")
    return refused(`${where} holds no ${manifest}`);
  const bytes = await files.read(manifest);
  const build = buildNamedIn(bytes);
  if (build === null) return refused(`${manifest} names no build`);
  const ships = readShips(candidate.ships, bytes, build);
  if (ships.kind === "refused") return ships;
  const archive = ships.ships.archives.find((one) => one.system === system);
  if (archive === undefined)
    return refused(
      `${manifest} ships Tend ${build} for ${ships.ships.archives.map((one) => one.system).join(", ")} only, and this machine is ${system}: give the full build folder of that tag`,
    );
  const path = `${candidate.ships}/${archive.path}`;
  if ((await files.kind(path)).kind === "file") {
    const sha256 = sha256Of(await files.read(path));
    if (sha256 !== archive.sha256)
      return refused(
        `${path} has sha256 ${sha256}, where ${manifest} lists ${archive.sha256}`,
      );
    // Since 0.0.20 Home repacks the host peer after signing, even if an
    // earlier archive is embedded. Older builds sent that archive as-is.
    if (
      candidate.from === "build folder" ||
      !newerVersion(versionOfBuild(build), "0.0.19")
    )
      return { kind: "laid", layout: { ...candidate, build, archive } };
  } else if (candidate.from === "build folder") {
    return refused(
      `${manifest} lists ${archive.path}, and ${path} is not there`,
    );
  }
  const sibling = runtimeBeside(candidate.daemon);
  const paired = ships.ships.nativePeers;
  const hasRuntime = (await files.kind(sibling)).kind === "file";
  if (paired && !hasRuntime) return refused(`${where} holds no ${sibling}`);
  // The first split release sent only the portable executable to peers.
  const daemon = hasRuntime && !paired ? sibling : candidate.daemon;
  return {
    kind: "laid",
    layout: {
      ...candidate,
      build,
      archive: {
        ...archive,
        sha256: await digest(
          daemon,
          candidate.code,
          paired ? sibling : undefined,
        ),
      },
    },
  };
};

export const laidOut = async (
  files: Readable,
  folder: string,
  system: TargetFolder,
  digest: PeerDigest = bundledDigest,
): Promise<Laid> => {
  const whys: string[] = [];
  for (const candidate of candidatesOf(folder, system)) {
    const laid = await laidFrom(files, candidate, system, digest);
    if (laid.kind === "laid") return laid;
    whys.push(laid.why);
  }
  return refused(
    `${folder} is no Tend build for ${system}: ${whys.join("; ")}`,
  );
};

export type Pair =
  | { readonly kind: "pair"; readonly old: Layout; readonly next: Layout }
  | Refused;

export const pairOf = (old: Laid, next: Laid): Pair => {
  if (old.kind === "refused") return refused(`the old build: ${old.why}`);
  if (next.kind === "refused") return refused(`the new build: ${next.why}`);
  if (old.layout.build === next.layout.build)
    return refused(
      `the old and the new folder are both Tend ${old.layout.build}: an upgrade needs two builds`,
    );
  return { kind: "pair", old: old.layout, next: next.layout };
};

export type Loopback = {
  readonly root: string;
  readonly alias: string;
  readonly port: number;
  readonly user: string;
  readonly farHome: string;
  readonly path: string;
};

export const sshFolder = (root: string): string => `${root}/ssh`;

export const sshdConfig = (loop: Loopback): string => {
  const at = sshFolder(loop.root);
  return `${[
    `Port ${loop.port}`,
    "ListenAddress 127.0.0.1",
    "AddressFamily inet",
    `HostKey ${at}/host_ed25519`,
    `PidFile ${at}/sshd.pid`,
    `AuthorizedKeysFile ${at}/authorized_keys`,
    "AuthenticationMethods publickey",
    "PubkeyAuthentication yes",
    "PasswordAuthentication no",
    "KbdInteractiveAuthentication no",
    "UsePAM no",
    "StrictModes no",
    `AllowUsers ${loop.user}`,
    "PermitRootLogin no",
    "PermitUserEnvironment no",
    "PermitUserRC no",
    "PermitTTY no",
    "AllowAgentForwarding no",
    "AllowTcpForwarding no",
    "AllowStreamLocalForwarding no",
    "X11Forwarding no",
    "PrintMotd no",
    "LogLevel ERROR",
    `SetEnv HOME=${loop.farHome} ZDOTDIR=${at}/empty`,
    `ForceCommand ${at}/far-shell`,
  ].join("\n")}\n`;
};

export const clientConfig = (loop: Loopback): string => {
  const at = sshFolder(loop.root);
  return `${[
    `Host ${loop.alias}`,
    "  HostName 127.0.0.1",
    `  Port ${loop.port}`,
    `  User ${loop.user}`,
    `  IdentityFile ${at}/client_ed25519`,
    "  IdentitiesOnly yes",
    "  IdentityAgent none",
    "  AddKeysToAgent no",
    `  UserKnownHostsFile ${at}/known_hosts`,
    "  GlobalKnownHostsFile /dev/null",
    "  StrictHostKeyChecking yes",
    "  UpdateHostKeys no",
    "  PasswordAuthentication no",
    "  KbdInteractiveAuthentication no",
    "  ForwardAgent no",
    "  ClearAllForwardings yes",
    "  LogLevel ERROR",
    "Host *",
    "  BatchMode yes",
  ].join("\n")}\n`;
};

const quoted = (word: string): string => `'${word.replaceAll("'", `'\\''`)}'`;

export const farShell = (loop: Loopback): string => `#!/bin/sh
HOME=${quoted(loop.farHome)}
PATH=${quoted(loop.path)}
export HOME PATH
unset ZDOTDIR
cd "$HOME" || exit 1
exec /bin/sh -c "$SSH_ORIGINAL_COMMAND"
`;

export const sshWrapper = (ssh: string, config: string): string => `#!/bin/sh
exec ${quoted(ssh)} -F ${quoted(config)} "$@"
`;

const LOOK_MS = 50;
const WHOLE_MS = 9 * 60_000;
const STOP_MS = 20_000;
const SAID_MS = 60_000;
const SSHD_MS = 15_000;
const SYS_PATH = "/usr/bin:/bin:/usr/sbin:/sbin";
const PS = Bun.which("ps") ?? "/bin/ps";

type Seen = { readonly pid: number; readonly command: string };

const processes = (): readonly Seen[] =>
  Bun.spawnSync([PS, "-ax", "-o", "pid=,command="])
    .stdout.toString()
    .split("\n")
    .flatMap((line) => {
      const found = /^\s*(\d+)\s+(.*)$/.exec(line);
      return found === null
        ? []
        : [{ pid: Number(found[1]), command: found[2] ?? "" }];
    });

const under = (root: string): readonly Seen[] =>
  processes().filter(
    (one) => one.pid !== process.pid && one.command.includes(root),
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

const tailOf = async (path: string): Promise<string> =>
  (await readFile(path, "utf8").catch(() => ""))
    .split("\n")
    .slice(-30)
    .join("\n");

class Gate extends Error {}

const holds = (truth: boolean, why: string): void => {
  if (!truth) throw new Gate(why);
};

const ran = async (
  argv: readonly string[],
  env: Readonly<Record<string, string>>,
  waitMs: number,
): Promise<{
  readonly code: number;
  readonly out: string;
  readonly err: string;
}> => {
  const child = Bun.spawn([...argv], {
    env,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    timeout: waitMs,
    killSignal: "SIGKILL",
  });
  const [out, err, code] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { code, out, err };
};

const freePort = (): number => {
  const server = Bun.listen({
    hostname: "127.0.0.1",
    port: 0,
    socket: { data: () => {} },
  });
  const { port } = server;
  server.stop(true);
  return port;
};

const tool = (name: string): string => {
  const found = Bun.which(name, {
    PATH: `${process.env.PATH ?? ""}:${SYS_PATH}`,
  });
  if (found === null)
    throw new Gate(
      `${name} is not on the PATH, and the loopback ssh transport needs it: install OpenSSH or pass --transport pipe`,
    );
  return found;
};

// Builds before 0.0.22 refuse Git older than 2.41, so the old build gets a
// newer Git ahead on the far login PATH and the new build runs on the
// machine's own Git once these profiles are gone.
export const FAR_PROFILES = [".zprofile", ".bash_profile"] as const;

export const gitAheadProfile = (folder: string): string =>
  `PATH=${quoted(folder)}:"$PATH"\nexport PATH\n`;

type Git = {
  readonly path: string;
  readonly said: string;
  readonly isolation: Isolation | null;
};

const gitAt = async (
  path: string,
  env: Readonly<Record<string, string>>,
): Promise<Git> => {
  const asked = await ran([path, "--version"], env, 10_000);
  const said = asked.out.trim();
  return { path, said, isolation: asked.code === 0 ? isolationOf(said) : null };
};

const newerGit = async (path: string): Promise<Git | null> => {
  const dirs = [
    ...path.split(":"),
    "/opt/homebrew/bin",
    "/usr/local/bin",
    "/home/linuxbrew/.linuxbrew/bin",
  ].filter((dir, at, all) => isAbsolute(dir) && all.indexOf(dir) === at);
  for (const dir of dirs) {
    if (!(await exists(`${dir}/git`))) continue;
    const git = await gitAt(`${dir}/git`, { PATH: SYS_PATH });
    if (git.isolation === "attr-source") return git;
  }
  return null;
};

const farGit = async (bench: Bench): Promise<Git> => {
  const shell = process.env.SHELL ?? "/bin/sh";
  const env = { HOME: bench.farHome, PATH: bench.env.PATH ?? SYS_PATH };
  const found = await ran([shell, "-ilc", "command -v git"], env, 30_000);
  const path = found.out.trim().split("\n").at(-1) ?? "";
  holds(
    found.code === 0 && isAbsolute(path),
    `the far login shell ${shell} found no git: ${found.err}`,
  );
  return gitAt(path, env);
};

const gitAhead = async (bench: Bench): Promise<Git | null> => {
  const git = await newerGit(bench.env.PATH ?? SYS_PATH);
  if (git === null) return null;
  const folder = `${bench.root}/git-ahead`;
  await mkdir(folder);
  await symlink(git.path, `${folder}/git`);
  for (const name of FAR_PROFILES)
    await writeFile(`${bench.farHome}/${name}`, gitAheadProfile(folder));
  return git;
};

export type GateGit = "own" | "older-than-2.41";

export const gateGitOf = (told: string | undefined): GateGit | Refused =>
  told === undefined || told === ""
    ? "own"
    : told === "older-than-2.41"
      ? told
      : refused(
          `TEND_GATE_GIT is older-than-2.41 or unset, and it was ${JSON.stringify(told)}`,
        );

export const ownGitRefusal = (
  wanted: GateGit,
  said: string,
  isolation: Isolation | null,
): string | null =>
  isolation === null
    ? `the far machine's own Git names no version: ${said}`
    : wanted === "older-than-2.41" && isolation === "attr-source"
      ? `this runner's own Git is ${said}, which takes --attr-source, so the gate no longer covers Git older than 2.41: run it on a runner whose Git is older`
      : null;

const clonesBy = async (
  dataDir: string,
  isolation: Isolation,
): Promise<readonly string[]> => {
  const repos = `${dataDir}/repos`;
  const clones = (await readdir(repos)).filter((name) => name.endsWith(".git"));
  holds(clones.length > 0, `the far home made no clone under ${repos}`);
  const wrong = await Promise.all(
    clones.map(async (name) => {
      const lined = endsIsolated(
        await readFile(`${repos}/${name}/info/attributes`, "utf8").catch(
          () => "",
        ),
      );
      return lined === (isolation === "info-attributes")
        ? []
        : [`${repos}/${name}`];
    }),
  );
  return wrong.flat();
};

export type Reach = {
  readonly alias: string;
  readonly bin: string;
  readonly stop: () => Promise<void>;
};

export const loopbackSsh = async (
  root: string,
  farHome: string,
  path: string,
): Promise<Reach> => {
  const [sshd, ssh, keygen] = [tool("sshd"), tool("ssh"), tool("ssh-keygen")];
  const at = sshFolder(root);
  await mkdir(`${at}/empty`, { recursive: true, mode: 0o700 });
  const env = { PATH: SYS_PATH, HOME: at };
  for (const key of ["host_ed25519", "client_ed25519"]) {
    const made = await ran(
      [
        keygen,
        "-q",
        "-t",
        "ed25519",
        "-N",
        "",
        "-C",
        "tend-linked-upgrade",
        "-f",
        `${at}/${key}`,
      ],
      env,
      10_000,
    );
    holds(made.code === 0, `ssh-keygen did not make ${key}: ${made.err}`);
  }
  const loop: Loopback = {
    root,
    alias: `tend-gate-${crypto.randomUUID().slice(0, 8)}`,
    port: freePort(),
    user: userInfo().username,
    farHome,
    path,
  };
  await writeFile(
    `${at}/authorized_keys`,
    await readFile(`${at}/client_ed25519.pub`),
    { mode: 0o600 },
  );
  await writeFile(
    `${at}/known_hosts`,
    `[127.0.0.1]:${loop.port} ${(await readFile(`${at}/host_ed25519.pub`, "utf8")).split(" ").slice(0, 2).join(" ")}\n`,
    { mode: 0o600 },
  );
  await writeFile(`${at}/sshd_config`, sshdConfig(loop), { mode: 0o600 });
  await writeFile(`${at}/ssh_config`, clientConfig(loop), { mode: 0o600 });
  await writeFile(`${at}/far-shell`, farShell(loop), { mode: 0o755 });
  const bin = `${root}/bin`;
  await mkdir(bin, { recursive: true });
  await writeFile(`${bin}/ssh`, sshWrapper(ssh, `${at}/ssh_config`), {
    mode: 0o755,
  });
  const checked = await ran(
    [sshd, "-t", "-f", `${at}/sshd_config`],
    env,
    10_000,
  );
  holds(
    checked.code === 0,
    `sshd refused its disposable configuration: ${checked.err}`,
  );
  const daemon = Bun.spawn([sshd, "-D", "-e", "-f", `${at}/sshd_config`], {
    env,
    stdin: "ignore",
    stdout: "ignore",
    stderr: Bun.file(`${at}/sshd.log`),
  });
  const stop = async (): Promise<void> => {
    daemon.kill("SIGTERM");
    const deadline = setTimeout(() => daemon.kill("SIGKILL"), STOP_MS);
    try {
      await daemon.exited;
    } finally {
      clearTimeout(deadline);
    }
  };
  const login = () =>
    ran(
      [
        `${bin}/ssh`,
        "-o",
        "ConnectTimeout=5",
        "--",
        loop.alias,
        'printf "%s\\n" "$HOME"; pwd -P',
      ],
      { PATH: SYS_PATH, HOME: at },
      10_000,
    );
  const answer = await until(
    login,
    (seen) => seen.code === 0 || daemon.exitCode !== null,
    SSHD_MS,
  );
  if (answer.code !== 0) {
    await stop();
    throw new Gate(
      `the loopback sshd on 127.0.0.1:${loop.port} did not let ${loop.alias} in: ${answer.err}\n${await tailOf(`${at}/sshd.log`)}`,
    );
  }
  const [home = "", cwd = ""] = answer.out.split("\n");
  const real = await realpath(farHome);
  if (home !== farHome || cwd !== real) {
    await stop();
    throw new Gate(
      `ssh ${loop.alias} landed in HOME ${home} and folder ${cwd}, not the isolated far home ${farHome}: nothing was started`,
    );
  }
  return { alias: loop.alias, bin, stop };
};

export const standInPipe = async (
  root: string,
  farHome: string,
  path: string,
): Promise<Reach> => {
  const alias = `tend-gate-${crypto.randomUUID().slice(0, 8)}`;
  const bin = `${root}/bin`;
  await mkdir(bin, { recursive: true });
  await writeFile(
    `${bin}/ssh`,
    standInSsh({
      [alias]: `cd ${quoted(farHome)} && HOME=${quoted(farHome)} PATH=${quoted(path)} exec /bin/sh -c "$command"`,
    }),
    { mode: 0o755 },
  );
  return { alias, bin, stop: async () => {} };
};

type Home = {
  readonly daemon: Bun.Subprocess<"ignore", "pipe", Bun.BunFile>;
  readonly waits: Waiting;
  readonly requests: HomeRequests;
  readonly send: (request: HomeRequest) => Promise<unknown>;
  readonly log: string;
};

type Bench = {
  readonly root: string;
  readonly near: string;
  readonly farHome: string;
  readonly under: string;
  readonly env: Readonly<Record<string, string>>;
  readonly system: System;
  readonly reach: Reach;
  readonly cut: AbortSignal;
  readonly files: Files;
  readonly git: GateGit;
};

const startHome = async (
  bench: Bench,
  layout: Layout,
  name: string,
): Promise<Home> => {
  const read = await requestsIn(bench.files, layout.folder);
  if (read.kind === "refused") throw new Gate(read.why);
  const { requests } = read;
  const log = `${bench.root}/logs/${name}.log`;
  const daemon = Bun.spawn(
    [
      layout.daemon,
      "--under",
      bench.under,
      "--code",
      layout.code,
      "--ships",
      layout.ships,
    ],
    {
      env: { ...bench.env },
      cwd: bench.near,
      stdin: "ignore",
      stdout: "pipe",
      stderr: Bun.file(log),
    },
  );
  const first = await Promise.race([
    lines(daemon.stdout).next(),
    Bun.sleep(SAID_MS).then(() => null),
  ]);
  const socket = installUnder(bench.under).socket;
  if (first === null || first.done === true || !first.value.includes(socket)) {
    daemon.kill("SIGKILL");
    throw new Gate(
      `the ${name} Home (${layout.build}) did not say it listens on ${socket}: ${first === null ? "it said nothing in time" : first.done === true ? "it ended" : first.value}\n${await tailOf(log)}`,
    );
  }
  const app = (await readFile(`${bench.under}/credentials/app`, "utf8")).trim();
  const send = sender(socket);
  const waits = await waiting(socket, app, bench.cut);
  return {
    daemon,
    waits,
    log,
    requests,
    send: async (request) =>
      (await send("POST", `/v1/rpc/${request.procedure}`, app, request.input))
        .body,
  };
};

const stopHome = async (home: Home, name: string): Promise<void> => {
  home.daemon.kill("SIGTERM");
  const ended = await Promise.race([
    home.daemon.exited,
    Bun.sleep(STOP_MS).then(() => null),
  ]);
  if (ended !== null) return;
  home.daemon.kill("SIGKILL");
  await home.daemon.exited;
  throw new Gate(
    `the ${name} Home did not stop within ${STOP_MS / 1000}s of SIGTERM\n${await tailOf(home.log)}`,
  );
};

const done = (what: string, answer: unknown): void =>
  holds(
    (answer as Answer).kind === "done",
    `${what} was refused: ${JSON.stringify(answer)}`,
  );

const rootOf = async (home: Home): Promise<string | null> =>
  ((await home.send(home.requests.tendies({}))) as readonly TendyLine[]).find(
    (one) => one.parent === null,
  )?.id ?? null;

const homeOf = async (home: Home): Promise<string> => {
  const kept = await rootOf(home);
  if (kept !== null) return kept;
  done(
    "Home started on local",
    await home.send(home.requests.startHome({ machine: "local" })),
  );
  const started = await rootOf(home);
  if (started === null) throw new Gate("Home lists no Gardener");
  return started;
};

const devbox = (home: Home) => async (): Promise<MachineLink | null> =>
  ((await home.send(home.requests.links({}))) as readonly MachineLink[]).find(
    (one) => one.machine === "devbox",
  ) ?? null;

const linkedOn =
  (build: BuildId) =>
  (one: MachineLink | null): boolean =>
    one?.link.kind === "connected" &&
    one.build === build &&
    one.start.kind === "steady";

type Calls = Pick<Home, "send" | "waits" | "requests">;

const rowsOf = async (
  home: Calls,
  tendy: string,
): Promise<readonly TranscriptRow[]> =>
  (
    (await home.send(home.requests.transcript({ tendy }))) as TranscriptPage
  ).rows.map((one) => one.row);

const replyTo = (
  rows: readonly TranscriptRow[],
  id: string,
  words: string,
): string | null => {
  const at = rows.findIndex(
    (row) => row.kind === "person" && row.id === id && row.words === words,
  );
  if (at < 0) return null;
  let reply: string | null = null;
  for (const row of rows.slice(at + 1)) {
    if (row.kind === "person") return null;
    if (row.kind === "turn") return row.edge === "ended" ? reply : null;
    if (row.kind === "agent" && reply === null) {
      if (row.ended.kind !== "whole") return null;
      reply = row.words;
    }
  }
  return null;
};

const deliver = async (
  home: Calls,
  tendy: string,
  words: string,
  id: string,
): Promise<void> => {
  const answer = (await home.send(
    home.requests.say({ tendy, words, id }),
  )) as Answer;
  if (answer.kind === "queued" && answer.condition.on.kind === "delivery")
    return;
  done(`tendies.say ${words}`, answer);
};

const say = async (
  home: Home,
  tendy: string,
  words: string,
): Promise<string> => {
  const id = `say-${crypto.randomUUID()}`;
  await deliver(home, tendy, words, id);
  await home.waits.until(
    `the far Tendy's answer to "${words}"`,
    () => rowsOf(home, tendy),
    (rows) => replyTo(rows, id, words) === `I heard: ${words}`,
  );
  return id;
};

export const LANTERN = `import { defineToolkit, done } from "tend"
import { label } from "../label"

export default defineToolkit({
  id: "lantern", name: label, needs: "Uses the local label.",
  jobs: [],
  settings: [], secrets: [], listens: [], words: {}, publishes: {},
  tools: { read: {
    says: "Reads the label.", input: { stamp: "string" }, onlyReads: true, calledBy: "anyone",
    call: async (tend, input) => done("receipt", {
      label, machine: tend.machine, build: tend.build, stamp: input.stamp,
      tendy: tend.caller.kind === "tendy" ? tend.caller.who.tendy : null,
    }),
  } },
  base: true, supervises: null, skills: [], components: {},
  ...{ results: [] }, ended: async () => {},
})
`;

export type Personal = {
  readonly folder: string;
  readonly label: string;
  readonly sources: Readonly<Record<string, string>>;
};

export const editPersonal = async (
  files: Pick<Files, "writeAtomic">,
  folder: string,
  stamp: string,
  toolkit: string,
): Promise<Personal> => {
  const label = "My lantern " + stamp;
  const sources = {
    "toolkits/lantern.ts": toolkit,
    "label.ts": `export const label = ${JSON.stringify(label)}\n`,
  };
  await files.writeAtomic(
    folder + "/label.ts",
    Buffer.from('export const label = "Lantern"\n'),
  );
  for (const [name, text] of Object.entries(sources))
    await files.writeAtomic(`${folder}/${name}`, Buffer.from(text));
  return { folder, label, sources };
};

export const loadedPersonal = async (
  home: Pick<Home, "send" | "requests">,
  personal: Personal,
  machine: "local" | "devbox",
): Promise<void> => {
  const from = machine === "local" ? "here" : "handed";
  const report = await until(
    async () =>
      decodeWith(yourFolder, await home.send(home.requests.yours({ machine }))),
    (seen) => seen.kind === "refused" || seen.value.kind !== "loading",
    SAID_MS,
  );
  if (report.kind === "refused")
    throw new Gate(`personal toolkit report on ${machine}: ${report.why}`);
  const current = report.value;
  holds(
    current.kind === "current" &&
      current.from === from &&
      current.folder === personal.folder &&
      current.refused.length === 0 &&
      current.toolkits.includes(personal.label),
    `personal toolkit ${personal.label} did not load on ${machine}: ${JSON.stringify(current)}`,
  );
};

export const unchangedPersonal = async (
  files: Readable,
  personal: Personal,
  folder: string,
): Promise<void> => {
  for (const [name, text] of Object.entries(personal.sources)) {
    const path = `${folder}/${name}`;
    holds(
      (await files.kind(path)).kind === "file" &&
        Buffer.from(text).equals(await files.read(path)),
      `changed personal toolkit source: ${path}`,
    );
  }
};

export const checkPersonal = async (
  home: Calls,
  files: Readable,
  personal: Personal,
  place: string,
  build: BuildId,
  tendy: string,
  stamp: string,
): Promise<void> => {
  await loadedPersonal(home, personal, "local");
  await loadedPersonal(home, personal, "devbox");
  const handed = await handedAt(files, place + "/own");
  if (handed.kind !== "handed" || handed.from !== personal.folder)
    throw new Gate(
      `personal toolkit on ${build} was not handed from ${personal.folder}`,
    );
  const words = `call the Tend tool lantern.read with ${JSON.stringify({ stamp })}`;
  const id = `say-${stamp}`;
  await deliver(home, tendy, words, id);
  const receipt = {
    label: personal.label,
    machine: "devbox",
    build,
    tendy,
    stamp,
  };
  const prefix = "Tend answered: ";
  await home.waits.until(
    `personal toolkit reply from ${tendy} on ${build}`,
    () => rowsOf(home, tendy),
    (rows) => {
      const reply = replyTo(rows, id, words);
      if (reply === null) return false;
      holds(
        reply.startsWith(prefix) &&
          Bun.deepEquals(parsed(Buffer.from(reply.slice(prefix.length))), {
            kind: "done",
            done: { receipt },
          }),
        `unexpected personal toolkit reply from ${tendy} on ${build}: ${reply}`,
      );
      return true;
    },
  );
  for (const folder of [personal.folder, handed.at])
    await unchangedPersonal(files, personal, folder);
  progress(
    `personal toolkit ${personal.label} answered for ${tendy} on devbox ${build}, both copies unchanged`,
  );
};

const git = async (args: readonly string[], cwd: string): Promise<void> => {
  const env = {
    PATH: process.env.PATH ?? SYS_PATH,
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_AUTHOR_NAME: "Gate",
    GIT_AUTHOR_EMAIL: "gate@example.invalid",
    GIT_COMMITTER_NAME: "Gate",
    GIT_COMMITTER_EMAIL: "gate@example.invalid",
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
  holds(code === 0, `git ${args.join(" ")} failed: ${err}`);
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

const farDaemons = (bench: Bench): readonly Seen[] =>
  under(bench.root).filter(
    (one) =>
      one.command.includes(`${bench.farHome}/.local/lib/`) &&
      one.command.includes("--machine") &&
      !one.command.includes(" helper "),
  );

const progress = (line: string): void => console.log(`linked-upgrade: ${line}`);

export type Passed = {
  readonly old: BuildId;
  readonly next: BuildId;
  readonly system: TargetFolder;
  readonly transport: Transport;
  readonly tendy: string;
};

const upgraded = async (
  bench: Bench,
  pair: Extract<Pair, { readonly kind: "pair" }>,
  system: TargetFolder,
  transport: Transport,
): Promise<Passed> => {
  const { old, next } = pair;
  const farData = installForHome(bench.farHome, bench.system);
  if (farData.kind === "refused") throw new Gate(farData.why);
  const stamp = crypto.randomUUID().slice(0, 8);

  const ahead = await gitAhead(bench);
  progress(
    ahead === null
      ? "no Git 2.41 or newer here, so the old build runs on the machine's own Git"
      : `the old build runs on ${ahead.said} at ${ahead.path}; the new build runs on the machine's own Git`,
  );
  progress(`starting the old Home ${old.build} from its ${old.from}`);
  const first = await startHome(bench, old, "old");
  const tendyOfHome = await homeOf(first);
  done(
    "programs",
    await first.send(
      first.requests.programs({
        tendy: tendyOfHome,
        executable: `${bench.root}/program`,
      }),
    ),
  );
  done(
    "models.ladders",
    await first.send(first.requests.ladders({ tendy: tendyOfHome })),
  );
  done(
    "gate.safety",
    await first.send(
      first.requests.write({
        tendy: tendyOfHome,
        id: "gate.safety",
        value: "yolo",
      }),
    ),
  );
  done(
    "repository",
    await first.send(
      first.requests.write({
        tendy: tendyOfHome,
        id: "repository",
        value: await madeRemote(bench.root),
      }),
    ),
  );
  const personal = await editPersonal(
    bench.files,
    `${bench.near}/personal`,
    crypto.randomUUID(),
    LANTERN,
  );
  done(
    "code.own",
    await first.send(
      first.requests.writeHere({ id: "code.own", value: personal.folder }),
    ),
  );
  await loadedPersonal(first, personal, "local");
  done(
    "machines.linked",
    await first.send(
      first.requests.writeHere({
        id: "machines.linked",
        value: { devbox: bench.reach.alias },
      }),
    ),
  );
  const oldLink = await first.waits.until(
    `devbox linked on ${old.build}`,
    devbox(first),
    linkedOn(old.build),
  );
  const oldPlace = programPlace(bench.farHome, old.build);
  holds(
    (await readFile(`${oldPlace.folder}/placed`, "utf8")).trim() ===
      old.archive.sha256,
    `the far ${oldPlace.folder}/placed does not name ${old.archive.sha256}`,
  );
  const before = farDaemons(bench);
  holds(
    before.length === 1 &&
      before[0]!.command.startsWith(`${oldPlace.program} `) &&
      before[0]!.command.includes(`--under ${farData.install.dataDir} `),
    `the far home runs ${JSON.stringify(before)}, not one ${oldPlace.program} under ${farData.install.dataDir}`,
  );
  progress(
    `devbox linked on ${oldLink?.build}, its daemon pid ${before[0]!.pid}`,
  );

  const start = async (): Promise<Answer> =>
    (await first.send(
      first.requests.start({ parent: tendyOfHome, machine: "devbox" }),
    )) as Answer;
  const started = await first.waits.until(
    "a Tendy started on devbox",
    start,
    (seen) => seen.kind === "done",
  );
  const tendy = startedBy(started);
  if (tendy === null)
    throw new Gate(`no Tendy started on devbox: ${JSON.stringify(started)}`);
  await first.waits.until(
    "the far Tendy's safety written",
    async () =>
      (
        (await first.send(
          first.requests.write({ tendy, id: "gate.safety", value: "yolo" }),
        )) as Answer
      ).kind,
    (kind) => kind === "done",
  );
  const kept = `kept across the upgrade ${stamp}`;
  const keptId = await say(first, tendy, kept);
  await checkPersonal(
    first,
    bench.files,
    personal,
    oldPlace.folder,
    old.build,
    tendy,
    crypto.randomUUID(),
  );
  progress(`far Tendy ${tendy} answered on ${old.build}`);

  await stopHome(first, "old");
  for (const name of FAR_PROFILES)
    await rm(`${bench.farHome}/${name}`, { force: true });
  const own = await farGit(bench);
  progress(`the far machine's own Git is ${own.said} at ${own.path}`);
  const ownRefused = ownGitRefusal(bench.git, own.said, own.isolation);
  if (ownRefused !== null) throw new Gate(ownRefused);
  const ownIsolation = own.isolation!;
  holds(
    processes().some((one) => one.pid === before[0]!.pid),
    `the far daemon ${before[0]!.pid} ended with the old Home, before any upgrade`,
  );

  progress(
    `starting the new Home ${next.build} from its ${next.from} on the same data`,
  );
  const second = await startHome(bench, next, "new");
  const newLink = await second.waits.until(
    `devbox linked on ${next.build}`,
    devbox(second),
    linkedOn(next.build),
  );
  const nextPlace = programPlace(bench.farHome, next.build);
  const oldGone = await until(
    () => exists(oldPlace.folder),
    (there) => !there,
    60_000,
  );
  holds(
    !oldGone,
    `the old build ${oldPlace.folder} is still on the far home after the new one linked`,
  );
  holds(
    !processes().some((one) => one.pid === before[0]!.pid),
    `the old far daemon ${before[0]!.pid} still runs after the upgrade`,
  );
  holds(
    (await readFile(`${nextPlace.folder}/placed`, "utf8")).trim() ===
      next.archive.sha256,
    `the far ${nextPlace.folder}/placed does not name ${next.archive.sha256}`,
  );
  const after = await until(
    () => farDaemons(bench),
    (seen) => seen.length === 1,
    10_000,
  );
  holds(
    after.length === 1 &&
      after[0]!.command.startsWith(`${nextPlace.program} `) &&
      after[0]!.command.includes(`--under ${farData.install.dataDir} `),
    `the far home runs ${JSON.stringify(after)}, not one ${nextPlace.program} under ${farData.install.dataDir}`,
  );
  progress(
    `devbox linked on ${newLink?.build}, its daemon pid ${after[0]!.pid}`,
  );

  const listed = (
    (await second.send(second.requests.tendies({}))) as readonly TendyLine[]
  ).some((one) => one.id === tendy);
  holds(listed, `the new Home does not list the far Tendy ${tendy}`);
  holds(
    replyTo(await rowsOf(second, tendy), keptId, kept) === `I heard: ${kept}`,
    `the far Tendy ${tendy} lost "${kept}" in the upgrade`,
  );
  await say(second, tendy, `answered after the upgrade ${stamp}`);
  await checkPersonal(
    second,
    bench.files,
    personal,
    nextPlace.folder,
    next.build,
    tendy,
    crypto.randomUUID(),
  );
  progress(`far Tendy ${tendy} kept its talk and answers on ${next.build}`);

  const another = startedBy(
    await second.waits.until(
      `a second Tendy started on devbox on ${next.build}`,
      async () =>
        (await second.send(
          second.requests.start({ parent: tendyOfHome, machine: "devbox" }),
        )) as Answer,
      (seen) => seen.kind === "done",
    ),
  );
  holds(another !== null, `no second Tendy started on devbox on ${next.build}`);
  const wrong = await clonesBy(farData.install.dataDir, ownIsolation);
  holds(
    wrong.length === 0,
    ownIsolation === "info-attributes"
      ? `${next.build} ran ${own.said} on ${wrong.join(", ")} without its line last in info/attributes`
      : `${next.build} wrote its older-Git line into ${wrong.join(", ")} though ${own.said} takes --attr-source`,
  );
  progress(
    `a second far Tendy ${another} started on ${next.build} with ${own.said}, isolated through ${ownIsolation === "info-attributes" ? "info/attributes" : "--attr-source"}`,
  );

  await stopHome(second, "new");
  for (const one of farDaemons(bench)) {
    try {
      process.kill(one.pid, "SIGTERM");
    } catch (error) {
      if (!(
        error instanceof Error &&
        "code" in error &&
        error.code === "ESRCH"
      ))
        throw error;
    }
  }
  return { old: old.build, next: next.build, system, transport, tendy };
};

const cleaned = async (
  root: string,
  reach: Reach | null,
): Promise<string | null> => {
  for (const one of under(root)) {
    try {
      process.kill(one.pid, "SIGTERM");
    } catch {}
  }
  const calm = await until(
    () => under(root),
    (seen) => seen.length === 0,
    10_000,
  );
  for (const one of calm) {
    try {
      process.kill(one.pid, "SIGKILL");
    } catch {}
  }
  await reach?.stop();
  const left = await until(
    () => under(root),
    (seen) => seen.length === 0,
    5_000,
  );
  await rm(root, { recursive: true, force: true });
  return left.length === 0
    ? null
    : `still running under ${root}: ${left.map((one) => `${one.pid} ${one.command}`).join("; ")}`;
};

export const gate = async (
  asked: Extract<Asked, { readonly kind: "asked" }>,
  git: GateGit,
): Promise<Passed> => {
  const target = hostTarget(process.platform, process.arch);
  if (target === null)
    throw new Gate(
      `${process.platform} ${process.arch} is no system Tend builds for`,
    );
  const files = realWorld().files;
  const pair = pairOf(
    await laidOut(files, asked.old, target.folder),
    await laidOut(files, asked.next, target.folder),
  );
  if (pair.kind === "refused") throw new Gate(pair.why);
  const root = await mkdtemp("/tmp/tl-");
  let reach: Reach | null = null;
  try {
    const near = `${root}/near`;
    const farHome = `${root}/far`;
    await Promise.all([mkdir(near), mkdir(farHome), mkdir(`${root}/logs`)]);
    const env = await withoutGitHubSignIn(near, {
      PATH: `${root}/bin:${process.env.PATH ?? SYS_PATH}`,
      TMPDIR: tmpdir(),
    });
    const path = env.PATH!;
    reach =
      asked.transport === "ssh"
        ? await loopbackSsh(root, farHome, path)
        : await standInPipe(root, farHome, path);
    progress(
      `${asked.transport === "ssh" ? "loopback sshd" : "stand-in pipe"} reaches ${reach.alias} at the isolated home ${farHome}`,
    );
    await writeFile(`${root}/program`, STAND_IN_PROGRAM);
    await chmod(`${root}/program`, 0o755);
    const bench: Bench = {
      root,
      near,
      farHome,
      under: `${near}/data`,
      env: Object.fromEntries(
        Object.entries(env).filter(
          (pair): pair is [string, string] => pair[1] !== undefined,
        ),
      ),
      system: target.folder === "macos-arm64" ? "macos" : "other",
      reach,
      cut: AbortSignal.timeout(WHOLE_MS),
      files,
      git,
    };
    return await upgraded(bench, pair, target.folder, asked.transport);
  } catch (error) {
    const logs = await readdir(`${root}/logs`).catch(() => [] as string[]);
    for (const log of logs)
      console.error(`--- ${log}\n${await tailOf(`${root}/logs/${log}`)}`);
    throw error;
  } finally {
    const left = await cleaned(root, reach);
    if (left !== null) console.error(`linked-upgrade: ${left}`);
  }
};

if (import.meta.main) {
  const asked = askedOf(process.argv.slice(2));
  if (asked.kind === "refused") {
    console.error(asked.why);
    process.exit(2);
  }
  const git = gateGitOf(process.env.TEND_GATE_GIT);
  if (typeof git !== "string") {
    console.error(git.why);
    process.exit(2);
  }
  const outcome = await gate(asked, git).then(
    (passed) => ({ kind: "passed" as const, passed }),
    (error: unknown) => ({
      kind: "failed" as const,
      why: error instanceof Error ? error.message : String(error),
    }),
  );
  if (outcome.kind === "failed") {
    console.error(`linked-upgrade: FAILED: ${outcome.why}`);
    process.exit(1);
  }
  console.log(`linked-upgrade: PASSED ${JSON.stringify(outcome.passed)}`);
  process.exit(0);
}

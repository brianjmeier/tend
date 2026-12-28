import { superviseLeases } from "./leasehold/worker";
import { userInfo } from "node:os";
import { resolve } from "node:path";

import { LISTENING } from "../../helper/src/start";
import { ADAPTERS } from "../../../packages/programs/src/adapters";
import { lines } from "../../../packages/programs/src/lines";
import {
  placeWordsOf,
  type BuildId,
} from "../../../packages/protocol/src/index";
import * as tendSdk from "../../../packages/tend/src/index";
import { GITHUB } from "../../../packages/world/src/github";
import { gitRepo } from "../../../packages/repo/src/real";
import {
  command,
  handedOn,
  outputWords,
  succeeded,
  parseMachineId,
  type MachineId,
  type Env,
  type OwnProcesses,
  type RunsBehind,
} from "../../../packages/world/src/index";
import {
  processesForAgents,
  realWorld,
} from "../../../packages/world/src/real";
import {
  askingMacOS,
  behindTend,
  besideTend,
  type AgentLaunch,
} from "../../../packages/world/src/real-launch";
import {
  apartFromAgents,
  realShareFiles,
} from "../../../packages/world/src/own-share";
import { compose, NO_MODEL_SETTINGS, type Composed } from "./compose";
import { diagnostics } from "./diagnostics/index";
import { gitReach } from "./git-reach";
import { ISOLATE_FLAG } from "./isolate/index";
import { launchEnv } from "./launch-path/index";
import {
  BUILD_FLAG,
  buildOf,
  builtFromOf,
  HELPER_MODE,
  FETCH_PEER,
  peerProgramOf,
  runsAgain,
  type Itself,
} from "./itself";
import { handedLinkCredential } from "./link/index";
import {
  FAR_FLAG,
  reachOver,
  readFarFile,
  shellOver,
} from "./machines/far-file";
import { machineOf, type ThisMachine } from "./machines/here";
import { OWN_FLAG } from "./machines/own";
import { readShips, SHIPS_FLAG, type FetchArchive } from "./machines/placer";
import { localArchive } from "./machines/local-archive";
import {
  archiveName,
  hostTarget,
  MANIFEST,
  runtimeOf,
} from "../../pack/src/index";
import { CREDENTIAL_FLAG, MACHINE_FLAG } from "./machines/start";
import { realBuild } from "./loader/real";
import { withShipped } from "./loader/shipped";
import { pointsAt, type HeldSdk } from "./loader/sdk";
import { fileSecretStore } from "./settings/real";
import { secretsDir } from "../../../packages/world/src/install";
import {
  createDaemonRuntime,
  DaemonStartupInterrupted,
} from "./scope/daemon-runtime";
import { daemonHolder } from "./state/holder";
import { daemonStop, type Ending } from "./scope/stop";
import { leaveSupervisor } from "./supervisor/index";
import { WORKTREES_FLAG } from "./worktrees/index";

const VALUED = [
  "--under",
  WORKTREES_FLAG,
  "--code",
  BUILD_FLAG,
  MACHINE_FLAG,
  FAR_FLAG,
  SHIPS_FLAG,
  OWN_FLAG,
];

const usageOf = (itself: Itself): string => {
  const told = `--under <folder> [${WORKTREES_FLAG} <folder>] --code <folder>${itself.kind === "source" ? ` ${BUILD_FLAG} <name>` : ""} [${SHIPS_FLAG} <folder> | ${FAR_FLAG} <file> | ${MACHINE_FLAG} <id> ${CREDENTIAL_FLAG} [${OWN_FLAG} <folder>]]`;
  return itself.kind === "source"
    ? `usage: bun apps/daemon/src/tend-daemon.ts ${told}`
    : `usage: tend-daemon ${told}`;
};

type Told =
  | { readonly kind: "far"; readonly file: string }
  | { readonly kind: "ships"; readonly folder: string }
  | { readonly kind: "not-told" };

type Here =
  | { readonly kind: "dialing"; readonly told: Told }
  | {
      readonly kind: "linked";
      readonly machine: MachineId;
      readonly own: string | null;
    };

type Flags = {
  readonly under: string;
  readonly worktrees: string;
  readonly code: string;
  readonly build: BuildId;
  readonly here: Here;
};

const flagsOf = (args: readonly string[], itself: Itself): Flags | string => {
  const USAGE = usageOf(itself);
  const read = new Map<string, string>();
  let handed = false;
  let at = 0;
  while (at < args.length) {
    const flag = args[at]!;
    if (flag === CREDENTIAL_FLAG) handed = true;
    else if (VALUED.includes(flag)) read.set(flag, args[at + 1] ?? "");
    else return `unknown flag ${flag}; ${USAGE}`;
    at += VALUED.includes(flag) ? 2 : 1;
  }
  const missing = [
    "--under",
    "--code",
    ...(itself.kind === "source" ? [BUILD_FLAG] : []),
  ].filter((flag) => (read.get(flag) ?? "") === "");
  if (missing.length > 0) return `${USAGE} (missing ${missing.join(", ")})`;
  const named = read.get(MACHINE_FLAG) ?? null;
  if ((named === null) !== !handed)
    return `${MACHINE_FLAG} and ${CREDENTIAL_FLAG} are given together or not at all; ${USAGE}`;
  if (named !== null && read.has(FAR_FLAG))
    return `${FAR_FLAG} is told to the daemon on the machine you sit at alone, never to a daemon started with ${MACHINE_FLAG}; ${USAGE}`;
  if (named !== null && read.has(SHIPS_FLAG))
    return `${SHIPS_FLAG} is told to the daemon on the machine you sit at alone, never to a daemon started with ${MACHINE_FLAG}; ${USAGE}`;
  if (named === null && read.has(OWN_FLAG))
    return `${OWN_FLAG} is told to a daemon started with ${MACHINE_FLAG} alone, by the machine you sit at, which reads your folder from its setting code.own; ${USAGE}`;
  if (read.has(SHIPS_FLAG) && read.has(FAR_FLAG))
    return `${SHIPS_FLAG} and ${FAR_FLAG} are two ways to say how a linked machine runs Tend: give one; ${USAGE}`;
  const build = buildOf(itself, read.get(BUILD_FLAG) ?? null);
  if (build.kind === "refused") return build.why;
  const under = read.get("--under")!;
  const flags = {
    under,
    worktrees: read.get(WORKTREES_FLAG) ?? `${under}/worktrees`,
    code: read.get("--code")!,
    build: build.build,
  };
  const far = read.get(FAR_FLAG) ?? null;
  const ships = read.get(SHIPS_FLAG) ?? null;
  if (named === null) {
    if (far !== null)
      return {
        ...flags,
        here: { kind: "dialing", told: { kind: "far", file: far } },
      };
    if (ships !== null)
      return {
        ...flags,
        here: { kind: "dialing", told: { kind: "ships", folder: ships } },
      };
    return { ...flags, here: { kind: "dialing", told: { kind: "not-told" } } };
  }
  const machine = parseMachineId(named);
  if (typeof machine !== "string")
    return `${MACHINE_FLAG} ${named} is not a machine's name: letters, digits, dots and dashes, at most 64`;
  const own = read.get(OWN_FLAG) ?? "";
  return {
    ...flags,
    here: { kind: "linked", machine, own: own === "" ? null : resolve(own) },
  };
};

const heldSdkOf = (itself: Itself, code: string): HeldSdk =>
  itself.kind === "compiled"
    ? { kind: "carried", root: resolve(code), digest: itself.sdk }
    : { kind: "tree", root: resolve(itself.entry, "../../../..") };

const LAUNCHD = 1;

const fetchedBy =
  (itself: Itself, env: Env, processes: RunsBehind): FetchArchive =>
  async (url, path, archive, signal) => {
    const child = runsAgain(itself, [
      FETCH_PEER,
      url,
      path,
      archive.sha256,
      String(archive.bytes),
    ]);
    const result = await processes.run(
      {
        ...command(child.program, child.args, "/"),
        env: handedOn(env, [
          "NODE_EXTRA_CA_CERTS",
          "HTTPS_PROXY",
          "https_proxy",
          "NO_PROXY",
          "no_proxy",
        ]),
      },
      signal,
    );
    return succeeded(result)
      ? { kind: "verified" }
      : {
          kind: "refused",
          why: `Peer archive verification failed: ${outputWords(result)}`,
        };
  };

export const runDaemon = async (
  args: readonly string[],
  itself: Itself,
): Promise<void> => {
  const system = realWorld();
  const processes: OwnProcesses = { ...system.processes, isTends: true };
  const world = { ...system, processes, program: runtimeOf(system.program) };
  const watching = new AbortController();
  const diagnosing = diagnostics({
    clock: world.clock,
    gauges: world.gauges,
    write: (line) => {
      process.stderr.write(`[tend] ${line}\n`);
    },
  });
  diagnosing.watch(watching.signal);
  const report = diagnosing.report;

  const flags = flagsOf(args, itself);
  if (typeof flags === "string") {
    console.error(flags);
    process.exit(2);
  }

  const runtime = createDaemonRuntime();
  const helper = runsAgain(itself, [HELPER_MODE]);

  const ended = (why: string): never => {
    report("the daemon did not start", new Error(why));
    process.exit(2);
  };

  const stop = daemonStop({
    log: diagnosing.log,
    timers: world.clock,
    drain: () => {
      watching.abort();
      return runtime.dispose();
    },
    unsettled: runtime.unsettled,
    report,
    exit: (code) => process.exit(code),
  });

  const stopFor = (ending: Ending): void => {
    void stop(ending).catch((failure: unknown) =>
      report("the stop failed", failure),
    );
  };

  process.on("unhandledRejection", (error) => {
    report("a rejection reached no owner", error);
    stopFor("failed");
  });
  process.on("uncaughtException", (error) => {
    report("an exception reached no owner", error);
    stopFor("failed");
  });
  process.on("SIGINT", () => {
    stopFor("SIGINT");
  });
  let leaving = false;
  process.on("SIGTERM", () => {
    stopFor(leaving ? "failed" : "SIGTERM");
  });

  const agentLaunch = async (): Promise<AgentLaunch> => {
    if (flags.here.kind === "linked")
      return apartFromAgents(
        world,
        realShareFiles,
        {
          platform: process.platform,
          pid: process.pid,
          uid: userInfo().uid,
          user: userInfo().username,
        },
        report,
      );
    // Only the launch agent raises Tend, and launchd is process 1. Started by hand, Tend and its agents share one priority already.
    return process.ppid === LAUNCHD
      ? behindTend(world, askingMacOS, report)
      : besideTend;
  };

  const asking = runtime.scope("programs");
  const [launching, launch] = await Promise.all([
    launchEnv({
      world,
      scope: asking,
      log: diagnosing.log,
      report,
    }),
    agentLaunch(),
  ]);
  if (!asking.accepting) return;
  const launchWorld = { ...world, env: launching };
  const agentsWorld = { ...launchWorld, processes: processesForAgents(launch) };

  const thisMachine = async (here: Here): Promise<ThisMachine> => {
    if (here.kind === "linked") {
      const first = await lines(Bun.stdin.stream()).next();
      const credential = handedLinkCredential(first.done ? "" : first.value);
      if (credential === null)
        return ended(
          `${CREDENTIAL_FLAG} reads the link's credential as the first line of the input, and the first line is not one`,
        );
      const askToStop = (pid: number): void => {
        try {
          process.kill(pid, "SIGTERM");
        } catch (error) {
          report(
            `the daemon with pid ${pid} that holds this folder could not be asked to stop`,
            error,
          );
        }
      };
      return {
        kind: "linked",
        machine: here.machine,
        credential,
        askToStop,
        own: here.own,
      };
    }
    const { told } = here;
    if (told.kind === "not-told")
      return { kind: "dialing", far: { kind: "not-told" } };
    const ssh = Bun.which("ssh", { PATH: launchWorld.env.var("PATH") ?? "" });
    if (ssh === null)
      return ended(
        "Tend uses ssh to reach linked machines, and there is none on the PATH. Install the OpenSSH client",
      );
    if (told.kind === "ships") {
      const folder = resolve(told.folder);
      const bytes = await world.files
        .read(`${folder}/${MANIFEST}`)
        .catch((error: unknown) =>
          ended(
            `${SHIPS_FLAG} ${folder}/${MANIFEST} could not be read: ${String(error)}`,
          ),
        );
      const read = readShips(folder, bytes, flags.build);
      if (read.kind === "refused") return ended(read.why);
      const host = hostTarget(process.platform, process.arch);
      const cache = `${resolve(flags.under)}/ships`;
      const peerProgram = peerProgramOf(itself);
      // One verified local archive per platform, replaced atomically on upgrade.
      const local =
        peerProgram !== null && host !== null
          ? localArchive(
              agentsWorld.processes,
              host.folder,
              peerProgram,
              resolve(flags.code),
              `${cache}/local/${archiveName(host.folder)}`,
            )
          : null;
      return {
        kind: "dialing",
        far: {
          kind: "ships",
          ships: read.ships,
          shell: shellOver(launchWorld, ssh),
          lanes: (far) => reachOver(launchWorld, ssh, far),
          local,
          cache,
          fetchArchive: fetchedBy(
            itself,
            launchWorld.env,
            agentsWorld.processes,
          ),
        },
      };
    }
    const read = readFarFile(
      await world.files
        .read(resolve(told.file))
        .catch((error: unknown) =>
          ended(`${FAR_FLAG} ${told.file} could not be read: ${String(error)}`),
        ),
    );
    if (read.kind === "refused") return ended(read.why);
    return {
      kind: "dialing",
      far: {
        kind: "told",
        far: read.far,
        reach: reachOver(launchWorld, ssh, read.far),
      },
    };
  };

  const machine = await thisMachine(flags.here);

  const interrupted = async (error: unknown): Promise<Composed> => {
    if (error instanceof DaemonStartupInterrupted) {
      await stop("asked");
      return { kind: "refused", why: error.message };
    }
    report("the daemon's start failed", error);
    await stop("failed");
    return { kind: "refused", why: String(error) };
  };

  const held = heldSdkOf(itself, flags.code);
  const composed = await runtime
    .boot(async () => {
      const leases = superviseLeases(
        agentsWorld,
        runtime.scope("serve"),
        resolve(flags.code),
        resolve(flags.under),
        report,
      );
      const result = await compose({
        world: agentsWorld,
        resourcePool: leases.port,
        mcpSecretCarrier: (input, init) =>
          fetch(input, { ...init, redirect: "manual" }),
        runtime,
        adapters: ADAPTERS,
        helper: { command: helper.program, args: helper.args },
        isolate: runsAgain(itself, [ISOLATE_FLAG]),
        build: withShipped(
          world.files,
          realBuild(`${resolve(flags.under)}/builds`, {
            modules: { tend: tendSdk },
            point: pointsAt(world.files, held),
          }),
        ),
        report,
        repo: gitRepo(
          agentsWorld,
          `${resolve(flags.under)}/repos`,
          () => gitReach(launchWorld.env),
          GITHUB,
          placeWordsOf(machineOf(machine)),
        ),
        worktrees: resolve(flags.worktrees),
        holder: daemonHolder(process.pid),
        machine,
        under: resolve(flags.under),
        code: resolve(flags.code),
        sdk: held.root,
        home: launchWorld.env.var("HOME") ?? "/",
        models: NO_MODEL_SETTINGS,
        secrets: fileSecretStore(world.files, secretsDir(resolve(flags.under))),
        buildId: flags.build,
        builtFrom: builtFromOf(itself),
        diagnostics: diagnosing,
      });
      if (result.kind === "running") leases.recover();
      return result;
    })
    .catch(interrupted);

  if (composed.kind !== "running") {
    report("the daemon did not start", new Error(composed.why));
    if (composed.kind === "outdated") {
      leaving = true;
      const why = await leaveSupervisor({
        platform: process.platform,
        pid: process.pid,
        uid: process.getuid!(),
        env: world.env,
        processes: world.processes,
      });
      if (why !== null)
        report(
          "the daemon did not start",
          new Error(`${composed.why}. It will be started again: ${why}`),
        );
    }
    await stop("failed");
    return;
  }
  void composed.swapped
    .then(() => {
      console.log(
        "[tend] the installed update's hold closed, so this daemon stops for the new build",
      );
      stopFor("asked");
    })
    .catch((failure: unknown) => report("the update's stop failed", failure));
  if (machine.kind === "linked") {
    process.stdout.write(`${LISTENING}\n`);
  } else {
    console.log(`[tend] listening on ${composed.socket}`);
  }
};

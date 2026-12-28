import {
  appName,
  appPlistValue,
  confOf,
  SHIPS,
  type Conf,
} from "../../pack/src/app";
import { PROGRAM } from "../../pack/src/index";
import { DATA_BUILD_FLAG } from "../../daemon/src/itself";
import { SHIPS_FLAG } from "../../daemon/src/machines/placer";
import {
  HEALTH_PATH,
  newerVersion,
} from "../../../packages/protocol/src/health";
import { versionOfBuild } from "../../../packages/protocol/src/candidate";
import {
  installForHome,
  launchAgentOf,
  type Install,
  type LaunchAgent,
} from "../../../packages/world/src/install";
import {
  handedOn,
  outputWords,
  sleep,
  succeeded,
  type Clock,
  type Files,
  type Http,
  type Output,
  type Processes,
  type World,
} from "../../../packages/world/src/index";

export type InstallWorld = {
  readonly files: Files;
  readonly processes: Processes;
  readonly http: Pick<Http, "send">;
  readonly clock: Clock;
};

export type Tools = {
  readonly launchctl: string;
  readonly pgrep: string;
  readonly ditto: string;
};

export type Machine = {
  readonly platform: string;
  readonly arch: string;
  readonly uid: number;
  readonly home: string;
};

export type Asked = {
  readonly repo: string;
  readonly applications: string;
  readonly machine: Machine;
  readonly tools: Tools;
  readonly env: readonly (readonly [string, string])[];
};

const MAC_ENV = [
  "PATH",
  "HOME",
  "TMPDIR",
  "CARGO_HOME",
  "CARGO_BUILD_JOBS",
  "CARGO_INCREMENTAL",
  "CARGO_PROFILE_RELEASE_DEBUG",
  "RUSTUP_HOME",
] as const;

/** Where this Mac keeps Tend and what it is installed with, or why there is no such place. */
export const askedHere = (
  env: World["env"],
  repo: string,
  machine: Omit<Machine, "home">,
): Asked | string => {
  const home = env.var("HOME");
  if (home === null || !home.startsWith("/"))
    return "HOME is not an absolute path, so there is no home folder to install Tend for.";
  return {
    repo,
    applications: "/Applications",
    machine: { ...machine, home },
    tools: {
      launchctl: "/bin/launchctl",
      pgrep: "/usr/bin/pgrep",
      ditto: "/usr/bin/ditto",
    },
    env: handedOn(env, MAC_ENV),
  };
};

export type Done =
  { readonly kind: "done" } | { readonly kind: "failed"; readonly why: string };

export type Say = (line: string) => void;

export const WINDOW_PROCESS = "tend-window";

export const QUIT_FIRST = "Quit Tend first.";

export const RETIRE_POLL_MS = 50;

export const KILL_AFTER_MS = 5_000;

export const GIVE_UP_AFTER_MS = 5_000;

export const HEALTH_POLL_MS = 250;

export const HEALTH_WITHIN_MS = 30_000;

export const LOG_LINES = 20;

const HEALTH_URL = `http://tend.local${HEALTH_PATH}`;

const decoder = new TextDecoder();

const encoded = (text: string): Uint8Array => new TextEncoder().encode(text);

const failed = (why: string): Done => ({ kind: "failed", why });

const escaped = (text: string): string =>
  text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");

export const codeIn = (app: string): string => `${app}/Contents/Resources/code`;

export const daemonArguments = (
  app: string,
  install: Install,
): readonly string[] => [
  `${app}/Contents/MacOS/${PROGRAM}`,
  "--under",
  install.dataDir,
  "--code",
  codeIn(app),
  SHIPS_FLAG,
  `${app}/Contents/Resources/${SHIPS}`,
];

export const agentDocument = (
  agent: LaunchAgent,
  bundleId: string,
  args: readonly string[],
): string => {
  const values = args
    .map((value) => `    <string>${escaped(value)}</string>`)
    .join("\n");
  const log = escaped(agent.log);
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>${escaped(agent.label)}</string>
  <key>AssociatedBundleIdentifiers</key>
  <string>${escaped(bundleId)}</string>
  <key>ProgramArguments</key>
  <array>
${values}
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
  <key>ProcessType</key>
  <string>Standard</string>
  <key>StandardOutPath</key>
  <string>${log}</string>
  <key>StandardErrorPath</key>
  <string>${log}</string>
</dict>
</plist>
`;
};

type Job =
  | { readonly kind: "gone" }
  | { readonly kind: "retiring"; readonly pid: number | null }
  | {
      readonly kind: "held";
      readonly state: string;
      readonly pid: number | null;
    };

export const jobOf = (printed: Output): Job => {
  if (!succeeded(printed)) return { kind: "gone" };
  const lines = decoder
    .decode(printed.stdout)
    .split("\n")
    .map((line) => line.trim());
  const state =
    lines
      .find((line) => line.startsWith("state = "))
      ?.slice("state = ".length)
      .trim() ?? "loaded";
  const pids = lines
    .filter((line) => line.startsWith("pid = "))
    .map((line) => Number(line.slice("pid = ".length)));
  const pid = pids.find((one) => Number.isInteger(one) && one > 0) ?? null;
  return state === "SIGTERMed"
    ? { kind: "retiring", pid }
    : { kind: "held", state, pid };
};

const pidWords = (pid: number | null): string =>
  pid === null ? "" : ` as pid ${pid}`;

export type Context = {
  readonly world: InstallWorld;
  readonly asked: Asked;
  readonly say: Say;
  readonly agent: LaunchAgent;
  readonly service: string;
};

export const ran = (
  context: Context,
  program: string,
  args: readonly string[],
): Promise<Output> =>
  context.world.processes.run(
    {
      program,
      args,
      cwd: "/",
      env: context.asked.env,
      stdin: new Uint8Array(),
    },
    null,
  );

export const launchctl = (
  context: Context,
  args: readonly string[],
): Promise<Output> => ran(context, context.asked.tools.launchctl, args);

export const stopped = async (
  context: Context,
  untouched: string,
): Promise<string | null> => {
  const { agent, service, world } = context;
  if (!succeeded(await launchctl(context, ["print", service]))) return null;
  context.say(`Stopping the daemon's launch agent ${agent.label}.`);
  await launchctl(context, ["bootout", service]);
  const started = world.clock.monotonic();
  let killedAt: number | null = null;
  while (true) {
    const job = jobOf(await launchctl(context, ["print", service]));
    if (job.kind === "gone") return null;
    if (job.kind === "held")
      return `launchd did not let ${agent.label} go: it is still ${job.state}${pidWords(job.pid)}, so ${untouched}.`;
    const now = world.clock.monotonic();
    if (killedAt === null && now - started >= KILL_AFTER_MS) {
      context.say(
        `${agent.label} is still stopping after ${KILL_AFTER_MS / 1000} seconds, so it is killed.`,
      );
      await launchctl(context, ["kill", "SIGKILL", service]);
      killedAt = now;
    }
    if (killedAt !== null && now - killedAt >= GIVE_UP_AFTER_MS)
      return `${agent.label} did not stop within ${(KILL_AFTER_MS + GIVE_UP_AFTER_MS) / 1000} seconds of being asked: launchd still holds it${pidWords(job.pid)}, so ${untouched}.`;
    await sleep(world.clock, RETIRE_POLL_MS, null);
  }
};

const foreign = async (
  files: Files,
  app: string,
  conf: Conf,
): Promise<boolean> =>
  (await files.kind(app)).kind !== "missing" &&
  (await appPlistValue(files, app, "CFBundleIdentifier")) !== conf.identifier;

export const logEnd = async (files: Files, log: string): Promise<string> => {
  const text = await files.read(log).then(
    (bytes) => decoder.decode(bytes).trimEnd(),
    () => "",
  );
  if (text === "") return `Its log, ${log}, is empty.`;
  return `The end of its log, ${log}:\n${text.split("\n").slice(-LOG_LINES).join("\n")}`;
};

type Answered =
  | { readonly kind: "answered"; readonly build: string }
  | { readonly kind: "silent" };

const health = async (
  http: Pick<Http, "send">,
  socket: string,
): Promise<Answered> => {
  const answer = await http.send(
    {
      method: "GET",
      url: HEALTH_URL,
      socket,
      redirects: "follow",
      headers: [],
      body: new Uint8Array(),
    },
    null,
  );
  if (answer.kind !== "response" || answer.status !== 200)
    return { kind: "silent" };
  try {
    const body = JSON.parse(decoder.decode(answer.body)) as {
      readonly build?: unknown;
    };
    return typeof body.build === "string"
      ? { kind: "answered", build: body.build }
      : { kind: "silent" };
  } catch {
    return { kind: "silent" };
  }
};

export const answering = async (
  world: Pick<InstallWorld, "http" | "clock">,
  socket: string,
  build: string,
): Promise<string | null> => {
  const started = world.clock.monotonic();
  while (true) {
    const heard = await health(world.http, socket);
    if (heard.kind === "answered" && heard.build === build) return null;
    if (heard.kind === "answered")
      return `The daemon at ${socket} answers as build ${heard.build}, not ${build}.`;
    if (world.clock.monotonic() - started >= HEALTH_WITHIN_MS)
      return `The daemon did not answer at ${socket} within ${HEALTH_WITHIN_MS / 1000} seconds.`;
    await sleep(world.clock, HEALTH_POLL_MS, null);
  }
};

const onThisMac = (machine: Machine): string | null =>
  machine.platform === "darwin" && machine.arch === "arm64"
    ? null
    : `Tend installs on a Mac with Apple silicon, and this machine is ${machine.platform} on ${machine.arch}.`;

export const notOpen = async (context: Context): Promise<string | null> => {
  const found = await ran(context, context.asked.tools.pgrep, [
    "-x",
    WINDOW_PROCESS,
  ]);
  if (found.exit.kind === "code" && found.exit.code === 1) return null;
  if (succeeded(found)) return QUIT_FIRST;
  return `pgrep could not tell whether Tend is open: ${outputWords(found)}`;
};

export type Ready =
  | {
      readonly kind: "ready";
      readonly context: Context;
      readonly conf: Conf;
      readonly install: Install;
      readonly dest: string;
    }
  | { readonly kind: "refused"; readonly why: string };

export const ready = async (
  world: InstallWorld,
  asked: Asked,
  say: Say,
): Promise<Ready> => {
  const off = onThisMac(asked.machine);
  if (off !== null) return { kind: "refused", why: off };
  const conf = await confOf(world.files, asked.repo);
  if (typeof conf === "string") return { kind: "refused", why: conf };
  const placed = installForHome(asked.machine.home, "macos");
  if (placed.kind === "refused") return placed;
  const agent = launchAgentOf(asked.machine.home);
  const context: Context = {
    world,
    asked,
    say,
    agent,
    service: `gui/${asked.machine.uid}/${agent.label}`,
  };
  return {
    kind: "ready",
    context,
    conf,
    install: placed.install,
    dest: `${asked.applications}/${appName(conf)}`,
  };
};

export type Packed = { readonly app: string; readonly build: string };

export const DATA_BUILD_WITHIN_MS = 30_000;

/** Why this build must not replace the installed Tend, or null. A question that fails lets it install. */
export const olderThanData = async (
  world: Pick<InstallWorld, "processes" | "clock">,
  env: Asked["env"],
  daemon: string,
  dataDir: string,
  build: string,
): Promise<string | null> => {
  const stop = new AbortController();
  const limit = world.clock.setTimeout(
    () => stop.abort(new Error("late")),
    DATA_BUILD_WITHIN_MS,
  );
  const asked = await world.processes
    .run(
      {
        program: daemon,
        args: [DATA_BUILD_FLAG, dataDir],
        cwd: "/",
        env,
        stdin: new Uint8Array(),
      },
      stop.signal,
    )
    .catch(() => null);
  world.clock.clearTimeout(limit);
  if (asked === null || !succeeded(asked)) return null;
  const last = versionOfBuild(decoder.decode(asked.stdout).trim());
  const ours = versionOfBuild(build);
  return newerVersion(last, ours)
    ? `Your gardens were last used with Tend ${last}, and this checkout is the older ${ours}, which cannot open them. Nothing was replaced. Update the checkout with git pull, then install again.`
    : null;
};

export const place = async (
  world: InstallWorld,
  asked: Asked,
  say: Say,
  packed: Packed,
): Promise<Done> => {
  const got = await ready(world, asked, say);
  if (got.kind === "refused") return failed(got.why);
  const { context, conf, install: placed, dest } = got;
  const { files } = world;
  const { agent } = context;
  const open = await notOpen(context);
  if (open !== null) return failed(open);
  if (await foreign(files, dest, conf))
    return failed(
      `${dest} is not ${conf.name} (${conf.identifier}), so it was left as it is and nothing was installed.`,
    );
  const older = await olderThanData(
    world,
    asked.env,
    `${packed.app}/Contents/MacOS/${PROGRAM}`,
    placed.dataDir,
    packed.build,
  );
  if (older !== null) return failed(older);
  say(`Installing ${conf.name} ${packed.build} from ${packed.app}.`);
  const stuck = await stopped(context, "nothing was replaced");
  if (stuck !== null) return failed(stuck);
  say(`Putting ${appName(conf)} in ${asked.applications}.`);
  const landing = `${asked.applications}/.${appName(conf)}.installing`;
  await files.remove(landing);
  const copied = await ran(context, asked.tools.ditto, [packed.app, landing]);
  if (!succeeded(copied))
    return failed(
      `${packed.app} could not be copied to ${asked.applications}: ${outputWords(copied)}`,
    );
  await files.remove(dest);
  await files.rename(landing, dest);
  say(`Writing the launch agent ${agent.plist}.`);
  await files.createDirAll(agent.logs);
  await files.writeAtomic(
    agent.plist,
    encoded(
      agentDocument(agent, conf.identifier, daemonArguments(dest, placed)),
    ),
  );
  say(`Starting the daemon with launchctl bootstrap gui/${asked.machine.uid}.`);
  const booted = await launchctl(context, [
    "bootstrap",
    `gui/${asked.machine.uid}`,
    agent.plist,
  ]);
  if (!succeeded(booted))
    return failed(
      `launchd did not start ${agent.label}: ${outputWords(booted)}\n${await logEnd(files, agent.log)}`,
    );
  say(`Waiting for the daemon to answer at ${placed.socket}.`);
  const silent = await answering(world, placed.socket, packed.build);
  if (silent !== null)
    return failed(`${silent}\n${await logEnd(files, agent.log)}`);
  say(`${conf.name} ${packed.build} is installed and its daemon answers.`);
  say(`The app is ${dest}.`);
  say(
    `The launch agent ${agent.label} is ${agent.plist}; it starts the daemon at login and again whenever it stops.`,
  );
  say(
    `The daemon keeps its data in ${placed.dataDir} and listens on ${placed.socket}.`,
  );
  say(`Its log is ${agent.log}.`);
  return { kind: "done" };
};

export const remove = async (
  world: InstallWorld,
  asked: Asked,
  say: Say,
): Promise<Done> => {
  const got = await ready(world, asked, say);
  if (got.kind === "refused") return failed(got.why);
  const { context, conf, install: placed, dest } = got;
  const { files } = world;
  const { agent } = context;
  const open = await notOpen(context);
  if (open !== null) return failed(open);
  const stuck = await stopped(
    context,
    "the app and the daemon's launch agent file were left in place",
  );
  if (stuck !== null) return failed(stuck);
  if ((await files.kind(agent.plist)).kind !== "missing") {
    say(`Removing the launch agent ${agent.plist}.`);
    await files.remove(agent.plist);
  }
  if (await foreign(files, dest, conf))
    say(
      `${dest} is not ${conf.name} (${conf.identifier}), so it was left as it is.`,
    );
  else if ((await files.kind(dest)).kind !== "missing") {
    say(`Removing ${dest}.`);
    await files.remove(dest);
  }
  say(
    `${conf.name} is removed. Your data is kept in ${placed.dataDir}, and the daemon's log in ${agent.logs}; delete those folders yourself to remove them too.`,
  );
  return { kind: "done" };
};

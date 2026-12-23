import { candidateIdOf } from "../../packages/protocol/src/candidate";
import {
  chmodSync,
  constants,
  existsSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { cp, mkdtemp, rm } from "node:fs/promises";
import { connect, createServer } from "node:net";
import { basename, isAbsolute } from "node:path";

import { sender } from "../../tests/tracer/daemon";
import { realWorld } from "../../packages/world/src/real";
import {
  type Closers,
  runCheck,
  start,
  stopSignal,
  unlessStopped,
} from "./gate";
import {
  editPersonal,
  loadedPersonal,
  type Personal,
  unchangedPersonal,
} from "./linked-upgrade";
import type { HomeRequest, HomeRequests } from "./requests";
import { requestsIn } from "./requests-beside";

/** Exercise an isolated running desktop install, its signed updater and the next launch. */

const MAC = process.platform === "darwin";
const APP = MAC ? "Tend.app" : "Tend";
const BIN = MAC ? "Contents/MacOS" : "bin";
const SHARE = MAC ? "Contents/Resources" : "share/tend";
const TARGET = MAC
  ? "darwin-aarch64"
  : `linux-${process.arch === "x64" ? "x86_64" : "aarch64"}`;
const VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
const LOOK_MS = 100;
const WAIT_MS = 60_000;

/** Something this check started and watches: a process, or a service's main process. */
export type Watched = {
  readonly pid: number;
  /** How it ended, or null while it runs. */
  readonly ended: () => Promise<string | null>;
};
export type Wait = (
  check: () => Promise<boolean>,
  what: string,
  beside: Watched,
) => Promise<void>;

/** The daemon under a supervisor that restarts it, as the installed app has. */
export type Service = {
  readonly first: Watched;
  readonly restarted: (window: Watched) => Promise<Watched>;
  readonly stop: () => Promise<void>;
};

export const until: Wait = async (check, what, beside) => {
  const end = performance.now() + WAIT_MS;
  let last: unknown = null;
  while (performance.now() < end) {
    unlessStopped();
    const ended = await beside.ended();
    if (ended !== null) throw new Error(`${what} exited early (${ended})`);
    try {
      if (await check()) return;
    } catch (error) {
      if (!isNotReady(error)) throw error;
      last = error;
    }
    await Bun.sleep(LOOK_MS);
  }
  throw new Error(`timed out: ${what}${last === null ? "" : ` (${last})`}`);
};

class NotReady extends Error {}
const isNotReady = (error: unknown): boolean =>
  error instanceof NotReady ||
  (error instanceof Error &&
    /ENOENT|ECONNREFUSED|ECONNRESET|FailedToOpenSocket|ConnectionRefused|ConnectionClosed/.test(
      `${(error as { code?: string }).code ?? ""} ${error.message}`,
    ));

const run = async (
  command: readonly string[],
  env: Readonly<Record<string, string>>,
  limitMs: number,
): Promise<string> => {
  const child = start(() =>
    Bun.spawn([...command], {
      env: { ...process.env, ...env },
      stdin: "ignore",
      stdout: "pipe",
      stderr: "inherit",
      timeout: limitMs,
      killSignal: "SIGKILL",
    }),
  );
  const [said, code] = await Promise.all([
    new Response(child.stdout).text(),
    child.exited,
  ]);
  if (code !== 0)
    throw new Error(
      `${basename(command[0]!)} ended with ${child.signalCode ?? code}: ${said.trim()}`,
    );
  return said;
};

/** What `pending` gives, or null once `limitMs` has passed. */
const within = async <T>(
  pending: Promise<T>,
  limitMs: number,
): Promise<T | null> => {
  const late = Promise.withResolvers<null>();
  const timer = setTimeout(() => late.resolve(null), limitMs);
  try {
    return await Promise.race([pending, late.promise]);
  } finally {
    clearTimeout(timer);
  }
};

type Running = Watched & { readonly stop: () => Promise<void> };

const running = (
  command: readonly string[],
  root: string,
  env: Readonly<Record<string, string>>,
): Running & { readonly exited: Promise<number> } => {
  const child = start(() =>
    Bun.spawn([...command], {
      cwd: root,
      env: { ...process.env, ...env },
      stdio: ["ignore", "inherit", "inherit"],
    }),
  );
  return {
    pid: child.pid,
    exited: child.exited,
    ended: async () =>
      child.exitCode === null && child.signalCode === null
        ? null
        : String(child.signalCode ?? child.exitCode),
    stop: async () => {
      child.kill("SIGTERM");
      const force = setTimeout(() => child.kill("SIGKILL"), 10_000);
      await child.exited;
      clearTimeout(force);
    },
  };
};

/** Restart the daemon once after it retires, as launchd does for an installed Mac app. */
const supervised = (
  root: string,
  command: readonly string[],
  env: Readonly<Record<string, string>>,
  closers: Closers,
): Service => {
  const first = running(command, root, env);
  let stopped = false;
  let second: Running | null = null;
  const next = first.exited.then((code) => {
    if (!stopped) second = running(command, root, env);
    return code;
  });
  // A check that was stopped starts no second daemon, and may never ask for it.
  void next.catch(() => {});
  const stop = async () => {
    stopped = true;
    await first.stop();
    await second?.stop();
  };
  closers.push(stop);
  return {
    first,
    restarted: async () => {
      const code = await within(next, WAIT_MS);
      if (code !== 0 || second === null || second.pid === first.pid)
        throw new Error("The service did not retire and restart cleanly");
      return second;
    },
    stop,
  };
};

const PROPERTIES =
  "Transient,WorkingDirectory,MainPID,Restart,NRestarts,SubState,ExecMainCode,ExecMainStatus";

/** Run the daemon as its own transient systemd user unit, which restarts it for real. */
export const userService = async (
  root: string,
  command: readonly string[],
  profile: Readonly<Record<string, string>>,
  io: {
    readonly execute: (command: readonly string[]) => Promise<string>;
    readonly readlink: (path: string) => string;
    readonly wait: Wait;
  },
  closers: Closers,
): Promise<Service> => {
  if (
    !/^\/tmp\/tend-upgrade-[A-Za-z0-9_]+$/.test(root) ||
    profile.HOME !== root ||
    command[0] !== `${root}/Tend/bin/tend-daemon`
  )
    throw new Error("Expected a disposable Linux fixture");
  const unit = `${basename(root)}.service`;
  const status = async (): Promise<Readonly<Record<string, string>>> => {
    const said = await io.execute([
      "systemctl",
      "--user",
      "show",
      "--no-pager",
      `--property=${PROPERTIES}`,
      unit,
    ]);
    const state = Object.fromEntries(
      said
        .trim()
        .split("\n")
        .map((line) => {
          const at = line.indexOf("=");
          return [line.slice(0, at), line.slice(at + 1)];
        }),
    );
    if (state.Transient !== "yes" || state.WorkingDirectory !== root)
      throw new Error("Refusing to control an unrelated user service");
    return state;
  };
  const daemon = (
    started: Readonly<Record<string, string>>,
    restarts: number,
  ): Watched => {
    const pid = Number(started.MainPID);
    const verify = (state: Readonly<Record<string, string>>): void => {
      if (
        state.Restart !== "always" ||
        state.SubState !== "running" ||
        Number(state.NRestarts) !== restarts ||
        !(pid > 0) ||
        Number(state.MainPID) !== pid
      )
        throw new Error(
          `Unexpected service restart in ${unit}: ${JSON.stringify(state)}`,
        );
      if (io.readlink(`/proc/${pid}/exe`) !== command[0])
        throw new Error(`${unit} is running a different executable`);
    };
    verify(started);
    return {
      pid,
      ended: async () => {
        verify(await status());
        return null;
      },
    };
  };
  let isOver = false;
  const stop = async (): Promise<void> => {
    if (isOver) return;
    await status();
    await io.execute(["systemctl", "--user", "stop", unit]);
    isOver = true;
  };
  // Before it starts, since an interrupt can come while it does.
  closers.push(stop);
  // A lost SSH session must not leave a Restart=always unit running indefinitely.
  try {
    await io.execute([
      "systemd-run",
      "--user",
      "--collect",
      `--unit=${unit}`,
      "--service-type=exec",
      "--property=Restart=always",
      "--property=RestartSec=2",
      "--property=RuntimeMaxSec=10min",
      "--property=StartLimitIntervalSec=30min",
      "--property=StartLimitBurst=2",
      `--working-directory=${root}`,
      ...Object.entries(profile).map(
        ([key, value]) => `--setenv=${key}=${value}`,
      ),
      "--",
      ...command,
    ]);
  } catch (error) {
    // Only an interrupt leaves it in doubt. Otherwise nothing started that is ours.
    if (!stopSignal.aborted) isOver = true;
    throw error;
  }
  const first = daemon(await status(), 0);
  return {
    first,
    stop,
    restarted: async (window) => {
      let exited = false;
      await io.wait(
        async () => {
          const state = await status();
          if (state.SubState === "auto-restart") {
            if (state.ExecMainCode !== "1" || state.ExecMainStatus !== "0")
              throw new Error("The previous daemon did not exit cleanly");
            exited = true;
          }
          if (state.SubState !== "running" || state.NRestarts === "0")
            return false;
          if (!exited || Number(state.MainPID) === first.pid)
            throw new Error("Did not observe a clean automatic restart");
          return true;
        },
        `systemd restart of ${unit}`,
        window,
      );
      const second = daemon(await status(), 1);
      console.log(
        `${unit} restarted once from PID ${first.pid} to PID ${second.pid}.`,
      );
      return second;
    },
  };
};

type Home = {
  readonly requests: HomeRequests;
  readonly send: (request: HomeRequest) => Promise<unknown>;
};

const ANSWER_MS = 10_000;

/** Ask a daemon, which may accept a request and never answer it. */
export const asking = async (
  data: string,
  method: "GET" | "POST",
  path: string,
  body: unknown,
  limitMs = ANSWER_MS,
) => {
  const answer = await within(
    sender(`${data}/daemon.sock`)(method, path, token(data), body),
    limitMs,
  );
  if (answer === null)
    throw new NotReady(`${path} had no answer within ${limitMs / 1000}s`);
  return answer;
};

const homeAt = (data: string, requests: HomeRequests): Home => ({
  requests,
  send: async ({ procedure, input }) => {
    const answer = await asking(data, "POST", `/v1/rpc/${procedure}`, input);
    if (answer.status !== 200)
      throw new Error(`${procedure} returned ${answer.status}`);
    return answer.body;
  },
});
const token = (data: string): string =>
  readFileSync(`${data}/credentials/app`, "utf8").trim();

const isServing = async (data: string, build: string): Promise<boolean> => {
  const answer = await asking(data, "GET", "/v1/health", null);
  return (answer.body as { readonly build?: string } | null)?.build === build;
};

/**
 * Open the installed window on a socket only it uses. Its authenticated data
 * stream succeeding there proves the embedded page ran, even in versions
 * without test hooks.
 */
const openWindow = async (
  root: string,
  build: string,
  daemon: Watched,
  env: Readonly<Record<string, string>>,
): Promise<Running> => {
  const data = `${root}/data`;
  await until(() => isServing(data, build), `daemon ${build}`, daemon);
  const under = `${root}/window`;
  mkdirSync(under, { recursive: true });
  if (!existsSync(`${under}/credentials`))
    symlinkSync(`${data}/credentials`, `${under}/credentials`);
  const socket = `${under}/daemon.sock`;
  rmSync(socket, { force: true });
  let isDrawn = false;
  const proxy = createServer({ allowHalfOpen: true }, (client) => {
    const upstream = connect({
      path: `${data}/daemon.sock`,
      allowHalfOpen: true,
    });
    let asked = "";
    let heard = "";
    client.on("data", (chunk: Buffer) => {
      if (asked.length < 128) asked += chunk.toString("latin1", 0, 128);
    });
    upstream.on("data", (chunk: Buffer) => {
      if (heard.length < 256) heard += chunk.toString("latin1", 0, 256);
      if (
        asked.startsWith("GET /v1/data/stream ") &&
        heard.startsWith("HTTP/1.1 200 ")
      )
        isDrawn = true;
    });
    client.on("error", () => upstream.destroy());
    upstream.on("error", () => client.destroy());
    client.pipe(upstream);
    upstream.pipe(client);
  });
  await new Promise<void>((ready, failed) => {
    proxy.once("error", failed);
    proxy.listen(socket, ready);
  });
  const window = running(
    [`${root}/${APP}/${BIN}/tend-window`, "--under", under],
    root,
    env,
  );
  const stop = async (): Promise<void> => {
    await window.stop();
    proxy.close();
  };
  try {
    await until(async () => isDrawn, `rendered desktop ${build}`, window);
  } catch (error) {
    await stop();
    throw error;
  }
  console.log(`Window connected to ${build}`);
  return { ...window, stop };
};

const BEFORE_JOBS = `import { defineToolkit, done } from "tend"
import { label } from "../label"

export default defineToolkit({
  id: "lantern", name: label, needs: "Uses the local label.",
  settings: [{
    shownOn: "page", job: "machines", id: "lantern.wick", label: "The lantern's wick", default: "wick",
    control: { kind: "text", trims: true }, refuses: () => null, critical: { why: "it names the wick" },
  }],
  secrets: [], listens: [], words: {}, publishes: {},
  tools: { read: { says: "Reads the label.", input: {}, onlyReads: true, calledBy: "anyone", call: async () => done("label", label) } },
  base: false, supervises: null, skills: [], components: {},
  ...{ results: [] }, ended: async () => {},
})
`;

/** The person's toolkit as the SDK of `version` has it; 0.0.21 added jobs and when a critical setting runs. */
export const toolkitFor = (version: string): string =>
  Bun.semver.order(version, "0.0.21") < 0
    ? BEFORE_JOBS
    : BEFORE_JOBS.replace(
        "defineToolkit({\n",
        "defineToolkit({\n  jobs: [],\n",
      ).replace(
        'why: "it names the wick" }',
        'why: "it names the wick", runs: "later" }',
      );

export const broughtTo = (version: string, personal: Personal): Personal => ({
  ...personal,
  sources: {
    ...personal.sources,
    "toolkits/lantern.ts": toolkitFor(version),
  },
});

type Manifest = {
  readonly version: string;
  readonly notes: string;
  readonly platforms: Readonly<
    Record<string, { readonly signature: string; readonly url?: string }>
  >;
};

const feed = (archive: string, manifest: Manifest) =>
  Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: (request, server) => {
      const { pathname } = new URL(request.url);
      if (pathname === "/update") return new Response(Bun.file(archive));
      if (pathname !== "/latest.json")
        return new Response(null, { status: 404 });
      return Response.json({
        ...manifest,
        platforms: {
          ...manifest.platforms,
          [TARGET]: {
            ...manifest.platforms[TARGET],
            url: `http://127.0.0.1:${server.port}/update`,
          },
        },
      });
    },
  });

const buildOf = async (app: string, version: string): Promise<string> => {
  const found = (
    await run([`${app}/${BIN}/tend-daemon`, "--version"], {}, 30_000)
  ).trim();
  const digest = found.slice(version.length + 1);
  if (
    !found.startsWith(`${version}+`) ||
    (candidateIdOf(found) === null && !/^[0-9a-f]{12}$/.test(digest))
  )
    throw new Error(`expected ${version}, found ${found}`);
  return found;
};

export type Asked = {
  readonly old: string;
  readonly next: string;
  readonly previous: string;
  readonly version: string;
  readonly driver: string;
  readonly systemd: boolean;
};

/** Read the words of the command line, refusing what could not be a rehearsal. */
export const askedOf = (words: readonly string[]): Asked => {
  const [old, next, previous, version, driver, ...options] = words;
  if (
    driver === undefined ||
    options.length > 1 ||
    (options.length === 1 && options[0] !== "--systemd")
  )
    throw new Error("Unexpected desktop upgrade options");
  if (!VERSION.test(previous!) || !VERSION.test(version!))
    throw new Error("invalid release version");
  if (Bun.semver.order(previous!, version!) > 0)
    throw new Error("The proposed version must not go back");
  for (const path of [
    `${old}/${APP}`,
    `${next}/${APP}`,
    `${next}/update.tar.gz`,
    driver,
  ])
    if (!isAbsolute(path) || !existsSync(path))
      throw new Error(`missing fixture: ${path}`);
  return {
    old: realpathSync(old!),
    next: realpathSync(next!),
    previous: previous!,
    version: version!,
    driver: realpathSync(driver),
    systemd: options.length === 1,
  };
};

const requestsAt = async (build: string): Promise<HomeRequests> => {
  const read = await requestsIn(realWorld().files, build);
  if (read.kind === "refused") throw new Error(read.why);
  return read.requests;
};

const updateOf = async (
  asked: Asked,
  after: string,
  env: Readonly<Record<string, string>>,
): Promise<{ readonly key: string; readonly manifest: Manifest }> => {
  const signature = `${asked.next}/signature`;
  const isSigned = existsSync(signature);
  if (asked.systemd !== (isSigned && !MAC))
    throw new Error(
      "The signed Linux rehearsal requires a real systemd user service",
    );
  if (!isSigned) {
    const [key, made] = (
      await run(
        [asked.driver, "sign-fixture", `${asked.next}/update.tar.gz`],
        env,
        90_000,
      )
    ).split("\n");
    return {
      key: key!,
      manifest: {
        version: asked.version,
        notes: after,
        platforms: { [TARGET]: { signature: made! } },
      },
    };
  }
  const manifest = JSON.parse(
    readFileSync(`${asked.next}/latest.json`, "utf8"),
  ) as Manifest;
  if (
    manifest.platforms[TARGET]?.signature !==
    readFileSync(signature, "utf8").trim()
  )
    throw new Error("The feed differs from the detached signature");
  if (manifest.version !== asked.version || manifest.notes !== after)
    throw new Error(
      "The release manifest does not match the installed candidate",
    );
  return { key: readFileSync(`${asked.old}/pubkey`, "utf8").trim(), manifest };
};

const exercise = async (
  root: string,
  asked: Asked,
  closers: Closers,
): Promise<void> => {
  const requests = {
    old: await requestsAt(asked.old),
    next: await requestsAt(asked.next),
  };
  const profile = {
    HOME: root,
    TMPDIR: root,
    XDG_CONFIG_HOME: `${root}/config`,
    XDG_DATA_HOME: `${root}/share`,
    XDG_CACHE_HOME: `${root}/cache`,
    XDG_STATE_HOME: `${root}/state`,
    PATH: process.env.PATH ?? "",
    // A WebKit subprocess can still write Mesa shaders after the test window exits.
    ...(MAC ? {} : { MESA_SHADER_CACHE_DISABLE: "true" }),
  };
  writeFileSync(`${root}/disposable`, "");
  const app = `${root}/${APP}`;
  await cp(`${asked.old}/${APP}`, app, {
    recursive: true,
    verbatimSymlinks: true,
    mode: constants.COPYFILE_FICLONE,
  });
  const before = await buildOf(app, asked.previous);
  const after = await buildOf(`${asked.next}/${APP}`, asked.version);
  const { key, manifest } = await updateOf(asked, after, profile);
  const data = `${root}/data`;
  const command = [
    `${app}/${BIN}/tend-daemon`,
    "--under",
    data,
    "--worktrees",
    `${root}/worktrees`,
    "--code",
    `${app}/${SHARE}/code`,
    "--ships",
    `${app}/${SHARE}/ships`,
  ];
  const service = asked.systemd
    ? await userService(
        root,
        command,
        profile,
        {
          execute: (words) => run(words, profile, 30_000),
          readlink: readlinkSync,
          wait: until,
        },
        closers,
      )
    : supervised(root, command, profile, closers);
  try {
    const marker = { key: "upgrade probe", value: crypto.randomUUID() };
    const files = realWorld().files;
    const old = homeAt(data, requests.old);
    let window = await openWindow(root, before, service.first, profile);
    let daemon: Watched;
    const personal = await (async () => {
      try {
        const saved = (await old.send(old.requests.keep(marker))) as {
          readonly kind: string;
        };
        if (saved.kind !== "done")
          throw new Error("old daemon did not persist the test value");
        const edited = await editPersonal(
          files,
          `${root}/personal`,
          crypto.randomUUID().slice(0, 8),
          toolkitFor(asked.previous),
        );
        const chosen = (await old.send(
          old.requests.writeHere({ id: "code.own", value: edited.folder }),
        )) as { readonly kind: string };
        if (chosen.kind !== "done")
          throw new Error("old daemon refused the personal toolkit folder");
        await loadedPersonal(old, edited, "local");
        const server = feed(`${asked.next}/update.tar.gz`, manifest);
        try {
          process.stdout.write(
            await run(
              [
                asked.driver,
                root,
                asked.previous,
                after,
                String(server.port),
                key,
                asked.systemd ? "--systemd" : String(service.first.pid),
              ],
              profile,
              420_000,
            ),
          );
          daemon = await service.restarted(window);
        } finally {
          await server.stop(true);
        }
        if ((await window.ended()) !== null)
          throw new Error("the original window crashed during the update");
        return broughtTo(asked.version, edited);
      } finally {
        await window.stop();
      }
    })();
    if ((await buildOf(app, asked.version)) !== after)
      throw new Error("installed the wrong build");
    window = await openWindow(root, after, daemon!, profile);
    try {
      const next = homeAt(data, requests.next);
      const restored = (await next.send(
        next.requests.kept({ key: marker.key }),
      )) as { readonly value: unknown };
      if (
        restored.value !== marker.value ||
        (await window.ended()) !== null ||
        (await daemon!.ended()) !== null
      )
        throw new Error(
          "the application did not preserve the original profile",
        );
      await loadedPersonal(next, personal, "local");
      await unchangedPersonal(files, personal, personal.folder);
    } finally {
      await window.stop();
    }
  } finally {
    await service.stop();
  }
  if (!MAC && (await buildOf(`${app}.previous`, asked.previous)) !== before)
    throw new Error("The previous Linux app did not survive the new launch");
  console.log(
    `Upgraded ${before} to ${after} on ${TARGET} and read back the previous value.`,
  );
};

if (import.meta.main)
  await runCheck("desktop-upgrade", async (closers) => {
    const asked = askedOf(process.argv.slice(2));
    const folder = realpathSync(await mkdtemp("/tmp/tend-upgrade-"));
    chmodSync(folder, 0o700);
    closers.push(() =>
      rm(folder, { recursive: true, force: true, maxRetries: 5 }),
    );
    await exercise(folder, asked, closers);
  });

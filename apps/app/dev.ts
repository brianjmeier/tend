import { realpathSync, watch } from "node:fs";
import { userInfo } from "node:os";
import { basename, dirname, join, resolve } from "node:path";

import { HEALTH_PATH } from "../../packages/protocol/src/health";
import {
  appCredential,
  installForCheckout,
  installForHome,
  type System,
} from "../../packages/world/src/install";
import { CREDENTIAL, SOCKET } from "./proxy";

type Env = Readonly<Record<string, string | undefined>>;

export type Asked = {
  readonly env: Env;
  readonly home: string;
  readonly accountHome: string;
  readonly checkout: string;
  readonly system: System;
  readonly leadsTo: (path: string) => string;
};

export type Dev =
  | { readonly kind: "page"; readonly env: Env }
  | {
      readonly kind: "daemon-and-page";
      readonly env: Env;
      readonly daemon: readonly string[];
      readonly socket: string;
      readonly dataDir: string;
    }
  | { readonly kind: "refused"; readonly why: string };

export const leadsTo = (path: string): string => {
  try {
    return realpathSync.native(path);
  } catch {
    const parent = dirname(path);
    return parent === path ? path : join(leadsTo(parent), basename(path));
  }
};

export const devOf = ({
  env,
  home,
  accountHome,
  checkout,
  system,
  leadsTo,
}: Asked): Dev => {
  const told = [env[SOCKET], env[CREDENTIAL]].filter(
    (path) => path !== undefined,
  );
  if (told.length > 0) {
    const paths = told.map(leadsTo);
    for (const one of [home, accountHome]) {
      const installed = installForHome(one, system);
      if (installed.kind === "refused") continue;
      const { dataDir } = installed.install;
      if (paths.some((path) => path.startsWith(`${leadsTo(dataDir)}/`)))
        return {
          kind: "refused",
          why: `${dataDir} is the installed Tend's, and a Tend in development never uses it`,
        };
    }
    return { kind: "page", env };
  }
  const placed = installForCheckout(home, checkout, system);
  if (placed.kind === "refused") return placed;
  const { dataDir, worktrees, socket } = placed.install;
  return {
    kind: "daemon-and-page",
    env: {
      ...env,
      [SOCKET]: socket,
      [CREDENTIAL]: appCredential(placed.install),
    },
    daemon: [
      `${checkout}/apps/daemon/src/tend-daemon.ts`,
      "--under",
      dataDir,
      "--worktrees",
      worktrees,
      "--code",
      checkout,
      "--build",
      "dev",
    ],
    socket,
    dataDir,
  };
};

const answers = (socket: string): Promise<boolean> =>
  fetch(`http://tend.local${HEALTH_PATH}`, { unix: socket }).then(
    (answer) => answer.ok,
    () => false,
  );

export const endedBeforeAnswering = async (
  exited: Promise<number>,
  answered: () => Promise<boolean>,
  pause: () => Promise<void>,
): Promise<number | null> => {
  let ended: number | null = null;
  void exited.then((code) => {
    ended = code === 0 ? 1 : code;
  });
  while (ended === null) {
    if (await answered()) return null;
    await pause();
  }
  return ended;
};

const HELD = [
  "apps/daemon/src",
  "apps/helper/src",
  "apps/pack/src",
  "packages",
  "toolkits/browsers",
  "toolkits/computer",
  "toolkits/databases",
  "toolkits/garden",
  "toolkits/resources",
  "toolkits/servers",
];

export const restartsDaemon = (path: string): boolean =>
  HELD.some((folder) => path.startsWith(`${folder}/`)) &&
  /\.(tsx?|json)$/.test(path) &&
  !/\.test\.tsx?$/.test(path);

export type Child = {
  readonly exited: Promise<number>;
  stop(): void;
  kill(): void;
};

export type Kept = {
  restart(): Promise<void>;
  stop(): Promise<void>;
};

export const keptRunning = (
  start: () => Child,
  say: (words: string) => void,
  patience: () => Promise<void>,
): Kept => {
  let stopped = false;
  let turn = Promise.resolve();
  const begun = (): Child => {
    const child = start();
    void child.exited.then(() => {
      if (current === child && !replacing && !stopped)
        say("The daemon ended. It starts again at the next edit to its code.");
    });
    return child;
  };
  let replacing = false;
  let current = begun();
  const ended = async (): Promise<void> => {
    replacing = true;
    const { exited, stop, kill } = current;
    stop();
    const stopped = exited.then(() => true);
    if (!(await Promise.race([stopped, patience().then(() => false)]))) {
      say("The daemon did not stop when told to, so it was killed.");
      kill();
      await exited;
    }
    replacing = false;
  };
  const next = (act: () => Promise<void>): Promise<void> => {
    turn = turn.then(act);
    return turn;
  };
  let waiting: Promise<void> | null = null;
  return {
    restart: () => {
      waiting ??= next(async () => {
        waiting = null;
        if (stopped) return;
        await ended();
        if (!stopped) current = begun();
      });
      return waiting;
    },
    stop: () => {
      stopped = true;
      return next(ended);
    },
  };
};

const STOPS_WITHIN_MS = 7_000;

const SETTLED_MS = 150;

const onEdits = (checkout: string, act: () => void): void => {
  let waiting: ReturnType<typeof setTimeout> | undefined;
  for (const folder of HELD)
    watch(`${checkout}/${folder}`, { recursive: true }, (_event, file) => {
      if (file === null || !restartsDaemon(`${folder}/${file}`)) return;
      clearTimeout(waiting);
      waiting = setTimeout(act, SETTLED_MS);
    });
};

export const WHILE_HELD = "--while-held";

if (import.meta.main) {
  const checkout = resolve(import.meta.dir, "../..");
  const isHeld = process.argv.includes(WHILE_HELD);
  const dev = devOf({
    env: process.env,
    home: process.env.HOME ?? "",
    accountHome: userInfo().homedir,
    checkout,
    system: process.platform === "darwin" ? "macos" : "other",
    leadsTo,
  });
  if (dev.kind === "refused") {
    console.error(dev.why);
    process.exit(2);
  }
  const guard = Bun.spawn(
    [process.execPath, `${import.meta.dir}/dev-guard.ts`],
    { detached: true, stdio: ["pipe", "ignore", "inherit"] },
  );
  guard.unref();
  const spawned = (command: readonly string[]) => {
    const child = Bun.spawn([...command], {
      cwd: checkout,
      env: { ...dev.env },
      stdio: [isHeld ? "ignore" : "inherit", "inherit", "inherit"],
    });
    guard.stdin.write(`${child.pid}\n`);
    void guard.stdin.flush();
    return child;
  };
  const stops: (() => void)[] = [];
  let stopping = false;
  const stop = (): void => {
    stopping = true;
    for (const one of stops) one();
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  if (isHeld) {
    process.stdin.on("end", stop);
    process.stdin.resume();
  }
  let kept: Kept | null = null;
  if (dev.kind === "daemon-and-page") {
    console.log(`Starting a daemon of this checkout's own in ${dev.dataDir}`);
    let first: Promise<number> | null = null;
    kept = keptRunning(
      () => {
        const daemon = spawned([process.execPath, ...dev.daemon]);
        first ??= daemon.exited;
        return {
          exited: daemon.exited,
          stop: () => daemon.kill("SIGTERM"),
          kill: () => daemon.kill("SIGKILL"),
        };
      },
      (words) => console.log(words),
      () => Bun.sleep(STOPS_WITHIN_MS),
    );
    const { stop: stopDaemon, restart } = kept;
    stops.push(() => void stopDaemon());
    const ended = await endedBeforeAnswering(
      first!,
      () => answers(dev.socket),
      () => Bun.sleep(100),
    );
    if (ended !== null) process.exit(ended);
    if (stopping) {
      await kept.stop();
      process.exit(1);
    }
    onEdits(checkout, () => {
      console.log("The daemon's code changed, so it starts again.");
      void restart();
    });
  }
  const page = spawned([
    `${checkout}/node_modules/.bin/vite`,
    "--config",
    "apps/app/vite.config.ts",
    ...process.argv.slice(2).filter((arg) => arg !== WHILE_HELD),
  ]);
  stops.push(() => page.kill("SIGTERM"));
  const code = await page.exited;
  await kept?.stop();
  process.exit(code);
}

import { resolve } from "node:path";

import { HEALTH_PATH } from "../../packages/protocol/src/health";
import {
  appCredential,
  installForCheckout,
  type System,
} from "../../packages/world/src/install";
import { CREDENTIAL, SOCKET } from "./proxy";

type Env = Readonly<Record<string, string | undefined>>;

export type Asked = {
  readonly env: Env;
  readonly home: string;
  readonly checkout: string;
  readonly system: System;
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

export const devOf = ({ env, home, checkout, system }: Asked): Dev => {
  if (env[SOCKET] !== undefined || env[CREDENTIAL] !== undefined)
    return { kind: "page", env };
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

/** Null once it answers, or the code to exit with when it ended first, by itself or by a signal. */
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

if (import.meta.main) {
  const checkout = resolve(import.meta.dir, "../..");
  const dev = devOf({
    env: process.env,
    home: process.env.HOME ?? "",
    checkout,
    system: process.platform === "darwin" ? "macos" : "other",
  });
  if (dev.kind === "refused") {
    console.error(dev.why);
    process.exit(2);
  }
  const spawned = (command: readonly string[]) =>
    Bun.spawn([...command], {
      cwd: checkout,
      env: { ...dev.env },
      stdio: ["inherit", "inherit", "inherit"],
    });
  const children: ReturnType<typeof spawned>[] = [];
  const stop = (): void => {
    for (const child of children) child.kill("SIGTERM");
  };
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
  if (dev.kind === "daemon-and-page") {
    console.log(`Starting a daemon of this checkout's own in ${dev.dataDir}`);
    const daemon = spawned([process.execPath, ...dev.daemon]);
    children.push(daemon);
    const ended = await endedBeforeAnswering(
      daemon.exited,
      () => answers(dev.socket),
      () => Bun.sleep(100),
    );
    if (ended !== null) process.exit(ended);
  }
  children.push(
    spawned([
      `${checkout}/node_modules/.bin/vite`,
      "--config",
      "apps/app/vite.config.ts",
      ...process.argv.slice(2),
    ]),
  );
  const code = await Promise.race(children.map((child) => child.exited));
  stop();
  await Promise.all(children.map((child) => child.exited));
  process.exit(code);
}

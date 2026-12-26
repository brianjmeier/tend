import assert from "node:assert/strict";
import { dataReader } from "../../../packages/client/src/index";
import { readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";

import { lines } from "../../../packages/programs/src/lines";
import {
  installUnder,
  SOCKET_BYTES,
} from "../../../packages/world/src/install";
import {
  MAIN,
  ORIGIN,
  PROGRAM,
  homeStarted,
  programmed,
  standingIn,
  withoutGitHubSignIn,
} from "../../../tests/tracer/daemon";

export const REPO = resolve(import.meta.dir, "../../..");

export type Daemon = {
  under: string;
  socket: string;
  app: string;
  pid: number;
  readyMs: number;
  exited: Promise<number>;
};

export async function bounded<T>(pending: Promise<T>, ms: number) {
  const failure = Promise.withResolvers<never>();
  const timer = setTimeout(
    () => failure.reject(new Error(`Daemon test exceeded ${ms}ms`)),
    ms,
  );
  try {
    return await Promise.race([pending, failure.promise]);
  } finally {
    clearTimeout(timer);
  }
}

export async function withDaemon<T>(
  program: string,
  home: string,
  run: (daemon: Daemon) => Promise<T>,
  {
    expectedExit = 0,
    timeoutMs,
  }: { expectedExit?: number; timeoutMs?: number } = {},
): Promise<T> {
  if (
    Buffer.byteLength(installUnder(resolve(home, "u")).socket) >= SOCKET_BYTES
  )
    throw Error("Socket path too long");
  const env = await withoutGitHubSignIn(home, {
    PATH: `${dirname(process.execPath)}:/usr/bin:/bin:/usr/sbin:/sbin`,
    TMPDIR: home,
  });
  assert(
    home.startsWith(process.cwd() + "/") &&
      process.cwd() === process.env.TMPDIR &&
      process.cwd() === process.env.HOME,
  );
  assert(program === "bun" || program === home + "/writer");
  const argv = program === "bun" ? [process.execPath, MAIN] : [program];
  const launch = [
    ...argv,
    "--code",
    REPO,
    "--build",
    "reliability",
    "--under",
    resolve(home, "u"),
  ];
  const start = performance.now();
  const child = Bun.spawn(launch, {
    cwd: home,
    env,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "inherit",
  });
  let result: T;
  let code: number;
  try {
    const output = lines(child.stdout);
    const greeting = await bounded(output.next(), 45_000);
    const readyMs = performance.now() - start;
    const under = resolve(home, "u");
    const { socket } = installUnder(under);
    if (greeting.done || !greeting.value.includes(socket))
      throw new Error(
        `Expected listener on ${socket}, got ${greeting.value ?? "EOF"}`,
      );
    const app = await readFile(`${under}/credentials/app`, "utf8");
    const work = run({
      under,
      socket,
      app,
      pid: child.pid,
      readyMs,
      exited: child.exited,
    });
    result = await (timeoutMs ? bounded(work, timeoutMs) : work);
  } finally {
    if (child.exitCode === null) child.kill("SIGTERM");
    const timer = setTimeout(() => child.kill("SIGKILL"), 15_000);
    code = await child.exited;
    clearTimeout(timer);
  }
  if (code !== expectedExit)
    throw new Error(`Expected daemon exit ${expectedExit}, got ${code}`);
  return result;
}

export async function setup(home: string, daemon: Daemon): Promise<string> {
  const program = resolve(home, "stand-in");
  await writeFile(program, PROGRAM, { mode: 0o700 });
  const { socket, app } = daemon;
  await programmed(socket, app, standingIn(program, ["local"]));
  return (await homeStarted(socket, app, "local")).id;
}

export async function follow({ socket, app }: Daemon, timeout = 30_000) {
  const stop = new AbortController();
  const stream = await fetch(ORIGIN + "/v1/data/stream", {
    unix: socket,
    headers: { authorization: "Bearer " + app },
    signal: AbortSignal.any([stop.signal, AbortSignal.timeout(timeout)]),
  });
  assert.equal(stream.status, 200);
  assert(stream.body);
  const reader = lines(stream.body);
  const decode = dataReader();
  async function next() {
    const line = await reader.next();
    assert(!line.done, "The board stream ended");
    const data = decode(line.value);
    if (data.kind === "broken") throw new Error(data.why);
    return data.data;
  }
  return { next, close: () => stop.abort() };
}

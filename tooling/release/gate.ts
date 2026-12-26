import {
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  symlinkSync,
} from "node:fs";
import { AsyncLocalStorage } from "node:async_hooks";
import { join } from "node:path";

import { $ as shell } from "bun";

/** What every release check needs: how it refuses, fails, waits and cleans up. */

/** The request cannot be carried out, and nothing was started. */
export class Refused extends Error {}
/** The check ran and the app did not hold. */
export class Failed extends Error {}
/** One command did not succeed. While waiting, that only means "not yet". */
export class CommandFailed extends Error {}

export type Env = Readonly<Record<string, string | undefined>>;

export const neededIn = (env: Env, name: string): string => {
  const value = env[name];
  if (!value) throw new Refused(`${name} is required`);
  return value;
};

export const needed = (name: string): string => neededIn(process.env, name);

export const isFull = (path: string): boolean => {
  const seen = lstatSync(path, { throwIfNoEntry: false });
  return seen !== undefined && seen.isFile() && seen.size > 0;
};

export const hashOf = (path: string): string =>
  new Bun.CryptoHasher("sha256").update(readFileSync(path)).digest("hex");

/** The checksum file `shasum -c` reads. */
export const writeChecksum = (folder: string, name: string) =>
  Bun.write(
    join(folder, `${name}.sha256`),
    `${hashOf(join(folder, name))}  ${name}\n`,
  );

const VERSION =
  /^(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})$/;

/** Why one version is no update of the other, or null. */
export const refusedVersions = (old: string, next: string): string | null => {
  for (const version of [old, next])
    if (!VERSION.test(version))
      return `${version} is not a version like 0.1.77`;
  return Bun.semver.order(next, old) === 1
    ? null
    : `${next} is not newer than ${old}`;
};

/** Release checks change the machine they run on, so only one that is thrown away will do. */
export const onHostedRunner = () => {
  if (
    process.env["GITHUB_ACTIONS"] !== "true" ||
    process.env["RUNNER_ENVIRONMENT"] !== "github-hosted"
  )
    throw new Refused("a disposable GitHub-hosted runner is required");
};

/** Let another checkout compile into this one's Cargo output, unless it already has its own. */
export const shareCargo = (from: string) => {
  const shared = join(process.cwd(), ".cache/cargo");
  const cargo = join(from, ".cache/cargo");
  mkdirSync(shared, { recursive: true });
  mkdirSync(join(from, ".cache"), { recursive: true });
  if (!lstatSync(cargo, { throwIfNoEntry: false })) symlinkSync(shared, cargo);
};

export type Clock = {
  readonly now: () => number;
  readonly sleep: (ms: number) => Promise<void>;
};
export const realClock: Clock = { now: Date.now, sleep: Bun.sleep };

export type Until = (
  limitMs: number,
  otherwise: string,
  check: () => Promise<boolean> | boolean,
) => Promise<void>;

export const untilOn =
  ({ now, sleep }: Clock): Until =>
  async (limitMs, otherwise, check) => {
    const end = now() + limitMs;
    for (;;) {
      unlessStopped();
      try {
        if (await check()) return;
      } catch (error) {
        if (!(error instanceof CommandFailed)) throw error;
      }
      if (now() >= end) throw new Failed(otherwise);
      await sleep(500);
    }
  };

/** Things to undo when the check ends, latest first. */
export type Closers = (() => unknown)[];

type Child = ReturnType<typeof Bun.spawn>;
const live = new Set<Child>();
const stopped = new AbortController();
/** Set only while undoing, which still runs commands after the check itself was stopped. */
const undoing = new AsyncLocalStorage<true>();

/** Fires once this check was told to stop. */
export const stopSignal = stopped.signal;

/** Throws once this check was told to stop, so that nothing more of it runs. */
export const unlessStopped = (): void => {
  if (stopSignal.aborted && undoing.getStore() === undefined)
    throw stopSignal.reason;
};

/** Bun's shell, for as long as this check was not told to stop. */
export const $ = (...command: Parameters<typeof shell>) => {
  unlessStopped();
  return shell(...command);
};

/** Start a command that ends with the check, if it has not ended by then. */
export const start = <Started extends Child>(spawn: () => Started): Started => {
  unlessStopped();
  const child = spawn();
  live.add(child);
  void child.exited.finally(() => live.delete(child));
  return child;
};

/** A child check may take a while to settle and undo its own work. */
const END_MS = 45_000;

const endAll = async (): Promise<void> => {
  const left = [...live];
  for (const child of left) child.kill();
  const force = setTimeout(() => {
    for (const child of left) child.kill("SIGKILL");
  }, END_MS);
  await Promise.all(left.map((child) => child.exited));
  clearTimeout(force);
};

/** Start a command whose whole output goes to one file, in the order it was said. */
export const logged = (
  command: readonly string[],
  log: string,
  env: Env = process.env,
) => {
  const file = openSync(log, "w", 0o600);
  try {
    return start(() =>
      Bun.spawn([...command], { env, stdio: ["ignore", file, file] }),
    );
  } finally {
    closeSync(file);
  }
};

/** A failed shell command's own words, since its error holds only an exit code. */
const wordsIn = (error: unknown): string =>
  error instanceof shell.ShellError
    ? `${error.message}: ${error.stderr.toString().trim().split("\n").slice(-5).join(" ")}`
    : (error as Error).message;

/** Leave only once everything said has been written, since leaving drops the rest. */
export const leave = async (code: number): Promise<never> => {
  for (const stream of [process.stdout, process.stderr])
    await new Promise<void>((written) => stream.end(() => written()));
  process.exit(code);
};

const SETTLE_MS = 30_000;
const UNDO_MS = 120_000;

/** Run one check, undo what it made however it ends, and exit 2 if it was refused or 1 if it failed. */
export const runCheck = async (
  name: string,
  check: (closers: Closers) => Promise<void>,
): Promise<never> => {
  const closers: Closers = [];
  const overdue = Promise.withResolvers<never>();
  const stop = (signal: string) => {
    if (stopSignal.aborted) return;
    stopped.abort(new Failed(`stopped by ${signal}`));
    for (const child of live) child.kill();
    setTimeout(() => overdue.reject(stopSignal.reason), SETTLE_MS);
  };
  for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"])
    process.on(signal, stop);
  let code = 0;
  try {
    await Promise.race([check(closers), overdue.promise]);
    unlessStopped();
  } catch (caught) {
    const error = stopSignal.aborted ? stopSignal.reason : caught;
    code = error instanceof Refused ? 2 : 1;
    console.error(
      `${name} ${code === 2 ? "refused" : "failed"}: ${wordsIn(error)}`,
    );
  }
  // From here on, being told to stop changes nothing: it is stopping.
  if (!stopSignal.aborted) stopped.abort(new Failed("the check is over"));
  await endAll();
  for (const close of closers.reverse()) {
    const late = Promise.withResolvers<never>();
    const timer = setTimeout(
      () => late.reject(new Failed("gave up on one step that did not end")),
      UNDO_MS,
    );
    try {
      await Promise.race([
        undoing.run(true, async () => close()),
        late.promise,
      ]);
    } catch (error) {
      console.error(`${name}: clean-up: ${wordsIn(error)}`);
      code ||= 1;
    } finally {
      clearTimeout(timer);
    }
  }
  return leave(code);
};

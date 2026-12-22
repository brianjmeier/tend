import {
  closeSync,
  lstatSync,
  mkdirSync,
  openSync,
  readFileSync,
  symlinkSync,
} from "node:fs";
import { join } from "node:path";

import { $ } from "bun";

/** What every release check needs: how it refuses, fails, waits and cleans up. */

/** The request cannot be carried out, and nothing was started. */
export class Refused extends Error {}
/** The check ran and the app did not hold. */
export class Failed extends Error {}
/** One command did not succeed. While waiting, that only means "not yet". */
export class CommandFailed extends Error {}

export const needed = (name: string): string => {
  const value = process.env[name];
  if (!value) throw new Refused(`${name} is required`);
  return value;
};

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

/** Start a command whose whole output goes to one file, in the order it was said. */
export const logged = (
  command: readonly string[],
  log: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
) => {
  const file = openSync(log, "w", 0o600);
  try {
    return Bun.spawn([...command], { env, stdio: ["ignore", file, file] });
  } finally {
    closeSync(file);
  }
};

/** A failed shell command's own words, since its error holds only an exit code. */
const wordsIn = (error: unknown): string =>
  error instanceof $.ShellError
    ? `${error.message}: ${error.stderr.toString().trim().split("\n").slice(-5).join(" ")}`
    : (error as Error).message;

/** Run one check, undo what it made however it ends, and exit 2 if it was refused or 1 if it failed. */
export const runCheck = async (
  name: string,
  check: (closers: Closers) => Promise<void>,
): Promise<never> => {
  const closers: Closers = [];
  const stopped = Promise.withResolvers<never>();
  for (const signal of ["SIGINT", "SIGTERM"] as const)
    process.once(signal, () =>
      stopped.reject(new Failed(`stopped by ${signal}`)),
    );
  let code = 0;
  try {
    await Promise.race([check(closers), stopped.promise]);
  } catch (error) {
    code = error instanceof Refused ? 2 : 1;
    console.error(
      `${name} ${code === 2 ? "refused" : "failed"}: ${wordsIn(error)}`,
    );
  }
  for (const close of closers.reverse())
    try {
      await close();
    } catch (error) {
      console.error(`${name}: clean-up: ${wordsIn(error)}`);
      code ||= 1;
    }
  process.exit(code);
};

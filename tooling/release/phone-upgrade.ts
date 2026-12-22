import {
  closeSync,
  existsSync,
  lstatSync,
  openSync,
  readFileSync,
} from "node:fs";
import { isAbsolute, join } from "node:path";

import { $ } from "bun";

/** What checking an upgrade in place shares between Android and iOS. */

export const PACKAGE = "dev.tend.window";
export const OLD_BOARD = "Amber Grove";
export const NEW_BOARD = "Blue Orchard";

const VERSION =
  /^(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})\.(0|[1-9][0-9]{0,5})$/;
const NUMBER = /^[1-9][0-9]{0,9}$/;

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

export type Release = { readonly version: string; readonly number: string };
export type Asked = { readonly old: Release; readonly next: Release };

export const refusedRequest = ({ old, next }: Asked): string | null => {
  for (const { version } of [old, next])
    if (!VERSION.test(version))
      return `${version} is not a version like 0.1.77`;
  if (Bun.semver.order(next.version, old.version) !== 1)
    return `${next.version} is not newer than ${old.version}`;
  for (const { number } of [old, next])
    if (!NUMBER.test(number)) return `${number} is not a build number`;
  if (Number(next.number) <= Number(old.number))
    return `build number ${next.number} is not above ${old.number}`;
  return null;
};

export const askedFor = (): Asked => {
  const asked: Asked = {
    old: { version: needed("CURRENT"), number: needed("OLD_NUMBER") },
    next: { version: needed("VERSION"), number: needed("BUILD_NUMBER") },
  };
  const why = refusedRequest(asked);
  if (why !== null) throw new Refused(why);
  return asked;
};

/** The old release's own source, whose Home the old app pairs with. */
export const oldSourceFor = ({ old }: Asked): string => {
  const source = needed("BASE_DIR");
  if (
    !isAbsolute(source) ||
    !existsSync(join(source, "tooling/release/mobile-peer.ts"))
  )
    throw new Refused(
      `BASE_DIR must name the absolute source folder of ${old.version}, whose Home the old app pairs with`,
    );
  return source;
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

/** The new Home's board has to stay, not only flash past. */
export const boardStays = async (
  clock: Clock,
  board: () => Promise<boolean>,
): Promise<void> => {
  await untilOn(clock)(
    60_000,
    `the upgraded app never displayed ${NEW_BOARD}`,
    board,
  );
  await clock.sleep(1000);
  if (!(await board()))
    throw new Failed(`${NEW_BOARD} disappeared after the first frame`);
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

/** Log lines with a link in them could hold the one-time pairing code. */
export const safeLines = (log: string, wanted: RegExp, most: number) =>
  log
    .split("\n")
    .filter((line) => wanted.test(line) && !line.includes("://"))
    .slice(-most)
    .map((line) => line.slice(0, 300));

/** The old app pairs with the old release's Home, and the upgraded one finds the current one. */
export const homes = (
  {
    sources,
    folder,
    tls,
  }: {
    /** The two releases' source folders, each with its own Home for a phone to pair with. */
    readonly sources: Readonly<Record<"old" | "new", string>>;
    /** Made by the old Home, and kept for the new one. */
    readonly folder: string;
    /** Where the certificate the phone trusts is, if it takes no cleartext. */
    readonly tls: string | null;
  },
  until: Until,
  say: (words: string) => void,
  closers: Closers,
) => {
  const log = `${folder}.log`;
  const wrote = (name: string) => isFull(join(folder, name));
  const start = async (step: "old" | "new") => {
    const peer = join(sources[step], "tooling/release/mobile-peer.ts");
    const child = logged(["bun", peer, folder, step, tls ?? ""], log);
    const stop = async () => {
      child.kill();
      await child.exited;
    };
    closers.push(stop);
    const reaches = (name: string) => () => {
      if (child.exitCode !== null || child.signalCode !== null)
        throw new Failed("the pairing fixture stopped before the check ended");
      return wrote(`${step}.${name}`);
    };
    await until(
      45_000,
      `the ${step} pairing fixture did not become ready`,
      reaches("ready"),
    );
    const connected = async () => {
      await until(
        75_000,
        `the ${step} app did not authenticate and open the board stream`,
        reaches("connected"),
      );
      if (step === "new" && read("old.connected") !== read("new.connected"))
        throw new Failed("the device identity changed");
      say(`the ${step} app authenticated and opened its board stream`);
    };
    return { stop, connected };
  };
  const read = (name: string) => readFileSync(join(folder, name), "utf8");
  const reports = () =>
    existsSync(log)
      ? safeLines(
          readFileSync(log, "utf8"),
          /^([0-9TZ:.-]+ (relay|phone)|error|[A-Za-z]*Error): /,
          30,
        )
      : [];
  return { folder, start, wrote, read, reports };
};
export type Homes = ReturnType<typeof homes>;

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

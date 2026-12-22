import { existsSync, readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";

import {
  type Clock,
  type Closers,
  Failed,
  isFull,
  logged,
  needed,
  Refused,
  refusedVersions,
  type Until,
  untilOn,
} from "./gate";

/** What checking an upgrade in place shares between Android and iOS. */

export const PACKAGE = "dev.tend.window";
export const OLD_BOARD = "Amber Grove";
export const NEW_BOARD = "Blue Orchard";

const NUMBER = /^[1-9][0-9]{0,9}$/;

export type Release = { readonly version: string; readonly number: string };
export type Asked = { readonly old: Release; readonly next: Release };

export const refusedRequest = ({ old, next }: Asked): string | null => {
  const why = refusedVersions(old.version, next.version);
  if (why !== null) return why;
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

/** A page has to stay, not only flash past. */
export const stays = async (
  clock: Clock,
  limitMs: number,
  words: { readonly never: string; readonly lost: string },
  shown: () => Promise<boolean>,
): Promise<void> => {
  await untilOn(clock)(limitMs, words.never, shown);
  await clock.sleep(1000);
  if (!(await shown())) throw new Failed(words.lost);
};

/** The old app starts where it can be paired. */
export const pairingStays = (
  clock: Clock,
  limitMs: number,
  shown: () => Promise<boolean>,
): Promise<void> =>
  stays(
    clock,
    limitMs,
    {
      never: "the old app never showed its pairing page",
      lost: "the old app lost its pairing page",
    },
    shown,
  );

/** The upgraded app shows what only the new Home has. */
export const boardStays = (
  clock: Clock,
  shown: () => Promise<boolean>,
): Promise<void> =>
  stays(
    clock,
    60_000,
    {
      never: `the upgraded app never displayed ${NEW_BOARD}`,
      lost: `${NEW_BOARD} disappeared after the first frame`,
    },
    shown,
  );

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
      150_000,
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

import type { Command, Files, Output } from "../../../packages/world/src/index";
import { FACES } from "./app";
import { DRIVER } from "./mac-driver";

const ended = (code: number, words: string): Output => ({
  exit: { kind: "code", code },
  stdout: new Uint8Array(),
  stderr: new TextEncoder().encode(words),
});

export type Fetched =
  "downloads" | "is offline" | "is another file" | "does not unpack";

const PINNED = new TextEncoder().encode("the pinned archive");

/** Where a build keeps the archive it fetched. */
export const archiveOf = (repo: string): string =>
  `${repo}/.cache/tend/cua-driver/${DRIVER.sha256}/driver.tar.gz`;

/** Stands in for the programs that fetch, check and unpack cua-driver. */
export const driverFetched = async (
  files: Files,
  cmd: Command,
  how: Fetched,
): Promise<Output | null> => {
  const after = (flag: string): string => cmd.args[cmd.args.indexOf(flag) + 1]!;
  if (cmd.program === "/usr/bin/curl") {
    if (how === "is offline") return ended(6, "no network");
    await files.writeAtomic(
      after("--output"),
      how === "is another file" ? new TextEncoder().encode(how) : PINNED,
    );
    return ended(0, "");
  }
  if (cmd.program === "/usr/bin/shasum") {
    const [, digest, path] =
      /^([0-9a-f]{64}) {2}(.+)\n$/.exec(new TextDecoder().decode(cmd.stdin)) ??
      [];
    if (digest !== DRIVER.sha256 || path === undefined)
      return ended(1, "no properly formatted checksum lines found");
    return ended(Bun.deepEquals(await files.read(path), PINNED) ? 0 : 1, "");
  }
  if (cmd.program === "/usr/bin/tar" && cmd.args.includes(DRIVER.program)) {
    if (how === "does not unpack") return ended(1, "no space left");
    for (const path of [DRIVER.program, ...DRIVER.words])
      await files.writeAtomic(
        `${after("-C")}/${path}`,
        new TextEncoder().encode(path),
      );
    return ended(0, "");
  }
  return null;
};

export const writePinned = (files: Files, repo: string): Promise<void> =>
  files.writeAtomic(archiveOf(repo), PINNED);

export const writeFaces = async (files: Files, repo: string): Promise<void> => {
  for (const colour of Object.values(FACES))
    await files.writeAtomic(
      `${repo}/native/computer/acting/tendy-${colour}.webp`,
      new TextEncoder().encode(colour),
    );
};

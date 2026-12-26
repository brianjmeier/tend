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

/** What the played toolchain makes of the computer use helper. */
export type HelperBuilt =
  | "builds"
  | "does not build"
  | "links for good"
  | "wants a newer macOS"
  | "cannot be read";

const FRAMEWORKS = "/System/Library/Frameworks";

/** The helper is what it was linked with, so that reading it back says how it was asked for. */
const linked = (args: readonly string[], how: HelperBuilt): string => {
  const asked = args[args.indexOf("-target") + 1]!.replace(/^.*macosx/, "");
  const newer = "LightweightCodeRequirements";
  const isWeak = args.join(" ").includes(`-weak_framework -Xlinker ${newer}`);
  return [
    "Load command 0",
    "      cmd LC_BUILD_VERSION",
    `    minos ${how === "wants a newer macOS" ? "26.0" : asked}`,
    "Load command 1",
    "          cmd LC_LOAD_DYLIB",
    `         name ${FRAMEWORKS}/AppKit.framework/Versions/C/AppKit (offset 24)`,
    "Load command 2",
    `          cmd ${isWeak && how !== "links for good" ? "LC_LOAD_WEAK_DYLIB" : "LC_LOAD_DYLIB"}`,
    `         name ${FRAMEWORKS}/${newer}.framework/Versions/A/${newer} (offset 24)`,
  ].join("\n");
};

/** Stands in for the programs that build the computer use helper and read it back. */
export const helperBuilt = async (
  files: Files,
  { program, args }: Command,
  how: HelperBuilt,
): Promise<Output | null> => {
  if (program === "/usr/bin/swiftc") {
    if (how === "does not build") return ended(1, "swift build failed");
    await files.writeProgram(
      args.at(-1)!,
      new TextEncoder().encode(linked(args, how)),
    );
    return ended(0, "");
  }
  if (program !== "/usr/bin/otool") return null;
  if (how === "cannot be read") return ended(1, "not an object file");
  return { ...ended(0, ""), stdout: await files.read(args.at(-1)!) };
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

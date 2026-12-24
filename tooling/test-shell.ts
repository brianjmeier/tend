import { builtAndLinted, SHELL_MANIFEST } from "./lint-shell";
import { run } from "./toolchain";
import { withCargoCache } from "./worktree-cache";

/** The window's lints and Rust tests, and the seal and kept tests that run its page in real windows. */

const BUN = process.execPath;
const CARGO_TEST = ["cargo", "test", ...SHELL_MANIFEST];

/** Run commands together and give the first failure, in the order they are written. */
const together = async (
  commands: readonly (readonly string[])[],
): Promise<number> =>
  (await Promise.all(commands.map(run))).find((code) => code !== 0) ?? 0;

export const testShell = (args: readonly string[]): Promise<number> =>
  withCargoCache(
    async () =>
      (await builtAndLinted()) || (await run([...CARGO_TEST, ...args])),
  );

/** With names, only those windows are tested, and the kept tests are left out. */
export const testSeal = (windows: readonly string[]): Promise<number> =>
  withCargoCache(
    async () =>
      (await together([
        [BUN, "run", "build:page"],
        [BUN, "native/shell/tests/seal/build.ts"],
        [
          ...[BUN, "build", "native/shell/tests/kept/starts.ts"],
          ...["--format=iife", "--target=browser"],
          "--outfile=.cache/seal/kept.js",
        ],
      ])) ||
      (await run([BUN, "tooling/check-built.ts", ".cache/seal/framing.js"])) ||
      (await run(
        windows.length > 0
          ? [...CARGO_TEST, "--test", "seal", "--", ...windows]
          : [
              ...[...CARGO_TEST, "--no-fail-fast"],
              ...["--test", "seal", "--test", "kept"],
            ],
      )),
  );

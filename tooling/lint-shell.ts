import { run } from "./toolchain";
import { withCargoCache } from "./worktree-cache";

/** Lints the window's Rust with clippy once its page is built. `bun run check clippy` runs this alone, and `bun run test shell` before its tests. */

const BUN = process.execPath;

export const SHELL_MANIFEST = ["--manifest-path", "native/shell/Cargo.toml"];

// Its macOS code is compiled only on a Mac, so the Mac's shell run lints it.
const CARGO_CLIPPY = [
  ...["cargo", "clippy", ...SHELL_MANIFEST],
  ...["--all-targets", "--", "-D", "warnings"],
];

/** Builds the page, then lints, on whatever Cargo cache the caller holds. */
export const builtAndLinted = async (): Promise<number> =>
  (await run([BUN, "run", "build:page"])) || (await run(CARGO_CLIPPY));

if (import.meta.main) process.exitCode = await withCargoCache(builtAndLinted);

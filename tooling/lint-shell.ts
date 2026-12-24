import { REPO_ROOT, run, withBunOnPath } from "./toolchain";
import { withCargoCache } from "./worktree-cache";

/** Lints the window's Rust with clippy once its page is built. `bun run check clippy` runs this alone, and `bun run test shell` before its tests. */

const BUN = process.execPath;

export const SHELL_MANIFEST = ["--manifest-path", "native/shell/Cargo.toml"];

// Its macOS code is compiled only on a Mac, so the Mac's shell run lints it.
const CARGO_CLIPPY = [
  ...["cargo", "clippy", ...SHELL_MANIFEST],
  ...["--all-targets", "--", "-D", "warnings"],
];

const CLIPPY_MISSING =
  "clippy is not installed for this Rust. Install the Rust mise.toml names with `mise install`, or add clippy with `rustup component add clippy`.";

const hasClippy = (): boolean =>
  Bun.spawnSync(["cargo", "clippy", "--version"], {
    cwd: REPO_ROOT,
    env: withBunOnPath(),
    stdout: "ignore",
    stderr: "ignore",
  }).exitCode === 0;

/** Builds the page, then lints, on whatever Cargo cache the caller holds. */
export const builtAndLinted = async (): Promise<number> => {
  if (!hasClippy()) {
    console.error(CLIPPY_MISSING);
    return 1;
  }
  return (await run([BUN, "run", "build:page"])) || (await run(CARGO_CLIPPY));
};

if (import.meta.main) process.exitCode = await withCargoCache(builtAndLinted);

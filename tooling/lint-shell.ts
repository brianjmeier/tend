import { REPO_ROOT, run, withBunOnPath } from "./toolchain";
import { withCargoCache } from "./worktree-cache";

const BUN = process.execPath;

export const SHELL_MANIFEST = ["--manifest-path", "native/shell/Cargo.toml"];

const clippyOn = (...targets: readonly string[]): readonly string[] => [
  ...["cargo", "clippy", ...SHELL_MANIFEST],
  ...[...targets, "--", "-D", "warnings"],
];

const LINT_WINDOW = clippyOn("--all-targets");
const LINT_SEAL_AND_KEPT = clippyOn("--test", "seal", "--test", "kept");

const CLIPPY_MISSING =
  "clippy is not installed for this Rust. Install the Rust mise.toml names with `mise install`, or add clippy with `rustup component add clippy`.";

const hasClippy = (): boolean =>
  Bun.spawnSync(["cargo", "clippy", "--version"], {
    cwd: REPO_ROOT,
    env: withBunOnPath(),
    stdout: "ignore",
    stderr: "ignore",
  }).exitCode === 0;

export const builtAndLinted = async (): Promise<number> => {
  if (!hasClippy()) {
    console.error(CLIPPY_MISSING);
    return 1;
  }
  return (
    (await run([BUN, "run", "build:page"])) ||
    (await run(LINT_WINDOW)) ||
    (await run(LINT_SEAL_AND_KEPT))
  );
};

if (import.meta.main) process.exitCode = await withCargoCache(builtAndLinted);

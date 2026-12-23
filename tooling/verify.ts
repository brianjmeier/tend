import {
  durationWords,
  everyChange,
  failureExcerpt,
  LOGS,
  type Outcome,
  outputOf,
  REPO_ROOT,
  runStep,
  type Step,
  words,
} from "./checks";
import { isShipped } from "./shipped";
import { ensurePinnedBun } from "./toolchain";

/** Check, then test, then whatever else the change touches. */

export type Scope =
  | { readonly kind: "touched" }
  | { readonly kind: "all" }
  | { readonly kind: "fast" }
  | { readonly kind: "changed"; readonly since: string | null };

export type Options = { readonly scope: Scope; readonly verbose: boolean };

export const USAGE = `Usage: bun run verify [options]

Runs bun run check, then bun run test, then the words check and the shell, seal
and Computer Use tests where the change since origin/main touches them. Each
step keeps its whole output under ${LOGS}/.

  --all             Shell, seal and Computer Use tests whatever changed
  --fast            Checks and bun run test suite only
  --changed [ref]   Checks and the tests a change since ref reaches only
  --verbose         Print the whole output of every step
  -h, --help        Show this help

Run one check or suite alone with bun run check <name> or bun run test <name>.
`;

const SEAL_PATHS = [
  "native/shell/tauri.conf.json",
  "native/shell/tauri.ios.conf.json",
  "native/shell/tauri.android.conf.json",
  "native/shell/src/frames.js",
  "native/shell/src/window.rs",
  "native/shell/src/overlay.rs",
  "apps/app/src/descriptions/region-kinds/framing.ts",
  "apps/app/src/descriptions/region-kinds/page-frame.tsx",
  "apps/app/index.html",
  "packages/protocol/src/page-contract.json",
] as const;

const SEAL_PREFIXES = [
  "native/shell/tests/seal/",
  "native/shell/tests/kept/",
] as const;

/** What a change needs beside the checks and tests every change gets. */
export const inferredSuites = (
  changedFiles: readonly string[],
  platform: string = process.platform,
): {
  readonly shell: boolean;
  readonly seal: boolean;
  readonly computer: boolean;
  readonly words: boolean;
} => ({
  shell: changedFiles.some((file) => file.startsWith("native/shell/")),
  seal: changedFiles.some(
    (file) =>
      SEAL_PATHS.includes(file as (typeof SEAL_PATHS)[number]) ||
      SEAL_PREFIXES.some((prefix) => file.startsWith(prefix)),
  ),
  computer:
    platform === "darwin" &&
    changedFiles.some((file) => file.startsWith("native/computer/")),
  words: changedFiles.some(isShipped),
});

/** The options, or null when help was asked for. */
export const optionsOf = (argv: readonly string[]): Options | null => {
  let scope: Scope = { kind: "touched" };
  let verbose = false;
  for (let at = 0; at < argv.length; at += 1) {
    const arg = argv[at]!;
    if (arg === "-h" || arg === "--help") return null;
    if (arg === "--verbose") verbose = true;
    else if (arg === "--all") scope = { kind: "all" };
    else if (arg === "--fast") scope = { kind: "fast" };
    else if (arg.startsWith("--changed=") && arg !== "--changed=")
      scope = { kind: "changed", since: arg.slice("--changed=".length) };
    else if (arg === "--changed") {
      const next = argv[at + 1];
      const since = next === undefined || next.startsWith("-") ? null : next;
      if (since !== null) at += 1;
      scope = { kind: "changed", since };
    } else throw new Error(`Unknown verify option: ${arg}\n\n${USAGE}`);
  }
  return { scope, verbose };
};

type Git = (
  args: readonly string[],
) => Promise<{ readonly code: number; readonly output: string }>;

// A base git cannot compare with stops the run: counted as nothing changed, it
// would leave out the checks a change needs.
export const changedFiles = async (
  base: string,
  git: Git,
): Promise<readonly string[]> => {
  const listed = async (
    args: readonly string[],
  ): Promise<readonly string[]> => {
    const { code, output } = await git(args);
    if (code !== 0)
      throw new Error(
        `cannot tell what changed since ${base}: ${output.trim()}`,
      );
    return output
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "");
  };
  const chunks = await Promise.all([
    listed(["diff", "--name-only", `${base}...HEAD`]),
    listed(["diff", "--name-only", "HEAD"]),
    listed(["ls-files", "--others", "--exclude-standard"]),
  ]);
  return [...new Set(chunks.flat())];
};

const git: Git = (args) => outputOf(["git", ...args]);
const gitLine = async (args: readonly string[]): Promise<string> => {
  const { code, output } = await git(args);
  return code === 0 ? output.trim() : "";
};

const changedHere = async (): Promise<readonly string[]> => {
  for (const base of ["origin/main", "main"])
    if ((await gitLine(["rev-parse", "--verify", base])) !== "")
      return changedFiles(base, git);
  return changedFiles("HEAD", git);
};

const NO_EXTRAS = { shell: false, seal: false, computer: false, words: false };

const extrasOf = async (scope: Scope): Promise<typeof NO_EXTRAS> => {
  if (scope.kind === "fast" || scope.kind === "changed") return NO_EXTRAS;
  const touched = inferredSuites(await changedHere());
  return scope.kind === "touched"
    ? touched
    : {
        words: touched.words,
        shell: true,
        seal: true,
        computer: process.platform === "darwin",
      };
};

const testStep = (...args: readonly string[]): Step => ({
  name: ["test", ...args].join(" "),
  command: [process.execPath, "tooling/tests.ts", ...args],
});

const testsOf = (scope: Scope): Step => {
  if (scope.kind === "fast") return testStep("suite");
  if (scope.kind !== "changed") return testStep();
  const since = scope.since === null ? "" : `=${scope.since}`;
  return { ...testStep(`--changed${since}`), name: "test changed" };
};

if (import.meta.main) {
  await ensurePinnedBun();
  let options: Options | null;
  let extras: typeof NO_EXTRAS;
  try {
    options = optionsOf(process.argv.slice(2));
    if (options === null) {
      console.log(USAGE);
      process.exit(0);
    }
    extras = await extrasOf(options.scope);
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }

  const started = performance.now();
  const [head, branch, rustc] = await Promise.all([
    gitLine(["rev-parse", "HEAD"]),
    gitLine(["branch", "--show-current"]),
    Bun.which("rustc") === null ? null : outputOf(["rustc", "--version"]),
  ]);
  const rust =
    rustc?.code === 0
      ? rustc.output.trim().split(" ").slice(0, 2).join(" ")
      : "rustc unavailable";
  console.log(`HEAD ${head}${branch === "" ? "" : ` (${branch})`}`);
  console.log(`bun ${Bun.version} · ${rust} · logs ${LOGS}\n`);

  const outcomes: Outcome[] = await Promise.all(
    [...everyChange, ...(extras.words ? [words] : [])].map(runStep),
  );
  // One at a time: the seal's windows need a machine that is not full of tests.
  for (const step of [
    testsOf(options.scope),
    ...(["computer", "seal", "shell"] as const)
      .filter((name) => extras[name])
      .map((name) => testStep(name)),
  ])
    outcomes.push(await runStep(step));

  const failed = outcomes.filter((one) => one.code !== 0);
  console.log("");
  for (const { name, code, logPath, output } of options.verbose
    ? outcomes
    : failed)
    console.log(
      options.verbose
        ? `=== ${name} ===\n${output}`
        : `--- ${name} failed (exit ${code}) · ${logPath} ---\n${failureExcerpt(output)}\n`,
    );
  const [end, status] = await Promise.all([
    gitLine(["rev-parse", "HEAD"]),
    git(["status", "--short"]),
  ]);
  const changed = status.output.split("\n").filter((line) => line !== "");
  console.log(
    changed.length === 0
      ? "Tree: clean"
      : `Tree: ${changed.length} changed or untracked\n${changed.slice(0, 15).join("\n")}${changed.length > 15 ? `\n… and ${changed.length - 15} more` : ""}`,
  );
  console.log(
    `END ${end} (${end === head ? "unchanged" : `MOVED from ${head}`}) · total ${durationWords(performance.now() - started)} · ${failed.length === 0 ? "ALL PASSED" : `${failed.length} FAILED (${failed.map((one) => one.name).join(", ")})`}`,
  );
  if (failed.length > 0) process.exitCode = 1;
}

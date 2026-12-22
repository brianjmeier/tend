import { mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";

import { isShipped } from "./shipped";
import { prepareSeal, runPreparedSeal } from "./test-seal";
import { ensurePinnedBun, withBunOnPath } from "./toolchain";
import {
  publishCargoCache,
  seedCargoCache,
  seedTimingsCache,
} from "./worktree-cache";

const REPO_ROOT = resolve(import.meta.dir, "..");
const DEFAULT_TIMINGS = ".cache/tend/test-timings.json";
const DEFAULT_LOG_DIR = ".cache/tend/verify/latest";

export type TestScope = "none" | "changed" | "fast" | "full";

export type VerifyOptions = {
  readonly scope: TestScope;
  readonly changedRef: string | null;
  readonly auto: boolean;
  readonly autoBase: string | null;
  readonly shell: boolean;
  readonly seal: boolean;
  readonly computer: boolean;
  readonly words: boolean;
  readonly verbose: boolean;
  readonly help: boolean;
  readonly logDir: string;
};

export type StepOutcome = {
  readonly name: string;
  readonly code: number;
  readonly ms: number;
  readonly detail: string;
  readonly logPath: string;
  readonly output: string;
};

export const USAGE = `Usage: bun run verify [options]

Runs Tend's checks in parallel with pinned Bun and Rust toolchains, worktree
cache seeding, concise summary output, and per-step logs under .cache/tend/verify/.

Presets & test scope:
  (default)          Static gates + full Bun test suite (suite + lane)
  --gates            Static gates only (check-types, check-deps, check-lint, check-format)
  --fast             Static gates + non-tracer Bun test suite (16,000+ tests)
  --changed [ref]    Static gates + only test files affected by changes (default: HEAD/main)
  --auto [base]      Static gates + full test suite + shell/seal/computer/words if touched since base
  --all              Static gates + full test suite + test:shell + test:seal (+ test:computer on macOS)

Extra suites:
  --shell            Also run bun run test:shell
  --seal             Also run bun run test:seal
  --computer         Also run bun run test:computer
  --words            Also run bun run check-words, which needs a signed-in claude

Output:
  --log-dir <path>   Directory for per-step logs (default: ${DEFAULT_LOG_DIR})
  --verbose          Print full output of each step instead of concise summary
  -h, --help         Show this help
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

export const parseVerifyArgs = (
  argv: readonly string[],
  platform: string = process.platform,
): VerifyOptions => {
  let scope: TestScope = "full";
  let changedRef: string | null = null;
  let auto = false;
  let autoBase: string | null = null;
  let shell = false;
  let seal = false;
  let computer = false;
  let words = false;
  let verbose = false;
  let help = false;
  let logDir = DEFAULT_LOG_DIR;

  const nextValue = (index: number): string | null => {
    const candidate = argv[index + 1];
    return candidate !== undefined && !candidate.startsWith("-")
      ? candidate
      : null;
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i]!;
    if (arg === "-h" || arg === "--help") {
      help = true;
    } else if (arg === "--gates" || arg === "--no-tests") {
      scope = "none";
    } else if (arg === "--fast" || arg === "--suite") {
      scope = "fast";
    } else if (arg === "--changed") {
      scope = "changed";
      const ref = nextValue(i);
      if (ref !== null) {
        changedRef = ref;
        i += 1;
      }
    } else if (arg.startsWith("--changed=")) {
      scope = "changed";
      const ref = arg.slice("--changed=".length).trim();
      changedRef = ref === "" ? null : ref;
    } else if (arg === "--auto") {
      auto = true;
      const base = nextValue(i);
      if (base !== null) {
        autoBase = base;
        i += 1;
      }
    } else if (arg.startsWith("--auto=")) {
      auto = true;
      const base = arg.slice("--auto=".length).trim();
      autoBase = base === "" ? null : base;
    } else if (arg === "--shell") {
      shell = true;
    } else if (arg === "--seal") {
      seal = true;
    } else if (arg === "--computer") {
      computer = true;
    } else if (arg === "--words") {
      words = true;
    } else if (arg === "--all") {
      scope = "full";
      shell = true;
      seal = true;
      computer = platform === "darwin";
    } else if (arg === "--verbose") {
      verbose = true;
    } else if (arg === "--log-dir") {
      const value = nextValue(i);
      if (value === null) throw new Error("--log-dir requires a path");
      logDir = value;
      i += 1;
    } else if (arg.startsWith("--log-dir=")) {
      const value = arg.slice("--log-dir=".length).trim();
      if (value === "") throw new Error("--log-dir requires a path");
      logDir = value;
    } else {
      throw new Error(`Unknown verify option: ${arg}\n\n${USAGE}`);
    }
  }

  return {
    scope,
    changedRef,
    auto,
    autoBase,
    shell,
    seal,
    computer,
    words,
    verbose,
    help,
    logDir,
  };
};

export const summarizeStepOutput = (
  name: string,
  output: string,
  code: number,
): string => {
  const lines = output
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line !== "");
  if (name === "test" || name === "test:fast" || name === "test:changed") {
    let pass = 0;
    let fail = 0;
    let skip = 0;
    let files = 0;
    for (const line of lines) {
      const p = /^(\d[\d,]*)\s+pass$/.exec(line);
      if (p !== null) pass += Number(p[1]!.replaceAll(",", ""));
      const f = /^(\d[\d,]*)\s+fail$/.exec(line);
      if (f !== null) fail += Number(f[1]!.replaceAll(",", ""));
      const s = /^(\d[\d,]*)\s+skip$/.exec(line);
      if (s !== null) skip += Number(s[1]!.replaceAll(",", ""));
      const r = /^Ran\s+\d[\d,]*\s+tests\s+across\s+(\d[\d,]*)\s+files?\./.exec(
        line,
      );
      if (r !== null) files += Number(r[1]!.replaceAll(",", ""));
    }
    if (files > 0 || pass > 0 || fail > 0) {
      const skipPart = skip > 0 ? `, ${skip} skip` : "";
      return `${pass.toLocaleString("en-US")} pass, ${fail.toLocaleString("en-US")} fail${skipPart} (${files.toLocaleString("en-US")} files)`;
    }
  }
  if (name === "test:seal") {
    const sealed = lines.filter((line) =>
      /^(mac|ios|open|overlay|layout|force quit)/.test(line),
    );
    if (sealed.length > 0) return sealed.join(" · ");
  }
  if (name === "test:shell") {
    const results = lines.filter((line) => line.startsWith("test result:"));
    if (results.length > 0) return results.at(-1)!;
  }
  if (code !== 0) {
    const failLine = lines.find(
      (line) =>
        line.startsWith("(fail)") ||
        line.startsWith("✗") ||
        line.includes("error:") ||
        line.includes("Error:"),
    );
    if (failLine !== undefined) return failLine.slice(0, 120);
  }
  const last = lines.at(-1) ?? "";
  return last.replace(/^✓\s*/, "").slice(0, 120);
};

export const formatDuration = (ms: number): string =>
  ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(2)}s`;

export const failureExcerpt = (
  output: string,
  maxLines: number = 30,
): string => {
  const lines = output.split("\n").filter((line) => line.trim() !== "");
  const failing = lines.filter((line) =>
    /^\(fail\)|^✗|^error\b|^Error:|\bfail\b|FAIL|NOT sealed|NOT laid out|NOT kept|\|\s*red\s*\|$|:\s*red$/.test(
      line.trim(),
    ),
  );
  const picked =
    failing.length > 0 ? failing.slice(0, maxLines) : lines.slice(-maxLines);
  return picked.join("\n");
};

const runText = async (
  cmd: readonly string[],
  env: Record<string, string | undefined>,
): Promise<{ readonly code: number; readonly output: string }> => {
  const proc = Bun.spawn([...cmd], {
    cwd: REPO_ROOT,
    env,
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, code] = await Promise.all([
    new Response(proc.stdout).text(),
    new Response(proc.stderr).text(),
    proc.exited,
  ]);
  return { code, output: `${stdout}${stderr}` };
};

const gitLine = async (
  args: readonly string[],
  env: Record<string, string | undefined>,
): Promise<string> => {
  const res = await runText(["git", ...args], env);
  return res.code === 0 ? res.output.trim() : "";
};

type Git = (
  args: readonly string[],
) => Promise<{ readonly code: number; readonly output: string }>;

// A base git cannot compare with stops the run: counted as nothing changed, it
// would leave out the checks --auto is trusted to add.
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
        `--auto cannot tell what changed since ${base}: ${output.trim()}`,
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

const detectChangedFiles = async (
  base: string | null,
  env: Record<string, string | undefined>,
): Promise<readonly string[]> => {
  const resolvedBase =
    base ??
    ((await gitLine(["rev-parse", "--verify", "origin/main"], env)) !== ""
      ? "origin/main"
      : (await gitLine(["rev-parse", "--verify", "main"], env)) !== ""
        ? "main"
        : "HEAD");
  return await changedFiles(resolvedBase, (args) =>
    runText(["git", ...args], env),
  );
};

const recordStep = async (
  name: string,
  started: number,
  code: number,
  output: string,
  logDirAbs: string,
): Promise<StepOutcome> => {
  const ms = performance.now() - started;
  const safeName = name.replaceAll(":", "-");
  const logPath = join(logDirAbs, `${safeName}.log`);
  await writeFile(logPath, output);
  const detail = summarizeStepOutput(name, output, code);
  return { name, code, ms, detail, logPath, output };
};

const runStep = async (
  name: string,
  cmd: readonly string[],
  env: Record<string, string | undefined>,
  logDirAbs: string,
): Promise<StepOutcome> => {
  const started = performance.now();
  const { code, output } = await runText(cmd, env);
  return recordStep(name, started, code, output, logDirAbs);
};

const printStepLine = (outcome: StepOutcome): void => {
  const badge = outcome.code === 0 ? "PASS" : "FAIL";
  const time = formatDuration(outcome.ms).padStart(7);
  console.log(
    `  ${badge}  ${outcome.name.padEnd(14)} ${time}  ${outcome.detail}`,
  );
};

if (import.meta.main) {
  await ensurePinnedBun();

  let options: VerifyOptions;
  try {
    options = parseVerifyArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exit(2);
  }
  if (options.help) {
    console.log(USAGE);
    process.exit(0);
  }

  const startedAll = performance.now();
  const env = withBunOnPath();
  const logDirAbs = resolve(REPO_ROOT, options.logDir);
  await mkdir(logDirAbs, { recursive: true });

  const [headStart, branch, rustcOut] = await Promise.all([
    gitLine(["rev-parse", "HEAD"], env),
    gitLine(["branch", "--show-current"], env),
    Bun.which("rustc", { PATH: env.PATH }) === null
      ? null
      : runText(["rustc", "--version"], env),
  ]);
  const rustcLabel =
    rustcOut?.code === 0
      ? rustcOut.output.trim().split(" ").slice(0, 2).join(" ")
      : "rustc unavailable";
  const branchSuffix = branch !== "" ? ` (${branch})` : "";
  console.log(`HEAD ${headStart}${branchSuffix}`);
  console.log(`bun ${Bun.version} · ${rustcLabel} · logs ${options.logDir}`);
  console.log("");

  let needShell = options.shell;
  let needSeal = options.seal;
  let needComputer = options.computer;
  let needWords = options.words;
  if (options.auto) {
    const changed = await detectChangedFiles(options.autoBase, env).catch(
      (error: unknown) => {
        console.error(error instanceof Error ? error.message : String(error));
        process.exit(2);
      },
    );
    const inferred = inferredSuites(changed);
    needShell ||= inferred.shell;
    needSeal ||= inferred.seal;
    needComputer ||= inferred.computer;
    needWords ||= inferred.words;
  }

  const needsCargo = options.scope === "full" || needShell || needSeal;
  const [, seededCargo] = await Promise.all([
    options.scope !== "none"
      ? seedTimingsCache(REPO_ROOT, DEFAULT_TIMINGS)
      : Promise.resolve(false),
    needsCargo
      ? seedCargoCache(REPO_ROOT)
      : Promise.resolve({ seeded: false, ms: 0 }),
  ]);
  if (seededCargo.seeded) {
    console.log(
      `  INFO  cargo-cache    ${formatDuration(seededCargo.ms).padStart(7)}  Seeded .cache/cargo via APFS clone`,
    );
  }

  const outcomes: StepOutcome[] = [];

  // 1. Run static gates in parallel (and prebuild seal artifacts alongside them
  //    when --seal is requested so page/seal bundles and test binaries are warm
  //    with zero extra latency). Note: check-deps already runs check-tree,
  //    check-boundaries, and check-runtime-ownership.
  const gateSpecs: readonly (readonly [string, readonly string[]])[] = [
    ["check-types", [process.execPath, "check", "--no-script"]],
    ["check-lint", [process.execPath, "lint", "--no-script"]],
    ["check-format", [process.execPath, "fmt", "--no-script", "--check"]],
    ["check-deps", [process.execPath, "run", "tooling/check-deps.ts"]],
    ...(needWords
      ? ([
          ["check-words", [process.execPath, "run", "tooling/check-words.ts"]],
        ] as const)
      : []),
  ];

  const sealPrepStarted = needSeal ? performance.now() : 0;
  const [gateOutcomes, preparedSeal] = await Promise.all([
    Promise.all(
      gateSpecs.map(([name, cmd]) => runStep(name, cmd, env, logDirAbs)),
    ),
    needSeal ? prepareSeal(env, { skipSeed: true }) : Promise.resolve(null),
  ]);
  for (const outcome of gateOutcomes) {
    outcomes.push(outcome);
    printStepLine(outcome);
  }

  const quietEnv = options.verbose ? env : { ...env, TEND_TEST_QUIET: "1" };

  // 2. Run the selected Bun test scope at full local parallelism so WebKit-based
  //    seal checks are never starved by a 10+ worker Bun suite. When --seal is
  //    enabled on full scope, run the lightweight 2-worker lane tests in parallel
  //    with test:seal (and test:computer) right after the main suite finishes.
  const runLaneWithSeal =
    options.scope === "full" && preparedSeal !== null && preparedSeal.ok;

  let suiteOutcome: StepOutcome | null = null;
  if (options.scope === "changed") {
    const changedFlag =
      options.changedRef !== null
        ? `--changed=${options.changedRef}`
        : "--changed";
    const outcome = await runStep(
      "test:changed",
      [
        process.execPath,
        "tooling/test-parallel.ts",
        "suite",
        "--isolate=modules",
        changedFlag,
      ],
      quietEnv,
      logDirAbs,
    );
    outcomes.push(outcome);
    printStepLine(outcome);
  } else if (options.scope === "fast") {
    const outcome = await runStep(
      "test:fast",
      [
        process.execPath,
        "tooling/test-parallel.ts",
        "suite",
        "--isolate=modules",
        `--timings=${DEFAULT_TIMINGS}`,
        "--update-timings",
        "--path-ignore-patterns=**/*.lane.test.ts",
        "--path-ignore-patterns=**/tests/tracer/**",
        "./apps",
        "./packages",
        "./roles",
        "./toolkits",
        "./tests",
        "./tooling",
      ],
      quietEnv,
      logDirAbs,
    );
    outcomes.push(outcome);
    printStepLine(outcome);
  } else if (options.scope === "full") {
    const args = [
      process.execPath,
      "tooling/test-parallel.ts",
      "suite",
      ...(runLaneWithSeal ? [] : ["--with-lane"]),
      "--isolate=modules",
      `--timings=${DEFAULT_TIMINGS}`,
      "--update-timings",
      "--path-ignore-patterns=**/*.lane.test.ts",
      "./apps",
      "./packages",
      "./roles",
      "./toolkits",
      "./tests",
      "./tooling",
    ];
    if (runLaneWithSeal) {
      suiteOutcome = await runStep("test", args, quietEnv, logDirAbs);
    } else {
      const outcome = await runStep("test", args, quietEnv, logDirAbs);
      outcomes.push(outcome);
      printStepLine(outcome);
    }
  }

  // 3. Run native/platform suites (overlapping lightweight test:lane, test:computer,
  //    and prebuilt test:seal cleanly without starving WKWebView).
  const tailRuns: Promise<StepOutcome>[] = [];
  if (runLaneWithSeal && suiteOutcome !== null) {
    const suite = suiteOutcome;
    const laneStarted = performance.now();
    tailRuns.push(
      runText(
        [
          process.execPath,
          "tooling/test-parallel.ts",
          "lane",
          "--isolate=modules",
          ".lane.test.ts",
        ],
        quietEnv,
      ).then(async (lane) => {
        const combinedOutput = `${suite.output}\n--- test:lane ---\n${lane.output}`;
        const combinedCode = suite.code !== 0 ? suite.code : lane.code;
        const merged = await recordStep(
          "test",
          laneStarted - suite.ms,
          combinedCode,
          combinedOutput,
          logDirAbs,
        );
        printStepLine(merged);
        return merged;
      }),
    );
  }
  if (needComputer) {
    tailRuns.push(
      runStep(
        "test:computer",
        ["bun", "native/computer/check.ts"],
        env,
        logDirAbs,
      ).then((outcome) => {
        printStepLine(outcome);
        return outcome;
      }),
    );
  }
  if (preparedSeal !== null) {
    if (!preparedSeal.ok) {
      const outcome = await recordStep(
        "test:seal",
        sealPrepStarted,
        preparedSeal.code,
        preparedSeal.output,
        logDirAbs,
      );
      outcomes.push(outcome);
      printStepLine(outcome);
    } else {
      const sealRunStarted = performance.now();
      tailRuns.push(
        runPreparedSeal(preparedSeal, env).then(async (ran) => {
          const outcome = await recordStep(
            "test:seal",
            sealRunStarted,
            ran.code,
            ran.output,
            logDirAbs,
          );
          printStepLine(outcome);
          return outcome;
        }),
      );
    }
  }

  if (tailRuns.length > 0) {
    outcomes.push(...(await Promise.all(tailRuns)));
  }

  if (needShell) {
    const outcome = await runStep(
      "test:shell",
      [process.execPath, "tooling/test-shell.ts"],
      env,
      logDirAbs,
    );
    outcomes.push(outcome);
    printStepLine(outcome);
  }

  if (needsCargo && outcomes.every((item) => item.code === 0)) {
    await publishCargoCache(REPO_ROOT);
  }

  const [headEnd, statusRes] = await Promise.all([
    gitLine(["rev-parse", "HEAD"], env),
    runText(["git", "status", "--short"], env),
  ]);
  const statusOut = statusRes.code === 0 ? statusRes.output.trimEnd() : "";
  const failed = outcomes.filter((item) => item.code !== 0);
  const totalMs = performance.now() - startedAll;

  console.log("");
  if (options.verbose) {
    for (const outcome of outcomes) {
      if (outcome.output.trim() !== "") {
        console.log(`=== ${outcome.name} ===`);
        process.stdout.write(outcome.output);
      }
    }
  } else if (failed.length > 0) {
    for (const outcome of failed) {
      console.error(
        `--- ${outcome.name} failed (exit ${outcome.code}) · ${outcome.logPath} ---`,
      );
      console.error(failureExcerpt(outcome.output));
      console.error("");
    }
  }

  const statusLines = statusOut
    .split("\n")
    .filter((line) => line.trim() !== "");
  if (statusLines.length === 0) {
    console.log("Tree: clean");
  } else {
    console.log(
      `Tree: ${statusLines.length} changed/untracked path${statusLines.length === 1 ? "" : "s"}`,
    );
    for (const line of statusLines.slice(0, 15)) console.log(`  ${line}`);
    if (statusLines.length > 15)
      console.log(`  … and ${statusLines.length - 15} more`);
  }

  const headNote =
    headEnd === headStart ? "unchanged" : `MOVED from ${headStart}`;
  const verdict =
    failed.length === 0
      ? "ALL PASSED"
      : `${failed.length} FAILED (${failed.map((item) => item.name).join(", ")})`;
  const footer = `END ${headEnd} (${headNote}) · total ${formatDuration(totalMs)} · ${verdict}`;
  console.log(footer);

  const summary = [
    `HEAD ${headStart}${branchSuffix}`,
    `bun ${Bun.version} · ${rustcLabel}`,
    ...outcomes.map(
      (o) =>
        `${o.code === 0 ? "PASS" : "FAIL"} ${o.name} ${formatDuration(o.ms)} ${o.detail}`,
    ),
    footer,
    "",
  ].join("\n");
  await writeFile(join(logDirAbs, "summary.log"), summary);

  if (failed.length > 0) process.exit(1);
}

import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

import { MINIMUM_BUN_VERSION } from "./bun-version";
import { everyChange } from "./checks";
import { BUN_SUITES } from "./tests";

type Step = {
  readonly id?: string;
  readonly name?: string;
  readonly uses?: string;
  readonly run?: string;
  readonly if?: string;
  readonly with?: Readonly<Record<string, unknown>>;
  readonly "continue-on-error"?: unknown;
};
type Strategy = {
  readonly "fail-fast"?: boolean;
  readonly matrix?: Readonly<Record<string, readonly string[]>>;
};
type Job = {
  readonly env?: Readonly<Record<string, string>>;
  readonly "runs-on": string;
  readonly if?: string;
  readonly needs?: string | readonly string[];
  readonly permissions?: unknown;
  readonly strategy?: Strategy;
  readonly steps: readonly Step[];
  readonly "continue-on-error"?: unknown;
  readonly "timeout-minutes": number;
};
type Workflow = {
  readonly on: Readonly<Record<string, unknown>>;
  readonly permissions: unknown;
  readonly concurrency: {
    readonly group: string;
    readonly "cancel-in-progress": string;
  };
  readonly jobs: Readonly<Record<string, Job>>;
};

const ROOT = resolve(import.meta.dir, "..");
const TEXT = await Bun.file(`${ROOT}/.github/workflows/ci.yml`).text();
const WORKFLOW = Bun.YAML.parse(TEXT) as Workflow;
const MISE = await Bun.file(`${ROOT}/mise.toml`).text();

const CACHE = "actions/cache@";
const CHECKOUT = "actions/checkout@";
const SETUP_BUN = "oven-sh/setup-bun@";
const uses = (step: Step, action: string): boolean =>
  step.uses?.startsWith(action) === true;
const MAC_ARM = "macos-26";
const GATE = "check";
const LINUX_SUITES = ["test suite", "test lane"] as const;
const MAC_SUITES = [
  "test mac",
  "test shell",
  "test computer",
  "test seal",
] as const;

/** What only GitHub's own Macs can tell, so no result from a person's Mac stands in for it. */
const GITHUB_MAC_SUITES = ["test driver", "test computer types"] as const;
const ALL_SUITES = [...LINUX_SUITES, ...MAC_SUITES, ...GITHUB_MAC_SUITES];

/** Lets a suite run after another one failed, and after nothing else. */
const AFTER_INSTALL =
  "${{ !cancelled() && steps.install.outcome == 'success' }}";

const jobs = Object.entries(WORKFLOW.jobs);
const testing = jobs.filter(([name]) => name !== "local-mac");
const steps = jobs.flatMap(([, job]) => job.steps);
const runs = steps.flatMap((step) =>
  step.run === undefined ? [] : [step.run],
);
const suiteStep = (script: string): RegExp =>
  new RegExp(
    `^bun run ${script}(?:\\s+--shard=\\$\\{\\{ matrix\\.shard \\}\\})?$`,
  );
const jobRunning = (script: string): readonly [string, Job] | undefined =>
  jobs.find(([, job]) =>
    job.steps.some((step) => suiteStep(script).test(step.run ?? "")),
  );
const isSuite = (step: Step): boolean =>
  [GATE, ...ALL_SUITES].some((script) =>
    suiteStep(script).test(step.run ?? ""),
  );

describe("CI runs on the events that need a verdict, and no others", () => {
  test("GitHub checks each integration PR, not its components, for every pre-main batch, and keeps manual and release calls", () => {
    expect(WORKFLOW.on).toEqual({
      pull_request: { "branches-ignore": ["**/pre-main*"] },
      workflow_call: null,
      workflow_dispatch: null,
    });
  });

  test("main delegates unverified trees to the same CI workflow", async () => {
    const main = Bun.YAML.parse(
      await Bun.file(`${ROOT}/.github/workflows/main.yml`).text(),
    ) as {
      on: unknown;
      jobs: { verify: { uses: string; needs: string; if: string } };
    };
    expect(main.on).toEqual({ push: { branches: ["main"] } });
    expect(main.jobs.verify).toMatchObject({
      uses: "./.github/workflows/ci.yml",
      needs: "evidence",
      if: "${{ !cancelled() && needs.evidence.outputs.verified != 'true' }}",
    });
  });

  test("a newer push to a pull request cancels its older run; manual and called runs finish", () => {
    expect(WORKFLOW.concurrency["cancel-in-progress"]).toBe(
      "${{ github.event_name == 'pull_request' }}",
    );
    expect(WORKFLOW.concurrency.group).toContain(
      "github.event.pull_request.number",
    );
    expect(WORKFLOW.concurrency.group).toContain("github.run_id");
  });
});

describe("CI reads the repository and holds nothing it could leak", () => {
  test("the token reads contents only and no job widens it", () => {
    expect(WORKFLOW.permissions).toEqual({ contents: "read" });
    expect(
      jobs
        .filter(([, job]) => job.permissions !== undefined)
        .map(([name]) => name),
    ).toEqual([]);
  });

  test("no secret, no pull_request_target and no signing identity is named", () => {
    expect(TEXT).not.toMatch(
      /secrets\.|secrets:|pull_request_target|TAURI_SIGNING|APPLE_|id-token/,
    );
  });

  test("every action is pinned by full commit, and checkout keeps no credentials", () => {
    const used = steps.flatMap((step) =>
      step.uses === undefined ? [] : [step.uses],
    );
    expect(used.length).toBeGreaterThan(0);
    expect(used.filter((action) => !/@[a-f0-9]{40}$/.test(action))).toEqual([]);
    expect(
      steps
        .filter((step) => uses(step, CHECKOUT))
        .map((step) => step.with?.["persist-credentials"]),
    ).toEqual(jobs.map(() => false));
  });
});

describe("CI runs every gate and suite on the Bun and Rust the repository names", () => {
  test("the Linux digest tests start with the pinned Rust compiler already available", () => {
    const rust = /^rust = \{ version = "([^"]+)"/m.exec(MISE)![1];
    const commands = jobRunning("test suite")![1].steps.map(
      (step) => step.run ?? "",
    );
    const ready = commands.findIndex(
      (run) =>
        run.includes(`rustup default ${rust}`) &&
        run.includes("rustc --version"),
    );
    expect(ready).toBeGreaterThan(-1);
    expect(ready).toBeLessThan(
      commands.findIndex((run) => suiteStep("test suite").test(run)),
    );
  });

  test("both Linux compilers are ready before the Mac suite starts packing concurrent daemons", () => {
    const commands = jobRunning("test mac")![1].steps.map(
      (step) => step.run ?? "",
    );
    const warm = commands.findIndex((step) =>
      step.includes("bun build --compile --target=bun-linux-x64"),
    );
    expect(warm).toBeGreaterThan(
      commands.indexOf("bun install --frozen-lockfile"),
    );
    expect(warm).toBeLessThan(
      commands.findIndex((run) => suiteStep("test mac").test(run)),
    );
    expect(commands[warm]).toContain(
      "bun build --compile --target=bun-linux-arm64",
    );
    expect(commands[warm]).not.toMatch(/&|\|\|/);
  });

  test("the tracer reuses a built window and bridge probe instead of compiling them beside the other suites", () => {
    const job = jobRunning("test mac")![1];
    expect(job.env?.CARGO_PROFILE_RELEASE_LTO).toBe("thin");
    expect(job.env?.CARGO_PROFILE_RELEASE_CODEGEN_UNITS).toBe("16");
    expect(job.strategy?.["fail-fast"]).toBe(false);
    expect(job.strategy?.matrix?.shard).toEqual(["1/2", "2/2"]);
    const commands = job.steps.map((step) => step.run ?? "");
    const page = commands.indexOf("bun run build:page");
    expect(page).toBeGreaterThan(-1);
    const window = commands.findIndex((command) =>
      command.startsWith(
        "cargo build --release --locked --manifest-path native/shell/Cargo.toml",
      ),
    );
    expect(window).toBeGreaterThan(page);
    expect(
      commands.indexOf("bun run test mac --shard=${{ matrix.shard }}"),
    ).toBeGreaterThan(window);
    expect(commands[window]).toContain("--example door");
  });

  test("the shell compiles for the phone after its page is built, so desktop-only modules stay gated", () => {
    const phone = runs.findIndex((command) =>
      command.includes(
        "cargo check --locked --lib --target aarch64-apple-ios-sim",
      ),
    );
    expect(phone).toBeGreaterThan(runs.indexOf("bun run test shell"));
    expect(runs[phone]).toContain("rustup target add aarch64-apple-ios-sim");
  });

  test("Cargo caches include the Rust version, platform, lockfile and build profile", () => {
    const named = /^rust = \{ version = "([^"]+)"/m.exec(MISE)?.[1];
    expect(named).toBeDefined();
    const cache = jobRunning("test shell")![1].steps.find((step) =>
      uses(step, CACHE),
    );
    expect(cache?.with?.key).toBe(
      `cargo-\${{ runner.os }}-\${{ runner.arch }}-${named}-\${{ hashFiles('native/shell/Cargo.lock', 'native/shell/Cargo.toml') }}`,
    );
    expect(String(cache?.with?.path)).toContain(".cache/cargo");
  });

  test("Bun matches mise, meets the suite's minimum and installs from the frozen lockfile", () => {
    const versions = steps
      .filter((step) => uses(step, SETUP_BUN))
      .map((step) => step.with?.["bun-version"]);
    const pinned = /^bun = "([^"]+)"/m.exec(MISE)?.[1];
    expect(pinned).toBeDefined();
    expect(versions).toEqual(jobs.map(() => pinned));
    expect(
      Bun.semver.order(pinned!, MINIMUM_BUN_VERSION),
    ).toBeGreaterThanOrEqual(0);
    const installs = runs.filter((run) => run.startsWith("bun install"));
    expect(installs).toEqual(
      testing.map(() => "bun install --frozen-lockfile"),
    );
  });

  test("Rust is the toolchain mise.toml names", async () => {
    const named = /^rust = \{ version = "([^"]+)"/m.exec(MISE)?.[1];
    expect(named).toBeDefined();
    expect(runs.filter((run) => run.includes("rustup")).join("\n")).toContain(
      `rustup default ${named}`,
    );
    const toolchain = await Bun.file(`${ROOT}/rust-toolchain.toml`).text();
    expect(/^channel = "([^"]+)"/m.exec(toolchain)?.[1]).toBe(named);
  });

  test("the shell's job installs clippy with its Rust, as mise.toml names it", () => {
    expect(
      /^rust = \{[^}\n]*components = "[^"]*\bclippy\b/m.test(MISE),
    ).toBeTrue();
    const installs = jobRunning("test shell")![1]
      .steps.map((step) => step.run ?? "")
      .filter((run) => run.includes("rustup toolchain install"));
    expect(installs).toHaveLength(1);
    expect(installs[0]).toMatch(/--component clippy\b/);
  });

  test("the checks and each suite run exactly once, and the suites together cover every folder", () => {
    expect(everyChange.map((step) => step.name)).toEqual([
      "check types",
      "check lint",
      "check format",
      "check deps",
    ]);
    for (const script of [GATE, ...ALL_SUITES])
      expect(runs.filter((run) => suiteStep(script).test(run))).toHaveLength(1);
    for (const root of [
      "./apps",
      "./packages",
      "./roles",
      "./toolkits",
      "./tests",
      "./tooling",
    ])
      expect(BUN_SUITES.suite).toContain(root);
    expect(BUN_SUITES.suite.join()).toContain("**/tests/tracer/**");
    expect(BUN_SUITES.mac).toContain("./tests/tracer");
    const suiteJob = jobRunning("test suite")![1];
    expect(suiteJob.strategy?.["fail-fast"]).toBe(false);
    expect(suiteJob.strategy?.matrix?.shard).toEqual(["1/3", "2/3", "3/3"]);
  });

  test("the suites that build the window or sign a bundle run on macOS arm64", () => {
    for (const script of [...MAC_SUITES, ...GITHUB_MAC_SUITES])
      expect(jobRunning(script)?.[1]["runs-on"]).toBe(MAC_ARM);
  });

  test("every test job waits for the gates, so a failed type check costs no runner minutes", () => {
    const gateJobs = [jobRunning(GATE)![0]];
    for (const script of [...LINUX_SUITES, ...GITHUB_MAC_SUITES])
      expect([jobRunning(script)![1].needs].flat()).toEqual(gateJobs);
    for (const script of MAC_SUITES)
      expect([jobRunning(script)![1].needs].flat()).toEqual([
        ...gateJobs,
        "local-mac",
      ]);
  });

  test("GitHub's Macs run unless a pull request of this repository has a matching result, so releases and main always use them", () => {
    expect(WORKFLOW.jobs["local-mac"]?.if).toBe(
      "github.event_name == 'pull_request' && github.event.pull_request.head.repo.full_name == github.repository",
    );
    for (const script of MAC_SUITES)
      expect(jobRunning(script)![1].if).toBe(
        "${{ !cancelled() && needs.gates.result == 'success' && needs.local-mac.outputs.verified != 'true' }}",
      );
  });

  test("the driver and the types of the Mac helper are checked on every event, whatever a person's Mac vouched for, and nothing hands the driver a program to start", () => {
    for (const script of GITHUB_MAC_SUITES) {
      const [, job] = jobRunning(script)!;
      expect(job.if).toBeUndefined();
      for (const { if: when = AFTER_INSTALL } of job.steps)
        expect(when).toBe(AFTER_INSTALL);
      expect(job.env).toBeUndefined();
      expect(job.steps.filter((step) => "env" in step)).toEqual([]);
    }
  });

  test("tests commit as a CI identity with signing off", () => {
    for (const script of [...LINUX_SUITES, "test mac"]) {
      const setup = jobRunning(script)![1]
        .steps.map((step) => step.run ?? "")
        .join("\n");
      for (const line of [
        "git config --global user.name",
        "git config --global user.email",
        "git config --global commit.gpgsign false",
        "git config --global tag.gpgsign false",
      ])
        expect(setup).toContain(line);
    }
  });
});

describe("a failure is never swallowed and no suite is skipped", () => {
  test("nothing continues on error or hides an exit code", () => {
    expect(
      steps.filter((step) => step["continue-on-error"] !== undefined),
    ).toEqual([]);
    expect(
      jobs.filter(([, job]) => job["continue-on-error"] !== undefined),
    ).toEqual([]);
    expect(
      runs.filter((run) => /\|\|\s*(true|:|exit 0)|set \+e/.test(run)),
    ).toEqual([]);
  });

  test("a failed suite does not stop the next one in its job, but a failed setup does", () => {
    for (const [, job] of testing) {
      const suites = job.steps.filter(isSuite);
      expect(suites.slice(1).map((step) => step.if)).toEqual(
        suites.slice(1).map(() => AFTER_INSTALL),
      );
      expect(
        job.steps.find((step) => step.run === "bun install --frozen-lockfile"),
      ).toMatchObject({ id: "install" });
    }
  });

  test("every job ends by a timeout instead of holding a runner", () => {
    expect(
      jobs
        .filter(([, job]) => !(job["timeout-minutes"] > 0))
        .map(([name]) => name),
    ).toEqual([]);
  });
});

test("the Linux gates check the release workflow and updater refusals before the Mac suites", () => {
  const gates = jobRunning(GATE)![1]
    .steps.map((step) => step.run ?? "")
    .join("\n");
  expect(gates).toContain("sha256sum -c");
  expect(gates).toContain("actionlint");
  expect(gates).toContain("shellcheck nix/*.sh");
  expect(gates).toContain("tooling/release/workflow.test.ts");
  expect(gates).toContain("tooling/release/protection.test.ts");
  expect(gates).toContain("tooling/release/cut.test.ts");
  for (const name of [
    "signed-artifacts",
    "verify-apk",
    "beta-delivery",
    "phone-workflow",
  ])
    expect(gates).toContain(`tooling/release/${name}.test.ts`);
  expect(gates).toContain("tooling/release/desktop-check.test.ts");
});

test("every file a script or workflow names is there, since bun test says nothing about one that is not", async () => {
  const named =
    /(?:tooling|apps|packages|tests|native|toolkits|roles)\/[\w./-]+\.(?:tsx?|sh|swift|gradle)\b/g;
  const missing: string[] = [];
  const workflows = [
    ...new Bun.Glob("*.yml").scanSync(`${ROOT}/.github/workflows`),
  ];
  for (const file of [
    ...["package.json", "tooling/checks.ts", "tooling/tests.ts"],
    ...workflows.map((name) => `.github/workflows/${name}`),
  ])
    for (const [path] of (await Bun.file(`${ROOT}/${file}`).text()).matchAll(
      named,
    ))
      if (!(await Bun.file(`${ROOT}/${path}`).exists()))
        missing.push(`${file} names ${path}`);
  expect(missing).toEqual([]);
});

describe("the Linux desktops", () => {
  test("one switch picks the short list for a change and the whole one before main", async () => {
    const text = await Bun.file(
      `${ROOT}/.github/workflows/computer-linux.yml`,
    ).text();
    const { on, env, jobs } = Bun.YAML.parse(text) as Workflow & {
      readonly env: Readonly<Record<string, string>>;
    };
    // A batch runs once when it targets main, as in the other workflows.
    expect(on).toEqual({
      pull_request: {
        "branches-ignore": ["**/pre-main*"],
        paths: [
          "toolkits/computer/**",
          "native/computer-linux/**",
          "native/computer/acting/**",
          "tooling/computer-linux*",
          ".github/workflows/computer-linux.yml",
        ],
      },
      workflow_dispatch: { inputs: { times: expect.anything() } },
    });
    expect(env.LIST).toBe(
      "${{ (github.event_name == 'workflow_dispatch' || github.base_ref == 'main') && 'whole' || 'short' }}",
    );
    expect(text.match(/base_ref|'whole'|'short'/g)).toHaveLength(3);
    // The jobs are the same for both, and hand the list on.
    const all = Object.values(jobs);
    expect(all.some(({ env: own }) => own?.LIST !== undefined)).toBe(false);
    const handed = all
      .flatMap(({ steps: each }) => each)
      .filter(({ run }) => run?.includes("$LIST"));
    expect(handed.map(({ run }) => /(\w+)\.ts/.exec(run!)?.[1])).toEqual([
      "tries",
      "combinations",
    ]);
  });
});

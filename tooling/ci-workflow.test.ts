import { describe, expect, test } from "bun:test";
import { resolve } from "node:path";

import { MINIMUM_BUN_VERSION } from "../apps/install/src/minimum-bun";
import { everyChange } from "./checks";
import { BUN_SUITES } from "./tests";
import {
  workflowNamed,
  workflowNames,
  type WorkflowJob,
  type WorkflowStep,
} from "./workflow-files";

const ROOT = resolve(import.meta.dir, "..");
const WORKFLOW = await workflowNamed("ci");
const { text: TEXT } = WORKFLOW;
const MISE = await Bun.file(`${ROOT}/mise.toml`).text();

const MAC_ARM = "macos-26";
const GATE = "check";
const LINUX_SUITES = ["test suite", "test lane", "test linux"] as const;
const MAC_SUITES = [
  "test mac",
  "test shell",
  "test computer",
  "test seal",
] as const;

const GITHUB_MAC_SUITES = ["test driver", "test computer types"] as const;
const ALL_SUITES = [
  ...LINUX_SUITES,
  ...MAC_SUITES,
  ...GITHUB_MAC_SUITES,
  "test first-open",
];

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
const jobRunning = (
  script: string,
): readonly [string, WorkflowJob] | undefined =>
  jobs.find(([, job]) =>
    job.steps.some((step) => suiteStep(script).test(step.run ?? "")),
  );
const isSuite = (step: WorkflowStep): boolean =>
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
    const main = await workflowNamed("main");
    expect(main.on).toEqual({ push: { branches: ["main"] } });
    expect(main.jobs.verify).toMatchObject({
      uses: "./.github/workflows/ci.yml",
      needs: ["evidence"],
      if: "${{ !cancelled() && needs.evidence.outputs.verified != 'true' }}",
    });
  });

  test("a newer push to a pull request cancels its older run; manual and called runs finish", () => {
    expect(WORKFLOW.concurrency?.["cancel-in-progress"]).toBe(
      "${{ github.event_name == 'pull_request' }}",
    );
    expect(WORKFLOW.concurrency?.group).toContain(
      "github.event.pull_request.number",
    );
    expect(WORKFLOW.concurrency?.group).toContain("github.run_id");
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

  test("no secret and no signing identity is named", () => {
    expect(TEXT).not.toMatch(
      /secrets\.|secrets:|TAURI_SIGNING|APPLE_|id-token/,
    );
  });
});

describe("CI runs every gate and suite on the Bun and Rust the repository names", () => {
  test("the shell compiles for the phone after its page is built, so desktop-only modules stay gated", () => {
    const phone = runs.findIndex((command) =>
      command.includes(
        "cargo check --locked --lib --target aarch64-apple-ios-sim",
      ),
    );
    expect(phone).toBeGreaterThan(runs.indexOf("bun run test shell"));
    expect(runs[phone]).toContain("rustup target add aarch64-apple-ios-sim");
  });

  test("the pinned Bun meets the suite's minimum, and every job installs from the frozen lockfile", () => {
    const pinned = /^bun = "([^"]+)"/m.exec(MISE)?.[1];
    expect(pinned).toBeDefined();
    expect(
      Bun.semver.order(pinned!, MINIMUM_BUN_VERSION),
    ).toBeGreaterThanOrEqual(0);
    expect(runs.filter((run) => run.startsWith("bun install"))).toEqual(
      testing.map(() => "bun install --frozen-lockfile"),
    );
  });

  test("rustup picks the Rust that mise.toml names", async () => {
    const named = /^rust = \{ version = "([^"]+)"/m.exec(MISE)?.[1];
    expect(named).toBeDefined();
    const toolchain = await Bun.file(`${ROOT}/rust-toolchain.toml`).text();
    expect(/^channel = "([^"]+)"/m.exec(toolchain)?.[1]).toBe(named);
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
    expect(suiteJob.strategy?.matrix.shard).toEqual(["1/3", "2/3", "3/3"]);
    expect(jobRunning("test mac")![1].strategy?.matrix.shard).toEqual([
      "1/2",
      "2/2",
    ]);
  });

  test("Linux probes and the first launch each run once on their own host", () => {
    for (const [suite, host] of [
      ["test linux", "ubuntu-24.04"],
      ["test first-open", MAC_ARM],
    ] as const) {
      const [, job] = jobRunning(suite)!;
      expect(job["runs-on"]).toBe(host);
      expect(job.strategy).toBeUndefined();
      expect(job.if).toBeUndefined();
    }
  });

  test("the suites that build the window or sign a bundle run on macOS arm64", () => {
    for (const script of [
      ...MAC_SUITES,
      ...GITHUB_MAC_SUITES,
      "test first-open",
    ])
      expect(jobRunning(script)?.[1]["runs-on"]).toBe(MAC_ARM);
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
});

describe("a failure is never swallowed and no suite is skipped", () => {
  test("every test job waits for the gates, so a failed type check costs no Mac", () => {
    for (const script of ALL_SUITES)
      expect(jobRunning(script)![1].needs).toContain(jobRunning(GATE)![0]);
  });

  test("every job ends by a timeout instead of holding a runner", () => {
    expect(
      jobs
        .filter(([, job]) => !((job["timeout-minutes"] ?? 0) > 0))
        .map(([name]) => name),
    ).toEqual([]);
  });

  test("nothing hides an exit code", () => {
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
});

test("every file a script or workflow names is there, since bun test says nothing about one that is not", async () => {
  const named =
    /(?:tooling|apps|packages|tests|native|toolkits|roles)\/[\w./-]+\.(?:tsx?|sh|swift|gradle)\b/g;
  const missing: string[] = [];
  for (const file of [
    ...["package.json", "tooling/checks.ts", "tooling/tests.ts"],
    ...workflowNames.map((name) => `.github/workflows/${name}.yml`),
  ])
    for (const [path] of (await Bun.file(`${ROOT}/${file}`).text()).matchAll(
      named,
    ))
      if (!(await Bun.file(`${ROOT}/${path}`).exists()))
        missing.push(`${file} names ${path}`);
  expect(missing).toEqual([]);
});

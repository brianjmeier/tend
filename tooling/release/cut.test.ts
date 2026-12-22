import { expect, test } from "bun:test";
import { resolve } from "node:path";
import { BUDGET_MINUTES, bump, land, watch, type Setup } from "./cut";
import {
  checkout,
  minute,
  pins,
  pr,
  release,
  released,
  runUrl,
} from "./cut-fixture";

const setup: Setup = {
  distribution: "owner/tend",
  author: { name: "Release Author", email: "author@example.com" },
};
const rehearsal = "codex/public/rehearse-0.0.12";
const tag = "v0.0.12";
const cutTest = (name: string, fn: () => Promise<void>) =>
  test.concurrent(name, fn, 20_000);

for (const [scenario, state, why] of [
  ["unchanged", "stopped", "nothing new since v0.0.11"],
  ["publishing", "stopped", `a release is still running at ${runUrl("222")}`],
  ["spent", "failed", "v0.0.12 is above the latest published release v0.0.11"],
  ["untagged", "failed", "main pins 0.0.12 with no v0.0.12 tag"],
  ["tried", "failed", "was already tried on main"],
] as const) {
  cutTest(
    `a scheduled cut leaves every remote ref alone when ${scenario}`,
    async () => {
      using repo = await checkout(scenario);
      const refs = repo.remote("show-ref");
      expect((await bump(repo.io, setup, "first")).kind).toBe(state);
      expect(repo.outputs).toEqual({ state });
      expect(repo.summary()).toContain(why);
      if (state === "failed") expect(repo.summary()).toContain("retry");
      if (scenario === "spent")
        expect(repo.summary()).toContain("A person must look");
      if (scenario === "untagged")
        expect(repo.summary()).toContain("re-cut on top of main as 0.0.13");
      expect(repo.remote("show-ref")).toBe(refs);
    },
  );
}

for (const [scenario, attempt, version, reason] of [
  [
    "spent",
    "retry",
    "0.0.13",
    "the spent tag v0.0.12, above the latest published release v0.0.11",
  ],
  ["untagged", "retry", "0.0.13", "main's untagged pin 0.0.12"],
  ["tried", "retry", "0.0.12", "already tried on main"],
  ["stale", "first", "0.0.12", null],
] as const) {
  cutTest(
    `a ${attempt} cut over a ${scenario} release publishes the ${version} branch above main`,
    async () => {
      using repo = await checkout(scenario);
      const result = await bump(repo.io, setup, attempt);
      const branch = `codex/public/release-${version}`;
      const head = repo.remote("rev-parse", branch);
      const main = repo.remote("rev-parse", "main");
      expect(repo.remote("rev-parse", `${head}^`)).toBe(main);
      expect(result).toMatchObject({
        kind: "gating",
        main,
        branch,
        head,
        pr,
        version,
      });
      expect(repo.outputs).toEqual({
        state: "gating",
        version,
        branch,
        main,
        head,
        pr,
      });
      if (reason === null) expect(repo.summary()).not.toContain("overrode");
      else expect(repo.summary()).toContain(reason);
      for (const [file, text] of Object.entries(pins))
        expect(repo.remote("show", `${head}:${file}`)).toBe(
          text(version).trim(),
        );
      expect(
        JSON.parse(repo.remote("show", `${head}:${released}`)).release,
      ).toBe(version);
    },
  );
}

for (const [scenario, detail] of [
  ["ci failed", "Suite"],
  ["ci pending", "CI was still running"],
  ["not mergeable", "not mergeable"],
] as const) {
  cutTest(
    `${scenario} leaves the pull request unmerged and identifies the problem`,
    async () => {
      using repo = await checkout(scenario);
      const refs = repo.remote("show-ref");
      expect((await land(repo.io, setup, repo.cut)).kind).toBe("failed");
      for (const part of [detail, pr, "Nothing was merged"])
        expect(repo.summary()).toContain(part);
      if (scenario === "ci pending")
        expect(repo.elapsed()).toBe(BUDGET_MINUTES.land * minute);
      if (scenario === "ci failed")
        expect(repo.summary()).toContain(runUrl("333"));
      expect(repo.remote("show-ref")).toBe(refs);
    },
  );
}

for (const scenario of ["ordinary", "queued"] as const) {
  cutTest(
    `a ${scenario} release tags the landed commit, not a newer main, and removes the rehearsal branch`,
    async () => {
      using repo = await checkout(scenario);
      expect(await land(repo.io, setup, repo.cut)).toEqual({
        kind: "tagged",
        version: "0.0.12",
        sha: repo.landed,
      });
      expect(repo.outputs).toEqual({
        state: "tagged",
        version: "0.0.12",
        sha: repo.landed,
      });
      expect(repo.remote("rev-parse", `${tag}^{commit}`)).toBe(repo.landed);
      expect(repo.remote("cat-file", "-t", tag)).toBe("tag");
      expect(repo.remote("rev-parse", "main")).toBe(repo.tip);
      expect(repo.remote("branch", "--list", rehearsal)).toBe("");
      if (scenario === "queued")
        expect(repo.elapsed()).toBeGreaterThanOrEqual(3 * minute);
    },
  );
}

cutTest(
  "a deterministic failure in an in-progress run fails fast and cancels remaining jobs",
  async () => {
    using repo = await checkout("desktop failed early");
    expect((await land(repo.io, setup, repo.cut)).kind).toBe("failed");
    expect(repo.cancelled()).toEqual(["111"]);
    expect(repo.elapsed()).toBe(0);
    expect(repo.summary()).toContain(
      "Desktop and linked upgrade · macos-arm64",
    );
    expect(repo.summary()).not.toContain("iPad · in-place upgrade");
  },
);

for (const [scenario, detail] of [
  ["dispatch refused", "Dispatch not permitted"],
] as const) {
  cutTest(
    `GitHub ${scenario}: the rehearsal cannot pass and the landed commit stays untagged`,
    async () => {
      using repo = await checkout(scenario);
      expect((await land(repo.io, setup, repo.cut)).kind).toBe("failed");
      expect(repo.summary()).toContain(detail);
      expect(repo.remote("rev-parse", rehearsal)).toBe(repo.landed);
      expect(repo.remote("tag", "--list", tag)).toBe("");
    },
  );
}

for (const [scenario, detail] of [
  ["desktop failed", "Desktop · fedora-43 · linux-x64"],
  ["tag rejected", "Pushing v0.0.12 failed"],
  ["tooling changed", "changed on main after"],
  ["missing merge", "HTTP 502"],
] as const) {
  cutTest(
    `${scenario} leaves main untagged and tells the person how to retry`,
    async () => {
      using repo = await checkout(scenario);
      expect((await land(repo.io, setup, repo.cut)).kind).toBe("failed");
      expect(repo.outputs).toEqual({ state: "failed" });
      for (const part of [detail, "main pins 0.0.12 untagged", "retry"])
        expect(repo.summary()).toContain(part);
      expect(repo.remote("tag", "--list", tag)).toBe("");
      if (scenario === "desktop failed" || scenario === "tooling changed") {
        expect(repo.remote("rev-parse", rehearsal)).toBe(repo.landed);
        expect(repo.summary()).toContain(`${rehearsal} stays for inspection`);
      }
    },
  );
}

cutTest(
  "the release is published for the tag cut from the pull request",
  async () => {
    using repo = await checkout("ordinary");
    const cut = await bump(repo.io, setup, "first");
    if (cut.kind !== "gating") throw new Error(cut.why);
    const tagged = await land(repo.io, setup, cut);
    if (tagged.kind !== "tagged") throw new Error(tagged.why);
    expect(repo.remote("rev-parse", `${tag}^{commit}`)).toBe(tagged.sha);
    expect(await watch(repo.io, setup, tagged)).toEqual({
      kind: "released",
      url: release,
    });
    expect(repo.summary()).toContain(release);
  },
);

cutTest(
  "a Candidate ends the watch without a release, and says a person has to review it",
  async () => {
    using repo = await checkout("candidate");
    expect(
      await watch(repo.io, setup, { version: "0.0.12", sha: repo.landed }),
    ).toEqual({ kind: "candidate", url: runUrl("222") });
    expect(repo.summary()).toContain("Candidate v0.0.12 is ready for QA");
    expect(repo.summary()).toContain("not published");
    expect(repo.summary()).not.toContain("## Released");
  },
);

for (const [scenario, detail] of [
  ["publish failed", "Sign desktop"],
  ["candidate rejected", "Promote the Candidate after QA"],
  ["other tag", "No trusted"],
  ["publish pending", "may still publish"],
] as const) {
  cutTest(`${scenario} does not report a successful release`, async () => {
    using repo = await checkout(scenario);
    expect(
      (await watch(repo.io, setup, { version: "0.0.12", sha: repo.landed }))
        .kind,
    ).toBe("failed");
    expect(repo.summary()).toContain(detail);
    if (scenario === "other tag") expect(repo.elapsed()).toBe(30 * minute);
    if (scenario === "publish pending")
      expect(repo.elapsed()).toBe(BUDGET_MINUTES.watch * minute);
    else expect(repo.summary()).toContain("v0.0.12 is spent");
    if (scenario === "publish failed")
      expect(repo.summary()).toContain("stops until a person looks");
  });
}

type Workflow = {
  "run-name"?: string;
  jobs: Record<
    string,
    {
      name?: string;
      if: string;
      needs?: string[];
      outputs?: Record<string, string>;
      "timeout-minutes": number;
      steps: { run?: string; env?: Record<string, string> }[];
    }
  >;
};
const workflow = async (file: string): Promise<Workflow> =>
  Bun.YAML.parse(
    await Bun.file(
      resolve(import.meta.dir, "../../.github/workflows", file),
    ).text(),
  ) as Workflow;
const flow = (await workflow("cut-release.yml")) as Workflow & {
  on: {
    workflow_dispatch: { inputs: { retry: Record<string, unknown> } };
  } & Record<string, unknown>;
  permissions: unknown;
  concurrency: { "cancel-in-progress": boolean };
};

test("each job's budget, shared by all its waits, ends well inside its timeout", () => {
  for (const phase of ["land", "watch"] as const)
    expect(BUDGET_MINUTES[phase] + 15).toBeLessThanOrEqual(
      flow.jobs[phase]!["timeout-minutes"],
    );
});

test("the cut workflow runs daily or by hand on main, one at a time, with the release token only where it acts", async () => {
  const text = await Bun.file(
    resolve(import.meta.dir, "../../.github/workflows/cut-release.yml"),
  ).text();
  expect(Object.keys(flow.on).sort()).toEqual([
    "schedule",
    "workflow_dispatch",
  ]);
  expect(flow.on.workflow_dispatch.inputs.retry).toEqual({
    description: expect.any(String),
    type: "boolean",
    required: true,
  });
  expect(flow.permissions).toEqual({});
  expect(flow.concurrency["cancel-in-progress"]).toBe(false);
  expect(flow.jobs.bump!.if).toBe("github.ref == 'refs/heads/main'");
  expect(flow.jobs.bump!.steps[0]!.run).toContain("RELEASE_TOKEN");
  expect(
    Object.entries(flow.jobs).map(([name, job]) => [
      name,
      job.needs ?? [],
      job.steps.at(-1)!.run,
    ]),
  ).toEqual([
    ["bump", [], "bun tooling/release/cut.ts bump"],
    ["land", ["bump"], "bun tooling/release/cut.ts land"],
    ["watch", ["land"], "bun tooling/release/cut.ts watch"],
  ]);
  expect(flow.jobs.land!.steps.at(-1)!.env!.PR).toBe(
    "${{ needs.bump.outputs.pr }}",
  );
  for (const [, uses] of text.matchAll(/uses: (\S+)/g))
    expect(uses).toMatch(/@[a-f0-9]{40}$/);
  expect(text).not.toMatch(
    /github\.token|GITHUB_TOKEN|pull_request_target|default:|Administration|ruleset/,
  );
});

test("the publish run carries its tag as its name, since it runs on main's tip and only the tag says which release it is", async () => {
  expect((await workflow("update.yml"))["run-name"]).toBe(
    "${{ github.event_name == 'workflow_run' && github.event.workflow_run.display_title || github.ref_name }}",
  );
});

import { expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { $ } from "bun";

type Workflow = {
  readonly on: unknown;
  readonly permissions: unknown;
  readonly jobs: {
    readonly delete: {
      readonly if: string;
      readonly permissions: unknown;
      readonly steps: readonly { readonly run: string }[];
    };
  };
};

const TEXT = await Bun.file(
  resolve(import.meta.dir, "../.github/workflows/closed-branch.yml"),
).text();
const WORKFLOW = Bun.YAML.parse(TEXT) as Workflow;
const { delete: job } = WORKFLOW.jobs;

const BRANCH = "ada/calmer-cards";
const JUST_NOW = "2999-01-01T00:00:00Z";
const LONG_AGO = "2001-01-01T00:00:00Z";

type OpenPull = { readonly headRefName: string; readonly baseRefName: string };
type Repository = {
  readonly branch: string;
  readonly closedAt: string;
  readonly mergedAt: string | null;
  readonly fromFork: boolean;
  readonly movedSince: boolean;
  readonly open: readonly OpenPull[];
};

const branchesAfterRun = async (given: Repository): Promise<string[]> => {
  const root = await mkdtemp(join(tmpdir(), "tend-closed-branch-"));
  try {
    const [remote, work, bin, runner] = [
      "remote.git",
      "work",
      "bin",
      "runner",
    ].map((name) => join(root, name)) as [string, string, string, string];
    await Promise.all([mkdir(bin), mkdir(runner)]);
    await $`git init --quiet --bare ${remote}`;
    await $`git init --quiet --initial-branch=main ${work}`;
    const commit = async (title: string): Promise<string> => {
      await $`git -C ${work} -c user.name=Ada -c user.email=ada@example.com commit --quiet --allow-empty --message ${title}`;
      return (await $`git -C ${work} rev-parse HEAD`.text()).trim();
    };
    const head = await commit("one");
    await $`git -C ${work} push --quiet ${remote} HEAD:refs/heads/main HEAD:refs/heads/${BRANCH} HEAD:refs/heads/ada/other`;
    if (given.movedSince) {
      await commit("two");
      await $`git -C ${work} push --quiet ${remote} HEAD:refs/heads/${BRANCH}`;
    }
    await Bun.write(
      join(bin, "closed"),
      JSON.stringify([
        {
          headRefName: given.branch,
          headRefOid: head,
          isCrossRepository: given.fromFork,
          mergedAt: given.mergedAt,
          closedAt: given.closedAt,
        },
      ]),
    );
    await Bun.write(join(bin, "open"), JSON.stringify(given.open));
    await Bun.write(
      join(bin, "gh"),
      '#!/bin/bash\n[[ "$1 $2 $3" == "pr list --state" ]] && cat "$(dirname "$0")/$4"\n',
    );
    await chmod(join(bin, "gh"), 0o755);
    await $`bash --noprofile --norc -eo pipefail -c ${job.steps[0]!.run}`
      .cwd(runner)
      .env({
        PATH: `${bin}:${process.env["PATH"]}`,
        REMOTE: remote,
        GITHUB_STEP_SUMMARY: join(root, "summary"),
      })
      .quiet();
    const left =
      await $`git -C ${remote} for-each-ref --format=${"%(refname:lstrip=2)"} refs/heads`.text();
    return left.trim().split("\n");
  } finally {
    await rm(root, { recursive: true });
  }
};

const justClosed: Repository = {
  branch: BRANCH,
  closedAt: JUST_NOW,
  mergedAt: null,
  fromFork: false,
  movedSince: false,
  open: [],
};

test("the branch of a pull request just closed is deleted, and no other", async () => {
  expect(await branchesAfterRun(justClosed)).toEqual(["ada/other", "main"]);
});

test.each<[string, Partial<Repository>]>([
  [
    "another open pull request comes from it",
    { open: [{ headRefName: BRANCH, baseRefName: "main" }] },
  ],
  [
    "an open pull request is based on it",
    { open: [{ headRefName: "ada/other", baseRefName: BRANCH }] },
  ],
  ["it moved after the pull request closed", { movedSince: true }],
  [
    "the pull request closed long ago, so it was restored",
    { closedAt: LONG_AGO },
  ],
  [
    "the pull request came from a fork's branch of that name",
    { fromFork: true },
  ],
  ["the pull request merged, which GitHub handles", { mergedAt: JUST_NOW }],
  ["the closed pull request came from main", { branch: "main" }],
])("every branch stays when %s", async (_, given) => {
  expect(await branchesAfterRun({ ...justClosed, ...given })).toEqual([
    BRANCH,
    "ada/other",
    "main",
  ]);
});

test("it runs from main on a schedule, holding only what deleting a branch needs", () => {
  expect(WORKFLOW.on).toEqual({
    schedule: [{ cron: "17 * * * *" }],
    workflow_dispatch: null,
  });
  expect(WORKFLOW.permissions).toEqual({});
  expect(job.permissions).toEqual({
    contents: "write",
    "pull-requests": "read",
  });
  expect(job.if).toBe("github.ref_name == 'main'");
  expect(TEXT).not.toMatch(/uses:|secrets\./);
  expect(job.steps.map((step) => step.run.includes("${{"))).toEqual([false]);
});

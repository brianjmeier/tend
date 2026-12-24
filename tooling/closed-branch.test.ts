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

type Closed = {
  readonly openFrom: number;
  readonly openOnto: number;
  readonly movedSince: boolean;
};

const branchesAfterClosing = async (closed: Closed): Promise<string[]> => {
  const root = await mkdtemp(join(tmpdir(), "tend-closed-branch-"));
  try {
    const remote = join(root, "remote.git");
    const work = join(root, "work");
    const bin = join(root, "bin");
    await mkdir(bin);
    await $`git init --quiet --bare ${remote}`;
    await $`git init --quiet --initial-branch=main ${work}`;
    const commit = async (title: string): Promise<string> => {
      await $`git -C ${work} -c user.name=Ada -c user.email=ada@example.com commit --quiet --allow-empty --message ${title}`;
      return (await $`git -C ${work} rev-parse HEAD`.text()).trim();
    };
    const head = await commit("one");
    await $`git -C ${work} push --quiet ${remote} main HEAD:refs/heads/${BRANCH} HEAD:refs/heads/ada/other`;
    if (closed.movedSince) {
      await commit("two");
      await $`git -C ${work} push --quiet ${remote} HEAD:refs/heads/${BRANCH}`;
    }
    const gh = join(bin, "gh");
    await Bun.write(
      gh,
      `#!/bin/bash\ncase "$*" in *--head*) echo ${closed.openFrom};; *--base*) echo ${closed.openOnto};; *) exit 1;; esac\n`,
    );
    await chmod(gh, 0o755);
    const runner = join(root, "runner");
    await mkdir(runner);
    await $`bash --noprofile --norc -eo pipefail -c ${job.steps[0]!.run}`
      .cwd(runner)
      .env({
        PATH: `${bin}:${process.env["PATH"]}`,
        REMOTE: remote,
        BRANCH,
        HEAD_SHA: head,
      })
      .quiet();
    const left =
      await $`git -C ${remote} for-each-ref --format=${"%(refname:lstrip=2)"} refs/heads`.text();
    return left.trim().split("\n");
  } finally {
    await rm(root, { recursive: true });
  }
};

const unused = { openFrom: 0, openOnto: 0, movedSince: false };
const kept = ["ada/calmer-cards", "ada/other", "main"];

test("closing a pull request deletes its branch and no other", async () => {
  expect(await branchesAfterClosing(unused)).toEqual(["ada/other", "main"]);
});

test.each([
  ["another open pull request comes from it", { ...unused, openFrom: 1 }],
  ["an open pull request is based on it", { ...unused, openOnto: 1 }],
  ["it moved after the pull request closed", { ...unused, movedSince: true }],
])("the branch stays when %s", async (_, closed) => {
  expect(await branchesAfterClosing(closed)).toEqual(kept);
});

test("it runs on closed pull requests of this repository, and never on their code", () => {
  expect(WORKFLOW.on).toEqual({ pull_request_target: { types: ["closed"] } });
  expect(WORKFLOW.permissions).toEqual({});
  expect(job.permissions).toEqual({
    contents: "write",
    "pull-requests": "read",
  });
  expect(job.if).toContain("!github.event.pull_request.merged");
  expect(job.if).toContain(
    "github.event.pull_request.head.repo.full_name == github.repository",
  );
  expect(job.if).toContain(
    "github.head_ref != github.event.repository.default_branch",
  );
  expect(TEXT).not.toMatch(/uses:|secrets\./);
  expect(job.steps.map((step) => step.run.includes("${{"))).toEqual([false]);
});

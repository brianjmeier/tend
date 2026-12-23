import { appendFileSync } from "node:fs";

import { repositoryReader } from "./release/protection";

/** The commit status by which the owner's Mac says it ran the macOS checks on a tree. */
export const CONTEXT = "local-mac";
export const describes = (tree: string): string => `tree ${tree}`;

export type State = "pending" | "success" | "failure";

type Status = {
  readonly state: string;
  readonly context: string;
  readonly description: string | null;
  readonly creator: { readonly login: string } | null;
};
type Run = {
  readonly id: number;
  readonly display_title: string;
  readonly head_repository: { readonly full_name: string } | null;
  readonly head_commit: { readonly tree_id: string };
};
type Job = { readonly name: string; readonly conclusion: string | null };

export type GitHub = (path: string) => Promise<unknown>;

const WAIT_MS = 15 * 60_000;
const LOOK_AGAIN_MS = 10_000;

/** Whether the owner's Mac passed exactly this tree, waiting for it while it is running. */
export const passedOnMac = async (
  github: GitHub,
  sleep: (ms: number) => Promise<void>,
  at: {
    readonly owner: string;
    readonly tested: string;
    readonly head: string;
  },
): Promise<boolean> => {
  const { tree } = (await github(`git/commits/${at.tested}`)) as {
    readonly tree: { readonly sha: string };
  };
  for (let waited = 0; waited < WAIT_MS; waited += LOOK_AGAIN_MS) {
    const statuses = (await github(
      `commits/${at.head}/statuses?per_page=100`,
    )) as readonly Status[];
    const latest = statuses.find(
      (one) => one.context === CONTEXT && one.creator?.login === at.owner,
    );
    if (latest?.description !== describes(tree.sha)) return false;
    if (latest.state !== "pending") return latest.state === "success";
    await sleep(LOOK_AGAIN_MS);
  }
  return false;
};

/** Whether a pull request's run already tested this tree on this base, with GitHub's own Macs. */
export const testedByGitHub = async (
  github: GitHub,
  at: {
    readonly repository: string;
    readonly tree: string;
    readonly base: string;
  },
): Promise<boolean> => {
  const { workflow_runs: runs } = (await github(
    "actions/workflows/ci.yml/runs?event=pull_request&status=success&per_page=100",
  )) as { readonly workflow_runs: readonly Run[] };
  const run = runs.find(
    (one) =>
      one.head_repository?.full_name === at.repository &&
      one.head_commit.tree_id === at.tree &&
      one.display_title.endsWith(` into main at ${at.base}`),
  );
  if (run === undefined) return false;
  const { jobs } = (await github(
    `actions/runs/${run.id}/jobs?per_page=100`,
  )) as { readonly jobs: readonly Job[] };
  const macs = jobs.filter((job) => job.name.endsWith("on macOS arm64"));
  return macs.length > 0 && macs.every((job) => job.conclusion === "success");
};

type Landed = {
  readonly event: string;
  readonly head_branch: string;
  readonly head_sha: string;
  readonly status: string;
  readonly conclusion: string | null;
};

const APPEARS_MS = 60_000;

/**
 * Whether main's own check of this commit passed, which reused its pull request's
 * run or ran CI itself. Waits for one that is running, since a landing starts it
 * together with the cut.
 */
export const provenOnMain = async (
  github: GitHub,
  sleep: (ms: number) => Promise<void>,
  commit: string,
): Promise<boolean> => {
  for (let waited = 0; ; waited += LOOK_AGAIN_MS) {
    const { workflow_runs: runs } = (await github(
      `actions/workflows/main.yml/runs?head_sha=${commit}&per_page=100`,
    )) as { readonly workflow_runs: readonly Landed[] };
    const ours = runs.filter(
      (run) =>
        run.event === "push" &&
        run.head_branch === "main" &&
        run.head_sha === commit,
    );
    if (ours.some((run) => run.conclusion === "success")) return true;
    const isRunning = ours.some((run) => run.status !== "completed");
    if (ours.length > 0 && !isRunning) return false;
    if (waited >= (isRunning ? WAIT_MS : APPEARS_MS)) return false;
    await sleep(LOOK_AGAIN_MS);
  }
};

if (import.meta.main) {
  const env = (name: string): string => {
    const value = process.env[name];
    if (value === undefined || value === "")
      throw new Error(`${name} is not set`);
    return value;
  };
  const repository = env("GITHUB_REPOSITORY");
  const github = repositoryReader(repository);
  const answer = async (): Promise<boolean> => {
    if (process.argv[2] === "main")
      return testedByGitHub(github, {
        repository,
        tree: env("TREE"),
        base: env("BASE"),
      });
    if (process.argv[2] === "cut")
      return provenOnMain(github, Bun.sleep, env("GITHUB_SHA"));
    return passedOnMac(github, Bun.sleep, {
      owner: env("GITHUB_REPOSITORY_OWNER"),
      tested: env("GITHUB_SHA"),
      head: env("HEAD_SHA"),
    });
  };
  const verified = await answer().catch((error: unknown) => {
    console.error(`${error}; GitHub will run the checks`);
    return false;
  });
  console.log(`verified=${verified}`);
  appendFileSync(env("GITHUB_OUTPUT"), `verified=${verified}\n`);
}

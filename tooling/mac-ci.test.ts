import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { failureIn, holdCache } from "./local-run";
import { checkEnv, macJobs } from "./mac-ci";
import { passedOnMac, provenOnMain, testedByGitHub } from "./mac-result";

const CI = await Bun.file(
  resolve(import.meta.dir, "../.github/workflows/ci.yml"),
).text();
let root = "";

beforeAll(async () => {
  root = await mkdtemp(join(tmpdir(), "tend-mac-ci-"));
});
afterAll(async () => {
  await rm(root, { recursive: true, force: true });
});

describe("the local checks are the macOS jobs of ci.yml", () => {
  test("every macOS suite runs once, unsharded, and nothing changes the person's default Rust", () => {
    const commands = macJobs(CI).flatMap((job) =>
      job.steps.map((step) => step.run),
    );
    for (const suite of [
      "bun run test shell",
      "bun run test computer",
      "bun run test seal",
      "bun run test mac --shard=1/1",
    ])
      expect(commands.filter((run) => run === suite)).toHaveLength(1);
    expect(commands.filter((run) => run.includes("rustup default"))).toEqual(
      [],
    );
  });

  test("a step that GitHub would run differently is refused instead of run without its settings", () => {
    const step = "run: bun run test computer";
    for (const [changed, why] of [
      [`${step} \${{ matrix.os }}`, "matrix.os"],
      [`${step}\n        env: { A: "1" }`, "(env)"],
      [`${step}\n        working-directory: apps`, "(working-directory)"],
    ] as const) {
      const workflow = CI.replace(step, changed);
      expect(workflow).not.toBe(CI);
      expect(() => macJobs(workflow)).toThrow(why);
    }
  });

  test("nothing GitHub's Macs would do is passed over in silence", () => {
    const third = CI.slice(CI.indexOf("\n  mac:\n")).replace(
      "\n  mac:\n",
      "\n  mac-more:\n",
    );
    for (const [workflow, why] of [
      [`${CI}\nenv: { A: "1" }\n`, "ci.yml as GitHub does (env)"],
      [
        CI.replace(
          "\n  mac:\n",
          "\n  mac:\n    defaults: { run: { shell: sh } }\n",
        ),
        "ci.yml's mac job as GitHub does (defaults)",
      ],
      [
        CI.replace(
          /(\n {2}mac:\n[\s\S]*?\n {4}steps:\n)/,
          "$1      - uses: ./.github/actions/warm\n",
        ),
        "cannot run ./.github/actions/warm in ci.yml's mac job",
      ],
      [CI + third, "skips its mac-more job on this Mac's word"],
    ] as const) {
      expect(workflow).not.toBe(CI);
      expect(() => macJobs(workflow)).toThrow(why);
    }
  });
});

test("the checks get the person's tools but none of their tokens, settings or home folder", () => {
  const env = checkEnv(
    {
      PATH: "/bun:/usr/bin",
      HOME: "/Users/me",
      GH_TOKEN: "secret",
      OPENAI_API_KEY: "secret",
      SSH_AUTH_SOCK: "/agent",
      RUSTUP_TOOLCHAIN: "nightly",
    },
    "/Users/me",
    "/bun-cache",
    "/scratch",
  );
  expect(env).toEqual({
    PATH: "/bun:/usr/bin",
    CARGO_HOME: "/Users/me/.cargo",
    RUSTUP_HOME: "/Users/me/.rustup",
    BUN_INSTALL_CACHE_DIR: "/bun-cache",
    CI: "true",
    HOME: "/scratch/home",
    RUNNER_TEMP: "/scratch",
    SHELL: "/bin/bash",
  });
});

test("one run holds the cache at a time, and a run that died does not hold it forever", async () => {
  const cache = join(root, "cache");
  await mkdir(cache);
  const release = holdCache(cache, 1, () => true);
  expect(() => holdCache(cache, 2, () => true)).toThrow(
    "already running here (pid 1)",
  );
  holdCache(cache, 3, () => false);
  expect(await readFile(join(cache, "running"), "utf8")).toBe("3");
  release();
  expect(() => holdCache(cache, 4, () => true)).not.toThrow();
});

const TREE = "a".repeat(40);
const OTHER = "d".repeat(40);
const mine = {
  state: "success",
  context: "local-mac",
  description: `tree ${TREE}`,
  creator: { login: "owner" },
};

/** What a pull request's run decides when GitHub lists each of `reads` in turn, newest status first. */
const decided = async (reads: readonly (readonly unknown[])[]) => {
  let looks = 0;
  let slept = 0;
  const verdict = await passedOnMac(
    async (path) =>
      path.startsWith("git/commits/")
        ? { tree: { sha: TREE } }
        : reads[Math.min(looks++, reads.length - 1)],
    async (ms) => {
      slept += ms;
    },
    { owner: "owner", tested: "merge", head: "head" },
  );
  return [verdict, slept];
};

describe("GitHub accepts a result only from the owner and only for the tree it tests", () => {
  test("a matching success is accepted, also after waiting for one that is running", async () => {
    const running = { ...mine, state: "pending" };
    expect(await decided([[mine]])).toEqual([true, 0]);
    expect(await decided([[running], [running], [mine]])).toEqual([
      true,
      20_000,
    ]);
    expect(await decided([[running]])).toEqual([false, 900_000]);
  });

  test("anything else leaves the checks to GitHub", async () => {
    for (const statuses of [
      [],
      [{ ...mine, state: "failure" }],
      [{ ...mine, description: `tree ${OTHER}` }],
      [{ ...mine, description: null }],
      [{ ...mine, creator: { login: "someone-else" } }],
      [{ ...mine, creator: null }],
      [{ ...mine, context: "another-check" }],
      [{ ...mine, state: "failure" }, mine],
      [{ ...mine, state: "pending", description: `tree ${OTHER}` }],
    ])
      expect(await decided([statuses])).toEqual([false, 0]);
  });
});

test("main reuses a pull request's run only for the same tree and base, and only if GitHub's own Macs passed in it", async () => {
  const reused = (
    macs: readonly (string | null)[],
    run: { readonly tree?: string; readonly base?: string } = {},
  ) =>
    testedByGitHub(
      async (path) =>
        path.startsWith("actions/runs/7/")
          ? {
              jobs: [
                { name: "Suite shard 1/3 on Linux", conclusion: "success" },
                ...macs.map((conclusion) => ({
                  name: "Tracer on macOS arm64",
                  conclusion,
                })),
              ],
            }
          : {
              workflow_runs: [
                {
                  id: 7,
                  head_repository: { full_name: "owner/tend" },
                  head_commit: { tree_id: run.tree ?? TREE },
                  display_title: `PR 1 into main at ${run.base ?? "base"}`,
                },
              ],
            },
      { repository: "owner/tend", tree: TREE, base: "base" },
    );
  expect(await reused(["success", "success"])).toBe(true);
  expect(await reused(["success", "skipped"])).toBe(false);
  expect(await reused([])).toBe(false);
  expect(await reused(["success"], { tree: OTHER })).toBe(false);
  expect(await reused(["success"], { base: "older" })).toBe(false);
});

test("a failed read is no result, so GitHub's Macs run", () => {
  const ran = Bun.spawnSync(
    [process.execPath, resolve(import.meta.dir, "mac-result.ts"), "main"],
    {
      env: {
        PATH: process.env.PATH,
        GITHUB_REPOSITORY: "owner/tend",
        GITHUB_OUTPUT: join(root, "output"),
        TREE: "",
      },
      stderr: "ignore",
    },
  );
  expect([ran.exitCode, ran.stdout.toString()]).toEqual([
    0,
    "verified=false\n",
  ]);
});

test("a failed step shows the cause a script named before its long evidence, once", () => {
  const evidence = Array.from({ length: 60 }, (_, at) => `t = ${at}s step`);
  expect(
    failureIn(
      ["booting", "ios-upgrade failed: no space left", ...evidence].join("\n"),
    ).split("\n"),
  ).toEqual(["ios-upgrade failed: no space left", ...evidence.slice(-25)]);
  expect(failureIn("one\nx failed: y")).toBe("one\nx failed: y");
});

describe("a cut reuses what already proved the commit it cuts", () => {
  const COMMIT = "c".repeat(40);
  const landed = {
    event: "push",
    head_branch: "main",
    head_sha: COMMIT,
    status: "completed",
    conclusion: "success",
  };
  const proven = async (reads: readonly (readonly unknown[])[]) => {
    let looks = 0;
    let slept = 0;
    const verdict = await provenOnMain(
      async (path) => {
        expect(path).toBe(
          `actions/workflows/main.yml/runs?head_sha=${COMMIT}&per_page=100`,
        );
        return { workflow_runs: reads[Math.min(looks++, reads.length - 1)] };
      },
      async (ms) => {
        slept += ms;
      },
      COMMIT,
    );
    return [verdict, slept];
  };

  test("the landing's own check counts, also after waiting for one that started together with the cut", async () => {
    const running = { ...landed, status: "in_progress", conclusion: null };
    expect(await proven([[landed]])).toEqual([true, 0]);
    expect(await proven([[], [running], [landed]])).toEqual([true, 20_000]);
    expect(
      await proven([[{ ...landed, conclusion: "failure" }, landed]]),
    ).toEqual([true, 0]);
  });

  test("a failed, foreign or missing check is no proof, and a missing one costs a minute at most", async () => {
    for (const change of [
      { conclusion: "failure" },
      { conclusion: "cancelled" },
      { event: "workflow_dispatch" },
      { head_branch: "elsewhere" },
      { head_sha: "d".repeat(40) },
    ])
      expect((await proven([[{ ...landed, ...change }]]))[0]).toBe(false);
    expect(await proven([[]])).toEqual([false, 60_000]);
    const [verdict, slept] = await proven([
      [{ ...landed, status: "queued", conclusion: null }],
    ]);
    expect([verdict, slept]).toEqual([false, 900_000]);
  });

  test("CI still runs in a cut that found no proof, and nothing is signed before either", async () => {
    const read = async (name: string) =>
      Bun.YAML.parse(
        await Bun.file(
          resolve(import.meta.dir, `../.github/workflows/${name}.yml`),
        ).text(),
      ) as {
        jobs: Record<
          string,
          {
            needs?: string | string[];
            if?: string;
            uses?: string;
            steps?: { run?: string }[];
          }
        >;
      };
    const { jobs } = await read("source");
    expect(jobs["evidence"]!.steps!.at(-1)!.run).toBe(
      "bun tooling/mac-result.ts cut",
    );
    expect(jobs["verify"]).toMatchObject({
      needs: "evidence",
      if: "${{ !cancelled() && needs.evidence.outputs.verified != 'true' }}",
      uses: "./.github/workflows/ci.yml",
    });
    const cut = (await read("cut-release")).jobs;
    expect(cut["ci"]!.uses).toBe("./.github/workflows/source.yml");
    for (const name of ["desktop", "phones", "testflight", "complete"])
      expect(cut[name]!.needs).toContain("ci");
  });
});

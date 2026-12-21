import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { checkEnv, holdCache, macJobs } from "./mac-ci";

const CI = await Bun.file(
  resolve(import.meta.dir, "../.github/workflows/ci.yml"),
).text();
const TREE = "a".repeat(40);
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
      "bun run test:shell",
      "bun run test:computer",
      "bun run test:seal",
      "bun run test:mac --shard=1/1",
    ])
      expect(commands.filter((run) => run === suite)).toHaveLength(1);
    expect(commands.filter((run) => run.includes("rustup default"))).toEqual(
      [],
    );
  });

  test("a step that GitHub would run differently is refused instead of run without its settings", () => {
    const step = "run: bun run test:computer";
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

describe("main trusts a pull request's run only if GitHub's own Macs ran in it", () => {
  const evidence = async (conclusions: readonly string[]) => {
    at += 1;
    const dir = join(root, String(at));
    await mkdir(join(dir, "bin"), { recursive: true });
    const main = Bun.YAML.parse(
      await Bun.file(
        resolve(import.meta.dir, "../.github/workflows/main.yml"),
      ).text(),
    ) as { jobs: { evidence: { steps: readonly { run: string }[] } } };
    const runs = {
      workflow_runs: [
        {
          id: 7,
          head_repository: { full_name: "owner/tend" },
          head_commit: { tree_id: TREE },
          display_title: "PR 1 into main at base",
        },
      ],
    };
    const jobs = {
      jobs: [
        { name: "Suite shard 1/3 on Linux", conclusion: "success" },
        ...conclusions.map((conclusion, index) => ({
          name: `Check ${index} on macOS arm64`,
          conclusion,
        })),
      ],
    };
    await writeFile(
      join(dir, "bin", "gh"),
      `#!/bin/bash\n[[ "$2" == */runs/7/jobs* ]] && { echo '${JSON.stringify(jobs)}'; exit; }\necho '${JSON.stringify(runs)}'\n`,
    );
    await chmod(join(dir, "bin", "gh"), 0o755);
    const ran = Bun.spawnSync(
      ["bash", "-e", "-c", main.jobs.evidence.steps[0]!.run],
      {
        env: {
          PATH: `${dir}/bin:${process.env.PATH}`,
          GITHUB_REPOSITORY: "owner/tend",
          GITHUB_OUTPUT: join(dir, "output"),
          BASE: "base",
          TREE,
        },
      },
    );
    const said = await readFile(join(dir, "output"), "utf8").catch(() => "");
    return [ran.exitCode, said.trim()];
  };

  test("all green is reused; a skipped or missing macOS job is checked again", async () => {
    expect(await evidence(["success", "success"])).toEqual([
      0,
      "verified=true",
    ]);
    expect(await evidence(["success", "skipped"])).toEqual([0, ""]);
    expect(await evidence([])).toEqual([0, ""]);
  });
});

let at = 0;
type Said = {
  readonly state: string;
  readonly description: string;
  readonly by?: string;
  readonly context?: string;
};

/** What the evidence script answers when GitHub's statuses, newest first, are each `reads` in turn. */
const answer = async (reads: readonly (readonly Said[] | "error")[]) => {
  at += 1;
  const dir = join(root, String(at));
  await mkdir(join(dir, "bin"), { recursive: true });
  for (const [index, read] of reads.entries())
    await writeFile(
      join(dir, `read-${index + 1}`),
      read === "error"
        ? "error"
        : JSON.stringify(
            read.map((one) => ({
              state: one.state,
              description: one.description,
              context: one.context ?? "local-mac",
              creator: { login: one.by ?? "owner" },
            })),
          ),
    );
  const stubs = {
    gh: `[[ "$2" == *git/commits/* ]] && { echo ${TREE}; exit 0; }
echo x >> "${dir}/count"; n=$(wc -l < "${dir}/count" | tr -d ' '); f="${dir}/read-$n"; [[ -e "$f" ]] || f="${dir}/read-${reads.length}"
[[ "$(cat "$f")" != error ]] || exit 1
jq -r "$4" "$f"`,
    sleep: ":",
  };
  for (const [name, body] of Object.entries(stubs)) {
    await writeFile(join(dir, "bin", name), `#!/bin/bash\n${body}\n`);
    await chmod(join(dir, "bin", name), 0o755);
  }
  const ran = Bun.spawnSync(
    ["bash", resolve(import.meta.dir, "mac-evidence.sh")],
    {
      env: {
        PATH: `${dir}/bin:${process.env.PATH}`,
        GITHUB_REPOSITORY: "owner/tend",
        GITHUB_REPOSITORY_OWNER: "owner",
        GITHUB_SHA: "b".repeat(40),
        HEAD_SHA: "c".repeat(40),
      },
      stderr: "ignore",
    },
  );
  return [ran.exitCode, ran.stdout.toString().trim()];
};
const matching = { state: "success", description: `tree ${TREE}` };

describe("GitHub accepts a result only from the owner and only for the tree it tests", () => {
  test("a matching success is accepted, also after waiting for one that is running", async () => {
    expect(await answer([[matching]])).toEqual([0, "true"]);
    const running = { ...matching, state: "pending" };
    expect(await answer([[running], [running], [matching]])).toEqual([
      0,
      "true",
    ]);
  });

  test("anything else leaves the checks to GitHub", async () => {
    const other = `tree ${"d".repeat(40)}`;
    for (const reads of [
      [[]],
      ["error"],
      [[{ ...matching, state: "failure" }]],
      [[{ ...matching, description: other }]],
      [[{ ...matching, by: "someone-else" }]],
      [[{ ...matching, context: "another-check" }]],
      [[{ ...matching, state: "failure" }, matching]],
      [[{ ...matching, state: "pending", description: other }]],
    ] as const)
      expect(await answer(reads)).toEqual([0, "false"]);
  });
});

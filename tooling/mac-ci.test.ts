import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

import { macJobs } from "./mac-ci";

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

  test("a step this Mac cannot fill in is refused instead of skipped", () => {
    const changed = CI.replace(
      "run: bun run test:computer",
      "run: bun run test:computer ${{ matrix.os }}",
    );
    expect(changed).not.toBe(CI);
    expect(() => macJobs(changed)).toThrow("cannot fill in");
  });
});

type Said = {
  readonly state: string;
  readonly description: string;
  readonly by?: string;
  readonly context?: string;
};

let at = 0;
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

import { afterEach, expect, test } from "bun:test";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { join, resolve } from "node:path";
import { prepareFixture } from "./fixture";
import { labBunRuntime } from "./runtime";

const runtime = labBunRuntime();

const repo = resolve(import.meta.dir, "../../..");
const cache = join(repo, ".cache/rules-engine-lab");
const roots: string[] = [];
afterEach(async () => { for (const root of roots.splice(0)) await rm(root, { recursive: true, force: true }); });

test("PR check reads reflect the fictional source rollup and its named checks", async () => {
  await mkdir(cache, { recursive: true });
  const root = await mkdtemp(join(cache, "test-pr-checks-"));
  roots.push(root);
  await prepareFixture(root);
  const program = `
    import { readFile, writeFile } from "node:fs/promises";
    import { labProfile } from ${JSON.stringify(join(import.meta.dir, "station-ports.ts"))};
    import { checksOf } from ${JSON.stringify(join(repo, "examples/stations/brian/lib/pr-station/checks.ts"))};
    const path = ${JSON.stringify(join(root, "external/github.json"))};
    const host = { manage: async (start) => { const work = start(); try { return await work.result; } finally { await work.teardown(); } } };
    const runner = labProfile().execution.commands(host);
    const answers = [];
    const cases = [
      { state: "SUCCESS" },
      { state: "FAILURE" },
      { state: "PENDING" },
      { state: "FAILURE", contexts: { nodes: [
        { __typename: "StatusContext", context: "lint", state: "SUCCESS" },
        { __typename: "CheckRun", name: "unit", status: "COMPLETED", conclusion: "FAILURE" },
      ] } },
    ];
    for (const rollup of cases) {
      const source = JSON.parse(await readFile(path, "utf8"));
      source.pulls["101"].commits.nodes[0].commit.statusCheckRollup = rollup;
      await writeFile(path, JSON.stringify(source));
      const result = await runner.run(["gh", "pr", "view", "101", "--repo", "fixture-org/fixture-repo", "--json", "headRefOid,statusCheckRollup"]);
      if (result.exitCode !== 0) throw new Error(result.stderr);
      answers.push(checksOf(result.stdout, { kind: "not-asked" }));
    }
    console.log(JSON.stringify(answers));
  `;
  const child = Bun.spawn([runtime.executable, "-e", program], {
    cwd: repo,
    env: { PATH: runtime.path, HOME: root, TMPDIR: root, XDG_CONFIG_HOME: join(root, "config"), XDG_STATE_HOME: join(root, "state"), XDG_DATA_HOME: join(root, "data"), XDG_CACHE_HOME: join(root, "cache"),
      TEND_RULES_LAB_ROOT: root, TEND_RULES_LAB_PORT: "52981", TEND_FAKE_PI_RUNTIME: runtime.executable },
    stdin: "ignore", stdout: "pipe", stderr: "pipe",
  });
  const [code, output, error] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
  if (code !== 0) throw new Error(error);
  const checks = JSON.parse(output.trim());
  const source = JSON.parse(await readFile(join(root, "external/github.json"), "utf8")) as { pulls: Record<string, { headRefOid: string }> };
  const head = source.pulls["101"]!.headRefOid;
  expect(checks).toEqual([
    { head, passed: 1, failing: [], pending: 0, skipped: 0, gap: "none" },
    { head, passed: 0, failing: ["Fixture CI rollup"], pending: 0, skipped: 0, gap: "none" },
    { head, passed: 0, failing: [], pending: 1, skipped: 0, gap: "none" },
    { head, passed: 1, failing: ["unit"], pending: 0, skipped: 0, gap: "none" },
  ]);
});

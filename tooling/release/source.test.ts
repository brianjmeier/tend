import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { $ } from "bun";

import { Failed, Refused } from "./gate";
import { source } from "./source";

let root = "";
let checkout = "";
const commits: Record<string, string> = {};

beforeAll(async () => {
  root = mkdtempSync(join(tmpdir(), "tend-source-"));
  checkout = join(root, "checkout");
  await $`git init --quiet ${checkout}`;
  const commit = async (name: string) => {
    await Bun.write(join(checkout, "release"), name);
    await Bun.write(join(checkout, "package.json"), `{"name":"${name}"}`);
    await $`git add . && git -c user.name=t -c user.email=t@t.invalid -c commit.gpgsign=false commit --quiet -m ${name}`.cwd(
      checkout,
    );
    commits[name] = (await $`git rev-parse HEAD`.cwd(checkout).text()).trim();
  };
  await commit("old");
  await $`git tag v0.1.77`.cwd(checkout);
  await commit("new");
  await $`git tag v0.1.76`.cwd(checkout);
  await $`printf '#!/bin/bash\necho "$PWD: $*" >> "$LOG"\n' > ${join(root, "bun")} && chmod +x ${join(root, "bun")}`;
  await $`mkdir ${join(root, "failing")} && printf '#!/bin/bash\nexit 3\n' > ${join(root, "failing", "bun")} && chmod +x ${join(root, "failing", "bun")}`;
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const envFor = (
  temp: string,
  change: Readonly<Record<string, string>>,
): Record<string, string> => ({
  PATH: `${root}:/usr/bin:/bin`,
  LOG: join(temp, "log"),
  GITHUB_ACTIONS: "true",
  RUNNER_TEMP: temp,
  BASELINE: commits["old"]!,
  SOURCE: commits["new"]!,
  CURRENT: "0.1.77",
  VERSION: "0.1.78",
  PUBLISHED: "true",
  REPIN: "false",
  ...change,
});

const madeIn = (temp: string) => {
  const old = join(temp, "current/release");
  const log = join(temp, "log");
  return {
    old: existsSync(old) ? readFileSync(old, "utf8") : null,
    installs: existsSync(log)
      ? readFileSync(log, "utf8").trim().split("\n").length
      : 0,
  };
};

const run = async (
  verb: string,
  change: Readonly<Record<string, string>> = {},
) => {
  const temp = mkdtempSync(join(root, "temp-"));
  const refusal = await source([verb], {
    env: envFor(temp, change),
    cwd: checkout,
  }).then(
    () => null,
    (error: unknown) => {
      if (error instanceof Refused) return error.message;
      throw error;
    },
  );
  return { refusal, ...madeIn(temp) };
};

test("the release upgraded from is checked out beside the one upgraded to, and each gets its own packages", async () => {
  expect(await run("both")).toEqual({ refusal: null, old: "old", installs: 2 });
  expect(await run("old")).toEqual({ refusal: null, old: "old", installs: 1 });
  expect(await run("new")).toEqual({ refusal: null, old: null, installs: 1 });
});

test("a commit the plan did not name is refused before anything of either release runs", async () => {
  for (const [change, why] of [
    [{ GITHUB_ACTIONS: "" }, "only a disposable CI checkout may change"],
    [{ BASELINE: "main" }, "BASELINE main is not a commit"],
    [{ SOURCE: commits["old"]! }, `this checkout is not ${commits["old"]}`],
    [
      { BASELINE: commits["new"]! },
      `${commits["new"]} is not the commit of v0.1.77`,
    ],
    [{ PUBLISHED: "false" }, "0.1.77 is not published"],
    [{ PUBLISHED: "false", CURRENT: "0.0.0" }, "0.0.0 is not published"],
    [{ VERSION: "" }, "VERSION is required"],
    [{ REPIN: "" }, "REPIN is required"],
  ] as const)
    expect(await run("both", change)).toEqual({
      refusal: why,
      old: null,
      installs: 0,
    });
});

test("a step that fails is named, even when the command says nothing", async () => {
  const temp = mkdtempSync(join(root, "temp-"));
  const failed = await source(["both"], {
    env: envFor(temp, { PATH: `${join(root, "failing")}:/usr/bin:/bin` }),
    cwd: checkout,
  }).then(
    () => null,
    (error: unknown) => (error instanceof Failed ? error.message : error),
  );
  expect([failed, madeIn(temp)]).toEqual([
    "installing the old release's packages ended with 3",
    { old: "old", installs: 0 },
  ]);
});

test("run as a script, a refusal exits 2 with its words and nothing else", async () => {
  const temp = mkdtempSync(join(root, "temp-"));
  const child = Bun.spawn(
    [process.execPath, join(import.meta.dir, "source.ts"), "all"],
    {
      cwd: checkout,
      env: envFor(temp, {}),
      stdout: "ignore",
      stderr: "pipe",
    },
  );
  const [code, said] = await Promise.all([
    child.exited,
    new Response(child.stderr).text(),
  ]);
  expect([code, said, madeIn(temp)]).toEqual([
    2,
    "source refused: usage: bun tooling/release/source.ts old, new or both\n",
    { old: null, installs: 0 },
  ]);
});

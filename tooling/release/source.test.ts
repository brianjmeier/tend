import { afterAll, beforeAll, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { $ } from "bun";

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
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

const run = (verb: string, change: Readonly<Record<string, string>> = {}) => {
  const temp = mkdtempSync(join(root, "temp-"));
  const log = join(temp, "log");
  const done = Bun.spawnSync(
    [process.execPath, join(import.meta.dir, "source.ts"), verb],
    {
      cwd: checkout,
      env: {
        PATH: `${root}:/usr/bin:/bin`,
        LOG: log,
        GITHUB_ACTIONS: "true",
        RUNNER_TEMP: temp,
        BASELINE: commits["old"]!,
        SOURCE: commits["new"]!,
        CURRENT: "0.1.77",
        VERSION: "0.1.78",
        PUBLISHED: "true",
        REPIN: "false",
        ...change,
      },
      stdout: "ignore",
      stderr: "pipe",
    },
  );
  const old = join(temp, "current/release");
  return {
    code: done.exitCode,
    said: done.stderr.toString(),
    old: existsSync(old) ? readFileSync(old, "utf8") : null,
    installs: existsSync(log)
      ? readFileSync(log, "utf8").trim().split("\n").length
      : 0,
  };
};

test("the release upgraded from is checked out beside the one upgraded to, and each gets its own packages", () => {
  expect(run("both")).toMatchObject({ code: 0, old: "old", installs: 2 });
  expect(run("old")).toMatchObject({ code: 0, old: "old", installs: 1 });
  expect(run("new")).toMatchObject({ code: 0, old: null, installs: 1 });
});

test("a commit the plan did not name is refused before anything of either release runs", () => {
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
  ] as const) {
    const { code, said, old, installs } = run("both", change);
    expect([code, said, old, installs]).toEqual([
      2,
      `source refused: ${why}\n`,
      null,
      0,
    ]);
  }
  for (const name of ["VERSION", "REPIN"])
    expect(run("both", { [name]: "" })).toMatchObject({
      code: 2,
      said: `source refused: ${name} is required\n`,
      old: null,
      installs: 0,
    });
  expect(run("all").said).toContain("source refused: usage: ");
});

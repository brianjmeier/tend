import { readFileSync } from "node:fs";
import { join } from "node:path";

import { $, needed, Refused, runCheck } from "./gate";

/** Check out the release being upgraded from, and make the checkout here the one upgraded to. */

const COMMIT = /^[a-f0-9]{40}$/;

const baselineFor = (): string => {
  const baseline = needed("BASELINE");
  if (!COMMIT.test(baseline))
    throw new Refused(`BASELINE ${baseline} is not a commit`);
  return baseline;
};

export const checkedOut = async (
  commit: string,
  dir: string,
): Promise<void> => {
  await $`git clone --quiet --local --no-checkout . ${dir}`;
  await $`git -C ${dir} checkout --quiet --detach ${commit}`;
  await $`bun install --frozen-lockfile`.cwd(dir);
};

const checkOutOld = (): Promise<void> =>
  checkedOut(baselineFor(), join(needed("RUNNER_TEMP"), "current"));

/** Hold both commits to the plan, before anything of theirs runs. */
const checkPlan = async (): Promise<void> => {
  const baseline = baselineFor();
  const source = needed("SOURCE");
  const current = needed("CURRENT");
  const commit = async (ref: string) =>
    (await $`git rev-parse --verify ${ref}`.text()).trim();
  if ((await commit("HEAD")) !== source)
    throw new Refused(`this checkout is not ${source}`);
  if (needed("PUBLISHED") !== "true") {
    const snapshot = readFileSync(
      join(import.meta.dir, "bootstrap.commit"),
      "utf8",
    ).trim();
    if (current !== "0.0.0" || baseline !== snapshot)
      throw new Refused(`${current} is not published`);
    return;
  }
  if ((await commit(`refs/tags/v${current}^{commit}`)) !== baseline)
    throw new Refused(`${baseline} is not the commit of v${current}`);
  const { exitCode } =
    await $`git merge-base --is-ancestor ${baseline} ${source}`.nothrow();
  if (exitCode !== 0)
    throw new Refused(`v${current} is not in the history of ${source}`);
};

const prepareNew = async (version: string, isRepinned: boolean) => {
  await $`bun install --frozen-lockfile`;
  if (!isRepinned) return;
  await $`bun tooling/release/upgrade.ts rehearse ${version}`;
  await $`git -c user.name=${"Upgrade rehearsal"} -c user.email=ci@tend.invalid -c commit.gpgsign=false commit --quiet -m ${"CI only: exercise the next patch"} -- packages/world/src/install.ts native/shell/Cargo.toml native/shell/Cargo.lock`;
};

if (import.meta.main)
  await runCheck("source", async () => {
    const [verb, ...rest] = process.argv.slice(2);
    if (process.env["GITHUB_ACTIONS"] !== "true")
      throw new Refused("only a disposable CI checkout may change");
    if (verb === "old" && rest.length === 0) return checkOutOld();
    if ((verb !== "new" && verb !== "both") || rest.length > 0)
      throw new Refused(
        "usage: bun tooling/release/source.ts old, new or both",
      );
    const version = needed("VERSION");
    const isRepinned = needed("REPIN") === "true";
    await checkPlan();
    if (verb === "both") await checkOutOld();
    await prepareNew(version, isRepinned);
  });

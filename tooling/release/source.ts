import { readFileSync } from "node:fs";
import { join } from "node:path";

import { $ as shell } from "bun";

import { $, Failed, neededIn, Refused, runCheck, type Env } from "./gate";

/** Check out the release being upgraded from, and make the checkout here the one upgraded to. */

const COMMIT = /^[a-f0-9]{40}$/;

export type Place = { readonly env: Env; readonly cwd: string };

const inPlace = (place: Place, command: ReturnType<typeof $>) =>
  command.cwd(place.cwd).env({ ...place.env });

/** A step that fails says which it was, as a failed command's error holds only its exit code. */
const step = async <Done>(what: string, work: Promise<Done>): Promise<Done> => {
  try {
    return await work;
  } catch (error) {
    if (!(error instanceof shell.ShellError)) throw error;
    const said = error.stderr.toString().trim();
    throw new Failed(
      `${what} ended with ${error.exitCode}${said === "" ? "" : `: ${said}`}`,
    );
  }
};

const baselineFor = (env: Env): string => {
  const baseline = neededIn(env, "BASELINE");
  if (!COMMIT.test(baseline))
    throw new Refused(`BASELINE ${baseline} is not a commit`);
  return baseline;
};

export const checkedOut = async (
  place: Place,
  commit: string,
  dir: string,
): Promise<void> => {
  await step(
    "cloning the old release",
    inPlace(place, $`git clone --quiet --local --no-checkout . ${dir}`),
  );
  await step(
    "checking out the old release",
    inPlace(place, $`git -C ${dir} checkout --quiet --detach ${commit}`),
  );
  await step(
    "installing the old release's packages",
    inPlace({ ...place, cwd: dir }, $`bun install --frozen-lockfile`),
  );
};

const checkOutOld = (place: Place): Promise<void> =>
  checkedOut(
    place,
    baselineFor(place.env),
    join(neededIn(place.env, "RUNNER_TEMP"), "current"),
  );

/** Hold both commits to the plan, before anything of theirs runs. */
const checkPlan = async (place: Place): Promise<void> => {
  const { env } = place;
  const baseline = baselineFor(env);
  const source = neededIn(env, "SOURCE");
  const current = neededIn(env, "CURRENT");
  const commit = async (ref: string) =>
    (
      await step(
        `reading ${ref}`,
        inPlace(place, $`git rev-parse --verify ${ref}`).text(),
      )
    ).trim();
  if ((await commit("HEAD")) !== source)
    throw new Refused(`this checkout is not ${source}`);
  if (neededIn(env, "PUBLISHED") !== "true") {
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
  const { exitCode } = await inPlace(
    place,
    $`git merge-base --is-ancestor ${baseline} ${source}`,
  ).nothrow();
  if (exitCode !== 0)
    throw new Refused(`v${current} is not in the history of ${source}`);
};

const prepareNew = async (
  place: Place,
  version: string,
  isRepinned: boolean,
) => {
  await step(
    "installing the new release's packages",
    inPlace(place, $`bun install --frozen-lockfile`),
  );
  if (!isRepinned) return;
  await step(
    "pinning the next patch",
    inPlace(place, $`bun tooling/release/upgrade.ts rehearse ${version}`),
  );
  await step(
    "committing the next patch",
    inPlace(
      place,
      $`git -c user.name=${"Upgrade rehearsal"} -c user.email=ci@tend.invalid -c commit.gpgsign=false commit --quiet -m ${"CI only: exercise the next patch"} -- packages/world/src/install.ts native/shell/Cargo.toml native/shell/Cargo.lock`,
    ),
  );
};

export const source = async (
  words: readonly string[],
  place: Place,
): Promise<void> => {
  const [verb, ...rest] = words;
  if (place.env["GITHUB_ACTIONS"] !== "true")
    throw new Refused("only a disposable CI checkout may change");
  if (verb === "old" && rest.length === 0) return checkOutOld(place);
  if ((verb !== "new" && verb !== "both") || rest.length > 0)
    throw new Refused("usage: bun tooling/release/source.ts old, new or both");
  const version = neededIn(place.env, "VERSION");
  const isRepinned = neededIn(place.env, "REPIN") === "true";
  await checkPlan(place);
  if (verb === "both") await checkOutOld(place);
  await prepareNew(place, version, isRepinned);
};

if (import.meta.main)
  await runCheck("source", () =>
    source(process.argv.slice(2), { env: process.env, cwd: process.cwd() }),
  );

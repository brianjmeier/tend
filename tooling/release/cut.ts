import { appendFileSync, readFileSync } from "node:fs";

import { PINS, pinnedIn, releaseTag } from "../../apps/channel/src/pins";
import { newerVersion } from "../../packages/protocol/src/health";
import { Failed, needed, Refused, runCheck } from "./gate";
import { buildersIn, isInstalled } from "./installed";

/** Decide whether the commit that started this run becomes the next candidate. */

export type Ran = { readonly code: number; readonly stdout: string };
export type Git = (args: readonly string[]) => Promise<Ran>;
export type Read = (path: string) => string;
export type Started = "landing" | "person";
export type Decided =
  | {
      readonly kind: "cut";
      readonly version: string;
      readonly commit: string;
      readonly commits: string;
    }
  | { readonly kind: "stopped"; readonly why: string };

const RELEASED = "apps/daemon/src/launched-with/released.json";
const STABLE = /^v\d+\.\d+\.\d+$/;

const pinnedHere = (read: Read): string => {
  const pins = PINS.map((pin) => pinnedIn(pin, read(pin.path)));
  const [first] = pins;
  if (!first || pins.some((one) => one !== first) || !STABLE.test(`v${first}`))
    throw new Failed(
      `the version pins disagree or are not major.minor.patch: ${pins.join(", ")}`,
    );
  return first;
};

export const decide = async (
  git: Git,
  read: Read,
  started: Started,
): Promise<Decided> => {
  const said = async (...args: string[]): Promise<string> => {
    const { code, stdout } = await git(args);
    if (code !== 0) throw new Failed(`git ${args.join(" ")} did not succeed`);
    return stdout.trim();
  };
  if ((await said("rev-parse", "--is-shallow-repository")) !== "false")
    throw new Refused("a cut needs all of main's history");
  const head = await said("rev-parse", "HEAD");
  const version = pinnedHere(read);
  const released = (await said("tag", "--list", "v*"))
    .split("\n")
    .filter((tag) => STABLE.test(tag));
  if (released.includes(releaseTag(version)))
    return {
      kind: "stopped",
      why: `Tend ${version} is released and main still carries that number. The next candidate waits until main moves to the number after it.`,
    };
  const above = released.find((tag) => !newerVersion(version, tag.slice(1)));
  if (above !== undefined)
    throw new Failed(`main carries ${version}, which is not above ${above}`);

  const last = await said(
    ...["describe", "--tags", "--abbrev=0"],
    ...["--match", "v*", "--match", "candidate-*", head],
  );
  if ((await said("rev-parse", `${last}^{commit}`)) === head)
    return { kind: "stopped", why: `This commit is already out as ${last}.` };
  if (started === "landing") {
    // Candidates after a released one lost their number with it, so they count as not cut.
    const carried = pinnedIn(
      PINS[0]!,
      await said("show", `${last}:${PINS[0]!.path}`),
    );
    const since =
      carried === version
        ? last
        : await said("describe", "--tags", "--abbrev=0", "--match", "v*", head);
    const changed = (
      await said("diff", "--name-only", "--no-renames", "-z", since, head)
    )
      .split("\0")
      .filter((path) => path !== "");
    const builders = await buildersIn(async (path) => read(path));
    const numbers = [...PINS.map((pin) => pin.path), RELEASED];
    if (
      changed.every(
        (path) => !isInstalled(path, builders) || numbers.includes(path),
      )
    )
      return {
        kind: "stopped",
        why: `Nothing a person installs changed since ${since}.`,
      };
  }
  return {
    kind: "cut",
    version,
    commit: head.slice(0, 8),
    commits: await said("rev-list", "--count", head),
  };
};

const here: Git = async (args) => {
  const child = Bun.spawn(["git", ...args], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "inherit",
  });
  const stdout = await new Response(child.stdout).text();
  return { code: await child.exited, stdout };
};

if (import.meta.main)
  await runCheck("cut", async () => {
    if (needed("GITHUB_REF") !== "refs/heads/main")
      throw new Refused("a candidate is cut only from main");
    const event = needed("GITHUB_EVENT_NAME");
    if (event !== "push" && event !== "workflow_dispatch")
      throw new Refused(`${event} does not cut a candidate`);
    const decided = await decide(
      here,
      (path) => readFileSync(path, "utf8"),
      event === "push" ? "landing" : "person",
    );
    for (const [key, value] of Object.entries(decided))
      if (key !== "why")
        appendFileSync(needed("GITHUB_OUTPUT"), `${key}=${value}\n`);
    appendFileSync(
      needed("GITHUB_STEP_SUMMARY"),
      decided.kind === "cut"
        ? `## Cutting candidate ${decided.commit}\n\nIt becomes Tend ${decided.version} if you release it.\n`
        : `## No candidate cut\n\n${decided.why}\n`,
    );
  });

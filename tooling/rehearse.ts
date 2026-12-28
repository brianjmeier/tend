import {
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statfsSync,
  symlinkSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { $ } from "bun";

import { pinnedIn, PINS } from "../apps/channel/src/pins";
import {
  allPassed,
  checkEnv,
  cloneAt,
  dropOwnBuilds,
  type LocalRun,
  said,
  startRun,
  tookWords,
} from "./local-run";
import { phoneNumberOf, plan, setTestPins } from "./release/upgrade";
import type { Env } from "./release/gate";
import { ensurePinnedBun, withBunOnPath, REPO_ROOT } from "./toolchain";

/** Rehearse the iPhone and iPad upgrades from the published release to this commit, as GitHub does before a tag. */

const REPOSITORY = "brianjmeier/tend";
const MINUTE = 60_000;
const LOW_BYTES = 12 * 1024 ** 3;

export type Planned = {
  readonly head: string;
  readonly baseline: string;
  /** The version everyone has, which the upgrades start from. */
  readonly current: string;
  readonly version: string;
  /** The build numbers of the phone apps at those two versions. */
  readonly previous: string;
  readonly number: string;
};

type Rehearsal = Planned & {
  readonly repo: string;
  readonly run: LocalRun;
  /** The person's tools, with a throwaway HOME and none of their tokens. */
  readonly sealed: Env;
  /** This commit as it is, whose release scripts run the checks. */
  readonly tools: string;
  readonly made: string;
};

/** A clone to build from, at a version other than its own if one is given. */
export const checkout = async (
  {
    repo,
    run,
    sealed,
  }: {
    readonly repo: string;
    readonly run: Pick<LocalRun, "scratch">;
    readonly sealed: Env;
  },
  name: string,
  commit: string,
  version: string | null,
): Promise<string> => {
  const dir = join(run.scratch, name);
  await cloneAt(repo, commit, dir);
  await $`bun install --frozen-lockfile`
    .cwd(dir)
    .env({ ...sealed })
    .quiet();
  if (version !== null) {
    setTestPins(version, dir);
    await $`git -c user.name=${"Tend rehearsal"} -c user.email=ci@tend.invalid -c commit.gpgsign=false commit --quiet -m ${`Rehearse ${version}`} -- ${PINS.map((pin) => pin.path)}`
      .cwd(dir)
      .quiet();
  }
  return dir;
};

/** The commit to test at the version being rehearsed. */
const candidate = (
  one: Rehearsal,
  name: string,
  version: string,
): Promise<string> => {
  const pin = pinnedIn(
    PINS[0]!,
    readFileSync(join(one.tools, PINS[0]!.path), "utf8"),
  );
  return checkout(one, name, one.head, pin === version ? null : version);
};

const cargoOf = (run: LocalRun): string => join(run.cache, "cargo-ios");

/** Let both checkouts share one Cargo folder, kept between runs. They build one at a time. */
const shareCargo = (run: LocalRun, dir: string): void => {
  mkdirSync(cargoOf(run), { recursive: true });
  mkdirSync(join(dir, ".cache"), { recursive: true });
  symlinkSync(cargoOf(run), join(dir, ".cache", "cargo"));
};

/** What `make` left in its folder, or what an earlier run did for the same key. Older keys are dropped. */
export const kept = async (
  cache: string,
  scratch: string,
  name: string,
  key: string,
  make: (out: string) => Promise<void>,
): Promise<string> => {
  const folder = join(cache, "kept", name);
  const at = join(folder, key);
  if (existsSync(at)) {
    console.log(`  KEPT  ${name}`);
    return at;
  }
  const out = join(scratch, `made-${name}`);
  mkdirSync(out);
  await make(out);
  rmSync(folder, { recursive: true, force: true });
  mkdirSync(folder, { recursive: true });
  renameSync(out, at);
  return at;
};

/** What the phone release scripts read. */
export const phoneEnv = (
  {
    current,
    version,
    previous,
    number,
  }: Pick<Planned, "current" | "version" | "previous" | "number">,
  env: Env,
  base: string,
  temp: string,
): Env => {
  mkdirSync(temp, { recursive: true });
  return {
    ...env,
    BASE_DIR: base,
    RUNNER_TEMP: temp,
    CURRENT: current,
    VERSION: version,
    OLD_NUMBER: previous,
    BUILD_NUMBER: number,
  };
};

const ios = async (one: Rehearsal): Promise<void> => {
  const { run, tools, baseline, head, current, version, made } = one;
  const xcode = Bun.hash(await said($`xcodebuild -version`)).toString(16);
  const temp = join(run.scratch, "ios");
  const old = await checkout(one, "ios-old", baseline, null);
  const next = await candidate(one, "ios-new", version);
  for (const dir of [old, next]) shareCargo(run, dir);
  const env = phoneEnv(one, one.sealed, old, temp);
  const script = (name: string, words: readonly string[], extra: Env = {}) =>
    run.step("ios", name, ["bun", "tooling/release/ios-upgrade.ts", ...words], {
      cwd: next,
      env: { ...env, ...extra },
      limitMs: 20 * MINUTE,
    });
  const parts = await said(
    $`git -C ${tools} rev-parse HEAD:tooling/release/pairing HEAD:tooling/release/mobile-ios.swift HEAD:tooling/release/ios-upgrade.ts`,
  );
  const runner = await kept(
    run.cache,
    run.scratch,
    "ios-runner",
    `${xcode}-${Bun.hash(parts).toString(16)}`,
    (out) =>
      script("build the UI test runner", ["runner"], {
        TEND_IOS_UI_CACHE: out,
      }),
  );
  const app = (side: "new" | "old", at: string, commit: string) =>
    kept(
      run.cache,
      run.scratch,
      `ios-${side}`,
      `${commit}-${at}-${xcode}-${made}`,
      async (out) => {
        await script(`build ${at}`, ["build", side]);
        await $`tar -xzf ${join(temp, `sim-${side}.tar.gz`)} -C ${out}`.quiet();
      },
    );
  const now = await app("new", version, head);
  const was = await app("old", current, baseline);
  const ended = await Promise.allSettled(
    ["iPhone", "iPad"].map((family) =>
      run.step(
        "ios",
        `${current} to ${version} on ${family}`,
        [
          ...["bun", "tooling/release/ios-upgrade.ts", "upgrade", family],
          ...[join(was, "Tend.app"), join(now, "Tend.app")],
        ],
        {
          cwd: next,
          env: {
            ...phoneEnv(one, one.sealed, old, join(temp, family)),
            TEND_IOS_UI_CACHE: runner,
          },
          limitMs: 20 * MINUTE,
        },
      ),
    ),
  );
  for (const each of ended) if (each.status === "rejected") throw each.reason;
};

/** What builds the kept apps besides their own source. */
const BUILDERS = ["tooling/rehearse.ts", "tooling/release/ios-upgrade.ts"];

/** What upgrades to what, once main counts this many commits. */
export const plannedFor = async (
  head: string,
  commits: number,
): Promise<Planned> => {
  const { tagName: tag, assets } =
    (await $`gh release view --repo ${REPOSITORY} --json tagName,assets`
      .quiet()
      .json()) as {
      readonly tagName: string;
      readonly assets: readonly { readonly name: string }[];
    };
  await said($`git fetch --quiet --no-tags origin tag ${tag}`);
  const baseline = await said(
    $`git rev-parse --verify ${`refs/tags/${tag}^{commit}`}`,
  );
  const pinned = await Promise.all(
    PINS.map(
      async (pin) =>
        pinnedIn(pin, await said($`git show ${`${head}:${pin.path}`}`)) ?? "",
    ),
  );
  const { current, version, previous, number } = plan({
    release: false,
    commits,
    previous: phoneNumberOf(
      [{ tag_name: tag, draft: false, prerelease: false, assets }],
      tag,
    ),
    current: tag.slice(1),
    pinned,
    sha: head,
    onMain: false,
    baseline,
  });
  return { head, baseline, current, version, previous, number };
};

export const rehearsed = async (
  planned: Planned,
): Promise<"passed" | "failed" | "stopped"> => {
  const { head, current, version } = planned;
  console.log(
    `Rehearsing ${current} to ${version} at ${head.slice(0, 12)} on iPhone and iPad`,
  );
  const run = startRun(
    join(homedir(), ".cache", "tend-rehearse"),
    join(REPO_ROOT, ".cache", "tend", "rehearse"),
  );
  const { bavail, bsize } = statfsSync(run.cache);
  if (bavail * bsize < LOW_BYTES)
    console.log(
      `  Only ${Math.floor((bavail * bsize) / 1024 ** 3)} GiB is free, so a build may fail. ${run.cache} can be deleted to make room.`,
    );
  try {
    const bunCache = await said($`${process.execPath} pm cache`);
    const sealed = checkEnv(withBunOnPath(), homedir(), bunCache, run.scratch);
    mkdirSync(join(run.scratch, "home"));
    const one: Rehearsal = {
      ...planned,
      repo: REPO_ROOT,
      run,
      sealed,
      tools: await checkout(
        { repo: REPO_ROOT, run, sealed },
        "tools",
        head,
        null,
      ),
      made: Bun.hash(
        `${Bun.version} ${await said($`rustc --version`)} ${await said($`git rev-parse ${BUILDERS.map((path) => `${head}:${path}`)}`)}`,
      ).toString(16),
    };
    const passed = await allPassed([
      ios(one).finally(() => dropOwnBuilds(cargoOf(run), one.tools, sealed)),
    ]);
    if (run.isStopped()) return "stopped";
    return passed ? "passed" : "failed";
  } finally {
    run.close();
  }
};

if (import.meta.main) {
  await ensurePinnedBun();
  if (process.argv.length > 2) {
    console.error(
      "rehearse refused: it takes no words. It upgrades the iPhone and iPad apps; GitHub rehearses the others, as docs/local-cd.md says.",
    );
    process.exit(2);
  }
  const started = performance.now();
  const head = await said($`git rev-parse HEAD`);
  const planned = await plannedFor(
    head,
    Number(await said($`git rev-list --count ${head}`)),
  );
  const isDirty = (await said($`git status --porcelain`)) !== "";
  if (isDirty)
    console.log("Uncommitted changes are not part of this rehearsal.");
  const ended = await rehearsed(planned);
  console.log(
    `${ended.toUpperCase()}${ended === "passed" && isDirty ? ` at ${planned.head.slice(0, 12)}, without your uncommitted changes,` : ""} in ${tookWords(performance.now() - started)} · logs in .cache/tend/rehearse`,
  );
  process.exitCode = ended === "passed" ? 0 : 1;
}

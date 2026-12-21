import { appendFileSync, readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import {
  PINS,
  pinnedIn,
  releaseTag,
  repinned,
} from "../../apps/channel/src/pins";
import { realClock } from "../../packages/world/src/real-clock";
import { sleep } from "../../packages/world/src/index";
import { RELEASE_TOOLING, mobileCode, nextVersion } from "./upgrade";

export type Ran = {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
};
export type Run = (argv: readonly string[]) => Promise<Ran>;
export type Files = {
  readonly read: (path: string) => string;
  readonly write: (path: string, text: string) => void;
};
export type Clock = {
  readonly now: () => number;
  readonly pause: (ms: number) => Promise<void>;
};
export type Report = {
  readonly summary: (markdown: string) => void;
  readonly output: (key: string, value: string) => void;
};
export type Io = {
  readonly run: Run;
  readonly files: Files;
  readonly clock: Clock;
  readonly report: Report;
};
export type Setup = {
  readonly distribution: string;
  readonly author: { readonly name: string; readonly email: string };
};
export type Attempt = "first" | "retry";
export type Phase = "land" | "watch";
export type Cut = {
  readonly version: string;
  readonly branch: string;
  readonly main: string;
  readonly head: string;
  readonly pr: string;
};
export type Tagged = { readonly version: string; readonly sha: string };
type Stopped = { readonly kind: "stopped"; readonly why: string };
type Failed = { readonly kind: "failed"; readonly why: string };
export type Bumped =
  | Stopped
  | Failed
  | ({ readonly kind: "gating"; readonly overrode: readonly string[] } & Cut);
export type Landed = Stopped | Failed | ({ readonly kind: "tagged" } & Tagged);
export type Watched =
  | { readonly kind: "released"; readonly url: string }
  | { readonly kind: "candidate"; readonly url: string }
  | Failed;

export const BUDGET_MINUTES: { readonly [P in Phase]: number } = {
  land: 330,
  watch: 330,
};

const UPDATE = "update.yml";
const CI = "ci.yml";
const RELEASED = "apps/daemon/src/launched-with/released.json";
const FLAKY = ["iPhone · in-place upgrade", "iPad · in-place upgrade"];
const FOLLOWS_FLAKY = ["Upgrade gate"];
const RERUNS = 2;
const MINUTE = 60_000;
const POLL = 15_000;
const RUN_APPEARS = 30 * MINUTE;
const STABLE_TAG = /^v\d+\.\d+\.\d+$/;
const RECUT = "run Cut a release by hand with retry to re-cut on top of main";

const subject = (version: string): string =>
  `Release Tend ${version} and record what its Tendies read`;
const branchOf = (version: string): string => `codex/public/release-${version}`;
const rehearsalOf = (version: string): string =>
  `codex/public/rehearse-${version}`;
const later = (one: string, other: string): string =>
  mobileCode(one) >= mobileCode(other) ? one : other;

const succeeded = async (io: Io, argv: readonly string[]): Promise<string> => {
  const ran = await io.run(argv);
  if (ran.code !== 0)
    throw new Error(`${argv.join(" ")} failed: ${ran.stderr.trim()}`);
  return ran.stdout;
};

const must = async (io: Io, argv: readonly string[]): Promise<string> =>
  (await succeeded(io, argv)).trim();

const deadline = (io: Io, phase: Phase): number =>
  io.clock.now() + BUDGET_MINUTES[phase] * MINUTE;

const until = async <T>(
  clock: Clock,
  ends: number,
  look: () => Promise<T | null>,
): Promise<T | null> => {
  for (;;) {
    const seen = await look();
    if (seen !== null) return seen;
    if (clock.now() >= ends) return null;
    await clock.pause(POLL);
  }
};

const late = (phase: Phase, pending: string, after: string): Failed => ({
  kind: "failed",
  why: `Out of time: the ${phase} job's ${BUDGET_MINUTES[phase]}-minute budget ran out while ${pending}. ${after}`,
});

const as = (git: Setup["author"]): string[] => [
  "-c",
  `user.name=${git.name}`,
  "-c",
  `user.email=${git.email}`,
];

const listed = z.array(z.object({ databaseId: z.number(), url: z.string() }));
const titled = z.array(
  z.object({
    databaseId: z.number(),
    url: z.string(),
    displayTitle: z.string(),
  }),
);
const states = z.array(z.object({ status: z.string(), url: z.string() }));
const job = z.object({
  name: z.string(),
  conclusion: z.string(),
  url: z.string(),
});
const viewed = z.object({
  attempt: z.number(),
  status: z.string(),
  conclusion: z.string(),
  url: z.string(),
  jobs: z.array(job),
});
type Job = z.infer<typeof job>;
type Found = { readonly id: string; readonly url: string };
type Gate =
  | {
      readonly kind: "passed";
      readonly url: string;
      readonly candidate: boolean;
    }
  | {
      readonly kind: "failed";
      readonly url: string;
      readonly jobs: readonly Job[];
    }
  | { readonly kind: "late" };

const found = async (
  io: Io,
  ends: number,
  workflow: string,
  filter: readonly string[],
): Promise<Found | null> =>
  until(io.clock, Math.min(ends, io.clock.now() + RUN_APPEARS), async () => {
    const [first] = listed.parse(
      JSON.parse(
        await must(io, [
          "gh",
          "run",
          "list",
          "--workflow",
          workflow,
          ...filter,
          "--json",
          "databaseId,url",
          "--limit",
          "1",
        ]),
      ),
    );
    return first === undefined
      ? null
      : { id: String(first.databaseId), url: first.url };
  });

const failedJobs = (jobs: readonly Job[]): Job[] =>
  jobs.filter(
    (one) =>
      one.conclusion !== "" &&
      !["success", "skipped", "neutral"].includes(one.conclusion),
  );
const stopsEarly = (one: Job): boolean =>
  !FLAKY.includes(one.name) && !FOLLOWS_FLAKY.includes(one.name);
const flakyOnly = (failed: readonly Job[]): boolean =>
  failed.some((one) => FLAKY.includes(one.name)) && !failed.some(stopsEarly);

const gated = async (
  io: Io,
  ends: number,
  id: string,
  phase: Phase,
): Promise<Gate> => {
  for (let attempt = 1; ; attempt += 1) {
    const seen = await until(io.clock, ends, async () => {
      const one = viewed.parse(
        JSON.parse(
          await must(io, [
            "gh",
            "run",
            "view",
            id,
            "--json",
            "attempt,status,conclusion,url,jobs",
          ]),
        ),
      );
      if (one.attempt < attempt) return null;
      if (one.status === "completed") return one;
      const failed = failedJobs(one.jobs);
      if (failed.some(stopsEarly)) return one;
      if (
        phase === "watch" &&
        failed.length === 0 &&
        one.jobs.some(
          (job) =>
            job.name === "Candidate ready for QA" &&
            job.conclusion === "success",
        )
      )
        return one;
      return null;
    });
    if (seen === null) return { kind: "late" };
    const failed = failedJobs(seen.jobs);
    if (seen.status === "completed" && seen.conclusion === "success")
      return { kind: "passed", url: seen.url, candidate: false };
    if (seen.status !== "completed" && failed.length === 0)
      return { kind: "passed", url: seen.url, candidate: true };
    if (attempt > RERUNS || !flakyOnly(failed)) {
      if (seen.status !== "completed")
        await io.run(["gh", "run", "cancel", id]);
      return { kind: "failed", url: seen.url, jobs: failed };
    }
    await must(io, ["gh", "run", "rerun", id, "--failed"]);
  }
};

const jobLines = (jobs: readonly Job[]): string =>
  jobs.length === 0
    ? "No job failed by name; open the run."
    : jobs.map((one) => `- [${one.name}](${one.url})`).join("\n");

const pinnedOnMain = (io: Io): string => {
  const pins = PINS.map((pin) => pinnedIn(pin, io.files.read(pin.path)));
  const [first] = pins;
  if (
    first === null ||
    first === undefined ||
    pins.some((one) => one !== first) ||
    !STABLE_TAG.test(`v${first}`)
  )
    throw new Error(
      `main's version pins disagree or are not major.minor.patch: ${pins.join(", ")}`,
    );
  return first;
};

const decided = async (
  io: Io,
  setup: Setup,
  attempt: Attempt,
): Promise<Bumped> => {
  await must(io, ["git", "fetch", "--tags", "origin", "main"]);
  const main = await must(io, ["git", "rev-parse", "refs/remotes/origin/main"]);
  const published = await must(io, [
    "gh",
    "release",
    "view",
    "--repo",
    setup.distribution,
    "--json",
    "tagName",
    "--jq",
    ".tagName",
  ]);
  if (!STABLE_TAG.test(published))
    throw new Error(
      `the latest release ${published} is not a stable version tag`,
    );
  if (
    (await must(io, [
      "git",
      "rev-list",
      "--count",
      `refs/tags/${published}..${main}`,
    ])) === "0"
  )
    return { kind: "stopped", why: `nothing new since ${published}` };
  const running = states
    .parse(
      JSON.parse(
        await must(io, [
          "gh",
          "run",
          "list",
          "--workflow",
          UPDATE,
          "--event",
          "workflow_run",
          "--json",
          "status,url",
          "--limit",
          "20",
        ]),
      ),
    )
    .find((one) => one.status !== "completed");
  if (running !== undefined)
    return {
      kind: "stopped",
      why: `a release is still running at ${running.url}; the next run cuts once it ends`,
    };
  const tags = (await must(io, ["git", "tag", "--list", "v*"]))
    .split("\n")
    .filter((one) => STABLE_TAG.test(one))
    .map((one) => one.slice(1));
  const highest = tags.reduce(later, published.slice(1));
  await must(io, ["git", "checkout", "--quiet", "--detach", main]);
  const pinned = pinnedOnMain(io);
  const version = nextVersion(later(highest, pinned));
  const overrode: string[] = [];
  const spent = mobileCode(highest) > mobileCode(published.slice(1));
  const untagged = mobileCode(pinned) > mobileCode(highest);
  if (attempt === "retry" && spent)
    overrode.push(
      `the spent tag ${releaseTag(highest)}, above the latest published release ${published}`,
    );
  if (attempt === "retry" && untagged)
    overrode.push(`main's untagged pin ${pinned}`);
  if (attempt === "first" && spent)
    return {
      kind: "failed",
      why: `${releaseTag(highest)} is above the latest published release ${published}: its release never published, so that tag is spent. A person must look at its run, any draft release and any TestFlight build, then run Cut a release by hand with retry to cut ${version}.`,
    };
  if (attempt === "first" && untagged)
    return {
      kind: "failed",
      why: `main pins ${pinned} with no ${releaseTag(pinned)} tag: an earlier cut landed it untagged. A person must look, then ${RECUT} as ${version}; its rehearsal tests that tree before any tag.`,
    };
  const branch = branchOf(version);
  const tried = (
    await must(io, [
      "git",
      "ls-remote",
      "--heads",
      "origin",
      `refs/heads/${branch}`,
    ])
  ).split("\t")[0]!;
  if (tried !== "") {
    await must(io, ["git", "fetch", "origin", `refs/heads/${branch}`]);
    const parent = await must(io, ["git", "rev-parse", `${tried}^`]);
    if (parent === main && attempt === "first")
      return {
        kind: "failed",
        why: `${branch} was already tried on main ${main} and did not land. A person must look at its run, then run Cut a release by hand with retry to delete it and cut again.`,
      };
    if (parent === main)
      overrode.push(
        `the release branch ${branch} already tried on main ${main}, now deleted`,
      );
    await must(io, ["git", "push", "origin", "--delete", branch]);
  }
  await must(io, ["git", "checkout", "-B", branch, main]);
  for (const pin of PINS) {
    const text = repinned(pin, io.files.read(pin.path), version);
    if (text === null) throw new Error(`no version pin in ${pin.path}`);
    io.files.write(pin.path, text);
  }
  io.files.write(
    RELEASED,
    await succeeded(io, ["bun", "tooling/guidance.ts", "released", version]),
  );
  await must(io, [
    "git",
    "add",
    "--",
    ...PINS.map((pin) => pin.path),
    RELEASED,
  ]);
  await must(io, [
    "git",
    ...as(setup.author),
    "commit",
    "--quiet",
    "-m",
    subject(version),
  ]);
  const head = await must(io, ["git", "rev-parse", "HEAD"]);
  await must(io, ["git", "push", "origin", `HEAD:refs/heads/${branch}`]);
  const pr = await must(io, [
    "gh",
    "pr",
    "create",
    "--base",
    "main",
    "--head",
    branch,
    "--title",
    subject(version),
    "--body",
    `The cut release workflow pinned Tend ${version} on main ${main}. Once CI passes it lands like any pull request, then the cut rehearses the commit it lands as and tags that commit.`,
  ]);
  return { kind: "gating", overrode, version, branch, main, head, pr };
};

const headed = (result: Stopped | Failed): string =>
  `## ${result.kind === "stopped" ? "No release cut" : "Release cut failed"}\n\n${result.why}`;

export const bump = async (
  io: Io,
  setup: Setup,
  attempt: Attempt,
): Promise<Bumped> => {
  const result = await decided(io, setup, attempt);
  io.report.output("state", result.kind);
  if (result.kind !== "gating") {
    io.report.summary(headed(result));
    return result;
  }
  const { kind, overrode, ...cut } = result;
  for (const [key, value] of Object.entries(cut)) io.report.output(key, value);
  const overrides =
    attempt === "first"
      ? ""
      : `\n\nThis retry overrode${overrode.length === 0 ? " nothing." : `:\n\n${overrode.map((one) => `- ${one}`).join("\n")}`}`;
  io.report.summary(
    `## Cutting Tend ${cut.version}\n\nLanding ${cut.pr} (${cut.head}), pinned on main ${cut.main}.${overrides}`,
  );
  return result;
};

const landed = async (io: Io, setup: Setup, cut: Cut): Promise<Landed> => {
  const ends = deadline(io, "land");
  const unmerged = `Nothing was merged or released; the pull request ${cut.pr} stays open, and ${RECUT}.`;
  const ci = await found(io, ends, CI, [
    "--commit",
    cut.head,
    "--event",
    "pull_request",
  ]);
  if (ci === null)
    return late("land", `waiting for CI to start on ${cut.pr}`, unmerged);
  const checked = await gated(io, ends, ci.id, "land");
  if (checked.kind === "late")
    return late("land", `CI was still running on ${cut.pr}`, unmerged);
  if (checked.kind === "failed")
    return {
      kind: "failed",
      why: `CI failed on ${cut.pr}: ${checked.url}\n\n${jobLines(checked.jobs)}\n\n${unmerged}`,
    };
  const merge = await io.run([
    "gh",
    "pr",
    "merge",
    cut.pr,
    "--rebase",
    "--match-head-commit",
    cut.head,
  ]);
  if (merge.code !== 0)
    return {
      kind: "failed",
      why: `Merging ${cut.pr} failed: ${merge.stderr.trim()}\n\n${unmerged}`,
    };
  const untagged = `Nothing was tagged or released; main pins ${cut.version} untagged, so ${RECUT}.`;
  return rehearsedAndTagged(io, setup, cut, ends, untagged).catch(
    (error: unknown): Failed => ({
      kind: "failed",
      why: `${error instanceof Error ? error.message : String(error)}\n\n${untagged}`,
    }),
  );
};

const rehearsedAndTagged = async (
  io: Io,
  setup: Setup,
  cut: Cut,
  ends: number,
  untagged: string,
): Promise<Landed> => {
  const sha = await must(io, [
    "gh",
    "pr",
    "view",
    cut.pr,
    "--json",
    "mergeCommit",
    "--jq",
    ".mergeCommit.oid",
  ]);
  const rehearsal = rehearsalOf(cut.version);
  const kept = `The branch ${rehearsal} stays for inspection. ${untagged}`;
  await must(io, ["git", "fetch", "origin", "main"]);
  await must(io, ["git", "push", "origin", `${sha}:refs/heads/${rehearsal}`]);
  await must(io, ["gh", "workflow", "run", UPDATE, "--ref", rehearsal]);
  const run = await found(io, ends, UPDATE, [
    "--branch",
    rehearsal,
    "--commit",
    sha,
    "--event",
    "workflow_dispatch",
  ]);
  if (run === null)
    return late(
      "land",
      `waiting for the ${UPDATE} rehearsal to start on ${rehearsal}`,
      kept,
    );
  const gate = await gated(io, ends, run.id, "land");
  if (gate.kind === "late")
    return late("land", `the rehearsal of ${sha} was still running`, kept);
  if (gate.kind === "failed")
    return {
      kind: "failed",
      why: `The rehearsal of ${sha} failed: ${gate.url}\n\n${jobLines(gate.jobs)}\n\n${kept}`,
    };
  await must(io, ["git", "fetch", "origin", "main"]);
  const tooling = await io.run([
    "git",
    "diff",
    "--quiet",
    sha,
    "refs/remotes/origin/main",
    "--",
    ...RELEASE_TOOLING,
  ]);
  if (tooling.code === 1)
    return {
      kind: "failed",
      why: `${RELEASE_TOOLING.join(", ")} changed on main after ${sha} landed, so main's release workflow would refuse to build it. ${kept}`,
    };
  if (tooling.code !== 0)
    throw new Error(
      `git diff of the release tooling failed: ${tooling.stderr.trim()}`,
    );
  await io.run(["git", "push", "origin", "--delete", rehearsal]);
  const tag = releaseTag(cut.version);
  await must(io, [
    "git",
    ...as(setup.author),
    "tag",
    "-a",
    tag,
    sha,
    "-m",
    `Tend ${cut.version}`,
  ]);
  const pushed = await io.run(["git", "push", "origin", `refs/tags/${tag}`]);
  if (pushed.code !== 0)
    return {
      kind: "failed",
      why: `Pushing ${tag} failed: ${pushed.stderr.trim()}. ${untagged}`,
    };
  return { kind: "tagged", version: cut.version, sha };
};

export const land = async (io: Io, setup: Setup, cut: Cut): Promise<Landed> => {
  const result = await landed(io, setup, cut);
  io.report.output("state", result.kind);
  if (result.kind !== "tagged") {
    io.report.summary(headed(result));
    return result;
  }
  io.report.output("version", result.version);
  io.report.output("sha", result.sha);
  io.report.summary(
    `## Tagged ${releaseTag(result.version)}\n\n${result.sha} on main passed its rehearsal; the trusted release run builds the tag.`,
  );
  return result;
};

const publishing = async (
  io: Io,
  ends: number,
  tag: string,
): Promise<Found | null> =>
  until(io.clock, Math.min(ends, io.clock.now() + RUN_APPEARS), async () => {
    const runs = titled.parse(
      JSON.parse(
        await must(io, [
          "gh",
          "run",
          "list",
          "--workflow",
          UPDATE,
          "--event",
          "workflow_run",
          "--json",
          "databaseId,url,displayTitle",
          "--limit",
          "20",
        ]),
      ),
    );
    const run = runs.find((one) => one.displayTitle === tag);
    return run === undefined
      ? null
      : { id: String(run.databaseId), url: run.url };
  });

const watched = async (
  io: Io,
  setup: Setup,
  tagged: Tagged,
): Promise<Watched> => {
  const ends = deadline(io, "watch");
  const tag = releaseTag(tagged.version);
  const spent = `The tag ${tag} is spent and is never reused. The next cut stops until a person looks at the run, any draft release and any TestFlight build, then runs Cut a release by hand with retry.`;
  const run = await publishing(io, ends, tag);
  if (run === null)
    return {
      kind: "failed",
      why: `No trusted ${UPDATE} run started for ${tag} at ${tagged.sha}. ${spent}`,
    };
  const gate = await gated(io, ends, run.id, "watch");
  if (gate.kind === "late")
    return late(
      "watch",
      `the trusted release run ${run.url} was still running`,
      `It may still publish; follow it there. If it fails, ${spent}`,
    );
  if (gate.kind === "failed")
    return {
      kind: "failed",
      why: `The trusted release run for ${tag} failed: ${gate.url}\n\n${jobLines(gate.jobs)}\n\n${spent}`,
    };
  if (gate.candidate) return { kind: "candidate", url: gate.url };
  return {
    kind: "released",
    url: await must(io, [
      "gh",
      "release",
      "view",
      tag,
      "--repo",
      setup.distribution,
      "--json",
      "url",
      "--jq",
      ".url",
    ]),
  };
};

export const watch = async (
  io: Io,
  setup: Setup,
  tagged: Tagged,
): Promise<Watched> => {
  const result = await watched(io, setup, tagged);
  io.report.summary(
    result.kind === "released"
      ? `## Released Tend ${tagged.version}\n\n${result.url}`
      : result.kind === "candidate"
        ? `## Candidate ${releaseTag(tagged.version)} is ready for QA and not published\n\n[Check the draft and review the pending deployments](${result.url}). The source tag is spent. Follow that run for final delivery.`
        : `## Release of Tend ${tagged.version} failed\n\n${result.why}`,
  );
  return result;
};

const real = (): Io => ({
  run: async (argv) => {
    const child = Bun.spawn([...argv], {
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    });
    const [stdout, stderr, code] = await Promise.all([
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
      child.exited,
    ]);
    return { code, stdout, stderr };
  },
  files: {
    read: (path) => readFileSync(path, "utf8"),
    write: (path, text) => {
      writeFileSync(path, text);
    },
  },
  clock: {
    now: () => realClock.now(),
    pause: (ms) => sleep(realClock, ms, null),
  },
  report: {
    summary: (markdown) => {
      appendFileSync(needed("GITHUB_STEP_SUMMARY"), `${markdown}\n`);
    },
    output: (key, value) => {
      appendFileSync(needed("GITHUB_OUTPUT"), `${key}=${value}\n`);
    },
  },
});

const needed = (name: string): string => {
  const value = process.env[name];
  if (value === undefined || value === "") throw new Error(`Missing ${name}`);
  return value;
};

const AUTHOR = /^(.+) <([^<>\s]+@[^<>\s]+)>$/;

const setupOf = (): Setup => {
  const author = AUTHOR.exec(needed("RELEASE_AUTHOR"));
  if (author === null) throw new Error("RELEASE_AUTHOR must read Name <email>");
  return {
    distribution: needed("DISTRIBUTION"),
    author: { name: author[1]!, email: author[2]! },
  };
};

const attemptOf = (retry: string): Attempt => {
  if (retry === "true") return "retry";
  if (retry === "false") return "first";
  throw new Error("RETRY must be true or false");
};

const verbs = {
  bump: async (io: Io) =>
    (await bump(io, setupOf(), attemptOf(needed("RETRY")))).kind !== "failed",
  land: async (io: Io) =>
    (
      await land(io, setupOf(), {
        version: needed("VERSION"),
        branch: needed("BRANCH"),
        main: needed("MAIN"),
        head: needed("HEAD_SHA"),
        pr: needed("PR"),
      })
    ).kind !== "failed",
  watch: async (io: Io) =>
    (
      await watch(io, setupOf(), {
        version: needed("VERSION"),
        sha: needed("SHA"),
      })
    ).kind !== "failed",
};

if (import.meta.main) {
  const verb = process.argv[2];
  if (verb !== "bump" && verb !== "land" && verb !== "watch")
    throw new Error("Expected bump, land or watch");
  const io = real();
  const passed = await verbs[verb](io).catch((error: unknown) => {
    const why = error instanceof Error ? error.message : String(error);
    io.report.summary(
      `## Release cut refused\n\n${why}\n\nNothing was released.`,
    );
    process.stderr.write(`${why}\n`);
    return false;
  });
  process.exit(passed ? 0 : 1);
}

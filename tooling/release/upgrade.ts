import {
  candidateTag,
  candidateIdOf,
} from "../../packages/protocol/src/candidate";
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { PINS, pinnedIn, repinned } from "../../apps/channel/src/pins";
import { updaterAsset } from "../../apps/channel/src/index";
import { updateManifest } from "../../packages/protocol/src/update";
import { requestedVersion } from "./protection";
import { decodeWith } from "../../packages/protocol/src/decode";

import { mobileCode, PHONE_BUILD_BASE } from "./mobile-code";
export { mobileCode } from "./mobile-code";

export type Input = {
  readonly tag: string | null;
  readonly current: string;
  readonly pinned: readonly string[];
  readonly sha: string;
  readonly onMain: boolean;
  readonly baseline: string;
};

const COMMIT = /^[a-f0-9]{40}$/;
const BOOTSTRAP = "v0.0.0";

export const baselineRef = (current: string, published: boolean) => {
  if (published) {
    if (mobileCode(current.slice(1)) <= mobileCode(BOOTSTRAP.slice(1)))
      throw new Error(
        "Expected a public release newer than the rehearsal fixture",
      );
    return `refs/tags/${current}`;
  }
  if (current !== BOOTSTRAP)
    throw new Error("Missing release tag for a published build");
  const pin = readFileSync(
    new URL("bootstrap.commit", import.meta.url),
    "utf8",
  ).trim();
  if (!COMMIT.test(pin)) throw new Error("Expected a pinned bootstrap commit");
  return pin;
};

export const followingPatch = (pins: readonly string[], current: string) => {
  if (pins.length !== PINS.length || pins.some((each) => each !== current))
    throw new Error("Candidate version pins disagree");
  return nextVersion(current);
};

export const nextVersion = (current: string): string => {
  const next = mobileCode(current) + 1;
  const ordinal = next - PHONE_BUILD_BASE;
  const version = [
    Math.floor(ordinal / 1000000),
    Math.floor(ordinal / 1000) % 1000,
    ordinal % 1000,
  ].join(".");
  if (mobileCode(version) !== next) throw new Error("No next mobile build");
  return version;
};

export const plan = ({
  tag,
  current,
  pinned,
  sha,
  onMain,
  baseline,
}: Input) => {
  if (!COMMIT.test(sha) || !COMMIT.test(baseline))
    throw new Error("Expected two resolved source commit ids");
  const pin = pinned[0];
  if (
    !pin ||
    pinned.length !== PINS.length ||
    pinned.some((each) => each !== pin)
  )
    throw new Error("The desktop and mobile version pins must agree");
  const release = tag !== null;
  if (release && (!onMain || tag !== "v" + pin || sha === baseline))
    throw new Error(
      "A release needs a new tag matching a reviewed main commit and all three version pins",
    );
  const repin = !release && pin === current;
  const version = repin ? followingPatch(pinned, pin) : pin;
  const number = mobileCode(version);
  const previous = mobileCode(current);
  if (number <= previous)
    throw new Error("Upgrade must advance past the current release");
  return {
    current,
    baseline,
    sha,
    version,
    number: String(number),
    previous: String(previous),
    repin,
    release,
  };
};

export type Refs = {
  readonly commitOf: (ref: string) => string;
  readonly contains: (ancestor: string, ref: string) => boolean;
  readonly same: (
    one: string,
    other: string,
    paths: readonly string[],
  ) => boolean;
};

export const RELEASE_TOOLING = [
  ".github/workflows/update.yml",
  ".github/workflows/mobile-release.yml",
  ".github/workflows/ci.yml",
  ".github/workflows/phone-beta.yml",
  "tooling/release",
] as const;

export const tagOnMain = (
  refs: Refs,
  tag: string,
  sha: string,
  workflow: string,
): void => {
  if (
    refs.commitOf(`refs/tags/${tag}^{commit}`) !== sha ||
    !refs.contains(sha, "origin/main")
  )
    throw new Error(
      "Release requires a pushed tag at this commit, and the commit on main",
    );
  if (!refs.same(sha, workflow, RELEASE_TOOLING))
    throw new Error(
      `${RELEASE_TOOLING.join(", ")} changed on main after ${tag}, so main's release workflow cannot build it: cut a new release`,
    );
};

type Release = {
  readonly prerelease: boolean;
  readonly draft: boolean;
  readonly tag_name: string;
  readonly assets?: readonly { readonly name: string }[];
};
export const previousRelease = (
  releases: readonly Release[],
  initial: string,
): string => {
  const stable = releases.filter((one) => !one.draft && !one.prerelease);
  const code = (tag: string): number => {
    if (!tag.startsWith("v"))
      throw new Error("Expected a version tag for the current release");
    return mobileCode(tag.slice(1));
  };
  return stable.reduce(
    (prior, one) => (code(one.tag_name) > code(prior) ? one.tag_name : prior),
    initial,
  );
};

export const previousAndroidRelease = (
  releases: readonly Release[],
  initial: string,
): { readonly current: string; readonly published: boolean } => {
  const withApk = releases.filter(
    (one) =>
      !one.draft &&
      !one.prerelease &&
      (one.assets ?? []).some((asset) => /^Tend-\d+\.apk$/.test(asset.name)),
  );
  if (withApk.length === 0) return { current: initial, published: false };
  return { current: previousRelease(withApk, initial), published: true };
};

export const LINUX = ["linux-x64", "linux-arm64"] as const;
export type Linux = (typeof LINUX)[number];
export type ReleaseFeed = ReturnType<typeof feed>;
const feed = (value: unknown) => {
  const decoded = decodeWith(updateManifest, value);
  if (decoded.kind !== "decoded")
    throw new Error("Expected a signed update manifest");
  return decoded.value;
};

export const publicManifest = (
  input: unknown,
  distribution: string,
  request: ReturnType<typeof plan>,
  signatures: Record<Linux, string>,
) => {
  const mac = feed(input);
  const { version, sha } = request;
  const prefix = `https://github.com/${distribution}/releases/download/${candidateTag(sha.slice(0, 8))}/`;
  const apple = mac.platforms["darwin-aarch64"];
  if (
    !request.release ||
    version !== mac.version ||
    mac.commit !== sha ||
    !mac.notes.startsWith(version + "+") ||
    candidateIdOf(mac.notes)?.commit !== sha.slice(0, 8) ||
    !apple.signature ||
    apple.url !== prefix + updaterAsset(version)
  )
    throw new Error(
      "Signed manifest does not match the tested version, feed and commit",
    );
  const linux = (target: Linux) => {
    const signature = signatures[target].trim();
    if (!signature) throw new Error("Missing signature for " + target);
    return { url: prefix + `Tend-${version}-${target}.tar.gz`, signature };
  };
  return {
    ...mac,
    platforms: {
      "darwin-aarch64": apple,
      "linux-x86_64": linux("linux-x64"),
      "linux-aarch64": linux("linux-arm64"),
    },
  };
};

const git = (...args: string[]): string => {
  const output = Bun.spawnSync(["git", ...args], {
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
  if (output.exitCode !== 0)
    throw new Error("Could not verify " + args.join(" "));
  return output.stdout.toString().trim();
};

const pinTexts = (read: (path: string) => string) =>
  PINS.map((pin) => pinnedIn(pin, read(pin.path)) ?? "");
const needed = (name: string) => {
  const value = process.env[name];
  if (!value) throw new Error("Missing " + name);
  return value;
};

const fromChannel = async (repo: string) => {
  if (!repo)
    return {
      current: BOOTSTRAP,
      published: false,
      androidCurrent: BOOTSTRAP,
      androidPublished: false,
    };
  if (
    !/^[a-z0-9-]+\/[a-z0-9][a-z0-9_.-]*$/i.test(repo) ||
    repo.split("/")[0] !== needed("GITHUB_REPOSITORY_OWNER")
  )
    throw new Error("Invalid public downloads repository");
  const response = await fetch(
    `https://api.github.com/repos/${repo}/releases?per_page=100`,
    {
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: "Bearer " + needed("CHANNEL_TOKEN"),
      },
      signal: AbortSignal.timeout(30000),
    },
  );
  if (!response.ok)
    throw new Error(
      "Cannot read the public release channel: HTTP " + response.status,
    );
  const releases: Release[] = await response.json();
  const published = releases.some((one) => !one.draft && !one.prerelease);
  const current = previousRelease(releases, BOOTSTRAP);
  const android = previousAndroidRelease(releases, BOOTSTRAP);
  if (published) {
    const latest = await fetch(
      `https://github.com/${repo}/releases/latest/download/latest.json`,
      { signal: AbortSignal.timeout(30000) },
    );
    if (!latest.ok)
      throw new Error("The published release is missing its update manifest");
    const manifest = feed(await latest.json());
    if (!("linux-x86_64" in manifest.platforms))
      throw new Error("The public release is missing Linux downloads");
    if (
      "v" + manifest.version !== current ||
      manifest.commit !==
        git("rev-parse", "--verify", `refs/tags/${current}^{commit}`)
    )
      throw new Error(
        "The current public update does not match its source tag",
      );
  } else if (releases.length === 100)
    throw new Error("Cannot prove that this is the first public release");
  return {
    current,
    published,
    androidCurrent: android.current,
    androidPublished: android.published,
  };
};

const workflowPlan = async () => {
  if (process.env.GITHUB_REF_TYPE === "tag")
    throw new Error("Tagged code cannot run delivery");
  const trusted = process.env.GITHUB_EVENT_NAME === "workflow_run";
  if (trusted && needed("GITHUB_REF") !== "refs/heads/main")
    throw new Error("Release requires the trusted default branch");
  const tag = trusted
    ? requestedVersion(
        JSON.parse(readFileSync(needed("GITHUB_EVENT_PATH"), "utf8"))
          .workflow_run,
        needed("GITHUB_REPOSITORY"),
      )
    : null;
  const workflow = git("rev-parse", "HEAD");
  if (workflow !== needed("GITHUB_SHA"))
    throw new Error(
      "The plan must run the workflow's own commit, never the commit it releases",
    );
  const sha = needed("SOURCE");
  if (!COMMIT.test(sha))
    throw new Error("Expected a resolved source commit id");
  const answered = (argv: string[]): boolean => {
    const code = Bun.spawnSync(argv, {
      stdin: "ignore",
      stdout: "ignore",
      stderr: "ignore",
    }).exitCode;
    if (code !== 0 && code !== 1)
      throw new Error("Could not verify " + argv.join(" "));
    return code === 0;
  };
  if (tag)
    tagOnMain(
      {
        commitOf: (ref) => git("rev-parse", "--verify", ref),
        contains: (ancestor, ref) =>
          answered(["git", "merge-base", "--is-ancestor", ancestor, ref]),
        same: (one, other, paths) =>
          answered(["git", "diff", "--quiet", one, other, "--", ...paths]),
      },
      tag,
      sha,
      workflow,
    );
  const distribution = tag
    ? needed("DISTRIBUTION")
    : (process.env.DISTRIBUTION ?? "");
  const { current, published, androidCurrent, androidPublished } =
    await fromChannel(distribution);
  const ref = baselineRef(current, published);
  const baseline = git("rev-parse", "--verify", `${ref}^{commit}`);
  if (!published && baseline !== ref)
    throw new Error("The bootstrap must be a commit");
  if (published) git("merge-base", "--is-ancestor", baseline, sha);
  const androidRef = baselineRef(androidCurrent, androidPublished);
  const androidBaseline = git(
    "rev-parse",
    "--verify",
    `${androidRef}^{commit}`,
  );
  if (!androidPublished && androidBaseline !== androidRef)
    throw new Error("The Android bootstrap must be a commit");
  if (androidPublished)
    git("merge-base", "--is-ancestor", androidBaseline, sha);
  const request = plan({
    tag,
    current: current.slice(1),
    pinned: pinTexts((path) => git("show", `${sha}:${path}`)),
    sha,
    baseline,
    onMain: tag !== null,
  });
  if (
    tag &&
    process.env.EXPECT_CURRENT &&
    process.env.EXPECT_CURRENT !== current
  )
    throw new Error("Release channel advanced during checks");
  const fields = {
    ...request,
    published,
    android_current: androidCurrent.slice(1),
    android_baseline: androidBaseline,
    android_previous: String(mobileCode(androidCurrent.slice(1))),
    android_published: androidPublished,
    tag: tag ?? "",
  };
  console.log(fields);
  for (const [key, value] of Object.entries(fields))
    appendFileSync(needed("GITHUB_OUTPUT"), `${key}=${value}\n`);
};

const rehearse = (version: string) => {
  if (
    process.env.GITHUB_REF_TYPE === "tag" ||
    process.env.GITHUB_EVENT_NAME === "workflow_run" ||
    process.env.GITHUB_ACTIONS !== "true"
  )
    throw new Error("Only disposable branch CI can adjust the test version");
  const pins = pinTexts((path) => readFileSync(path, "utf8"));
  if (followingPatch(pins, pins[0]!) !== version)
    throw new Error("The test version must advance one patch");
  setTestPins(version);
};

export const setTestPins = (version: string, checkout = ".") => {
  for (const pin of PINS) {
    const path = `${checkout}/${pin.path}`;
    const changed = repinned(pin, readFileSync(path, "utf8"), version);
    if (!changed) throw new Error("No version in " + pin.path);
    writeFileSync(path, changed);
  }
};

const nextInClone = (current: string) => {
  const parent = needed("GITHUB_WORKSPACE");
  const copy = git("rev-parse", "--show-toplevel");
  if (
    process.env.GITHUB_ACTIONS !== "true" ||
    !copy.startsWith(needed("RUNNER_TEMP") + "/tend-next-") ||
    copy === parent ||
    git("remote", "get-url", "origin") !== parent ||
    git("rev-parse", "HEAD") !== git("-C", parent, "rev-parse", "HEAD")
  ) {
    throw new Error("Only the disposable copy of the candidate may change");
  }
  const version = followingPatch(
    pinTexts((path) => readFileSync(path, "utf8")),
    current,
  );
  setTestPins(version);
  console.log(version);
};

if (import.meta.main) {
  const [verb, arg] = process.argv.slice(2);
  if (verb === "plan") await workflowPlan();
  else if (verb === "rehearse" && arg) rehearse(arg);
  else if (verb === "next" && arg) nextInClone(arg);
  else throw new Error("Expected plan, rehearse VERSION or next VERSION");
}

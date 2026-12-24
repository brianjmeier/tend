import {
  candidateTag,
  candidateIdOf,
} from "../../packages/protocol/src/candidate";
import { readFileSync, writeFileSync, appendFileSync } from "node:fs";
import { PINS, pinnedIn, repinned } from "../../apps/channel/src/pins";
import { updaterAsset } from "../../apps/channel/src/index";
import { updateManifest } from "../../packages/protocol/src/update";
import { decodeWith } from "../../packages/protocol/src/decode";

import { mobileCode, PHONE_BUILD_BASE, phoneBuild } from "./mobile-code";
export { mobileCode } from "./mobile-code";

export type Input = {
  readonly release: boolean;
  readonly commits: number;
  readonly previous: number;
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
  release,
  commits,
  previous,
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
  if (release && (!onMain || sha === baseline))
    throw new Error("A candidate is cut only from a new commit on main");
  const repin = !release && pin === current;
  const version = repin ? followingPatch(pinned, pin) : pin;
  const number = phoneBuild(commits);
  if (mobileCode(version) <= mobileCode(current) || number <= previous)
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

type Release = {
  readonly prerelease: boolean;
  readonly draft: boolean;
  readonly tag_name: string;
  readonly name?: string | null;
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

const CANDIDATE = /^candidate-[0-9a-f]{8}$/;
const COUNTED = /, commit ([1-9]\d*) on main$/;

/** The candidate an update has to jump furthest from: the oldest still offered that came after the latest release. */
export const oldestCandidate = (
  releases: readonly Release[],
  released: number,
): string | null => {
  const counted = releases.flatMap((one) => {
    const commits = Number(COUNTED.exec(one.name ?? "")?.[1] ?? 0);
    return !one.draft &&
      one.prerelease &&
      CANDIDATE.test(one.tag_name) &&
      commits > released
      ? [{ tag: one.tag_name, commits }]
      : [];
  });
  const oldest = counted.reduce<(typeof counted)[number] | null>(
    (found, one) =>
      found === null || one.commits < found.commits ? one : found,
    null,
  );
  return oldest?.tag ?? null;
};

const APK = /^Tend-(\d+)\.apk$/;

/** The number a release's phones carry: its APK names it, and before candidates the version gave it. */
export const phoneNumberOf = (
  releases: readonly Release[],
  tag: string,
): number => {
  const names = releases.find((one) => one.tag_name === tag)?.assets ?? [];
  const found = names.flatMap(({ name }) => APK.exec(name)?.[1] ?? []);
  return found[0] === undefined ? mobileCode(tag.slice(1)) : Number(found[0]);
};

export const previousAndroidRelease = (
  releases: readonly Release[],
  initial: string,
): { readonly current: string; readonly published: boolean } => {
  const withApk = releases.filter(
    (one) =>
      !one.draft &&
      !one.prerelease &&
      (one.assets ?? []).some((asset) => APK.test(asset.name)),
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

export type Cutting = { readonly version: string; readonly sha: string };

export const publicManifest = (
  input: unknown,
  distribution: string,
  request: Cutting,
  signatures: Record<Linux, string>,
) => {
  const mac = feed(input);
  const { version, sha } = request;
  const prefix = `https://github.com/${distribution}/releases/download/${candidateTag(sha.slice(0, 8))}/`;
  const apple = mac.platforms["darwin-aarch64"];
  if (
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

export const everyRelease = async (
  read: (page: number) => Promise<readonly Release[]>,
): Promise<readonly Release[]> => {
  const found: Release[] = [];
  for (let page = 1; ; page += 1) {
    const some = await read(page);
    found.push(...some);
    if (some.length < 100) return found;
  }
};

const fromChannel = async (repo: string) => {
  if (!repo)
    return {
      elder: null,
      current: BOOTSTRAP,
      published: false,
      androidCurrent: BOOTSTRAP,
      androidPublished: false,
      previous: mobileCode(BOOTSTRAP.slice(1)),
      androidPrevious: mobileCode(BOOTSTRAP.slice(1)),
    };
  if (
    !/^[a-z0-9-]+\/[a-z0-9][a-z0-9_.-]*$/i.test(repo) ||
    repo.split("/")[0] !== needed("GITHUB_REPOSITORY_OWNER")
  )
    throw new Error("Invalid public downloads repository");
  const releases = await everyRelease(async (page) => {
    const response = await fetch(
      `https://api.github.com/repos/${repo}/releases?per_page=100&page=${page}`,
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
    return response.json();
  });
  const published = releases.some((one) => !one.draft && !one.prerelease);
  const current = previousRelease(releases, BOOTSTRAP);
  const android = previousAndroidRelease(releases, BOOTSTRAP);
  let released = 0;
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
    released = Number(candidateIdOf(manifest.notes)?.commits ?? 0);
  }
  return {
    elder: await elderOf(repo, oldestCandidate(releases, released)),
    current,
    published,
    androidCurrent: android.current,
    androidPublished: android.published,
    previous: phoneNumberOf(releases, current),
    androidPrevious: phoneNumberOf(releases, android.current),
  };
};

type Elder = {
  readonly tag: string;
  readonly commit: string;
  readonly version: string;
};

const elderOf = async (
  repo: string,
  tag: string | null,
): Promise<Elder | null> => {
  if (tag === null) return null;
  const response = await fetch(
    `https://github.com/${repo}/releases/download/${tag}/latest.json`,
    { signal: AbortSignal.timeout(30000) },
  );
  if (!response.ok)
    throw new Error(`${tag} is offered without its update manifest`);
  const manifest = feed(await response.json());
  if (
    !COMMIT.test(manifest.commit) ||
    !tag.endsWith(manifest.commit.slice(0, 8)) ||
    candidateIdOf(manifest.notes)?.commit !== manifest.commit.slice(0, 8)
  )
    throw new Error(`${tag} does not name the commit it was cut from`);
  return { tag, commit: manifest.commit, version: manifest.version };
};

const workflowPlan = async () => {
  const release = needed("RELEASE") === "true";
  const sha = needed("SOURCE");
  if (!COMMIT.test(sha) || git("rev-parse", "HEAD") !== sha)
    throw new Error("The plan must run the commit it plans for");
  if (release) {
    if (needed("GITHUB_REF") !== "refs/heads/main")
      throw new Error("A candidate is cut only from main");
    git("merge-base", "--is-ancestor", sha, "refs/remotes/origin/main");
  }
  const channel = await fromChannel(
    release ? needed("DISTRIBUTION") : (process.env.DISTRIBUTION ?? ""),
  );
  const { current, published, androidCurrent, androidPublished } = channel;
  if (channel.elder !== null)
    git("merge-base", "--is-ancestor", channel.elder.commit, sha);
  const commitOf = (tag: string, isPublished: boolean): string => {
    const ref = baselineRef(tag, isPublished);
    const commit = git("rev-parse", "--verify", `${ref}^{commit}`);
    if (isPublished) git("merge-base", "--is-ancestor", commit, sha);
    else if (commit !== ref) throw new Error("The bootstrap must be a commit");
    return commit;
  };
  const request = plan({
    release,
    commits: Number(git("rev-list", "--count", sha)),
    previous: Math.max(channel.previous, channel.androidPrevious),
    current: current.slice(1),
    pinned: pinTexts((path) => git("show", `${sha}:${path}`)),
    sha,
    baseline: commitOf(current, published),
    onMain: release,
  });
  const fields = {
    ...request,
    published,
    android_current: androidCurrent.slice(1),
    android_baseline: commitOf(androidCurrent, androidPublished),
    android_previous: String(channel.androidPrevious),
    android_published: androidPublished,
    tag: candidateTag(sha.slice(0, 8)),
    elder_tag: channel.elder?.tag ?? "",
    elder_commit: channel.elder?.commit ?? "",
    elder_version: channel.elder?.version ?? "",
  };
  console.log(fields);
  for (const [key, value] of Object.entries(fields))
    appendFileSync(needed("GITHUB_OUTPUT"), `${key}=${value}\n`);
};

const rehearse = (version: string) => {
  if (
    process.env.GITHUB_REF_TYPE === "tag" ||
    process.env.RELEASE === "true" ||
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

if (import.meta.main) {
  const [verb, arg] = process.argv.slice(2);
  if (verb === "plan") await workflowPlan();
  else if (verb === "rehearse" && arg) rehearse(arg);
  else throw new Error("Expected plan or rehearse VERSION");
}

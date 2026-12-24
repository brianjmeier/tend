import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statfsSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

import { $ } from "bun";

import {
  minisignPublicKey,
  verifyMinisign,
} from "../apps/channel/src/minisign";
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
import images from "./release/runtime-images.json";
import {
  nextVersion,
  phoneNumberOf,
  plan,
  setTestPins,
} from "./release/upgrade";
import { otherTrust, type Target, TARGETS } from "./release/desktop-release";
import type { Env } from "./release/gate";
import { ensurePinnedBun, withBunOnPath, REPO_ROOT } from "./toolchain";

/** Rehearse the upgrade from the published release to this commit, as GitHub does before a tag. */

const REPOSITORY = "brianjmeier/tend";
const LANES = ["desktop", "linux", "ios", "android"] as const;
type Lane = (typeof LANES)[number];
type LinuxTarget = "linux-arm64" | "linux-x64";
const DISTROS = ["ubuntu-24.04", "debian-13"];
const MINUTE = 60_000;
const LOW_BYTES = 12 * 1024 ** 3;

export type Asked = {
  readonly lanes: readonly Lane[];
  readonly distros: readonly string[] | "all";
  readonly targets: readonly LinuxTarget[];
};

export const askedOf = (words: readonly string[]): Asked => {
  const { values } = parseArgs({
    args: [...words],
    options: {
      desktop: { type: "boolean" },
      linux: { type: "boolean" },
      ios: { type: "boolean" },
      android: { type: "boolean" },
      all: { type: "boolean" },
      distros: { type: "string" },
      x64: { type: "boolean" },
    },
  });
  const named = LANES.filter((lane) => values.all || values[lane]);
  if (values.distros !== undefined && !named.includes("linux"))
    throw new Error("--distros is for --linux");
  const distros = values.distros?.split(",") ?? DISTROS;
  if (distros.includes("all") && distros.length > 1)
    throw new Error("--distros is all, or the names of some");
  return {
    lanes: named.length === 0 ? ["desktop"] : named,
    distros: distros.includes("all") ? "all" : distros,
    targets: values.x64 ? ["linux-arm64", "linux-x64"] : ["linux-arm64"],
  };
};

/** The pinned runtime images a rehearsal runs, by distro. */
export const imagesFor = (
  pinned: Readonly<Record<string, string>>,
  target: LinuxTarget,
  distros: Asked["distros"],
): readonly (readonly [distro: string, image: string])[] => {
  const here = Object.entries(pinned).flatMap(([key, image]) => {
    const [distro, on] = key.split(" ");
    return on === target ? [[distro!, image] as const] : [];
  });
  if (distros === "all") return here;
  return distros.map((distro) => {
    const found = here.find(([one]) => one === distro);
    if (found === undefined)
      throw new Error(`no image is pinned for ${distro} on ${target}`);
    return found;
  });
};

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
  readonly env: Env;
  /** The same tools with a throwaway HOME. */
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

/** Let a lane's checkouts share one Cargo folder, kept between runs. They build one at a time. */
const shareCargo = (run: LocalRun, lane: string, dir: string): void => {
  const kept = join(run.cache, `cargo-${lane}`);
  mkdirSync(kept, { recursive: true });
  mkdirSync(join(dir, ".cache"), { recursive: true });
  symlinkSync(kept, join(dir, ".cache", "cargo"));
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

const PASSED_ON = new Set([
  ...["PATH", "HOME", "USER", "LOGNAME", "SHELL", "LANG", "TMPDIR"],
  ...["DEVELOPER_DIR", "CARGO_HOME", "RUSTUP_HOME", "JAVA_HOME"],
  ...["ANDROID_HOME", "ANDROID_USER_HOME", "GRADLE_USER_HOME"],
  ...["DOCKER_HOST", "DOCKER_CONTEXT", "DOCKER_CONFIG"],
]);

/** What builds and the apps under test see of the person's shell: their tools, and none of their tokens. */
export const stepEnv = (
  own: Readonly<Record<string, string | undefined>>,
): Readonly<Record<string, string | undefined>> =>
  Object.fromEntries(
    Object.entries(own).filter(([name]) => PASSED_ON.has(name)),
  );

const COPIED = { recursive: true, verbatimSymlinks: true } as const;

/** Download a published app, check its signature and what it updates by, and unpack it beside its key. */
const published = async (
  { current }: Rehearsal,
  target: Target,
  out: string,
): Promise<void> => {
  const { bin, suffix } = TARGETS[target];
  const asset = `Tend-${current}-${suffix}`;
  const encoded =
    process.env.TEND_UPDATER_PUBLIC_KEY ??
    (await said(
      $`gh variable get TEND_UPDATER_PUBLIC_KEY --repo ${REPOSITORY}`,
    ));
  const key = minisignPublicKey(encoded);
  if (key === null) throw new Error("the updater's public key is not readable");
  const url = `https://github.com/${REPOSITORY}/releases/download/v${current}/${asset}`;
  const [archive, signature] = await Promise.all(
    [url, `${url}.sig`].map(async (from) => {
      const answer = await fetch(from, {
        signal: AbortSignal.timeout(10 * MINUTE),
      });
      if (!answer.ok) throw new Error(`${from} answered ${answer.status}`);
      return answer.bytes();
    }),
  );
  if (!verifyMinisign(archive!, new TextDecoder().decode(signature), key))
    throw new Error(`${asset} is not signed by the updater's key`);
  const file = join(out, "published.tar.gz");
  writeFileSync(file, archive!);
  await $`tar -xzf ${file} -C ${out}`.quiet();
  rmSync(file);
  const other = otherTrust(
    readFileSync(join(out, bin, "tend-window")),
    REPOSITORY,
    encoded.trim(),
  );
  if (other !== null)
    throw new Error(`the published ${current} app holds another ${other}`);
  writeFileSync(join(out, "pubkey"), `${encoded}\n`);
};

const DRIVER = [
  ...["cargo", "build", "--release", "--locked", "--example", "upgrade"],
  ...["--manifest-path", "native/shell/Cargo.toml"],
  ...["--target-dir", ".cache/cargo"],
];

const linked = (old: string, next: string): readonly string[] => [
  ...["bun", "tooling/release/linked-upgrade.ts", old, next],
  ...["--transport", "ssh"],
];

const desktop = async (one: Rehearsal): Promise<void> => {
  const { run, env, tools, baseline, head, current, version, made } = one;
  const step = (name: string, command: readonly string[], cwd = tools) =>
    run.step("desktop", name, command, { cwd, env, limitMs: 15 * MINUTE });
  const build = (name: string, at: string) =>
    kept(
      run.cache,
      run.scratch,
      `desktop-${name}`,
      `${head}-${at}-${made}`,
      async (out) => {
        const dir = await candidate(one, `desktop-${name}`, at);
        shareCargo(run, "desktop", dir);
        await step(`build ${at}`, ["bun", "run", "build"], dir);
        const builds = join(dir, ".cache", "tend", "build");
        const [built, ...others] = readdirSync(builds).filter((each) =>
          each.startsWith(`${at}+`),
        );
        if (built === undefined || others.length > 0)
          throw new Error(`expected one ${at} build in ${builds}`);
        cpSync(join(builds, built, "Tend.app"), join(out, "Tend.app"), COPIED);
        await step(`build the updater of ${at}`, DRIVER, dir);
        cpSync(
          join(dir, ".cache/cargo/release/examples/upgrade"),
          join(out, "driver"),
        );
        await $`bun tooling/release/requests-beside.ts ${dir} ${out}`
          .cwd(tools)
          .quiet();
        await $`tar --options gzip:compression-level=1 -czf ${join(out, "update.tar.gz")} -C ${out} Tend.app`
          .env({ ...env, COPYFILE_DISABLE: "1" })
          .quiet();
      },
    );
  const old = await kept(
    run.cache,
    run.scratch,
    "desktop-old",
    `${baseline}-${made}`,
    async (out) => {
      const dir = await checkout(one, "desktop-old", baseline, null);
      shareCargo(run, "desktop", dir);
      await published(one, "macos-arm64", out);
      await step(
        `build the page of ${current}`,
        ["bun", "run", "build:page"],
        dir,
      );
      await step(`build the updater of ${current}`, DRIVER, dir);
      cpSync(
        join(dir, ".cache/cargo/release/examples/upgrade"),
        join(out, "driver"),
      );
      await $`bun tooling/release/requests-beside.ts ${dir} ${out}`
        .cwd(tools)
        .quiet();
    },
  );
  const upgrade = async (from: string, to: string, was: string, is: string) => {
    const ended = await Promise.allSettled([
      step(`${was} to ${is}`, [
        ...["bun", "tooling/release/desktop-upgrade.ts", from, to, was, is],
        join(from, "driver"),
      ]),
      step(`${was} to ${is} on a linked machine`, linked(from, to)),
    ]);
    for (const each of ended) if (each.status === "rejected") throw each.reason;
  };
  const next = nextVersion(version);
  const now = await build("new", version);
  const ended = await Promise.allSettled([
    upgrade(old, now, current, version),
    build("next", next).then((later) => upgrade(now, later, version, next)),
  ]);
  for (const each of ended) if (each.status === "rejected") throw each.reason;
};

/** The oldest Linux the release supports, as on GitHub: what is built here runs on every later one. */
const BUILDER = `FROM public.ecr.aws/docker/library/ubuntu:22.04
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \\
    build-essential ca-certificates curl git pkg-config unzip xz-utils \\
    libssl-dev libgtk-3-dev libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev patchelf \\
    && rm -rf /var/lib/apt/lists/*
ENV CARGO_HOME=/opt/cargo RUSTUP_HOME=/opt/rustup BUN_INSTALL=/opt/bun
ENV PATH=/opt/bun/bin:/opt/cargo/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
RUN curl --proto '=https' -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --default-toolchain 1.99.1 \\
    && curl --proto '=https' -fsSL https://bun.sh/install | bash -s "bun-v1.5.0"
`;

const linux = async (
  one: Rehearsal,
  target: LinuxTarget,
  distros: Asked["distros"],
): Promise<void> => {
  const { run, env, tools, baseline, head, current, version, made } = one;
  const lane = target === "linux-arm64" ? "linux" : "linux-x64";
  const platform = target === "linux-arm64" ? "linux/arm64" : "linux/amd64";
  const step = (name: string, command: readonly string[], minutes: number) =>
    run.step(lane, name, command, {
      cwd: tools,
      env,
      limitMs: minutes * MINUTE,
    });
  const image = async (tag: string, dockerfile: string): Promise<void> => {
    const context = join(run.scratch, tag.replace(/\W/g, "-"));
    mkdirSync(context);
    writeFileSync(join(context, "Dockerfile"), dockerfile);
    await step(
      `prepare ${tag}`,
      ["docker", "build", "--platform", platform, "--tag", tag, context],
      20,
    );
  };
  const runs = imagesFor(images.images, target, distros);
  const fixture = await kept(
    run.cache,
    run.scratch,
    lane,
    `${baseline}-${head}-${version}-${made}`,
    async (out) => {
      const old = await checkout(one, `${lane}-old`, baseline, null);
      const next = await candidate(one, `${lane}-new`, version);
      for (const dir of [old, next])
        rmSync(join(dir, "node_modules"), { recursive: true, force: true });
      mkdirSync(join(out, "old"));
      await published(one, target, join(out, "old"));
      const builder = `tend-rehearse-builder:${target}`;
      await image(builder, BUILDER);
      const mounts = {
        [old]: "/work/old",
        [next]: "/work/new",
        [out]: "/out",
        [join(run.cache, `cargo-${lane}`)]: "/cargo",
        [join(run.cache, "cargo-registry")]: "/opt/cargo/registry",
        [join(run.cache, `bun-${lane}`)]: "/root/.bun/install/cache",
      };
      for (const from of Object.keys(mounts))
        mkdirSync(from, { recursive: true });
      await step(
        `build ${version}`,
        [
          ...["docker", "run", "--rm", "--init", "--platform", platform],
          ...Object.entries(mounts).flatMap(([from, to]) => [
            "--volume",
            `${from}:${to}`,
          ]),
          ...[builder, "bun", "/work/new/tooling/rehearse-linux.ts", version],
        ],
        30,
      );
      await $`bun build --compile --target=${`bun-${target}`} --outfile ${join(out, "check")} tooling/release/desktop-upgrade.ts`
        .cwd(tools)
        .quiet();
      // The distros run as another user. Changing modes inside the container fails on a shared folder.
      await $`chmod -R a+rX ${out}`.quiet();
    },
  );
  const upgrade = async (distro: string, pinned: string): Promise<void> => {
    const tag = `tend-rehearse-runtime:${distro}-${target}`;
    await image(
      tag,
      `FROM ${pinned}\nRUN grep -q '^tend:' /etc/passwd || echo 'tend:x:1000:1000:Tend:/tmp:/bin/sh' >> /etc/passwd\n`,
    );
    await step(
      `${current} to ${version} on ${distro}`,
      [
        ...["docker", "run", "--rm", "--init", "--pull", "never"],
        ...["--platform", platform, "--user", "1000:1000", "--read-only"],
        ...["--tmpfs", "/tmp:exec,mode=1777", "--shm-size", "512m"],
        ...["--cap-drop", "ALL", "--security-opt", "no-new-privileges"],
        ...["--network", "none", "--volume", `${fixture}:/fixture:ro`, tag],
        ...["dbus-run-session", "--", "xvfb-run", "-a", "/fixture/check"],
        ...["/fixture/old", "/fixture/new", current, version],
        "/fixture/driver",
      ],
      8,
    );
  };
  // The container machine has few cores, and a starved upgrade runs out of time.
  for (const at of runs.keys())
    if (at % 2 === 0) {
      const ended = await Promise.allSettled(
        runs
          .slice(at, at + 2)
          .map(([distro, pinned]) => upgrade(distro, pinned)),
      );
      for (const each of ended)
        if (each.status === "rejected") throw each.reason;
    }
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
  for (const dir of [old, next]) shareCargo(run, "ios", dir);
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

const ANDROID_TARGETS = ["aarch64", "armv7", "i686", "x86_64"].map((arch) =>
  arch === "armv7" ? "armv7-linux-androideabi" : `${arch}-linux-android`,
);

const android = async (one: Rehearsal): Promise<void> => {
  const { run, baseline, head, current, version, made } = one;
  const sdk =
    process.env.ANDROID_HOME ?? "/opt/homebrew/share/android-commandlinetools";
  if (!existsSync(sdk))
    throw new Error("android: set ANDROID_HOME to the Android SDK");
  await $`rustup target add ${ANDROID_TARGETS}`.cwd(one.tools).quiet();
  const old = await checkout(one, "android-old", baseline, null);
  const next = await candidate(one, "android-new", version);
  for (const dir of [old, next]) shareCargo(run, "android", dir);
  const temp = join(run.scratch, "android");
  const env = { ...phoneEnv(one, one.env, old, temp), ANDROID_HOME: sdk };
  const script = (name: string, words: readonly string[]) =>
    run.step(
      "android",
      name,
      ["bun", "tooling/release/android-upgrade.ts", ...words],
      { cwd: next, env, limitMs: 25 * MINUTE },
    );
  const apk = (side: "new" | "old", at: string, commit: string) =>
    kept(
      run.cache,
      run.scratch,
      `android-${side}`,
      `${commit}-${at}-${made}`,
      async (out) => {
        await script(`build ${at}`, ["build", side]);
        cpSync(join(temp, `android-${side}.apk`), join(out, "tend.apk"));
        // Tauri writes its part of this project again only once it is gone, and
        // the other side's build, sharing its Cargo output, would go without.
        rmSync(join(side === "new" ? next : old, "native/shell/gen/android"), {
          recursive: true,
          force: true,
        });
      },
    );
  const now = await apk("new", version, head);
  const was = await apk("old", current, baseline);
  await script(`${current} to ${version} on an emulator`, [
    "rehearse-apks",
    join(was, "tend.apk"),
    join(now, "tend.apk"),
  ]);
};

/** What was asked, once every distro it names is known. */
const askedHere = (): Asked => {
  try {
    const asked = askedOf(process.argv.slice(2));
    if (asked.lanes.includes("linux"))
      for (const target of asked.targets)
        imagesFor(images.images, target, asked.distros);
    return asked;
  } catch (error) {
    console.error(
      `rehearse refused: ${(error as Error).message}\nusage: bun run rehearse [--desktop] [--linux [--distros a,b|all] [--x64]] [--ios] [--android] [--all]`,
    );
    return process.exit(2);
  }
};

/** What builds the kept apps besides their own source. */
const BUILDERS = [
  ...["tooling/rehearse.ts", "tooling/rehearse-linux.ts"],
  ...["tooling/release/android-upgrade.ts", "tooling/release/ios-upgrade.ts"],
];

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
  asked: Asked,
): Promise<"passed" | "failed" | "stopped"> => {
  const { head, current, version } = planned;
  console.log(
    `Rehearsing ${current} to ${version} at ${head.slice(0, 12)} · ${asked.lanes.join(", ")}`,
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
    const own = withBunOnPath();
    const bunCache = await said($`${process.execPath} pm cache`);
    const sealed = checkEnv(own, homedir(), bunCache, run.scratch);
    mkdirSync(join(run.scratch, "home"));
    const one: Rehearsal = {
      ...planned,
      repo: REPO_ROOT,
      run,
      env: stepEnv(own),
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
    const thenDropped = (name: Lane, lane: Promise<void>): Promise<void> =>
      lane.finally(() =>
        dropOwnBuilds(join(run.cache, `cargo-${name}`), one.tools, one.env),
      );
    const lanes: Readonly<Record<Lane, () => readonly Promise<void>[]>> = {
      desktop: () => [thenDropped("desktop", desktop(one))],
      linux: () =>
        asked.targets.map((target) => linux(one, target, asked.distros)),
      ios: () => [thenDropped("ios", ios(one))],
      android: () => [thenDropped("android", android(one))],
    };
    const passed = await allPassed(
      asked.lanes.flatMap((lane) => lanes[lane]()),
    );
    if (run.isStopped()) return "stopped";
    return passed ? "passed" : "failed";
  } finally {
    run.close();
  }
};

if (import.meta.main) {
  await ensurePinnedBun();
  const asked = askedHere();
  const started = performance.now();
  const head = await said($`git rev-parse HEAD`);
  const planned = await plannedFor(
    head,
    Number(await said($`git rev-list --count ${head}`)),
  );
  const isDirty = (await said($`git status --porcelain`)) !== "";
  if (isDirty)
    console.log("Uncommitted changes are not part of this rehearsal.");
  const ended = await rehearsed(planned, asked);
  console.log(
    `${ended.toUpperCase()}${ended === "passed" && isDirty ? ` at ${planned.head.slice(0, 12)}, without your uncommitted changes,` : ""} in ${tookWords(performance.now() - started)} · logs in .cache/tend/rehearse`,
  );
  process.exitCode = ended === "passed" ? 0 : 1;
}

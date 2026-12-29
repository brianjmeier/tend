import {
  closeSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import {
  candidateIdOf,
  releasePage,
  versionOfBuild,
} from "../../packages/protocol/src/candidate";
import { checkedOut } from "./source";

import {
  $,
  type Closers,
  Failed,
  hashOf,
  isFull,
  logged,
  needed,
  onHostedRunner,
  Refused,
  refusedVersions,
  runCheck,
  shareCargo,
  start,
  writeChecksum,
} from "./gate";

const MAC = {
  app: "Tend.app",
  bin: "Tend.app/Contents/MacOS",
  share: "Tend.app/Contents/Resources",
  suffix: "macos-arm64.app.tar.gz",
};
const LINUX = { app: "Tend", bin: "Tend/bin", share: "Tend/share/tend" };
export const TARGETS = {
  "macos-arm64": MAC,
  "linux-x64": { ...LINUX, suffix: "linux-x64.tar.gz" },
  "linux-arm64": { ...LINUX, suffix: "linux-arm64.tar.gz" },
};
export type Target = keyof typeof TARGETS;

const isTarget = (name: string): name is Target => Object.hasOwn(TARGETS, name);

const targetFor = (): Target => {
  const name = needed("TARGET");
  if (!isTarget(name)) throw new Refused(`${name} is no desktop target`);
  return name;
};

const versionsFor = () => {
  const old = needed("CURRENT");
  const next = needed("VERSION");
  const why = refusedVersions(old, next);
  if (why !== null) throw new Refused(why);
  return { old, next };
};

export const buildIn = (source: string, version: string): string => {
  const builds = join(source, ".cache/tend/build");
  const found = existsSync(builds)
    ? readdirSync(builds).filter((name) => name.startsWith(`${version}+`))
    : [];
  if (found.length !== 1)
    throw new Failed(
      `expected one ${version} build in ${builds}, and found ${found.length}`,
    );
  return join(builds, found[0]!);
};

const build = async (
  source: string,
  ...named: readonly "--candidate"[]
): Promise<void> => {
  const made = await $`bun run build ${named}`.cwd(source).nothrow().quiet();
  const said = made.stdout.toString().trimEnd();
  if (made.exitCode !== 0)
    throw new Failed(
      `the build ended with ${made.exitCode}: ${(said + "\n" + made.stderr.toString()).trimEnd().slice(-2048)}`,
    );
  console.log(said.split("\n").at(-1));
};

const requestsBeside = (source: string, folder: string) =>
  $`bun tooling/release/requests-beside.ts ${source} ${folder}`;

const packed = (archive: string, folder: string, app: string) =>
  $`tar -czf ${archive} -C ${folder} ${app}`.env({
    ...process.env,
    COPYFILE_DISABLE: "1",
  });

export const archived = async (folder: string, to: string): Promise<void> => {
  const tar = start(() =>
    Bun.spawn(["tar", "-cf", "-", "-C", folder, "."], {
      env: { ...process.env, COPYFILE_DISABLE: "1" },
      stdio: ["ignore", "pipe", "inherit"],
    }),
  );
  const file = openSync(to, "w");
  const gzip = start(() =>
    Bun.spawn(["gzip", "-1"], {
      env: process.env,
      stdio: [tar.stdout, file, "inherit"],
    }),
  );
  closeSync(file);
  const codes = await Promise.all([tar.exited, gzip.exited]);
  if (codes.some((code) => code !== 0))
    throw new Failed(`${folder} was not archived whole`);
};

const buildDriver = async (source: string, to: string) => {
  await $`cargo build --release --locked --manifest-path native/shell/Cargo.toml --example upgrade --target-dir .cache/cargo`.cwd(
    source,
  );
  copyFileSync(join(source, ".cache/cargo/release/examples/upgrade"), to);
};

export const otherTrust = (
  program: Buffer,
  distribution: string,
  key: string,
): "update address" | "update key" | null => {
  const feed = `https://github.com/${distribution}/releases/latest/download/latest.json`;
  if (!program.includes(feed)) return "update address";
  return key !== "" && program.includes(key) ? null : "update key";
};

const fetchPublished = async (
  target: Target,
  build: string,
  out: string,
): Promise<void> => {
  const { bin, suffix } = TARGETS[target];
  const version = versionOfBuild(build);
  const page = releasePage(build);
  const distribution = needed("DISTRIBUTION");
  const key = (await $`bun tooling/release/desktop.ts key`.text()).trim();
  await Bun.write(join(out, "pubkey"), `${key}\n`);
  const url = `https://github.com/${distribution}/releases/download/${page}/Tend-${version}-${suffix}`;
  const archive = join(out, "published.tar.gz");
  for (const ext of ["", ".sig"])
    await $`curl --proto =https --proto-redir =https -fsSL --retry 3 ${url + ext} -o ${archive + ext}`;
  await $`bun tooling/release/desktop.ts verify ${archive}`;
  await $`tar -xzf ${archive} -C ${out}`;
  for (const ext of ["", ".sig"]) rmSync(archive + ext);
  const other = otherTrust(
    readFileSync(join(out, bin, "tend-window")),
    distribution,
    key,
  );
  if (other !== null)
    throw new Failed(`the published ${version} app holds another ${other}`);
};

const publishedBeside = async (
  target: Target,
  build: string,
  source: string,
  out: string,
): Promise<void> => {
  const fetched = await Promise.allSettled([
    $`bun run build:page`.cwd(source),
    fetchPublished(target, build, out),
  ]);
  for (const each of fetched) if (each.status === "rejected") throw each.reason;
};

const buildCandidate = async (
  target: Target,
  version: string,
  out: string,
): Promise<void> => {
  const { app, bin } = TARGETS[target];
  if (needed("RELEASE") !== "true") await build(process.cwd(), "--candidate");
  else if (target === "macos-arm64") {
    await $`bun apps/channel/src/release-main.ts build ${needed("DISTRIBUTION")} ${needed("SOURCE")} ${version}`;
    copyFileSync(
      ".cache/tend/release/built.json",
      join(needed("RUNNER_TEMP"), target, "built.json"),
    );
  } else {
    await $`bun run build:page`;
    await $`bun tooling/release/desktop.ts linux`;
  }
  const made = buildIn(process.cwd(), version);
  await $`mv ${join(made, app)} ${out}`;
  const id = (
    await $`${join(out, bin, "tend-daemon")} --version`.text()
  ).trim();
  if (id !== basename(made))
    throw new Failed(`the build ${basename(made)} says it is ${id}`);
};

const pack = async (): Promise<void> => {
  const target = targetFor();
  const { old, next } = versionsFor();
  const temp = needed("RUNNER_TEMP");
  const here = process.cwd();
  needed("DISTRIBUTION");
  if (
    needed("RELEASE") === "true" &&
    (await $`git status --porcelain`.text()) !== ""
  )
    throw new Refused("a release is packaged only from a clean checkout");
  const previous = join(temp, "current");
  const baseline = needed("BASELINE");
  if ((await $`git -C ${previous} rev-parse HEAD`.text()).trim() !== baseline)
    throw new Refused(`${previous} is not the source of ${old}`);
  shareCargo(previous);
  const out = join(temp, target);
  const folders = { old: join(out, "old"), new: join(out, "new") };
  for (const folder of Object.values(folders))
    mkdirSync(folder, { recursive: true });

  await publishedBeside(target, old, previous, folders.old);
  await buildCandidate(target, next, folders.new);
  await requestsBeside(previous, folders.old);
  await requestsBeside(here, folders.new);
  await packed(
    join(folders.new, "update.tar.gz"),
    folders.new,
    TARGETS[target].app,
  );
  await buildDriver(previous, join(out, "driver"));
  if (target !== "macos-arm64")
    await $`bun build --compile --target=${`bun-${target}`} --outfile ${join(out, "check")} tooling/release/desktop-upgrade.ts`;
  await archived(out, join(temp, `${target}.tar`));
  await writeChecksum(temp, `${target}.tar`);
};

const restore = async (targets: readonly string[]): Promise<void> => {
  const temp = needed("RUNNER_TEMP");
  for (const target of targets) {
    if (!isTarget(target)) throw new Refused(`${target} is no desktop target`);
    const archive = join(temp, `${target}.tar`);
    if (!isFull(archive)) throw new Refused(`${archive} is missing`);
    await $`shasum -a 256 -c ${`${target}.tar.sha256`}`.cwd(temp);
    mkdirSync(join(temp, target));
    await $`tar -xzf ${archive} -C ${join(temp, target)}`;
    rmSync(archive);
  }
};

export type Upgrade = {
  readonly from: string;
  readonly to: string;
  readonly old: string;
  readonly next: string;
  readonly driver: string;
};

type Session = Readonly<Record<string, string>> | null;

export const desktopCheck = (
  target: string,
  { from, to, old, next, driver }: Upgrade,
  session: Session,
): readonly string[] => {
  const check = [
    ...["bun", "tooling/release/desktop-upgrade.ts"],
    ...[from, to, old, next, driver],
  ];
  if (target === "macos-arm64") return check;
  return session === null
    ? ["dbus-run-session", "--", "xvfb-run", "-a", ...check]
    : ["xvfb-run", "-a", ...check, "--systemd"];
};

export const upgradeBoth = async (
  target: string,
  upgrade: Upgrade,
  session: Session,
  closers: Closers,
): Promise<void> => {
  const scratch = await mkdtemp(join(needed("RUNNER_TEMP"), "tend-linked-"));
  closers.push(() => rm(scratch, { recursive: true, force: true }));
  const log = join(scratch, "linked.log");
  const env = { ...process.env, ...session };
  const linked = logged(
    [
      ...["bun", "tooling/release/linked-upgrade.ts", upgrade.from, upgrade.to],
      ...["--transport", "ssh"],
    ],
    log,
    env,
  );
  const desktop = start(() =>
    Bun.spawn([...desktopCheck(target, upgrade, session)], {
      env,
      stdio: ["ignore", "inherit", "inherit"],
    }),
  );
  const [alone, withLinked] = await Promise.all([
    desktop.exited,
    linked.exited,
  ]);
  process.stdout.write(readFileSync(log));
  const failed = [
    ...(alone === 0 ? [] : ["the desktop upgrade"]),
    ...(withLinked === 0 ? [] : ["the upgrade with a linked machine"]),
  ];
  if (failed.length > 0)
    throw new Failed(`${failed.join(" and ")} did not pass`);
};

const probe = async (closers: Closers): Promise<void> => {
  const { old, next } = versionsFor();
  const target = targetFor();
  const root = join(needed("RUNNER_TEMP"), target);
  await $`bun tooling/release/check-transport.ts`;
  await upgradeBoth(
    target,
    {
      from: join(root, "old"),
      to: join(root, "new"),
      old,
      next,
      driver: join(root, "driver"),
    },
    null,
    closers,
  );
};

const forward = async (closers: Closers): Promise<void> => {
  const target = targetFor();
  const { app } = TARGETS[target];
  const version = needed("VERSION");
  const here = process.cwd();
  if (here !== needed("GITHUB_WORKSPACE"))
    throw new Refused("run this from the runner's checkout");
  const candidate = join(needed("RUNNER_TEMP"), target, "new");
  if (!existsSync(join(candidate, app)))
    throw new Refused(`${candidate} holds no candidate to leave`);
  const dir = await mkdtemp(join(needed("RUNNER_TEMP"), "tend-next-"));
  closers.push(() => rm(dir, { recursive: true, force: true }));
  await $`git clone --quiet --local ${here} ${dir}`;
  symlinkSync(join(here, "node_modules"), join(dir, "node_modules"));
  shareCargo(dir);
  const driver = join(dir, ".cache/driver");
  await buildDriver(here, driver);
  await $`git -c user.name=${"Upgrade rehearsal"} -c user.email=ci@tend.invalid -c commit.gpgsign=false commit --quiet --allow-empty -m ${"CI only: the next candidate"}`.cwd(
    dir,
  );
  await build(dir, "--candidate");
  const after = join(dir, ".cache/next");
  mkdirSync(after);
  await $`mv ${join(buildIn(dir, version), app)} ${after}`;
  await requestsBeside(here, after);
  await packed(join(after, "update.tar.gz"), after, app);
  await upgradeBoth(
    target,
    { from: candidate, to: after, old: version, next: version, driver },
    null,
    closers,
  );
};

const elder = async (closers: Closers): Promise<void> => {
  const target = targetFor();
  const { app } = TARGETS[target];
  const build = needed("ELDER_BUILD");
  const commit = needed("ELDER_COMMIT");
  if (candidateIdOf(build)?.commit !== commit.slice(0, 8))
    throw new Refused(`${build} was not cut from ${commit}`);
  const temp = needed("RUNNER_TEMP");
  const root = join(temp, target);
  const candidate = join(root, "new");
  if (!existsSync(join(candidate, app)))
    throw new Refused(`${candidate} holds no candidate to update to`);
  const from = join(root, "elder");
  mkdirSync(from);
  const source = await mkdtemp(join(temp, "tend-elder-"));
  closers.push(() => rm(source, { recursive: true, force: true }));
  await checkedOut({ env: process.env, cwd: process.cwd() }, commit, source);
  shareCargo(source);
  await publishedBeside(target, build, source, from);
  const driver = join(root, "elder-driver");
  await buildDriver(source, driver);
  await requestsBeside(source, from);
  await upgradeBoth(
    target,
    {
      from,
      to: candidate,
      old: versionOfBuild(build),
      next: needed("VERSION"),
      driver,
    },
    null,
    closers,
  );
};

export const shipsPeer = (
  manifest: {
    readonly nativePeers?: unknown;
    readonly archives?: readonly {
      readonly system: string;
      readonly sha256: string;
    }[];
  },
  target: string,
  hash: string,
): boolean =>
  Boolean(manifest.nativePeers) &&
  (manifest.archives ?? []).filter(
    ({ system, sha256 }) => system === target && sha256 === hash,
  ).length === 1;

const signed = async (closers: Closers): Promise<void> => {
  onHostedRunner();
  const target = targetFor();
  const native = `${process.platform === "darwin" ? "macos" : process.platform}-${process.arch}`;
  if (native !== target)
    throw new Refused(`TARGET ${target} is not this runner's ${native}`);
  const { bin, share, suffix } = TARGETS[target];
  const { old, next } = versionsFor();
  const temp = needed("RUNNER_TEMP");
  const root = join(temp, target);
  const release = join(temp, "signed");
  const archive = join(release, `Tend-${next}-${suffix}`);
  await $`shasum -a 256 -c SHA256SUMS`.cwd(release);
  await $`bun tooling/release/desktop.ts verify ${archive}`;
  const to = join(root, "signed");
  mkdirSync(to);
  copyFileSync(archive, join(to, "update.tar.gz"));
  copyFileSync(`${archive}.sig`, join(to, "signature"));
  copyFileSync(join(release, "latest.json"), join(to, "latest.json"));
  await $`tar -xzf ${archive} -C ${to}`;

  const peer = join(release, `${target}.tar.gz`);
  if (
    !shipsPeer(
      await Bun.file(join(to, share, "ships/manifest.json")).json(),
      target,
      hashOf(peer),
    )
  )
    throw new Failed(`the signed app does not ship the published ${target}`);
  const unpacked = join(root, "peer");
  mkdirSync(unpacked);
  await $`tar -xzf ${peer} -C ${unpacked}`;
  for (const program of ["tend-daemon", "tend-runtime"]) {
    if (hashOf(join(unpacked, program)) !== hashOf(join(to, bin, program)))
      throw new Failed(`the published ${program} is not the signed app's`);
    await $`test -x ${join(unpacked, program)}`;
  }
  await $`diff -qr ${join(unpacked, "code")} ${join(to, share, "code")}`;
  await requestsBeside(process.cwd(), to);

  const runtime = `/run/user/${process.getuid!()}`;
  const session =
    target === "macos-arm64"
      ? null
      : {
          XDG_RUNTIME_DIR: runtime,
          DBUS_SESSION_BUS_ADDRESS: `unix:path=${runtime}/bus`,
        };
  if (session !== null && !existsSync(join(runtime, "bus")))
    throw new Failed("this runner has no user session bus");
  await upgradeBoth(
    target,
    { from: join(root, "old"), to, old, next, driver: join(root, "driver") },
    session,
    closers,
  );
};

const USAGE =
  "usage: bun tooling/release/desktop-release.ts package, probe, forward, elder, signed, or restore <target>...";

const main = async (words: readonly string[], closers: Closers) => {
  const [verb, ...rest] = words;
  if (verb === "restore" && rest.length > 0) return restore(rest);
  if (rest.length === 0) {
    if (verb === "package") return pack();
    if (verb === "probe") return probe(closers);
    if (verb === "forward") return forward(closers);
    if (verb === "elder") return elder(closers);
    if (verb === "signed") return signed(closers);
  }
  throw new Refused(USAGE);
};

if (import.meta.main)
  await runCheck("desktop-release", (closers) =>
    main(process.argv.slice(2), closers),
  );

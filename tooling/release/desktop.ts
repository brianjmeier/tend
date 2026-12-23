import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  minisignPublicKey,
  verifyMinisign,
} from "../../apps/channel/src/minisign";
import { feedOf, releaseAskedOf } from "../../apps/channel/src/release";
import { planOf, builtRelease, hostTarget } from "../../apps/pack/src/index";
import {
  packAppFor,
  appBuildMetadata,
  startWindowBuild,
} from "../../apps/pack/src/app";
import { realWorld } from "../../packages/world/src/real";
import { PINS, pinnedIn } from "../../apps/channel/src/pins";
import { productionKey } from "../../apps/channel/src/index";
import { LINUX, plan, publicManifest, type Linux } from "./upgrade";

const fail = (why: string): never => {
  throw new Error(why);
};
const env = (name: string): string =>
  process.env[name] || fail("Missing " + name);

export const desktopPins = (version: string, read: (path: string) => string) =>
  PINS.map((pin) => {
    const value = pinnedIn(pin, read(pin.path));
    if (value !== version)
      throw new Error(pin.path + " does not pin " + version);
    return value;
  });

const check = (
  file: string,
  bytes: Uint8Array,
  signature: string,
  key: string,
) => {
  const publicKey = minisignPublicKey(key);
  if (!publicKey || !verifyMinisign(bytes, signature, publicKey))
    fail("The embedded updater key did not verify " + file);
};

const linux = async (publicKey: string) => {
  const root = process.cwd();
  const world = realWorld();
  const platform = hostTarget(process.platform, process.arch);
  if (!platform || platform.folder === "macos-arm64")
    throw new Error("Build on the target Linux architecture");
  const commit = env("SOURCE");
  const version = env("VERSION");
  const args = releaseAskedOf(["build", env("DISTRIBUTION"), commit, version]);
  if (args.kind === "refused") throw new Error(args.why);
  desktopPins(version, (path) => readFileSync(path, "utf8"));
  const feed = feedOf(args.asked.repository);
  const ready = await planOf(world, {
    repo: root,
    out: root + "/.cache/tend/build",
    bun: process.execPath,
    dirty: false,
    named: "by-cut",
  });
  if (ready.kind === "refused") throw new Error(ready.why);
  if (ready.plan.commit !== commit) fail("Mismatched Linux checkout");
  const cargo = Bun.which("cargo");
  const updates = { kind: "release" as const, feed, publicKey };
  const [packed, windowBuilt] = await Promise.all([
    builtRelease(world, ready.plan),
    startWindowBuild(world, root, cargo, updates),
  ]);
  if (packed.kind === "refused") throw new Error(packed.why);
  if (packed.failed.length) fail("Incomplete linked-machine packages");
  const result = await packAppFor(world, packed, {
    repo: root,
    target: platform.folder,
    cargo,
    codesign: "",
    updates,
    windowBuilt,
  });
  if (result.kind === "refused") throw new Error(result.why);
  const metadata = await appBuildMetadata(world.files, result.app);
  if (
    metadata?.version !== version ||
    metadata.build !== result.manifest.build ||
    metadata.identifier !== "dev.tend.window"
  )
    fail("Wrong Linux bundle");
  const window = readFileSync(join(result.app, "bin/tend-window"));
  const daemon = readFileSync(join(result.app, "bin/tend-daemon"));
  if (
    !window.includes(publicKey) ||
    !window.includes(feed) ||
    window.includes("http://127.0.0.1:5197/latest.json") ||
    !daemon.includes(commit) ||
    !daemon.includes(result.manifest.build)
  )
    fail("Unexpected feed or commit in Linux package");
};

export const assemble = (
  request: ReturnType<typeof plan>,
  mac: unknown,
  distribution: string,
  key: string,
  read: (name: string) => Uint8Array,
  buildOf: (name: string) => string,
) => {
  const archive = (target: Linux) => `Tend-${request.version}-${target}.tar.gz`;
  const signature = (file: string) =>
    new TextDecoder().decode(read(file + ".sig")).trim();
  const manifest = publicManifest(mac, distribution, request, {
    "linux-x64": signature(archive("linux-x64")),
    "linux-arm64": signature(archive("linux-arm64")),
  });
  for (const entry of Object.values(manifest.platforms)) {
    const name = entry.url.split("/").at(-1)!;
    if (entry.signature !== signature(name))
      fail("Detached signature mismatch");
    check(name, read(name), entry.signature, key);
  }
  for (const target of LINUX) {
    if (buildOf(archive(target)) !== manifest.notes)
      fail("Source digests differ between " + target + " and the Mac");
  }
  return manifest;
};

const writeManifest = (folder: string, key: string) => {
  const version = env("VERSION");
  const pinned = desktopPins(version, (path) => readFileSync(path, "utf8"));
  const request = plan({
    tag: env("RELEASE_TAG"),
    current: env("CURRENT"),
    sha: env("SOURCE"),
    baseline: env("BASELINE"),
    onMain: true,
    pinned,
  });
  const file = join(folder, "latest.json");
  const mac = JSON.parse(readFileSync(file, "utf8"));
  const manifest = assemble(
    request,
    mac,
    env("DISTRIBUTION"),
    key,
    (name) => readFileSync(join(folder, name)),
    (name) => {
      const metadata = Bun.spawnSync([
        "tar",
        "-xOzf",
        join(folder, name),
        "Tend/share/tend/build.json",
      ]);
      if (metadata.exitCode !== 0) fail("Missing build metadata for " + name);
      return JSON.parse(metadata.stdout.toString()).build;
    },
  );
  writeFileSync(file, JSON.stringify(manifest, null, 2) + "\n");
};

if (import.meta.main) {
  const [verb, path] = process.argv.slice(2);
  const key = await productionKey(
    realWorld().files,
    process.cwd(),
    env("TEND_UPDATER_PUBLIC_KEY"),
  );
  if (verb === "linux") await linux(key);
  else if (verb === "assemble" && path) writeManifest(path, key);
  else if (verb === "verify" && path)
    check(
      path,
      readFileSync(path),
      readFileSync(path + ".sig", "utf8").trim(),
      key,
    );
  else if (verb === "key") console.log(key);
  else throw new Error("Expected linux, assemble DIR, verify FILE or key");
}

import { createHash } from "node:crypto"
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"
import { buildIdOf, TEND_BUILD_ID, versionOfBuild } from "../../packages/protocol/src/wire-vocabulary"
import { cutoverFloorRefusal, RUST_FLOOR_ANCHOR_PATH, WIRE_VOCABULARY_PATH } from "./cutover-floor"
import { buildWithSourceDigest, cargoProfileDirectory, processBuildIdHost } from "../build/build-id"
import { buildIdAsset, publishUpdaterManifest, UPDATE_CHANNELS, updaterAsset, UPDATER_KEYS, type DesktopTarget, type UpdaterKey } from "./updater"

const root = resolve(import.meta.dir, "../..")
const native = join(root, "native/tend-shell")
const output = join(root, ".cache/release")
const targets = ["macos-arm64", "macos-x64", "linux-x64", "linux-arm64", "android", "ios"] as const
type Target = typeof targets[number]
export type PublishTarget = Exclude<Target, "ios"> | "testflight"

export const requiresMobileValidation = (command: string | undefined, target: string | undefined): boolean =>
  command === "build" && (target === "android" || target === "ios")

export function releaseVersion(tag: string, committed: string): string {
  const version = tag.replace(/^v/, "")
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?$/.test(version)) {
    throw new Error("Release tags must be a semantic version, optionally prefixed with v")
  }
  if (version !== committed) throw new Error(`Tag ${tag} does not match committed version ${committed}; bump the release versions before tagging`)
  return version
}

export function expectedAssets(version: string): string[] {
  return (["macos-arm64", "macos-x64", "linux-x64", "linux-arm64", "android", "testflight"] as PublishTarget[])
    .flatMap(target => targetAssets(target, version))
}

export function updaterAssets(target: PublishTarget, version: string): string[] {
  const keys = (Object.keys(UPDATER_KEYS) as UpdaterKey[]).filter(key => UPDATER_KEYS[key].startsWith(`${target}.`))
  return keys.flatMap(key => {
    const asset = updaterAsset(key, version)
    return asset.endsWith(".app.tar.gz") ? [asset, `${asset}.sig`] : [`${asset}.sig`]
  })
}

export function targetAssets(target: PublishTarget, version: string): string[] {
  if (target === "testflight") return ["TESTFLIGHT.txt"]
  if (target === "android") return [`Tend-${version}-android-universal.apk`]
  if (target.startsWith("macos")) return [`Tend-${version}-${target}.dmg`, ...updaterAssets(target, version), buildIdAsset(target, version)]
  return [...["AppImage", "deb", "rpm"].map(extension => `Tend-${version}-${target}.${extension}`), ...updaterAssets(target, version), buildIdAsset(target, version)]
}

export async function verifyAssets(directory: string, version: string, target?: PublishTarget): Promise<string> {
  const sums: string[] = []
  const names = target === undefined ? expectedAssets(version) : targetAssets(target, version)
  for (const name of names) {
    const file = join(directory, name)
    const info = await stat(file)
    if (!info.isFile() || info.size === 0) throw new Error(`Release artifact is empty or not a file: ${name}`)
    sums.push(`${createHash("sha256").update(await readFile(file)).digest("hex")}  ${name}`)
  }
  return sums.join("\n") + "\n"
}

async function run(cmd: string[], cwd = root): Promise<void> {
  const child = Bun.spawn(cmd, { cwd, env: process.env, stdin: "inherit", stdout: "inherit", stderr: "inherit" })
  if (await child.exited !== 0) throw new Error(`${cmd[0]} failed`)
}

function requireEnv(...names: string[]) {
  const missing = names.filter(name => !process.env[name])
  if (missing.length) throw new Error(`Missing release credentials: ${missing.join(", ")}. See docs/releases.md`)
}

async function collect(directory: string, pattern: string, destination: string) {
  const matches = await Array.fromAsync(new Bun.Glob(pattern).scan({ cwd: directory, absolute: true, onlyFiles: true }))
  if (matches.length !== 1) throw new Error(`Expected one ${pattern} in ${directory}; found ${matches.length}. Use a clean build checkout`)
  if ((await stat(matches[0]!)).size === 0) throw new Error(`Empty build artifact: ${pattern} in ${directory}`)
  await copyFile(matches[0]!, join(output, destination))
}

export type ReleaseSigning = { kind: "macos"; identity: string } | { kind: "linux" }

export const releaseBuildConfig = (signing: ReleaseSigning) => ({
  bundle: { createUpdaterArtifacts: true, ...(signing.kind === "macos" ? { macOS: { signingIdentity: signing.identity } } : {}) },
  plugins: { updater: UPDATE_CHANNELS.release },
})

async function build(target: Target, version: string) {
  const host = `${process.platform}-${process.arch}`
  const expectedHost = target.startsWith("macos") ? target.replace("macos", "darwin")
    : target === "ios" ? "darwin-arm64" : target === "linux-arm64" ? "linux-arm64" : "linux-x64"
  if (host !== expectedHost) throw new Error(`${target} requires ${expectedHost}, got ${host}`)
  await mkdir(output, { recursive: true })
  const prefix = `Tend-${version}-`
  if (target !== "android" && target !== "ios") {
    const mac = target.startsWith("macos")
    requireEnv("TAURI_SIGNING_PRIVATE_KEY")
    if (mac) requireEnv("APPLE_CERTIFICATE", "APPLE_CERTIFICATE_PASSWORD", "APPLE_SIGNING_IDENTITY", "APPLE_ID", "APPLE_PASSWORD", "APPLE_TEAM_ID")
    const signing: ReleaseSigning = mac ? { kind: "macos", identity: process.env.APPLE_SIGNING_IDENTITY! } : { kind: "linux" }
    if (signing.kind === "macos" && signing.identity === "-") throw new Error("Releases require a Developer ID signing identity")
    const builder = processBuildIdHost(root)
    const buildArguments = ["--ci", "--bundles", mac ? "app,dmg" : "appimage,deb,rpm", "--config", JSON.stringify(releaseBuildConfig(signing))]
    const digest = await buildWithSourceDigest(builder, buildArguments)
    await writeFile(join(output, buildIdAsset(target, version)), `${buildIdOf(version, digest)}\n`)
    const bundle = join(cargoProfileDirectory(root, builder.environment, buildArguments), "bundle")
    for (const extension of mac ? ["dmg", "app.tar.gz", "app.tar.gz.sig"] : ["AppImage", "deb", "rpm", "AppImage.sig", "deb.sig", "rpm.sig"]) {
      await collect(bundle, `**/*.${extension}`, `${prefix}${target}.${extension}`)
    }
  } else {
    if (target === "ios") requireEnv("APPLE_DEVELOPMENT_TEAM", "IOS_CERTIFICATE", "IOS_CERTIFICATE_PASSWORD", "IOS_MOBILE_PROVISION")
    else requireEnv("ANDROID_KEYSTORE", "ANDROID_KEY_ALIAS", "ANDROID_KEYSTORE_PASSWORD", "ANDROID_KEY_PASSWORD")
    await run(["bash", "tooling/release/mobile.sh", target])
    await collect(root, target === "ios" ? "native/tend-shell/gen/apple/build/arm64/Tend.ipa"
      : "native/tend-shell/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk",
    `${prefix}${target === "ios" ? "ios-arm64.ipa" : "android-universal.apk"}`)
  }
}

export function assertVersionsAgree(versions: { readonly version: string; readonly cargo: string; readonly buildId: string }): void {
  if (versions.cargo !== versions.version || versionOfBuild(versions.buildId) !== versions.version) {
    throw new Error("Desktop, Cargo and TEND_BUILD_ID versions must agree before tagging")
  }
}

export function updaterPublicKey(desktop: { plugins?: { updater?: { pubkey?: unknown } } }): string {
  const pubkey = desktop.plugins?.updater?.pubkey
  if (typeof pubkey !== "string" || !pubkey.trim()) throw new Error("Commit the updater public key in tauri.conf.json before tagging; see docs/releases.md")
  return pubkey.trim()
}

export function validateMobileVersions(
  version: string,
  android: { version?: unknown; bundle?: { android?: { versionCode?: unknown } } },
  ios: { version?: unknown; bundle?: { iOS?: { bundleVersion?: unknown } } },
): void {
  const counter = android.bundle?.android?.versionCode
  if (android.version !== version.split("-")[0] || ios.version !== android.version
    || !Number.isSafeInteger(counter) || (counter as number) <= 1096 || (counter as number) > 2_100_000_000
    || ios.bundle?.iOS?.bundleVersion !== String(counter)) {
    throw new Error("Mobile numeric versions and explicit Android/iOS build counters must agree; see docs/releases.md")
  }
}

async function validate(tag: string, mobile: boolean) {
  const desktop = await Bun.file(join(native, "tauri.conf.json")).json()
  const cargo = Bun.TOML.parse(await readFile(join(native, "Cargo.toml"), "utf8")) as { package: { version: string } }
  const version = releaseVersion(tag, desktop.version)
  assertVersionsAgree({ version, cargo: cargo.package.version, buildId: TEND_BUILD_ID })
  updaterPublicKey(desktop)
  const floorRefusal = cutoverFloorRefusal({
    vocabulary: await readFile(join(root, WIRE_VOCABULARY_PATH), "utf8"),
    anchor: await readFile(join(root, RUST_FLOOR_ANCHOR_PATH), "utf8"),
  })
  if (floorRefusal !== undefined) throw new Error(floorRefusal)
  if (mobile) {
    const android = await Bun.file(join(native, "tauri.android.conf.json")).json()
    const ios = await Bun.file(join(native, "tauri.ios.conf.json")).json()
    validateMobileVersions(version, android, ios)
  }
  return version
}

const inspectRelease = async (tag: string, repo: string) => {
  const view = Bun.spawn(["gh", "api", `repos/${repo}/releases/tags/${tag}`], { stdout: "pipe", stderr: "pipe" })
  const [status, body, error] = await Promise.all([view.exited, new Response(view.stdout).text(), new Response(view.stderr).text()])
  return { status, body, error }
}

export async function prepare(tag: string, version: string, directory = output) {
  requireEnv("GH_TOKEN", "GITHUB_REPOSITORY")
  const repo = process.env.GITHUB_REPOSITORY!
  const { status, body, error } = await inspectRelease(tag, repo)
  if (status !== 0) {
    if (!error.includes("HTTP 404")) throw new Error(`Cannot inspect GitHub release: ${error}`)
    await mkdir(directory, { recursive: true })
    const install = join(directory, "INSTALL.txt")
    await copyFile(join(import.meta.dir, "INSTALL.txt"), install)
    await run(["gh", "release", "create", tag, install, "--repo", repo, "--verify-tag", "--title", `Tend ${version}`, "--generate-notes", ...(version.includes("-") ? ["--prerelease"] : [])])
  } else if ((JSON.parse(body) as { draft?: boolean }).draft) {
    await run(["gh", "release", "edit", tag, "--repo", repo, "--draft=false"])
  }
}

export async function publish(tag: string, version: string, target: PublishTarget, directory = output) {
  const checksum = `SHA256SUMS-${target}`
  await writeFile(join(directory, checksum), await verifyAssets(directory, version, target))
  requireEnv("GH_TOKEN", "GITHUB_REPOSITORY")
  const repo = process.env.GITHUB_REPOSITORY!
  const release = await inspectRelease(tag, repo)
  if (release.status !== 0) throw new Error(`Cannot inspect GitHub release: ${release.error}`)
  await run(["gh", "release", "upload", tag, "--repo", repo, "--clobber", ...[...targetAssets(target, version), checksum].map(name => join(directory, name))])
}

if (import.meta.main) {
  const [command, tag, target] = Bun.argv.slice(2)
  if (!tag || !["check", "build", "prepare", "publish", "updater"].includes(command!)) throw new Error("Usage: bun tooling/release/release.ts <check|build|prepare|publish|updater> <tag> [macos-arm64|macos-x64|linux-x64|linux-arm64|android|ios|testflight]")
  const version = await validate(tag, requiresMobileValidation(command, target))
  if (command === "build") {
    if (!targets.includes(target as Target)) throw new Error("Unknown release target")
    await build(target as Target, version)
  } else if (command === "prepare") await prepare(tag, version)
  else if (command === "publish") {
    if (![...targets.filter(each => each !== "ios"), "testflight"].includes(target as PublishTarget)) throw new Error("Unknown publish target")
    await publish(tag, version, target as PublishTarget)
  } else if (command === "updater") {
    requireEnv("GH_TOKEN", "GITHUB_REPOSITORY")
    const manifest = await publishUpdaterManifest(tag, version, updaterPublicKey(await Bun.file(join(native, "tauri.conf.json")).json()), process.env.GITHUB_REPOSITORY!)
    console.log(`Update channel now points at ${manifest.version}`)
  }
  else console.log(`Release ${version}: version checks passed`)
}

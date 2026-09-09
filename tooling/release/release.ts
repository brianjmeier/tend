import { createHash } from "node:crypto"
import { copyFile, mkdir, readFile, stat, writeFile } from "node:fs/promises"
import { join, resolve } from "node:path"

const root = resolve(import.meta.dir, "../..")
const native = join(root, "native/tend-shell")
const output = join(root, ".cache/release")
const targets = ["macos-arm64", "macos-x64", "linux-x64", "android", "ios"] as const
type Target = typeof targets[number]

export function releaseVersion(tag: string, committed: string): string {
  const version = tag.replace(/^v/, "")
  if (!/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(-(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*)(?:\.(?:0|[1-9]\d*|\d*[A-Za-z-][0-9A-Za-z-]*))*)?$/.test(version)) {
    throw new Error("Release tags must be a semantic version, optionally prefixed with v")
  }
  if (version !== committed) throw new Error(`Tag ${tag} does not match committed version ${committed}; bump the release versions before tagging`)
  return version
}

export function expectedAssets(version: string): string[] {
  return ["macos-arm64.dmg", "macos-x64.dmg", "linux-x64.AppImage", "linux-x64.deb", "android-universal.apk"]
    .map(suffix => `Tend-${version}-${suffix}`).concat("TESTFLIGHT.txt")
}

export async function verifyAssets(directory: string, version: string): Promise<string> {
  const sums: string[] = []
  for (const name of expectedAssets(version)) {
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

async function collect(pattern: string, destination: string) {
  const matches = await Array.fromAsync(new Bun.Glob(pattern).scan({ cwd: root, absolute: true, onlyFiles: true }))
  if (matches.length !== 1) throw new Error(`Expected one ${pattern}; found ${matches.length}. Use a clean build checkout`)
  if ((await stat(matches[0]!)).size === 0) throw new Error(`Empty build artifact: ${pattern}`)
  await copyFile(matches[0]!, join(output, destination))
}

async function build(target: Target, version: string) {
  const host = `${process.platform}-${process.arch}`
  const expectedHost = target.startsWith("macos") ? target.replace("macos", "darwin")
    : target === "ios" ? "darwin-arm64" : "linux-x64"
  if (host !== expectedHost) throw new Error(`${target} requires ${expectedHost}, got ${host}`)
  await mkdir(output, { recursive: true })
  const prefix = `Tend-${version}-`
  if (target.startsWith("macos") || target === "linux-x64") {
    const mac = target.startsWith("macos")
    const config: Record<string, unknown> = mac ? { bundle: { macOS: { signingIdentity: process.env.APPLE_SIGNING_IDENTITY } } } : {}
    if (mac) {
      requireEnv("APPLE_CERTIFICATE", "APPLE_CERTIFICATE_PASSWORD", "APPLE_SIGNING_IDENTITY", "APPLE_ID", "APPLE_PASSWORD", "APPLE_TEAM_ID")
      if (process.env.APPLE_SIGNING_IDENTITY === "-") throw new Error("Releases require a Developer ID signing identity")
    }
    await run(["bun", "run", "build:mobile"])
    await run(["bun", "run", "build:sidecar"])
    await run(["bun", "run", "tauri", "build", "--ci", "--bundles", mac ? "dmg" : "appimage,deb", "--config", JSON.stringify(config)])
    for (const extension of mac ? ["dmg"] : ["AppImage", "deb"]) {
      await collect(`.cache/cargo/release/bundle/**/*.${extension}`, `${prefix}${target}.${extension}`)
    }
  } else {
    if (target === "ios") requireEnv("APPLE_DEVELOPMENT_TEAM", "IOS_CERTIFICATE", "IOS_CERTIFICATE_PASSWORD", "IOS_MOBILE_PROVISION")
    else requireEnv("ANDROID_KEYSTORE", "ANDROID_KEY_ALIAS", "ANDROID_KEYSTORE_PASSWORD", "ANDROID_KEY_PASSWORD")
    await run(["bash", "tooling/release/mobile.sh", target])
    await collect(target === "ios" ? "native/tend-shell/gen/apple/build/arm64/Tend.ipa"
      : "native/tend-shell/gen/android/app/build/outputs/apk/universal/release/app-universal-release.apk",
    `${prefix}${target === "ios" ? "ios-arm64.ipa" : "android-universal.apk"}`)
  }
}

async function validate(tag: string) {
  const desktop = await Bun.file(join(native, "tauri.conf.json")).json()
  const cargo = Bun.TOML.parse(await readFile(join(native, "Cargo.toml"), "utf8")) as { package: { version: string } }
  const wire = await readFile(join(root, "packages/protocol/src/wire-vocabulary.ts"), "utf8")
  const version = releaseVersion(tag, desktop.version)
  if (cargo.package.version !== version || !wire.includes(`export const TEND_BUILD_ID = "${version}"`)) {
    throw new Error("Desktop, Cargo and TEND_BUILD_ID versions must agree before tagging")
  }
  const android = await Bun.file(join(native, "tauri.android.conf.json")).json()
  const ios = await Bun.file(join(native, "tauri.ios.conf.json")).json()
  const counter = android.bundle.android.versionCode
  if (android.version !== version.split("-")[0] || ios.version !== android.version
    || !Number.isSafeInteger(counter) || counter <= 1096 || counter > 2_100_000_000
    || ios.bundle.iOS.bundleVersion !== String(counter)) {
    throw new Error("Mobile numeric versions and explicit Android/iOS build counters must agree; see docs/releases.md")
  }
  return version
}

export async function publish(tag: string, version: string, directory = output) {
  // Validate every platform before contacting GitHub. A failed matrix never publishes a partial set.
  await writeFile(join(directory, "SHA256SUMS"), await verifyAssets(directory, version))
  await copyFile(join(import.meta.dir, "INSTALL.txt"), join(directory, "INSTALL.txt"))
  requireEnv("GH_TOKEN", "GITHUB_REPOSITORY")
  const repo = process.env.GITHUB_REPOSITORY!
  const view = Bun.spawn(["gh", "api", `repos/${repo}/releases/tags/${tag}`], { stdout: "pipe", stderr: "pipe" })
  const [status, body, error] = await Promise.all([view.exited, new Response(view.stdout).text(), new Response(view.stderr).text()])
  if (status !== 0) {
    if (!error.includes("HTTP 404")) throw new Error(`Cannot inspect GitHub release: ${error}`)
    // Create a draft first: interruption while uploading leaves a recoverable draft.
    await run(["gh", "release", "create", tag, "--repo", repo, "--verify-tag", "--draft", "--title", `Tend ${version}`, "--generate-notes", ...(version.includes("-") ? ["--prerelease"] : [])])
  }
  await run(["gh", "release", "upload", tag, "--repo", repo, "--clobber", ...[...expectedAssets(version), "SHA256SUMS", "INSTALL.txt"].map(name => join(directory, name))])
  if (status !== 0 || JSON.parse(body).draft) {
    await run(["gh", "release", "edit", tag, "--repo", repo, "--draft=false"])
  }
}

if (import.meta.main) {
  const [command, tag, target] = Bun.argv.slice(2)
  if (!tag || !["check", "build", "publish"].includes(command!)) throw new Error("Usage: bun tooling/release/release.ts <check|build|publish> <tag> [macos-arm64|macos-x64|linux-x64|android|ios]")
  const version = await validate(tag)
  if (command === "build") {
    if (!targets.includes(target as Target)) throw new Error("Unknown release target")
    await build(target as Target, version)
  } else if (command === "publish") await publish(tag, version)
  else console.log(`Release ${version}: version checks passed`)
}

import { readFileSync, writeFileSync } from "node:fs"
import { join } from "node:path"
import { minisignPublicKey, verifyMinisign } from "../../apps/channel/src/minisign"
import { feedOf, releaseAskedOf } from "../../apps/channel/src/release"
import { planOf, built, hostTarget } from "../../apps/pack/src/index"
import { packAppFor, appBuildMetadata } from "../../apps/pack/src/app"
import { realWorld } from "../../packages/world/src/real"
import { VERSION_PIN } from "../../packages/world/src/install"
import { LINUX, plan, publicManifest, type Linux } from "./upgrade"

const root = process.cwd()
const world = realWorld()
const key = JSON.parse(readFileSync("native/shell/tauri.conf.json", "utf8")).plugins.updater.pubkey
const platform = hostTarget(process.platform, process.arch)
const fail = (why: string): never => { throw new Error(why) }
const env = (name: string): string => process.env[name] || fail("Missing " + name)

const check = (file: string, signature: string) => {
  const publicKey = minisignPublicKey(key)
  if (!publicKey || !verifyMinisign(readFileSync(file), signature, publicKey)) fail("The embedded updater key did not verify " + file)
}

const linux = async () => {
  if (!platform || platform.folder === "macos-arm64") throw new Error("Build on the target Linux architecture")
  const commit = env("GITHUB_SHA")
  const version = env("VERSION")
  const args = releaseAskedOf(["build", env("DISTRIBUTION"), commit, version])
  if (args.kind === "refused") throw new Error(args.why)
  if (version !== VERSION_PIN) fail("Unexpected release version")
  const feed = feedOf(args.asked.repository)
  const ready = await planOf(world, { repo: root, out: root + "/.cache/tend/build", bun: process.execPath, dirty: false })
  if (ready.kind === "refused") throw new Error(ready.why)
  if (ready.plan.commit !== commit) fail("Mismatched Linux checkout")
  const packed = await built(world, ready.plan)
  if (packed.kind === "refused") throw new Error(packed.why)
  if (packed.failed.length) fail("Incomplete linked-machine packages")
  const result = await packAppFor(world, packed, { repo: root, target: platform.folder, cargo: Bun.which("cargo"), codesign: "", updates: { kind: "release", feed } })
  if (result.kind === "refused") throw new Error(result.why)
  const metadata = await appBuildMetadata(world.files, result.app)
  if (metadata?.version !== version || metadata.build !== result.manifest.build || metadata.identifier !== "dev.tend.window") fail("Wrong Linux bundle")
  const window = readFileSync(join(result.app, "bin/tend-window"))
  const daemon = readFileSync(join(result.app, "bin/tend-daemon"))
  if (!window.includes(feed) || window.includes("http://127.0.0.1:5197/latest.json") || !daemon.includes(commit) || !daemon.includes(result.manifest.build)) fail("Unexpected feed or commit in Linux package")
}

const assemble = (folder: string) => {
  const version = env("VERSION")
  const sha = env("GITHUB_SHA")
  const request = plan({ tag: env("GITHUB_REF_NAME"), current: env("CURRENT"), sha, baseline: env("BASELINE"), onMain: true, pinned: [VERSION_PIN, VERSION_PIN, VERSION_PIN] })
  const file = join(folder, "latest.json")
  const raw = JSON.parse(readFileSync(file, "utf8"))
  const signature = (target: Linux) => readFileSync(join(folder, `Tend-${version}-${target}.tar.gz.sig`), "utf8").trim()
  const manifest = publicManifest(raw, env("DISTRIBUTION"), request, { "linux-x64": signature("linux-x64"), "linux-arm64": signature("linux-arm64") })
  for (const entry of Object.values(manifest.platforms)) {
    const path = join(folder, entry.url.split("/").at(-1)!)
    if (entry.signature !== readFileSync(path + ".sig", "utf8").trim()) fail("Detached signature mismatch")
    check(path, entry.signature)
  }
  for (const target of LINUX) {
    const filename = join(folder, `Tend-${version}-${target}.tar.gz`)
    const metadata = Bun.spawnSync(["tar", "-xOzf", filename, "Tend/share/tend/build.json"])
    if (metadata.exitCode !== 0 || JSON.parse(metadata.stdout.toString()).build !== manifest.notes) fail("Source digests differ between " + target + " and the Mac")
  }
  writeFileSync(file, JSON.stringify(manifest, null, 2) + "\n")
}

const [verb, path] = process.argv.slice(2)
if (verb === "linux") await linux()
else if (verb === "assemble" && path) assemble(path)
else if (verb === "verify" && path) check(path, readFileSync(path + ".sig", "utf8").trim())
else throw new Error("Expected linux, assemble DIR, verify FILE")

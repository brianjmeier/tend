import { createHash, verify } from "node:crypto"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

export const UPDATES_TAG = "updates"
export const MANIFEST_NAME = "latest.json"
export const LOCAL_UPDATES_ORIGIN = "http://127.0.0.1:5198"

export const UPDATE_CHANNELS = {
  dev: { endpoints: [`${LOCAL_UPDATES_ORIGIN}/${MANIFEST_NAME}`], dangerousInsecureTransportProtocol: true },
  release: { endpoints: [`https://github.com/brianjmeier/tend/releases/download/${UPDATES_TAG}/${MANIFEST_NAME}`] },
} as const

export const DESKTOP_TARGETS = ["macos-arm64", "macos-x64", "linux-x64", "linux-arm64"] as const
export type DesktopTarget = typeof DESKTOP_TARGETS[number]
export const buildIdAsset = (target: DesktopTarget, version: string) => `Tend-${version}-${target}.build-id`

/** The keys tauri-plugin-updater looks up: `{os}-{arch}-{installer}` on
 * Linux so a deb never receives an AppImage, bare `{os}-{arch}` on macOS. */
export const UPDATER_KEYS = {
  "darwin-aarch64": "macos-arm64.app.tar.gz",
  "darwin-x86_64": "macos-x64.app.tar.gz",
  "linux-x86_64-appimage": "linux-x64.AppImage",
  "linux-x86_64-deb": "linux-x64.deb",
  "linux-x86_64-rpm": "linux-x64.rpm",
  "linux-aarch64-appimage": "linux-arm64.AppImage",
  "linux-aarch64-deb": "linux-arm64.deb",
  "linux-aarch64-rpm": "linux-arm64.rpm",
} as const
export type UpdaterKey = keyof typeof UPDATER_KEYS

export const updaterAsset = (key: UpdaterKey, version: string) => `Tend-${version}-${UPDATER_KEYS[key]}`

export type Manifest = {
  version: string
  notes: string
  pub_date: string
  platforms: Record<UpdaterKey, { url: string; signature: string }>
}

const SPKI_ED25519 = Buffer.from("302a300506032b6570032100", "hex")
const keyLine = (text: string) => text.split("\n").map(line => line.trim()).find(line => line && !line.startsWith("untrusted comment:"))

export function minisignPublicKey(encoded: string): { id: Buffer; key: Buffer } {
  const line = keyLine(Buffer.from(encoded, "base64").toString("utf8"))
  const raw = line ? Buffer.from(line, "base64") : Buffer.alloc(0)
  if (raw.length !== 42 || raw.subarray(0, 2).toString() !== "Ed") throw new Error("The updater public key is not a minisign key")
  return { id: raw.subarray(2, 10), key: raw.subarray(10) }
}

export function verifyMinisign(data: Buffer, encodedSignature: string, publicKey: { id: Buffer; key: Buffer }): boolean {
  const lines = Buffer.from(encodedSignature, "base64").toString("utf8").split("\n").map(line => line.trim())
  const [, signatureLine, trustedLine, globalLine] = lines
  if (!signatureLine || !trustedLine?.startsWith("trusted comment: ") || !globalLine) return false
  const raw = Buffer.from(signatureLine, "base64")
  const algorithm = raw.subarray(0, 2).toString()
  if (raw.length !== 74 || !["Ed", "ED"].includes(algorithm) || !raw.subarray(2, 10).equals(publicKey.id)) return false
  const signature = raw.subarray(10)
  const key = { key: Buffer.concat([SPKI_ED25519, publicKey.key]), format: "der" as const, type: "spki" as const }
  const message = algorithm === "ED" ? createHash("blake2b512").update(data).digest() : data
  const trusted = Buffer.from(trustedLine.slice("trusted comment: ".length), "utf8")
  return verify(null, message, key, signature) && verify(null, Buffer.concat([signature, trusted]), key, Buffer.from(globalLine, "base64"))
}

const identifiers = (version: string) => {
  const [main, prerelease] = version.split("-", 2)
  return { main: main!.split(".").map(Number), prerelease: prerelease?.split(".") }
}

export function compareVersions(a: string, b: string): number {
  const left = identifiers(a)
  const right = identifiers(b)
  for (let index = 0; index < 3; index++) {
    if (left.main[index] !== right.main[index]) return left.main[index]! < right.main[index]! ? -1 : 1
  }
  if (!left.prerelease || !right.prerelease) return Number(!left.prerelease) - Number(!right.prerelease)
  const length = Math.max(left.prerelease.length, right.prerelease.length)
  for (let index = 0; index < length; index++) {
    const [x, y] = [left.prerelease[index], right.prerelease[index]]
    if (x === undefined || y === undefined) return x === undefined ? -1 : 1
    if (x === y) continue
    const numeric = /^\d+$/.test(x) && /^\d+$/.test(y)
    if (numeric) return Number(x) < Number(y) ? -1 : 1
    if (/^\d+$/.test(x) !== /^\d+$/.test(y)) return /^\d+$/.test(x) ? -1 : 1
    return x < y ? -1 : 1
  }
  return 0
}

export type ReleaseFacts = {
  tag: string
  version: string
  repo: string
  publishedAt: string
  assets: ReadonlySet<string>
}

export async function buildManifest(
  release: ReleaseFacts,
  publicKey: { id: Buffer; key: Buffer },
  read: (asset: string) => Promise<Buffer>,
): Promise<Manifest> {
  const keys = Object.keys(UPDATER_KEYS) as UpdaterKey[]
  const missing = [
    ...keys.flatMap(key => [updaterAsset(key, release.version), `${updaterAsset(key, release.version)}.sig`]),
    ...DESKTOP_TARGETS.map(target => buildIdAsset(target, release.version)),
  ].filter(name => !release.assets.has(name))
  if (missing.length) throw new Error(`The ${release.tag} release is missing updater assets: ${missing.join(", ")}`)
  const notes = await agreedBuildId(release, read)
  const platforms = {} as Manifest["platforms"]
  for (const key of keys) {
    const asset = updaterAsset(key, release.version)
    const signature = (await read(`${asset}.sig`)).toString("utf8").trim()
    if (!verifyMinisign(await read(asset), signature, publicKey)) throw new Error(`${asset} does not verify against the committed updater key`)
    platforms[key] = { url: `https://github.com/${release.repo}/releases/download/${release.tag}/${asset}`, signature }
  }
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(release.publishedAt)) throw new Error("The release has no RFC 3339 publication time")
  return { version: release.version, notes, pub_date: release.publishedAt, platforms }
}

async function agreedBuildId(release: ReleaseFacts, read: (asset: string) => Promise<Buffer>): Promise<string> {
  const stamps = await Promise.all(DESKTOP_TARGETS.map(async target => ({ target, buildId: (await read(buildIdAsset(target, release.version))).toString("utf8").trim() })))
  const prefix = `${release.version}+`
  const foreign = stamps.filter(stamp => !stamp.buildId.startsWith(prefix) || !/^[0-9a-f]{12}$/.test(stamp.buildId.slice(prefix.length)))
  if (foreign.length) throw new Error(`${foreign.map(stamp => `${stamp.target} ${JSON.stringify(stamp.buildId)}`).join(", ")} is not a build of ${release.version}`)
  if (new Set(stamps.map(stamp => stamp.buildId)).size > 1) {
    throw new Error(`The desktop builds of ${release.tag} disagree on the build id: ${stamps.map(stamp => `${stamp.target} ${stamp.buildId}`).join(", ")}; rebuild the odd one out`)
  }
  return stamps[0]!.buildId
}

export function admitManifest(current: Manifest | undefined, next: Manifest): void {
  if (current && compareVersions(current.version, next.version) > 0) {
    throw new Error(`The update channel already points at ${current.version}, newer than ${next.version}; leaving it`)
  }
}

async function gh(args: string[]): Promise<string> {
  const child = Bun.spawn(["gh", ...args], { stdout: "pipe", stderr: "pipe" })
  const [status, out, error] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()])
  if (status !== 0) throw new Error(`gh ${args.slice(0, 2).join(" ")} failed: ${error.trim()}`)
  return out
}

export async function publishUpdaterManifest(tag: string, version: string, pubkey: string, repo: string, directory?: string): Promise<Manifest> {
  const publicKey = minisignPublicKey(pubkey)
  const release = JSON.parse(await gh(["api", `repos/${repo}/releases/tags/${tag}`])) as { published_at?: string; draft?: boolean; assets?: { name: string }[] }
  if (release.draft || !release.published_at) throw new Error(`The ${tag} release is not published`)
  let channel: { assets?: { name: string }[] }
  try {
    channel = JSON.parse(await gh(["api", `repos/${repo}/releases/tags/${UPDATES_TAG}`]))
  } catch (error) {
    throw new Error(`The rolling "${UPDATES_TAG}" release does not exist; create it once by hand (docs/releases.md). ${(error as Error).message}`)
  }
  const work = directory ?? await mkdtemp(join(tmpdir(), "tend-updater-"))
  try {
    const wanted = [
      ...(Object.keys(UPDATER_KEYS) as UpdaterKey[]).flatMap(key => ["--pattern", updaterAsset(key, version), "--pattern", `${updaterAsset(key, version)}.sig`]),
      ...DESKTOP_TARGETS.flatMap(target => ["--pattern", buildIdAsset(target, version)]),
    ]
    await gh(["release", "download", tag, "--repo", repo, "--dir", work, "--clobber", ...wanted])
    const manifest = await buildManifest(
      { tag, version, repo, publishedAt: release.published_at, assets: new Set((release.assets ?? []).map(asset => asset.name)) },
      publicKey,
      asset => readFile(join(work, asset)),
    )
    let current: Manifest | undefined
    if (channel.assets?.some(asset => asset.name === MANIFEST_NAME)) {
      await gh(["release", "download", UPDATES_TAG, "--repo", repo, "--dir", work, "--pattern", MANIFEST_NAME, "--clobber"])
      current = JSON.parse(await readFile(join(work, MANIFEST_NAME), "utf8")) as Manifest
    }
    admitManifest(current, manifest)
    const file = join(work, MANIFEST_NAME)
    await writeFile(file, JSON.stringify(manifest, null, 2) + "\n")
    await gh(["release", "upload", UPDATES_TAG, file, "--repo", repo, "--clobber"])
    return manifest
  } finally {
    if (!directory) await rm(work, { recursive: true, force: true })
  }
}

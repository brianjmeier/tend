import { expect, test } from "bun:test"
import { admitManifest, buildIdAsset, buildManifest, DESKTOP_TARGETS, minisignPublicKey, UPDATE_CHANNELS, updaterAsset, UPDATER_KEYS, verifyMinisign, type Manifest, type UpdaterKey } from "./updater"
import { signer } from "./test-signer"

const PUBLIC_KEY_LINE = "RWQf6LRCGA9i53mlYecO4IzT51TGPpvWucNSCh1CBM0QTaLn73Y7GFO3"
const LEGACY = `untrusted comment: signature from minisign secret key
RWQf6LRCGA9i59SLOFxz6NxvASXDJeRtuZykwQepbDEGt87ig1BNpWaVWuNrm73YiIiJbq71Wi+dP9eKL8OC351vwIasSSbXxwA=
trusted comment: timestamp:1555779966\tfile:test
QtKMXWyYcwdpZAlPF7tE2ENJkRd1ujvKjlj1m9RtHTBnZPa5WKU5uWRs5GoP5M/VqE81QFuMKI5k/SfNQUaOAA==`
const PREHASHED = `untrusted comment: signature from minisign secret key
RUQf6LRCGA9i559r3g7V1qNyJDApGip8MfqcadIgT9CuhV3EMhHoN1mGTkUidF/z7SrlQgXdy8ofjb7bNJJylDOocrCo8KLzZwo=
trusted comment: timestamp:1633700835\tfile:test\tprehashed
wLMDjy9FLAuxZ3q4NlEvkgtyhrr0gtTu6KC4KBJdITbbOeAi1zBIYo0v4iTgt8jJpIidRJnp94ABQkJAgAooBQ==`
const encoded = (text: string) => Buffer.from(text, "utf8").toString("base64")

test("a tauri signature verifies the way the plugin verifies it, in both minisign modes", () => {
  const key = minisignPublicKey(encoded(`untrusted comment: minisign public key E7620F1842B4E81F\n${PUBLIC_KEY_LINE}`))
  expect(verifyMinisign(Buffer.from("test"), encoded(LEGACY), key)).toBe(true)
  expect(verifyMinisign(Buffer.from("test"), encoded(PREHASHED), key)).toBe(true)
  expect(verifyMinisign(Buffer.from("tesT"), encoded(PREHASHED), key)).toBe(false)
  expect(verifyMinisign(Buffer.from("test"), encoded(PREHASHED.replace("file:test", "file:other")), key)).toBe(false)
  expect(verifyMinisign(Buffer.from("test"), encoded(LEGACY.slice(0, -60)), key)).toBe(false)
  expect(() => minisignPublicKey(encoded("untrusted comment: nothing here"))).toThrow("minisign")
})

test("the channel orders by version precedence: prereleases numerically, and a release outranks its own prereleases", () => {
  const manifest = (version: string) => ({ version, notes: "", pub_date: "2026-09-16T00:00:00Z", platforms: {} }) as Manifest
  const ordered = ["0.0.1-alpha.9", "0.0.1-alpha.10", "0.0.1-alpha.36", "0.0.1-beta.1", "0.0.1-rc.1", "0.0.1", "0.0.2-alpha.1", "0.1.0", "1.0.0"]
  for (let index = 1; index < ordered.length; index++) {
    expect(() => admitManifest(manifest(ordered[index - 1]!), manifest(ordered[index]!))).not.toThrow()
    expect(() => admitManifest(manifest(ordered[index]!), manifest(ordered[index - 1]!))).toThrow("newer than")
  }
  expect(() => admitManifest(manifest("not a version"), manifest("0.0.1-alpha.37"))).toThrow("newer than")
})

function release(version: string, files: Record<string, Buffer>) {
  return {
    tag: `v${version}`, version, repo: "brianjmeier/tend", publishedAt: "2026-09-16T00:00:00Z",
    assets: new Set(Object.keys(files)),
  }
}

test("the manifest carries all eight verified entries or nothing", async () => {
  const { pubkey, signature } = signer()
  const key = minisignPublicKey(pubkey)
  const files: Record<string, Buffer> = {}
  for (const target of Object.keys(UPDATER_KEYS) as UpdaterKey[]) {
    const asset = updaterAsset(target, "0.0.1-alpha.37")
    files[asset] = Buffer.from(`bytes of ${asset}`)
    files[`${asset}.sig`] = Buffer.from(signature(files[asset]!))
  }
  for (const target of DESKTOP_TARGETS) files[buildIdAsset(target, "0.0.1-alpha.37")] = Buffer.from("0.0.1-alpha.37+0123456789ab\n")
  const read = async (name: string) => files[name]!
  const manifest = await buildManifest(release("0.0.1-alpha.37", files), key, read)
  expect(Object.keys(manifest.platforms).sort()).toEqual(Object.keys(UPDATER_KEYS).sort())
  expect(manifest.platforms["linux-x86_64-deb"].url).toBe("https://github.com/brianjmeier/tend/releases/download/v0.0.1-alpha.37/Tend-0.0.1-alpha.37-linux-x64.deb")
  expect(manifest.pub_date).toBe("2026-09-16T00:00:00Z")
  expect(manifest.notes).toBe("0.0.1-alpha.37+0123456789ab")

  const unstamped = { ...files }
  delete unstamped["Tend-0.0.1-alpha.37-linux-x64.build-id"]
  await expect(buildManifest(release("0.0.1-alpha.37", unstamped), key, read)).rejects.toThrow("missing updater assets: Tend-0.0.1-alpha.37-linux-x64.build-id")

  const skewed: Record<string, Buffer> = { ...files, "Tend-0.0.1-alpha.37-macos-x64.build-id": Buffer.from("0.0.1-alpha.37+ba9876543210\n") }
  await expect(buildManifest(release("0.0.1-alpha.37", skewed), key, async name => skewed[name]!)).rejects.toThrow("disagree on the build id: macos-arm64 0.0.1-alpha.37+0123456789ab, macos-x64 0.0.1-alpha.37+ba9876543210")

  const foreign: Record<string, Buffer> = { ...files }
  for (const target of DESKTOP_TARGETS) foreign[buildIdAsset(target, "0.0.1-alpha.37")] = Buffer.from("0.0.1-alpha.36+0123456789ab\n")
  await expect(buildManifest(release("0.0.1-alpha.37", foreign), key, async name => foreign[name]!)).rejects.toThrow("is not a build of 0.0.1-alpha.37")

  for (const stamp of ["0.0.1-alpha.37", "0.0.1-alpha.37+0123456789", "0.0.1-alpha.37+0123456789ab.relay"]) {
    const undigested: Record<string, Buffer> = { ...files }
    for (const target of DESKTOP_TARGETS) undigested[buildIdAsset(target, "0.0.1-alpha.37")] = Buffer.from(`${stamp}\n`)
    await expect(buildManifest(release("0.0.1-alpha.37", undigested), key, async name => undigested[name]!)).rejects.toThrow("is not a build of 0.0.1-alpha.37")
  }

  const short = { ...files }
  delete short["Tend-0.0.1-alpha.37-linux-arm64.rpm.sig"]
  await expect(buildManifest(release("0.0.1-alpha.37", short), key, read)).rejects.toThrow("missing updater assets: Tend-0.0.1-alpha.37-linux-arm64.rpm.sig")

  const tampered: Record<string, Buffer> = { ...files, "Tend-0.0.1-alpha.37-macos-arm64.app.tar.gz": Buffer.from("replaced") }
  await expect(buildManifest(release("0.0.1-alpha.37", files), key, async name => tampered[name]!)).rejects.toThrow("does not verify")

  const otherKey = minisignPublicKey(signer().pubkey)
  await expect(buildManifest(release("0.0.1-alpha.37", files), otherKey, read)).rejects.toThrow("does not verify")

  await expect(buildManifest({ ...release("0.0.1-alpha.37", files), publishedAt: "yesterday" }, key, read)).rejects.toThrow("RFC 3339")
})

test("the channel never rolls back to an older tag that finished later", () => {
  const manifest = (version: string) => ({ version, notes: "", pub_date: "2026-09-16T00:00:00Z", platforms: {} }) as Manifest
  expect(() => admitManifest(undefined, manifest("0.0.1-alpha.37"))).not.toThrow()
  expect(() => admitManifest(manifest("0.0.1-alpha.36"), manifest("0.0.1-alpha.37"))).not.toThrow()
  expect(() => admitManifest(manifest("0.0.1-alpha.37"), manifest("0.0.1-alpha.37"))).not.toThrow()
  expect(() => admitManifest(manifest("0.0.1-alpha.38"), manifest("0.0.1-alpha.37"))).toThrow("newer than")
})

test("a dev build consults only the local endpoint over plain http, a release build only the GitHub channel over https", () => {
  expect(UPDATE_CHANNELS.dev).toEqual({ endpoints: ["http://127.0.0.1:5198/latest.json"], dangerousInsecureTransportProtocol: true })
  expect(UPDATE_CHANNELS.release).toEqual({ endpoints: ["https://github.com/brianjmeier/tend/releases/download/updates/latest.json"] })
})

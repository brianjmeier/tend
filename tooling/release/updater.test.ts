import { expect, test } from "bun:test"
import { createHash, generateKeyPairSync, sign } from "node:crypto"
import { admitManifest, buildManifest, compareVersions, minisignPublicKey, updaterAsset, UPDATER_KEYS, verifyMinisign, type Manifest, type UpdaterKey } from "./updater"

/* Vectors from minisign-verify's documentation (MIT, © 2019-2025 Frank
   Denis): the same key signing "test" in legacy and prehashed mode. */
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

test("version precedence: prereleases order numerically and a release outranks its own prereleases", () => {
  const ordered = ["0.0.1-alpha.9", "0.0.1-alpha.10", "0.0.1-alpha.36", "0.0.1-beta.1", "0.0.1-rc.1", "0.0.1", "0.0.2-alpha.1", "0.1.0", "1.0.0"]
  for (let index = 1; index < ordered.length; index++) {
    expect(compareVersions(ordered[index - 1]!, ordered[index]!)).toBe(-1)
    expect(compareVersions(ordered[index]!, ordered[index - 1]!)).toBe(1)
  }
  expect(compareVersions("0.0.1-alpha.36", "0.0.1-alpha.36")).toBe(0)
})

/* A throwaway key signing the way tauri does, so the manifest builder can be
   proven end to end without a release. */
function signer() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519")
  const raw = Buffer.from(publicKey.export({ format: "jwk" }).x!, "base64url")
  const id = createHash("sha256").update(raw).digest().subarray(0, 8)
  const pubkey = encoded(`untrusted comment: minisign public key\n${Buffer.concat([Buffer.from("Ed"), id, raw]).toString("base64")}`)
  const signature = (data: Buffer, trusted = "timestamp:1\tfile:x") => {
    const file = sign(null, createHash("blake2b512").update(data).digest(), privateKey)
    const global = sign(null, Buffer.concat([file, Buffer.from(trusted)]), privateKey)
    return encoded(`untrusted comment: signature from tauri secret key\n${Buffer.concat([Buffer.from("ED"), id, file]).toString("base64")}\ntrusted comment: ${trusted}\n${global.toString("base64")}`)
  }
  return { pubkey, signature }
}

function release(version: string, files: Record<string, Buffer>) {
  return {
    tag: `v${version}`, version, repo: "brianjmeier/tend", notes: "What changed", publishedAt: "2026-09-16T00:00:00Z",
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
  const read = async (name: string) => files[name]!
  const manifest = await buildManifest(release("0.0.1-alpha.37", files), key, read)
  expect(Object.keys(manifest.platforms).sort()).toEqual(Object.keys(UPDATER_KEYS).sort())
  expect(manifest.platforms["linux-x86_64-deb"].url).toBe("https://github.com/brianjmeier/tend/releases/download/v0.0.1-alpha.37/Tend-0.0.1-alpha.37-linux-x64.deb")
  expect(manifest.pub_date).toBe("2026-09-16T00:00:00Z")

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

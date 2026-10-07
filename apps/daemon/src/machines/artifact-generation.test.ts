import { expect, test } from "bun:test"
import { createHash } from "node:crypto"

import {
  artifactManifestBytes,
  decodeLinuxArtifactDescriptor,
  describeLinuxArtifact,
  deriveArtifactGeneration,
  deriveArtifactGenerationFromManifest,
  encodeLinuxArtifactDescriptor,
  LINUX_DAEMON_BUNDLE_MAX_BYTES,
} from "./artifact-generation"
import { decodeArtifactGeneration } from "../../../../packages/protocol/src/wire-vocabulary"

const runtimeDigest = "a".repeat(64)
const bundleDigest = "b".repeat(64)

test("one opaque generation is derived from the canonical active manifest", () => {
  const manifest = artifactManifestBytes(runtimeDigest, bundleDigest)
  const generation = deriveArtifactGeneration(runtimeDigest, bundleDigest)
  expect(new TextDecoder().decode(manifest)).toBe(
    `runtime ${runtimeDigest}\ndaemon ${bundleDigest}\n`,
  )
  expect(String(generation)).toBe(
    "f350d42541caada8bddfe459eb61a206f8c3a412992492d22be5c028598023dc",
  )
  expect(createHash("sha256").update(manifest).digest("hex")).toBe(generation)
  expect(
    deriveArtifactGenerationFromManifest(new TextDecoder().decode(manifest)),
  ).toBe(generation)
})

test("artifact generation decoding and manifest derivation fail closed", () => {
  expect(String(decodeArtifactGeneration("a".repeat(64)))).toBe(
    "a".repeat(64),
  )
  for (const value of ["a".repeat(63), "A".repeat(64), "not-a-generation"]) {
    expect(decodeArtifactGeneration(value)).toBeUndefined()
  }
  for (const manifest of [
    `runtime ${runtimeDigest}\ndaemon ${bundleDigest}`,
    `daemon ${bundleDigest}\nruntime ${runtimeDigest}\n`,
    `runtime ${runtimeDigest}\ndaemon ${bundleDigest}\nextra\n`,
  ]) {
    expect(deriveArtifactGenerationFromManifest(manifest)).toBeUndefined()
  }
})

test("TypeScript returns the shared artifact-generation verdict for every case", async () => {
  const table = JSON.parse(
    await Bun.file(
      new URL("../../../../packages/protocol/src/build-identity-cases.json", import.meta.url),
    ).text(),
  ) as {
    artifactGenerationCases: Array<{
      value: string
      accepted: boolean
    }>
  }
  expect(table.artifactGenerationCases.some((entry) => entry.accepted)).toBe(
    true,
  )
  expect(table.artifactGenerationCases.some((entry) => !entry.accepted)).toBe(
    true,
  )
  for (const { value, accepted } of table.artifactGenerationCases) {
    expect(decodeArtifactGeneration(value) !== undefined).toBe(accepted)
  }
})

test("the Linux artifact descriptor round-trips exact byte-derived facts", () => {
  const runtime = new TextEncoder().encode("runtime\n".repeat(128))
  const runtimeArchive = Bun.gzipSync(runtime)
  const daemonBundle = new TextEncoder().encode("export default 'daemon'\n")
  const sha256 = (bytes: Uint8Array): string =>
    createHash("sha256").update(bytes).digest("hex")

  const descriptor = describeLinuxArtifact({
    runtimeArchive,
    runtime,
    daemonBundle,
  })
  const encoded = encodeLinuxArtifactDescriptor(descriptor)

  expect(decodeLinuxArtifactDescriptor(encoded)).toEqual({
    version: 1 as const,
    runtimeArchive: {
      sha256: sha256(runtimeArchive),
      bytes: runtimeArchive.byteLength,
    },
    runtime: { sha256: sha256(runtime), bytes: runtime.byteLength },
    daemonBundle: {
      sha256: sha256(daemonBundle),
      bytes: daemonBundle.byteLength,
    },
  })
  expect(encoded.byteLength).toBeLessThanOrEqual(1024)
})

test("a phone-only bundle is separately hashed and decoded without changing the full daemon generation", () => {
  const runtime = new TextEncoder().encode("runtime\n".repeat(128))
  const runtimeArchive = Bun.gzipSync(runtime)
  const daemonBundle = new TextEncoder().encode("full daemon with hosting")
  const phoneProbeBundle = new TextEncoder().encode("phone-only entry, no hosting")
  const descriptor = describeLinuxArtifact({ runtimeArchive, runtime, daemonBundle, phoneProbeBundle } as Parameters<typeof describeLinuxArtifact>[0])
  expect(decodeLinuxArtifactDescriptor(encodeLinuxArtifactDescriptor(descriptor))).toHaveProperty("phoneProbeBundle", {
    sha256: createHash("sha256").update(phoneProbeBundle).digest("hex"), bytes: phoneProbeBundle.byteLength,
  })
  expect(deriveArtifactGeneration(descriptor.runtime.sha256, descriptor.daemonBundle.sha256)).toBe(
    deriveArtifactGeneration(createHash("sha256").update(runtime).digest("hex"), createHash("sha256").update(daemonBundle).digest("hex")),
  )
  expect(decodeLinuxArtifactDescriptor(new TextEncoder().encode(JSON.stringify({
    ...descriptor, phoneProbeBundle: { ...descriptor.phoneProbeBundle, sha256: "bad" },
  }) + "\n"))).toBeUndefined()
})

test("descriptor decoding accepts only its exact versioned bounded shape", () => {
  const digest = "c".repeat(64)
  const valid = {
    version: 1 as const,
    runtimeArchive: { sha256: digest, bytes: 64 * 1024 * 1024 },
    runtime: { sha256: digest, bytes: 256 * 1024 * 1024 },
    daemonBundle: { sha256: digest, bytes: 8 * 1024 * 1024 },
  }
  const bytes = (value: unknown, padding = "") =>
    new TextEncoder().encode(`${JSON.stringify(value)}${padding}\n`)

  expect(decodeLinuxArtifactDescriptor(bytes(valid))).toEqual(valid)
  for (const invalid of [
    { ...valid, version: 2 },
    { ...valid, extra: true },
    { ...valid, runtime: { ...valid.runtime, extra: true } },
    {
      ...valid,
      runtimeArchive: { ...valid.runtimeArchive, sha256: "C".repeat(64) },
    },
    {
      ...valid,
      runtimeArchive: {
        ...valid.runtimeArchive,
        bytes: 64 * 1024 * 1024 + 1,
      },
    },
    {
      ...valid,
      runtime: { ...valid.runtime, bytes: 256 * 1024 * 1024 + 1 },
    },
    {
      ...valid,
      daemonBundle: {
        ...valid.daemonBundle,
        bytes: LINUX_DAEMON_BUNDLE_MAX_BYTES + 1,
      },
    },
    { ...valid, runtime: { ...valid.runtime, bytes: 0 } },
    {
      ...valid,
      runtime: { ...valid.runtime, bytes: Number.MAX_SAFE_INTEGER + 1 },
    },
  ]) {
    expect(decodeLinuxArtifactDescriptor(bytes(invalid))).toBeUndefined()
  }
  expect(
    decodeLinuxArtifactDescriptor(bytes(valid, " ".repeat(1024))),
  ).toBeUndefined()
  expect(
    decodeLinuxArtifactDescriptor(new Uint8Array([0xff])),
  ).toBeUndefined()
})

import { expect, test } from "bun:test"
import { createHash } from "node:crypto"

import { decodeLinuxArtifactDescriptor, LINUX_DAEMON_BUNDLE_MAX_BYTES } from "../../apps/daemon/src/machines/artifact-generation"

import {
  assertLinuxArtifactSizes,
  buildLinuxArtifactDescriptor,
  compressLinuxRuntime,
  sidecarArtifacts,
} from "./sidecar-artifacts"

test("a macOS build carries its native daemon plus a split linux runtime and daemon bundle", () => {
  expect(
    sidecarArtifacts(
      "/checkout/tend",
      "aarch64-apple-darwin",
      "darwin",
      "arm64",
    ),
  ).toEqual({
    nativeDaemon: {
      compileTarget: "bun-darwin-arm64",
      outfile:
        "/checkout/tend/native/tend-shell/binaries/tend-daemon-aarch64-apple-darwin",
    },
    nativeCli: {
      compileTarget: "bun-darwin-arm64",
      outfile: "/checkout/tend/native/tend-shell/binaries/tend-aarch64-apple-darwin",
    },
    linuxRuntime: {
      compileTarget: "bun-linux-x64-baseline",
      archiveOutfile:
        "/checkout/tend/native/tend-shell/binaries/tend-bun-linux-x64.gz",
    },
    linuxDaemonBundle: {
      outfile:
        "/checkout/tend/native/tend-shell/binaries/tend-daemon-linux-x64.mjs",
    },
    linuxPhoneProbeBundle: {
      outfile:
        "/checkout/tend/native/tend-shell/binaries/tend-phone-probe-linux-x64.mjs",
    },
    linuxArtifactDescriptor: {
      outfile:
        "/checkout/tend/native/tend-shell/binaries/tend-linux-x64.artifact.json",
    },
  })
})

test("Linux desktop carries native x64 sidecars", () => {
  const artifacts = sidecarArtifacts("/checkout/tend", "x86_64-unknown-linux-gnu", "linux", "x64")
  expect(artifacts.nativeDaemon.compileTarget).toBe("bun-linux-x64-baseline")
  expect(artifacts.nativeCli.outfile).toEndWith("tend-x86_64-unknown-linux-gnu")
})

test("Linux ARM64 uses native ARM64 sidecars while carrying the unchanged SSH runtime", () => {
  const artifacts = sidecarArtifacts(
    "/checkout/tend",
    "aarch64-unknown-linux-gnu",
    "linux",
    "arm64",
  )
  expect(artifacts.nativeDaemon.compileTarget).toBe("bun-linux-arm64")
  expect(artifacts.nativeCli.compileTarget).toBe("bun-linux-arm64")
  expect(artifacts.nativeDaemon.outfile).toEndWith("tend-daemon-aarch64-unknown-linux-gnu")
  expect(artifacts.linuxRuntime.compileTarget).toBe("bun-linux-x64-baseline")
  expect(artifacts.linuxRuntime.archiveOutfile).toEndWith("tend-bun-linux-x64.gz")
})

test("the carried linux runtime is deterministic gzip and materially smaller than its executable", () => {
  const executable = new TextEncoder().encode("bun-runtime\n".repeat(64 * 1024))

  const first = compressLinuxRuntime(executable)
  const second = compressLinuxRuntime(executable)

  expect(first).toEqual(second)
  expect(Bun.gunzipSync(first)).toEqual(executable)
  expect(first.byteLength).toBeLessThan(executable.byteLength / 2)
})

test("descriptor emission proves the archive, runtime, and daemon bundle correspond byte-for-byte", () => {
  const runtime = new TextEncoder().encode("bun-runtime\n".repeat(64 * 1024))
  const runtimeArchive = compressLinuxRuntime(runtime)
  const daemonBundle = new TextEncoder().encode("export default 'daemon'\n")
  const digest = (bytes: Uint8Array): string =>
    createHash("sha256").update(bytes).digest("hex")

  const descriptor = decodeLinuxArtifactDescriptor(
    buildLinuxArtifactDescriptor({ runtimeArchive, runtime, daemonBundle }),
  )

  expect(descriptor).toEqual({
    version: 1,
    runtimeArchive: {
      sha256: digest(runtimeArchive),
      bytes: runtimeArchive.byteLength,
    },
    runtime: { sha256: digest(runtime), bytes: runtime.byteLength },
    daemonBundle: {
      sha256: digest(daemonBundle),
      bytes: daemonBundle.byteLength,
    },
  })
  expect(Bun.gunzipSync(runtimeArchive)).toEqual(runtime)
  expect(() =>
    buildLinuxArtifactDescriptor({
      runtimeArchive: compressLinuxRuntime(new Uint8Array([1])),
      runtime,
      daemonBundle,
    }),
  ).toThrow("does not contain the built runtime")
})

test("the Linux builder carries a distinct phone-only bundle fact and keeps its bytes bounded", () => {
  const runtime = new TextEncoder().encode("runtime\n".repeat(64 * 1024))
  const runtimeArchive = compressLinuxRuntime(runtime)
  const daemonBundle = new TextEncoder().encode("full daemon")
  const phoneProbeBundle = new TextEncoder().encode("phone-only, no hosting")
  const decoded = decodeLinuxArtifactDescriptor(buildLinuxArtifactDescriptor({ runtimeArchive, runtime, daemonBundle, phoneProbeBundle } as Parameters<typeof buildLinuxArtifactDescriptor>[0]))
  expect(decoded?.phoneProbeBundle).toEqual({
    sha256: createHash("sha256").update(phoneProbeBundle).digest("hex"), bytes: phoneProbeBundle.byteLength,
  })
  expect(() => buildLinuxArtifactDescriptor({ runtimeArchive, runtime, daemonBundle,
    phoneProbeBundle: new Uint8Array(8 * 1024 * 1024 + 1),
  } as Parameters<typeof buildLinuxArtifactDescriptor>[0])).toThrow(/phone-only/)
})

test("the build refuses an oversized daemon bundle or ineffective runtime compression", () => {
  expect(() =>
    assertLinuxArtifactSizes({
      runtimeBytes: 128 * 1024 * 1024,
      runtimeArchiveBytes: 64 * 1024 * 1024 + 1,
      daemonBundleBytes: 128 * 1024,
    }),
  ).toThrow("runtime archive exceeds")
  expect(() =>
    assertLinuxArtifactSizes({
      runtimeBytes: 256 * 1024 * 1024 + 1,
      runtimeArchiveBytes: 1,
      daemonBundleBytes: 128 * 1024,
    }),
  ).toThrow("runtime exceeds")
  expect(() =>
    assertLinuxArtifactSizes({
      runtimeBytes: 100,
      runtimeArchiveBytes: 79,
      daemonBundleBytes: 128 * 1024,
    }),
  ).toThrow("runtime archive")
  expect(() =>
    assertLinuxArtifactSizes({
      runtimeBytes: 100,
      runtimeArchiveBytes: 50,
      daemonBundleBytes: LINUX_DAEMON_BUNDLE_MAX_BYTES + 1,
    }),
  ).toThrow("daemon bundle")
  expect(() =>
    assertLinuxArtifactSizes({
      runtimeBytes: 100,
      runtimeArchiveBytes: 50,
      daemonBundleBytes: 1536 * 1024,
    }),
  ).not.toThrow()
})

test("Tauri carries the split Linux artifacts and their descriptor, never a monolithic daemon", async () => {
  const config = await Bun.file(
    new URL("../../native/tend-shell/tauri.conf.json", import.meta.url),
  ).json()
  expect(config.bundle.resources).toEqual({
    "binaries/tend-bun-linux-x64.gz": "tend-bun-linux-x64.gz",
    "binaries/tend-daemon-linux-x64.mjs": "tend-daemon-linux-x64.mjs",
    "binaries/tend-phone-probe-linux-x64.mjs": "tend-phone-probe-linux-x64.mjs",
    "binaries/tend-linux-x64.artifact.json":
      "tend-linux-x64.artifact.json",
    "binaries/tend-station-sources/": "tend-station-sources",
  })
  expect(JSON.stringify(config.bundle.resources)).not.toContain(
    '"binaries/tend-daemon-linux-x64"',
  )
})

test("every generated sidecar artifact stays out of source control", async () => {
  const generated = [
    "native/tend-shell/binaries/tend-daemon-aarch64-apple-darwin",
    "native/tend-shell/binaries/tend-bun-linux-x64.gz",
    "native/tend-shell/binaries/tend-daemon-linux-x64.mjs",
    "native/tend-shell/binaries/tend-phone-probe-linux-x64.mjs",
    "native/tend-shell/binaries/tend-linux-x64.artifact.json",
    "native/tend-shell/binaries/tend-station-sources/manifest.json",
  ]
  for (const path of generated) {
    const check = Bun.spawnSync(["git", "check-ignore", "--quiet", path], {
      cwd: new URL("../..", import.meta.url).pathname,
    })
    expect(check.exitCode).toBe(0)
  }
})

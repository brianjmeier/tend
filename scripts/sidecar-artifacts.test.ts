import { expect, test } from "bun:test"

import {
  assertLinuxArtifactSizes,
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
        "/checkout/tend/src-tauri/binaries/tend-daemon-aarch64-apple-darwin",
    },
    linuxRuntime: {
      compileTarget: "bun-linux-x64-baseline",
      archiveOutfile:
        "/checkout/tend/src-tauri/binaries/tend-bun-linux-x64.gz",
    },
    linuxDaemonBundle: {
      outfile:
        "/checkout/tend/src-tauri/binaries/tend-daemon-linux-x64.mjs",
    },
  })
})

test("an unsupported shell build cannot silently emit the wrong native daemon", () => {
  expect(() =>
    sidecarArtifacts(
      "/checkout/tend",
      "x86_64-unknown-linux-gnu",
      "linux",
      "x64",
    ),
  ).toThrow("Tend currently builds its shell sidecar only on macOS.")
})

test("the carried linux runtime is deterministic gzip and materially smaller than its executable", () => {
  const executable = new TextEncoder().encode("bun-runtime\n".repeat(64 * 1024))

  const first = compressLinuxRuntime(executable)
  const second = compressLinuxRuntime(executable)

  expect(first).toEqual(second)
  expect(Bun.gunzipSync(first)).toEqual(executable)
  expect(first.byteLength).toBeLessThan(executable.byteLength / 2)
})

test("the build refuses an oversized daemon bundle or ineffective runtime compression", () => {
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
      daemonBundleBytes: 1024 * 1024 + 1,
    }),
  ).toThrow("daemon bundle")
  expect(() =>
    assertLinuxArtifactSizes({
      runtimeBytes: 100,
      runtimeArchiveBytes: 50,
      daemonBundleBytes: 128 * 1024,
    }),
  ).not.toThrow()
})

test("Tauri carries the compressed linux runtime and daemon bundle, never a monolithic linux daemon", async () => {
  const config = await Bun.file(
    new URL("../src-tauri/tauri.conf.json", import.meta.url),
  ).json()
  expect(config.bundle.resources).toEqual({
    "binaries/tend-bun-linux-x64.gz": "tend-bun-linux-x64.gz",
    "binaries/tend-daemon-linux-x64.mjs": "tend-daemon-linux-x64.mjs",
  })
  expect(JSON.stringify(config.bundle.resources)).not.toContain(
    '"binaries/tend-daemon-linux-x64"',
  )
})

test("every generated sidecar artifact stays out of source control", async () => {
  const generated = [
    "src-tauri/binaries/tend-daemon-aarch64-apple-darwin",
    "src-tauri/binaries/tend-bun-linux-x64.gz",
    "src-tauri/binaries/tend-daemon-linux-x64.mjs",
  ]
  for (const path of generated) {
    const check = Bun.spawnSync(["git", "check-ignore", "--quiet", path], {
      cwd: new URL("..", import.meta.url).pathname,
    })
    expect(check.exitCode).toBe(0)
  }
})

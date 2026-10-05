import { expect, test } from "bun:test"
import { createHash } from "node:crypto"

import { preparePersistentServiceCandidate } from "./persistent-service-candidate"
import { createRemoteDaemonPlan } from "./remote-daemon-plan"
import { createRemoteUserServicePlan, remoteUserServiceUnitIdentity } from "./remote-user-service"

const legacy = createRemoteDaemonPlan({ remoteUid: "1000", machineId: "brian@devbox" })
const service = createRemoteUserServicePlan({ remoteUid: "1000", remoteHome: "/home/brian", machineId: "brian@devbox" })
const installedUnit = remoteUserServiceUnitIdentity(service)
const unitAnswer = `${installedUnit.digest} ${installedUnit.bytes}\n`
const descriptor = {
  version: 1 as const,
  runtimeArchive: { sha256: "c".repeat(64), bytes: 30 },
  runtime: { sha256: "a".repeat(64), bytes: 10 },
  daemonBundle: { sha256: "b".repeat(64), bytes: 20 },
}

test("the inert persistent candidate is staged before manager enable and prerequisite proof", async () => {
  const calls: string[] = []
  await preparePersistentServiceCandidate({
    source: legacy, service, ownerUid: "1000", descriptor,
    token: () => "f".repeat(32),
    runRemote: async (argv, options) => {
      calls.push(`${argv[3] ?? argv[0]}${options?.stdin === undefined ? "" : ":stdin"}`)
      return { exitCode: 0, stdout: argv === service.preflight.linger ? "yes\n" : argv === service.preflight.unit ? unitAnswer : "", stderr: "" }
    },
  })
  expect(calls.slice(0, 3)).toEqual([
    "tend-maintenance-prepare-persistent-root",
    "tend-maintenance-publish-active",
    "tend-user-service-install:stdin",
  ])
  expect(calls.length).toBeGreaterThan(5)
})

test("a refused inert candidate step does not enable the service", async () => {
  const calls: string[] = []
  await expect(preparePersistentServiceCandidate({
    source: legacy, service, ownerUid: "1000", descriptor,
    token: () => "f".repeat(32),
    runRemote: async (argv) => {
      calls.push(argv[3] ?? argv[0]!)
      return { exitCode: calls.length === 2 ? 1 : 0, stdout: "", stderr: "refused" }
    },
  })).rejects.toThrow("refused")
  expect(calls).toHaveLength(2)
})

test("a descriptor-bound phone-only bundle is published privately before the persistent service is enabled", async () => {
  const source = new TextEncoder().encode("// distinct phone-only probe\n")
  const probe = { sha256: createHash("sha256").update(source).digest("hex"), bytes: source.byteLength }
  const calls: Array<{ argv: readonly string[]; stdin?: string }> = []
  await preparePersistentServiceCandidate({
    source: legacy, service, ownerUid: "1000", descriptor: { ...descriptor, phoneProbeBundle: probe },
    phoneProbeBundle: source, token: () => "f".repeat(32),
    runRemote: async (argv, options) => {
      calls.push({ argv, ...(options?.stdin === undefined ? {} : { stdin: options.stdin }) })
      return { exitCode: 0, stdout: argv === service.preflight.linger ? "yes\n" : argv === service.preflight.unit ? unitAnswer : "", stderr: "" }
    },
  })
  expect(calls[2]?.argv[3]).toBe("tend-maintenance-publish-private")
  expect(calls[2]?.argv).toContain(`${service.daemon.active.directory}/phone-probe.mjs`)
  expect(calls[2]?.argv).toContain(probe.sha256)
  expect(calls[2]?.stdin).toBe(new TextDecoder().decode(source))
  expect(calls[3]?.argv[3]).toBe("tend-user-service-install")
})

test("a missing or mismatched phone-only bundle refuses before any remote publication", async () => {
  const source = new TextEncoder().encode("// phone-only\n")
  const descriptorWithProbe = { ...descriptor, phoneProbeBundle: { sha256: createHash("sha256").update(source).digest("hex"), bytes: source.byteLength } }
  for (const phoneProbeBundle of [undefined, new TextEncoder().encode("different\n")]) {
    let calls = 0
    await expect(preparePersistentServiceCandidate({
      source: legacy, service, ownerUid: "1000", descriptor: descriptorWithProbe,
      ...(phoneProbeBundle === undefined ? {} : { phoneProbeBundle }), token: () => "f".repeat(32),
      runRemote: async () => { calls++; return { exitCode: 0, stdout: "", stderr: "" } },
    })).rejects.toThrow(/phone-only probe/)
    expect(calls).toBe(0)
  }
})

test("a probe bundle whose UTF-8 decoding would change signed bytes refuses before publication", async () => {
  const source = new Uint8Array([0xef, 0xbb, 0xbf, ...new TextEncoder().encode("// probe\n")])
  const descriptorWithProbe = { ...descriptor, phoneProbeBundle: {
    sha256: createHash("sha256").update(source).digest("hex"), bytes: source.byteLength,
  } }
  let calls = 0
  await expect(preparePersistentServiceCandidate({
    source: legacy, service, ownerUid: "1000", descriptor: descriptorWithProbe,
    phoneProbeBundle: source, token: () => "f".repeat(32),
    runRemote: async () => { calls++; return { exitCode: 0, stdout: "", stderr: "" } },
  })).rejects.toThrow(/phone-only probe/)
  expect(calls).toBe(0)
})

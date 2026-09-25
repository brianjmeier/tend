import { describe, expect, test } from "bun:test"

import {
  decodePersistentActiveCustody,
  observePersistentActiveCustody,
  persistentStartIntentLine,
} from "./persistent-active-custody"
import { deriveArtifactGeneration } from "./artifact-generation"
import { createRemoteDaemonPlan } from "./remote-daemon-plan"

const root = "/home/brian/.local/share/dev.michiadas.tend"
const active = {
  runtimeDigest: "a".repeat(64),
  runtimeBytes: 123,
  bundleDigest: "b".repeat(64),
  bundleBytes: 456,
}
const previous = {
  runtimeDigest: "c".repeat(64),
  runtimeBytes: 789,
  bundleDigest: "d".repeat(64),
  bundleBytes: 987,
}
const intent = persistentStartIntentLine({
  buildId: "0.1.8",
  generation: deriveArtifactGeneration(active.runtimeDigest, active.bundleDigest),
  candidateIdentity: active,
  previous: {
    path: `${root}/active.previous-0123456789abcdef`,
    identity: previous,
  },
})
const wire = (withPrevious: boolean, startIntent = false): string =>
  `persistent-active-custody-v1\n` +
  `active-runtime ${active.runtimeDigest} ${active.runtimeBytes}\n` +
  `active-daemon ${active.bundleDigest} ${active.bundleBytes}\n` +
  `start-intent ${startIntent ? intent : "none"}\n` +
  (withPrevious
    ? `previous active.previous-0123456789abcdef\n` +
      `previous-runtime ${previous.runtimeDigest} ${previous.runtimeBytes}\n` +
      `previous-daemon ${previous.bundleDigest} ${previous.bundleBytes}\n`
    : `previous none\n`)

describe("persistent active custody", () => {
  test("decodes clean and sole-predecessor recovery states", () => {
    expect(decodePersistentActiveCustody(root, { exitCode: 0, stdout: wire(false) })).toEqual({
      activeIdentity: active,
    })
    expect(decodePersistentActiveCustody(root, { exitCode: 0, stdout: wire(true) })).toEqual({
      activeIdentity: active,
      previous: {
        path: `${root}/active.previous-0123456789abcdef`,
        identity: previous,
      },
    })
  })

  test("decodes a durable candidate start intent with predecessor custody", () => {
    expect(decodePersistentActiveCustody(root, { exitCode: 0, stdout: wire(true, true) })).toMatchObject({
      activeIdentity: active,
      startIntent: expect.objectContaining({
        buildId: "0.1.8",
        candidateIdentity: active,
        previous: { path: `${root}/active.previous-0123456789abcdef`, identity: previous },
      }),
      previous: { identity: previous },
    })
    expect(decodePersistentActiveCustody(root, { exitCode: 0, stdout: wire(false, true) })).toEqual({
      activeIdentity: active,
      startIntent: expect.objectContaining({ line: intent }),
    })
  })

  test.each([
    ["failed command", { exitCode: 1, stdout: wire(false) }],
    ["multiple predecessors", { exitCode: 0, stdout: `${wire(true)}previous active.previous-fedcba9876543210\n` }],
    ["path injection", { exitCode: 0, stdout: wire(true).replace("0123456789abcdef", "../../foreign") }],
    ["start intent source mismatch", { exitCode: 0, stdout: wire(true, true).replace(previous.runtimeDigest, "e".repeat(64)) }],
    ["start intent candidate mismatch", { exitCode: 0, stdout: wire(true, true).replace(active.bundleDigest, "f".repeat(64)) }],
  ] as const)("refuses %s", (_label, result) => {
    expect(decodePersistentActiveCustody(root, result)).toBeUndefined()
  })

  test("observation binds the exact daemon root and owner", async () => {
    const plan = createRemoteDaemonPlan({
      remoteUid: "1000",
      remoteHome: "/home/brian",
      machineId: "brian@dev.internal",
    })
    const calls: Array<readonly string[]> = []
    await expect(
      observePersistentActiveCustody(plan, "1000", async (argv) => {
        calls.push(argv)
        return { exitCode: 0, stdout: wire(true), stderr: "" }
      }),
    ).resolves.toMatchObject({ activeIdentity: active, previous: { identity: previous } })
    expect(calls).toHaveLength(1)
    expect(calls[0]).toEqual([
      "/bin/sh",
      "-c",
      expect.any(String),
      "tend-persistent-active-custody",
      plan.root,
      "1000",
    ])
  })
})

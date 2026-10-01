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
  unit: { kind: "unchanged" },
})
const unitMove = { kind: "moving", fromDigest: "1".repeat(64), toDigest: "2".repeat(64) } as const
const movingIntent = persistentStartIntentLine({
  buildId: "0.0.1-alpha.60+0123456789ab",
  generation: deriveArtifactGeneration(active.runtimeDigest, active.bundleDigest),
  candidateIdentity: { ...active, runtimeBytes: 268_435_456 },
  previous: {
    path: `${root}/active.previous-0123456789abcdef`,
    identity: { ...previous, runtimeBytes: 268_435_456 },
  },
  unit: unitMove,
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

  test("a v1 intent moved no unit; a v2 intent names the unit it moves from and to", () => {
    expect(intent.startsWith("v1 ")).toBe(true)
    expect(decodePersistentActiveCustody(root, { exitCode: 0, stdout: wire(false, true) })?.startIntent?.unit)
      .toEqual({ kind: "unchanged" })
    expect(movingIntent.startsWith("v2 ")).toBe(true)
    expect(movingIntent.endsWith(` ${"1".repeat(64)} ${"2".repeat(64)}`)).toBe(true)
    const moving = wire(false, true)
      .replace(intent, movingIntent)
      .replace(`active-runtime ${active.runtimeDigest} ${active.runtimeBytes}`, `active-runtime ${active.runtimeDigest} 268435456`)
    expect(decodePersistentActiveCustody(root, { exitCode: 0, stdout: moving })?.startIntent).toMatchObject({
      buildId: "0.0.1-alpha.60+0123456789ab",
      unit: unitMove,
      line: movingIntent,
    })
  })

  test("the longest v2 intent fits the intent file's bound", () => {
    const longest = persistentStartIntentLine({
      buildId: "a".repeat(64),
      generation: deriveArtifactGeneration(active.runtimeDigest, active.bundleDigest),
      candidateIdentity: { ...active, runtimeBytes: 268_435_456, bundleBytes: 9_999_999 },
      previous: {
        path: `${root}/active.previous-0123456789abcdef`,
        identity: { ...previous, runtimeBytes: 268_435_456, bundleBytes: 9_999_999 },
      },
      unit: unitMove,
    })
    expect(Buffer.byteLength(`${longest}\n`)).toBeLessThanOrEqual(1024)
  })

  test.each([
    ["failed command", { exitCode: 1, stdout: wire(false) }],
    ["multiple predecessors", { exitCode: 0, stdout: `${wire(true)}previous active.previous-fedcba9876543210\n` }],
    ["path injection", { exitCode: 0, stdout: wire(true).replace("0123456789abcdef", "../../foreign") }],
    ["start intent source mismatch", { exitCode: 0, stdout: wire(true, true).replace(previous.runtimeDigest, "e".repeat(64)) }],
    ["start intent candidate mismatch", { exitCode: 0, stdout: wire(true, true).replace(active.bundleDigest, "f".repeat(64)) }],
    ["a v1 intent carrying unit digests", { exitCode: 0, stdout: wire(true, true).replace(intent, `${intent} ${"1".repeat(64)} ${"2".repeat(64)}`) }],
    ["a v2 intent without unit digests", { exitCode: 0, stdout: wire(true, true).replace(intent, intent.replace(/^v1 /, "v2 ")) }],
    ["a v2 intent that moves a unit onto itself", { exitCode: 0, stdout: wire(true, true).replace(intent, `${intent.replace(/^v1 /, "v2 ")} ${"1".repeat(64)} ${"1".repeat(64)}`) }],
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

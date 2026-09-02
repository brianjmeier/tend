import { describe, expect, test } from "bun:test"

import {
  decodePersistentActiveCustody,
  observePersistentActiveCustody,
} from "./persistent-active-custody"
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
const wire = (withPrevious: boolean): string =>
  `persistent-active-custody-v1\n` +
  `active-runtime ${active.runtimeDigest} ${active.runtimeBytes}\n` +
  `active-daemon ${active.bundleDigest} ${active.bundleBytes}\n` +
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

  test.each([
    ["failed command", { exitCode: 1, stdout: wire(false) }],
    ["multiple predecessors", { exitCode: 0, stdout: `${wire(true)}previous active.previous-fedcba9876543210\n` }],
    ["path injection", { exitCode: 0, stdout: wire(true).replace("0123456789abcdef", "../../foreign") }],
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

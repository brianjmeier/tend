import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import {
  chmod,
  link,
  mkdir,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises"
import { join } from "node:path"

import {
  legacyFenceForwardCompletionCommand,
  legacyFenceObservationCommand,
  legacyGateSealCommand,
  PROVISION_GATE_SEAL_V1,
  PROVISION_LOCK_SEAL_V1,
  RECONSTRUCT_RETIRED_LEGACY_PROVISION_FENCE,
} from "./provision-gate-seal"
import {
  type ProvisionLockIdentity,
  wrapProvisionLockCommands,
} from "./provision-lock-command"
import { HOLD_TRANSACTION_LOCK } from "./provision-lock-holder"
import { runTransactionCommand } from "./provision-lock-runner"
import { type ProvisionLockLease, withProvisionLockLease } from "./provision-lock-lease"
import { runCutoverTransactionCommand } from "./provision-transition-runner"
import { releaseLegacyHolder, sealLegacyGate } from "./legacy-fence-custody"
import { createSshProcessRetirer } from "./machine-ssh"
import {
  expectRetiredFence,
  expectedUid,
  type Holder,
  type LegacyFence,
  legacyFence,
  outcome,
  releaseHolder,
  retireByHand,
  startHolder,
} from "./test-support/provision-fence"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()


type CutoverFixture = Readonly<{
  directory: string
  legacy: LegacyFence
  persistent: ProvisionLockIdentity
  legacyHolder: Holder
  persistentHolder: Holder
}>

const cutoverFixture = async (): Promise<CutoverFixture> => {
  const directory = await temporary.create("tend-cutover-runner-")
  const legacy = legacyFence(join(directory, "legacy"), "1".repeat(32))
  const persistentRoot = join(directory, "persistent")
  const persistent = {
    root: persistentRoot,
    lockPath: join(persistentRoot, "provision.lock"),
    gatePath: join(persistentRoot, "provision.gate"),
    uid: expectedUid,
    token: "2".repeat(32),
  }
  await Promise.all([
    mkdir(legacy.root, { mode: 0o700 }),
    mkdir(persistent.root, { mode: 0o700 }),
  ])
  await Promise.all([
    writeFile(legacy.gate, "", { mode: 0o600 }),
    writeFile(persistent.gatePath, "", { mode: 0o600 }),
  ])
  const [legacyHolder, persistentHolder] = await Promise.all([
    startHolder(legacy),
    startHolder({
      root: persistent.root,
      lock: persistent.lockPath,
      gate: persistent.gatePath,
      token: persistent.token,
      uid: persistent.uid,
    }),
  ])
  return { directory, legacy, persistent, legacyHolder, persistentHolder }
}

const disposeFixture = async (fixture: CutoverFixture): Promise<void> => {
  fixture.persistentHolder.kill()
  fixture.legacyHolder.kill()
  await Promise.allSettled([fixture.persistentHolder.exited, fixture.legacyHolder.exited])
  await rm(fixture.directory, { recursive: true, force: true })
}

const legacyIdentity = (fixture: CutoverFixture): ProvisionLockIdentity => ({
  root: fixture.legacy.root,
  lockPath: fixture.legacy.lock,
  gatePath: fixture.legacy.gate,
  uid: fixture.legacy.uid,
  token: fixture.legacy.token,
})

const admit = (
  fixture: CutoverFixture,
  runnerScript: typeof runTransactionCommand,
  argv: readonly string[],
  options?: Parameters<typeof Bun.spawnSync>[1],
): ReturnType<typeof Bun.spawnSync> =>
  Bun.spawnSync([
    ...wrapProvisionLockCommands({
      locks: [legacyIdentity(fixture), fixture.persistent],
      holderScript: HOLD_TRANSACTION_LOCK,
      runnerScript,
      argv,
    }),
  ], options)

const payload = (path: string): readonly string[] => [
  "sh",
  "-c",
  ': > "$1"',
  "tend-test-cutover-payload",
  path,
]

const executeLocal = async (
  argv: readonly string[],
  options?: { readonly signal?: AbortSignal },
) => {
  const child = Bun.spawn([...argv], { stdout: "pipe", stderr: "pipe" })
  const abort = () => child.kill()
  options?.signal?.addEventListener("abort", abort, { once: true })
  try {
    const [exitCode, stdout, stderr] = await Promise.all([
      child.exited,
      new Response(child.stdout).text(),
      new Response(child.stderr).text(),
    ])
    return { exitCode, stdout, stderr }
  } finally {
    options?.signal?.removeEventListener("abort", abort)
  }
}

test.skipIf(process.platform !== "linux")(
  "one real dual lease seals the legacy gate through the cutover runner, and the old runner is refused behind it",
  async () => {
    const fixture = await cutoverFixture()
    const oldPayload = join(fixture.directory, "old-payload")
    const originalGate = (await stat(fixture.legacy.gate)).ino

    try {
      await withProvisionLockLease({
        targets: [
          {
            identity: legacyIdentity(fixture),
            acquire: async () => ({
              exited: fixture.legacyHolder.exited,
              release: async () => {
                expect(await Bun.file(fixture.persistent.lockPath).exists()).toBe(false)
                expect(await releaseHolder(fixture.legacyHolder)).toBe(0)
              },
            }),
          },
          {
            identity: fixture.persistent,
            acquire: async () => ({
              exited: fixture.persistentHolder.exited,
              release: async () => {
                expect(await releaseHolder(fixture.persistentHolder)).toBe(0)
                expect(await Bun.file(fixture.legacy.candidate).exists()).toBe(true)
              },
            }),
          },
        ],
        execute: executeLocal,
        holderScript: HOLD_TRANSACTION_LOCK,
        runnerScript: runCutoverTransactionCommand,
        lostError: () => new Error("cutover holder lost"),
        operation: async (lease) => {
          const sealed = await lease.runRemote(legacyGateSealCommand(legacyIdentity(fixture), fixture.persistent.gatePath))
          expect(sealed).toEqual({ exitCode: 0, stdout: "sealed-v1\n", stderr: "" })
          await expectRetiredFence(fixture.legacy, fixture.legacyHolder, originalGate)

          const oldClient = admit(fixture, runTransactionCommand, payload(oldPayload))
          expect(oldClient.exitCode).not.toBe(0)
          expect(await Bun.file(oldPayload).exists()).toBe(false)
        },
      })

      expect((await readdir(fixture.legacy.root)).sort()).toEqual([
        "provision.gate",
        `provision.gate.unsealed-${fixture.legacy.token}`,
        "provision.lock",
      ])
      expect((await readdir(fixture.persistent.root)).sort()).toEqual(["provision.gate"])
      expect(await Bun.file(fixture.persistent.gatePath).text()).toBe("")
    } finally {
      await disposeFixture(fixture)
    }
  },
)

describe.skipIf(process.platform !== "linux")("the managed cutover's sealed lease", () => {
  const reconstruct = (fence: LegacyFence) => Bun.spawnSync([
    "sh", "-c", RECONSTRUCT_RETIRED_LEGACY_PROVISION_FENCE, "tend-user-service-retired-fence",
    fence.root, fence.lock, fence.gate, fence.uid,
  ])
  const releasedUnsealed: Holder[] = []
  const sealedLease = (fixture: CutoverFixture, work: (lease: ProvisionLockLease) => Promise<void>) =>
    withProvisionLockLease({
      targets: [
        {
          identity: legacyIdentity(fixture),
          acquire: async () => ({
            exited: fixture.legacyHolder.exited,
            release: () => releaseLegacyHolder({
              fence: legacyIdentity(fixture),
              execute: executeLocal,
              releaseUnsealed: async () => {
                releasedUnsealed.push(fixture.legacyHolder)
                expect(await releaseHolder(fixture.legacyHolder)).toBe(0)
              },
              stopHolder: () => createSshProcessRetirer()({
                exited: fixture.legacyHolder.exited,
                releaseStdin: () => { fixture.legacyHolder.stdin.end() },
                kill: signal => fixture.legacyHolder.kill(signal),
              }),
              sleep: Bun.sleep,
              cleanupPolls: 50,
              cleanupIntervalMs: 20,
              refused: detail => detail,
            }),
          }),
        },
        {
          identity: fixture.persistent,
          acquire: async () => ({
            exited: fixture.persistentHolder.exited,
            release: async () => { expect(await releaseHolder(fixture.persistentHolder)).toBe(0) },
          }),
        },
      ],
      execute: executeLocal,
      holderScript: HOLD_TRANSACTION_LOCK,
      runnerScript: runCutoverTransactionCommand,
      lostError: () => new Error("cutover holder lost"),
      operation: async (lease) => {
        await sealLegacyGate({
          fence: legacyIdentity(fixture),
          persistentGatePath: fixture.persistent.gatePath,
          sealThroughLease: argv => lease.runRemote(argv),
          execute: executeLocal,
          isCancellation: () => false,
          refused: detail => detail,
        })
        await work(lease)
      },
    })
  const expectCleanPair = async (fence: LegacyFence) => {
    expect((await readdir(fence.root)).sort()).toEqual(["provision.gate", "provision.lock"])
    expect(await Bun.file(fence.gate).text()).toBe(PROVISION_GATE_SEAL_V1)
    expect(await Bun.file(fence.lock).text()).toBe(PROVISION_LOCK_SEAL_V1)
  }

  test("the retired fence refuses a fresh transient's empty gate, and stands on it once the lease seals and cleans it", async () => {
    const fixture = await cutoverFixture()
    try {
      const before = reconstruct(fixture.legacy)
      expect(before.exitCode).not.toBe(0)
      expect(await Bun.file(fixture.legacy.gate).text()).toBe("")
      expect((await stat(fixture.legacy.gate)).nlink).toBe(1)

      await sealedLease(fixture, async () => {})

      await expectCleanPair(fixture.legacy)
      expect(outcome(reconstruct(fixture.legacy))).toEqual({ exitCode: 0, stdout: "reconstructed-v1\n", stderr: "" })
      await expectCleanPair(fixture.legacy)
    } finally {
      await disposeFixture(fixture)
    }
  })

  test("a failure after the seal recovers forward: the pair stands, the old runner stays refused, and a persistent-only retry is admitted", async () => {
    const fixture = await cutoverFixture()
    const oldPayload = join(fixture.directory, "old-payload")
    const retried = join(fixture.directory, "retried-payload")
    try {
      await expect(sealedLease(fixture, async () => { throw new Error("the persistent start was refused") }))
        .rejects.toThrow("the persistent start was refused")

      await expectCleanPair(fixture.legacy)
      expect(outcome(reconstruct(fixture.legacy))).toEqual({ exitCode: 0, stdout: "reconstructed-v1\n", stderr: "" })
      expect(admit(fixture, runTransactionCommand, payload(oldPayload)).exitCode).not.toBe(0)
      expect(await Bun.file(oldPayload).exists()).toBe(false)

      const retryHolder = await startHolder({
        root: fixture.persistent.root, lock: fixture.persistent.lockPath, gate: fixture.persistent.gatePath,
        token: "4".repeat(32), uid: fixture.persistent.uid,
      })
      try {
        const answer = await withProvisionLockLease({
          targets: [{
            identity: { ...fixture.persistent, token: "4".repeat(32) },
            acquire: async () => ({ exited: retryHolder.exited, release: async () => { expect(await releaseHolder(retryHolder)).toBe(0) } }),
          }],
          execute: executeLocal,
          holderScript: HOLD_TRANSACTION_LOCK,
          runnerScript: runTransactionCommand,
          lostError: () => new Error("retry holder lost"),
          operation: lease => lease.runRemote(payload(retried)),
        })
        expect(answer).toEqual({ exitCode: 0, stdout: "", stderr: "" })
      } finally {
        retryHolder.kill()
        await retryHolder.exited
      }
      expect(await Bun.file(retried).exists()).toBe(true)
      expect(await readdir(fixture.persistent.root)).toEqual(["provision.gate"])
      await expectCleanPair(fixture.legacy)
    } finally {
      await disposeFixture(fixture)
    }
  })

  test("another token's leftovers refuse the seal by name and leave the gate empty, and the fence they leave unreadable keeps the sealed release", async () => {
    const fixture = await cutoverFixture()
    const other = legacyFence(fixture.legacy.root, "9".repeat(32))
    try {
      await writeFile(other.gateIncoming, PROVISION_GATE_SEAL_V1, { mode: 0o600 })
      await writeFile(other.lockIncoming, PROVISION_LOCK_SEAL_V1, { mode: 0o600 })
      releasedUnsealed.splice(0)

      const refused = await sealedLease(fixture, async () => {}).catch((error: unknown) => error)
      expect(refused).toBeInstanceOf(Error)
      const message = (refused as Error).message
      expect(message).toContain(fixture.legacy.root)
      expect(message).toContain(`provision.gate.sealed-v1.incoming-${other.token}`)
      expect(message).toContain(`provision.lock.sealed-v1.incoming-${other.token}`)
      expect(releasedUnsealed).toEqual([])
      expect(refused).toBeInstanceOf(AggregateError)
      expect((refused as AggregateError).errors.map(String).join("\n")).toContain("remains fenced")
      expect(await fixture.legacyHolder.exited).toBeDefined()
      expect(await Bun.file(fixture.legacy.gate).text()).toBe("")
      expect((await readdir(fixture.legacy.root)).sort()).toEqual([
        "provision.gate",
        `provision.gate.sealed-v1.incoming-${other.token}`,
        `provision.lock.sealed-v1.incoming-${other.token}`,
      ])
    } finally {
      await disposeFixture(fixture)
    }
  })

  test("a seal whose answer is lost after the lock tombstone is completed forward, never back to the empty gate", async () => {
    const fixture = await cutoverFixture()
    try {
      const fence = fixture.legacy
      const originalGate = (await stat(fence.gate)).ino
      await writeFile(fence.gateIncoming, PROVISION_GATE_SEAL_V1, { mode: 0o600 })
      await writeFile(fence.lockIncoming, PROVISION_LOCK_SEAL_V1, { mode: 0o600 })
      await link(fence.gate, fence.anchor)
      await rename(fence.lockIncoming, fence.lock)
      expect(await executeLocal(legacyFenceObservationCommand(legacyIdentity(fixture))))
        .toEqual({ exitCode: 0, stdout: "lock-sealed-v1\n", stderr: "" })

      expect(await executeLocal(legacyFenceForwardCompletionCommand(legacyIdentity(fixture), fixture.persistent.gatePath)))
        .toEqual({ exitCode: 0, stdout: "sealed-v1\n", stderr: "" })

      await expectRetiredFence(fence, fixture.legacyHolder, originalGate)
      expect(outcome(reconstruct(fence))).toEqual({ exitCode: 0, stdout: "reconstructed-v1\n", stderr: "" })
    } finally {
      await disposeFixture(fixture)
    }
  })
})

describe.skipIf(process.platform !== "linux")("after the seal, the cutover runner", () => {
  let fixture: CutoverFixture
  let originalGate: number
  beforeAll(async () => {
    fixture = await cutoverFixture()
    originalGate = await retireByHand(fixture.legacy)
  })
  afterAll(async () => {
    if (fixture !== undefined) await disposeFixture(fixture)
  })

  test("stands on the exact retired fence the real seal publishes", async () => {
    await expectRetiredFence(fixture.legacy, fixture.legacyHolder, originalGate)
  })

  test("admits a command holding the retired anchor and the persistent gate shared", async () => {
    const ran = join(fixture.directory, "current-payload")
    const admitted = admit(fixture, runCutoverTransactionCommand, [
      "sh",
      "-c",
      `set -eu
[ "/proc/$$/fd/9" -ef "$1" ]
[ "/proc/$$/fd/8" -ef "$2" ]
if flock -n -x "$1" true; then exit 1; fi
if flock -n -x "$2" true; then exit 1; fi
: > "$3"`,
      "tend-test-current-client-payload",
      fixture.legacy.anchor,
      fixture.persistent.gatePath,
      ran,
    ])
    expect({ exitCode: admitted.exitCode, stderr: admitted.stderr?.toString() })
      .toEqual({ exitCode: 0, stderr: "" })
    expect(await Bun.file(ran).exists()).toBe(true)
  })

  type Change = () => Promise<() => Promise<unknown>>
  const refusals: ReadonlyArray<readonly [string, Change, (() => { env: Record<string, string | undefined> })?]> = [
    ["another token's candidate beside the fence", async () => {
      const foreign = join(fixture.legacy.root, `provision.owner-${"3".repeat(32)}`)
      await writeFile(foreign, "foreign ownership\n", { mode: 0o600 })
      return () => rm(foreign)
    }],
    ["an inventory whose find fails", async () => {
      const fakeBin = join(fixture.directory, "bin")
      await mkdir(fakeBin, { mode: 0o700 })
      await writeFile(join(fakeBin, "find"), "#!/bin/sh\nexit 23\n", { mode: 0o700 })
      return () => rm(fakeBin, { recursive: true })
    }, () => ({ env: { ...process.env, PATH: `${join(fixture.directory, "bin")}:${process.env.PATH ?? ""}` } })],
    ["a second link to the anchor", async () => {
      const extra = join(fixture.legacy.root, "foreign-anchor-link")
      await link(fixture.legacy.anchor, extra)
      return () => rm(extra)
    }],
    ["an anchor substituted by another empty file", async () => {
      const saved = join(fixture.directory, "saved-anchor")
      await rename(fixture.legacy.anchor, saved)
      await writeFile(fixture.legacy.anchor, "", { mode: 0o600 })
      return async () => {
        await rm(fixture.legacy.anchor, { force: true })
        await rename(saved, fixture.legacy.anchor)
      }
    }],
    ["the holder's candidate gone", async () => {
      const saved = join(fixture.directory, "saved-candidate")
      await rename(fixture.legacy.candidate, saved)
      return () => rename(saved, fixture.legacy.candidate)
    }],
    ["a lock tombstone substituted by an empty file", async () => {
      const saved = join(fixture.directory, "saved-lock")
      await rename(fixture.legacy.lock, saved)
      await writeFile(fixture.legacy.lock, "", { mode: 0o600 })
      return async () => {
        await rm(fixture.legacy.lock, { force: true })
        await rename(saved, fixture.legacy.lock)
      }
    }],
    ["a persistent gate that is not private", async () => {
      await chmod(fixture.persistent.gatePath, 0o644)
      return () => chmod(fixture.persistent.gatePath, 0o600)
    }],
  ]
  for (const [label, change, options] of refusals) {
    test(`refuses ${label}`, async () => {
      const ran = join(fixture.directory, `refused-${label.replaceAll(/\W+/g, "-")}`)
      const undo = await change()
      try {
        const refused = admit(fixture, runCutoverTransactionCommand, payload(ran), options?.())
        expect(refused.exitCode).not.toBe(0)
        expect(await Bun.file(ran).exists()).toBe(false)
      } finally {
        await undo()
      }
    })
  }
})

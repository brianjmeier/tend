import { afterAll, beforeAll, describe, expect, test } from "bun:test"
import {
  chmod,
  link,
  mkdir,
  mkdtemp,
  readdir,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { SEAL_LEGACY_PROVISION_GATE } from "./provision-gate-seal"
import {
  type ProvisionLockIdentity,
  wrapProvisionLockCommands,
} from "./provision-lock-command"
import { HOLD_TRANSACTION_LOCK } from "./provision-lock-holder"
import { runTransactionCommand } from "./provision-lock-runner"
import { withProvisionLockLease } from "./provision-lock-lease"
import { runCutoverTransactionCommand } from "./provision-transition-runner"
import {
  expectRetiredFence,
  expectedUid,
  type Holder,
  type LegacyFence,
  legacyFence,
  releaseHolder,
  retireByHand,
  startHolder,
} from "./test-support/provision-fence"

/* These cases run the real provision shell scripts, and every process they
   fork is real time on a loaded machine. The seal runs once, through a real
   dual lease. The admission cases after it share one fence stood by hand to
   the exact shape that real seal is held to (expectRetiredFence), so each
   runs only the admission it asserts. */

type CutoverFixture = Readonly<{
  directory: string
  legacy: LegacyFence
  persistent: ProvisionLockIdentity
  legacyHolder: Holder
  persistentHolder: Holder
}>

/** Two private provision roots, each with its empty gate and a real holder:
 *  the outer legacy lock and the inner persistent one. */
const cutoverFixture = async (): Promise<CutoverFixture> => {
  const directory = await mkdtemp(join(tmpdir(), "tend-cutover-runner-"))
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

/** `argv` admitted under both locks by `runnerScript`, as a lease wraps it. */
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

/** A payload that only creates `path`: it ran exactly when `path` exists. */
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
          /* Admitted on the pre-seal path (the gate is still empty), the
             seal takes both gates exclusively and publishes the fence. */
          const sealed = await lease.runRemote([
            "sh",
            "-c",
            SEAL_LEGACY_PROVISION_GATE,
            "tend-test-seal-through-cutover-lease",
            fixture.legacy.root,
            fixture.legacy.lock,
            fixture.legacy.gate,
            fixture.legacy.uid,
            fixture.legacy.token,
            HOLD_TRANSACTION_LOCK,
            "/proc",
            fixture.persistent.gatePath,
          ])
          expect(sealed).toEqual({ exitCode: 0, stdout: "sealed-v1\n", stderr: "" })
          await expectRetiredFence(fixture.legacy, fixture.legacyHolder, originalGate)

          const oldClient = admit(fixture, runTransactionCommand, payload(oldPayload))
          expect(oldClient.exitCode).not.toBe(0)
          expect(await Bun.file(oldPayload).exists()).toBe(false)
        },
      })

      /* Released, each holder takes only what it owns: the legacy one its
         candidate, leaving its anchor under the tombstones; the persistent
         one its lock, leaving its empty gate. */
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

  /* Each change is made, refused and undone; the payload never runs. What a
     change sets aside waits outside the legacy root, where it is no reserved
     name, so the refusal is the change's own and not an inventory's. */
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

import { afterEach, describe, expect, test } from "bun:test"
import {
  chmod,
  link,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  readlink,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  ASSERT_EXACT_EMPTY_PROVISION_GATE,
  CLEAN_RETIRED_LEGACY_PROVISION_FENCE,
  FORWARD_COMPLETE_LEGACY_PROVISION_FENCE,
  legacyFenceResidueRecoveryCommand,
  legacyFenceResidueSurveyCommand,
  OBSERVE_LEGACY_PROVISION_FENCE,
  PROVISION_GATE_SEAL_V1,
  PROVISION_LOCK_SEAL_V1,
  RECONSTRUCT_RETIRED_LEGACY_PROVISION_FENCE,
  SEAL_LEGACY_PROVISION_GATE,
} from "./provision-gate-seal"
import { HOLD_TRANSACTION_LOCK } from "./provision-lock-holder"
import {
  expectedUid,
  expectRetiredFence,
  type LegacyFence,
  legacyFence,
  outcome,
  releaseHolder,
  retireByHand,
  startHolder,
  waitForPath,
} from "./test-support/provision-fence"


const linux = process.platform === "linux"

const made: string[] = []
afterEach(async () => {
  await Promise.all(made.splice(0).map((path) => rm(path, { recursive: true, force: true })))
})

const madeDirectory = async (label: string): Promise<string> => {
  const directory = await mkdtemp(join(tmpdir(), `tend-fence-${label}-`))
  made.push(directory)
  return directory
}

const fenceRoot = async (label: string, token: string): Promise<LegacyFence> =>
  legacyFence(await madeDirectory(label), token)

const observeLegacyFence = (
  root: string,
  expectedUid: string,
  token: string,
): ReturnType<typeof Bun.spawnSync> =>
  Bun.spawnSync([
    "sh",
    "-c",
    OBSERVE_LEGACY_PROVISION_FENCE,
    "tend-test-observe-legacy-fence",
    root,
    join(root, "provision.lock"),
    join(root, "provision.gate"),
    expectedUid,
    token,
  ])

const observe = (fence: LegacyFence) =>
  observeLegacyFence(fence.root, fence.uid, fence.token)

const cleanRetiredFence = (fence: LegacyFence): ReturnType<typeof Bun.spawnSync> =>
  Bun.spawnSync([
    "sh",
    "-c",
    CLEAN_RETIRED_LEGACY_PROVISION_FENCE,
    "tend-test-clean-retired-fence",
    fence.root,
    fence.lock,
    fence.gate,
    fence.uid,
    fence.token,
    "/proc",
  ])

const forwardCompleteFenceArgv = (input: {
  readonly root: string
  readonly lock: string
  readonly gate: string
  readonly expectedUid: string
  readonly token: string
  readonly persistentGate: string
  readonly legacyGateDescriptorPath: string
  readonly persistentGateDescriptorPath: string
}): string[] => [
  "/bin/sh",
  "-c",
  `set -eu
legacy_gate=$1
persistent_gate=$2
complete=$3
shift 3
exec 9<"$legacy_gate"
exec 8<"$persistent_gate"
exec /bin/sh -c "$complete" tend-test-complete-lock-sealed "$@"`,
  "tend-test-complete-lock-sealed-wrapper",
  input.legacyGateDescriptorPath,
  input.persistentGateDescriptorPath,
  FORWARD_COMPLETE_LEGACY_PROVISION_FENCE,
  input.root,
  input.lock,
  input.gate,
  input.expectedUid,
  input.token,
  input.persistentGate,
]

const flatFileSnapshot = async (root: string) =>
  Promise.all(
    (await readdir(root)).sort().map(async (name) => {
      const path = join(root, name)
      const metadata = await lstat(path)
      return {
        name,
        body: metadata.isSymbolicLink()
          ? `link:${await readlink(path)}`
          : metadata.isDirectory()
            ? "directory"
            : await readFile(path, "utf8"),
        inode: metadata.ino,
        links: metadata.nlink,
        mode: metadata.mode & 0o777,
      }
    }),
  )

const names = (fence: LegacyFence, paths: readonly string[]): string[] =>
  paths.map((path) => path.slice(fence.root.length + 1)).sort()

const publicInodes = async (fence: LegacyFence) => ({
  gate: (await stat(fence.gate)).ino,
  lock: (await stat(fence.lock)).ino,
})

const expectPublicPair = async (
  fence: LegacyFence,
  inodes: Awaited<ReturnType<typeof publicInodes>>,
): Promise<void> => {
  expect((await readdir(fence.root)).sort()).toEqual(names(fence, [fence.gate, fence.lock]))
  expect(await publicInodes(fence)).toEqual(inodes)
  expect(await readFile(fence.gate, "utf8")).toBe(PROVISION_GATE_SEAL_V1)
  expect(await readFile(fence.lock, "utf8")).toBe(PROVISION_LOCK_SEAL_V1)
}


const holderLine = (fence: LegacyFence, pid: number): string =>
  `${fence.token} ${pid} ${fence.uid}\n`

const writeEmptyGate = (fence: LegacyFence) =>
  writeFile(fence.gate, "", { mode: 0o600 })

const writeIncomingGate = (fence: LegacyFence, body = PROVISION_GATE_SEAL_V1) =>
  writeFile(fence.gateIncoming, body, { mode: 0o600 })

const writeIncomingLock = (fence: LegacyFence) =>
  writeFile(fence.lockIncoming, PROVISION_LOCK_SEAL_V1, { mode: 0o600 })

const writeHolderPair = async (
  fence: LegacyFence,
  pid: number,
  closing: boolean,
): Promise<void> => {
  await writeFile(fence.candidate, holderLine(fence, pid), { mode: 0o600 })
  await link(fence.candidate, fence.lock)
  if (closing) await writeFile(fence.closing, holderLine(fence, pid), { mode: 0o600 })
}

const anchorGate = (fence: LegacyFence) => link(fence.gate, fence.anchor)

const writeTombstones = (fence: LegacyFence) =>
  Promise.all([
    writeFile(fence.gate, PROVISION_GATE_SEAL_V1, { mode: 0o600 }),
    writeFile(fence.lock, PROVISION_LOCK_SEAL_V1, { mode: 0o600 }),
  ])

const writeDrainedResidue = async (
  fence: LegacyFence,
  pid: number,
  closing: boolean,
): Promise<void> => {
  await Promise.all([
    writeFile(fence.anchor, "", { mode: 0o600 }),
    writeFile(fence.candidate, holderLine(fence, pid), { mode: 0o600 }),
    ...(closing ? [writeFile(fence.closing, holderLine(fence, pid), { mode: 0o600 })] : []),
  ])
}

const heldExclusively = async (path: string): Promise<boolean> => {
  while (Bun.spawnSync(["flock", "-n", "-s", path, "true"]).exitCode === 0) {
    await Bun.sleep(5)
  }
  return true
}

const blockPersistentGate = async (persistentGate: string, ready: string) => {
  const blocker = Bun.spawn(
    [
      "flock",
      "-s",
      persistentGate,
      "sh",
      "-c",
      ': > "$1"; IFS= read -r _ || true',
      "tend-test-persistent-gate-blocker",
      ready,
    ],
    { stdin: "pipe", stdout: "ignore", stderr: "pipe" },
  )
  await waitForPath(ready)
  return blocker
}

const publicationFixture = async (label: string, token: string) => {
  const directory = await madeDirectory(label)
  const fence = legacyFence(join(directory, "legacy"), token)
  const persistentGate = join(directory, "persistent", "provision.gate")
  await Promise.all([
    mkdir(fence.root, { mode: 0o700 }),
    mkdir(join(directory, "persistent"), { mode: 0o700 }),
  ])
  await Promise.all([
    writeEmptyGate(fence),
    writeFile(persistentGate, "", { mode: 0o600 }),
  ])
  return { directory, fence, persistentGate }
}

const publisherArgv = (fence: LegacyFence, persistentGate: string): string[] => [
  "/bin/sh",
  "-c",
  `set -eu
legacy_gate=$1
persistent_gate=$2
publisher=$3
shift 3
exec 9<"$legacy_gate"
exec 8<"$persistent_gate"
exec /bin/sh -c "$publisher" tend-test-seal-publisher "$@"`,
  "tend-test-exclusive-admission",
  fence.gate,
  persistentGate,
  SEAL_LEGACY_PROVISION_GATE,
  fence.root,
  fence.lock,
  fence.gate,
  fence.uid,
  fence.token,
  HOLD_TRANSACTION_LOCK,
  "/proc",
  persistentGate,
]

test("the version-one retired legacy fence has two exact public bodies", () => {
  expect(PROVISION_GATE_SEAL_V1).toBe("tend-provision-gate-sealed-v1\n")
  expect(Buffer.byteLength(PROVISION_GATE_SEAL_V1)).toBe(30)
  expect(PROVISION_LOCK_SEAL_V1).toBe("tend-provision-lock-sealed-v1\n")
  expect(Buffer.byteLength(PROVISION_LOCK_SEAL_V1)).toBe(30)
})

describe.skipIf(!linux)("the observer", () => {
  const token = "5".repeat(32)
  const otherToken = "6".repeat(32)
  const holder = 999998
  type Stand = (fence: LegacyFence) => Promise<unknown>

  const exact: ReadonlyArray<readonly [string, Stand, string]> = [
    ["a root with no gate", async () => {}, "missing-v1\n"],
    ["the empty legacy gate", writeEmptyGate, "legacy-v1\n"],
    ["the empty gate beside its incoming gate tombstone", async (fence) => {
      await writeEmptyGate(fence)
      await writeIncomingGate(fence)
    }, "prepared-v1\n"],
    ["a held gate beside both incoming tombstones", async (fence) => {
      await writeEmptyGate(fence)
      await writeHolderPair(fence, holder, false)
      await Promise.all([writeIncomingGate(fence), writeIncomingLock(fence)])
    }, "prepared-v1\n"],
    ["the anchored gate of a live holder", async (fence) => {
      await writeEmptyGate(fence)
      await writeHolderPair(fence, holder, false)
      await Promise.all([writeIncomingGate(fence), writeIncomingLock(fence)])
      await anchorGate(fence)
    }, "anchored-v1\n"],
    ["the anchored gate of a closing holder", async (fence) => {
      await writeEmptyGate(fence)
      await writeHolderPair(fence, holder, true)
      await Promise.all([writeIncomingGate(fence), writeIncomingLock(fence)])
      await anchorGate(fence)
    }, "anchored-v1\n"],
    ["the lock tombstone over the anchored gate", async (fence) => {
      await writeEmptyGate(fence)
      await anchorGate(fence)
      await Promise.all([
        writeFile(fence.lock, PROVISION_LOCK_SEAL_V1, { mode: 0o600 }),
        writeIncomingGate(fence),
        writeFile(fence.candidate, holderLine(fence, holder), { mode: 0o600 }),
        writeFile(fence.closing, holderLine(fence, holder), { mode: 0o600 }),
      ])
    }, "lock-sealed-v1\n"],
    ["the two public tombstones", writeTombstones, "sealed-v1\n"],
    ["the tombstones over a drained holder's anchor and candidate", async (fence) => {
      await writeTombstones(fence)
      await writeDrainedResidue(fence, holder, false)
    }, "sealed-v1\n"],
    ["the tombstones over a drained holder's anchor, candidate and closing marker", async (fence) => {
      await writeTombstones(fence)
      await writeDrainedResidue(fence, holder, true)
    }, "sealed-v1\n"],
  ]
  for (const [label, standing, answer] of exact) {
    test(`answers ${answer.trim()} for ${label}, and leaves it untouched`, async () => {
      const fence = await fenceRoot("observe", token)
      await standing(fence)
      const before = await flatFileSnapshot(fence.root)
      expect(outcome(observe(fence))).toEqual({ exitCode: 0, stdout: answer, stderr: "" })
      expect(await flatFileSnapshot(fence.root)).toEqual(before)
    })
  }

  const conflicts: ReadonlyArray<readonly [string, Stand]> = [
    ["a gate tombstone without its lock tombstone", (fence) =>
      writeFile(fence.gate, PROVISION_GATE_SEAL_V1, { mode: 0o600 })],
    ["an incoming gate tombstone with a foreign body", async (fence) => {
      await writeEmptyGate(fence)
      await writeIncomingGate(fence, "foreign\n")
    }],
    ["another token's candidate beside an incoming tombstone", async (fence) => {
      await writeEmptyGate(fence)
      await writeIncomingGate(fence)
      await writeFile(
        join(fence.root, `provision.owner-${otherToken}`),
        `${otherToken} 999997 ${fence.uid}\n`,
        { mode: 0o600 },
      )
    }],
    ["reconstruction residue beside the tombstones", async (fence) => {
      await writeTombstones(fence)
      await writeFile(
        join(fence.root, "provision.gate.sealed-v1.reconstructing"),
        PROVISION_GATE_SEAL_V1,
        { mode: 0o600 },
      )
    }],
    ["a lock tombstone with a second link", async (fence) => {
      await writeTombstones(fence)
      await link(fence.lock, join(fence.root, "foreign-lock-link"))
    }],
    ["a gate tombstone that is not private", async (fence) => {
      await writeTombstones(fence)
      await chmod(fence.gate, 0o644)
    }],
    ["a lock tombstone that is not private", async (fence) => {
      await writeTombstones(fence)
      await chmod(fence.lock, 0o644)
    }],
    ["a gate tombstone that is a symlink", async (fence) => {
      const target = join(fence.root, "foreign-gate-target")
      await writeFile(target, PROVISION_GATE_SEAL_V1, { mode: 0o600 })
      await symlink(target, fence.gate)
      await writeFile(fence.lock, PROVISION_LOCK_SEAL_V1, { mode: 0o600 })
    }],
    ["a gate tombstone with a second link", async (fence) => {
      await writeTombstones(fence)
      await link(fence.gate, join(fence.root, "foreign-gate-link"))
    }],
    ["a gate with a foreign body", async (fence) => {
      await writeFile(fence.gate, "foreign\n", { mode: 0o600 })
      await writeFile(fence.lock, PROVISION_LOCK_SEAL_V1, { mode: 0o600 })
    }],
  ]
  for (const [label, standing] of conflicts) {
    test(`refuses ${label}, with no answer and no change`, async () => {
      const fence = await fenceRoot("observe-conflict", token)
      await standing(fence)
      const before = await flatFileSnapshot(fence.root)
      const answer = observe(fence)
      expect(answer.exitCode).not.toBe(0)
      expect(answer.stdout?.toString()).toBe("")
      expect(await flatFileSnapshot(fence.root)).toEqual(before)
    })
  }
})

test.skipIf(!linux)(
  "lock-tombstone recovery forward-completes the public seal without reopening admission",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-complete-lock-sealed-"))
    const persistentRoot = await mkdtemp(
      join(tmpdir(), "tend-complete-lock-sealed-persistent-"),
    )
    const token = "7".repeat(32)
    const holderBody = `${token} 999996 ${expectedUid}\n`
    const gate = join(root, "provision.gate")
    const lock = join(root, "provision.lock")
    const anchor = join(root, `provision.gate.unsealed-${token}`)
    const incomingGate = join(
      root,
      `provision.gate.sealed-v1.incoming-${token}`,
    )
    const candidate = join(root, `provision.owner-${token}`)
    const closing = join(root, `provision.closing-${token}`)
    const persistentGate = join(persistentRoot, "provision.gate")
    const blockerReady = join(persistentRoot, "blocker-ready")
    let blocker: ReturnType<typeof Bun.spawn> | undefined
    let completer: Bun.Subprocess<"ignore", "pipe", "pipe"> | undefined

    try {
      await Promise.all([
        writeFile(gate, "", { mode: 0o600 }),
        writeFile(lock, PROVISION_LOCK_SEAL_V1, { mode: 0o600 }),
        writeFile(incomingGate, PROVISION_GATE_SEAL_V1, { mode: 0o600 }),
        writeFile(candidate, holderBody, { mode: 0o600 }),
        writeFile(closing, holderBody, { mode: 0o600 }),
        writeFile(persistentGate, "", { mode: 0o600 }),
      ])
      await link(gate, anchor)
      const before = {
        lock: (await stat(lock)).ino,
        anchor: (await stat(anchor)).ino,
        candidate: (await stat(candidate)).ino,
        closing: (await stat(closing)).ino,
        persistentGate: (await stat(persistentGate)).ino,
      }

      blocker = Bun.spawn(
        [
          "flock",
          "-s",
          persistentGate,
          "sh",
          "-c",
          ': > "$1"; IFS= read -r _ || true',
          "tend-test-persistent-gate-blocker",
          blockerReady,
        ],
        { stdin: "pipe", stdout: "ignore", stderr: "pipe" },
      )
      await waitForPath(blockerReady)

      completer = Bun.spawn(
        forwardCompleteFenceArgv({
          root,
          lock,
          gate,
          expectedUid,
          token,
          persistentGate,
          legacyGateDescriptorPath: gate,
          persistentGateDescriptorPath: persistentGate,
        }),
        { stdout: "pipe", stderr: "pipe" },
      )
      while (Bun.spawnSync(["flock", "-n", "-s", gate, "true"]).exitCode === 0) {
        if (completer.exitCode !== null) throw new Error("the completer exited before taking the legacy gate")
        await Bun.sleep(5)
      }
      expect(completer.exitCode).toBeNull()
      expect(await readFile(gate, "utf8")).toBe("")
      expect(await Bun.file(incomingGate).exists()).toBe(true)

      const blockerInput = blocker.stdin
      if (typeof blockerInput !== "object" || blockerInput === null) {
        throw new Error("The persistent gate blocker lost its custody input.")
      }
      blockerInput.end()
      expect(await blocker.exited).toBe(0)
      const [completedExit, completedStdout, completedStderr] =
        await Promise.all([
          completer.exited,
          new Response(completer.stdout).text(),
          new Response(completer.stderr).text(),
        ])

      expect({
        exitCode: completedExit,
        stdout: completedStdout,
        stderr: completedStderr,
      }).toEqual({ exitCode: 0, stdout: "sealed-v1\n", stderr: "" })
      expect(await readFile(gate, "utf8")).toBe(PROVISION_GATE_SEAL_V1)
      expect(await readFile(lock, "utf8")).toBe(PROVISION_LOCK_SEAL_V1)
      expect(await Bun.file(incomingGate).exists()).toBe(false)
      expect(await readFile(anchor, "utf8")).toBe("")
      expect(await readFile(candidate, "utf8")).toBe(holderBody)
      expect(await readFile(closing, "utf8")).toBe(holderBody)
      expect(await readFile(persistentGate, "utf8")).toBe("")
      expect({
        lock: (await stat(lock)).ino,
        anchor: (await stat(anchor)).ino,
        candidate: (await stat(candidate)).ino,
        closing: (await stat(closing)).ino,
        persistentGate: (await stat(persistentGate)).ino,
      }).toEqual(before)
    } finally {
      completer?.kill()
      blocker?.kill()
      await Promise.all([
        rm(root, { recursive: true, force: true }),
        rm(persistentRoot, { recursive: true, force: true }),
      ])
    }
  },
)

test.skipIf(!linux)(
  "forward completion refuses pre-anchor and invalid descriptor states without mutation",
  async () => {
    const token = "8".repeat(32)
    const holderBody = `${token} 999995 ${expectedUid}\n`
    const roots = await Promise.all([
      mkdtemp(join(tmpdir(), "tend-refuse-lock-sealed-")),
      mkdtemp(join(tmpdir(), "tend-refuse-lock-sealed-persistent-")),
      mkdtemp(join(tmpdir(), "tend-refuse-anchored-")),
      mkdtemp(join(tmpdir(), "tend-refuse-anchored-persistent-")),
    ])
    const [lockSealedRoot, lockSealedPersistentRoot, anchoredRoot, anchoredPersistentRoot] =
      roots as [string, string, string, string]
    const makePaths = (root: string, persistentRoot: string) => ({
      gate: join(root, "provision.gate"),
      lock: join(root, "provision.lock"),
      anchor: join(root, `provision.gate.unsealed-${token}`),
      gateIncoming: join(
        root,
        `provision.gate.sealed-v1.incoming-${token}`,
      ),
      lockIncoming: join(
        root,
        `provision.lock.sealed-v1.incoming-${token}`,
      ),
      candidate: join(root, `provision.owner-${token}`),
      persistentGate: join(persistentRoot, "provision.gate"),
    })
    const lockSealed = makePaths(lockSealedRoot, lockSealedPersistentRoot)
    const anchored = makePaths(anchoredRoot, anchoredPersistentRoot)

    try {
      await Promise.all([
        writeFile(lockSealed.gate, "", { mode: 0o600 }),
        writeFile(lockSealed.lock, PROVISION_LOCK_SEAL_V1, { mode: 0o600 }),
        writeFile(lockSealed.gateIncoming, PROVISION_GATE_SEAL_V1, {
          mode: 0o600,
        }),
        writeFile(lockSealed.persistentGate, "", { mode: 0o600 }),
      ])
      await link(lockSealed.gate, lockSealed.anchor)

      const lockSealedBefore = await flatFileSnapshot(lockSealedRoot)
      const persistentBefore = await flatFileSnapshot(
        lockSealedPersistentRoot,
      )
      for (const [legacyGateDescriptorPath, persistentGateDescriptorPath] of [
        [lockSealed.persistentGate, lockSealed.gate],
        [lockSealed.gate, lockSealed.gate],
      ] as const) {
        const refused = Bun.spawnSync(forwardCompleteFenceArgv({
          root: lockSealedRoot,
          lock: lockSealed.lock,
          gate: lockSealed.gate,
          expectedUid,
          token,
          persistentGate: lockSealed.persistentGate,
          legacyGateDescriptorPath,
          persistentGateDescriptorPath,
        }))
        expect(refused.exitCode).not.toBe(0)
        expect(refused.stdout?.toString()).toBe("")
        expect(await flatFileSnapshot(lockSealedRoot)).toEqual(lockSealedBefore)
        expect(await flatFileSnapshot(lockSealedPersistentRoot)).toEqual(
          persistentBefore,
        )
      }

      await writeFile(lockSealed.gateIncoming, "foreign\n")
      const malformedBefore = await flatFileSnapshot(lockSealedRoot)
      const exactArgv = forwardCompleteFenceArgv({
        root: lockSealedRoot,
        lock: lockSealed.lock,
        gate: lockSealed.gate,
        expectedUid,
        token,
        persistentGate: lockSealed.persistentGate,
        legacyGateDescriptorPath: lockSealed.gate,
        persistentGateDescriptorPath: lockSealed.persistentGate,
      })
      for (const argv of [
        exactArgv,
        [...exactArgv, "printf 'lock-sealed-v1\\nsealed-v1\\n'"],
      ]) {
        const refused = Bun.spawnSync(argv)
        expect(refused.exitCode).not.toBe(0)
        expect(refused.stdout?.toString()).toBe("")
        expect(await flatFileSnapshot(lockSealedRoot)).toEqual(malformedBefore)
      }

      await Promise.all([
        writeFile(anchored.gate, "", { mode: 0o600 }),
        writeFile(anchored.candidate, holderBody, { mode: 0o600 }),
        writeFile(anchored.gateIncoming, PROVISION_GATE_SEAL_V1, {
          mode: 0o600,
        }),
        writeFile(anchored.lockIncoming, PROVISION_LOCK_SEAL_V1, {
          mode: 0o600,
        }),
        writeFile(anchored.persistentGate, "", { mode: 0o600 }),
      ])
      await link(anchored.candidate, anchored.lock)
      const preparedBefore = await flatFileSnapshot(anchoredRoot)
      const refusedPrepared = Bun.spawnSync(forwardCompleteFenceArgv({
        root: anchoredRoot,
        lock: anchored.lock,
        gate: anchored.gate,
        expectedUid,
        token,
        persistentGate: anchored.persistentGate,
        legacyGateDescriptorPath: anchored.gate,
        persistentGateDescriptorPath: anchored.persistentGate,
      }))
      expect(refusedPrepared.exitCode).not.toBe(0)
      expect(refusedPrepared.stdout?.toString()).toBe("")
      expect(await flatFileSnapshot(anchoredRoot)).toEqual(preparedBefore)
    } finally {
      await Promise.all(
        roots.map((root) => rm(root, { recursive: true, force: true })),
      )
    }
  },
)

test.skipIf(!linux)(
  "anchored recovery publishes the tombstone before the gate seal",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-complete-anchored-"))
    const persistentRoot = await mkdtemp(
      join(tmpdir(), "tend-complete-anchored-persistent-"),
    )
    const token = "9".repeat(32)
    const holderBody = `${token} 999994 ${expectedUid}\n`
    const gate = join(root, "provision.gate")
    const lock = join(root, "provision.lock")
    const anchor = join(root, `provision.gate.unsealed-${token}`)
    const gateIncoming = join(
      root,
      `provision.gate.sealed-v1.incoming-${token}`,
    )
    const lockIncoming = join(
      root,
      `provision.lock.sealed-v1.incoming-${token}`,
    )
    const candidate = join(root, `provision.owner-${token}`)
    const closing = join(root, `provision.closing-${token}`)
    const persistentGate = join(persistentRoot, "provision.gate")

    try {
      await Promise.all([
        writeFile(gate, "", { mode: 0o600 }),
        writeFile(candidate, holderBody, { mode: 0o600 }),
        writeFile(closing, holderBody, { mode: 0o600 }),
        writeFile(gateIncoming, PROVISION_GATE_SEAL_V1, { mode: 0o600 }),
        writeFile(lockIncoming, PROVISION_LOCK_SEAL_V1, { mode: 0o600 }),
        writeFile(persistentGate, "", { mode: 0o600 }),
      ])
      await Promise.all([link(gate, anchor), link(candidate, lock)])
      const before = {
        oldGate: (await stat(gate)).ino,
        oldLock: (await stat(lock)).ino,
        incomingGate: (await stat(gateIncoming)).ino,
        incomingLock: (await stat(lockIncoming)).ino,
        closing: (await stat(closing)).ino,
        persistentGate: (await stat(persistentGate)).ino,
      }

      const completed = Bun.spawnSync(forwardCompleteFenceArgv({
        root,
        lock,
        gate,
        expectedUid,
        token,
        persistentGate,
        legacyGateDescriptorPath: gate,
        persistentGateDescriptorPath: persistentGate,
      }))

      expect({
        exitCode: completed.exitCode,
        stdout: completed.stdout?.toString(),
        stderr: completed.stderr?.toString(),
      }).toEqual({ exitCode: 0, stdout: "sealed-v1\n", stderr: "" })
      expect(await readFile(gate, "utf8")).toBe(PROVISION_GATE_SEAL_V1)
      expect(await readFile(lock, "utf8")).toBe(PROVISION_LOCK_SEAL_V1)
      expect(await Bun.file(gateIncoming).exists()).toBe(false)
      expect(await Bun.file(lockIncoming).exists()).toBe(false)
      expect(await readFile(anchor, "utf8")).toBe("")
      expect(await readFile(candidate, "utf8")).toBe(holderBody)
      expect(await readFile(closing, "utf8")).toBe(holderBody)
      expect({
        gate: (await stat(gate)).ino,
        lock: (await stat(lock)).ino,
        anchor: (await stat(anchor)).ino,
        candidate: (await stat(candidate)).ino,
        closing: (await stat(closing)).ino,
        persistentGate: (await stat(persistentGate)).ino,
      }).toEqual({
        gate: before.incomingGate,
        lock: before.incomingLock,
        anchor: before.oldGate,
        candidate: before.oldLock,
        closing: before.closing,
        persistentGate: before.persistentGate,
      })
      expect((await stat(anchor)).nlink).toBe(1)
      expect((await stat(candidate)).nlink).toBe(1)
    } finally {
      await Promise.all([
        rm(root, { recursive: true, force: true }),
        rm(persistentRoot, { recursive: true, force: true }),
      ])
    }
  },
)

test.skipIf(!linux)(
  "anchored recovery keeps a concurrently closing real holder fenced",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-complete-live-anchor-"))
    const persistentRoot = await mkdtemp(
      join(tmpdir(), "tend-complete-live-anchor-persistent-"),
    )
    const token = "a".repeat(32)
    const gate = join(root, "provision.gate")
    const lock = join(root, "provision.lock")
    const anchor = join(root, `provision.gate.unsealed-${token}`)
    const gateIncoming = join(
      root,
      `provision.gate.sealed-v1.incoming-${token}`,
    )
    const lockIncoming = join(
      root,
      `provision.lock.sealed-v1.incoming-${token}`,
    )
    const candidate = join(root, `provision.owner-${token}`)
    const closing = join(root, `provision.closing-${token}`)
    const persistentGate = join(persistentRoot, "provision.gate")
    const blockerReady = join(persistentRoot, "blocker-ready")
    let holder: ReturnType<typeof Bun.spawn> | undefined
    let blocker: ReturnType<typeof Bun.spawn> | undefined
    let completer: Bun.Subprocess<"ignore", "pipe", "pipe"> | undefined

    try {
      await Promise.all([
        writeFile(gate, "", { mode: 0o600 }),
        writeFile(gateIncoming, PROVISION_GATE_SEAL_V1, { mode: 0o600 }),
        writeFile(lockIncoming, PROVISION_LOCK_SEAL_V1, { mode: 0o600 }),
        writeFile(persistentGate, "", { mode: 0o600 }),
      ])
      holder = Bun.spawn(
        [
          "sh",
          "-c",
          HOLD_TRANSACTION_LOCK,
          "tend-lock-holder",
          root,
          lock,
          expectedUid,
          token,
          gate,
        ],
        { stdin: "pipe", stdout: "ignore", stderr: "pipe" },
      )
      await waitForPath(lock)
      await link(gate, anchor)

      blocker = Bun.spawn(
        [
          "flock",
          "-s",
          persistentGate,
          "sh",
          "-c",
          ': > "$1"; IFS= read -r _ || true',
          "tend-test-persistent-gate-blocker",
          blockerReady,
        ],
        { stdin: "pipe", stdout: "ignore", stderr: "pipe" },
      )
      await waitForPath(blockerReady)
      completer = Bun.spawn(
        forwardCompleteFenceArgv({
          root,
          lock,
          gate,
          expectedUid,
          token,
          persistentGate,
          legacyGateDescriptorPath: gate,
          persistentGateDescriptorPath: persistentGate,
        }),
        { stdout: "pipe", stderr: "pipe" },
      )
      while (Bun.spawnSync(["flock", "-n", "-s", gate, "true"]).exitCode === 0) {
        if (completer.exitCode !== null) throw new Error("the completer exited before taking the legacy gate")
        await Bun.sleep(5)
      }
      expect(completer.exitCode).toBeNull()

      const holderInput = holder.stdin
      if (typeof holderInput !== "object" || holderInput === null) {
        throw new Error("The real holder lost its custody input.")
      }
      holderInput.end()
      await waitForPath(closing)
      expect(completer.exitCode).toBeNull()
      expect(holder.exitCode).toBeNull()
      expect(Bun.spawnSync(["flock", "-n", "-s", gate, "true"]).exitCode).not.toBe(0)
      expect(await readFile(gate, "utf8")).toBe("")
      expect(await readFile(lock, "utf8")).toContain(token)

      const blockerInput = blocker.stdin
      if (typeof blockerInput !== "object" || blockerInput === null) {
        throw new Error("The persistent blocker lost its custody input.")
      }
      blockerInput.end()
      expect(await blocker.exited).toBe(0)
      const [completedExit, completedStdout, completedStderr, holderExit] =
        await Promise.all([
          completer.exited,
          new Response(completer.stdout).text(),
          new Response(completer.stderr).text(),
          holder.exited,
        ])
      expect({ completedExit, completedStdout, completedStderr }).toEqual({
        completedExit: 0,
        completedStdout: "sealed-v1\n",
        completedStderr: "",
      })
      expect(holderExit).not.toBe(0)
      expect(await readFile(gate, "utf8")).toBe(PROVISION_GATE_SEAL_V1)
      expect(await readFile(lock, "utf8")).toBe(PROVISION_LOCK_SEAL_V1)
      expect(await readFile(anchor, "utf8")).toBe("")
      expect(await readFile(candidate, "utf8")).toMatch(
        new RegExp(`^${token} [1-9][0-9]{0,9} ${expectedUid}\\n$`),
      )
      expect(await readFile(closing, "utf8")).toBe(
        await readFile(candidate, "utf8"),
      )
      expect((await readdir(root)).sort()).toEqual([
        `provision.closing-${token}`,
        "provision.gate",
        `provision.gate.unsealed-${token}`,
        "provision.lock",
        `provision.owner-${token}`,
      ])
    } finally {
      completer?.kill()
      blocker?.kill()
      holder?.kill()
      await Promise.all([
        rm(root, { recursive: true, force: true }),
        rm(persistentRoot, { recursive: true, force: true }),
      ])
    }
  },
)

describe.skipIf(!linux)("retired-fence cleanup of crash residue", () => {
  const token = "b".repeat(32)
  const otherToken = "c".repeat(32)
  const drained = 999997

  for (const [label, closing] of [
    ["anchor and candidate", false],
    ["anchor, candidate and closing marker", true],
  ] as const) {
    test(`converges a drained holder's ${label} to the public pair`, async () => {
      const fence = await fenceRoot("clean", token)
      await writeTombstones(fence)
      await writeDrainedResidue(fence, drained, closing)
      const before = await publicInodes(fence)

      expect(outcome(cleanRetiredFence(fence))).toEqual({ exitCode: 0, stdout: "clean-v1\n", stderr: "" })
      await expectPublicPair(fence, before)
    })
  }

  test("leaves another token's residue beside the anchor inert", async () => {
    const fence = await fenceRoot("clean-ambiguous", token)
    await writeTombstones(fence)
    await writeDrainedResidue(fence, drained, false)
    await writeFile(
      join(fence.root, `provision.owner-${otherToken}`),
      `${otherToken} 999996 ${fence.uid}\n`,
      { mode: 0o600 },
    )
    const before = await flatFileSnapshot(fence.root)

    expect(cleanRetiredFence(fence).exitCode).not.toBe(0)
    expect(await flatFileSnapshot(fence.root)).toEqual(before)
  })
})

describe.skipIf(!linux)("persistent authority's reconstruction of the retired pair", () => {
  const reconstruct = (root: string): ReturnType<typeof Bun.spawnSync> =>
    Bun.spawnSync([
      "sh",
      "-c",
      RECONSTRUCT_RETIRED_LEGACY_PROVISION_FENCE,
      "tend-test-reconstruct-retired-fence",
      root,
      join(root, "provision.lock"),
      join(root, "provision.gate"),
      expectedUid,
    ])
  const exactPair = async (fence: LegacyFence) => {
    for (const [path, body] of [[fence.lock, PROVISION_LOCK_SEAL_V1], [fence.gate, PROVISION_GATE_SEAL_V1]] as const) {
      const standing = await stat(path)
      expect({ body: await readFile(path, "utf8"), mode: standing.mode & 0o777, links: standing.nlink })
        .toEqual({ body, mode: 0o600, links: 1 })
    }
    expect((await readdir(fence.root)).sort()).toEqual(names(fence, [fence.gate, fence.lock]))
  }

  test("stands the exact pair, lock first, and adopts it unchanged", async () => {
    const fence = await fenceRoot("reconstruct", "0".repeat(32))
    expect(outcome(reconstruct(fence.root))).toEqual({ exitCode: 0, stdout: "reconstructed-v1\n", stderr: "" })
    await exactPair(fence)
    const first = await publicInodes(fence)

    expect(reconstruct(fence.root).exitCode).toBe(0)
    expect(await publicInodes(fence)).toEqual(first)
  })

  test("normalizes its own linked residue and repairs a missing gate, keeping the lock", async () => {
    const fence = await fenceRoot("reconstruct-residue", "0".repeat(32))
    await writeTombstones(fence)
    const first = await publicInodes(fence)

    const lockIncoming = join(fence.root, "provision.lock.sealed-v1.reconstructing")
    await link(fence.lock, lockIncoming)
    expect(reconstruct(fence.root).exitCode).toBe(0)
    await exactPair(fence)
    expect(await publicInodes(fence)).toEqual(first)

    const gateIncoming = join(fence.root, "provision.gate.sealed-v1.reconstructing")
    await link(fence.gate, gateIncoming)
    expect(reconstruct(fence.root).exitCode).toBe(0)
    await exactPair(fence)
    expect(await publicInodes(fence)).toEqual(first)

    await rm(fence.gate)
    expect(reconstruct(fence.root).exitCode).toBe(0)
    await exactPair(fence)
    expect((await stat(fence.lock)).ino).toBe(first.lock)
  })

  test("refuses a foreign gate, a malformed incoming gate and a gate before its lock, without mutation", async () => {
    const foreign = await fenceRoot("reconstruct-foreign", "0".repeat(32))
    await writeEmptyGate(foreign)
    expect(reconstruct(foreign.root).exitCode).not.toBe(0)
    expect(await readFile(foreign.gate, "utf8")).toBe("")
    expect(await Bun.file(foreign.lock).exists()).toBe(false)

    for (const [label, body] of [["malformed", "foreign\n"], ["early", PROVISION_GATE_SEAL_V1]] as const) {
      const fence = await fenceRoot(`reconstruct-${label}`, "0".repeat(32))
      const gateIncoming = join(fence.root, "provision.gate.sealed-v1.reconstructing")
      await writeFile(gateIncoming, body, { mode: 0o600 })
      expect(reconstruct(fence.root).exitCode).not.toBe(0)
      expect(await Bun.file(fence.lock).exists()).toBe(false)
      expect(await readFile(gateIncoming, "utf8")).toBe(body)
    }
  })
})

test.skipIf(!linux)(
  "the legacy empty-gate assertion refuses sealed and hard-linked transitions",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-provision-gate-seal-"))
    const gate = join(root, "provision.gate")
    const unsealedAnchor = join(root, "provision.gate.unsealed-test")
    const assertLegacyGate = (): number =>
      Bun.spawnSync([
        "/bin/sh",
        "-c",
        `set -eu
root=$1
gate=$2
expected_uid=$3
${ASSERT_EXACT_EMPTY_PROVISION_GATE}`,
        "tend-test-empty-provision-gate",
        root,
        gate,
        expectedUid,
      ]).exitCode

    try {
      await writeFile(gate, "", { mode: 0o600 })
      expect(assertLegacyGate()).toBe(0)

      await writeFile(gate, PROVISION_GATE_SEAL_V1)
      expect(assertLegacyGate()).not.toBe(0)

      await rm(gate)
      await writeFile(gate, "", { mode: 0o600 })
      await link(gate, unsealedAnchor)
      expect(assertLegacyGate()).not.toBe(0)
    } finally {
      await rm(root, { recursive: true, force: true })
    }
  },
)

test.skipIf(!linux)(
  "swapped or aliased gate descriptors refuse before locking or mutation",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-seal-fd-preflight-"))
    const persistentRoot = join(root, "persistent")
    const gate = join(root, "provision.gate")
    const lock = join(root, "provision.lock")
    const persistentGate = join(persistentRoot, "provision.gate")
    const blockerReady = join(root, "legacy-blocker-ready")
    const token = "3".repeat(32)
    let blocker: ReturnType<typeof Bun.spawn> | undefined
    let invalid: ReturnType<typeof Bun.spawn> | undefined

    try {
      await mkdir(persistentRoot, { mode: 0o700 })
      await Promise.all([
        writeFile(gate, "", { mode: 0o600 }),
        writeFile(persistentGate, "", { mode: 0o600 }),
      ])
      blocker = Bun.spawn(
        [
          "flock",
          "-s",
          gate,
          "sh",
          "-c",
          ': > "$1"; IFS= read -r _ || true',
          "tend-test-legacy-blocker",
          blockerReady,
        ],
        { stdin: "pipe", stdout: "ignore", stderr: "pipe" },
      )
      await waitForPath(blockerReady)

      for (const [fd9Path, fd8Path] of [
        [persistentGate, gate],
        [gate, gate],
      ] as const) {
        invalid = Bun.spawn(
          [
            "/bin/sh",
            "-c",
            `set -eu
fd9_path=$1
fd8_path=$2
publisher=$3
shift 3
exec 9<"$fd9_path"
exec 8<"$fd8_path"
exec /bin/sh -c "$publisher" tend-test-invalid-seal-fds "$@"`,
            "tend-test-invalid-seal-wrapper",
            fd9Path,
            fd8Path,
            SEAL_LEGACY_PROVISION_GATE,
            root,
            lock,
            gate,
            expectedUid,
            token,
            HOLD_TRANSACTION_LOCK,
            "/proc",
            persistentGate,
          ],
          { stdout: "ignore", stderr: "ignore" },
        )
        expect(await invalid.exited).not.toBe(0)
        expect(blocker.exitCode).toBeNull()
        invalid = undefined
        expect(await readFile(gate, "utf8")).toBe("")
        expect(await readFile(persistentGate, "utf8")).toBe("")
        expect(await Bun.file(lock).exists()).toBe(false)
        expect(
          await Bun.file(
            join(root, `provision.gate.unsealed-${token}`),
          ).exists(),
        ).toBe(false)
      }
    } finally {
      invalid?.kill()
      const blockerInput = blocker?.stdin
      if (typeof blockerInput === "object" && blockerInput !== null) {
        blockerInput.end()
      }
      blocker?.kill()
      await rm(root, { recursive: true, force: true })
    }
  },
)

test.skipIf(!linux)(
  "the real publisher, admitted exclusively over a live holder, leaves the exact retired fence and observation adopts it",
  async () => {
    const { directory, fence, persistentGate } = await publicationFixture("publish", "2".repeat(32))
    const holder = await startHolder(fence)
    const originalGate = (await stat(fence.gate)).ino
    const blocker = await blockPersistentGate(persistentGate, join(directory, "persistent-blocker-ready"))

    try {
      const publisher = Bun.spawn(publisherArgv(fence, persistentGate), { stdout: "pipe", stderr: "pipe" })
      expect(await heldExclusively(fence.gate)).toBe(true)
      expect(await readFile(fence.gate, "utf8")).toBe("")
      expect(await readFile(fence.lock, "utf8")).not.toBe(PROVISION_LOCK_SEAL_V1)
      expect(await Bun.file(fence.anchor).exists()).toBe(false)

      blocker.stdin.end()
      expect(await blocker.exited).toBe(0)
      const [publisherExit, publisherStdout, publisherStderr] = await Promise.all([
        publisher.exited,
        new Response(publisher.stdout).text(),
        new Response(publisher.stderr).text(),
      ])
      expect({ publisherExit, publisherStdout, publisherStderr }).toEqual({
        publisherExit: 0,
        publisherStdout: "sealed-v1\n",
        publisherStderr: "",
      })
      await expectRetiredFence(fence, holder, originalGate)

      const published = await flatFileSnapshot(fence.root)
      expect(outcome(observe(fence))).toEqual({ exitCode: 0, stdout: "sealed-v1\n", stderr: "" })
      expect(await flatFileSnapshot(fence.root)).toEqual(published)
    } finally {
      blocker.kill()
      holder.kill()
      await Promise.allSettled([blocker.exited, holder.exited])
    }
  },
)

test.skipIf(!linux)(
  "retired-fence cleanup refuses while the exact holder lives, its candidate present or set aside, and refuses a caller-supplied holder",
  async () => {
    const { directory, fence } = await publicationFixture("clean-live", "2".repeat(32))
    const holder = await startHolder(fence)
    try {
      await expectRetiredFence(fence, holder, await retireByHand(fence))
      const retired = await flatFileSnapshot(fence.root)

      const callerSuppliedHolder = Bun.spawnSync([
        "sh",
        "-c",
        CLEAN_RETIRED_LEGACY_PROVISION_FENCE,
        "tend-test-clean-retired-fence-with-caller-holder",
        fence.root,
        fence.lock,
        fence.gate,
        fence.uid,
        fence.token,
        "exit 0",
        "/proc",
      ])
      expect(callerSuppliedHolder.exitCode).not.toBe(0)
      expect(await flatFileSnapshot(fence.root)).toEqual(retired)

      expect(cleanRetiredFence(fence).exitCode).not.toBe(0)
      expect(await flatFileSnapshot(fence.root)).toEqual(retired)

      const setAside = join(directory, "set-aside-candidate")
      await rename(fence.candidate, setAside)
      const withoutCandidate = await flatFileSnapshot(fence.root)
      expect(cleanRetiredFence(fence).exitCode).not.toBe(0)
      expect(await flatFileSnapshot(fence.root)).toEqual(withoutCandidate)
      await rename(setAside, fence.candidate)
    } finally {
      holder.kill()
      await holder.exited
    }
  },
)

test.skipIf(!linux)(
  "a real holder released over the retired fence leaves only its anchor, and cleanup converges that to the public pair, idempotently",
  async () => {
    const { fence } = await publicationFixture("clean-released", "2".repeat(32))
    const holder = await startHolder(fence)
    try {
      await expectRetiredFence(fence, holder, await retireByHand(fence))
      expect(await releaseHolder(holder)).toBe(0)
      expect((await readdir(fence.root)).sort()).toEqual(names(fence, [fence.gate, fence.anchor, fence.lock]))
      const before = await publicInodes(fence)

      expect(outcome(cleanRetiredFence(fence))).toEqual({ exitCode: 0, stdout: "clean-v1\n", stderr: "" })
      await expectPublicPair(fence, before)
      expect(outcome(cleanRetiredFence(fence))).toEqual({ exitCode: 0, stdout: "clean-v1\n", stderr: "" })
      await expectPublicPair(fence, before)
    } finally {
      holder.kill()
      await holder.exited
    }
  },
)

test.skipIf(!linux)(
  "a prevalidated old holder cannot claim the atomically tombstoned lock",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-provision-lock-seal-"))
    const persistentRoot = join(root, "persistent")
    const gate = join(root, "provision.gate")
    const lock = join(root, "provision.lock")
    const persistentGate = join(persistentRoot, "provision.gate")
    const passedValidation = join(root, "old-holder-validated")
    const oldToken = "1".repeat(32)
    const currentToken = "2".repeat(32)
    const oldCandidate = join(root, `provision.owner-${oldToken}`)
    const currentCandidate = join(root, `provision.owner-${currentToken}`)
    let oldHolder: ReturnType<typeof Bun.spawn> | undefined
    let currentHolder: ReturnType<typeof Bun.spawn> | undefined

    try {
      await mkdir(persistentRoot, { mode: 0o700 })
      await Promise.all([
        writeFile(gate, "", { mode: 0o600 }),
        writeFile(persistentGate, "", { mode: 0o600 }),
      ])
      currentHolder = Bun.spawn(
        [
          "sh",
          "-c",
          HOLD_TRANSACTION_LOCK,
          "tend-lock-holder",
          root,
          lock,
          expectedUid,
          currentToken,
          gate,
        ],
        { stdin: "pipe", stdout: "ignore", stderr: "pipe" },
      )
      await waitForPath(lock)

      oldHolder = Bun.spawn(
        [
          "/bin/sh",
          "-c",
          `set -eu
root=$1
gate=$2
lock=$3
expected_uid=$4
token=$5
passed=$6
candidate="$root/provision.owner-$token"
${ASSERT_EXACT_EMPTY_PROVISION_GATE}
: > "$passed"
IFS= read -r _ || true
exec 9<"$gate"
[ "/proc/$$/fd/9" -ef "$gate" ]
set -C
printf '%s %s %s\n' "$token" "$$" "$expected_uid" > "$candidate"
chmod 600 "$candidate"
if ! ln "$candidate" "$lock" 2>/dev/null; then
  rm -f -- "$candidate"
  exit 75
fi`,
          "tend-test-paused-old-holder",
          root,
          gate,
          lock,
          expectedUid,
          oldToken,
          passedValidation,
        ],
        { stdin: "pipe", stdout: "ignore", stderr: "pipe" },
      )

      await waitForPath(passedValidation)
      expect(await Bun.file(passedValidation).exists()).toBe(true)

      const publisher = Bun.spawn(
        [
          "/bin/sh",
          "-c",
          `set -eu
legacy_gate=$1
persistent_gate=$2
publisher=$3
shift 3
exec 9<"$legacy_gate"
exec 8<"$persistent_gate"
exec /bin/sh -c "$publisher" tend-test-seal-publisher "$@"`,
          "tend-test-exclusive-admission",
          gate,
          persistentGate,
          SEAL_LEGACY_PROVISION_GATE,
          root,
          lock,
          gate,
          expectedUid,
          currentToken,
          HOLD_TRANSACTION_LOCK,
          "/proc",
          persistentGate,
        ],
        { stdout: "pipe", stderr: "pipe" },
      )
      const [publisherExit, publisherStderr] = await Promise.all([
        publisher.exited,
        new Response(publisher.stderr).text(),
      ])
      expect({ publisherExit, publisherStderr }).toEqual({
        publisherExit: 0,
        publisherStderr: "",
      })

      const oldInput = oldHolder.stdin
      if (typeof oldInput !== "object" || oldInput === null) {
        throw new Error("The paused old holder lost its input.")
      }
      oldInput.end()

      expect(await oldHolder.exited).toBe(75)
      const currentInput = currentHolder.stdin
      if (typeof currentInput !== "object" || currentInput === null) {
        throw new Error("The current holder lost its custody input.")
      }
      currentInput.end()
      expect(await currentHolder.exited).toBe(0)
      expect(await readFile(lock, "utf8")).toBe(PROVISION_LOCK_SEAL_V1)
      expect(await readFile(gate, "utf8")).toBe(PROVISION_GATE_SEAL_V1)
      expect((await stat(lock)).nlink).toBe(1)
      expect(await Bun.file(oldCandidate).exists()).toBe(false)
      expect(await Bun.file(currentCandidate).exists()).toBe(false)
    } finally {
      currentHolder?.kill()
      oldHolder?.kill()
      await rm(root, { recursive: true, force: true })
    }
  },
)

describe.skipIf(!linux)("recovery of an interrupted seal's or cleanup's leftovers", () => {
  const abandoned = "d".repeat(32)
  const other = "e".repeat(32)
  const drained = 999995
  const recoveryFixture = async (label: string) => {
    const directory = await madeDirectory(label)
    const fence = legacyFence(join(directory, "legacy"), abandoned)
    const persistentGate = join(directory, "persistent", "provision.gate")
    await Promise.all([
      mkdir(fence.root, { mode: 0o700 }),
      mkdir(join(directory, "persistent"), { mode: 0o700 }),
    ])
    await writeFile(persistentGate, "", { mode: 0o600 })
    return { fence, persistentGate, otherFence: legacyFence(fence.root, other) }
  }
  const recover = (fence: LegacyFence, persistentGate: string) =>
    outcome(Bun.spawnSync([...legacyFenceResidueRecoveryCommand(
      { root: fence.root, lockPath: fence.lock, gatePath: fence.gate, uid: fence.uid }, persistentGate)]))
  const survey = (fence: LegacyFence) =>
    outcome(Bun.spawnSync([...legacyFenceResidueSurveyCommand({ root: fence.root, uid: fence.uid })]))
  const observeFresh = (fence: LegacyFence) => outcome(observeLegacyFence(fence.root, fence.uid, "f".repeat(32)))

  test("the survey names every leftover cutover file and nothing else", async () => {
    const { fence } = await recoveryFixture("survey")
    await writeTombstones(fence)
    await writeDrainedResidue(fence, drained, true)
    await writeFile(join(fence.root, "unrelated"), "", { mode: 0o600 })
    expect(survey(fence)).toEqual({
      exitCode: 0,
      stdout: `legacy-fence-residue-v1\nprovision.closing-${abandoned}\nprovision.gate.unsealed-${abandoned}\nprovision.owner-${abandoned}\n`,
      stderr: "",
    })
  })

  test("abandons a dead seal's temporaries beside the empty gate and leaves the gate itself alone", async () => {
    const { fence, persistentGate } = await recoveryFixture("pre-anchor")
    await writeEmptyGate(fence)
    await Promise.all([writeIncomingGate(fence), writeIncomingLock(fence)])
    const gate = (await stat(fence.gate)).ino
    expect(observeFresh(fence).exitCode).not.toBe(0)

    expect(recover(fence, persistentGate)).toEqual({ exitCode: 0, stdout: "recovered-v1\n", stderr: "" })
    expect(await readdir(fence.root)).toEqual(["provision.gate"])
    expect((await stat(fence.gate)).ino).toBe(gate)
    expect(observeFresh(fence)).toEqual({ exitCode: 0, stdout: "legacy-v1\n", stderr: "" })
  })

  test("removes a dead holder's orphan candidate, but leaves a stale lock for the lock's own recovery", async () => {
    const { fence, persistentGate, otherFence } = await recoveryFixture("orphans")
    await writeEmptyGate(fence)
    await writeFile(otherFence.candidate, holderLine(otherFence, drained), { mode: 0o600 })
    await writeHolderPair(fence, drained, false)
    await writeIncomingGate(fence)

    expect(recover(fence, persistentGate)).toEqual({ exitCode: 0, stdout: "recovered-v1\n", stderr: "" })
    expect((await readdir(fence.root)).sort()).toEqual(names(fence, [fence.gate, fence.lock, fence.candidate]))
    expect((await stat(fence.lock)).ino).toBe((await stat(fence.candidate)).ino)
  })

  test("cleans a crash between the seal and its cleanup to the exact retired pair", async () => {
    const { fence, persistentGate } = await recoveryFixture("post-seal")
    await writeTombstones(fence)
    await writeDrainedResidue(fence, drained, true)
    const before = await publicInodes(fence)

    expect(recover(fence, persistentGate)).toEqual({ exitCode: 0, stdout: "recovered-v1\n", stderr: "" })
    await expectPublicPair(fence, before)
    expect(observeFresh(fence)).toEqual({ exitCode: 0, stdout: "sealed-v1\n", stderr: "" })
  })

  test("abandons another dead seal's temporaries left before this one sealed, then cleans this one", async () => {
    const { fence, persistentGate, otherFence } = await recoveryFixture("both")
    await writeTombstones(fence)
    await writeDrainedResidue(fence, drained, false)
    await Promise.all([writeIncomingGate(otherFence), writeIncomingLock(otherFence)])
    const before = await publicInodes(fence)

    expect(recover(fence, persistentGate)).toEqual({ exitCode: 0, stdout: "recovered-v1\n", stderr: "" })
    await expectPublicPair(fence, before)
  })

  test("completes a dead seal's lock tombstone forward and cleans it, never back to the empty gate", async () => {
    const { fence, persistentGate } = await recoveryFixture("lock-sealed")
    await writeEmptyGate(fence)
    await anchorGate(fence)
    await Promise.all([
      writeFile(fence.lock, PROVISION_LOCK_SEAL_V1, { mode: 0o600 }),
      writeIncomingGate(fence),
      writeFile(fence.candidate, holderLine(fence, drained), { mode: 0o600 }),
    ])
    expect(outcome(observe(fence))).toEqual({ exitCode: 0, stdout: "lock-sealed-v1\n", stderr: "" })

    expect(recover(fence, persistentGate)).toEqual({ exitCode: 0, stdout: "recovered-v1\n", stderr: "" })
    expect((await readdir(fence.root)).sort()).toEqual(names(fence, [fence.gate, fence.lock]))
    expect(await readFile(fence.gate, "utf8")).toBe(PROVISION_GATE_SEAL_V1)
    expect(await readFile(fence.lock, "utf8")).toBe(PROVISION_LOCK_SEAL_V1)
  })

  test("leaves leftovers whose token a running process still names untouched, and refuses", async () => {
    const { fence, persistentGate } = await recoveryFixture("live")
    await writeTombstones(fence)
    await writeDrainedResidue(fence, drained, false)
    const owner = Bun.spawn(["sh", "-c", "IFS= read -r _ || true", "tend-test-live-owner", abandoned], { stdin: "pipe", stdout: "ignore", stderr: "ignore" })
    try {
      const before = await flatFileSnapshot(fence.root)
      expect(recover(fence, persistentGate).exitCode).not.toBe(0)
      expect(await flatFileSnapshot(fence.root)).toEqual(before)
    } finally {
      owner.kill()
      await owner.exited
    }
  })

  test("refuses two anchored tokens without touching either", async () => {
    const { fence, persistentGate, otherFence } = await recoveryFixture("two-anchors")
    await writeTombstones(fence)
    await writeDrainedResidue(fence, drained, false)
    await writeDrainedResidue(otherFence, drained, false)
    const before = await flatFileSnapshot(fence.root)
    expect(recover(fence, persistentGate).exitCode).not.toBe(0)
    expect(await flatFileSnapshot(fence.root)).toEqual(before)
  })

  test("leaves a live token's incoming temporaries untouched, and refuses", async () => {
    const { fence, persistentGate, otherFence } = await recoveryFixture("live-incoming")
    await writeEmptyGate(fence)
    await Promise.all([writeIncomingGate(otherFence), writeIncomingLock(otherFence)])
    const owner = Bun.spawn(["sh", "-c", "IFS= read -r _ || true", "tend-test-live-seal", other], { stdin: "pipe", stdout: "ignore", stderr: "ignore" })
    try {
      const before = await flatFileSnapshot(fence.root)
      expect(recover(fence, persistentGate).exitCode).not.toBe(0)
      expect(await flatFileSnapshot(fence.root)).toEqual(before)
    } finally {
      owner.kill()
      await owner.exited
    }
  })

  test("refusing two anchored tokens still abandons a dead seal's temporaries listed before them", async () => {
    const { fence, persistentGate, otherFence } = await recoveryFixture("two-anchors-after-abandoned")
    const deadSeal = legacyFence(fence.root, "a".repeat(32))
    await writeTombstones(fence)
    await writeDrainedResidue(fence, drained, false)
    await writeDrainedResidue(otherFence, drained, false)
    await Promise.all([writeIncomingGate(deadSeal), writeIncomingLock(deadSeal)])
    const deadSealNames = names(deadSeal, [deadSeal.gateIncoming, deadSeal.lockIncoming])
    const anchors = (await flatFileSnapshot(fence.root)).filter(file => !deadSealNames.includes(file.name))
    expect(recover(fence, persistentGate).exitCode).not.toBe(0)
    expect(await flatFileSnapshot(fence.root)).toEqual(anchors)
  })

  test("leaves a temporary with a foreign body untouched, and refuses", async () => {
    const { fence, persistentGate } = await recoveryFixture("foreign")
    await writeEmptyGate(fence)
    await writeIncomingGate(fence, "foreign\n")
    const before = await flatFileSnapshot(fence.root)
    expect(recover(fence, persistentGate).exitCode).not.toBe(0)
    expect(await flatFileSnapshot(fence.root)).toEqual(before)
  })
})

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
  OBSERVE_LEGACY_PROVISION_FENCE,
  PROVISION_GATE_SEAL_V1,
  PROVISION_LOCK_SEAL_V1,
  RECONSTRUCT_RETIRED_LEGACY_PROVISION_FENCE,
  SEAL_LEGACY_PROVISION_GATE,
} from "./provision-gate-seal"
import { HOLD_TRANSACTION_LOCK } from "./provision-lock-holder"
import {
  expectRetiredFence,
  type LegacyFence,
  legacyFence,
  releaseHolder,
  retireByHand,
  startHolder,
  waitForPath,
} from "./test-support/provision-fence"

/* The Linux cases run the real provision shell scripts, and every process
   they fork is real time on a loaded machine: a script forks once per
   `stat`, and the observer alone forks a few dozen times. So each case runs
   the script its behaviour needs, once, on a topology stood by hand. The
   hand-stood retired fence is the one the real publisher is held to
   (expectRetiredFence), every topology the observer is asked about in
   passing is a row of its own table below, and a script's own last proof
   before it prints (`[ "$(observe)" = sealed-v1 ]`) is not run again
   beside it. */

const linux = process.platform === "linux"

/** Every directory a case makes, removed once the case ends. */
const made: string[] = []
afterEach(async () => {
  await Promise.all(made.splice(0).map((path) => rm(path, { recursive: true, force: true })))
})

const madeDirectory = async (label: string): Promise<string> => {
  const directory = await mkdtemp(join(tmpdir(), `tend-fence-${label}-`))
  made.push(directory)
  return directory
}

/** A fresh private legacy provision root, named for `token`. */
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

const outcome = (result: ReturnType<typeof Bun.spawnSync>) => ({
  exitCode: result.exitCode,
  stdout: result.stdout?.toString(),
  stderr: result.stderr?.toString(),
})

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

/** Only the permanent public pair stands, on the inodes it had before. */
const expectPublicPair = async (
  fence: LegacyFence,
  inodes: Awaited<ReturnType<typeof publicInodes>>,
): Promise<void> => {
  expect((await readdir(fence.root)).sort()).toEqual(names(fence, [fence.gate, fence.lock]))
  expect(await publicInodes(fence)).toEqual(inodes)
  expect(await readFile(fence.gate, "utf8")).toBe(PROVISION_GATE_SEAL_V1)
  expect(await readFile(fence.lock, "utf8")).toBe(PROVISION_LOCK_SEAL_V1)
}

/* Topology writers: each stands one part of a crash-visible fence. */

/** A holder's ownership line; a drained holder's pid is any it once had. */
const holderLine = (fence: LegacyFence, pid: number): string =>
  `${fence.token} ${pid} ${fence.uid}\n`

const writeEmptyGate = (fence: LegacyFence) =>
  writeFile(fence.gate, "", { mode: 0o600 })

const writeIncomingGate = (fence: LegacyFence, body = PROVISION_GATE_SEAL_V1) =>
  writeFile(fence.gateIncoming, body, { mode: 0o600 })

const writeIncomingLock = (fence: LegacyFence) =>
  writeFile(fence.lockIncoming, PROVISION_LOCK_SEAL_V1, { mode: 0o600 })

/** A holder's candidate linked as the lock, and its closing marker. */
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

/** The two public tombstones: the permanent retired pair. */
const writeTombstones = (fence: LegacyFence) =>
  Promise.all([
    writeFile(fence.gate, PROVISION_GATE_SEAL_V1, { mode: 0o600 }),
    writeFile(fence.lock, PROVISION_LOCK_SEAL_V1, { mode: 0o600 }),
  ])

/** What a drained holder leaves under the tombstones: the retired anchor,
 *  its candidate, and — if it was closing — its closing marker. */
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

/** Whether `path` is held exclusively: a shared lock on it is refused. */
const heldExclusively = async (path: string): Promise<boolean> => {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (Bun.spawnSync(["flock", "-n", "-s", path, "true"]).exitCode !== 0) return true
    await Bun.sleep(5)
  }
  return false
}

/** A reader of the persistent gate that holds it shared until its input
 *  ends; resolves once it holds it. */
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

/** A legacy root and a separate persistent root, each private with its
 *  empty gate, as the publisher and the cleanup meet them. */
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

/** SEAL_LEGACY_PROVISION_GATE with its two gates inherited on 9 and 8, as
 *  exclusive admission hands them over. */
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

  /* Every exact boundary, each on its own root: the answer, and the root
     untouched. */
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

  /* Every conflict fails closed: no answer, and the root untouched. */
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
    const expectedUid = String(process.getuid?.() ?? 0)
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
      let legacyIsExclusive = false
      for (let attempt = 0; attempt < 200; attempt += 1) {
        legacyIsExclusive =
          Bun.spawnSync(["flock", "-n", "-s", gate, "true"]).exitCode !== 0
        if (legacyIsExclusive) break
        await Bun.sleep(5)
      }
      expect(legacyIsExclusive).toBe(true)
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
    const expectedUid = String(process.getuid?.() ?? 0)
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
    const expectedUid = String(process.getuid?.() ?? 0)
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
    const expectedUid = String(process.getuid?.() ?? 0)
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
      let legacyIsExclusive = false
      for (let attempt = 0; attempt < 200; attempt += 1) {
        legacyIsExclusive =
          Bun.spawnSync(["flock", "-n", "-s", gate, "true"]).exitCode !== 0
        if (legacyIsExclusive) break
        await Bun.sleep(5)
      }
      expect(legacyIsExclusive).toBe(true)

      const holderInput = holder.stdin
      if (typeof holderInput !== "object" || holderInput === null) {
        throw new Error("The real holder lost its custody input.")
      }
      holderInput.end()
      await waitForPath(closing)
      expect(
        await Promise.race([
          holder.exited.then(() => "exited" as const),
          Bun.sleep(100).then(() => "blocked" as const),
        ]),
      ).toBe("blocked")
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
      /* What the closing holder leaves under the tombstones: its anchor,
         candidate and closing marker, which the observer answers sealed-v1
         and the cleanup converges (both tables stand exactly this). */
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

  /* A drained holder's residue under the tombstones converges to the public
     pair, whose inodes it never touches. (The anchor alone, and running
     again over the public pair, are the real holder's case below.) */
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
      String(process.getuid?.() ?? 0),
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
    /* The pair as reconstruction stands it (the case above holds it to that). */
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
    const expectedUid = String(process.getuid?.() ?? 0)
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
    const expectedUid = String(process.getuid?.() ?? 0)
    let blocker: ReturnType<typeof Bun.spawn> | undefined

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
        const invalid = Bun.spawn(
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
        const outcome = await Promise.race([
          invalid.exited.then((exitCode) => ({ kind: "exit" as const, exitCode })),
          Bun.sleep(500).then(() => ({ kind: "timeout" as const })),
        ])
        if (outcome.kind === "timeout") invalid.kill()
        expect(outcome.kind).toBe("exit")
        if (outcome.kind === "exit") expect(outcome.exitCode).not.toBe(0)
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
      /* Legacy taken exclusively, the publisher waits on the persistent
         gate and has published nothing. */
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

      /* Set outside the root, where no inventory counts it: the live
         holder alone must stop the cleanup. */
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
    const expectedUid = String(process.getuid?.() ?? 0)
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

      for (let attempt = 0; attempt < 200; attempt += 1) {
        if (await Bun.file(passedValidation).exists()) break
        await Bun.sleep(5)
      }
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

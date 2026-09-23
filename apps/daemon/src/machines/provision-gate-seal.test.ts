import { expect, setDefaultTimeout, test } from "bun:test"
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

/* The Linux cases here run the real provision shell scripts: each forks and
   execs a few hundred processes (stat, cmp, flock, sync; the post-seal case
   alone is ~600 execs) through a blocking spawnSync. Alone they take 1-2.5 s;
   beside the other four shards of `bun run test` on a 4-CPU machine the same
   work passed Bun's 5 s default. The budget is for that workload — nothing
   here waits on a clock — and a spawnSync that ran past it could not be
   interrupted anyway, so the default only turned slow into failed. */
setDefaultTimeout(20_000)

const waitForPath = async (path: string): Promise<void> => {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (await Bun.file(path).exists()) return
    await Bun.sleep(5)
  }
  throw new Error(`Timed out waiting for ${path}`)
}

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

test("the version-one retired legacy fence has two exact public bodies", () => {
  expect(PROVISION_GATE_SEAL_V1).toBe("tend-provision-gate-sealed-v1\n")
  expect(Buffer.byteLength(PROVISION_GATE_SEAL_V1)).toBe(30)
  expect(PROVISION_LOCK_SEAL_V1).toBe("tend-provision-lock-sealed-v1\n")
  expect(Buffer.byteLength(PROVISION_LOCK_SEAL_V1)).toBe(30)
})

test.skipIf(process.platform !== "linux")(
  "only the committed public fence is adoptable after a lost response",
  async () => {
    const preparedRoot = await mkdtemp(join(tmpdir(), "tend-observe-prepared-"))
    const committedRoot = await mkdtemp(join(tmpdir(), "tend-observe-committed-"))
    const token = "4".repeat(32)
    const expectedUid = String(process.getuid?.() ?? 0)
    const holderBody = `${token} 999999 ${expectedUid}\n`

    try {
      const preparedGate = join(preparedRoot, "provision.gate")
      const preparedCandidate = join(preparedRoot, `provision.owner-${token}`)
      await writeFile(preparedGate, "", { mode: 0o600 })
      await writeFile(preparedCandidate, holderBody, { mode: 0o600 })
      await link(preparedCandidate, join(preparedRoot, "provision.lock"))
      await writeFile(
        join(preparedRoot, `provision.gate.sealed-v1.incoming-${token}`),
        PROVISION_GATE_SEAL_V1,
        { mode: 0o600 },
      )
      await writeFile(
        join(preparedRoot, `provision.lock.sealed-v1.incoming-${token}`),
        PROVISION_LOCK_SEAL_V1,
        { mode: 0o600 },
      )

      const committedGate = join(committedRoot, "provision.gate")
      const committedAnchor = join(
        committedRoot,
        `provision.gate.unsealed-${token}`,
      )
      const committedCandidate = join(
        committedRoot,
        `provision.owner-${token}`,
      )
      await writeFile(committedGate, PROVISION_GATE_SEAL_V1, { mode: 0o600 })
      await writeFile(join(committedRoot, "provision.lock"), PROVISION_LOCK_SEAL_V1, {
        mode: 0o600,
      })
      await writeFile(committedAnchor, "", { mode: 0o600 })
      await writeFile(committedCandidate, holderBody, { mode: 0o600 })
      await writeFile(
        join(committedRoot, `provision.closing-${token}`),
        holderBody,
        { mode: 0o600 },
      )

      const preparedBefore = await flatFileSnapshot(preparedRoot)
      const committedBefore = await flatFileSnapshot(committedRoot)
      const prepared = observeLegacyFence(preparedRoot, expectedUid, token)
      const committed = observeLegacyFence(committedRoot, expectedUid, token)

      expect({
        exitCode: prepared.exitCode,
        stdout: prepared.stdout?.toString(),
        stderr: prepared.stderr?.toString(),
      }).toEqual({ exitCode: 0, stdout: "prepared-v1\n", stderr: "" })
      expect({
        exitCode: committed.exitCode,
        stdout: committed.stdout?.toString(),
        stderr: committed.stderr?.toString(),
      }).toEqual({ exitCode: 0, stdout: "sealed-v1\n", stderr: "" })
      expect(await flatFileSnapshot(preparedRoot)).toEqual(preparedBefore)
      expect(await flatFileSnapshot(committedRoot)).toEqual(committedBefore)
    } finally {
      await Promise.all([
        rm(preparedRoot, { recursive: true, force: true }),
        rm(committedRoot, { recursive: true, force: true }),
      ])
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "the observer classifies every exact boundary and leaves conflicts inert",
  async () => {
    const token = "5".repeat(32)
    const otherToken = "6".repeat(32)
    const expectedUid = String(process.getuid?.() ?? 0)
    const holderBody = `${token} 999998 ${expectedUid}\n`
    const roots: string[] = []
    const makeRoot = async (label: string): Promise<string> => {
      const root = await mkdtemp(join(tmpdir(), `tend-observe-${label}-`))
      roots.push(root)
      return root
    }
    const pathFor = (root: string, name: string): string => join(root, name)
    const writeEmptyGate = (root: string) =>
      writeFile(pathFor(root, "provision.gate"), "", { mode: 0o600 })
    const writeIncomingGate = (root: string, body = PROVISION_GATE_SEAL_V1) =>
      writeFile(
        pathFor(root, `provision.gate.sealed-v1.incoming-${token}`),
        body,
        { mode: 0o600 },
      )
    const writeIncomingLock = (root: string) =>
      writeFile(
        pathFor(root, `provision.lock.sealed-v1.incoming-${token}`),
        PROVISION_LOCK_SEAL_V1,
        { mode: 0o600 },
      )
    const writeHolderPair = async (root: string, withClosing = false) => {
      const candidate = pathFor(root, `provision.owner-${token}`)
      await writeFile(candidate, holderBody, { mode: 0o600 })
      await link(candidate, pathFor(root, "provision.lock"))
      if (withClosing) {
        await writeFile(pathFor(root, `provision.closing-${token}`), holderBody, {
          mode: 0o600,
        })
      }
    }
    const anchorGate = async (root: string) =>
      link(
        pathFor(root, "provision.gate"),
        pathFor(root, `provision.gate.unsealed-${token}`),
      )

    try {
      const missing = await makeRoot("missing")

      const legacy = await makeRoot("legacy")
      await writeEmptyGate(legacy)

      const gateTemp = await makeRoot("gate-temp")
      await writeEmptyGate(gateTemp)
      await writeIncomingGate(gateTemp)

      const prepared = await makeRoot("prepared")
      await writeEmptyGate(prepared)
      await writeHolderPair(prepared)
      await Promise.all([writeIncomingGate(prepared), writeIncomingLock(prepared)])

      const anchored = await makeRoot("anchored")
      await writeEmptyGate(anchored)
      await writeHolderPair(anchored, true)
      await Promise.all([writeIncomingGate(anchored), writeIncomingLock(anchored)])
      await anchorGate(anchored)

      const lockSealed = await makeRoot("lock-sealed")
      await writeEmptyGate(lockSealed)
      await anchorGate(lockSealed)
      await writeFile(pathFor(lockSealed, "provision.lock"), PROVISION_LOCK_SEAL_V1, {
        mode: 0o600,
      })
      await writeIncomingGate(lockSealed)
      await writeFile(pathFor(lockSealed, `provision.owner-${token}`), holderBody, {
        mode: 0o600,
      })
      await writeFile(pathFor(lockSealed, `provision.closing-${token}`), holderBody, {
        mode: 0o600,
      })

      const sealed = await makeRoot("sealed")
      await writeFile(pathFor(sealed, "provision.gate"), PROVISION_GATE_SEAL_V1, {
        mode: 0o600,
      })
      await writeFile(pathFor(sealed, "provision.lock"), PROVISION_LOCK_SEAL_V1, {
        mode: 0o600,
      })

      const exactCases = [
        [missing, "missing-v1\n"],
        [legacy, "legacy-v1\n"],
        [gateTemp, "prepared-v1\n"],
        [prepared, "prepared-v1\n"],
        [anchored, "anchored-v1\n"],
        [lockSealed, "lock-sealed-v1\n"],
        [sealed, "sealed-v1\n"],
      ] as const
      for (const [root, stdout] of exactCases) {
        const before = await flatFileSnapshot(root)
        const answer = observeLegacyFence(root, expectedUid, token)
        expect({
          exitCode: answer.exitCode,
          stdout: answer.stdout?.toString(),
          stderr: answer.stderr?.toString(),
        }).toEqual({ exitCode: 0, stdout, stderr: "" })
        expect(await flatFileSnapshot(root)).toEqual(before)
      }

      const missingTombstone = await makeRoot("missing-tombstone")
      await writeFile(
        pathFor(missingTombstone, "provision.gate"),
        PROVISION_GATE_SEAL_V1,
        { mode: 0o600 },
      )

      const malformedTemp = await makeRoot("malformed-temp")
      await writeEmptyGate(malformedTemp)
      await writeIncomingGate(malformedTemp, "foreign\n")

      const multipleTokens = await makeRoot("multiple-tokens")
      await writeEmptyGate(multipleTokens)
      await writeIncomingGate(multipleTokens)
      await writeFile(
        pathFor(multipleTokens, `provision.owner-${otherToken}`),
        `${otherToken} 999997 ${expectedUid}\n`,
        { mode: 0o600 },
      )

      const reconstructionResidue = await makeRoot("reconstruction-residue")
      await writeFile(
        pathFor(reconstructionResidue, "provision.gate"),
        PROVISION_GATE_SEAL_V1,
        { mode: 0o600 },
      )
      await writeFile(
        pathFor(reconstructionResidue, "provision.lock"),
        PROVISION_LOCK_SEAL_V1,
        { mode: 0o600 },
      )
      await writeFile(
        pathFor(reconstructionResidue, "provision.gate.sealed-v1.reconstructing"),
        PROVISION_GATE_SEAL_V1,
        { mode: 0o600 },
      )

      const hardLinkedTombstone = await makeRoot("hard-linked-tombstone")
      await writeFile(
        pathFor(hardLinkedTombstone, "provision.gate"),
        PROVISION_GATE_SEAL_V1,
        { mode: 0o600 },
      )
      await writeFile(
        pathFor(hardLinkedTombstone, "provision.lock"),
        PROVISION_LOCK_SEAL_V1,
        { mode: 0o600 },
      )
      await link(
        pathFor(hardLinkedTombstone, "provision.lock"),
        pathFor(hardLinkedTombstone, "foreign-lock-link"),
      )

      const wrongGateMode = await makeRoot("wrong-gate-mode")
      await writeFile(pathFor(wrongGateMode, "provision.gate"), PROVISION_GATE_SEAL_V1, {
        mode: 0o600,
      })
      await writeFile(pathFor(wrongGateMode, "provision.lock"), PROVISION_LOCK_SEAL_V1, {
        mode: 0o600,
      })
      await chmod(pathFor(wrongGateMode, "provision.gate"), 0o644)

      const wrongLockMode = await makeRoot("wrong-lock-mode")
      await writeFile(pathFor(wrongLockMode, "provision.gate"), PROVISION_GATE_SEAL_V1, {
        mode: 0o600,
      })
      await writeFile(pathFor(wrongLockMode, "provision.lock"), PROVISION_LOCK_SEAL_V1, {
        mode: 0o600,
      })
      await chmod(pathFor(wrongLockMode, "provision.lock"), 0o644)

      const symlinkGate = await makeRoot("symlink-gate")
      await writeFile(pathFor(symlinkGate, "foreign-gate-target"), PROVISION_GATE_SEAL_V1, {
        mode: 0o600,
      })
      await symlink(
        pathFor(symlinkGate, "foreign-gate-target"),
        pathFor(symlinkGate, "provision.gate"),
      )
      await writeFile(pathFor(symlinkGate, "provision.lock"), PROVISION_LOCK_SEAL_V1, {
        mode: 0o600,
      })

      const hardLinkedGate = await makeRoot("hard-linked-gate")
      await writeFile(
        pathFor(hardLinkedGate, "provision.gate"),
        PROVISION_GATE_SEAL_V1,
        { mode: 0o600 },
      )
      await writeFile(
        pathFor(hardLinkedGate, "provision.lock"),
        PROVISION_LOCK_SEAL_V1,
        { mode: 0o600 },
      )
      await link(
        pathFor(hardLinkedGate, "provision.gate"),
        pathFor(hardLinkedGate, "foreign-gate-link"),
      )

      const wrongGateBody = await makeRoot("wrong-gate-body")
      await writeFile(pathFor(wrongGateBody, "provision.gate"), "foreign\n", {
        mode: 0o600,
      })
      await writeFile(
        pathFor(wrongGateBody, "provision.lock"),
        PROVISION_LOCK_SEAL_V1,
        { mode: 0o600 },
      )

      for (const root of [
        missingTombstone,
        malformedTemp,
        multipleTokens,
        reconstructionResidue,
        hardLinkedTombstone,
        wrongGateMode,
        wrongLockMode,
        symlinkGate,
        hardLinkedGate,
        wrongGateBody,
      ]) {
        const before = await flatFileSnapshot(root)
        const answer = observeLegacyFence(root, expectedUid, token)
        expect(answer.exitCode).not.toBe(0)
        expect(answer.stdout?.toString()).toBe("")
        expect(await flatFileSnapshot(root)).toEqual(before)
      }
    } finally {
      await Promise.all(
        roots.map((root) => rm(root, { recursive: true, force: true })),
      )
    }
  },
)

test.skipIf(process.platform !== "linux")(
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
      expect(
        observeLegacyFence(root, expectedUid, token).stdout?.toString(),
      ).toBe("lock-sealed-v1\n")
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
      expect(
        observeLegacyFence(root, expectedUid, token).stdout?.toString(),
      ).toBe("sealed-v1\n")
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

test.skipIf(process.platform !== "linux")(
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

test.skipIf(process.platform !== "linux")(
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
      expect(
        observeLegacyFence(root, expectedUid, token).stdout?.toString(),
      ).toBe("anchored-v1\n")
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
      expect(
        observeLegacyFence(root, expectedUid, token).stdout?.toString(),
      ).toBe("sealed-v1\n")
    } finally {
      await Promise.all([
        rm(root, { recursive: true, force: true }),
        rm(persistentRoot, { recursive: true, force: true }),
      ])
    }
  },
)

test.skipIf(process.platform !== "linux")(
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
      expect(
        observeLegacyFence(root, expectedUid, token).stdout?.toString(),
      ).toBe("anchored-v1\n")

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
      expect(
        observeLegacyFence(root, expectedUid, token).stdout?.toString(),
      ).toBe("sealed-v1\n")

      const beforeCleanup = await flatFileSnapshot(root)
      const cleaned = Bun.spawnSync([
        "sh",
        "-c",
        CLEAN_RETIRED_LEGACY_PROVISION_FENCE,
        "tend-test-refuse-live-anchor-residue",
        root,
        lock,
        gate,
        expectedUid,
        token,
        "/proc",
      ])
      expect(beforeCleanup.some((entry) => entry.name.includes("closing"))).toBe(
        true,
      )
      expect({
        exitCode: cleaned.exitCode,
        stdout: cleaned.stdout?.toString(),
        stderr: cleaned.stderr?.toString(),
      }).toEqual({ exitCode: 0, stdout: "clean-v1\n", stderr: "" })
      expect(await Bun.file(anchor).exists()).toBe(false)
      expect(await Bun.file(candidate).exists()).toBe(false)
      expect(await Bun.file(closing).exists()).toBe(false)
      expect(await readFile(gate, "utf8")).toBe(PROVISION_GATE_SEAL_V1)
      expect(await readFile(lock, "utf8")).toBe(PROVISION_LOCK_SEAL_V1)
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

test.skipIf(process.platform !== "linux")(
  "retired-fence cleanup converges crash residue and leaves ambiguity inert",
  async () => {
    const token = "b".repeat(32)
    const otherToken = "c".repeat(32)
    const expectedUid = String(process.getuid?.() ?? 0)
    const roots: string[] = []
    const makeSealedRoot = async (
      label: string,
      withCandidate = true,
    ): Promise<string> => {
      const root = await mkdtemp(join(tmpdir(), `tend-clean-${label}-`))
      roots.push(root)
      await Promise.all([
        writeFile(join(root, "provision.gate"), PROVISION_GATE_SEAL_V1, {
          mode: 0o600,
        }),
        writeFile(join(root, "provision.lock"), PROVISION_LOCK_SEAL_V1, {
          mode: 0o600,
        }),
        writeFile(join(root, `provision.gate.unsealed-${token}`), "", {
          mode: 0o600,
        }),
        ...(withCandidate
          ? [
              writeFile(
                join(root, `provision.owner-${token}`),
                `${token} 999997 ${expectedUid}\n`,
                { mode: 0o600 },
              ),
            ]
          : []),
      ])
      return root
    }
    const clean = (root: string): ReturnType<typeof Bun.spawnSync> =>
      Bun.spawnSync([
        "sh",
        "-c",
        CLEAN_RETIRED_LEGACY_PROVISION_FENCE,
        "tend-test-clean-retired-crash-residue",
        root,
        join(root, "provision.lock"),
        join(root, "provision.gate"),
        expectedUid,
        token,
        "/proc",
      ])
    const outcome = (result: ReturnType<typeof Bun.spawnSync>) => ({
      exitCode: result.exitCode,
      stdout: result.stdout?.toString(),
      stderr: result.stderr?.toString(),
    })

    try {
      const candidateOnlyRoot = await makeSealedRoot("candidate-only")
      expect(
        observeLegacyFence(candidateOnlyRoot, expectedUid, token).stdout?.toString(),
      ).toBe("sealed-v1\n")

      expect(outcome(clean(candidateOnlyRoot))).toEqual({
        exitCode: 0,
        stdout: "clean-v1\n",
        stderr: "",
      })

      const anchorOnlyRoot = await makeSealedRoot("anchor-only", false)
      const publicInodes = {
        gate: (await stat(join(anchorOnlyRoot, "provision.gate"))).ino,
        lock: (await stat(join(anchorOnlyRoot, "provision.lock"))).ino,
      }

      expect(outcome(clean(anchorOnlyRoot))).toEqual({
        exitCode: 0,
        stdout: "clean-v1\n",
        stderr: "",
      })
      expect((await readdir(anchorOnlyRoot)).sort()).toEqual([
        "provision.gate",
        "provision.lock",
      ])
      expect({
        gate: (await stat(join(anchorOnlyRoot, "provision.gate"))).ino,
        lock: (await stat(join(anchorOnlyRoot, "provision.lock"))).ino,
      }).toEqual(publicInodes)
      expect(outcome(clean(anchorOnlyRoot))).toEqual({
        exitCode: 0,
        stdout: "clean-v1\n",
        stderr: "",
      })
      expect((await readdir(candidateOnlyRoot)).sort()).toEqual([
        "provision.gate",
        "provision.lock",
      ])
      expect(outcome(clean(candidateOnlyRoot))).toEqual({
        exitCode: 0,
        stdout: "clean-v1\n",
        stderr: "",
      })

      const ambiguousRoot = await makeSealedRoot("ambiguous")
      await writeFile(
        join(ambiguousRoot, `provision.owner-${otherToken}`),
        `${otherToken} 999996 ${expectedUid}\n`,
        { mode: 0o600 },
      )
      const before = await flatFileSnapshot(ambiguousRoot)

      expect(clean(ambiguousRoot).exitCode).not.toBe(0)
      expect(await flatFileSnapshot(ambiguousRoot)).toEqual(before)
    } finally {
      await Promise.all(
        roots.map((root) => rm(root, { recursive: true, force: true })),
      )
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "persistent authority reconstructs the retired pair lock-first and idempotently",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-reconstruct-fence-"))
    const foreignRoot = await mkdtemp(join(tmpdir(), "tend-refuse-fence-"))
    const malformedRoot = await mkdtemp(join(tmpdir(), "tend-malformed-fence-"))
    const earlyGateRoot = await mkdtemp(join(tmpdir(), "tend-early-gate-fence-"))
    const gate = join(root, "provision.gate")
    const lock = join(root, "provision.lock")
    const foreignGate = join(foreignRoot, "provision.gate")
    const foreignLock = join(foreignRoot, "provision.lock")
    const malformedGateIncoming = join(
      malformedRoot,
      "provision.gate.sealed-v1.reconstructing",
    )
    const malformedLock = join(malformedRoot, "provision.lock")
    const earlyGateIncoming = join(
      earlyGateRoot,
      "provision.gate.sealed-v1.reconstructing",
    )
    const earlyLock = join(earlyGateRoot, "provision.lock")
    const expectedUid = String(process.getuid?.() ?? 0)
    const reconstruct = (targetRoot: string, targetGate: string, targetLock: string) =>
      Bun.spawnSync([
        "sh",
        "-c",
        RECONSTRUCT_RETIRED_LEGACY_PROVISION_FENCE,
        "tend-test-reconstruct-retired-fence",
        targetRoot,
        targetLock,
        targetGate,
        expectedUid,
      ])

    try {
      const first = reconstruct(root, gate, lock)
      expect({ exitCode: first.exitCode, stdout: first.stdout?.toString() })
        .toEqual({ exitCode: 0, stdout: "reconstructed-v1\n" })
      expect(await readFile(lock, "utf8")).toBe(PROVISION_LOCK_SEAL_V1)
      expect(await readFile(gate, "utf8")).toBe(PROVISION_GATE_SEAL_V1)
      const firstLock = await stat(lock)
      const firstGate = await stat(gate)

      const adopted = reconstruct(root, gate, lock)
      expect(adopted.exitCode).toBe(0)
      expect((await stat(lock)).ino).toBe(firstLock.ino)
      expect((await stat(gate)).ino).toBe(firstGate.ino)

      const lockIncoming = join(
        root,
        "provision.lock.sealed-v1.reconstructing",
      )
      await link(lock, lockIncoming)
      expect((await stat(lock)).nlink).toBe(2)
      expect(reconstruct(root, gate, lock).exitCode).toBe(0)
      expect((await stat(lock)).ino).toBe(firstLock.ino)
      expect((await stat(lock)).nlink).toBe(1)
      expect(await Bun.file(lockIncoming).exists()).toBe(false)

      const gateIncoming = join(
        root,
        "provision.gate.sealed-v1.reconstructing",
      )
      await link(gate, gateIncoming)
      expect((await stat(gate)).nlink).toBe(2)
      expect(reconstruct(root, gate, lock).exitCode).toBe(0)
      expect((await stat(gate)).ino).toBe(firstGate.ino)
      expect((await stat(gate)).nlink).toBe(1)
      expect(await Bun.file(gateIncoming).exists()).toBe(false)

      await rm(gate)
      const repaired = reconstruct(root, gate, lock)
      expect(repaired.exitCode).toBe(0)
      expect((await stat(lock)).ino).toBe(firstLock.ino)
      expect(await readFile(gate, "utf8")).toBe(PROVISION_GATE_SEAL_V1)

      await writeFile(foreignGate, "", { mode: 0o600 })
      const refused = reconstruct(foreignRoot, foreignGate, foreignLock)
      expect(refused.exitCode).not.toBe(0)
      expect(await readFile(foreignGate, "utf8")).toBe("")
      expect(await Bun.file(foreignLock).exists()).toBe(false)

      await writeFile(malformedGateIncoming, "foreign\n", { mode: 0o600 })
      expect(
        reconstruct(
          malformedRoot,
          join(malformedRoot, "provision.gate"),
          malformedLock,
        ).exitCode,
      ).not.toBe(0)
      expect(await Bun.file(malformedLock).exists()).toBe(false)
      expect(await readFile(malformedGateIncoming, "utf8")).toBe("foreign\n")

      await writeFile(earlyGateIncoming, PROVISION_GATE_SEAL_V1, {
        mode: 0o600,
      })
      expect(
        reconstruct(
          earlyGateRoot,
          join(earlyGateRoot, "provision.gate"),
          earlyLock,
        ).exitCode,
      ).not.toBe(0)
      expect(await Bun.file(earlyLock).exists()).toBe(false)
      expect(await readFile(earlyGateIncoming, "utf8")).toBe(
        PROVISION_GATE_SEAL_V1,
      )
    } finally {
      await Promise.all([
        rm(root, { recursive: true, force: true }),
        rm(foreignRoot, { recursive: true, force: true }),
        rm(malformedRoot, { recursive: true, force: true }),
        rm(earlyGateRoot, { recursive: true, force: true }),
      ])
    }
  },
)

test.skipIf(process.platform !== "linux")(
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

test.skipIf(process.platform !== "linux")(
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

test.skipIf(process.platform !== "linux")(
  "the real publisher leaves an exact retired fence after holder cleanup",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-publish-legacy-seal-"))
    const persistentRoot = join(root, "persistent")
    const gate = join(root, "provision.gate")
    const lock = join(root, "provision.lock")
    const persistentGate = join(persistentRoot, "provision.gate")
    const token = "2".repeat(32)
    const candidate = join(root, `provision.owner-${token}`)
    const anchor = join(root, `provision.gate.unsealed-${token}`)
    const persistentBlockerReady = join(root, "persistent-blocker-ready")
    const expectedUid = String(process.getuid?.() ?? 0)
    const holderScript = HOLD_TRANSACTION_LOCK
    let holder: ReturnType<typeof Bun.spawn> | undefined
    let persistentBlocker: ReturnType<typeof Bun.spawn> | undefined

    try {
      await mkdir(persistentRoot, { mode: 0o700 })
      await Promise.all([
        writeFile(gate, "", { mode: 0o600 }),
        writeFile(persistentGate, "", { mode: 0o600 }),
      ])
      holder = Bun.spawn(
        [
          "sh",
          "-c",
          holderScript,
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

      persistentBlocker = Bun.spawn(
        [
          "flock",
          "-s",
          persistentGate,
          "sh",
          "-c",
          ': > "$1"; IFS= read -r _ || true',
          "tend-test-persistent-blocker",
          persistentBlockerReady,
        ],
        { stdin: "pipe", stdout: "ignore", stderr: "pipe" },
      )
      await waitForPath(persistentBlockerReady)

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
          token,
          holderScript,
          "/proc",
          persistentGate,
        ],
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
      expect(await readFile(lock, "utf8")).not.toBe(PROVISION_LOCK_SEAL_V1)
      expect(await Bun.file(anchor).exists()).toBe(false)

      const blockerInput = persistentBlocker.stdin
      if (typeof blockerInput !== "object" || blockerInput === null) {
        throw new Error("The persistent blocker lost its custody input.")
      }
      blockerInput.end()
      expect(await persistentBlocker.exited).toBe(0)

      const [publisherExit, publisherStdout, publisherStderr] =
        await Promise.all([
          publisher.exited,
          new Response(publisher.stdout).text(),
          new Response(publisher.stderr).text(),
        ])

      expect({ publisherExit, publisherStdout, publisherStderr }).toEqual({
        publisherExit: 0,
        publisherStdout: "sealed-v1\n",
        publisherStderr: "",
      })
      expect(await readFile(gate, "utf8")).toBe(PROVISION_GATE_SEAL_V1)
      expect(await readFile(lock, "utf8")).toBe(PROVISION_LOCK_SEAL_V1)
      expect(await readFile(anchor, "utf8")).toBe("")
      expect((await stat(gate)).nlink).toBe(1)
      expect((await stat(lock)).nlink).toBe(1)
      expect((await stat(anchor)).nlink).toBe(1)
      expect(await Bun.file(candidate).exists()).toBe(true)

      const publishedInodes = {
        gate: (await stat(gate)).ino,
        lock: (await stat(lock)).ino,
        anchor: (await stat(anchor)).ino,
        candidate: (await stat(candidate)).ino,
      }
      const adopted = observeLegacyFence(root, expectedUid, token)
      expect({
        exitCode: adopted.exitCode,
        stdout: adopted.stdout?.toString(),
        stderr: adopted.stderr?.toString(),
      }).toEqual({ exitCode: 0, stdout: "sealed-v1\n", stderr: "" })
      expect({
        gate: (await stat(gate)).ino,
        lock: (await stat(lock)).ino,
        anchor: (await stat(anchor)).ino,
        candidate: (await stat(candidate)).ino,
      }).toEqual(publishedInodes)

      const cleanTransition = (): ReturnType<typeof Bun.spawnSync> =>
        Bun.spawnSync([
          "sh",
          "-c",
          CLEAN_RETIRED_LEGACY_PROVISION_FENCE,
          "tend-test-clean-retired-fence",
          root,
          lock,
          gate,
          expectedUid,
          token,
          "/proc",
        ])
      const legacyCallerSuppliedHolder = () =>
        Bun.spawnSync([
          "sh",
          "-c",
          CLEAN_RETIRED_LEGACY_PROVISION_FENCE,
          "tend-test-clean-retired-fence-with-caller-holder",
          root,
          lock,
          gate,
          expectedUid,
          token,
          "exit 0",
          "/proc",
        ])
      const beforeLyingCleanup = await flatFileSnapshot(root)
      expect(legacyCallerSuppliedHolder().exitCode).not.toBe(0)
      expect(await flatFileSnapshot(root)).toEqual(beforeLyingCleanup)
      expect(cleanTransition().exitCode).not.toBe(0)
      expect(await Bun.file(anchor).exists()).toBe(true)
      const heldCandidate = `${candidate}.held-test`
      await rename(candidate, heldCandidate)
      expect(cleanTransition().exitCode).not.toBe(0)
      expect(await Bun.file(anchor).exists()).toBe(true)
      await rename(heldCandidate, candidate)

      const holderInput = holder.stdin
      if (typeof holderInput !== "object" || holderInput === null) {
        throw new Error("The test holder lost its custody input.")
      }
      holderInput.end()
      expect(await holder.exited).toBe(0)
      expect(await Bun.file(candidate).exists()).toBe(false)
      const cleaned = cleanTransition()
      expect({
        exitCode: cleaned.exitCode,
        stderr: cleaned.stderr?.toString() ?? "",
      }).toEqual({ exitCode: 0, stderr: "" })
      expect(await Bun.file(anchor).exists()).toBe(false)
      expect(await readFile(lock, "utf8")).toBe(PROVISION_LOCK_SEAL_V1)
      expect(await readFile(gate, "utf8")).toBe(PROVISION_GATE_SEAL_V1)
    } finally {
      persistentBlocker?.kill()
      holder?.kill()
      await rm(root, { recursive: true, force: true })
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "a prevalidated old holder cannot claim the atomically tombstoned lock",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-provision-lock-seal-"))
    const persistentRoot = join(root, "persistent")
    const gate = join(root, "provision.gate")
    const lock = join(root, "provision.lock")
    const persistentGate = join(persistentRoot, "provision.gate")
    const passedValidation = join(root, "old-holder-validated")
    const resume = join(root, "resume-old-holder")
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
resume=$7
candidate="$root/provision.owner-$token"
${ASSERT_EXACT_EMPTY_PROVISION_GATE}
: > "$passed"
while [ ! -e "$resume" ]; do sleep 0.01; done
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
          resume,
        ],
        { stdout: "ignore", stderr: "pipe" },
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

      await writeFile(resume, "")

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

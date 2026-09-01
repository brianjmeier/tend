import { expect, test } from "bun:test"
import {
  link,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  writeFile,
} from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  ASSERT_EXACT_EMPTY_PROVISION_GATE,
  CLEAN_RETIRED_LEGACY_PROVISION_FENCE,
  PROVISION_GATE_SEAL_V1,
  PROVISION_LOCK_SEAL_V1,
  RECONSTRUCT_RETIRED_LEGACY_PROVISION_FENCE,
  SEAL_LEGACY_PROVISION_GATE,
} from "./provision-gate-seal"
import { HOLD_TRANSACTION_LOCK } from "./provision-lock-holder"

const waitForPath = async (path: string): Promise<void> => {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (await Bun.file(path).exists()) return
    await Bun.sleep(5)
  }
  throw new Error(`Timed out waiting for ${path}`)
}

test("the version-one retired legacy fence has two exact public bodies", () => {
  expect(PROVISION_GATE_SEAL_V1).toBe("tend-provision-gate-sealed-v1\n")
  expect(Buffer.byteLength(PROVISION_GATE_SEAL_V1)).toBe(30)
  expect(PROVISION_LOCK_SEAL_V1).toBe("tend-provision-lock-sealed-v1\n")
  expect(Buffer.byteLength(PROVISION_LOCK_SEAL_V1)).toBe(30)
})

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
          holderScript,
          "/proc",
        ])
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

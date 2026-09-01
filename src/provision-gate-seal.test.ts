import { expect, test } from "bun:test"
import {
  link,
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
  PROVISION_GATE_SEAL_V1,
  PROVISION_LOCK_SEAL_V1,
} from "./provision-gate-seal"

test("the version-one retired legacy fence has two exact public bodies", () => {
  expect(PROVISION_GATE_SEAL_V1).toBe("tend-provision-gate-sealed-v1\n")
  expect(Buffer.byteLength(PROVISION_GATE_SEAL_V1)).toBe(30)
  expect(PROVISION_LOCK_SEAL_V1).toBe("tend-provision-lock-sealed-v1\n")
  expect(Buffer.byteLength(PROVISION_LOCK_SEAL_V1)).toBe(30)
})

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
  "a prevalidated old holder cannot claim the atomically tombstoned lock",
  async () => {
    const root = await mkdtemp(join(tmpdir(), "tend-provision-lock-seal-"))
    const gate = join(root, "provision.gate")
    const lock = join(root, "provision.lock")
    const gateIncoming = join(root, "provision.gate.sealed-v1.incoming-test")
    const lockIncoming = join(root, "provision.lock.sealed-v1.incoming-test")
    const passedValidation = join(root, "old-holder-validated")
    const resume = join(root, "resume-old-holder")
    const token = "1".repeat(32)
    const candidate = join(root, `provision.owner-${token}`)
    const expectedUid = String(process.getuid?.() ?? 0)
    let oldHolder: ReturnType<typeof Bun.spawn> | undefined

    try {
      await Promise.all([
        writeFile(gate, "", { mode: 0o600 }),
        writeFile(lock, "current holder\n", { mode: 0o600 }),
      ])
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
          token,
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

      await writeFile(lockIncoming, PROVISION_LOCK_SEAL_V1, { mode: 0o600 })
      await rename(lockIncoming, lock)
      await writeFile(gateIncoming, PROVISION_GATE_SEAL_V1, { mode: 0o600 })
      await rename(gateIncoming, gate)
      await writeFile(resume, "")

      expect(await oldHolder.exited).toBe(75)
      expect(await readFile(lock, "utf8")).toBe(PROVISION_LOCK_SEAL_V1)
      expect(await readFile(gate, "utf8")).toBe(PROVISION_GATE_SEAL_V1)
      expect((await stat(lock)).nlink).toBe(1)
      expect(await Bun.file(candidate).exists()).toBe(false)
    } finally {
      oldHolder?.kill()
      await rm(root, { recursive: true, force: true })
    }
  },
)

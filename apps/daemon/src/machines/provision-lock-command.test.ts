import { expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import {
  type ProvisionGateFileDescriptor,
  START_DETACHED_PROVISION_COMMAND,
  wrapProvisionLockCommands,
} from "./provision-lock-command"

const holder = "holder-script"
const runner = "runner-script"

const lock = (name: string) => ({
  root: `/${name}`,
  lockPath: `/${name}/provision.lock`,
  gatePath: `/${name}/provision.gate`,
  uid: "1000",
  token: name === "legacy" ? "1".repeat(32) : "2".repeat(32),
})

test("one provision fence preserves the existing admitted command shape", () => {
  expect(wrapProvisionLockCommands({
    locks: [lock("legacy")],
    holderScript: holder,
    runnerScript: () => runner,
    argv: ["systemctl", "--user", "start", "unit"],
  })).toEqual([
    "sh",
    "-c",
    runner,
    "tend-transaction-command",
    "/legacy",
    "/legacy/provision.lock",
    "/legacy/provision.gate",
    "1000",
    "1".repeat(32),
    holder,
    "systemctl",
    "--user",
    "start",
    "unit",
  ])
})

test("nested admission retains both gate descriptors through payload exit", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-nested-fd-"))
  const legacyGate = join(directory, "legacy.gate")
  const persistentGate = join(directory, "persistent.gate")
  await Promise.all([
    writeFile(legacyGate, "legacy\n", { mode: 0o600 }),
    writeFile(persistentGate, "persistent\n", { mode: 0o600 }),
  ])
  const descriptorRunner = (gateFileDescriptor: ProvisionGateFileDescriptor) => `
set -eu
gate=$3
shift 6
exec ${gateFileDescriptor}<"$gate"
exec "$@"
`

  try {
    const argv = wrapProvisionLockCommands({
      locks: [
        { ...lock("legacy"), gatePath: legacyGate },
        { ...lock("persistent"), gatePath: persistentGate },
      ],
      holderScript: holder,
      runnerScript: descriptorRunner,
      argv: [
        "sh",
        "-c",
        '[ "$(cat /dev/fd/9)" = legacy ] && [ "$(cat /dev/fd/8)" = persistent ]',
        "tend-nested-payload",
      ],
    })
    const nested = Bun.spawn(
      [...argv],
      { stdout: "pipe", stderr: "pipe" },
    )
    const [exitCode, stderr] = await Promise.all([
      nested.exited,
      new Response(nested.stderr).text(),
    ])

    expect({ exitCode, stderr }).toEqual({ exitCode: 0, stderr: "" })
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

test.skipIf(Bun.which("flock") === null)(
  "nested admission holds legacy before persistent and retains both through payload exit",
  async () => {
    const directory = await mkdtemp(join(tmpdir(), "tend-nested-lock-"))
    const legacyGate = join(directory, "legacy.gate")
    const persistentGate = join(directory, "persistent.gate")
    const persistentBlocked = join(directory, "persistent-blocked")
    const payloadReady = join(directory, "payload-ready")
    const payloadRelease = join(directory, "payload-release")
    await Promise.all([
      writeFile(legacyGate, "", { mode: 0o600 }),
      writeFile(persistentGate, "", { mode: 0o600 }),
    ])

    const gateRunner = (gateFileDescriptor: ProvisionGateFileDescriptor) => `
set -eu
gate=$3
marker="$1/attempted"
shift 6
: > "$marker"
exec ${gateFileDescriptor}<"$gate"
flock -s ${gateFileDescriptor}
exec "$@"
`
    const blocker = Bun.spawn(
      [
        "flock",
        "-x",
        persistentGate,
        "sh",
        "-c",
        ': > "$1"; IFS= read -r _',
        "tend-persistent-blocker",
        persistentBlocked,
      ],
      { stdin: "pipe", stdout: "ignore", stderr: "pipe" },
    )
    let nested: ReturnType<typeof Bun.spawn> | undefined
    try {
      await waitForPath(persistentBlocked)
      const legacyRoot = join(directory, "legacy")
      const persistentRoot = join(directory, "persistent")
      await Promise.all([
        mkdir(legacyRoot),
        mkdir(persistentRoot),
      ])
      const legacyAttempted = join(legacyRoot, "attempted")
      const persistentAttempted = join(persistentRoot, "attempted")
      const argv = wrapProvisionLockCommands({
        locks: [
          { ...lock("legacy"), root: legacyRoot, gatePath: legacyGate },
          {
            ...lock("persistent"),
            root: persistentRoot,
            gatePath: persistentGate,
          },
        ],
        holderScript: holder,
        runnerScript: gateRunner,
        argv: [
          "sh",
          "-c",
          ': > "$1"; while [ ! -e "$2" ]; do sleep 0.01; done',
          "tend-nested-payload",
          payloadReady,
          payloadRelease,
        ],
      })
      nested = Bun.spawn(
        [...argv],
        { stdout: "ignore", stderr: "pipe" },
      )

      await waitForPath(persistentAttempted)
      expect(await Bun.file(legacyAttempted).exists()).toBe(true)
      expect(exclusiveProbe(legacyGate)).not.toBe(0)

      blocker.stdin.end()
      await waitForPath(payloadReady)
      expect(exclusiveProbe(legacyGate)).not.toBe(0)
      expect(exclusiveProbe(persistentGate)).not.toBe(0)

      await writeFile(payloadRelease, "release\n")
      expect(await nested.exited).toBe(0)
      expect(exclusiveProbe(legacyGate)).toBe(0)
      expect(exclusiveProbe(persistentGate)).toBe(0)
    } finally {
      blocker.stdin.end()
      blocker.kill()
      nested?.kill()
      await blocker.exited.catch(() => undefined)
      await nested?.exited.catch(() => undefined)
      await rm(directory, { recursive: true, force: true })
    }
  },
)

test("a detached provision child inherits neither reserved gate descriptor", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-detached-fd-"))
  const innerGate = join(directory, "inner.gate")
  const outerGate = join(directory, "outer.gate")
  const observed = join(directory, "observed")
  await Promise.all([
    writeFile(innerGate, "", { mode: 0o600 }),
    writeFile(outerGate, "", { mode: 0o600 }),
  ])

  try {
    spawnSync(
      "sh",
      [
        "-c",
        `exec 8<"$1"
exec 9<"$2"
shift 2
${START_DETACHED_PROVISION_COMMAND}`,
        "tend-test-gate-opener",
        innerGate,
        outerGate,
        "sh",
        "-c",
        /* The answer lands whole: written beside the path and renamed onto
           it, so the file never exists empty for the poll below to read. */
        'if [ -e /dev/fd/8 ] || [ -e /dev/fd/9 ]; then answer=open; else answer=closed; fi; printf %s "$answer" > "$1.incoming" && mv "$1.incoming" "$1"',
        "tend-test-detached-child",
        observed,
      ],
      { encoding: "utf8" },
    )
    await waitForPath(observed)
    expect(await Bun.file(observed).text()).toBe("closed")
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
})

const exclusiveProbe = (gatePath: string): number =>
  Bun.spawnSync(["flock", "-n", "-x", gatePath, "true"]).exitCode

const waitForPath = async (path: string): Promise<void> => {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (await Bun.file(path).exists()) return
    await Bun.sleep(5)
  }
  throw new Error(`Timed out waiting for ${path}`)
}

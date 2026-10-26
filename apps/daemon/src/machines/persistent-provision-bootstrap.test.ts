import { expect, test } from "bun:test"
import {
  chmod,
  link,
  lstat,
  mkdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises"
import { join } from "node:path"

import { BOOTSTRAP_PERSISTENT_PROVISION_GATE } from "./persistent-provision-bootstrap"
import { wrapProvisionLockCommands } from "./provision-lock-command"
import { HOLD_TRANSACTION_LOCK } from "./provision-lock-holder"
import { runTransactionCommand } from "./provision-lock-runner"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

type BootstrapInput = Readonly<{
  home: string
  root: string
  gate: string
  uid: string
  legacyRoot: string
  legacyLock: string
  legacyGate: string
  token: string
}>

type LegacyHolder = Bun.Subprocess<"pipe", "ignore", "pipe">

const admittedBootstrapScript = `${BOOTSTRAP_PERSISTENT_PROVISION_GATE}
if flock -n -x "$legacy_gate" true; then
  printf 'legacy gate was not held through bootstrap exit\n' >&2
  exit 97
fi
`

const bootstrapArgv = (input: BootstrapInput): readonly string[] =>
  wrapProvisionLockCommands({
    locks: [{
      root: input.legacyRoot,
      lockPath: input.legacyLock,
      gatePath: input.legacyGate,
      uid: input.uid,
      token: input.token,
    }],
    holderScript: HOLD_TRANSACTION_LOCK,
    runnerScript: runTransactionCommand,
    argv: [
      "/bin/sh",
      "-c",
      admittedBootstrapScript,
      "tend-test-persistent-bootstrap",
      input.home,
      input.root,
      input.gate,
      input.uid,
      input.legacyGate,
    ],
  })

const runBootstrap = (
  input: BootstrapInput,
  options?: Parameters<typeof Bun.spawnSync>[1],
): ReturnType<typeof Bun.spawnSync> =>
  Bun.spawnSync([...bootstrapArgv(input)], options)

const startLegacyHolder = async (
  input: BootstrapInput,
): Promise<LegacyHolder> => {
  const holder = Bun.spawn([
    "sh",
    "-c",
    HOLD_TRANSACTION_LOCK,
    "tend-lock-holder",
    input.legacyRoot,
    input.legacyLock,
    input.uid,
    input.token,
    input.legacyGate,
  ], { stdin: "pipe", stdout: "ignore", stderr: "pipe" })
  await waitForPath(input.legacyLock)
  return holder
}

const releaseLegacyHolder = async (
  holder: LegacyHolder | undefined,
): Promise<void> => {
  if (holder === undefined) return
  holder.stdin.end()
  const exitCode = await holder.exited
  if (exitCode !== 0) {
    throw new Error(
      `Legacy holder exited ${exitCode}: ${await new Response(holder.stderr).text()}`,
    )
  }
}

const waitForPath = async (path: string): Promise<void> => {
  for (let attempt = 0; attempt < 200; attempt += 1) {
    if (await Bun.file(path).exists()) return
    await Bun.sleep(5)
  }
  throw new Error(`Timed out waiting for ${path}`)
}

const outcome = (result: ReturnType<typeof Bun.spawnSync>) => ({
  exitCode: result.exitCode,
  stdout: result.stdout?.toString(),
  stderr: result.stderr?.toString(),
})

test.skipIf(process.platform !== "linux")(
  "real legacy admission creates one durable persistent gate and keeps L held",
  async () => {
    const fixture = await temporary.create("tend-p-bootstrap-")
    const home = join(fixture, "home")
    const legacyRoot = join(fixture, "legacy")
    const legacyLock = join(legacyRoot, "provision.lock")
    const legacyGate = join(legacyRoot, "provision.gate")
    const root = join(home, ".local", "share", "dev.michiadas.tend")
    const gate = join(root, "provision.gate")
    const uid = String(process.getuid?.() ?? 0)
    const input = {
      home,
      root,
      gate,
      uid,
      legacyRoot,
      legacyLock,
      legacyGate,
      token: "1".repeat(32),
    }
    let holder: LegacyHolder | undefined

    try {
      await Promise.all([
        mkdir(home, { mode: 0o700 }),
        mkdir(legacyRoot, { mode: 0o700 }),
      ])
      await writeFile(legacyGate, "", { mode: 0o600 })
      holder = await startLegacyHolder(input)

      expect(outcome(runBootstrap(input))).toEqual({
        exitCode: 0,
        stdout: "bootstrapped-v1\n",
        stderr: "",
      })
      expect((await stat(root)).mode & 0o777).toBe(0o700)
      expect((await stat(gate)).mode & 0o777).toBe(0o600)
      expect((await stat(gate)).size).toBe(0)
      expect((await stat(gate)).nlink).toBe(1)
      const gateInode = (await stat(gate)).ino

      expect(outcome(runBootstrap(input))).toEqual({
        exitCode: 0,
        stdout: "bootstrapped-v1\n",
        stderr: "",
      })
      expect((await stat(gate)).ino).toBe(gateInode)
    } finally {
      await releaseLegacyHolder(holder)
      await rm(fixture, { recursive: true, force: true })
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "concurrent production-admitted bootstraps converge on the same gate",
  async () => {
    const fixture = await temporary.create("tend-p-bootstrap-race-")
    const home = join(fixture, "home")
    const legacyRoot = join(fixture, "legacy")
    const legacyLock = join(legacyRoot, "provision.lock")
    const legacyGate = join(legacyRoot, "provision.gate")
    const root = join(home, ".local", "share", "dev.michiadas.tend")
    const gate = join(root, "provision.gate")
    const uid = String(process.getuid?.() ?? 0)
    const input = {
      home,
      root,
      gate,
      uid,
      legacyRoot,
      legacyLock,
      legacyGate,
      token: "2".repeat(32),
    }
    let holder: LegacyHolder | undefined

    try {
      await Promise.all([
        mkdir(home, { mode: 0o700 }),
        mkdir(legacyRoot, { mode: 0o700 }),
      ])
      await writeFile(legacyGate, "", { mode: 0o600 })
      holder = await startLegacyHolder(input)
      const first = Bun.spawn([...bootstrapArgv(input)], {
        stdout: "pipe",
        stderr: "pipe",
      })
      const second = Bun.spawn([...bootstrapArgv(input)], {
        stdout: "pipe",
        stderr: "pipe",
      })

      const [firstExit, secondExit, firstStderr, secondStderr] =
        await Promise.all([
          first.exited,
          second.exited,
          new Response(first.stderr).text(),
          new Response(second.stderr).text(),
        ])
      expect({ firstExit, secondExit, firstStderr, secondStderr }).toEqual({
        firstExit: 0,
        secondExit: 0,
        firstStderr: "",
        secondStderr: "",
      })
      expect(await readFile(gate, "utf8")).toBe("")
      expect((await stat(gate)).nlink).toBe(1)
    } finally {
      await releaseLegacyHolder(holder)
      await rm(fixture, { recursive: true, force: true })
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "unadmitted and conflicting bootstrap states remain inert",
  async () => {
    const fixture = await temporary.create("tend-p-bootstrap-conflict-")
    const uid = String(process.getuid?.() ?? 0)
    const makeFixture = async (label: string): Promise<BootstrapInput> => {
      const home = join(fixture, label, "home")
      const legacyRoot = join(fixture, label, "legacy")
      const legacyLock = join(legacyRoot, "provision.lock")
      const legacyGate = join(legacyRoot, "provision.gate")
      const root = join(home, ".local", "share", "dev.michiadas.tend")
      const gate = join(root, "provision.gate")
      await Promise.all([
        mkdir(home, { recursive: true, mode: 0o700 }),
        mkdir(legacyRoot, { recursive: true, mode: 0o700 }),
      ])
      await writeFile(legacyGate, "", { mode: 0o600 })
      return {
        home,
        root,
        gate,
        uid,
        legacyRoot,
        legacyLock,
        legacyGate,
        token: label.padEnd(32, "0").slice(0, 32),
      }
    }
    const holders: LegacyHolder[] = []
    const admit = async (input: BootstrapInput): Promise<BootstrapInput> => {
      holders.push(await startLegacyHolder(input))
      return input
    }

    try {
      const unadmitted = await makeFixture("unadmitted")
      const direct = Bun.spawnSync([
        "/bin/sh",
        "-c",
        BOOTSTRAP_PERSISTENT_PROVISION_GATE,
        "tend-test-unadmitted-bootstrap",
        unadmitted.home,
        unadmitted.root,
        unadmitted.gate,
        uid,
        unadmitted.legacyGate,
      ])
      expect(direct.exitCode).not.toBe(0)
      expect(await Bun.file(unadmitted.root).exists()).toBe(false)

      const occupied = await admit(await makeFixture("occupied"))
      await mkdir(occupied.root, { recursive: true, mode: 0o700 })
      await chmod(occupied.root, 0o700)
      const lock = join(occupied.root, "provision.lock")
      await writeFile(lock, "foreign\n", { mode: 0o600 })
      const beforeLock = await readFile(lock, "utf8")
      expect(runBootstrap(occupied).exitCode).not.toBe(0)
      expect(await Bun.file(occupied.gate).exists()).toBe(false)
      expect(await readFile(lock, "utf8")).toBe(beforeLock)

      const malformed = await admit(await makeFixture("malformed"))
      await mkdir(malformed.root, { recursive: true, mode: 0o700 })
      await chmod(malformed.root, 0o700)
      await writeFile(malformed.gate, "foreign\n", { mode: 0o600 })
      expect(runBootstrap(malformed).exitCode).not.toBe(0)
      expect(await readFile(malformed.gate, "utf8")).toBe("foreign\n")

      const linked = await admit(await makeFixture("linked"))
      const target = join(fixture, "linked-target")
      await mkdir(target, { mode: 0o700 })
      await symlink(target, join(linked.home, ".local"))
      expect(runBootstrap(linked).exitCode).not.toBe(0)
      expect((await lstat(join(linked.home, ".local"))).isSymbolicLink()).toBe(
        true,
      )
      expect(await Bun.file(join(target, "share")).exists()).toBe(false)
    } finally {
      await Promise.all(holders.map(releaseLegacyHolder))
      await rm(fixture, { recursive: true, force: true })
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "visible persistent ownership residue prevents gate creation without repair",
  async () => {
    const fixture = await temporary.create("tend-p-bootstrap-residue-")
    const uid = String(process.getuid?.() ?? 0)

    try {
      for (const prefix of ["provision.owner-", "provision.closing-"]) {
        const label = prefix.includes("owner") ? "owner" : "closing"
        const home = join(fixture, label, "home")
        const legacyRoot = join(fixture, label, "legacy")
        const legacyLock = join(legacyRoot, "provision.lock")
        const legacyGate = join(legacyRoot, "provision.gate")
        const root = join(home, ".local", "share", "dev.michiadas.tend")
        const gate = join(root, "provision.gate")
        const residue = join(root, `${prefix}${"a".repeat(32)}`)
        const input = {
          home,
          root,
          gate,
          uid,
          legacyRoot,
          legacyLock,
          legacyGate,
          token: `${label}0`.padEnd(32, "0").slice(0, 32),
        }
        await Promise.all([
          mkdir(root, { recursive: true, mode: 0o700 }),
          mkdir(legacyRoot, { recursive: true, mode: 0o700 }),
        ])
        await chmod(root, 0o700)
        await Promise.all([
          writeFile(legacyGate, "", { mode: 0o600 }),
          writeFile(residue, "foreign ownership\n", { mode: 0o600 }),
        ])
        const holder = await startLegacyHolder(input)
        try {
          expect(runBootstrap(input).exitCode).not.toBe(0)
          expect(await Bun.file(gate).exists()).toBe(false)
          expect(await readFile(residue, "utf8")).toBe("foreign ownership\n")
        } finally {
          await releaseLegacyHolder(holder)
        }
      }
    } finally {
      await rm(fixture, { recursive: true, force: true })
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "an ambiguous persistent ownership scan cannot create the gate",
  async () => {
    const fixture = await temporary.create("tend-p-bootstrap-scan-")
    const home = join(fixture, "home")
    const legacyRoot = join(fixture, "legacy")
    const legacyLock = join(legacyRoot, "provision.lock")
    const legacyGate = join(legacyRoot, "provision.gate")
    const root = join(home, ".local", "share", "dev.michiadas.tend")
    const gate = join(root, "provision.gate")
    const fakeBin = join(fixture, "bin")
    const uid = String(process.getuid?.() ?? 0)
    const input = {
      home,
      root,
      gate,
      uid,
      legacyRoot,
      legacyLock,
      legacyGate,
      token: "3".repeat(32),
    }
    let holder: LegacyHolder | undefined

    try {
      await Promise.all([
        mkdir(root, { recursive: true, mode: 0o700 }),
        mkdir(legacyRoot, { mode: 0o700 }),
        mkdir(fakeBin, { mode: 0o700 }),
      ])
      await chmod(root, 0o700)
      await Promise.all([
        writeFile(legacyGate, "", { mode: 0o600 }),
        writeFile(join(fakeBin, "find"), "#!/bin/sh\nexit 23\n", {
          mode: 0o700,
        }),
      ])
      holder = await startLegacyHolder(input)

      const result = runBootstrap(input, {
        env: { ...process.env, PATH: `${fakeBin}:${process.env.PATH ?? ""}` },
      })
      expect(result.exitCode).not.toBe(0)
      expect(await Bun.file(gate).exists()).toBe(false)
      expect((await stat(root)).isDirectory()).toBe(true)
    } finally {
      await releaseLegacyHolder(holder)
      await rm(fixture, { recursive: true, force: true })
    }
  },
)

test.skipIf(process.platform !== "linux")(
  "an existing persistent gate is adopted only when its inode is exact",
  async () => {
    const fixture = await temporary.create("tend-p-bootstrap-gate-")
    const uid = String(process.getuid?.() ?? 0)
    const holders: LegacyHolder[] = []

    try {
      for (const variant of ["mode", "symlink", "hardlink"] as const) {
        const home = join(fixture, variant, "home")
        const legacyRoot = join(fixture, variant, "legacy")
        const legacyLock = join(legacyRoot, "provision.lock")
        const legacyGate = join(legacyRoot, "provision.gate")
        const root = join(home, ".local", "share", "dev.michiadas.tend")
        const gate = join(root, "provision.gate")
        const target = join(fixture, `${variant}-target`)
        const input = {
          home,
          root,
          gate,
          uid,
          legacyRoot,
          legacyLock,
          legacyGate,
          token: `${variant}0`.padEnd(32, "0").slice(0, 32),
        }
        await Promise.all([
          mkdir(root, { recursive: true, mode: 0o700 }),
          mkdir(legacyRoot, { recursive: true, mode: 0o700 }),
        ])
        await chmod(root, 0o700)
        await writeFile(legacyGate, "", { mode: 0o600 })
        if (variant === "mode") {
          await writeFile(gate, "", { mode: 0o600 })
          await chmod(gate, 0o644)
        } else {
          await writeFile(target, "", { mode: 0o600 })
          if (variant === "symlink") await symlink(target, gate)
          else await link(target, gate)
        }
        holders.push(await startLegacyHolder(input))

        const before = await lstat(gate)
        expect(runBootstrap(input).exitCode).not.toBe(0)
        const after = await lstat(gate)
        expect({ ino: after.ino, mode: after.mode, nlink: after.nlink }).toEqual({
          ino: before.ino,
          mode: before.mode,
          nlink: before.nlink,
        })
      }
    } finally {
      await Promise.all(holders.map(releaseLegacyHolder))
      await rm(fixture, { recursive: true, force: true })
    }
  },
)

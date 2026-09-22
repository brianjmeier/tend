import { describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import type { Stats } from "node:fs"
import {
  chmod,
  link,
  lstat,
  mkdir,
  mkdtemp,
  readFile,
  readlink,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises"
import { join } from "node:path"

import { createRemoteDaemonPlan } from "./remote-daemon-plan"
import {
  proveRemoteDaemonProcessReceipt,
  remoteDaemonProcessReceiptCommand,
} from "./remote-daemon-process-identity"

const execute = (
  argv: readonly string[],
): Readonly<{ exitCode: number; stdout: string; stderr: string }> => {
  const child = spawnSync(argv[0]!, argv.slice(1), { encoding: "utf8" })
  if (child.error !== undefined) throw child.error
  return {
    exitCode: child.status ?? 1,
    stdout: child.stdout,
    stderr: child.stderr,
  }
}

type ReceiptStatSample = Pick<
  Stats,
  | "dev"
  | "ino"
  | "mode"
  | "nlink"
  | "uid"
  | "gid"
  | "rdev"
  | "size"
  | "blksize"
  | "blocks"
  | "mtimeMs"
  | "ctimeMs"
  | "birthtimeMs"
> & {
  readonly atime?: Date
  readonly atimeMs?: number
  readonly atimeNs?: bigint
}

const immutableReceiptStats = (stats: ReceiptStatSample) => ({
  dev: stats.dev,
  ino: stats.ino,
  mode: stats.mode,
  nlink: stats.nlink,
  uid: stats.uid,
  gid: stats.gid,
  rdev: stats.rdev,
  size: stats.size,
  blksize: stats.blksize,
  blocks: stats.blocks,
  mtimeMs: stats.mtimeMs,
  ctimeMs: stats.ctimeMs,
  birthtimeMs: stats.birthtimeMs,
})

const createFixture = async () => {
  const remoteHome = await mkdtemp("/tmp/tend-process-receipt-")
  const remoteUid = String((await stat(remoteHome)).uid)
  const daemon = createRemoteDaemonPlan({
    remoteUid,
    remoteRoot: remoteHome,
    machineId: "brian@dev.internal",
  })
  const mainPid = "4242"
  const procRoot = join(remoteHome, "proc")
  const pidDirectory = join(procRoot, mainPid)
  await mkdir(daemon.active.directory, { recursive: true, mode: 0o700 })
  await mkdir(daemon.runtimeDirectory, { recursive: true, mode: 0o700 })
  await mkdir(pidDirectory, { recursive: true, mode: 0o700 })
  await writeFile(daemon.active.runtimePath, "runtime", { mode: 0o700 })
  await writeFile(daemon.active.bundlePath, "bundle", { mode: 0o600 })
  await writeFile(
    daemon.socket.lockPath,
    JSON.stringify({ version: 1, pid: Number(mainPid), uid: Number(remoteUid) }),
    { mode: 0o600 },
  )
  await writeFile(
    join(pidDirectory, "status"),
    `Name:\ttend-test\nUid:\t${remoteUid}\t${remoteUid}\t${remoteUid}\t${remoteUid}\n`,
  )
  await writeFile(
    join(pidDirectory, "cmdline"),
    new TextEncoder().encode(`${daemon.process.argv.join("\0")}\0`),
  )
  await symlink(daemon.active.runtimePath, join(pidDirectory, "exe"))

  return {
    daemon,
    mainPid,
    pidDirectory,
    procRoot,
    remoteHome,
    remoteUid,
  }
}

describe("remote daemon process receipt", () => {
  test("one exact lock, systemd pid, active pair, executable, uid, and argv is admitted read-only", async () => {
    const fixture = await createFixture()
    try {
      const lockBefore = await readFile(fixture.daemon.socket.lockPath)
      const statusBefore = await readFile(join(fixture.pidDirectory, "status"))
      const cmdlineBefore = await readFile(join(fixture.pidDirectory, "cmdline"))
      const executablePath = join(fixture.pidDirectory, "exe")
      const executableBefore = await lstat(executablePath)
      const executableTargetBefore = await readlink(executablePath)
      expect(executableBefore.isSymbolicLink()).toBe(true)

      expect(
        execute(
          remoteDaemonProcessReceiptCommand({
            daemon: fixture.daemon,
            ownerUid: fixture.remoteUid,
            mainPid: fixture.mainPid,
            procRoot: fixture.procRoot,
          }),
        ),
      ).toMatchObject({ exitCode: 0, stdout: "" })

      expect(await readFile(fixture.daemon.socket.lockPath)).toEqual(lockBefore)
      expect(await readFile(join(fixture.pidDirectory, "status"))).toEqual(
        statusBefore,
      )
      expect(await readFile(join(fixture.pidDirectory, "cmdline"))).toEqual(
        cmdlineBefore,
      )
      const executableAfter = await lstat(executablePath)
      expect(executableAfter.isSymbolicLink()).toBe(true)
      expect(await readlink(executablePath)).toBe(executableTargetBefore)
      expect(immutableReceiptStats(executableAfter)).toEqual(
        immutableReceiptStats(executableBefore),
      )
    } finally {
      await rm(fixture.remoteHome, { recursive: true, force: true })
    }
  })

  test("the immutable receipt projection tolerates access accounting and detects identity changes", () => {
    const baseStats = {
      dev: 7,
      ino: 11,
      mode: 0o120777,
      nlink: 1,
      uid: 501,
      gid: 20,
      rdev: 0,
      size: 42,
      blksize: 4096,
      blocks: 8,
      mtimeMs: 1000,
      ctimeMs: 2000,
      birthtimeMs: 3000,
      atime: new Date(111000),
      atimeMs: 111000,
      atimeNs: 111000000n,
    }
    const baseProjection = immutableReceiptStats(baseStats)
    const negativeControls: ReadonlyArray<Partial<ReceiptStatSample>> = [
      { dev: 8 },
      { ino: 12 },
      { mode: 0o100644 },
      { nlink: 2 },
      { uid: 502 },
      { gid: 21 },
      { rdev: 1 },
      { size: 43 },
      { blksize: 8192 },
      { blocks: 9 },
      { mtimeMs: 1001 },
      { ctimeMs: 2001 },
      { birthtimeMs: 3001 },
    ]

    expect(
      immutableReceiptStats({
        ...baseStats,
        atime: new Date(999000),
        atimeMs: 999000,
        atimeNs: 999000000n,
      }),
    ).toEqual(baseProjection)
    for (const change of negativeControls) {
      expect(immutableReceiptStats({ ...baseStats, ...change })).not.toEqual(
        baseProjection,
      )
    }
  })

  test.each([
    [
      "systemd pid differs from the lock",
      async (fixture: Awaited<ReturnType<typeof createFixture>>) => ({
        mainPid: "4343",
      }),
    ],
    [
      "lock pid differs from systemd",
      async (fixture: Awaited<ReturnType<typeof createFixture>>) => {
        await writeFile(
          fixture.daemon.socket.lockPath,
          JSON.stringify({
            version: 1,
            pid: 4343,
            uid: Number(fixture.remoteUid),
          }),
        )
      },
    ],
    [
      "lock uid differs from the owner",
      async (fixture: Awaited<ReturnType<typeof createFixture>>) => {
        await writeFile(
          fixture.daemon.socket.lockPath,
          JSON.stringify({
            version: 1,
            pid: Number(fixture.mainPid),
            uid: Number(fixture.remoteUid) + 1,
          }),
        )
      },
    ],
    [
      "lock has trailing bytes",
      async (fixture: Awaited<ReturnType<typeof createFixture>>) => {
        const lock = await readFile(fixture.daemon.socket.lockPath, "utf8")
        await writeFile(fixture.daemon.socket.lockPath, `${lock}\n`)
      },
    ],
    [
      "lock is oversized",
      async (fixture: Awaited<ReturnType<typeof createFixture>>) => {
        await writeFile(fixture.daemon.socket.lockPath, "x".repeat(129))
      },
    ],
    [
      "lock is group-readable",
      async (fixture: Awaited<ReturnType<typeof createFixture>>) => {
        await chmod(fixture.daemon.socket.lockPath, 0o640)
      },
    ],
    [
      "lock has a second hard link",
      async (fixture: Awaited<ReturnType<typeof createFixture>>) => {
        await link(
          fixture.daemon.socket.lockPath,
          join(fixture.remoteHome, "lock-second-link"),
        )
      },
    ],
    [
      "lock is a symlink",
      async (fixture: Awaited<ReturnType<typeof createFixture>>) => {
        const target = join(fixture.remoteHome, "lock-target")
        await writeFile(target, await readFile(fixture.daemon.socket.lockPath), {
          mode: 0o600,
        })
        await rm(fixture.daemon.socket.lockPath)
        await symlink(target, fixture.daemon.socket.lockPath)
      },
    ],
    [
      "active runtime is a symlink",
      async (fixture: Awaited<ReturnType<typeof createFixture>>) => {
        const target = join(fixture.remoteHome, "runtime-target")
        await writeFile(target, "runtime", { mode: 0o700 })
        await rm(fixture.daemon.active.runtimePath)
        await symlink(target, fixture.daemon.active.runtimePath)
      },
    ],
    [
      "active bundle is a symlink",
      async (fixture: Awaited<ReturnType<typeof createFixture>>) => {
        const target = join(fixture.remoteHome, "bundle-target")
        await writeFile(target, "bundle", { mode: 0o600 })
        await rm(fixture.daemon.active.bundlePath)
        await symlink(target, fixture.daemon.active.bundlePath)
      },
    ],
    [
      "proc uid differs from the owner",
      async (fixture: Awaited<ReturnType<typeof createFixture>>) => {
        await writeFile(
          join(fixture.pidDirectory, "status"),
          "Name:\ttend-test\nUid:\t99999\t99999\t99999\t99999\n",
        )
      },
    ],
    [
      "proc executable differs from active runtime",
      async (fixture: Awaited<ReturnType<typeof createFixture>>) => {
        await rm(join(fixture.pidDirectory, "exe"))
        await symlink(
          join(fixture.remoteHome, "foreign-runtime"),
          join(fixture.pidDirectory, "exe"),
        )
      },
    ],
    [
      "proc executable names a deleted active runtime",
      async (fixture: Awaited<ReturnType<typeof createFixture>>) => {
        await rm(join(fixture.pidDirectory, "exe"))
        await symlink(
          `${fixture.daemon.active.runtimePath} (deleted)`,
          join(fixture.pidDirectory, "exe"),
        )
      },
    ],
    [
      "proc argv is only a near match",
      async (fixture: Awaited<ReturnType<typeof createFixture>>) => {
        const argv = [...fixture.daemon.process.argv]
        argv[argv.indexOf("--machine-id") + 1] = "decoy@dev.internal"
        await writeFile(
          join(fixture.pidDirectory, "cmdline"),
          new TextEncoder().encode(`${argv.join("\0")}\0`),
        )
      },
    ],
    [
      "proc argv is truncated",
      async (fixture: Awaited<ReturnType<typeof createFixture>>) => {
        await writeFile(
          join(fixture.pidDirectory, "cmdline"),
          new TextEncoder().encode(
            `${fixture.daemon.process.argv.slice(0, -1).join("\0")}\0`,
          ),
        )
      },
    ],
    [
      "proc argv has an extra word",
      async (fixture: Awaited<ReturnType<typeof createFixture>>) => {
        await writeFile(
          join(fixture.pidDirectory, "cmdline"),
          new TextEncoder().encode(
            `${[...fixture.daemon.process.argv, "extra"].join("\0")}\0`,
          ),
        )
      },
    ],
    [
      "proc status disappears",
      async (fixture: Awaited<ReturnType<typeof createFixture>>) => {
        await rm(join(fixture.pidDirectory, "status"))
      },
    ],
  ] as const)("refuses when %s", async (_label, mutate) => {
    const fixture = await createFixture()
    try {
      const override = (await mutate(fixture)) ?? {}
      expect(
        execute(
          remoteDaemonProcessReceiptCommand({
            daemon: fixture.daemon,
            ownerUid: fixture.remoteUid,
            mainPid: fixture.mainPid,
            procRoot: fixture.procRoot,
            ...override,
          }),
        ).exitCode,
      ).not.toBe(0)
    } finally {
      await rm(fixture.remoteHome, { recursive: true, force: true })
    }
  })

  test("remote proof fails closed and preserves cancellation identity", async () => {
    const fixture = await createFixture()
    try {
      const successCalls: Array<readonly string[]> = []
      const calls: Array<readonly string[]> = []
      const expectedCommandTail = [
        "tend-daemon-process-receipt",
        fixture.daemon.socket.lockPath,
        fixture.remoteUid,
        "/proc",
        fixture.mainPid,
        ...fixture.daemon.process.argv,
      ]
      await expect(
        proveRemoteDaemonProcessReceipt(
          {
            daemon: fixture.daemon,
            ownerUid: fixture.remoteUid,
            mainPid: fixture.mainPid,
          },
          async (argv) => {
            successCalls.push(argv)
            return { exitCode: 0, stdout: "", stderr: "" }
          },
        ),
      ).resolves.toEqual({ mainPid: fixture.mainPid })
      expect(successCalls).toHaveLength(1)
      expect(successCalls[0]?.slice(3)).toEqual(expectedCommandTail)

      await expect(
        proveRemoteDaemonProcessReceipt(
          {
            daemon: fixture.daemon,
            ownerUid: fixture.remoteUid,
            mainPid: fixture.mainPid,
          },
          async (argv) => {
            calls.push(argv)
            return { exitCode: 1, stdout: "", stderr: "refused" }
          },
        ),
      ).rejects.toThrow("remote daemon process receipt was refused")
      expect(calls).toHaveLength(1)
      expect(calls[0]?.slice(3)).toEqual(expectedCommandTail)

      await expect(
        proveRemoteDaemonProcessReceipt(
          {
            daemon: fixture.daemon,
            ownerUid: fixture.remoteUid,
            mainPid: fixture.mainPid,
          },
          async () => ({ exitCode: 0, stdout: "unexpected\n", stderr: "" }),
        ),
      ).rejects.toThrow("remote daemon process receipt was refused")

      const cancellation = new Error("cancelled")
      await expect(
        proveRemoteDaemonProcessReceipt(
          {
            daemon: fixture.daemon,
            ownerUid: fixture.remoteUid,
            mainPid: fixture.mainPid,
          },
          async () => {
            throw cancellation
          },
        ),
      ).rejects.toBe(cancellation)
    } finally {
      await rm(fixture.remoteHome, { recursive: true, force: true })
    }
  })
})

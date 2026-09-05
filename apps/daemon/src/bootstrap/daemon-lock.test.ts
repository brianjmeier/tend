import { expect, test } from "bun:test"
import { lstat, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

import { claimDaemonLock } from "./daemon-lock"

test("the early daemon lock excludes a live peer and reclaims a dead owner", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-lock-"))
  const lockPath = join(root, "tend.sock.lock")
  const live = { version: 1 as const, pid: 41, uid: process.getuid?.() ?? 0 }
  const replacement = {
    version: 1 as const,
    pid: 42,
    uid: process.getuid?.() ?? 0,
  }
  try {
    await writeFile(lockPath, JSON.stringify(live), { mode: 0o600 })

    await expect(
      claimDaemonLock({
        path: lockPath,
        document: replacement,
        processIsAlive: () => true,
      }),
    ).rejects.toThrow("Another Tend daemon is already starting.")
    expect(JSON.parse(await Bun.file(lockPath).text())).toEqual(live)

    await claimDaemonLock({
      path: lockPath,
      document: replacement,
      processIsAlive: () => false,
    })
    expect(JSON.parse(await Bun.file(lockPath).text())).toEqual(replacement)
    expect((await lstat(lockPath)).mode & 0o777).toBe(0o600)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test("the early daemon lock refuses malformed custody instead of replacing it", async () => {
  const root = await mkdtemp(join(tmpdir(), "tend-daemon-lock-malformed-"))
  const lockPath = join(root, "tend.sock.lock")
  try {
    await writeFile(lockPath, "not a Tend lock", { mode: 0o600 })
    await expect(
      claimDaemonLock({
        path: lockPath,
        document: { version: 1, pid: 42, uid: process.getuid?.() ?? 0 },
        processIsAlive: () => false,
      }),
    ).rejects.toThrow("The existing Tend daemon lock is ambiguous.")
    expect(await Bun.file(lockPath).text()).toBe("not a Tend lock")
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

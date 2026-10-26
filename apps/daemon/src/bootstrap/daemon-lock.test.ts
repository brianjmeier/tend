import { expect, test } from "bun:test"
import { writeFileSync } from "node:fs"
import { chmod, link, lstat, rm, unlink, writeFile } from "node:fs/promises"
import { join } from "node:path"

import { claimDaemonLock } from "./daemon-lock"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

test("the early daemon lock excludes a live peer and reclaims a dead owner", async () => {
  const root = await temporary.create("tend-daemon-lock-")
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
  const root = await temporary.create("tend-daemon-lock-malformed-")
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


const socketFixture = async () => {
  const root = await temporary.create("tend-lock-socket-")
  const path = join(root, "tend.sock")
  const birthPath = join(root, "birth.sock")
  const server = Bun.serve({ unix: birthPath, fetch: () => new Response("live") })
  await link(birthPath, path)
  await chmod(path, 0o700)
  await unlink(birthPath)
  const document = { version: 1 as const, pid: 41, uid: process.getuid!() }
  const replacement = { version: 1 as const, pid: 42, uid: process.getuid!() }
  const lockPath = `${path}.lock`
  return { root, path, server, document, replacement, lockPath,
    close: async () => { server.stop(true); await rm(root, { recursive: true, force: true }) } }
}

test("a dead daemon lock hands off only its captured inactive private socket after exclusive claim", async () => {
  const world = await socketFixture()
  world.server.stop(true)
  await writeFile(world.lockPath, JSON.stringify(world.document), { mode: 0o600 })
  let probed = false
  try {
    await claimDaemonLock({ path: world.lockPath, document: world.replacement,
      socketPath: world.path, processIsAlive: () => false,
      socketIsInactive: async path => {
        expect(path).toBe(world.path)
        expect(JSON.parse(await Bun.file(world.lockPath).text())).toEqual(world.replacement)
        probed = true
        return true
      } })
    expect(probed).toBe(true)
    expect(await lstat(world.path).catch(() => undefined)).toBeUndefined()
    expect(JSON.parse(await Bun.file(world.lockPath).text())).toEqual(world.replacement)
  } finally { await world.close() }
})

test("a dead-owner lock does not authorize retiring a reachable live socket", async () => {
  const world = await socketFixture()
  await writeFile(world.lockPath, JSON.stringify(world.document), { mode: 0o600 })
  const before = await lstat(world.path)
  try {
    await expect(claimDaemonLock({ path: world.lockPath, document: world.replacement,
      socketPath: world.path, processIsAlive: () => false, socketIsInactive: async () => false,
    })).rejects.toThrow("socket")
    const after = await lstat(world.path)
    expect([after.dev, after.ino, after.mode]).toEqual([before.dev, before.ino, before.mode])
    expect(await (await fetch("http://tend.local", { unix: world.path })).text()).toBe("live")
    expect(await lstat(world.lockPath).catch(() => undefined)).toBeUndefined()
  } finally { await world.close() }
})

test("an unexplained socket with no prior lock cannot be retired by a fresh claim", async () => {
  const world = await socketFixture()
  world.server.stop(true)
  let probed = false
  const before = await lstat(world.path)
  try {
    await expect(claimDaemonLock({ path: world.lockPath, document: world.replacement,
      socketPath: world.path, processIsAlive: () => false,
      socketIsInactive: async () => { probed = true; return true },
    })).rejects.toThrow("socket")
    expect(probed).toBe(false)
    expect((await lstat(world.path)).ino).toBe(before.ino)
    expect(await lstat(world.lockPath).catch(() => undefined)).toBeUndefined()
  } finally { await world.close() }
})

test("stale socket retirement refuses a successor installed during its inactive probe", async () => {
  const world = await socketFixture()
  world.server.stop(true)
  await writeFile(world.lockPath, JSON.stringify(world.document), { mode: 0o600 })
  let successor: Bun.Server<undefined> | undefined
  try {
    await expect(claimDaemonLock({ path: world.lockPath, document: world.replacement,
      socketPath: world.path, processIsAlive: () => false,
      socketIsInactive: async () => {
        await unlink(world.path)
        successor = Bun.serve({ unix: world.path, fetch: () => new Response("successor") })
        return true
      },
    })).rejects.toThrow("socket")
    expect(await (await fetch("http://tend.local", { unix: world.path })).text()).toBe("successor")
  } finally { successor?.stop(true); await world.close() }
})

test("stale socket retirement refuses if its new exclusive lock was replaced", async () => {
  const world = await socketFixture()
  world.server.stop(true)
  await writeFile(world.lockPath, JSON.stringify(world.document), { mode: 0o600 })
  const before = await lstat(world.path)
  try {
    await expect(claimDaemonLock({ path: world.lockPath, document: world.replacement,
      socketPath: world.path, processIsAlive: () => false,
      socketIsInactive: async () => {
        await unlink(world.lockPath)
        await writeFile(world.lockPath, JSON.stringify({ ...world.replacement, pid: 43 }), { mode: 0o600 })
        return true
      },
    })).rejects.toThrow("lock")
    expect((await lstat(world.path)).ino).toBe(before.ino)
    expect(JSON.parse(await Bun.file(world.lockPath).text()).pid).toBe(43)
  } finally { await world.close() }
})

test("a dead-owner check cannot reclaim a lock rewritten in the same inode by a live successor", async () => {
  const root = await temporary.create("tend-lock-rewrite-")
  const path = join(root, "tend.sock.lock")
  const uid = process.getuid!()
  await writeFile(path, JSON.stringify({ version: 1, pid: 41, uid }), { mode: 0o600 })
  try {
    await expect(claimDaemonLock({ path, document: { version: 1, pid: 42, uid },
      processIsAlive: () => {
        writeFileSync(path, JSON.stringify({ version: 1, pid: 43, uid }))
        return false
      },
    })).rejects.toThrow("ambiguous")
  } finally { await rm(root, { recursive: true, force: true }) }
})


test("stale socket custody refuses a lock from another canonical namespace", async () => {
  const world = await socketFixture()
  world.server.stop(true)
  await writeFile(world.lockPath, JSON.stringify(world.document), { mode: 0o600 })
  const before = await lstat(world.path)
  try {
    await expect(claimDaemonLock({ path: world.lockPath, document: world.replacement,
      socketPath: join(world.root, "other.sock"), processIsAlive: () => false,
      socketIsInactive: async () => true,
    })).rejects.toThrow("socket")
    expect((await lstat(world.path)).ino).toBe(before.ino)
    expect(JSON.parse(await Bun.file(world.lockPath).text())).toEqual(world.document)
  } finally { await world.close() }
})

test("stale socket custody refuses an old lock issued for another UID", async () => {
  const world = await socketFixture()
  world.server.stop(true)
  const foreign = { ...world.document, uid: world.document.uid + 1 }
  await writeFile(world.lockPath, JSON.stringify(foreign), { mode: 0o600 })
  const before = await lstat(world.path)
  try {
    await expect(claimDaemonLock({ path: world.lockPath, document: world.replacement,
      socketPath: world.path, processIsAlive: () => false, socketIsInactive: async () => true,
    })).rejects.toThrow("ambiguous")
    expect((await lstat(world.path)).ino).toBe(before.ino)
    expect(JSON.parse(await Bun.file(world.lockPath).text())).toEqual(foreign)
  } finally { await world.close() }
})

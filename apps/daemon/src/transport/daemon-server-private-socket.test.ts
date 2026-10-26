import { expect, test } from "bun:test"
import { lstat, readdir, rm, unlink } from "node:fs/promises"
import { join } from "node:path"
import { createDaemonRuntime } from "../runtime/daemon-runtime"
import { openStateWriter } from "../state/state-writer"
import { testClock } from "../../../../packages/protocol/src/test-clock"
import { startDaemonServer, type DaemonServer, type UpdateHolds } from "./daemon-server"
import { preparePrivateUnixSocketPublication } from "./private-unix-listener"
import { NO_ATTACHMENTS } from "../test-support/launch-environment"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const fixture = async (updates?: UpdateHolds) => {
  const directory = await temporary.create("tend-private-listener-")
  const runtime = createDaemonRuntime()
  const writer = await openStateWriter({ stateDirectory: directory, scope: runtime.scope("writer"), now: () => 0 })
  const socketPath = join(directory, "tend.sock")
  const start = () => startDaemonServer({ attachmentBackend: NO_ATTACHMENTS, scope: runtime.scope("services"), socketPath, writer, procedures: {}, clock: testClock({ startsAt: 0 }), randomId: () => crypto.randomUUID(), ...(updates === undefined ? {} : { updates }) })
  return { socketPath, start, close: async () => { await runtime.dispose(); await rm(directory, { recursive: true, force: true }) } }
}
const health = (socketPath: string) => fetch("http://tend.local/v1/health", { unix: socketPath })

test("a real normal daemon publishes its owner-private socket as0600 under the service0077 umask", async () => {
  const world = await fixture()
  const previous = process.umask(0o077)
  let server: DaemonServer | undefined
  try {
    server = await world.start()
    const metadata = await lstat(world.socketPath)
    expect(metadata.isSocket()).toBe(true)
    expect(metadata.mode & 0o777).toBe(0o600)
    expect(metadata.uid).toBe(process.getuid!())
    expect(metadata.nlink).toBe(1)
    expect((await health(world.socketPath)).status).toBe(200)
  } finally { process.umask(previous); await server?.stop(); await world.close() }
})

test("a daemon that stops while a hold waits for idle ends the hold over its private socket without taking a lease", async () => {
  let prepared = 0
  const world = await fixture({
    waiting: () => ({ conversations: 1, remote: 0, deploy: null }),
    holdIfIdle: () => undefined,
    hold: async () => { prepared += 1; return { lease: crypto.randomUUID(), close: () => false } },
    holdForced: async () => { throw new Error("A forced hold was not asked for.") },
    onCommittedClose: () => { throw new Error("No hold was committed.") },
  })
  const server = await world.start()
  try {
    const refused = await fetch("http://tend.local/v1/update/hold-when-idle?wait=0", { unix: world.socketPath })
    expect(refused.status).toBe(403)
    const hold = await fetch("http://tend.local/v1/update/hold-when-idle", { unix: world.socketPath })
    expect(hold.status).toBe(200)
    expect(hold.headers.get("content-type")).toBe("application/x-tend-update-hold")
    const reader = hold.body!.getReader()
    expect(new TextDecoder().decode((await reader.read()).value)).toBe("waiting 1 0 none\n")
    await server.stop()
    expect(await reader.read().then(read => read.done, () => true)).toBe(true)
    expect(prepared).toBe(0)
  } finally { await server.stop(); await world.close() }
})

test("publishing a normal daemon cannot unlink or chmod an existing live canonical listener", async () => {
  const world = await fixture()
  const existing = Bun.serve({ unix: world.socketPath, fetch: () => new Response("existing") })
  const before = await lstat(world.socketPath)
  let server: DaemonServer | undefined
  try {
    await expect(world.start().then(value => { server = value; return value })).rejects.toThrow()
    const after = await lstat(world.socketPath)
    expect([after.dev, after.ino, after.mode]).toEqual([before.dev, before.ino, before.mode])
    expect(await (await health(world.socketPath)).text()).toBe("existing")
  } finally { await server?.stop(); existing.stop(true); await world.close() }
})

test("normal daemon shutdown preserves a canonical socket replaced by a successor", async () => {
  const world = await fixture()
  const server = await world.start()
  await unlink(world.socketPath)
  const successor = Bun.serve({ unix: world.socketPath, fetch: () => new Response("successor") })
  const before = await lstat(world.socketPath)
  try {
    await server.stop()
    const after = await lstat(world.socketPath)
    expect([after.dev, after.ino, after.mode]).toEqual([before.dev, before.ino, before.mode])
    expect(await (await health(world.socketPath)).text()).toBe("successor")
  } finally { successor.stop(true); await world.close() }
})


test("private socket shutdown joins an in-flight publication before exact owned cleanup", async () => {
  const directory = await temporary.create("tend-socket-publish-drain-")
  const runtime = createDaemonRuntime()
  const scope = runtime.scope("services")
  const socketPath = join(directory, "tend.sock")
  let listener: Bun.Server<undefined> | undefined
  try {
    const publication = await preparePrivateUnixSocketPublication({ scope, socketPath,
      stopListener: async () => { listener?.stop(true) } })
    listener = Bun.serve({ unix: publication.birthPath, fetch: () => new Response("fixture") })
    const publishing = publication.publish()
    const closing = scope.close()
    await expect(publishing).rejects.toThrow()
    await closing
    expect(await readdir(directory)).toEqual([])
  } finally { listener?.stop(true); await runtime.dispose(); await rm(directory, { recursive: true, force: true }) }
})

test("shutdown reentered from native listener acquisition joins that late listener and removes its private birth", async () => {
  const directory = await temporary.create("tend-listener-late-drain-")
  const runtime = createDaemonRuntime()
  const writer = await openStateWriter({ stateDirectory: directory, scope: runtime.scope("writer"), now: () => 0 })
  const scope = runtime.scope("services")
  const socketPath = join(directory, "tend.sock")
  let native: Bun.Server<undefined> | undefined
  let closing: Promise<void> | undefined
  let stopCalls = 0
  try {
    await expect(startDaemonServer({ attachmentBackend: NO_ATTACHMENTS, scope, socketPath, writer, procedures: {}, clock: testClock({ startsAt: 0 }), randomId: () => crypto.randomUUID(),
      listen: options => {
        closing = scope.close()
        native = Bun.serve(options as unknown as Bun.Serve.Options<undefined>)
        const stop = native.stop.bind(native)
        native.stop = ((force?: boolean) => { stopCalls += 1; return stop(force) }) as typeof native.stop
        return native
      },
    })).rejects.toThrow()
    await closing
    expect(stopCalls).toBe(1)
    expect(await lstat(socketPath).catch(() => undefined)).toBeUndefined()
    expect((await readdir(directory)).filter(name => !name.endsWith(".json"))).toEqual([])
  } finally { native?.stop(true); await runtime.dispose(); await rm(directory, { recursive: true, force: true }) }
})

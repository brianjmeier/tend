import { testClock } from "../../../../packages/protocol/src/test-clock"
import { expect, test } from "bun:test"
import { rm } from "node:fs/promises"
import { join } from "node:path"
import { openRemoteForcedUpdateHold, openRemoteUpdateHold, runtimeHoldFetch, type HoldFetch } from "./remote-update-hold"
import { temporaryDirectories } from "../test-support/temporary-directories"

const temporary = temporaryDirectories()

const lease = "00000000-0000-4000-8000-000000000000"

test("a remote hold remains socket-owned through commit and releases on close", async () => {
  const directory = await temporary.create("tend-remote-update-")
  const socket = join(directory, "daemon.sock")
  let committed = false
  let released = false
  const clock = testClock({ startsAt: 0 })
  const server = Bun.serve({
    unix: socket,
    fetch(request) {
      if (new URL(request.url).pathname === "/v1/update/hold") {
        return new Response(new ReadableStream<Uint8Array>({
          start(controller) { controller.enqueue(new TextEncoder().encode(`ready ${lease}\n`)) },
          cancel() { released = true },
        }), { headers: { "content-type": "application/x-tend-update-hold" } })
      }
      if (new URL(request.url).pathname === "/v1/rpc/updates.commit") {
        return request.json().then(input => {
          if ((input as { lease?: string }).lease !== lease || released) return new Response(null, { status: 409 })
          committed = true
          return Response.json({ committed: true })
        })
      }
      return new Response(null, { status: 404 })
    },
  })
  try {
    const hold = await openRemoteUpdateHold(socket, new AbortController().signal, clock.timers, runtimeHoldFetch)
    expect(hold.alive()).toBe(true)
    expect(clock.armed()).toBe(0)
    await clock.advance(35_000)
    expect(hold.alive()).toBe(true)
    expect(released).toBe(false)
    await hold.commit()
    expect(committed).toBe(true)
    expect(released).toBe(false)
    await hold.close()
    expect(hold.alive()).toBe(false)
    await hold.close()
  } finally {
    server.stop(true)
    await rm(directory, { recursive: true, force: true })
  }
})

test("a remote without the update route is refused before replacement", async () => {
  const directory = await temporary.create("tend-remote-update-")
  const socket = join(directory, "daemon.sock")
  const server = Bun.serve({ unix: socket, fetch: () => new Response(null, { status: 404 }) })
  try {
    await expect(openRemoteUpdateHold(socket, new AbortController().signal, testClock({ startsAt: 0 }).timers, runtimeHoldFetch)).rejects.toThrow(/left running/)
  } finally {
    server.stop(true)
    await rm(directory, { recursive: true, force: true })
  }
})

test("a forced remote hold uses its separate socket route and has no commit operation", async () => {
  const directory = await temporary.create("tend-remote-force-update-")
  const socket = join(directory, "daemon.sock")
  const requests: string[] = []
  let released = false
  const didRelease = Promise.withResolvers<void>()
  const server = Bun.serve({
    unix: socket,
    fetch(request) {
      const path = new URL(request.url).pathname
      requests.push(path)
      if (path !== "/v1/update/force-hold") return new Response(null, { status: 404 })
      return new Response(new ReadableStream<Uint8Array>({
        start(controller) { controller.enqueue(new TextEncoder().encode(`ready ${lease}\n`)) },
        cancel() { released = true; didRelease.resolve() },
      }), { headers: { "content-type": "application/x-tend-update-hold" } })
    },
  })
  try {
    const hold = await openRemoteForcedUpdateHold(socket, new AbortController().signal, testClock({ startsAt: 0 }).timers, runtimeHoldFetch)
    expect(hold.alive()).toBe(true)
    expect(hold).not.toHaveProperty("commit")
    expect(requests).toEqual(["/v1/update/force-hold"])
    await hold.close()
    await didRelease.promise
    expect(hold.alive()).toBe(false)
    expect(released).toBe(true)
  } finally {
    server.stop(true)
    await rm(directory, { recursive: true, force: true })
  }
})

test("a hold and its commit run with the runtime's fetch clock off, and a commit the remote never answers is refused at its own deadline", async () => {
  const directory = await temporary.create("tend-remote-update-")
  const socket = join(directory, "daemon.sock")
  const clock = testClock({ startsAt: 0 })
  const server = Bun.serve({
    unix: socket,
    fetch(request) {
      if (new URL(request.url).pathname === "/v1/update/hold") {
        return new Response(new ReadableStream<Uint8Array>({
          start(controller) { controller.enqueue(new TextEncoder().encode(`ready ${lease}\n`)) },
        }), { headers: { "content-type": "application/x-tend-update-hold" } })
      }
      return new Promise<Response>(() => {})
    },
  })
  const timeouts: unknown[] = []
  const recording: HoldFetch = (url, init) => {
    timeouts.push(init.timeout)
    return runtimeHoldFetch(url, init)
  }
  try {
    const hold = await openRemoteUpdateHold(socket, new AbortController().signal, clock.timers, recording)
    const committing = hold.commit()
    committing.catch(() => undefined)
    await clock.whenPending((pending) => pending.length > 0)
    await clock.advance(4_999)
    expect(hold.alive()).toBe(true)
    await clock.advance(1)
    await expect(committing).rejects.toThrow(/left running/)
    expect(timeouts).toEqual([false, false])
    await hold.close()
  } finally {
    server.stop(true)
    await rm(directory, { recursive: true, force: true })
  }
})

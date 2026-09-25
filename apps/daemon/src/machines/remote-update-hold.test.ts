import { expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { join } from "node:path"
import { tmpdir } from "node:os"
import { openRemoteForcedUpdateHold, openRemoteUpdateHold } from "./remote-update-hold"

const lease = "00000000-0000-4000-8000-000000000000"

test("a remote hold remains socket-owned through commit and releases on close", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-remote-update-"))
  const socket = join(directory, "daemon.sock")
  let committed = false
  let released = false
  let expireReady!: () => void
  let readyDeadlineCleared = false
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
    const hold = await openRemoteUpdateHold(socket, new AbortController().signal, expire => {
      let active = true
      expireReady = () => { if (active) expire() }
      return () => { active = false; readyDeadlineCleared = true }
    })
    expect(hold.alive()).toBe(true)
    expect(readyDeadlineCleared).toBe(true)
    /* The readiness deadline has passed, but the held body must still own the
       fence. No wall-clock delay or numeric race is involved. */
    expireReady()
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
  const directory = await mkdtemp(join(tmpdir(), "tend-remote-update-"))
  const socket = join(directory, "daemon.sock")
  const server = Bun.serve({ unix: socket, fetch: () => new Response(null, { status: 404 }) })
  try {
    await expect(openRemoteUpdateHold(socket, new AbortController().signal)).rejects.toThrow(/left running/)
  } finally {
    server.stop(true)
    await rm(directory, { recursive: true, force: true })
  }
})

test("a forced remote hold uses its separate socket route and has no commit operation", async () => {
  const directory = await mkdtemp(join(tmpdir(), "tend-remote-force-update-"))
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
    const hold = await openRemoteForcedUpdateHold(socket, new AbortController().signal)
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

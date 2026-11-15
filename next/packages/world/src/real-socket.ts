import { createConnection } from "node:net"
import { chmod, lstat, mkdir, unlink } from "node:fs/promises"
import { dirname } from "node:path"

import type { Arrived, Listening, Serve, Served, Sockets } from "./index"

type Identity = { readonly dev: number; readonly ino: number }

const missing = (error: unknown): boolean => (error as NodeJS.ErrnoException).code === "ENOENT"

const statOf = async (path: string) => {
  try {
    return await lstat(path)
  } catch (error) {
    if (missing(error)) return null
    throw error
  }
}

const answers = (socket: string): Promise<boolean> =>
  new Promise((resolve) => {
    const probe = createConnection({ path: socket })
    probe.once("connect", () => {
      probe.destroy()
      resolve(true)
    })
    probe.once("error", () => {
      probe.destroy()
      resolve(false)
    })
  })

const privateFolder = async (folder: string, uid: number): Promise<string | null> => {
  const found = await statOf(folder)
  if (found === null) {
    await mkdir(folder, { recursive: true, mode: 0o700 })
    await chmod(folder, 0o700)
    return null
  }
  if (!found.isDirectory() || found.isSymbolicLink()) return `${folder} is not a folder`
  if (found.uid !== uid) return `${folder} belongs to someone else`
  if ((found.mode & 0o077) !== 0) return `${folder} is open to others (mode ${(found.mode & 0o777).toString(8)}); a socket is served only from a folder only its owner opens`
  return null
}

const freed = async (socket: string): Promise<string | null> => {
  const found = await statOf(socket)
  if (found === null) return null
  if (!found.isSocket()) return `${socket} is there already and is not a socket`
  if (await answers(socket)) return `${socket} is already listened on`
  await unlink(socket)
  return null
}

const arrivedOf = async (request: Request): Promise<Arrived> => ({
  method: request.method,
  path: new URL(request.url).pathname,
  headers: [...request.headers.entries()],
  body: new Uint8Array(await request.arrayBuffer()),
  signal: request.signal,
})

const streamOf = (lines: AsyncIterable<Uint8Array>): ReadableStream<Uint8Array> => {
  const reading = lines[Symbol.asyncIterator]()
  return new ReadableStream<Uint8Array>({
    pull: async (controller) => {
      const next = await reading.next()
      if (next.done === true) controller.close()
      else controller.enqueue(next.value)
    },
    cancel: async () => {
      await reading.return?.()
    },
  })
}

const responseOf = (served: Served): Response => {
  const headers = served.headers.map(([name, value]): [string, string] => [name, value])
  if (served.kind === "whole") return new Response(new Uint8Array(served.body), { status: served.status, headers })
  return new Response(streamOf(served.lines), { status: served.status, headers })
}

const sameFile = (found: Identity | null, ours: Identity): boolean => found !== null && found.dev === ours.dev && found.ino === ours.ino

type UnixListen = Bun.Serve.UnixServeOptions<undefined> & { readonly idleTimeout: 0; fetch(request: Request): Promise<Response> }

const neverIdledOut = (options: UnixListen): Bun.Server<undefined> => Bun.serve(options as unknown as Bun.Serve.Options<undefined>)

export const realSockets = (): Sockets => ({
  listen: async (socket, serve: Serve): Promise<Listening> => {
    const uid = process.getuid?.()
    if (uid === undefined || !socket.startsWith("/")) return { kind: "refused", why: `${socket} is not an absolute path on a system with owners` }
    const folder = await privateFolder(dirname(socket), uid)
    if (folder !== null) return { kind: "refused", why: folder }
    const stale = await freed(socket)
    if (stale !== null) return { kind: "refused", why: stale }
    const server = neverIdledOut({
      unix: socket,
      idleTimeout: 0,
      fetch: async (request) => responseOf(await serve(await arrivedOf(request))),
    })
    await chmod(socket, 0o600)
    const made = await lstat(socket)
    const ours: Identity = { dev: made.dev, ino: made.ino }
    let closing: Promise<void> | null = null
    return {
      kind: "listening",
      listener: {
        socket,
        close: () => {
          closing ??= (async () => {
            await server.stop(true)
            if (sameFile(await statOf(socket), ours)) await unlink(socket)
          })()
          return closing
        },
      },
    }
  },
})

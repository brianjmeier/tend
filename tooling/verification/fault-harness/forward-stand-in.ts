/**
 * The SSH master and its forward, stood in by one process on Unix sockets
 * so the real-socket harness runs where there is no sshd: this process is
 * the master (kill it and every forwarded connection dies with it), and
 * the listener it holds at `<forward>` is the forward (a stdin command cancels it
 * — the path goes and every connection through it is dropped; another command
 * installs it again). Bytes are carried both ways, unread.
 *
 *   bun forward-stand-in.ts <forward socket path> <daemon socket path>
 *
 * Prints `listening` once the forward is up, `cancelled` and `installed`
 * as it is told, so the harness can wait on each. OpenSSH's `-O cancel`
 * leaves established channels alive; this stand-in drops them, because a
 * forward that is gone is what the harness wants the desk to notice.
 */
import { unlink } from "node:fs/promises"
import { createInterface } from "node:readline"

const [forwardPath, daemonPath] = process.argv.slice(2)
if (forwardPath === undefined || daemonPath === undefined) {
  console.error("usage: forward-stand-in.ts <forward socket path> <daemon socket path>")
  process.exit(2)
}

type Pipe = {
  readonly other: () => Bun.Socket<Pipe> | undefined
  /** Bytes the other side has not taken yet — or, before the daemon's
   *  side is open, the request bytes that arrived first. */
  pending: Uint8Array[]
  closed: boolean
}

/** Write through, keeping what the kernel would not take for `drain`. */
const carry = (from: Bun.Socket<Pipe>, data: Uint8Array): void => {
  const into = from.data.other()
  if (into === undefined) { from.data.pending.push(data); return }
  if (into.data.closed) return
  const pending = into.data.pending
  if (pending.length > 0) { pending.push(data); return }
  const written = into.write(data)
  if (written < data.byteLength) pending.push(data.subarray(written))
  into.flush()
}
const drain = (socket: Bun.Socket<Pipe>): void => {
  const pending = socket.data.pending
  while (pending.length > 0) {
    const next = pending[0]!
    const written = socket.write(next)
    if (written < next.byteLength) { pending[0] = next.subarray(written); socket.flush(); return }
    pending.shift()
  }
  socket.flush()
}
const endBoth = (socket: Bun.Socket<Pipe>): void => {
  socket.data.closed = true
  const other = socket.data.other()
  if (other !== undefined && !other.data.closed) { other.data.closed = true; other.end() }
}

const live = new Set<Bun.Socket<Pipe>>()
let listener: ReturnType<typeof Bun.listen<Pipe>> | undefined

const install = async (): Promise<void> => {
  if (listener !== undefined) return
  await unlink(forwardPath).catch(() => undefined)
  listener = Bun.listen<Pipe>({
    unix: forwardPath,
    socket: {
      open: (client) => {
        let upstream: Bun.Socket<Pipe> | undefined
        client.data = { other: () => upstream, pending: [], closed: false }
        live.add(client)
        Bun.connect<Pipe>({
          unix: daemonPath,
          socket: {
            open: (daemon) => {
              daemon.data = { other: () => client, pending: [], closed: false }
              live.add(daemon)
              if (client.data.closed) { daemon.end(); return }
              /* The request bytes that came before this side was open. */
              const early = client.data.pending.splice(0)
              upstream = daemon
              for (const data of early) carry(client, data)
            },
            data: (daemon, data) => carry(daemon, data),
            drain,
            close: (daemon) => { live.delete(daemon); endBoth(daemon) },
            error: (daemon) => { live.delete(daemon); endBoth(daemon) },
          },
        }).catch(() => { client.data.closed = true; client.end() })
      },
      data: (client, data) => carry(client, data),
      drain,
      close: (client) => { live.delete(client); endBoth(client) },
      error: (client) => { live.delete(client); endBoth(client) },
    },
  })
}

const cancel = async (): Promise<void> => {
  listener?.stop(true)
  listener = undefined
  await unlink(forwardPath).catch(() => undefined)
  for (const socket of [...live]) { socket.data.closed = true; socket.end() }
  live.clear()
}

process.on("SIGTERM", () => { void cancel().then(() => process.exit(0)) })

await install()
console.log("listening")
// Bun 1.4.2 on macOS crashes on SIGUSR1 even with no sockets. Keep test
// control on stdin; SIGKILL still exercises an actual master-process death.
for await (const command of createInterface({ input: process.stdin })) {
  if (command === "cancel") { await cancel(); console.log("cancelled") }
  else if (command === "install") { await install(); console.log("installed") }
  else throw new Error(`Unknown forward command: ${command}`)
}
await cancel()

import { sleep, type Timers, type Wire, type World } from "../../world/src/index"
import { LANES, type FarEnd, type FarEnds, type Lane, type Outgoing } from "./index"

export const NAME_WAIT_MS = 5_000

const NAME_MOST = Math.max(...LANES.map((lane) => lane.length)) + 1

const NEWLINE = 10

export type Serving = { readonly kind: "serving"; readonly ends: FarEnds; close(): Promise<void> } | { readonly kind: "refused"; readonly why: string }

const laneNamed = (name: string): Lane | null => LANES.find((lane) => lane === name) ?? null

const joined = (before: Uint8Array, more: Uint8Array): Uint8Array => {
  const whole = new Uint8Array(before.length + more.length)
  whole.set(before)
  whole.set(more, before.length)
  return whole
}

const farEndOver = (lane: Lane, wire: Wire, reader: ReadableStreamDefaultReader<Uint8Array>, rest: Uint8Array): FarEnd => {
  let letGo = false
  const outgoing: Outgoing = {
    send: async (bytes) => (!letGo && (await wire.write(bytes)) ? { kind: "sent" } : { kind: "unreachable" }),
    close: async () => {
      if (letGo) return
      letGo = true
      await wire.end()
    },
  }
  const incoming = new ReadableStream<Uint8Array>({
    start: (controller) => {
      if (rest.length > 0) controller.enqueue(rest)
    },
    pull: async (controller) => {
      const read = await reader.read()
      if (read.done) controller.close()
      else controller.enqueue(read.value)
    },
    cancel: () => reader.cancel(),
  })
  return { lane, channel: { incoming, outgoing } }
}

type Heard = { readonly kind: "read"; readonly read: Awaited<ReturnType<ReadableStreamDefaultReader<Uint8Array>["read"]>> } | { readonly kind: "late" }

const named = async (wire: Wire, timers: Timers): Promise<FarEnd | null> => {
  const reader = wire.incoming.getReader()
  const done = new AbortController()
  const late = sleep(timers, NAME_WAIT_MS, done.signal).then((): Heard => ({ kind: "late" }), () => new Promise<Heard>(() => {}))
  let heard: Uint8Array = new Uint8Array()
  try {
    while (heard.length < NAME_MOST) {
      const next = await Promise.race([reader.read().then((read): Heard => ({ kind: "read", read })), late])
      if (next.kind === "late" || next.read.done) break
      heard = joined(heard, next.read.value)
      const at = heard.indexOf(NEWLINE)
      const lane = at >= 0 && at < NAME_MOST ? laneNamed(new TextDecoder().decode(heard.subarray(0, at))) : null
      if (lane !== null) return farEndOver(lane, wire, reader, heard.slice(at + 1))
      if (at >= 0) break
    }
  } finally {
    done.abort()
  }
  await reader.cancel()
  await wire.end()
  return null
}

export const farEnds = async (world: Pick<World, "sockets" | "clock">, socket: string): Promise<Serving> => {
  const accepting = await world.sockets.accept(socket)
  if (accepting.kind !== "accepting") return accepting
  let handing: ReadableStreamDefaultController<FarEnd> | null = null
  let closing: Promise<void> | null = null
  const close = (): Promise<void> => {
    closing ??= (async () => {
      const ends = handing
      handing = null
      ends?.close()
      await accepting.close()
    })()
    return closing
  }
  const hand = (end: FarEnd | null): void => {
    if (end === null) return
    if (handing === null) void end.channel.incoming.cancel()
    else handing.enqueue(end)
  }
  const ends = new ReadableStream<FarEnd>({
    start: (controller) => { handing = controller },
    cancel: async () => {
      handing = null
      await close()
    },
  })
  void (async () => {
    for await (const wire of accepting.wires) void named(wire, world.clock).then(hand)
  })()
  return { kind: "serving", ends, close }
}

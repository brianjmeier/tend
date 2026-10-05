import type { TendAttachmentEvent, TendAttachmentPort } from "../../../protocol/src/client"
import { ATTACHMENT_INPUT_BOUND, ATTACHMENT_ROUTE_PREFIX } from "../../../protocol/src/attachment-wire"

type Lease = {
  id: string
  abort: AbortController
  reader?: ReadableStreamDefaultReader<Uint8Array>
  tail: Promise<void>
  pendingBytes: number
}
const failure = (): TendAttachmentEvent => ({ kind: "failed", issue: {
  code: "attachment-unavailable", message: "The remote terminal connection ended. Try attaching again.",
} })

export const randomLeaseId = (): string =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("")

export const createPageAttachments = (request: (
  path: string, body: object, signal?: AbortSignal,
) => Promise<Response>, leaseId: () => string): TendAttachmentPort & { stop(): Promise<void> } => {
  const leases = new Map<string, Lease>()
  const running = new Set<Promise<void>>()
  const track = (task: Promise<void>): Promise<void> => {
    running.add(task)
    void task.then(() => running.delete(task), () => running.delete(task))
    return task
  }
  const drop = (sessionId: string, lease: Lease) => {
    if (leases.get(sessionId) === lease) leases.delete(sessionId)
    lease.abort.abort()
    void lease.reader?.cancel().catch(() => {})
  }
  const command = async (operation: string, body: object, signal?: AbortSignal) => {
    const response = await request(`${ATTACHMENT_ROUTE_PREFIX}${operation}`, body, signal)
    if (!response.ok) {
      const text = await response.text()
      let message = "The remote terminal request failed."
      try { message = JSON.parse(text).error?.message ?? message } catch {  }
      throw new Error(message)
    }
    return response
  }
  const find = (sessionId: string) => {
    const lease = leases.get(sessionId)
    if (lease === undefined) throw new Error("The terminal is not attached.")
    return lease
  }
  const pump = async (sessionId: string, lease: Lease, onEvent: (event: TendAttachmentEvent) => void) => {
    const decoder = new TextDecoder()
    let pending = ""
    let ended = false
    try {
      for (;;) {
        const next = await lease.reader!.read()
        if (lease.abort.signal.aborted) return
        if (next.done) break
        pending += decoder.decode(next.value, { stream: true })
        for (;;) {
          const newline = pending.indexOf("\n")
          if (newline < 0) break
          if (newline > 64 * 1024) throw new Error("The terminal frame is too large.")
          const line = pending.slice(0, newline)
          pending = pending.slice(newline + 1)
          if (line.trim() === "") continue
          const event = JSON.parse(line)
          if (event?.kind === "chunk" && Array.isArray(event.bytes) && event.bytes.length <= 8192 &&
            event.bytes.every((byte: unknown) => typeof byte === "number" && Number.isInteger(byte) && byte >= 0 && byte <= 255)) {
            onEvent({ kind: "chunk", bytes: event.bytes })
          } else if (event?.kind === "closed") {
            onEvent({ kind: "closed" }); ended = true; return
          } else if (event?.kind === "failed") {
            onEvent(failure()); ended = true; return
          } else throw new Error("The terminal frame is invalid.")
        }
        if (pending.length > 64 * 1024) throw new Error("The terminal frame is too large.")
      }
      if (pending.trim() !== "") throw new Error("The terminal frame was incomplete.")
      if (!ended) onEvent({ kind: "closed" })
    } catch {
      if (!lease.abort.signal.aborted) onEvent(failure())
    } finally {
      drop(sessionId, lease)
      lease.reader?.releaseLock()
    }
  }
  return {
    attach: ({ attachmentId, rows, cols, onEvent }) => track((async () => {
      if (leases.has(attachmentId)) throw new Error("This surface is already attached to that session.")
      const id = leaseId()
      const lease: Lease = { id, abort: new AbortController(), tail: Promise.resolve(), pendingBytes: 0 }
      leases.set(attachmentId, lease)
      try {
        const response = await command("open", { id: lease.id, sessionId: attachmentId, rows, cols }, lease.abort.signal)
        if (lease.abort.signal.aborted) { await response.body?.cancel(); return }
        if (response.body === null) throw new Error("The terminal response has no stream.")
        lease.reader = response.body.getReader()
        void track(pump(attachmentId, lease, onEvent))
      } catch (error) { drop(attachmentId, lease); throw error }
    })()),
    write: async (attachmentId, bytes) => {
      const lease = find(attachmentId)
      if (lease.pendingBytes + bytes.length > 64 * 1024) throw new Error("The terminal input is arriving too quickly.")
      const carried = [...bytes]
      lease.pendingBytes += carried.length
      const writing = lease.tail.then(async () => {
        for (let offset = 0; offset < carried.length; offset += ATTACHMENT_INPUT_BOUND) {
          await command("write", { id: lease.id, bytes: carried.slice(offset, offset + ATTACHMENT_INPUT_BOUND) }, lease.abort.signal)
        }
      }).finally(() => { lease.pendingBytes -= carried.length })
      lease.tail = writing.catch(() => {})
      await track(writing)
    },
    resize: async (attachmentId, rows, cols) => {
      const lease = find(attachmentId)
      const resizing = lease.tail.then(async () => {
        await command("resize", { id: lease.id, rows, cols }, lease.abort.signal)
      })
      lease.tail = resizing.catch(() => {})
      await track(resizing)
    },
    detach: async attachmentId => {
      const lease = leases.get(attachmentId)
      if (lease === undefined) return
      drop(attachmentId, lease)
      await command("close", { id: lease.id })
    },
    stop: async () => {
      for (const [id, lease] of leases) drop(id, lease)
      await Promise.allSettled([...running])
    },
  }
}

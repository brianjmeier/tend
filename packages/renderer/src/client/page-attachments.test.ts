import { expect, test } from "bun:test"
import { createPageAttachments } from "./page-attachments"

test("stopping attachments joins cancelled streams without delivering later terminal events", async () => {
  let cancelled = false
  const stream = new ReadableStream<Uint8Array>({ cancel: () => { cancelled = true } })
  const attachment = createPageAttachments(async () => new Response(stream), () => "lease")
  const events: unknown[] = []
  await attachment.attach({ attachmentId: "session", rows: 20, cols: 60, onEvent: event => events.push(event) })
  await attachment.stop()
  expect(cancelled).toBe(true)
  expect(stream.locked).toBe(false)
  expect(events).toEqual([])
})

test("attachment disposal waits for an aborted terminal write to finish before it returns", async () => {
  const stream = new ReadableStream<Uint8Array>()
  let finish!: () => void
  let writeStarted = false
  const attachment = createPageAttachments(async (path) => {
    if (path.endsWith("open")) return new Response(stream)
    writeStarted = true
    await new Promise<void>(resolve => { finish = resolve })
    throw new Error("write cancelled")
  }, () => "lease")
  await attachment.attach({ attachmentId: "session", rows: 20, cols: 60, onEvent: () => {} })
  const writing = attachment.write("session", [1]).catch(() => {})
  await Promise.resolve()
  expect(writeStarted).toBe(true)
  let stopped = false
  const stopping = Promise.resolve(attachment.stop()).then(() => { stopped = true })
  await Promise.resolve()
  expect(stopped).toBe(false)
  finish()
  await Promise.all([writing, stopping])
  expect(stopped).toBe(true)
})

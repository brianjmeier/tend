import { expect, test } from "bun:test"
import type { TendChatPort, TendMachineFilesPort } from "../../../protocol/src/client"
import { REQUEST_BODY_BOUND } from "../../../protocol/src/request-limits"
import { createPromptDelivery } from "./prompt-delivery"

const file = { type: "file" as const, machine: "remote", id: "file", name: "message.txt", mimeType: "text/plain", sizeBytes: 1 }
const input = (message: string): Parameters<TendChatPort["prompt"]>[1] => ({ message, recall: message, invocationId: "invocation", delivery: "steer" })

test("small prompts stay inline, while JSON escaping and recall are included in the size check", async () => {
  const uploaded: Parameters<TendMachineFilesPort["upload"]>[1][] = []
  const prepare = createPromptDelivery({ upload: async (_machine, value) => { uploaded.push(value); return file }, discard: async () => {} }, "remote", "session")
  const small = input("hello")
  expect(await prepare(small)).toBe(small)
  expect(uploaded).toHaveLength(0)
  const escaped = input("\u0001".repeat(6000))
  const folded = await prepare(escaped)
  expect(uploaded).toHaveLength(1)
  expect(atob(uploaded[0]!.data)).toBe(escaped.message)
  expect(folded).toMatchObject({ invocationId: "invocation", delivery: "steer", attachments: [file] })
  expect(new TextEncoder().encode(JSON.stringify({ id: "session", ...folded })).byteLength).toBeLessThan(REQUEST_BODY_BOUND)
})

test("folding preserves existing attachments and refuses an exhausted attachment budget", async () => {
  let uploads = 0
  const prepare = createPromptDelivery({ upload: async () => { uploads++; return file }, discard: async () => {} }, "remote", "session")
  const held = { ...file, id: "held", name: "notes.txt" }
  const long = input("x".repeat(40_000))
  expect((await prepare({ ...long, attachments: [held] })).attachments).toEqual([held, file])
  await expect(prepare({ ...long, attachments: Array(8).fill(held) })).rejects.toThrow(/eight attachments/)
  expect(uploads).toBe(1)
})

test("distinct folded messages retain distinct echo identities", async () => {
  const prepare = createPromptDelivery({ upload: async (_machine, value) => ({ ...file, name: value.name }), discard: async () => {} }, "remote", "session")
  const first = await prepare({ ...input("a".repeat(40_000)), invocationId: "first" })
  const second = await prepare({ ...input("b".repeat(40_000)), invocationId: "second" })
  expect(first.message).not.toBe(second.message)
  expect(first.attachments?.[0]?.name).toBe("message-first.txt")
  expect(second.attachments?.[0]?.name).toBe("message-second.txt")
})

test("the file size limit refuses before upload and leaves the original words untouched", async () => {
  let uploads = 0
  const prepare = createPromptDelivery({ upload: async () => { uploads++; return file }, discard: async () => {} }, "remote", "session")
  const original = input("x".repeat(10 * 1024 * 1024 + 1))
  await expect(prepare(original)).rejects.toThrow(/10 MiB/)
  expect(uploads).toBe(0)
  expect(original.message.length).toBe(10 * 1024 * 1024 + 1)
})

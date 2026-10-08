import { expect, test } from "bun:test"

import { isLongMessage, isLongMessageNotice, longMessageFile } from "./long-message"

test("words past the draft bound once escaped are long; short words are not", () => {
  expect(isLongMessage("hello")).toBe(false)
  expect(isLongMessage("x".repeat(16 * 1024 - 2))).toBe(false)
  expect(isLongMessage("x".repeat(16 * 1024))).toBe(true)
  expect(isLongMessage("\u0001".repeat(6000))).toBe(true)
})

test("a long message becomes a named text file holding its exact words, and a sentence in its place", () => {
  const words = "é".repeat(20_000)
  const file = longMessageFile(words, "abc")
  if ("refusal" in file) throw new Error(file.refusal)
  expect(file.upload).toMatchObject({ name: "message-abc.txt", mimeType: "text/plain", sizeBytes: 40_000 })
  expect(new TextDecoder().decode(Uint8Array.from(atob(file.upload.data), char => char.charCodeAt(0)))).toBe(words)
  expect(file.message).toBe("My message is attached as message-abc.txt. Read the complete file and respond to it.")
  expect(isLongMessageNotice(file.message)).toBe(true)
  expect(isLongMessageNotice("hello")).toBe(false)
})

test("past ten MiB even the file is refused", () => {
  expect(longMessageFile("x".repeat(10 * 1024 * 1024 + 1), "big")).toEqual({ refusal: expect.stringContaining("10 MiB") })
})

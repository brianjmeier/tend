import { expect, test } from "bun:test"

import { isLongField, isLongMessage, isLongMessageNotice, LONG_FIELD_CHARS, LONG_PREVIEW_CHARS, longMessageFile, longPreviewOf } from "./long-message"

test("words past the draft bound once escaped are long; short words are not", () => {
  expect(isLongMessage("hello")).toBe(false)
  expect(isLongMessage("x".repeat(16 * 1024 - 2))).toBe(false)
  expect(isLongMessage("x".repeat(16 * 1024))).toBe(true)
  expect(isLongMessage("\u0001".repeat(6000))).toBe(true)
})

test("a long message becomes a named text file holding its exact words, and a sentence in its place", async () => {
  const words = "é".repeat(20_000)
  const file = longMessageFile(words, "abc")
  expect(file.upload).toMatchObject({ name: "message-abc.txt", mimeType: "text/plain" })
  expect(file.upload.content.size).toBe(40_000)
  expect(await file.upload.content.text()).toBe(words)
  expect(file.message).toBe(`My message is attached as message-abc.txt. Read the complete file and respond to it. It begins:\n\n${"é".repeat(599)}…`)
  expect(isLongMessageNotice(file.message)).toBe(true)
  expect(isLongMessageNotice("hello")).toBe(false)
})

test("a field past the page bound is long, and its preview is its opening", () => {
  expect(isLongField("x".repeat(LONG_FIELD_CHARS))).toBe(false)
  expect(isLongField("x".repeat(LONG_FIELD_CHARS + 1))).toBe(true)
  expect(longPreviewOf("short words")).toBe("short words")
  expect(longPreviewOf("y".repeat(5000))).toBe(`${"y".repeat(LONG_PREVIEW_CHARS - 1)}…`)
})

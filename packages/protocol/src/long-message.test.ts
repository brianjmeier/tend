import { expect, test } from "bun:test"

import { isLongMessage, isLongMessageNotice, longMessageFile } from "./long-message"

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
  expect(file.message).toBe("My message is attached as message-abc.txt. Read the complete file and respond to it.")
  expect(isLongMessageNotice(file.message)).toBe(true)
  expect(isLongMessageNotice("hello")).toBe(false)
})

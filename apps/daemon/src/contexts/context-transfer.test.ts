import { expect, test } from "bun:test"

import { digestContextTransferBytes } from "./context-transfer"

test("the transfer digest canonically binds logical paths and exact bytes", () => {
  const entry = {
    path: "tend.context.ts",
    bytes: Buffer.from("context"),
  }
  const note = { path: "notes/input.txt", bytes: Buffer.from("evidence") }

  const digest = digestContextTransferBytes([entry, note])
  expect(digestContextTransferBytes([note, entry])).toBe(digest)
  expect(
    digestContextTransferBytes([
      entry,
      { ...note, bytes: Buffer.from("different") },
    ]),
  ).not.toBe(digest)
  expect(
    digestContextTransferBytes([
      entry,
      { ...note, path: "notes/other.txt" },
    ]),
  ).not.toBe(digest)
})

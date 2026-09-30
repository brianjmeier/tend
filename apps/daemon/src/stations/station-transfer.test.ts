import { expect, test } from "bun:test"

import { digestStationTransferBytes } from "./station-transfer"

test("the transfer digest canonically binds logical paths and exact bytes", () => {
  const entry = {
    path: "tend.station.ts",
    bytes: Buffer.from("station"),
  }
  const note = { path: "notes/input.txt", bytes: Buffer.from("evidence") }

  const digest = digestStationTransferBytes([entry, note])
  expect(digestStationTransferBytes([note, entry])).toBe(digest)
  expect(
    digestStationTransferBytes([
      entry,
      { ...note, bytes: Buffer.from("different") },
    ]),
  ).not.toBe(digest)
  expect(
    digestStationTransferBytes([
      entry,
      { ...note, path: "notes/other.txt" },
    ]),
  ).not.toBe(digest)
})

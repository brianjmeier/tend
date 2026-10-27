import { expect, test } from "bun:test"

import { GIVE_MAX_BYTES, decodeGivenListing } from "./given-files"

test("a listing naming a file over 1 GB is refused, so the computer running the app never pulls it", () => {
  const file = { id: "g1", name: "a.bin", bytes: 3, session: "s", callsign: "c", label: null, at: 0 }
  expect(decodeGivenListing({ revision: 1, files: [file] }).files).toHaveLength(1)
  expect(() => decodeGivenListing({ revision: 1, files: [{ ...file, bytes: GIVE_MAX_BYTES + 1 }] })).toThrow("refused")
})

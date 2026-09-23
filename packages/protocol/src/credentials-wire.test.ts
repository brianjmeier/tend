import { expect, test } from "bun:test"

import { decodeCredentialListing } from "./credentials-wire"

test("a listing keeps each host's names, entered and declaring stations, and nothing else", () => {
  const listing = decodeCredentialListing({
    hosts: [{
      machine: "brian@dev-brian",
      local: false,
      value: "leak",
      credentials: [{ name: "GOOGLE_REFRESH_TOKEN", entered: true, value: "ya29.secret", stations: [{ id: "day", writable: true, value: "x" }] }],
    }],
    unreachable: [{ machineId: "brian@laptop", detail: "The machine \"brian@laptop\" is unreachable.", value: "y" }],
  })

  expect(listing).toEqual({
    hosts: [{ machine: "brian@dev-brian", local: false, credentials: [{ name: "GOOGLE_REFRESH_TOKEN", entered: true, stations: [{ id: "day", writable: true }] }] }],
    unreachable: [{ machineId: "brian@laptop", detail: "The machine \"brian@laptop\" is unreachable." }],
  })
})

test("a listing that is not the shape is refused", () => {
  expect(() => decodeCredentialListing({ machine: "local", credentials: [] })).toThrow("The credentials listing was refused.")
  expect(() => decodeCredentialListing({ hosts: [{ machine: "local", local: true, credentials: [{ name: "X", entered: "yes", stations: [] }] }], unreachable: [] }))
    .toThrow("The credentials listing was refused.")
})

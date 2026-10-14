import { describe, expect, test } from "bun:test"

import { decodeMemoryListing } from "./memory-wire"

describe("the memory listing on the wire", () => {
  test("carries each machine's memory and the machines that did not answer", () => {
    const listing = {
      hosts: [{ machine: "dev-brian", local: false, memory: { totalBytes: 32, availableBytes: 9, floorBytes: 8, floor: "derived", waiting: 2 } }],
      unreachable: [{ machineId: "other", detail: "The machine did not answer." }],
    }
    expect(decodeMemoryListing(listing)).toEqual(listing as never)
  })

  test("a floor that is neither set nor derived is refused", () => {
    expect(() => decodeMemoryListing({ hosts: [{ machine: "m", local: true, memory: { totalBytes: 1, availableBytes: 1, floorBytes: 1, floor: "guessed", waiting: 0 } }], unreachable: [] }))
      .toThrow("The memory listing was refused.")
  })
})

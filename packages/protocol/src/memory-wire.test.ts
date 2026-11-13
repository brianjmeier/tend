import { describe, expect, test } from "bun:test"

import { decodeMemoryListing } from "./memory-wire"

describe("the memory listing on the wire", () => {
  test("carries each machine's memory and the machines that did not answer", () => {
    const listing = {
      hosts: [{ machine: "dev-brian", local: false, memory: { totalBytes: 32, availableBytes: 9, floorBytes: 8, floor: "derived", waiting: 2, reservedBytes: 3, cpuPressurePercent: 66.04, cpuLimitPercent: 60 } }],
      unreachable: [{ machineId: "other", detail: "The machine did not answer." }],
    }
    expect(decodeMemoryListing(listing)).toEqual(listing as never)
  })

  test("a daemon too old to say what it holds for starts answers that it does not know", () => {
    const listing = decodeMemoryListing({ hosts: [{ machine: "m", local: false, memory: { totalBytes: 1, availableBytes: 1, floorBytes: 1, floor: "set", waiting: 0 } }], unreachable: [] })
    expect(listing.hosts[0]!.memory.reservedBytes).toBeNull()
    expect(listing.hosts[0]!.memory.cpuPressurePercent).toBeNull()
    expect(listing.hosts[0]!.memory.cpuLimitPercent).toBeNull()
  })

  test("a floor that is neither set nor derived is refused", () => {
    expect(() => decodeMemoryListing({ hosts: [{ machine: "m", local: true, memory: { totalBytes: 1, availableBytes: 1, floorBytes: 1, floor: "guessed", waiting: 0 } }], unreachable: [] }))
      .toThrow("The memory listing was refused.")
  })
})

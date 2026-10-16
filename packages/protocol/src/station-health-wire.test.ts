import { describe, expect, test } from "bun:test"

import { decodeStationHealthListing } from "./station-health-wire"

describe("the station health listing on the wire", () => {
  test("carries each machine's stations, the version each runs and its frames, and the machines that did not answer", () => {
    const listing = {
      hosts: [{
        machine: "brian@dev-brian",
        local: false,
        stations: [
          { stationId: "prs", title: "Pull requests", destinationName: "prs", activation: { fingerprint: "f-1" }, conditions: [{ kind: "loop-failing", detail: "It threw." }], stack: ["at head (prs/queue.ts:3:15)"] },
          { stationId: "dir:typo", title: "typo", destinationName: "typo", activation: null, conditions: [], stack: [] },
        ],
      }],
      unreachable: [{ machineId: "other", detail: "The machine did not answer." }],
    }
    expect(decodeStationHealthListing(listing)).toEqual(listing)
  })

  test("a station without its frames, or without its stack, is refused", () => {
    expect(() => decodeStationHealthListing({ hosts: [{ machine: "m", local: true, stations: [{ stationId: "a", title: "A", destinationName: null, activation: null, stack: [] }] }], unreachable: [] }))
      .toThrow("The station health listing was refused.")
    expect(() => decodeStationHealthListing({ hosts: [{ machine: "m", local: true, stations: [{ stationId: "a", title: "A", destinationName: null, activation: null, conditions: [] }] }], unreachable: [] }))
      .toThrow("The station health listing was refused.")
  })
})

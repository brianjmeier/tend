import { describe, expect, test } from "bun:test"

import { decodeStationActions, listingsFromMachine } from "./remote-action-listings"

const listing = (station: string, extra: Record<string, unknown> = {}) =>
  ({ station, stationTitle: station, action: "fix", operation: `actions.${station}.fix`, description: "Fix it.", access: "all", delegable: false, runsOn: "here", ...extra })

describe("a machine's station actions, read across the link", () => {
  test("a hosting daemon's own listings decode, optional fields and all", () => {
    const answer = { actions: [listing("workers", { title: "Fix", confirm: "confirmed", effect: "deletes", grantResource: "workerId" })] }
    expect(decodeStationActions(answer)).toEqual(answer.actions as never)
  })

  test("anything else is refused whole: an unknown field, an operation that is not its own, a listing already placed elsewhere", () => {
    for (const actions of [[listing("workers", { extra: 1 })], [listing("workers", { operation: "actions.prs.fix" })], [listing("workers", { runsOn: { host: "x" } })], [listing("workers", { access: "anyone" })]]) {
      expect(() => decodeStationActions({ actions })).toThrow("The remote stations.actions response was refused.")
    }
    expect(() => decodeStationActions({ actions: [], more: true })).toThrow("refused")
  })

  test("the reading daemon keeps only the stations its ownership places on that machine, each naming the declared host", () => {
    const decoded = decodeStationActions({ actions: [listing("workers"), listing("stray")] })
    expect(listingsFromMachine(decoded, new Map([["workers", "dev-brian"]]))).toEqual([{ ...listing("workers"), runsOn: { host: "dev-brian" } }] as never)
  })
})
